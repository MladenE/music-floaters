import {
  ROUNDS, addOptions, apply, canDraw, handPoints, hasPile, isHomeSet, isWild, leaders, lowest, newGame, pileName, readPiles, roundsWon, standsFor,
  totals, viewFor, wonRound,
} from './engine.js';
import {
  KEYS, KINDS, LEVELS, cardName, cardOf, chordName, isHome, lengthOf, noteName, noteOf, points, rootLabel, rulesFor, rulesOf,
} from './theory.js';
import { CUP_ROUNDS, MAX_ENTRANTS, places, planCup, tableSizes } from './cup.js';
import { botAction, canGoOut } from './bot.js';
import { REACTIONS, REACT_GAP } from './react.js';
import { baize, cardBack, cardBlank, cardFace, portrait, restOf } from './textures.js';
import { STORY, goalCount, goalMet } from './story.js';
import { NO_STATS, REWARDS, earned, gameStats, record, timeText } from './stats.js';
import { setSax } from './music.js';
import { answer, music, play, soundsFor, speakerDelay, wakeSound } from './sound.js';

const $app = document.getElementById('app');
const $dialog = document.getElementById('dialog');
const $toast = document.getElementById('toast');
document.body.style.setProperty('--baize', `url(${baize().toDataURL()})`);
const BOT_NAMES = ['Marina', 'Finn', 'Coral'];
const BOT_PAUSE = 900;

// ---------- Small helpers ----------
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(`music-floaters.${key}`)) ?? fallback; } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`music-floaters.${key}`, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  },
  del(key) {
    try { localStorage.removeItem(`music-floaters.${key}`); } catch { /* blocked */ }
  },
};

/** h('button.btn', { onclick }, 'Text') builds an element. Text is always set as text, never HTML. */
function h(spec, props, ...kids) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag);
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'key') el.dataset.key = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

let toastTimer;
function toast(text) {
  // An open dialog covers everything outside it.
  ($dialog.open ? $dialog : document.body).append($toast);
  $toast.textContent = text;
  $toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.remove('show'), 2800);
}

/** Replaces the page, keeping keyboard focus and the table's scroll position. */
// ---------- 3D table ----------
// scene.js draws the cards for real, underneath the page. Without it, or with Simple graphics, the page draws them itself.
let table3d = null;
let deals = { session: null, scores: 0, n: 0 };

async function startScene() {
  if (table3d || store.get('graphics', '3d') !== '3d') return;
  try {
    const { createScene } = await import('./scene.js');
    const canvas = h('canvas', { id: 'scene', 'aria-hidden': 'true' });
    document.body.prepend(canvas);
    document.body.classList.add('scene');
    table3d = createScene(canvas, { onLost: stopScene });
    syncScene();
  } catch (err) {
    console.warn('No 3D on this device, so using simple graphics.', err);
    stopScene();
  }
}

function stopScene() {
  table3d?.destroy();
  table3d = null;
  document.getElementById('scene')?.remove();
  document.body.classList.remove('scene');
  render();
}

function toggleGraphics() {
  const on = store.get('graphics', '3d') === '3d';
  store.set('graphics', on ? 'simple' : '3d');
  if (on) stopScene(); else startScene();
}

/** The game on screen, if there is one. In a tournament the player may be looking at the scores instead. */
const tableView = () => (session?.page === 'cup' ? null : session?.view);

function syncScene() {
  if (!table3d) return;
  const v = tableView();
  if (!v) return void table3d.sync($app, null);
  if (deals.session !== session || v.scores.length < deals.scores) deals.n++;
  deals = { session, scores: v.scores.length, n: deals.n };
  table3d.sync($app, {
    key: `${deals.n}/${v.round}/${help().names}`,
    dealing: v.phase === 'play' && v.log.length <= 1,
    actor: v.log.at(-1)?.seat ?? v.turn,
    me: v.seat,
    look: lookOf(v),
    wild: rulesOf(v).wild,
    glow: help().glow,
    discards: v.discardCount,
  });
}

function show(node) {
  const key = document.activeElement?.dataset?.key;
  const scroll = $app.querySelector('.table')?.scrollTop;
  $app.replaceChildren(node);
  if (key) $app.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  const table = $app.querySelector('.table');
  if (table && scroll) table.scrollTop = scroll;
  syncScene();
}

let dialogKind = null;
function openDialog(kind, ...content) {
  dialogKind = kind;
  $dialog.replaceChildren(h('div.stack', null, content));
  if (!$dialog.open) $dialog.showModal();
  $dialog.scrollTop = 0;
}
function closeDialog() {
  dialogKind = null;
  if ($dialog.open) $dialog.close();
}
// The round result stays until someone moves on; other dialogs can be dismissed with Escape or a tap outside.
$dialog.addEventListener('cancel', (e) => { if (dialogKind === 'result') e.preventDefault(); });
$dialog.addEventListener('close', () => {
  if ($dialog.open) return; // closed and reopened before this event arrived
  const wasOther = dialogKind && dialogKind !== 'result';
  dialogKind = null;
  if (wasOther || tableView()?.phase !== 'play') render();
});
$dialog.addEventListener('click', (e) => { if (e.target === $dialog && dialogKind !== 'result') $dialog.close(); });

function rulesDialog() {
  const v = tableView();
  openDialog('rules', document.getElementById('rules').content.cloneNode(true),
    h('section', null, h('h3', null, 'Levels'), h('ul.stats.levels', null, Object.entries(LEVELS).map(([n, l]) => h(`li${v?.level === Number(n) ? '.now' : ''}`, null,
      h('span', null, `${n}. ${l.name}`, h('small', null, l.about)), h('b', null, `${l.rounds} rounds`))))),
    h('div.finish', null, h('button.btn.main', { onclick: () => $dialog.close() }, 'Got it')));
}

// Card pictures for the page itself: the dialogs, and everything when there is no 3D.
const pictures = new Map();
function picture(key, draw) {
  if (!pictures.has(key)) pictures.set(key, `url(${draw().toDataURL()})`);
  return pictures.get(key);
}

/** How cards are drawn in this game: spelled for its key, with their names if the level still gives them. */
const lookOf = (v) => ({ round: v.round, names: help().names });
const PLAIN = { round: 1, names: true, plain: true };

function cardEl(card, { v, tag = 'span', as, ...props } = {}) {
  const rules = v && rulesOf(v);
  const wild = v && isHome(card, rules);
  const el = h(`${tag}.card${wild && props['data-zone'] && help().glow && props['data-label'] !== 'sunk' ? '.glow' : ''}`, { 'data-card': card, ...props }, as && h('span.as', { 'aria-hidden': 'true' }, as));
  // On the 3D table the scene draws this card instead.
  if (!(table3d && props['data-zone'])) {
    const look = v ? lookOf(v) : PLAIN;
    el.style.backgroundImage = picture(`${card}/${Object.values(look)}`, () => cardFace(card, look));
  }
  if (tag === 'button') el.setAttribute('aria-label', cardName(card, rules ?? rulesFor(1, 1)) + (wild ? ', wild' : ''));
  return el;
}

/** Hints at the table, which fade as the levels go up. names: printed on the cards. glow: wilds stand out. fits: a chosen card
 * points out the piles it can go on. */
function help() {
  const level = session?.view?.level ?? 1;
  return { names: level <= 2 || store.get('names', false), glow: level <= 3, fits: level <= 4 };
}

/** `onTable`: part of the game rather than a dialog, so the 3D table draws it. */
function pileCards(pile, v, onTable = false) {
  const rules = rulesOf(v);
  return h('span.cards', null, pile.cards.map((c, i) => {
    const as = isWild(pile, i, rules) ? standsFor(pile, i, rules) : undefined;
    const label = as ?? (isHome(c, rules) && 'sunk');
    return cardEl(c, { v, as: label === 'sunk' ? '🔒\uFE0E' : label, ...(onTable && { 'data-zone': 'pile', 'data-pile': pile.id, 'data-label': label }) });
  }));
}

// ---------- Sessions ----------
// Both kinds have: view (what this player can see), online (who is connected), send(action), leave().
let session = null;
let selected = [];
let sortBy = store.get('sort', 'suit');

// ---------- Sound ----------
const soundOn = () => store.get('sound', true);
document.addEventListener('click', () => {
  if (!soundOn() && !musicOn()) return;
  wakeSound(playMusic);
  playMusic();
}, true);
let heard = { session: null, view: null };

function playMoves() {
  const view = tableView();
  const old = heard.session === session ? heard.view : null;
  heard = { session, view };
  if (!view) return;
  let list = soundsFor(old, view);
  if (!list.length) return;
  // On the 3D table a card takes a moment to arrive.
  const flying = table3d && !matchMedia('(prefers-reduced-motion: reduce)').matches && ['lay', 'discard', 'sink'].includes(list[0][0]);
  let wait = flying ? 0.36 : 0;
  // Online, everyone at the table hears the same move at the same moment.
  if (session.clock) wait = Math.min(Math.max((session.at + (flying ? 360 : 120) - session.clock()) / 1000 - speakerDelay(), 0), 0.8);
  // When the music is on, it marks a win or a loss itself.
  if (list.at(-1)[0] === 'gameLost' && cupPlace()?.through) list[list.length - 1] = ['gameWon'];
  const [end] = list.at(-1);
  if (/Won$|Lost$/.test(end) && musicOn() && answer(end, wait)) list = list.slice(0, -1);
  if (soundOn()) play(list, wait);
}

