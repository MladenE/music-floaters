// Plays the real rules with the real computer players: npm run balance:engine [games at each level, default 200]
// Two Normal players a game, neither aiming for the skill goal. Compare with the model in balance.mjs. Results: docs/Balance.md
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { apply, newGame, totals, viewFor } from '../public/engine.js';
import { LEVELS } from '../public/theory.js';
import { botAction } from '../public/bot.js';
import { STORY, goalMet } from '../public/story.js';

function play({ level, games }) {
  const out = { level, games, turns: [], set: 0, run: 0, chord: 0, stuck: 0, goal: 0, both: 0, scores: [] };
  for (let i = 0; i < games; i++) {
    let s = { ...newGame([{ name: 'A', bot: 'normal' }, { name: 'B', bot: 'normal' }], Math.random, { level }), story: level - 1 };
    while (s.phase !== 'gameEnd') {
      const a = s.phase === 'play' ? botAction(viewFor(s, s.turn)) : { t: 'next' };
      if (a.t === 'meld') out[a.as.type]++;
      s = apply(s, s.turn, a);
      if (s.phase !== 'play' && s.stuck && a.t !== 'next') out.stuck++;
    }
    for (const r of s.history) out.turns.push((r.turns[0] + r.turns[1]) / 2);
    const [me, them] = totals(s);
    const met = goalMet(s, 0);
    if (met) out.goal++;
    if (met && me < them) out.both++;
    out.scores.push(me);
  }
  return out;
}

if (!isMainThread) parentPort.postMessage(workerData.map(play));
else {
  const games = Number(process.argv[2]) || 200;
  const threads = Math.max(1, availableParallelism() - 1);
  const share = Math.ceil(games / threads);
  const parts = await Promise.all(Array.from({ length: threads }, () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: Object.keys(LEVELS).map((level) => ({ level: Number(level), games: share })) });
    worker.on('message', resolve);
    worker.on('error', reject);
  })));
  const percent = (n, of) => `${((100 * n) / of).toFixed(0)}%`;
  const at = (list, part) => list.sort((a, b) => a - b)[Math.floor(list.length * part)];
  console.table(Object.fromEntries(Object.keys(LEVELS).map((_, i) => {
    const all = parts.map((p) => p[i]);
    const sum = (key) => all.reduce((n, x) => n + x[key], 0);
    const [turns, scores] = ['turns', 'scores'].map((key) => all.flatMap((x) => x[key]));
    const piles = sum('set') + sum('run') + sum('chord');
    return [`Level ${i + 1}`, {
      'turns each': at(turns, 0.5), 'sets / runs / chords': [sum('set'), sum('run'), sum('chord')].map((n) => percent(n, piles)).join(' / '),
      'nobody went out': percent(sum('stuck'), turns.length), [`goal met`]: percent(sum('goal'), sum('games')), 'goal met and won': percent(sum('both'), sum('games')),
      'score, best tenth': at(scores, 0.1), 'score, middle': at(scores, 0.5), goal: STORY[i].goal.text,
    }];
  })));
}
