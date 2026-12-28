// Plays whole tournaments against a running `npm run dev`: node tools/try-cup.mjs [players, default 5] [rounds, default 3]
import assert from 'node:assert/strict';
import { botAction } from '../public/bot.js';

const count = Number(process.argv[2]) || 5;
const rounds = Number(process.argv[3]) || 3;
const base = 'http://localhost:8787';
const { code } = await (await fetch(`${base}/api/rooms`, { method: 'POST' })).json();
const failed = (err) => { console.error(err); process.exit(1); };
setTimeout(() => failed(new Error('Timed out')), 55_000).unref();
const finished = [];
const results = new Set(); // every player should see their own table finish, before the next stage replaces it

const open = (first) => new Promise((resolve) => {
  const p = { ws: new WebSocket(`${base.replace('http', 'ws')}/api/rooms/${code}`), last: null, errors: [] };
  p.send = (m) => p.ws.send(JSON.stringify(m));
  p.ws.onopen = () => p.send(first);
  p.ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.t !== 'room') p.errors.push(m.text);
    else { p.last = m; p.onRoom?.(m); }
    resolve(p);
  };
});
const token = () => crypto.randomUUID();
const players = [];
for (let i = 0; i < count; i++) players.push(await open({ t: 'join', name: `Player ${i + 1}`, token: token() }));
const screen = await open({ t: 'watch' });
assert.equal(screen.last.playing, false);
players[1].send({ t: 'start' });
await new Promise((r) => { setTimeout(r, 200); });
assert.match(players[1].errors[0], /host/);
assert.equal(players[0].last.players.length, count);

const done = new Promise((resolve) => {
  screen.onRoom = (m) => {
    assert.equal(m.view, undefined);
    assert.doesNotMatch(JSON.stringify(m), /hands|deck|discard/);
    if (m.cup.champions) resolve(m);
  };
});
players.forEach((p, me) => {
  let answered = '';
  p.onRoom = ({ view, stage, seats, seat, cup }) => {
    try {
      assert.equal(seat, me);
      assert.equal(seats[view.seat], me);
      if (view.phase === 'gameEnd') return void results.add(`${stage}/${me}`);
      assert.deepEqual([view.rounds, view.level, cup.level], [rounds, 3, 3]);
      if (view.phase === 'play') view.hands.forEach((hand, i) => assert.equal(hand === null, i !== view.seat, 'someone else’s cards were sent'));
      const key = JSON.stringify([stage, view.round, view.phase, view.log, view.drawn, view.putBack, view.counts, view.piles.length]);
      if (key === answered) return;
      answered = key;
      if (view.phase === 'play' && view.turn === view.seat) p.send(botAction(view));
      if (view.phase === 'roundEnd' && view.seat === 0) p.send({ t: 'next' });
      if (cup.champions) finished.push(me);
    } catch (err) { failed(err); }
  };
});
players[0].send({ t: 'start', rounds, level: 3 });
const { cup, players: names } = await done;
await new Promise((r) => { setTimeout(r, 300); });
cup.stages.forEach(({ tables }, stage) => tables.forEach((t) => t.rows.forEach(({ player }) => assert.ok(results.has(`${stage}/${player}`), `${names[player]} never saw their result`))));
const late = await open({ t: 'join', name: 'Late', token: token() });
assert.match(late.errors[0], /already started/);
for (const { name, tables } of cup.stages) console.log(`${name}: ${tables.map((t) => t.rows.map((r) => `${names[r.player]} ${r.points}`).join(', ')).join(' | ')}`);
console.log(`Champion: ${cup.champions.map((p) => names[p]).join(' and ')}`);
process.exit(0);