const musicOn = () => store.get('music', false);
const saxOn = () => store.get('sax', false);
setSax(saxOn());
const playMusic = () => music(musicOn(), session?.clock);
document.addEventListener('visibilitychange', playMusic);

function settingsDialog() {
  const row = (label, on, toggle) => h('button.btn', { key: label, role: 'switch', 'aria-checked': String(on), onclick: () => { toggle(); if (dialogKind === 'settings') settingsDialog(); } }, `${label}: ${on ? 'on' : 'off'}`);
  openDialog('settings',
    h('h2', null, 'Settings'),
    row('Music', musicOn(), () => {
      store.set('music', !musicOn());
      wakeSound(playMusic);
      playMusic();
    }),
    row('Saxophone', saxOn(), () => {
      store.set('sax', !saxOn());
      setSax(saxOn());
    }),
    row('Sound effects', soundOn(), () => {
      store.set('sound', !soundOn());
      if (!soundOn()) return;
      wakeSound(playMusic);
      play([['float']]);
    }),
    row('Always show note names', store.get('names', false), () => { store.set('names', !store.get('names', false)); render(); }),
    row('Reactions', reactionsOn(), () => { store.set('reactions', !reactionsOn()); render(); }),
    row('3D graphics', store.get('graphics', '3d') === '3d', toggleGraphics),
    h('button.btn.main', { onclick: () => $dialog.close() }, 'Done'));
}

function onView() {
  const view = tableView();
  playMoves();
  keepStats();
  if (view) {
    const mine = view.hands[view.seat] || [];
    selected = selected.filter((c) => mine.includes(c));
    // A choice on screen may no longer be possible once the table has changed.
    if (dialogKind === 'choice') closeDialog();
    if (view.phase === 'play' && dialogKind === 'result') closeDialog();
  }
  render();
  if (view?.wrong && session.heardWrong !== view.wrong.n) {
    session.heardWrong = view.wrong.n;
    wrongDialog(view);
  }
}

// Computer moves are worked out in brain.js, or here on the page if that cannot start.
let brain = null;
let questions = 0;
function askBot(view) {
  return new Promise((resolve) => {
    const here = () => resolve(botAction(view));
    if (brain === false) return here();
    try {
      brain ??= new Worker('/brain.js', { type: 'module' });
    } catch {
      brain = false;
      return here();
    }
    const id = ++questions;
    const done = () => { brain?.removeEventListener?.('message', onMessage); brain?.removeEventListener?.('error', onError); };
    const onMessage = ({ data }) => { if (data.id === id) { done(); resolve(data.action); } };
    const onError = () => { done(); brain = false; here(); };
    brain.addEventListener('message', onMessage);
    brain.addEventListener('error', onError);
    brain.postMessage({ id, view });
  });
}

class ComputerGame {
  constructor(game) {
    this.game = game;
    this.slot = game.story === undefined ? 'game' : 'storyGame';
    this.update();
  }

  /** bot: how well they play. level: which rules. */
  static start(bots, bot, level) {
    return new ComputerGame(newGame([{ name: 'You' }, ...BOT_NAMES.slice(0, bots).map((name) => ({ name, bot }))], Math.random, { level }));
  }

  static story(n) {
    return new ComputerGame({ ...newGame([{ name: 'You' }, { name: STORY[n].name, bot: STORY[n].bot }], Math.random, { level: n + 1 }), story: n });
  }

  update() {
    this.view = viewFor(this.game, 0);
    store.set(this.slot, this.game);
    if (this.game.phase === 'gameEnd' && this.game.story !== undefined && passed(this.view)) {
      store.set('passed', Math.max(store.get('passed', 0), this.game.story + 1));
    }
    if (this.game.phase === 'play' && this.game.turn !== 0) this.botMove();
  }

  async botMove() {
    const { game } = this;
    // The discards are there for anyone to remember. Only Nona does.
    const pause = new Promise((resolve) => { setTimeout(resolve, BOT_PAUSE); });
    const action = await askBot({ ...viewFor(game, game.turn), memory: game.discard });
    const { winning } = STORY[game.story] ?? {};
    if (winning && this.warned !== game.round && canGoOut(viewFor(game, game.turn))) {
      this.warned = game.round;
      await pause;
      if (this.left || this.game !== game) return;
      say(game.turn, STORY[game.story], winning);
      await new Promise((resolve) => { setTimeout(resolve, 1800); }); // time to read it
    }
    await pause; // thinking happens during the pause, not after it
    if (this.left || this.game !== game) return;
    this.game = apply(game, game.turn, action);
    this.update();
    onView();
  }

  send(action) {
    try {
      this.game = apply(this.game, 0, action);
    } catch (err) {
      toast(err.message);
      return;
    }
    this.update();
    onView();
  }

  again() {
    if (this.game.story !== undefined) {
      session = ComputerGame.story(this.game.story);
      return onView();
    }
    const bots = this.game.players.slice(1);
    session = ComputerGame.start(bots.length, bots[0].bot, this.game.level);
    onView();
  }

  leave() {
    this.left = true;
    if (this.game.phase === 'gameEnd') store.del(this.slot);
  }
}

function playerToken() {
  let token = store.get('token');
  if (!token) {
    token = crypto.randomUUID();
    store.set('token', token);
  }
  return token;
}

class OnlineGame {
  /** watch: only look at the tournament screen, without joining. */
  constructor(code, name, watch = false) {
    this.code = code;
    this.name = name;
    this.watch = watch;
    this.players = [];
    this.view = null;
    this.tries = 0;
    this.connect();
  }

