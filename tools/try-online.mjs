// Plays a full online game against a running `npm run dev`: node tools/try-online.mjs [http://localhost:8787]. Set LEVEL to 1 to 6, default 5.
import assert from 'node:assert/strict';
import { botAction } from '../public/bot.js';

const base = process.argv[2] || 'http://localhost:8787';
const level = Number(process.env.LEVEL) || 5;
const { code } = await (await fetch(`${base}/api/rooms`, { method: 'POST' })).json();
const open = (room, name, token = crypto.randomUUID()) => new Promise((resolve) => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/api/rooms/${room}`);
  const p = { ws, token, msgs: [], wake: null };
  ws.onmessage = (e) => { p.msgs.push(JSON.parse(e.data)); p.wake?.(); };
  ws.onopen = () => { ws.send(JSON.stringify({ t: 'join', name, token })); resolve(p); };
});
const until = async (p, ok) => {
  for (;;) {
    const i = p.msgs.findIndex(ok);
    if (i >= 0) return p.msgs.splice(0, i + 1).at(-1);
    await new Promise((r, no) => { const t = setTimeout(() => no(new Error('timed out')), 5000); p.wake = () => { clearTimeout(t); r(); }; });
  }
};
const send = (p, m) => p.ws.send(JSON.stringify(m));

const lost = await open('ZZZZZ', 'Lost');
assert.equal((await until(lost, (m) => m.t === 'gone')).t, 'gone');

const a = await open(code, 'Ann');
await until(a, (m) => m.players?.length === 1);
let b = await open(code, 'Ann');
let m = await until(b, (x) => x.players?.length === 2);
assert.deepEqual(m.players, ['Ann', 'Ann 2']);
send(b, { t: 'start' });
assert.match((await until(b, (x) => x.t === 'error')).text, /host/);
send(a, { t: 'start', level });
m = await until(a, (x) => x.view);
assert.equal(m.view.hands[1], null);
assert.equal(JSON.stringify(m).includes(a.token), false);
let mb = await until(b, (x) => x.view);

const wrong = m.view.turn === 0 ? b : a;
send(wrong, { t: 'draw', from: 'deck' });
assert.match((await until(wrong, (x) => x.t === 'error')).text, /not your turn/);

b.ws.close();
await until(a, (x) => x.online && !x.online[1]);
b = await open(code, 'ignored', b.token);
mb = await until(b, (x) => x.view);
assert.equal(mb.seat, 1);
m = await until(a, (x) => x.online?.[1]);

let moves = 0;
while (m.view.phase !== 'gameEnd') {
  const { turn, phase } = m.view;
  const p = turn === 0 ? a : b;
  const mine = turn === 0 ? m : mb;
  send(p, phase === 'play' ? botAction(mine.view) : { t: 'next' });
  [m, mb] = await Promise.all([until(a, (x) => x.view || x.t === 'error'), until(b, (x) => x.view || x.t === 'error')]);
  assert.ok(m.view, m.text);
  moves++;
}
const late = await open(code, 'Late');
assert.match((await until(late, (x) => x.t === 'gone')).text, /already started/);
assert.equal(m.view.level, level);
console.log(`Online game finished at level ${level}: ${m.view.scores.length} rounds, ${moves} moves`);
process.exit(0);
