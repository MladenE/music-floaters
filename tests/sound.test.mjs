import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, newGame, viewFor } from '../public/engine.js';
import { botAction } from '../public/bot.js';
import { SOUNDS, soundsFor } from '../public/sound.js';

test('every move in a full game is heard, by every player', () => {
  const heard = {};
  for (let n = 0; n < 6; n++) {
    let g = newGame(['A', 'B', 'C'].map((name) => ({ name })));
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
  for (const name of ['float', 'roundWon', 'roundLost', 'gameWon', 'gameLost']) assert.ok(heard[name], `${name} was never heard`);
});