  connect() {
    clearTimeout(this.retry);
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/rooms/${this.code}`);
    this.ws = ws;
    ws.onopen = () => {
      this.askTime(10);
      if (this.watch) return ws.send(JSON.stringify({ t: 'watch' }));
      ws.send(JSON.stringify({ t: 'join', token: playerToken(), name: this.name, here: !document.hidden }));
      sendAlerts(this);
    };
    ws.onmessage = ({ data }) => {
      if (this.ws !== ws) return;
      clearTimeout(this.silence);
      if (data === 'pong') return;
      const msg = JSON.parse(data);
      if (msg.t === 'time') return this.heardTime(msg);
      if (msg.t === 'react') return showReaction(this, msg);
      if (msg.t === 'error') toast(msg.text);
      if (msg.t === 'gone') {
        if (store.get('room') === this.code) store.del('room');
        goHome();
        toast(msg.text);
      }
      if (msg.t === 'room') {
        this.tries = 0;
        this.connected = true;
        if (!this.watch) store.set('room', this.code);
        this.take(msg);
        onView();
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.connected = false;
      this.retry = setTimeout(() => this.connect(), Math.min(1000 * 2 ** this.tries++, 15000));
      render();
    };
    clearInterval(this.pinger);
    this.pinger = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send('ping'); this.askTime(4); }, 30000);
  }

  /** Asks the server the time, a few times over. The quickest answers are the most accurate. */
  askTime(times) {
    if (!times || this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ t: 'time', c: performance.now() }));
    setTimeout(() => this.askTime(times - 1), 150);
  }

  heardTime({ c, s }) {
    const now = performance.now();
    this.times = [...(this.times ?? []), { trip: now - c, ahead: s - (c + now) / 2, now }].filter((x) => now - x.now < 180_000).slice(-24);
    this.ahead = this.times.reduce((a, b) => (b.trip < a.trip ? b : a)).ahead;
    if (this.clock || this.times.length < 6) return;
    /** The server's time in ms, which every device in the room shares. */
    this.clock = () => performance.now() + this.ahead;
    if (session === this) playMusic();
  }

  take({ view = null, stage, seats, told, cup, players, online, seat, playing, host, at, covered = [], out = [] }) {
    if (cup && !this.cup) this.page = view?.phase === 'play' && (view.scores.length || view.turn === view.seat) && !this.seen ? 'table' : 'cup';
    this.seen = true;
    Object.assign(this, { cup, players, online, seat, playing, host, at, covered, out });
    if (cup && out.includes(seat)) this.page = 'cup';
    const game = { view, stage, seats, told };
    // The next stage has started, but this player is still looking at the last result.
    if (cup && this.page === 'table' && this.view?.phase === 'gameEnd' && view && (view.phase === 'play' || stage !== this.stage)) this.next = game;
    else { Object.assign(this, game); this.next = null; }
  }

  /** Moves between the tournament screen and the table. */
  show(page) {
    if (this.next) Object.assign(this, this.next);
    this.next = null;
    this.page = page;
    closeDialog();
    onView();
    scrollTo(0, 0);
  }

  /** Whether the player in this seat at the table is connected. */
  isOnline(i) { return this.online[this.seats?.[i] ?? i]; }

  /** Whether the computer is playing for them. */
  isCovered(i) { return this.covered.includes(this.seats?.[i] ?? i); }

  get isHost() { return this.host === this.seat; }

  send(action) {
    if (this.ws.readyState !== WebSocket.OPEN) return void toast('Reconnecting. Try again in a moment.');
    this.ws.send(JSON.stringify(action));
  }

  again() { this.send({ t: 'start', level: this.view.level }); }

  /** The player has switched away from the app, or come back. */
  look(here) {
    const { ws } = this;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ t: 'here', here }));
      if (!here) return;
      this.times = []; // a phone's own clock can stop while it sleeps
      this.askTime(10);
      // A phone can drop the connection without saying so. If nothing answers, start again.
      ws.send('ping');
      clearTimeout(this.silence);
      this.silence = setTimeout(() => {
        if (this.ws !== ws) return;
        this.tries = 0;
        this.connect();
        ws.close();
      }, 2500);
    } else if (here && ws.readyState > WebSocket.OPEN) {
      this.tries = 0;
      this.connect();
    }
  }

  leave() {
    clearTimeout(this.retry);
    clearTimeout(this.silence);
    clearInterval(this.pinger);
    const { ws } = this;
    this.ws = null;
    ws.close();
    if (this.watch) keepAwake(false);
    else if (this.cup ? this.cup.champions : this.view?.phase === 'gameEnd') store.del('room');
  }
}

document.addEventListener('visibilitychange', () => {
  if (session instanceof OnlineGame) session.look(!document.hidden);
  if (!document.hidden) clearAlerts();
});

// ---------- Turn notifications ----------
// Asked for by the player, for online games only. The server sends one when their turn starts and they are not looking.
const canAlert = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const inSafariTab = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
const alertsOn = () => canAlert && store.get('alerts', false) && Notification.permission === 'granted';

async function clearAlerts() {
  if (!canAlert) return;
  const reg = await navigator.serviceWorker.getRegistration();
  for (const n of await reg?.getNotifications() ?? []) n.close();
}

async function subscription() {
  const { pushManager } = await navigator.serviceWorker.ready;
  const res = await fetch('/api/push-key');
  if (!res.ok) throw new Error('no key');
  const key = Uint8Array.from(atob((await res.text()).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const options = { userVisibleOnly: true, applicationServerKey: key };
  try {
    return await pushManager.subscribe(options);
  } catch (err) {
    // Left over from an older key
    const old = await pushManager.getSubscription();
    if (!old) throw err;
    await old.unsubscribe();
    return pushManager.subscribe(options);
  }
}

/** Tells the room where to send this player's notifications. */
async function sendAlerts(game) {
  if (!alertsOn()) return true;
  try {
    const sub = await subscription();
    if (game.ws?.readyState === WebSocket.OPEN) game.send({ t: 'push', sub });
    return true;
  } catch (err) {
    console.warn('Notifications are not available.', err);
    return false;
  }
}

async function toggleAlerts() {
  const game = session;
  if (alertsOn()) {
    store.set('alerts', false);
    game.send({ t: 'push', sub: null });
    toast('Notifications are off.');
  } else {
    // iPhones only allow the question straight after a tap, so nothing can come before it.
    const answer = await Notification.requestPermission();
    if (answer === 'granted') {
      store.set('alerts', true);
      const ok = await sendAlerts(game);
      if (!ok) store.set('alerts', false);
      toast(ok ? 'We’ll tell you when it’s your turn.' : 'Notifications could not be turned on. Try again.');
    } else toast('Notifications are blocked. You can allow them in your device settings.');
  }
  if (session !== game) return;
  if (dialogKind === 'menu') menuDialog(game.view); else render();
}

function alertsButton() {
  if (canAlert) return h('button.btn', { key: 'alerts', onclick: toggleAlerts }, alertsOn() ? 'Turn off notifications' : 'Notify me on my turn');
  return inSafariTab && h('p', null, 'To get a notification on your turn, tap Share, then Add to Home Screen, and open Music Floaters from there.');
}

// A tapped notification, when the app is already open
navigator.serviceWorker?.addEventListener('message', ({ data }) => {
  if (!data?.room || (session instanceof OnlineGame && session.code === data.room)) return;
  goHome();
  joinRoom(data.room);
});

/** Back to where this game was started from. */
function goHome() {
  if (session instanceof OnlineGame) place = 'home';
  else if (session?.view) place = session.view.story === undefined ? 'home' : 'story';
  session?.leave();
  session = null;
  picking = false;
  playMusic();
  selected = [];
  closeDialog();
  if (location.search) history.replaceState(null, '', '/');
  render();
}


// ---------- Home and lobby ----------
const setup = { bots: store.get('bots', 2), level: store.get('level', 'normal'), cupRounds: store.get('cupRounds', 5), rules: store.get('rules', 1), code: '' };
/** A saved game, unless it is from before the music rules. */
const savedGame = (slot) => { const g = store.get(slot); return g?.level && g.fines ? g : null; };

function choice(legend, key, options, onchange) {
  return h('fieldset.field', null, h('legend', null, legend), h('div.choices', null, options.map(([value, label]) => h('button', {
    type: 'button',
    'aria-pressed': String(setup[key] === value),
    onclick: (e) => {
      setup[key] = value;
      store.set(key, value);
      for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
      onchange?.();
    },
  }, label))));
}

/** Which level's rules to play by, with a line about the one chosen. */
function levelChoice() {
  const about = h('p.about');
  const tell = () => { const l = LEVELS[setup.rules]; about.textContent = `${l.name}, ${l.rounds} rounds. ${l.about}`; };
  tell();
  return h('div', null, choice('Level', 'rules', Object.keys(LEVELS).map((n) => [Number(n), n]), tell), about);
}

function joinRoom(code) {
  const name = (document.getElementById('name')?.value ?? store.get('name', '')).trim();
  if (!name) {
    toast('Type your name first.');
    document.getElementById('name')?.focus();
    return;
  }
  store.set('name', name);
  closeDialog();
  session = new OnlineGame(code, name);
  render();
}

/** Shows a room's tournament on this screen, such as a TV, without taking a seat. */
function watchRoom(code) {
  closeDialog();
  history.replaceState(null, '', `/?watch=${code}`);
  session = new OnlineGame(code, '', true);
  keepAwake(true);
  render();
}

let awake = null;
async function keepAwake(on) {
  try {
    if (on) awake = await navigator.wakeLock?.request('screen');
    else { await awake?.release(); awake = null; }
  } catch { /* not allowed, or the battery is low */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && session?.watch) keepAwake(true); });

async function createRoom() {
  if (!document.getElementById('name').value.trim()) return joinRoom('');
  store.set('name', document.getElementById('name').value.trim());
  try {
    const res = await fetch('/api/rooms', { method: 'POST' });
    if (!res.ok) throw new Error();
    joinRoom((await res.json()).code);
  } catch {
    toast('Could not make a room. Check your connection.');
  }
}

const HERO = [cardOf(0, 0), cardOf(1, 4), cardOf(2, 7), cardOf(3, 12)]; // C, E, G, C

function homePage() {
  const saved = savedGame('game');
  return h('main.home', null,
    h('header', null, h('h1', null, 'Music Floaters'), h('p', null, 'Lay runs, sets and chords. Lowest score wins.')),
    h('div.fan', { 'aria-hidden': 'true' }, HERO.map((c, i) => cardEl(c, { 'data-zone': 'hero', 'data-turn': [0.18, 0.06, -0.06, -0.18][i] }))),
    h('div.start', null,
      saved && h('button.btn.main', { onclick: () => openGame(saved) },
        saved.phase === 'gameEnd' ? 'See the final scores' : `Carry on from round ${saved.round}`),
      h(saved ? 'button.btn' : 'button.btn.main', { key: 'story', onclick: () => { place = 'story'; render(); scrollTo(0, 0); } }, 'Story mode'),
      h('button.btn', { key: 'computer', onclick: computerDialog }, 'Play the computer'),
      h('button.btn', { key: 'online', onclick: onlineDialog }, 'Play online')),
    h('footer', null, h('button.link', { onclick: rulesDialog }, 'How to play'), h('button.link', { key: 'stats', onclick: statsDialog }, 'Stats'), h('button.link', { onclick: settingsDialog }, 'Settings')));
}

// ---------- Story ----------
let place = 'home'; // or 'story'

const beat = (v) => { const best = leaders(v); return best.length === 1 && best[0] === v.seat; };
/** Beating a story opponent is not enough: the level's skill has to be shown in the same game. */
const passed = (v) => beat(v) && goalMet(v);
const faceEl = (foe) => {
  const el = h('span.face', { 'aria-hidden': 'true' });
  el.style.backgroundImage = picture(`face-${foe.name}`, () => portrait(foe.name));
  return el;
};

function storyPage() {
  const beaten = store.get('passed', 0);
  const saved = savedGame('storyGame');
  return h('main.home.story', null,
    h('header', null,
      h('h1', null, 'Story'),
      h('p', null, beaten >= STORY.length ? 'You finished every level, even Nona’s.' : 'Win the game and meet the goal to move up a level.')),
    h('section', null, STORY.map((foe, n) => {
      const locked = n > beaten;
      const playing = saved?.story === n && saved.phase !== 'gameEnd';
      const state = playing ? `Carry on from round ${saved.round}` : locked ? `Finish level ${n} first` : n < beaten ? 'Done. Play again' : `Play ${foe.name}. ${foe.goal.text}`;
      return h(`button.foe${n === beaten || playing ? '.next' : ''}`, { key: `foe-${n}`, disabled: locked && !playing, onclick: () => (playing ? openGame(saved) : foeDialog(n)) },
        faceEl(foe), h('span', null, h('b', null, `${n + 1}. ${LEVELS[n + 1].name}`), h('small', null, state)),
        n < beaten && h('i', { 'aria-hidden': 'true' }, '✓'));
    })),
    h('footer', null, h('button.link', { onclick: () => { place = 'home'; render(); scrollTo(0, 0); } }, 'Home'), h('button.link', { key: 'stats', onclick: statsDialog }, 'Stats'), h('button.link', { onclick: rulesDialog }, 'How to play')));
}

function openGame(saved) {
  session = new ComputerGame(saved);
  onView();
}

function foeDialog(n) {
  const foe = STORY[n];
  const saved = savedGame('storyGame');
  openDialog('foe',
    h('div.meet', null, faceEl(foe), h('div', null, h('h2', null, foe.name), h('p', null, `Level ${n + 1}: ${LEVELS[n + 1].name}`))),
    h('p.says', null, `“${foe.hello}”`),
    h('ul.stats', null,
      h('li', null, h('span', null, 'New', h('small', null, LEVELS[n + 1].about))),
      h('li', null, h('span', null, `Goal: ${foe.goal.text.toLowerCase()}`, h('small', null, `${foe.goal.how} You need to win as well.`)), h('b', null, `${LEVELS[n + 1].rounds} rounds`)),
      h('li', null, h('span', null, foe.name, h('small', null, foe.plays)))),
    saved && saved.phase !== 'gameEnd' && h('p', null, `This ends your game with ${STORY[saved.story].name}.`),
    h('button.btn.main', { onclick: () => { closeDialog(); session = ComputerGame.story(n); onView(); } }, `Play ${foe.name}`),
    h('button.btn', { onclick: () => $dialog.close() }, 'Cancel'));
}

function computerDialog() {
  openDialog('computer',
    h('h2', null, 'Play the computer'),
    choice('Opponents', 'bots', [[1, '1'], [2, '2'], [3, '3']]),
    levelChoice(),
    choice('How well they play', 'level', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']]),
    h('button.btn.main', { onclick: () => { closeDialog(); session = ComputerGame.start(setup.bots, setup.level, setup.rules); onView(); } }, 'Start a new game'),
    h('button.btn', { onclick: () => $dialog.close() }, 'Cancel'));
}

function onlineDialog() {
  const room = store.get('room');
  openDialog('online',
    h('h2', null, 'Play online'),
    h('div.field', null, h('label', { for: 'name' }, 'Your name'),
      h('input', { id: 'name', maxlength: 14, autocomplete: 'nickname', value: store.get('name', '') })),
    room && h('button.btn.main', { onclick: () => joinRoom(room) }, `Go back to room ${room}`),
    h('form.row', {
      onsubmit: (e) => {
        e.preventDefault();
        const code = setup.code.trim().toUpperCase();
        if (/^[A-Z]{5}$/.test(code)) joinRoom(code);
        else toast('Room codes are 5 letters.');
      },
    },
    h('input.code', { 'aria-label': 'Room code', placeholder: 'Room code', maxlength: 5, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', value: setup.code, oninput: (e) => { setup.code = e.target.value; } }),
    h('button.btn', null, 'Join')),
    h('button.btn', { onclick: createRoom }, 'Create a room'),
    h('button.btn', { onclick: () => {
      const code = setup.code.trim().toUpperCase();
      if (/^[A-Z]{5}$/.test(code)) watchRoom(code);
      else toast('Type the room code first, then tap Watch.');
    } }, 'Watch a tournament'),
    h('button.btn', { onclick: () => $dialog.close() }, 'Cancel'));
}

async function share(url, text) {
  try {
    if (navigator.share) await navigator.share({ title: 'Music Floaters', text, url });
    else {
      await navigator.clipboard.writeText(url);
      toast('Link copied.');
    }
  } catch (err) {
    if (err.name !== 'AbortError') toast(`Tell your friends the code: ${session.code}`);
  }
}
const shareRoom = () => share(`${location.origin}/?room=${session.code}`, `Join my game of Music Floaters. Room code: ${session.code}`);
const shareScreen = () => share(`${location.origin}/?watch=${session.code}`, 'Watch our Music Floaters tournament');

const listOf = (words) => new Intl.ListFormat('en-GB').format(words.map(String));

/** What will happen with this many players in the room. */
function planText(n) {
  if (n <= 4) return `Up to 4 players share one game. With 5 to ${MAX_ENTRANTS}, it becomes a tournament.`;
  const sizes = tableSizes(n);
  const semis = planCup(n).length > 2;
  return `${n} players make a tournament, in groups of ${listOf([...new Set(sizes)])}. The top two in each group go through${sizes.some((x) => places(x) === 1) ? ', or just the winner in a group of 2' : ''}. Then there ${semis ? 'are semi-finals and a final' : 'is a final'}.`;
}

function lobbyPage() {
  const { players, online, seat, code, connected, watch, playing } = session;
  const n = players.length;
  const host = session.isHost;
  const out = session.out?.includes(seat);
  return h('main.home', null,
    h('section.panel', null,
      h('h2', null, 'Room code'),
      h('div.room-code', null, code),
      !watch && h('button.btn', { onclick: shareRoom }, 'Invite friends'),
      connected
        ? h('ul.seats', null, players.map((name, i) => h('li', null, name, h('small', null, [i === seat && 'You', i === session.host && 'Host', !online[i] && 'Away'].filter(Boolean).join(', ')))))
        : h('p', { role: 'status' }, 'Connecting…'),
      connected && (watch
        ? h('p', null, playing ? 'This room is playing a single game, so there is no tournament to watch.' : 'The tournament will appear here when it starts.')
        : out ? h('p', null, 'The host took you out of this game. You can join in when they start another.')
        : [h('p', null, planText(n)),
          host && levelChoice(),
          host && n > 4 && choice('Rounds in each game', 'cupRounds', CUP_ROUNDS.map((x) => [x, String(x)])),
          host
            ? h('button.btn.main', { disabled: n < 2, onclick: () => session.send({ t: 'start', rounds: setup.cupRounds, level: setup.rules }) }, n < 2 ? 'Waiting for players' : n > 4 ? `Start the tournament` : `Start with ${n} players`)
            : h('p', null, `Waiting for ${players[session.host]} to start.`)]),
      !watch && alertsButton()),
    h('button.link', { onclick: rulesDialog }, 'How to play'),
    h('button.link', { onclick: goHome }, watch ? 'Stop watching' : 'Leave room'));
}

// ---------- Tournament ----------
const ordinal = (n) => ['1st', '2nd', '3rd', '4th'][n];
const theStage = (name) => `the ${name.toLowerCase()}`;

/** How this player's latest game in the tournament stands: { table, stage, last, place, through, next }, or undefined. */
function cupPlace() {
  if (!session?.cup || session.stage === undefined) return undefined;
  const { stages } = session.cup;
  const stage = stages[session.stage];
  const table = stage.tables.find((t) => t.rows?.some((x) => x.player === session.seat));
  const at = table.rows.findIndex((x) => x.player === session.seat);
  const next = stages[session.stage + 1];
  return { table, stage, place: at, next, through: Boolean(next && table.done && at < places(table.size) && !table.rows[at].out) };
}

function cupTable(t, stage, before) {
  const { players, seat, online, covered } = session;
  const cut = places(t.size);
  const final = stage.name === 'Final';
  const waiting = !t.rows;
  const state = waiting ? 'Not started' : t.done ? 'Finished' : t.turn === null ? `Round ${t.round} finished` : `Round ${t.round} of ${session.cup.rounds}`;
  const row = (props, pos, name, points, note, player) => h(`li${props}`, { 'data-player': player }, h('span', null, pos), h('b', null, name, note && h('small', null, note)), h('span', null, points));
  return h(`section.cup-table${waiting ? '.waiting' : ''}${!waiting && !t.done ? '.live' : ''}`, null,
    h('h3', null, t.name, h('small', null, state)),
    h('ol', null, waiting
      ? t.slots.map(({ from, place }) => row('', '', `${ordinal(place)} in ${before.tables[from].name}`, ''))
      : t.rows.map(({ player, points, out }, i) => {
        const won = !out && (final ? session.cup.champions?.includes(player) : t.done && i < cut);
        const notes = [player === seat && 'You', t.turn === player && 'playing now', out ? 'left' : !t.done && covered.includes(player) ? 'computer playing' : !t.done && !online[player] && 'away'].filter(Boolean).join(', ');
        return row(`${won ? '.won' : t.done || out ? '.lost' : ''}${player === seat ? '.me' : ''}${!final && i === cut - 1 ? '.cut' : ''}`, won ? '✓' : String(i + 1), players[player], String(points), notes, player);
      })));
}

function cupPage() {
  const { cup, seat, players, watch, view, connected, code } = session;
  const mine = cupPlace();
  const live = cup.stages.findLast((s) => s.tables[0].rows);
  const champions = cup.champions && listOf(cup.champions.map((p) => players[p]));
  let note = live.name === 'Final' ? 'The final is on.' : `${live.name}. ${places(live.tables[0].size) === 2 ? 'The top two at each table go through' : 'Winners go through'}${live.tables.some((t) => t.size === 2) ? ', or just the winner at a table of two' : ''}.`;
  let play = null;
  const out = session.out.includes(seat);
  if (champions) note = cup.champions.includes(seat) ? 'You did it!' : '';
  else if (mine && !mine.table.done && !out) {
    const turn = view?.phase === 'play' && view.turn === view.seat;
    play = `${turn ? 'Your turn: go' : 'Go'} to ${mine.stage.name === 'Final' ? 'the final' : mine.table.name}`;
  } else if (out) note = 'The host took you out, but you can stay and see who wins.';
  else if (mine?.through) note = `You’re through to ${theStage(mine.next.name)}! It starts when every table has finished.`;
  else if (mine) note = `You’re out, ${ordinal(mine.place)} in ${mine.table.name}. Stay and see who wins.`;
  return h(`main.home.cup${cup.stages[0].tables.length > 2 ? '.big' : ''}`, null,
    h('header', null,
      h('h1', null, champions ?? 'Tournament'),
      h('p', { role: 'status' }, !connected ? 'Reconnecting…' : champions ? `${cup.champions.length > 1 ? 'share' : 'wins'} the tournament. ${note}` : note)),
    play && h('button.btn.main', { key: 'play', onclick: () => session.show('table') }, play),
    champions && session.isHost && h('button.btn.main', { key: 'again', onclick: () => session.send({ t: 'start', rounds: cup.rounds, level: cup.level }) }, 'Start another tournament'),
    h('div.stages', null, cup.stages.map((stage, i) => h('section.stage', null,
      h('h2', null, stage.name),
      h('div', null, stage.tables.map((t) => cupTable(t, stage, cup.stages[i - 1])))))),
    h('footer', null,
      watch && h('p', null, `Room ${code}`),
      !champions && session.isHost && h('button.link', { key: 'missing', onclick: missingDialog }, 'Someone missing?'),
      !watch && h('button.link', { onclick: shareScreen }, 'Show on another screen'),
      !watch && h('button.link', { onclick: rulesDialog }, 'How to play'),
      !watch && h('button.link', { key: 'stats', onclick: statsDialog }, 'Stats'),
      !watch && h('button.link', { onclick: settingsDialog }, 'Settings'),
      h('button.link', { onclick: goHome }, watch ? 'Stop watching' : 'Leave')));
}

// ---------- Missing players ----------
/** For the host: everyone still in the game, to choose who has gone. */
function missingDialog() {
  const { players, online, covered, out, seat, cup } = session;
  // In a tournament, only people with games still to play
  const still = cup && new Set(cup.stages.flatMap((s, n) => s.tables.flatMap((t) => (t.rows ?? []).filter((r, i) => !r.out && (!t.done || (i < places(t.size) && !cup.stages[n + 1]?.tables[0].rows))).map((r) => r.player))));
  const list = players.flatMap((name, i) => (i === seat || out.includes(i) || (still && !still.has(i)) ? [] : [i])).sort((a, b) => online[a] - online[b]);
  openDialog('missing',
    h('h2', null, 'Someone missing?'),
    h('p', null, list.length ? 'Choose who to carry on without.' : 'Nobody else is still playing.'),
    list.map((i) => h('button.option.person', { key: `missing-${i}`, onclick: () => personDialog(i) }, h('span', null, players[i]),
      h('small', null, covered.includes(i) ? 'Computer playing' : online[i] ? 'Here' : 'Away'))),
    h('button.btn', { onclick: () => $dialog.close() }, 'Cancel'));
}

function personDialog(player) {
  const name = session.players[player];
  const decide = (how) => { closeDialog(); session.send({ t: 'missing', player, how }); };
  openDialog('missing',
    h('h2', null, `Carry on without ${name}`),
    !session.covered.includes(player) && h('button.option', { key: 'computer', onclick: () => decide('computer') }, 'Let the computer play for them',
      h('small', null, `${name} gets their cards back when they return.`)),
    h('button.option', { key: 'out', onclick: () => decide('out') }, `Take them out of the ${session.cup ? 'tournament' : 'game'}`,
      h('small', null, 'Their cards go back in the deck and the others play on. This can’t be undone.')),
    h('button.btn', { onclick: missingDialog }, 'Back'));
}

const takeOver = () => session.send({ t: 'back' });

// ---------- Stats ----------
const myStats = () => {
  const kept = store.get('music-stats', { beaten: store.get('passed', 0) });
  return { ...NO_STATS, ...kept, won: kept.won ?? kept.out ?? 0 };
};
const RECORD_NAMES = {
  fastest: ['Fastest round', timeText],
  turns: ['Fewest turns to go out', String],
  mostPiles: ['Most piles in a game', String],
  lowest: ['Lowest score over 13 rounds', points],
};

/** Adds this game to the player's own totals, and keeps what is new to show with the result. */
function keepStats() {
  const v = session?.view;
  if (!v || v.phase === 'play') { if (session) session.news = []; return; }
  const online = session instanceof OnlineGame;
  const { stats, records, rewards } = record(myStats(), v, {
    skip: online && session.isCovered(v.seat),
    champion: Boolean(session.cup?.champions?.includes(session.seat)),
    beaten: store.get('passed', 0),
  });
  store.set('music-stats', stats);
  session.news = [...(session.news ?? []),
    ...rewards.map((key) => REWARDS.find((x) => x.key === key)).map((x) => [x.icon, 'New reward', x.name]),
    ...records.map((key) => ['⭐', 'Your new record', `${RECORD_NAMES[key][0]}: ${RECORD_NAMES[key][1](stats[key])}`])];
}

const AWARDS = {
  fastest: ['Fastest round', timeText],
  turns: ['Fewest turns to go out', String],
  inOne: ['Out in one', (n) => (n === 1 ? 'Once' : `${n} times`)],
  out: ['Most rounds won', String],
  piles: ['Most piles', String],
  runs: ['Most runs', String],
  chords: ['Most chords', String],
  wilds: ['Most wilds taken', String],
};

function statsDialog() {
  const line = (label, value, who) => h('li', null, h('span', null, label, who && h('small', null, who)), h('b', null, value));
  const v = session?.view;
  const game = v?.history && gameStats(v);
  const mine = myStats();
  mine.beaten = Math.max(mine.beaten, store.get('passed', 0));
  const got = earned(mine);
  openDialog('stats',
    h('h2', null, 'Stats and rewards'),
    game && h('section', null, h('h3', null, 'This game'), h('ul.stats', null,
      line('Time played', timeText(game.ms)),
      game.awards.map(({ key, seats, value }) => line(AWARDS[key][0], AWARDS[key][1](value), listOf(seats.map((i) => nameOf(v, i))))))),
    h('section', null, h('h3', null, 'Your records'), mine.rounds
      ? h('ul.stats', null,
        Object.entries(RECORD_NAMES).map(([key, [label, text]]) => line(label, mine[key] === null ? '–' : text(mine[key]))),
        line('Out in one', String(mine.inOne)),
        line('Most rounds won in a row', String(mine.bestRun)),
        line('Rounds won', `${mine.won} of ${mine.rounds}`),
        line('Games won', `${mine.wins} of ${mine.games}`),
        line('Piles put down', String(mine.piles)),
        line('Runs laid', String(mine.runs)),
        line('Chords laid', String(mine.chords)),
        line('Wilds taken', String(mine.wilds)),
        line('Total time played', timeText(mine.ms)))
      : h('p', null, 'These fill in once you finish a round.')),
    h('section', null, h('h3', null, 'Rewards', h('small', null, `${got.length} of ${REWARDS.length}`)), h('ul.rewards', null, REWARDS.map((x) => {
      const has = got.includes(x.key);
      return h(`li${has ? '.has' : ''}`, null, h('span', { 'aria-hidden': 'true' }, x.icon), h('b', null, x.name),
        h('small', null, x.how, has ? h('i', null, 'Earned') : x.goal > 1 && !['keys', 'maestro'].includes(x.key) && h('i', null, `${x.of(mine)} of ${x.goal}`)));
    }))),
    h('div.finish', null, h('button.btn.main', { onclick: () => $dialog.close() }, 'Done')));
}

// ---------- Reactions ----------
const reactionsOn = () => store.get('reactions', true);
const canReact = () => session instanceof OnlineGame && reactionsOn();
let picking = false;
let lastReaction = 0;

/** The row of emojis to choose from. */
function reactions() {
  return h('div.reactions', { role: 'group', 'aria-label': 'Reactions' }, REACTIONS.map(([emoji, name]) => h('button', {
    'aria-label': name,
    onclick: () => {
      if (Date.now() - lastReaction < REACT_GAP) return toast('One at a time!');
      lastReaction = Date.now();
      session.send({ t: 'react', emoji });
      picking = false;
      if (!$dialog.open) render();
    },
  }, emoji)));
}

/** Puts something above the page, or above the dialog if one is open, until its animation ends. */
function overlay(el, frames, options) {
  ($dialog.open ? $dialog : document.body).append(el);
  el.animate(frames, { fill: 'both', ...options }).finished.then(() => el.remove(), () => el.remove());
}

const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** An emoji drifts away from the name of whoever sent it: down across the table, or up the tournament screen. */
function showReaction(from, { player, emoji }) {
  if (session !== from || !reactionsOn() || document.hidden) return;
  const onCup = session.page === 'cup';
  const seat = (session.seats ?? []).indexOf(player);
  // In a tournament, those at other tables only show on the shared screen.
  if (!onCup && (seat < 0 || !session.view)) return;
  const spot = onCup ? [...$app.querySelectorAll(`[data-player="${player}"] b`)].at(-1) : $app.querySelector(`[data-seat="${seat}"]`);
  if (!spot) return;
  const box = spot.getBoundingClientRect();
  // On the shared screen they set off from anywhere along the player's row, so that several can be seen at once.
  const along = onCup ? 60 + Math.random() * (spot.closest('li').offsetWidth - 120) : Math.min(box.width / 2, 60);
  const x = Math.min(Math.max(box.left + along, 44), innerWidth - 44);
  const y = onCup ? box.top : box.bottom + 24;
  const far = onCup ? -Math.min(y - 40, innerHeight * 0.4) : innerHeight * 0.36;
  const sway = (innerWidth / 2 - x) * 0.25 + (Math.random() - 0.5) * 50;
  const el = h('div.floating', { 'aria-hidden': 'true' }, h('span', null, emoji), h('b', null, player === session.seat ? 'You' : session.players[player]));
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  const at = (part, side, scale, opacity, offset) => ({ transform: `translate(-50%, -50%) translate(${isStill() ? 0 : side}px, ${isStill() ? 0 : far * part}px) scale(${scale})`, opacity, offset });
  overlay(el, [at(0, 0, 0.4, 0, 0), at(0.12, sway * 0.6, 1.15, 1, 0.12), at(0.5, -sway * 0.3, 1, 1, 0.5), at(0.8, sway, 1, 1, 0.78), at(1, sway * 0.7, 0.9, 0, 1)], { duration: 2600, easing: 'linear' });
  if (soundOn()) play([['pop']]);
}

/** A speech bubble under a computer player's name. */
function say(seat, foe, text) {
  const spot = $app.querySelector(`[data-seat="${seat}"]`);
  if (!spot || session?.view?.story === undefined) return;
  const box = spot.getBoundingClientRect();
  const el = h('div.saying', { role: 'status' }, faceEl(foe), h('b', null, `“${text}”`));
  el.style.left = `${Math.max(12, Math.min(box.left, innerWidth - 272))}px`;
  el.style.top = `${box.bottom + 12}px`;
  overlay(el, [{ opacity: 0, transform: 'scale(.8)' }, { opacity: 1, transform: 'none', offset: 0.05 }, { opacity: 1, transform: 'none', offset: 0.92 }, { opacity: 0, transform: 'none' }], { duration: 3400 });
  if (soundOn()) play([['pop']]);
}

// ---------- Game ----------
const nameOf = (v, seat) => (seat === v.seat ? 'You' : v.players[seat].name);

function sortHand(hand, v) {
  const rules = rulesOf(v);
  const key = (c) => {
    if (isHome(c, rules)) return 1000 + lengthOf(c);
    return sortBy === 'suit' ? c : noteOf(c) * 4 + lengthOf(c);
  };
  return [...hand].sort((a, b) => key(a) - key(b));
}

function choose(title, options) {
  openDialog('choice', h('h2', null, title), options, h('button.btn', { onclick: () => $dialog.close() }, 'Cancel'));
}

const capital = (text) => text.replace(/^./, (x) => x.toUpperCase());

function putDown(v) {
  const cards = [...selected];
  const rules = rulesOf(v);
  const found = readPiles(cards, rules);
  // A chord that has to be named is one choice, so as not to give its name away.
  const options = rules.naming ? found.filter((o) => o.type !== 'chord') : found;
  const chord = found.length > options.length && h('button.option', { key: 'chord', onclick: () => nameDialog(v, cards) }, 'A chord');
  const play = (as) => { closeDialog(); session.send({ t: 'meld', cards, as }); };
  if (chord && !options.length) return nameDialog(v, cards);
  if (options.length === 1 && !chord) return play(options[0]);
  choose('What is this pile?', [...options.map((o) => h('button.option', { onclick: () => play(o) }, capital(pileName(o, rules)), pileCards(o, v))), chord]);
}

/** Levels 5 and 6: say what a chord is before it goes down. */
function nameDialog(v, cards) {
  const rules = rulesOf(v);
  const kinds = Object.entries(KINDS).filter(([, k]) => k.from <= rules.level);
  const picked = { root: null, kind: null };
  const go = h('button.btn.main', { key: 'name', disabled: true, onclick: () => { closeDialog(); session.send({ t: 'meld', cards, as: { type: 'chord', ...picked } }); } }, 'Choose a root and a type');
  const pick = (key, value) => (e) => {
    picked[key] = value;
    for (const b of e.currentTarget.parentElement.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    if (picked.root === null || !picked.kind) return;
    go.disabled = false;
    go.textContent = `Call it ${chordName(picked, rules)}`;
  };
  const group = (title, buttons) => h('fieldset.field', null, h('legend', null, title), h('div.names', null, buttons));
  openDialog('choice',
    h('h2', null, 'Name this chord'),
    h('div.option.shown', null, h('span.cards', null, sortHand(cards, v).map((c) => cardEl(c, { v })))),
    group('Root', Array.from({ length: 12 }, (_, root) => h('button', { type: 'button', 'data-root': root, 'aria-pressed': 'false', onclick: pick('root', root) }, rootLabel(root, rules)))),
    group('Type', kinds.map(([kind, k]) => h('button', { type: 'button', 'data-kind': kind, 'aria-pressed': 'false', onclick: pick('kind', kind) }, k.label))),
    rules.fine > 0 && h('p', null, `A wrong name scores ${rules.fine} points.`),
    go,
    h('button.btn', { onclick: () => $dialog.close() }, 'Cancel'));
}

/** Why a name was wrong, without giving the right one away. */
function wrongDialog(v) {
  const { name, needs, cards, fine } = v.wrong;
  const rules = rulesOf(v);
  openDialog('wrong',
    h('h2', null, `Not ${name}`),
    h('ul.stats', null,
      h('li', null, h('span', null, `${name} is`), h('b', null, needs.join(', '))),
      h('li', null, h('span', null, 'You have'), h('b', null, sortHand(cards, v).map((c) => rules.names[noteOf(c)] + (isHome(c, rules) ? ' (wild)' : '')).join(', ')))),
    h('p', null, `Your cards are back in your hand.${fine ? ` That scored ${fine} points.` : ''}`),
    h('button.btn.main', { onclick: () => $dialog.close() }, 'Try again'));
}

function addSelected(v, pile) {
  const [card] = selected;
  const rules = rulesOf(v);
  const options = addOptions(pile, card, rules);
  const name = cardName(card, rules);
  if (!hasPile(v, v.seat)) return toast('Put down a pile of your own first.');
  if (!options.length) return toast(`The ${name} doesn’t go there.`);
  const play = (at) => { closeDialog(); session.send({ t: 'add', pile: pile.id, card, at }); };
  if (options.length === 1) return play(options[0]);
  choose(`Where does the ${name} go?`, options.map((at) => h('button.option', { onclick: () => play(at) }, (() => {
    if (at.kind === 'swap' || at.kind === 'replace') return `Swap it for the ${cardName(pile.cards[at.index], rules)}`;
    if (at.kind === 'join') return `Add it as the fourth ${rules.names[pile.note]}`;
    if (at.kind === 'grow') return `As ${rules.names[at.note]}, to make the chord bigger`;
    const place = at.kind === 'low' ? pile.start - 1 : pile.start + pile.cards.length;
    return `As ${noteName(rules.line[place], rules)}, at the ${at.kind === 'low' ? 'start' : 'end'}`;
  })())));
}

const stockOf = (v) => ({ drawn: v.drawn, deck: { length: v.deckCount }, discard: { length: v.discardCount } });
const mustPlay = (v) => v.turn === v.seat && (v.mustPlay ?? null) !== null;

function statusText(v) {
  const last = v.log.findLast((l) => l.seat !== v.seat);
  const recent = last ? `${nameOf(v, last.seat)} ${last.text}` : '';
  if (session.online && session.isCovered(v.seat)) return ['The computer is playing for you', 'Take over whenever you’re ready'];
  if (v.turn !== v.seat) {
    if (session.online && session.isCovered(v.turn)) return [`${v.players[v.turn].name}'s turn`, 'The computer is playing for them'];
    if (session.online && !session.isOnline(v.turn)) return [`Waiting for ${v.players[v.turn].name}`, session.isHost ? 'They’re away. Menu has ways to carry on' : session.told ? 'They’re away. We’ve notified them' : 'They’re away. The game will wait'];
    const newest = v.log.at(-1);
    return [`${v.players[v.turn].name}'s turn`, newest ? `${nameOf(v, newest.seat)} ${newest.text.replace(/^starts/, newest.seat === v.seat ? 'start' : 'starts')}` : ''];
  }
  if (mustPlay(v)) return [`Play the ${cardName(v.mustPlay, rulesOf(v)).replace(/ note$/, '')}`, 'Use it this turn, or put it back'];
  if (v.drawn) return ['Your turn', selected.length === 1 ? 'Play it, or tap the discards' : 'Play if you can, then discard one card'];
  if (!canDraw(stockOf(v))) return ['Your turn', 'Nothing to pick up. Play if you can, then discard one card'];
  return ['Your turn. Pick up a card', recent];
}

