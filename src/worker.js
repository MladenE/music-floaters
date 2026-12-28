import { DurableObject } from 'cloudflare:workers';
import { MAX_ENTRANTS, CUP_ROUNDS, advance, cupOver, cupView, newCup, seatIn } from '../public/cup.js';
import { MAX_PLAYERS, MIN_PLAYERS, apply, isGone, leave, newGame, viewFor } from '../public/engine.js';
import { botAction } from '../public/bot.js';
import { REACTIONS, REACT_GAP } from '../public/react.js';
import { cleanSubscription, newKey, send } from './push.js';

const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so codes never spell words
const CODE_LENGTH = 5;
const QUIET_MS = 75_000; // the page says hello every 30 seconds; after this long without one, nobody is looking at it
const KEY_ROOM = 'push key'; // never a room code, as those are five capital letters
const EXPIRE_MS = 14 * 24 * 60 * 60 * 1000; // unused rooms are deleted
const MAX_MESSAGE = 2000;
const BOT_PAUSE = 900; // between moves the computer makes for someone

/** Fair random numbers for shuffling. */
const rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[Math.floor(rng() * CODE_LETTERS.length)]).join('');
const cleanName = (n) => String(n ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 14);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let i = 0; i < 5; i++) {
        const code = newCode();
        if (await env.ROOMS.getByName(code).create(code)) return Response.json({ code });
      }
      return Response.json({ error: 'Could not make a room. Try again.' }, { status: 503 });
    }
    if (url.pathname === '/api/push-key') return new Response((await env.ROOMS.getByName(KEY_ROOM).pushKey()).publicKey);
    const match = url.pathname.match(/^\/api\/rooms\/([A-Z]{5})$/);
    if (match) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      return env.ROOMS.getByName(match[1]).fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};

