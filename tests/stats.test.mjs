import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, newGame, viewFor, wonRound } from '../public/engine.js';
import { cardOf } from '../public/theory.js';
import { botAction } from '../public/bot.js';
import { NO_STATS, earned, gameStats, record, timeText } from '../public/stats.js';

const run = (suit, from, n) => Array.from({ length: n }, (_, i) => cardOf(suit, from + i));

/** Player 0 holds seven half notes in a row and goes out on their first turn. */
function inOne() {
  let s = newGame([{ name: 'A' }, { name: 'B' }]);
  const hands = [run(1, 2, 7), run(0, 2, 7)];
  s = { ...s, turn: 0, hands, deck: run(2, 2, 12), discard: [cardOf(3, 9)], lastMove: 1000, tally: { ...s.tally, turns: [1, 0] } };
  s = apply(s, 0, { t: 'draw', from: 'deck' }, Math.random, 6000);
  s = apply(s, 0, { t: 'meld', cards: hands[0] }, Math.random, 9_000_000);
  return apply(s, 0, { t: 'discard', card: s.hands[0][0] }, Math.random, 9_010_000);
}

test('out in one is noticed, and a long wait does not count as play', () => {
  const v = viewFor(inOne(), 0);
  assert.deepEqual(v.history, [{ round: 1, winner: 0, won: [0], inOne: true, ms: 135_000, turns: [1, 0], piles: [1, 0], runs: [1, 0], chords: [0, 0], extended: [0, 0], notes: [7, 0], wilds: [0, 0] }]);
  const { stats, rewards } = record({ ...NO_STATS }, v);
  assert.equal(stats.inOne, 1);
  assert.equal(stats.fastest, 135_000);
  assert.deepEqual(rewards, ['first', 'inOne', 'quick']);
});

test('a round is only counted once, and not at all when the computer played it', () => {
  const v = viewFor(inOne(), 0);
  const once = record({ ...NO_STATS }, v).stats;
  const again = record(once, v);
  assert.deepEqual(again.stats, once);
  assert.deepEqual([again.records, again.rewards], [[], []]);
  const covered = record({ ...NO_STATS }, v, { skip: true }).stats;
  assert.equal(covered.rounds, 0);
  assert.equal(record(covered, v).stats.rounds, 0);
});

test('winning a stuck round is a win, but not going out', () => {
  const v = viewFor(inOne(), 0);
  Object.assign(v.history[0], { winner: null, won: [0, 1], inOne: false });
  const { stats, rewards } = record({ ...NO_STATS, won: undefined, out: 4 }, v);
  assert.deepEqual([stats.won, stats.out, stats.run, stats.fastest], [5, 4, 1, null]);
  assert.deepEqual(rewards, []);
  assert.deepEqual(gameStats(v).awards.find((a) => a.key === 'out').seats, [0, 1]);
});

test('stats add up over a whole game', () => {
  let s = newGame([{ name: 'A' }, { name: 'B' }, { name: 'C' }], Math.random, { level: 6 });
  let mine = { ...NO_STATS };
  let now = Date.now();
  while (s.phase !== 'gameEnd') {
    now += 1000;
    s = apply(s, s.turn, s.phase === 'play' ? botAction(viewFor(s, s.turn)) : { t: 'next' }, Math.random, now);
    if (s.phase !== 'play') mine = record(mine, viewFor(s, 1)).stats;
  }
  assert.equal(s.history.length, 13);
  assert.equal(mine.rounds, 13);
  assert.equal(mine.games, 1);
  assert.equal(mine.won, s.scores.filter((r, n) => wonRound(s, n).includes(1)).length);
  assert.equal(mine.chords, s.history.reduce((sum, r) => sum + r.chords[1], 0));
  assert.equal(mine.mostPiles ?? 0, mine.piles);
  assert.equal(mine.lowest, s.scores.reduce((sum, r) => sum + r[1], 0));
  const { ms, awards } = gameStats(viewFor(s, 0));
  assert.equal(ms, mine.ms);
  assert.equal(awards.find((a) => a.key === 'out').value, Math.max(...[0, 1, 2].map((i) => s.history.filter((r) => r.won.includes(i)).length)));
  const late = record({ ...NO_STATS }, viewFor(s, 1)).stats; // someone who only saw the end catches up
  assert.deepEqual({ ...late }, { ...mine });
});

test('a game from before there were stats still plays, and is left out', () => {
  const s = newGame([{ name: 'A' }, { name: 'B' }]);
  for (const key of ['id', 'history', 'tally', 'lastMove']) delete s[key];
  const next = apply(s, s.turn, { t: 'draw', from: 'deck' });
  assert.equal(gameStats(viewFor(next, 0)).awards.length, 0);
  assert.deepEqual(record({ ...NO_STATS }, viewFor(next, 0)).stats, NO_STATS);
  assert.deepEqual(earned(NO_STATS), []);
});

test('times read naturally', () => {
  assert.deepEqual([45_000, 120_000, 125_000, 12_000_000].map(timeText), ['45 s', '2 min', '2 min 5 s', '3 h 20 min']);
});
