// Checks what the host can do about missing players, in a tournament against a server started with
//   npx wrangler dev --port 8787 --var BOT_PAUSE:20
import assert from 'node:assert/strict';
import { botAction } from '../public/bot.js';

const base = 'http://localhost:8787';
const { code } = await (await fetch(`${base}/api/rooms`, { method: 'POST' })).json();
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (ok, what) => { for (let i = 0; i < 500; i++) { if (ok()) return; await sleep(50); } console.error(`Timed out: ${what}`); process.exit(1); };
let playing = true;
const join = async (name, token = crypto.randomUUID()) => {
  const p = { name, token, last: null, errors: [], answered: '' };
  p.ws = new WebSocket(`${base.replace('http', 'ws')}/api/rooms/${code}`);
  p.send = (m) => p.ws.send(JSON.stringify(m));
  p.move = () => {
    const { view, stage, covered, seat } = p.last;
    if (!playing || !view || covered.includes(seat)) return;
    const key = JSON.stringify([stage, view.round, view.phase, view.turn, view.log, view.drawn, view.putBack, view.piles.length, view.gone]);
    if (key === p.answered) return;
    p.answered = key;
    if (view.phase === 'play' && view.turn === view.seat) p.send(botAction(view));
    else if (view.phase === 'roundEnd') p.send({ t: 'next' });
  };
  p.ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.t === 'room') { p.last = m; p.move(); } else if (m.t === 'time') p.time = m; else p.errors.push(m.text); };
  p.ws.onopen = () => p.send({ t: 'join', name, token });
  await until(() => p.last, 'joining');
  return p;
};

const all = [];
for (const name of ['Ann', 'Ben', 'Cat', 'Dev', 'Eve', 'Fay']) all.push(await join(name));
const [ann, ben, cat, dev] = all;
cat.send({ t: 'time', c: 5 });
await until(() => cat.time, 'the time');
assert.ok(cat.time.c === 5 && Math.abs(cat.time.s - Date.now()) < 500);

playing = false;
ann.send({ t: 'start', rounds: 3 });
await until(() => all.every((p) => p.last.view), 'the start');
ben.send({ t: 'missing', player: 2, how: 'out' });
await until(() => ben.errors.length, 'refusing someone who is not the host');
assert.match(ben.errors[0], /host/);

// Ben goes, and the computer takes over. Cat is taken out.
ben.ws.close();
await until(() => !ann.last.online[1], 'Ben leaving');
ann.send({ t: 'missing', player: 1, how: 'computer' });
await until(() => ann.last.covered.includes(1), 'the computer covering for Ben');
ann.send({ t: 'missing', player: 2, how: 'out' });
await until(() => cat.last.out.includes(2) && cat.last.view === null, 'Cat being taken out');
cat.send({ t: 'draw', from: 'deck' });
await until(() => cat.errors.some((e) => /out of this game/.test(e)), 'refusing a move from Cat');

// The host goes too, so somebody else can decide.
ann.ws.close();
await until(() => dev.last.host === 3, 'Dev becoming host');
dev.send({ t: 'missing', player: 0, how: 'computer' });
await until(() => dev.last.covered.includes(0), 'the computer covering for Ann');
playing = true;
[dev, all[4], all[5]].forEach((p) => p.move());
await until(() => dev.last.cup.stages[0].tables.some((t) => t.round > 1 || t.done), 'the game moving on');

// Ben comes back and has his own cards again.
const back = await join('Ben', ben.token);
assert.equal(back.last.covered.includes(1), false);
assert.equal(back.last.host, 1);
assert.ok(back.last.view.hands[back.last.view.seat]);
await until(() => dev.last.cup.stages[0].tables.every((t) => t.done), 'the group stage');
const { stages } = dev.last.cup;
assert.ok(!stages[0].tables.some((t) => t.rows.slice(0, 2).some((r) => r.player === 2)), 'Cat went through');
console.log(stages[0].tables.map((t) => t.rows.map((r) => `${dev.last.players[r.player]}${r.out ? ' (left)' : ` ${r.points}`}`).join(', ')).join(' | '));
await until(() => dev.last.cup.stages[1].tables[0].rows, 'the final');
console.log('Missing players were covered or taken out, and the tournament carried on to the final');
process.exit(0);
