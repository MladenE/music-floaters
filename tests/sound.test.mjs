import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, newGame, readPiles, viewFor } from '../public/engine.js';
import { botAction } from '../public/bot.js';
import { rulesFor, cardOf } from '../public/theory.js';
import { SOUNDS, soundsFor, tuneOf } from '../public/sound.js';

test('every move in a full game is heard, by every player', () => {
  const heard = {};
  for (let n = 0; n < 6; n++) {
    let g = newGame(['A', 'B', 'C'].map((name) => ({ name })), Math.random, { level: n + 1 });
    assert.equal(soundsFor(null, viewFor(g, 0))[0][0], 'deal');
    while (g.phase !== 'gameEnd') {
      const action = g.phase === 'play' ? botAction(viewFor(g, g.turn)) : { t: 'next' };
      const next = apply(g, g.turn, action);
      for (let seat = 0; seat < 3; seat++) {
        const names = soundsFor(viewFor(g, seat), viewFor(next, seat)).map(([name]) => name);
        for (const name of names) { assert.ok(SOUNDS[name], name); heard[name] = (heard[name] ?? 0) + 1; }
        const want = { draw: action.from === 'discard' ? 'take' : 'draw', discard: 'discard', putBack: 'draw', next: 'deal' }[action.t];
        if (want) assert.ok(names.includes(want), `${JSON.stringify(action)} gave ${names}`);
        else assert.ok(names.includes('lay') || names.includes('sink'), `${JSON.stringify(action)} gave ${names}`);
        assert.equal(names.includes('turn'), next.phase === 'play' && next.turn === seat && (g.turn !== seat || action.t === 'next'));
        assert.deepEqual(soundsFor(viewFor(next, seat), viewFor(next, seat)), []); // the same table again is silent
      }
      g = next;
    }
  }
  for (const name of ['float', 'pile', 'roundWon', 'roundLost', 'gameWon', 'gameLost']) assert.ok(heard[name], `${name} was never heard`);
});

test('a pile plays its own notes, and a wild plays the note it stands for', () => {
  const G = rulesFor(3, 2); // G is wild
  const tune = (cards, type) => tuneOf(readPiles(cards, G).find((p) => p.type === type), G);
  assert.deepEqual(tune([cardOf(2, 4), cardOf(0, 7), cardOf(2, 11)], 'chord').together, true);
  assert.deepEqual(tune([cardOf(2, 2), cardOf(0, 7), cardOf(2, 6)], 'run'), { notes: [2, 4, 6], lengths: [2, 2, 2], together: false });
  assert.deepEqual(tune([cardOf(3, 11), cardOf(3, 7), cardOf(0, 11)], 'set'), { notes: [11, 11, 11], lengths: [0, 1, 3], together: false });
});
