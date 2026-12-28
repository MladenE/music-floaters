import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, newGame, viewFor } from '../public/engine.js';
import { STYLES, botAction, canGoOut } from '../public/bot.js';
import { LEVELS } from '../public/theory.js';
import { STORY, goalCount, goalMet } from '../public/story.js';

test('there is one opponent and one goal for each level', () => {
  assert.equal(STORY.length, Object.keys(LEVELS).length);
  assert.equal(new Set(STORY.map((f) => f.name)).size, 6);
  for (const { goal } of STORY) assert.ok(goal.need > 0 && goal.text.includes(String(goal.need)));
});

test('goals count the right things, for the right player', () => {
  const row = (round, more) => ({ round, notes: [0, 0], runs: [0, 0], chords: [0, 0], extended: [0, 0], ...more });
  const count = (story, history, tally) => goalCount({ story, seat: 0, phase: tally ? 'play' : 'roundEnd', round: 9, history, tally });
  assert.equal(count(0, [row(1, { notes: [4, 9] })], row(2, { notes: [3, 0] })), 7);
  assert.equal(count(1, [row(1, { runs: [2, 0] })]), 2);
  assert.equal(count(5, [row(1, { chords: [5, 0], extended: [2, 3] })]), 2);
  // C comes round twice, but is one key. Sets do not count.
  assert.equal(count(3, [row(1, { runs: [1, 0] }), row(2), row(3, { chords: [2, 0] }), row(13, { runs: [1, 0] })]), 2);
  assert.equal(goalMet({ story: 1, seat: 0, phase: 'gameEnd', history: [row(1, { runs: [1, 2] })] }), false);
});

STORY.forEach(({ name, bot }, n) => {
  const level = n + 1;
  const { rounds } = LEVELS[level];
  test(`${name} plays rounds to the end within the rules`, () => {
    assert.ok(STYLES[bot], bot);
    for (const round of bot === 'master' ? [1, 7, 13] : Array.from({ length: 130 }, (_, i) => (i % rounds) + 1)) {
      let s = { ...newGame([{ name: 'You' }, { name, bot }], Math.random, { level }), round };
      for (let moves = 0; s.phase === 'play'; moves++) {
        assert.ok(moves < 3000, 'the round never ends');
        const a = botAction({ ...viewFor(s, s.turn), memory: s.discard }, STYLES[s.turn ? bot : 'normal']);
        if (a.t === 'add' && a.at.index !== undefined) {
          const taken = s.piles.find((p) => p.id === a.pile).cards[a.at.index];
          assert.ok(!s.placed.includes(taken), 'took back a card placed this turn');
        }
        // apply() throws if a move breaks the rules
        s = apply(s, s.turn, a);
      }
    }
  });
});

const nona = (round = 1) => ({ ...newGame([{ name: 'You' }, { name: 'Nona', bot: 'master' }], Math.random, { level: 6 }), round });

test('Nona is only shown what a person in that seat could see', () => {
  const view = viewFor({ ...nona(), turn: 1 }, 1);
  assert.equal(view.hands[0], null);
  assert.equal(view.deck, undefined);
});

test('Nona only says she is about to win when she is, and always says it first', () => {
  let wins = 0;
  for (let n = 0; n < 8; n++) {
    let s = nona(n + 1);
    let warned = false;
    while (s.phase === 'play') {
      const view = viewFor(s, s.turn);
      if (s.turn === 1 && canGoOut(view)) warned = true;
      else if (warned && s.turn !== 1) assert.fail('she warned but did not go out');
      s = apply(s, s.turn, botAction({ ...view, memory: s.discard }, STYLES[s.turn ? 'master' : 'gentle']));
    }
    assert.equal(warned, s.history.at(-1).winner === 1);
    if (warned) wins++;
  }
  assert.ok(wins > 0);
});