function gamePage() {
  const v = session.view;
  const { seat } = v;
  const rules = rulesOf(v);
  const covered = session.online && session.isCovered(seat);
  const mine = v.phase === 'play' && v.turn === seat && !covered;
  const hand = v.hands[seat];
  const own = hasPile(v, seat);
  const hints = help().fits;
  const sum = totals(v);
  const drawable = mine && canDraw(stockOf(v));
  const canPlay = mine && !drawable;
  const canTop = mine && !v.drawn && v.discardCount > 0;
  const top = v.discard[0];
  const canDrop = readyToDiscard(v, mine, drawable);
  const readable = canPlay && readPiles(selected, rules).length > 0;
  const [headline, detail] = statusText(v);
  const offline = session instanceof OnlineGame && !session.connected;

  return h('main.game', null,
    h('header.top', null,
      h('b', null, `${rules.key} major`, h('small', null, `${capital(noteName(rules.wild, rules))} is wild`)),
      h('span', null, `Round ${v.round}`, h('span.of', null, ` of ${v.rounds ?? ROUNDS}`), v.story !== undefined && h('small', null, `Goal: ${Math.min(goalCount(v), STORY[v.story].goal.need)} of ${STORY[v.story].goal.need}`)),
      canReact() && h('button.link.react', { key: 'react', 'aria-label': 'React', 'aria-expanded': String(picking), onclick: () => { picking = !picking; render(); } }, '🙂'),
      h('button.link', { key: 'menu', onclick: () => menuDialog(v) }, 'Menu')),
    h('ul.players', null, v.players.map((p, i) => {
      const gone = v.gone?.[i];
      const away = !gone && session.online && !session.isOnline(i) && !session.isCovered(i);
      return h(`li.player${v.phase === 'play' && v.turn === i ? '.turn' : ''}${away || gone ? '.away' : ''}`, { 'data-seat': i },
        h('b', null, nameOf(v, i)),
        h('span', null, `${gone ? 'left' : away ? 'away' : `${v.counts[i]} card${v.counts[i] === 1 ? '' : 's'}`}, ${points(sum[i] + (v.phase === 'play' ? v.fine[i] : 0))}`, h('i', null, ' points')));
    })),
    h('section.table', { 'aria-label': 'Table' },
      v.piles.length
        ? h('div.piles', null, v.piles.map((p) => {
          const one = canPlay && selected.length === 1;
          const fits = one && own && addOptions(p, selected[0], rules).length > 0;
          return h(`button.pile${p.cards.length > 7 ? '.long' : ''}${fits && hints ? '.fits' : ''}`, { key: `pile-${p.id}`, 'data-sunk': isHomeSet(p, rules), disabled: hints ? !fits : !one, 'aria-label': `${nameOf(v, p.owner)}: ${pileName(p, rules)}${p.cards.some((_, i) => isWild(p, i, rules)) ? ', with a wild to take' : ''}`, onclick: () => addSelected(v, p) },
            h('span.owner', null, nameOf(v, p.owner), p.type === 'chord' && h('b', null, chordName(p, rules))), pileCards(p, v, true));
        }))
        : h('p.empty-note', null, `No piles yet. Put down three of one note, all different lengths, ${v.level === 1 ? 'or three neighbours' : `three neighbours in ${rules.key} major`}${v.level > 2 ? ', or a chord' : ''}${v.level === 1 ? '' : ', all'} in one length.`)),
    h('section.tray', { 'aria-label': 'Your hand' },
      picking && canReact() && reactions(),
      h('div.status', null,
        h('p', { role: 'status' }, offline ? 'Reconnecting…' : headline, h('small', null, detail)),
        h('div.stock', null,
          deckButton(v, drawable),
          top === undefined
            ? h('button.card.empty', { key: 'discard', disabled: !canDrop, 'aria-label': 'Discard here', onclick: () => discardSelected() })
            : h('div.heap', null, underTop(v), lay(cardEl(top, { v, tag: 'button', key: 'discard', 'data-zone': 'top', disabled: !canTop && !canDrop, onclick: () => (canDrop ? discardSelected() : session.send({ t: 'draw', from: 'discard' })) }), top)))),
      handEl(v, hand),
      covered ? h('div.actions', null, h('button.btn.main', { key: 'back', onclick: takeOver }, 'Take over')) : h('div.actions', null,
        h('button.btn.sort', { key: 'sort', 'aria-label': sortBy === 'suit' ? 'Sort by note' : 'Sort by length', onclick: () => { sortBy = sortBy === 'suit' ? 'rank' : 'suit'; store.set('sort', sortBy); render(); } }, 'Sort'),
        h(`button.btn${readable ? '.main' : ''}`, { key: 'meld', disabled: !readable, onclick: () => putDown(v) }, 'Put down'),
        finishButton(v, mine, drawable))));
}

