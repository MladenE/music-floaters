import test from 'node:test';
import assert from 'node:assert/strict';
import { CADENCES, SECTIONS, perform, performCadence, sharedSection } from '../public/music.js';

test('the tune fits its bars', () => {
  for (const [name, bars] of Object.entries(SECTIONS)) {
    assert.equal(bars.length, 8);
    bars.forEach(([, ...tune], n) => tune.reduce((end, [, beat, length]) => {
      assert.ok(beat >= end && beat + length <= 4, `${name}${n + 1}`);
      return beat + length;
    }, 0));
  }
});

test('long notes never grind against the chord', () => {
  for (let n = 0; n < 400; n++) {
    const { notes, beats } = perform(n);
    assert.equal(beats, 32);
    for (const x of notes) {
      assert.ok(x.at >= -0.1 && x.at < beats && x.length > 0 && x.note >= 36 && x.note <= 91, JSON.stringify(x));
      if (x.note < 66 || x.length < 0.9) continue;
      // A semitone above a chord note, an octave or more up, is the harsh one, apart from the flat ninth of a dominant.
      for (const y of notes) {
        const together = Math.min(x.at + x.length, y.at + y.length) - Math.max(x.at, y.at);
        if (y.note >= 48 && y.note < 66 && together > 0.6) assert.notEqual(x.note - y.note, 1, `${x.note} over ${y.note} at ${x.at}`);
        if (y.note < 48 && together > 0.6 && (x.note - y.note) % 12 === 1) assert.ok([36, 38, 45].includes(y.note), `${x.note} over ${y.note} at ${x.at}`);
      }
    }
  }
});

test('no two sections in a row are played alike', () => {
  const heard = new Set(Array.from({ length: 200 }, (_, n) => JSON.stringify(perform(n).notes.map((x) => [x.note, Math.round(x.at * 4)]))));
  assert.ok(heard.size > 195, String(heard.size));
});

test('cadences fill their bars, and only a loss turns minor', () => {
  for (const [name, { beats, chords }] of Object.entries(CADENCES)) {
    assert.equal(chords.reduce((end, [, at, length]) => { assert.equal(at, end); return at + length; }, 0), beats, name);
    assert.equal(chords.some(([chord]) => chord === 'Fm7'), name.endsWith('Lost'), name);
    const { notes } = performCadence(name);
    for (const x of notes) {
      assert.ok(x.at < beats && x.note >= 36 && x.note <= 91);
      if (x.note < 66 || x.length < 0.9) continue;
      for (const y of notes) {
        const together = Math.min(x.at + x.length, y.at + y.length) - Math.max(x.at, y.at);
        // Fine if the note is in the chord itself, as with the B flat of a Gm9
        const inChord = notes.some((z) => z.note < 66 && Math.abs(z.at - y.at) < 0.5 && (x.note - z.note) % 12 === 0);
        if (y.note >= 48 && y.note < 66 && together > 0.6 && !inChord) assert.notEqual((x.note - y.note) % 12, 1, `${name}: ${x.note} over ${y.note} at ${x.at}`);
      }
    }
  }
  for (let i = 0; i < 20; i++) { assert.equal(perform(1, Math.random, 'roundLost').name, 'C'); assert.equal(perform(1, Math.random, 'gameWon').name, 'A'); }
});

test('every device in a room works out the same music from the time', () => {
  const long = 32 * 60000 / 68;
  const start = 1.79e12;
  assert.deepEqual(sharedSection(start), sharedSection(start));
  const { n, notes } = sharedSection(start);
  assert.equal(sharedSection((n + 1) * long + 1).n, n + 1);
  assert.ok(notes.every((x) => x.ms > n * long - 100 && x.ms < (n + 1) * long));
  assert.notDeepEqual(notes.map((x) => x.note), sharedSection(start + 4 * long).notes.map((x) => x.note));
});

test('the saxophone only gets the tune, within its range', () => {
  const { notes } = perform(0);
  const tune = notes.filter((x) => x.sax);
  assert.ok(tune.length > 5 && tune.length < notes.length / 2);
  for (let n = 0; n < 60; n++) for (const x of perform(n).notes) if (x.sax) assert.ok(x.sax >= 60 && x.sax <= 82);
});
