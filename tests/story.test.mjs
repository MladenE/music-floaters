import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, newGame, viewFor } from '../public/engine.js';
import { STYLES, botAction, canGoOut } from '../public/bot.js';
import { STORY } from '../public/story.js';

test('the story ends with Reed and then Viola, on Hard', () => {
  assert.deepEqual(STORY.slice(-2).map((f) => [f.name, f.level]), [['Reed', 'Hard'], ['Viola', 'Hard']]);
  assert.ok(STORY.slice(0, -2).every((f) => f.level !== 'Hard'));
});

for (const { name, bot } of STORY) {
  test(`${name} plays rounds to the end within the rules`, () => {
    assert.ok(STYLES[bot], bot);
    for (const round of bot === 'master' ? [1, 7, 13] : Array.from({ length: 130 }, (_, i) => (i % 13) + 1)) {
      let s = { ...newGame([{ name: 'You' }, { name, bot }]), round, floater: round };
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
}

test('Viola is only shown what a person in that seat could see', () => {
  const s = newGame([{ name: 'You' }, { name: 'Viola', bot: 'master' }]);
  const view = viewFor({ ...s, turn: 1 }, 1);
  assert.equal(view.hands[0], null);
  assert.equal(view.deck, undefined);
});

test('Viola only says she is about to win when she is, and always says it first', () => {
  let wins = 0;
  for (let n = 0; n < 8; n++) {
    let s = { ...newGame([{ name: 'You' }, { name: 'Viola', bot: 'master' }]), round: n + 1, floater: n + 1 };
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