/** Leaves a discard slightly crooked. The 3D table does the same with its own cards. */
function lay(el, id) {
  const { turn, x, y } = restOf(id);
  el.style.setProperty('--turn', `${-turn}rad`); // the table counts turns the other way
  el.style.setProperty('--shift', `calc(var(--card-w) * ${x}) calc(var(--card-w) * ${y})`);
  return el;
}

/** The edges of the cards below the top discard. */
const underTop = (v) => Array.from({ length: Math.min(3, v.discardCount - 1) }, (_, i) => {
  const el = lay(h('span.card.under', { 'aria-hidden': 'true' }), i - v.discardCount);
  el.style.backgroundImage = picture('blank', cardBlank);
  return el;
}).reverse();

function deckButton(v, drawable) {
  const el = h(`button.card${v.deckCount ? '' : '.empty'}`, { key: 'deck', 'data-deck': v.deckCount, disabled: !drawable, 'aria-label': `Pick up from the deck, ${v.deckCount} left`, onclick: () => session.send({ t: 'draw', from: 'deck' }) });
  if (v.deckCount) el.style.backgroundImage = picture('back', cardBack);
  return el;
}

/** One card is chosen and could end the turn, with the button or a tap on the discards. */
const readyToDiscard = (v, mine, drawable) => mine && !drawable && !mustPlay(v) && selected.length === 1;
const discardSelected = () => session.send({ t: 'discard', card: selected[0] });

