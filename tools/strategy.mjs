// Finds the best tactics by playing them against the Normal computer player.
//   node tools/strategy.mjs [rounds per test, default 1500] [--write]
// Set LEVEL to 1 to 6 for that level's rules, default 4. Set SEED to any number for a different set of deals.
// One seat uses the tactic, the others play Normal, on the same deals each time. The key and seat rotate evenly.
// --write saves the result to docs/Strategy results.md.
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { apply, handPoints, newGame, viewFor } from '../public/engine.js';
import { LEVELS, rulesOf } from '../public/theory.js';
import { NORMAL, STYLES, botAction } from '../public/bot.js';

const level = Number(process.env.LEVEL) || 4;
const { rounds: KEYS } = LEVELS[level];

const TACTICS = [
  // [group, what the tactic is, changes to the Normal style]
  ['Baseline', 'Normal computer player', {}],
  ['When to put cards down', 'Hold every pile until you can go out', { hold: 'all' }],
  ['When to put cards down', 'Hold every pile until you can go out or someone has 4 cards or fewer', { hold: 'all', danger: 4 }],
  ['When to put cards down', 'Hold wilds until you can go out or someone has 3 cards or fewer', { hold: 'wilds', danger: 3 }],
  ['When to put cards down', 'Hold wilds until you can go out or someone has 4 cards or fewer', { hold: 'wilds', danger: 4 }],
  ['Swapping cards on the table', 'Never swap', { swaps: false }],
  ['Taking the visible discard', 'Never take it', { take: 'never' }],
  ['Taking the visible discard', 'Take it whenever it can be played', { take: 'always' }],
  ['Choosing a discard', 'Ignore points, only keep cards that go together', { points: 0 }],
  ['Choosing a discard', 'Lean towards throwing long notes', { points: 1.75 }],
  ['Choosing a discard', 'Always throw the longest note', { points: 50 }],
  ['Choosing a discard', 'Ignore whether it helps the next player', { guard: 0 }],
  ['Choosing a discard', 'Strongly avoid cards that fit the table', { guard: 10 }],
  ['What to collect', 'Favour matching notes', { pair: 8, near: [2, 1, 0] }],
  ['What to collect', 'Favour sequences', { pair: 3, near: [5, 4, 1] }],
  ['What to collect', 'Only keep notes one or two apart', { near: [3, 2, 0] }],
  ['What to collect', 'Ignore chords', { chord: 0 }],
  ['What to collect', 'Favour chords', { chord: 6 }],
  ...(process.env.TRY ? JSON.parse(process.env.TRY).map((x) => ['Trying', JSON.stringify(x), x]) : []),
  ['Computer levels', 'Easy', STYLES.easy],
  ['Computer levels', 'Hard', STYLES.hard],
];

function rngFrom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Plays single rounds. `edge` is the others' average points minus the tactic's, so higher is better. */
function trial({ players, style, rounds, seed }) {
  const edges = [];
  let outs = 0;
  for (let i = 0; i < rounds; i++) {
    const rng = rngFrom(seed + i * 7919);
    let s = newGame(Array.from({ length: players }, (_, n) => ({ name: `P${n}`, bot: 'normal' })), rng, { level });
    // Same deal, different key, so every round of a real game is covered equally.
    s.round = (i % KEYS) + 1;
    const seat = Math.floor(i / KEYS) % players;
    while (s.phase === 'play') {
      const a = botAction(viewFor(s, s.turn), s.turn === seat ? style : NORMAL);
      s = apply(s, s.turn, a, rng);
    }
    const pts = s.hands.map((h) => handPoints(h, rulesOf(s)));
    edges.push((pts.reduce((x, y) => x + y, 0) - pts[seat]) / (players - 1) - pts[seat]);
    if (s.winner === seat) outs++;
  }
  return { edges, outs };
}

if (!isMainThread) {
  parentPort.on('message', (job) => parentPort.postMessage(trial({ ...workerData, ...job })));
} else {
  const rounds = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || 1500;
  const chunk = 130;
  const jobs = [];
  TACTICS.forEach(([, , change], t) => [2, 3, 4].forEach((players) => {
    for (let done = 0; done < rounds; done += chunk) {
      jobs.push({ t, players, style: { ...NORMAL, ...change }, rounds: chunk, seed: (Number(process.env.SEED) || 0) * 1e6 + 1 + done * 104729 });
    }
  }));
  const results = {};
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 1) }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: {} });
    let job;
    const next = () => {
      job = jobs.shift();
      if (job) worker.postMessage(job);
      else worker.terminate().then(resolve);
    };
    worker.on('error', reject);
    worker.on('message', (r) => {
      const total = (results[`${job.t}/${job.players}`] ??= { deals: new Map(), outs: 0 });
      r.edges.forEach((edge, i) => total.deals.set(`${job.seed}/${i}`, edge));
      total.outs += r.outs;
      next();
    });
    next();
  })));

  // Each deal is compared with what Normal scored from the same seat with the same cards, which removes most of the luck.
  const cell = (t, players) => {
    const { deals, outs } = results[`${t}/${players}`];
    const base = results[`0/${players}`].deals;
    const gains = [...deals].map(([key, edge]) => edge - base.get(key));
    const mean = gains.reduce((x, y) => x + y, 0) / gains.length;
    const variance = gains.reduce((x, y) => x + (y - mean) ** 2, 0) / gains.length;
    return { mean, margin: 1.96 * Math.sqrt(variance / gains.length), outs: (100 * outs) / gains.length };
  };
  const signed = (n) => (n >= 0 ? '+' : '−') + Math.abs(n).toFixed(1);
  const show = ({ mean, margin, outs }) => `${signed(mean)} ±${margin.toFixed(1)} (${outs.toFixed(0)}%)`;
  const lines = [];
  let group;
  TACTICS.forEach(([g, name], t) => {
    if (g !== group) {
      lines.push('', `### ${g}`, '', '| Tactic | 2 players | 3 players | 4 players |', '| --- | --- | --- | --- |');
      group = g;
    }
    lines.push(`| ${name} | ${[2, 3, 4].map((p) => show(cell(t, p))).join(' | ')} |`);
  });
  console.log(lines.join('\n'));
  if (process.argv.includes('--write')) {
    writeFileSync(new URL('../docs/Strategy results.md', import.meta.url), `# Strategy results

Rules: [[Rules]] · Numbers: [[Balance]]

Made by \`npm run strategy\` with level ${level} rules. ${Math.ceil(rounds / chunk) * chunk} rounds for each tactic and number of players, against Normal computer players.

- **First number:** points gained (+) or lost (−) per round compared with playing Normal, with its margin of error. If the margin is bigger than the number, there is no clear difference
- **Brackets:** how often the tactic went out first
${lines.join('\n')}
`);
  }
}
