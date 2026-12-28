import test from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, KINDS, cardName, cardOf, chordName, chordNotes, noteName, pitchNamed, points, rootLabel, rulesFor, stavePlace } from '../public/theory.js';

const scale = (round) => { const r = rulesFor(2, round); return r.scale.map((n) => r.names[n]).sort().join(' '); };

test('every key uses each letter once', () => {
  for (let round = 1; round <= 13; round++) {
    const { scale: pitches, names, key } = rulesFor(2, round);
    assert.equal(new Set(pitches.map((p) => names[p][0])).size, 7, key);
  }
  assert.equal(scale(3), 'A B♭ C D E F G');
  assert.equal(scale(12), 'A♯ B C♯ D♯ E♯ F♯ G♯');
});

test('the wild is the home note, low C first and high C last', () => {
  assert.deepEqual(KEYS.map((_, i) => rulesFor(1, i + 1).wild), [0, 7, 5, 2, 10, 9, 3, 4, 8, 11, 1, 6, 12]);
  assert.deepEqual([noteName(0, rulesFor(1, 1)), noteName(12, rulesFor(1, 13)), noteName(10, rulesFor(1, 3))], ['low C', 'high C', 'B♭']);
  assert.equal(cardName(cardOf(3, 5), rulesFor(1, 12)), 'E♯ eighth note');
});

test('notes sit in the right place on the stave', () => {
  const place = (note, round) => stavePlace(note, rulesFor(1, round));
  assert.deepEqual([place(0, 1), place(12, 1), place(11, 1), place(10, 3), place(10, 2), place(5, 12)], [0, 7, 6, 6, 5, 2]);
});

test('chords are spelled in thirds', () => {
  const c = (root, kind, round = 1) => [chordName({ root: pitchNamed(root), kind }, rulesFor(6, round)), chordNotes({ root: pitchNamed(root), kind }, rulesFor(6, round)).join(' ')];
  assert.deepEqual(c('A', 'm7'), ['Am7', 'A C E G']);
  assert.deepEqual(c('G', 'dom9'), ['G9', 'G B D F A']);
  assert.deepEqual(c('B♭', 'major', 2), ['B♭ major', 'B♭ D F']); // outside G major, so its usual name
  assert.deepEqual(c('A♯', 'minor', 12), ['A♯ minor', 'A♯ C♯ E♯']); // inside F♯ major
  assert.deepEqual([rootLabel(10, rulesFor(5, 2)), rootLabel(10, rulesFor(5, 3)), rootLabel(5, rulesFor(5, 2))], ['A♯ / B♭', 'B♭', 'F']);
  for (let round = 1; round <= 13; round++) {
    for (let root = 0; root < 12; root++) {
      for (const [kind, { tones }] of Object.entries(KINDS)) {
        const notes = chordNotes({ root, kind }, rulesFor(5, round));
        assert.ok(notes.every((n) => n.length <= 2), notes.join());
        assert.deepEqual(notes.map(pitchNamed), tones.map((t) => (root + t) % 12));
      }
    }
  }
});

test('each level allows the chords it should', () => {
  const kinds = (level) => [...new Set(rulesFor(level, 1).chords.map((c) => c.kind))].sort();
  assert.deepEqual([1, 2].map((l) => rulesFor(l, 1).chords.length), [0, 0]);
  assert.deepEqual(kinds(3), ['major', 'minor']);
  assert.equal(rulesFor(3, 1).chords.length, 6); // C, Dm, Em, F, G, Am
  assert.deepEqual(kinds(5), ['dom7', 'm7', 'maj7', 'major', 'minor']);
  assert.equal(rulesFor(5, 1).chords.length, 60);
  assert.equal(kinds(6).length, Object.keys(KINDS).length);
  for (const { tones } of rulesFor(6, 4).chords) assert.ok(tones.every((p) => rulesFor(6, 4).scale.includes(p)));
});

test('halves read naturally', () => assert.deepEqual([0, 0.5, 1, 12.5].map(points), ['0', '½', '1', '12½']));