function finishButton(v, mine, drawable) {
  if (mine && mustPlay(v)) return h('button.btn', { key: 'finish', onclick: () => session.send({ t: 'putBack' }) }, 'Put back');
  const ready = readyToDiscard(v, mine, drawable);
  return h(`button.btn${ready ? '.main' : ''}`, { key: 'finish', disabled: !ready, onclick: discardSelected }, 'Discard');
}

function handEl(v, hand) {
  const el = h('div.hand', null, sortHand(hand, v).map((c) => {
    const card = cardEl(c, {
      v,
      tag: 'button',
      key: `card-${c}`,
      'data-zone': 'hand',
      'aria-pressed': String(selected.includes(c)),
      onclick: () => {
        if (soundOn()) play([['pick']]);
        selected = selected.includes(c) ? selected.filter((x) => x !== c) : [...selected, c];
        render();
      },
    });
    if (v.drawnCard === c) card.classList.add('new');
    return card;
  }));
  el.style.setProperty('--n', hand.length);
  return el;
}

function scoreTable(v) {
  const sum = totals(v);
  return h('div.scroll', null, h('table', null,
    h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Round'), v.players.map((_, i) => h('th', { scope: 'col' }, nameOf(v, i))))),
    h('tbody', null,
      h('tr.total', null, h('th', { scope: 'row' }, 'Total'), sum.map((n) => h('td', null, h('b', null, points(n))))),
      v.scores.map((row, r) => h('tr', null, h('td', null, `${r + 1} (${KEYS[r]})`), row.map((n) => h('td', null, n === null ? '–' : points(n))))))));
}