// room: { code, origin, players: [{ name, token, push }], table, cup, usedAt }. Player 0 is the host. push is where to send
// that player's notifications. Up to 4 players share one table; more play a cup (see cup.js), which has tables of its own.
// table: { seats: which player sits where, game, turnSince, told }. told: the player whose turn it is has been sent a
// notification. A game always waits for a player who is away, unless the host decides otherwise. Then either the computer
// plays for them until they come back (player.standIn), or they are taken out for good (player.out).
// botAt: when the computer makes its next move.
// People can also watch a room without joining. They see who is playing and the scores in a cup, never any cards.
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.reacted = []; // when each player last sent an emoji
    this.waiting = []; // tables where a new turn has started, until someone is told
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get('room')) ?? null;
      // Games saved before the music rules can't be carried on, so the room goes back to its lobby.
      if (this.room?.game || (this.room?.table && !this.room.table.game.level) || (this.room?.cup && !this.room.cup.level)) {
        for (const key of ['game', 'table', 'cup']) delete this.room[key];
      }
    });
  }

  async create(code) {
    if (this.room) return false;
    this.room = { code, players: [] };
    await this.save();
    return true;
  }

  async fetch(request) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    if (!this.room) {
      server.send(JSON.stringify({ t: 'gone', text: 'There is no room with that code.' }));
      server.close(4004, 'No such room');
    } else this.room.origin = new URL(request.url).origin;
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (!this.room || typeof raw !== 'string' || raw.length > MAX_MESSAGE) return;
    if (raw === 'ping') {
      this.seen(ws);
      return void ws.send('pong');
    }
    try {
      const msg = JSON.parse(raw);
      // How a page works out this clock, so that every phone in a room can play the same music at the same moment
      if (msg?.t === 'time') return void ws.send(JSON.stringify({ t: 'time', c: Number(msg.c), s: Date.now() }));
      if (msg?.t === 'react') return this.react(ws, msg.emoji);
      if (msg?.t === 'here') {
        this.seen(ws, msg.here === true);
        const me = this.room.players[ws.deserializeAttachment()?.seat];
        if (msg.here !== true || !me?.standIn) return undefined;
        delete me.standIn;
        return await this.settle();
      }
      if (msg?.t === 'watch') {
        ws.serializeAttachment({ watch: true });
        return this.broadcast();
      }
      if (msg?.t === 'join') this.join(ws, msg);
      else this.act(ws, msg);
      await this.settle();
    } catch (err) {
      ws.send(JSON.stringify({ t: 'error', text: err instanceof SyntaxError ? 'Bad message.' : err.message }));
    }
  }

  /** Passes an emoji on to everyone here, who see it if they are at the same table or looking at the tournament. */
  react(ws, emoji) {
    const player = ws.deserializeAttachment()?.seat;
    if (player === undefined || !REACTIONS.some(([e]) => e === emoji)) return;
    const now = Date.now();
    if (now - (this.reacted[player] ?? 0) < REACT_GAP * 0.8) return; // a little slack, as messages can bunch up on the way
    this.reacted[player] = now;
    for (const to of this.ctx.getWebSockets()) {
      const at = to.deserializeAttachment();
      if (at && to.readyState === WebSocket.OPEN) to.send(JSON.stringify({ t: 'react', player, emoji }));
    }
  }

  /** After any change: save it, show everyone, and start whatever comes next. */
  async settle() {
    await this.save();
    this.broadcast();
    // The last result goes out before the next stage starts, so that nobody misses it.
    for (;;) {
      const { cup, players } = this.room;
      const out = players.flatMap((p, i) => (p.out ? [i] : []));
      const tables = cup ? advance(cup, players.map((p) => p.name), rng, out) : [];
      if (!tables.length) break;
      tables.forEach((t) => this.newTurn(t));
      await this.save();
      this.broadcast();
    }
    for (const table of this.waiting.splice(0)) this.ctx.waitUntil(this.notify(table));
  }

  seen(ws, here) {
    const at = ws.deserializeAttachment();
    if (at) ws.serializeAttachment({ ...at, here: here ?? at.here, seen: Date.now() });
  }

  join(ws, { token, name, here }) {
    if (typeof token !== 'string' || token.length < 16 || token.length > 64) throw new Error('Bad player token.');
    const { players, table, cup } = this.room;
    let seat = players.findIndex((p) => p.token === token);
    if (seat < 0) {
      if (table || cup) return this.refuse(ws, 'That game has already started.');
      if (players.length >= MAX_ENTRANTS) return this.refuse(ws, 'That room is full.');
      const base = cleanName(name) || `Player ${players.length + 1}`;
      let unique = base;
      for (let n = 2; players.some((p) => p.name === unique); n++) unique = `${base} ${n}`;
      seat = players.push({ name: unique, token }) - 1;
    }
    if (here !== false) delete players[seat].standIn; // welcome back
    ws.serializeAttachment({ seat, here: here !== false, seen: Date.now() });
  }

  refuse(ws, text) {
    ws.send(JSON.stringify({ t: 'gone', text }));
    ws.close(4003, 'Refused');
  }

  act(ws, msg) {
    const seat = ws.deserializeAttachment()?.seat;
    if (seat === undefined) throw new Error('Join the room first.');
    const { room } = this;
    if (msg?.t === 'push') {
      if (msg.sub) room.players[seat].push = cleanSubscription(msg.sub, this.env.PUSH_TEST_HOST);
      else delete room.players[seat].push;
    } else if (msg?.t === 'start') {
      if (seat !== this.host()) throw new Error('Only the host can start.');
      if (room.table ? room.table.game.phase !== 'gameEnd' : room.cup && !cupOver(room.cup)) throw new Error('The game has already started.');
      const { players } = room;
      const level = [1, 2, 3, 4, 5, 6].includes(msg.level) ? msg.level : 1;
      if (players.length < MIN_PLAYERS) throw new Error('You need at least 2 players.');
      // Anyone taken out last time gets another go. If they are still away, the computer plays for them.
      const here = this.online();
      players.forEach((p, i) => {
        if (p.out && !here[i]) p.standIn = true;
        delete p.out;
      });
      if (players.length > MAX_PLAYERS) {
        room.cup = newCup(players.map((p) => p.name), CUP_ROUNDS.includes(msg.rounds) ? msg.rounds : 5, rng, level);
        room.cup.stages[0].tables.forEach((t) => this.newTurn(t));
      } else {
        room.table = { seats: players.map((_, i) => i), game: newGame(players.map((p) => ({ name: p.name })), rng, { level }) };
        this.newTurn(room.table);
      }
    } else if (msg?.t === 'back') {
      delete room.players[seat].standIn;
    } else if (msg?.t === 'missing') {
      this.missing(seat, msg);
    } else {
      const { table } = this.tableOf(seat);
      if (!table) throw new Error('The game has not started.');
      if (room.players[seat].out) throw new Error('You are out of this game.');
      if (room.players[seat].standIn) throw new Error('The computer is playing for you. Take over first.');
      const old = table.game;
      // Two people can press "Next round" together; the second press is not a mistake.
      if (msg?.t === 'next' && old.phase === 'play') return;
      const game = table.game = apply(old, table.seats.indexOf(seat), msg, rng);
      if (old.turn !== game.turn || old.phase !== game.phase || old.round !== game.round) this.newTurn(table);
    }
  }

  /** Whoever made the room, or the next person here if they are away or out. */
  host(online = this.online()) {
    const i = this.room.players.findIndex((p, n) => online[n] && !p.out);
    return Math.max(i, 0);
  }

  /** The host decides what to do about someone who has gone: how is 'computer' or 'out'. */
  missing(seat, { player, how }) {
    const { players } = this.room;
    if (seat !== this.host()) throw new Error('Only the host can do that.');
    const who = players[player];
    const { table } = this.tableOf(player);
    if (!who || player === seat || !table) throw new Error('That player is not in the game.');
    if (who.out) return;
    if (how === 'computer') who.standIn = true;
    else if (how === 'out') {
      who.out = true;
      delete who.standIn;
      const old = table.game;
      table.game = leave(old, table.seats.indexOf(player));
      if (old.turn !== table.game.turn || old.phase !== table.game.phase) this.newTurn(table);
    } else throw new Error('Unknown choice.');
  }

  /** Tables where the computer has something to do: someone's turn, or starting a round if nobody else is there to. */
  botTables() {
    const { table, cup, players } = this.room;
    const tables = cup ? cup.stages.flatMap((s) => s.tables) : [table];
    return tables.filter((t) => {
      if (t?.game?.phase === 'play') return players[t.seats[t.game.turn]].standIn;
      return t?.game?.phase === 'roundEnd' && t.seats.every((p, i) => isGone(t.game, i) || players[p].standIn);
    });
  }

  botMoves() {
    for (const table of this.botTables()) {
      const old = table.game;
      const { turn } = old;
      const action = old.phase === 'play' ? botAction(viewFor(old, turn)) : { t: 'next' };
      const game = table.game = apply(old, turn, action, rng);
      if (old.turn !== game.turn || old.phase !== game.phase || old.round !== game.round) this.newTurn(table);
    }
  }

  /** The table a player is at, and which stage of the cup it is in, if there is one. */
  tableOf(player) {
    const { table, cup } = this.room;
    if (cup) return seatIn(cup, player);
    return { table };
  }

  newTurn(table) {
    table.turnSince = Math.max(Date.now(), (table.turnSince ?? 0) + 1);
    table.told = false;
    if (table.game.phase === 'play') this.waiting.push(table);
  }

  online(except) {
    const seats = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== except && ws.readyState === WebSocket.OPEN) seats.add(ws.deserializeAttachment()?.seat);
    }
    seats.delete(undefined);
    return this.room.players.map((_, i) => seats.has(i));
  }

  async save() {
    this.room.usedAt = Date.now();
    if (!this.botTables().length) delete this.room.botAt;
    else this.room.botAt ??= Date.now() + (Number(this.env.BOT_PAUSE) || BOT_PAUSE); // the setting is for tests
    await this.ctx.storage.put('room', this.room);
    await this.ctx.storage.setAlarm(this.room.botAt ?? this.room.usedAt + EXPIRE_MS);
  }

  async alarm() {
    if (!this.room) return;
    if (this.room.botAt) {
      if (Date.now() < this.room.botAt) return void await this.ctx.storage.setAlarm(this.room.botAt);
      delete this.room.botAt;
      this.botMoves();
      return void await this.settle();
    }
    const expires = this.room.usedAt + EXPIRE_MS;
    if (Date.now() < expires) return void await this.ctx.storage.setAlarm(expires);
    for (const ws of this.ctx.getWebSockets()) ws.close(4004, 'Room expired');
    await this.ctx.storage.deleteAll();
    this.room = null;
  }

  /** Whether a player has the game on their screen. A phone that has gone quiet does not count. */
  watching(seat) {
    return this.ctx.getWebSockets().some((ws) => {
      const at = ws.deserializeAttachment();
      return ws.readyState === WebSocket.OPEN && at?.seat === seat && at.here && Date.now() - at.seen < QUIET_MS;
    });
  }

  /** Tells the player whose turn has just started, unless they are already looking. Nobody else is told. */
  async notify(table) {
    const { players, code, origin } = this.room;
    const { game, turnSince, seats, name } = table;
    const seat = seats[game.turn];
    const { push } = players[seat];
    if (!push || !origin || players[seat].standIn || this.watching(seat)) return;
    const last = game.log.findLast((l) => l.seat !== game.turn);
    const message = { code, title: 'It’s your turn', text: last ? `${players[seats[last.seat]].name} ${last.text}.` : name && game.round === 1 ? `${name} has started.` : 'A new round has started.' };
    let result = 'failed';
    try {
      const key = await this.env.ROOMS.getByName(KEY_ROOM).pushKey();
      result = await send(push, message, { key, contact: origin, topic: code });
    } catch (err) {
      console.warn('Push failed', err.message);
    }
    if (!this.room || result === 'failed') return;
    if (result === 'gone') { if (players[seat].push === push) delete players[seat].push; }
    else if (table.turnSince === turnSince) table.told = true;
    await this.save();
    this.broadcast();
  }

  /** The site's signing key, made once and kept in a room of its own. */
  async pushKey() {
    return this.ctx.blockConcurrencyWhile(async () => {
      let key = await this.ctx.storage.get('pushKey');
      if (!key) await this.ctx.storage.put('pushKey', key = await newKey());
      return key;
    });
  }

  broadcast(except) {
    const online = this.online(except);
    const { code, players, cup } = this.room;
    const all = {
      t: 'room', code, online, players: players.map((p) => p.name), cup: cup && cupView(cup), playing: Boolean(this.room.table || cup),
      host: this.host(online), at: Date.now(),
      covered: players.flatMap((p, i) => (p.standIn ? [i] : [])), // the computer is playing for them
      out: players.flatMap((p, i) => (p.out ? [i] : [])),
    };
    for (const ws of this.ctx.getWebSockets()) {
      const { seat, watch } = ws.deserializeAttachment() ?? {};
      if (ws === except || ws.readyState !== WebSocket.OPEN) continue;
      if (watch) ws.send(JSON.stringify(all));
      if (seat === undefined) continue;
      const { table, stage } = this.tableOf(seat);
      ws.send(JSON.stringify({
        ...all, seat, stage, seats: table?.seats, told: Boolean(table?.told), view: table && !players[seat].out ? viewFor(table.game, table.seats.indexOf(seat)) : null,
      }));
    }
  }

  async webSocketClose(ws) {
    if (this.room) this.broadcast(ws);
  }

  webSocketError(ws) {
    return this.webSocketClose(ws);
  }
}
