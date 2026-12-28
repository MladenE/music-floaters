import test from 'node:test';
import assert from 'node:assert/strict';
import { leave } from '../public/engine.js';
import { advance, cupOver, cupView, newCup, places, planCup, seatIn, tableSizes } from '../public/cup.js';

const names = (n) => Array.from({ length: n }, (_, i) => `P${i}`);
/** Ends every game being played, with made-up scores. */
function finish(cup, score = () => 1 + Math.floor(Math.random() * 40)) {
  for (const t of cup.stages.flatMap((s) => s.tables)) {
    if (t.game?.phase === 'play') Object.assign(t.game, { phase: 'gameEnd', round: cup.rounds, scores: Array.from({ length: cup.rounds }, () => t.seats.map(score)) });
  }
}

test('five players split 3 and 2, and up to 16 fit', () => {
  assert.deepEqual([5, 6, 7, 9, 13, 16].map(tableSizes), [[3, 2], [3, 3], [4, 3], [3, 3, 3], [4, 3, 3, 3], [4, 4, 4, 4]]);
  assert.deepEqual(planCup(5).map((s) => s.tables.map((t) => t.size)), [[3, 2], [3]]);
});

test('every size of cup reaches one final, with nobody lost on the way', () => {
  for (let n = 5; n <= 16; n++) {
    const stages = planCup(n);
    assert.equal(stages.at(-1).name, 'Final');
    assert.ok(stages.length <= 3);
    stages.slice(1).forEach(({ tables }, i) => {
      const before = stages[i].tables;
      const slots = tables.flatMap((t) => t.slots.map((s) => `${s.from}/${s.place}`));
      assert.deepEqual(slots.sort(), before.flatMap((t, from) => Array.from({ length: places(t.size) }, (_, p) => `${from}/${p}`)).sort());
      for (const t of tables) {
        assert.ok(t.size >= 2 && t.size <= 4 && t.slots.length === t.size);
        // Nobody meets someone from their own group again before the final
        if (tables.length > 1) assert.equal(new Set(t.slots.map((s) => s.from)).size, t.size, `${n} players`);
      }
    });
    const cup = newCup(names(n), 3);
    assert.deepEqual(cup.stages[0].tables.flatMap((t) => t.seats).sort((a, b) => a - b), names(n).map((_, i) => i));
    assert.deepEqual(advance(cup, names(n)), []);
    for (let s = 1; s < stages.length; s++) {
      finish(cup);
      const through = cupView(cup).stages[s - 1].tables.flatMap((t) => t.rows.slice(0, places(t.size)).map((r) => r.player));
      assert.equal(advance(cup, names(n)).length, stages[s].tables.length);
      assert.deepEqual(cup.stages[s].tables.flatMap((t) => t.seats).sort(), through.sort());
      assert.deepEqual(advance(cup, names(n)), []);
    }
    assert.equal(cupOver(cup), false);
    finish(cup);
    assert.ok(cupOver(cup) && cupView(cup).champions.length >= 1);
  }
});

test('the next stage waits for every table', () => {
  const cup = newCup(names(6), 5, undefined, 4);
  Object.assign(cup.stages[0].tables[0].game, { phase: 'gameEnd', scores: [[0, 5, 9]] });
  assert.deepEqual(advance(cup, names(6)), []);
  finish(cup);
  assert.equal(advance(cup, names(6)).length, 1);
  assert.equal(seatIn(cup, cup.stages[1].tables[0].seats[0]).stage, 1);
  // Every stage keeps the level and rounds the host chose
  for (const { tables } of cup.stages) for (const { game } of tables) assert.deepEqual([game.level, game.rounds], [4, 5]);
  assert.equal(cupView(cup).level, 4);
});

test('level players are separated by rounds won, then by lot', () => {
  const cup = newCup(names(6), 3);
  const [t] = cup.stages[0].tables;
  t.game.scores = [[0, 6, 3], [6, 0, 3], [6, 6, 6]]; // 12 each; the third won no rounds
  const [a, b, last] = cupView(cup).stages[0].tables[0].rows.map((r) => t.seats.indexOf(r.player));
  assert.equal(last, 2);
  assert.ok(t.lots[a] < t.lots[b]);
});

test('the shared screen shows no cards', () => {
  const cup = newCup(names(9), 5);
  assert.doesNotMatch(JSON.stringify(cupView(cup)), /hands|deck|discard|drawn/);
});

test('if someone going through leaves, the next best takes their place', () => {
  const cup = newCup(names(8), 3);
  finish(cup);
  const [t] = cup.stages[0].tables;
  const [first, , third] = cupView(cup).stages[0].tables[0].rows.map((r) => r.player);
  t.game = leave(t.game, t.seats.indexOf(first));
  advance(cup, names(8), Math.random, [first]);
  const [final] = cup.stages[1].tables;
  assert.ok(final.seats.includes(third) && !final.seats.includes(first));
});

test('a cup still ends if most people leave', () => {
  const cup = newCup(names(5), 3);
  const out = [0, 1, 2, 3];
  for (const t of cup.stages[0].tables) t.seats.forEach((p, i) => { if (out.includes(p)) t.game = leave(t.game, i); });
  finish(cup);
  advance(cup, names(5), Math.random, out);
  assert.deepEqual(cupView(cup).champions, [4]);
});