function menuDialog(v) {
  openDialog('menu',
    h('h2', null, 'Scores'),
    scoreTable(v),
    h('p', null, `${v.deckCount} cards left in the deck.`),
    h('h2', null, 'Last moves'),
    h('ul.log', null, v.log.slice(-8).reverse().map((l) => h('li', null, `${nameOf(v, l.seat)}: ${l.text}`))),
    h('button.btn.main', { onclick: () => $dialog.close() }, 'Back to the game'),
    session.cup && h('button.btn', { onclick: () => session.show('cup') }, 'See the tournament'),
    h('button.btn', { key: 'stats', onclick: statsDialog }, 'Stats and rewards'),
    h('button.btn', { onclick: rulesDialog }, 'How to play'),
    session.isHost && h('button.btn', { key: 'missing', onclick: missingDialog }, 'Someone missing?'),
    session instanceof OnlineGame && alertsButton(),
    h('button.btn', { onclick: settingsDialog }, 'Settings'),
    h('button.btn', { onclick: goHome }, session instanceof OnlineGame ? 'Leave the table' : 'Save and leave'));
}

/** Who wins a round that nobody can finish. */
function stuckText(v) {
  const won = wonRound(v, v.scores.length - 1);
  if (won.length > 1) return `${listOf(won.map((i) => nameOf(v, i)))} have the lowest hand, so they share the round.`;
  return won[0] === v.seat ? 'You have the lowest hand, so you win the round.' : `${nameOf(v, won[0])} has the lowest hand, so they win the round.`;
}

function resultDialog(v) {
  const over = v.phase === 'gameEnd';
  let title;
  let tieBreak;
  if (over) {
    const best = leaders(v);
    const tied = lowest(v);
    if (tied.length > best.length) {
      const won = roundsWon(v);
      tieBreak = `Tied on ${points(totals(v)[best[0]])} points, so most rounds won decides it. ${tied.map((i) => `${nameOf(v, i)}: ${won[i]}`).join(', ')}.`;
    }
    if (best.length > 1) title = `${best.map((i) => nameOf(v, i)).join(' and ')} tie for the win`;
    else title = best[0] === v.seat ? 'You win the game!' : `${nameOf(v, best[0])} wins the game`;
  } else if (v.stuck) title = v.stuck === 'reshuffles' ? 'Nobody went out' : 'Nobody can go out';
  else if (v.winner === null) title = `Round ${v.round}: nobody went out`;
  else title = v.winner === v.seat ? 'You went out!' : `${nameOf(v, v.winner)} went out`;
  const host = !(session instanceof OnlineGame) || session.isHost;
  const foe = over && STORY[v.story];
  const beaten = foe && beat(v);
  const won = foe && passed(v);
  const next = won && STORY[v.story + 1];
  if (won) title = `Level ${v.story + 1} done!`;
  else if (beaten) title = `You beat ${foe.name}, but missed the goal`;
  const goal = STORY[v.story]?.goal;
  const cup = cupPlace();
  let cupNote;
  if (cup && !over) cupNote = cup.next && `${places(cup.table.size) === 2 ? 'The top two go' : 'The winner goes'} through to ${theStage(cup.next.name)}.`;
  else if (cup?.next) {
    title = cup.through ? `You’re through to ${theStage(cup.next.name)}!` : 'You’re out of the tournament';
    cupNote = `You finished ${ordinal(cup.place)} in ${cup.table.name}. ${cup.through ? '' : 'Stay and see who wins.'}`;
  } else if (cup) title = title.replace(/the game!?$/, 'the tournament!').replace(/tie for the win$/, 'share the tournament');

  openDialog('result',
    foe ? h('div.meet', null, faceEl(foe), h('h2', null, title)) : h('h2', null, title),
    foe && h('p', null, !won ? 'Win the game and meet the goal in one go to move up.' : next ? `${next.name} is up next.` : 'You’ve finished every level. The story is yours.'),
    goal && h('p.goal', null, h('b', null, goal.text), ` You have ${goalCount(v)} of ${goal.need}.`),
    v.stuck && h('p', null, `${v.stuck === 'reshuffles' ? 'The deck has been reshuffled six times, so the round ends.' : 'No card fits on the piles, and nobody has enough left for a new one.'} ${stuckText(v)}`),
    cupNote && h('p', null, cupNote),
    tieBreak && h('p', null, tieBreak),
    session.news?.length > 0 && h('ul.news', { 'aria-label': 'New for you' }, session.news.map(([icon, what, name]) => h('li', null, h('span', { 'aria-hidden': 'true' }, icon), h('span', null, h('small', null, what), h('b', null, name))))),
    canReact() && reactions(),
    h('div.left', null, v.hands.map((cards, i) => cards.length > 0 && h('div', null,
      h('b', null, `${nameOf(v, i)}: ${points(handPoints(cards, rulesOf(v)))} points left in hand`),
      sortHand(cards, v).map((c) => cardEl(c, { v }))))),
    scoreTable(v),
    h('button.link', { key: 'stats', onclick: statsDialog }, 'Stats and rewards'),
    h('div.finish', null, foe
      ? [next && h('button.btn.main', { onclick: () => { goHome(); foeDialog(v.story + 1); } }, `Meet ${next.name}`),
        !next && h(won ? 'button.btn' : 'button.btn.main', { onclick: () => { closeDialog(); session.again(); } }, won ? 'Play again' : 'Try again'),
        h('button.btn', { onclick: goHome }, 'Back to the story')]
      : over && cup
      ? h('button.btn.main', { onclick: () => session.show('cup') }, 'See the tournament')
      : over
      ? [host ? h('button.btn.main', { onclick: () => { closeDialog(); session.again(); } }, 'Play again') : h('p', null, `${session.players[session.host]} can start another game.`),
        h('button.btn', { onclick: goHome }, 'Home')]
      : h('button.btn.main', { onclick: () => session.send({ t: 'next' }) }, `Start round ${v.round + 1}: ${KEYS[v.round]} major`)));
}

let resultTimer;
function render() {
  if (!session) return show(place === 'story' ? storyPage() : homePage());
  if (session.page === 'cup') return show(cupPage());
  if (!session.view) return show(lobbyPage());
  show(gamePage());
  // Only build the result once, so a player joining or leaving does not reset its scroll.
  clearTimeout(resultTimer);
  if (session.view.phase === 'play' || dialogKind) return;
  // Let the last discard land before covering the table.
  const wait = table3d?.settling() ?? 0;
  if (!wait) return resultDialog(session.view);
  resultTimer = setTimeout(() => { const v = tableView(); if (v && v.phase !== 'play' && !dialogKind) resultDialog(v); }, wait + 500);
}

const query = new URLSearchParams(location.search);
const invited = query.get('room')?.toUpperCase();
const watched = query.get('watch')?.toUpperCase();
if (/^[A-Z]{5}$/.test(watched)) watchRoom(watched);
if (invited && /^[A-Z]{5}$/.test(invited)) {
  setup.code = invited;
  if (store.get('name')) joinRoom(invited);
}
render();
if (invited && !session) {
  onlineDialog();
  document.getElementById('name').focus();
  toast(`Type your name, then tap Join for room ${invited}.`);
}

startScene();

// An iPhone app on the Home Screen can keep the wrong height after the phone is turned. Its screen size is always right,
// so use that, and look again once the turn has finished.
function fitScreen() {
  const [short, long] = [screen.width, screen.height].sort((a, b) => a - b);
  const [w, height] = matchMedia('(orientation: landscape)').matches ? [long, short] : [short, long];
  const fills = navigator.standalone && Math.abs(innerWidth - w) < 2;
  if (fills) document.documentElement.style.setProperty('--screen-h', `${height}px`);
  else document.documentElement.style.removeProperty('--screen-h');
  if (tableView() && scrollY) scrollTo(0, 0);
  table3d?.check();
}
const fitSoon = () => { for (const ms of [0, 100, 350, 800, 1500]) setTimeout(fitScreen, ms); };
addEventListener('resize', fitSoon);
addEventListener('orientationchange', fitSoon);
addEventListener('pageshow', fitSoon);
fitScreen();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
