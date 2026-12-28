// Notes, keys and chords. Pure functions, shared by the rules, the computer players and the screens.
// A card is a number 0-51: length = floor(card / 13), note = card % 13, from low C (0) to high C (12).
// A pitch is a note without its octave, 0-11, so low C and high C are both 0.

export const LENGTHS = ['whole', 'half', 'quarter', 'eighth'];
export const BEATS = [4, 2, 1, 0.5];
export const HIGH_C = 12;

export const noteOf = (c) => c % 13;
export const lengthOf = (c) => Math.floor(c / 13);
export const pitchOf = (c) => (c % 13) % 12;
export const cardOf = (length, note) => length * 13 + note;

/** What each story level allows. Levels keep the piles before them, unless stated here. */
export const LEVELS = {
  1: { name: 'Reading notes', rounds: 3, about: 'Sets, and runs of any neighbouring notes, such as C, C♯, D.' },
  2: { name: 'Scales', rounds: 5, about: 'Runs must follow the scale of the round’s key.' },
  3: { name: 'Chords', rounds: 5, about: 'Adds major and minor chords that fit the key.' },
  4: { name: 'Every key', rounds: 13, about: 'The same piles, in all 13 rounds.' },
  5: { name: 'Naming chords', rounds: 5, about: 'Chords on any root, plus 7ths. You name each one.' },
  6: { name: 'Bigger chords', rounds: 13, about: 'Adds 6ths, 9ths and chords without their 5th. Every chord must fit the key.' },
};

// ---------- Spelling ----------
const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/** The key of each round, getting harder as it goes. */
export const KEYS = ['C', 'G', 'F', 'D', 'B♭', 'A', 'E♭', 'E', 'A♭', 'B', 'D♭', 'F♯', 'C'];

const count = (text, mark) => text.split(mark).length - 1;
export const pitchNamed = (name) => (NATURAL[LETTERS.indexOf(name[0])] + count(name, '♯') - count(name, '♭') + 12) % 12;

/** The note some letters and semitones above another, so a 3rd above D is some kind of F, never E. */
function above(name, letters, semitones) {
  const letter = (LETTERS.indexOf(name[0]) + letters) % 7;
  const off = ((pitchNamed(name) + semitones - NATURAL[letter] + 18) % 12) - 6;
  return LETTERS[letter] + (off < 0 ? '♭' : '♯').repeat(Math.abs(off));
}

// ---------- Chords ----------
/** Semitones above the root. `extended` chords go past three notes, and at level 6 can leave out their 5th. */
export const KINDS = {
  major: { suffix: ' major', label: 'Major', tones: [0, 4, 7], from: 3 },
  minor: { suffix: ' minor', label: 'Minor', tones: [0, 3, 7], from: 3 },
  maj7: { suffix: 'maj7', label: 'maj7', tones: [0, 4, 7, 11], from: 5, extended: true },
  m7: { suffix: 'm7', label: 'm7', tones: [0, 3, 7, 10], from: 5, extended: true },
  dom7: { suffix: '7', label: '7', tones: [0, 4, 7, 10], from: 5, extended: true },
  maj6: { suffix: '6', label: '6', tones: [0, 4, 7, 9], from: 6, extended: true },
  m6: { suffix: 'm6', label: 'm6', tones: [0, 3, 7, 9], from: 6, extended: true },
  maj9: { suffix: 'maj9', label: 'maj9', tones: [0, 4, 7, 11, 2], from: 6, extended: true },
  m9: { suffix: 'm9', label: 'm9', tones: [0, 3, 7, 10, 2], from: 6, extended: true },
  dom9: { suffix: '9', label: '9', tones: [0, 4, 7, 10, 2], from: 6, extended: true },
};
const FIFTH = 7;
/** How many letters above the root each interval is written. */
const LETTER_STEPS = { 0: 0, 2: 1, 3: 2, 4: 2, 7: 4, 9: 5, 10: 6, 11: 6 };
// Usual names for chords on notes outside the key
const MAJOR_ROOTS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MINOR_ROOTS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];
const spelled = (root, kind) => KINDS[kind].tones.map((t) => above(root, LETTER_STEPS[t], t));

function rootName(root, kind, rules) {
  const inKey = rules.scale.includes(root) && rules.names[root];
  if (inKey && !spelled(inKey, kind).some((n) => n.length > 2)) return inKey;
  return (KINDS[kind].tones.includes(3) ? MINOR_ROOTS : MAJOR_ROOTS)[root];
}
/** C major, A minor, Am7... */
export const chordName = ({ root, kind }, rules) => rootName(root, kind, rules) + KINDS[kind].suffix;
/** The notes of a full chord, spelled from its root: B♭, D, F. */
export const chordNotes = ({ root, kind }, rules) => spelled(rootName(root, kind, rules), kind);
/** What to call a root before the chord is known, such as A♯ / B♭ when the key does not decide. */
export const rootLabel = (root, rules) => (rules.scale.includes(root) || SHARPS[root] === FLATS[root] ? rules.names[root] : `${SHARPS[root]} / ${FLATS[root]}`);

/** How often two pitches are in a three-note chord together, from 0 to 1, by a * 12 + b. */
function harmonyOf(chords) {
  const out = Array(144).fill(0);
  for (const { tones } of chords) if (tones.length === 3) for (const a of tones) for (const b of tones) if (a !== b) out[a * 12 + b]++;
  const most = Math.max(...out, 1);
  return out.map((n) => n / most);
}

const maskOf = (pitches) => pitches.reduce((mask, p) => mask | (1 << p), 0);

/** Every chord allowed: { root, kind, tones: pitches from the root up, mask: a bit for each pitch }. */
function chordsFor(level, scale) {
  const out = [];
  for (let root = 0; root < 12; root++) {
    for (const [kind, { tones, from, extended }] of Object.entries(KINDS)) {
      if (level < from) continue;
      for (const shape of extended && level === 6 ? [tones, tones.filter((t) => t !== FIFTH)] : [tones]) {
        const pitches = shape.map((t) => (root + t) % 12);
        if (level === 5 || pitches.every((p) => scale.includes(p))) out.push({ root, kind, tones: pitches, mask: maskOf(pitches) });
      }
    }
  }
  return out;
}

// ---------- The rules of one round ----------
const made = new Map();

/**
 * What a level and round allow: { level, key: its name, tonic: its pitch, wild: the note that is wild, scale: pitches in the key,
 * line: the notes a run goes along, names: how each note is spelled, chords, harmony, naming: whether chords must be named, fine: points for a wrong name }.
 */
export function rulesFor(level, round) {
  const id = level * 100 + round;
  if (!made.has(id)) {
    const key = KEYS[round - 1];
    const tonic = pitchNamed(key);
    const scale = MAJOR.map((s) => (tonic + s) % 12);
    const names = [...(key.includes('♭') || key === 'F' ? FLATS : SHARPS)];
    MAJOR.forEach((s, i) => { names[(tonic + s) % 12] = above(key, i, s); });
    names.push(names[0]);
    const all = Array.from({ length: 13 }, (_, n) => n);
    const chords = level < 3 ? [] : chordsFor(level, scale);
    made.set(id, {
      level, round, key, tonic, scale, names, chords,
      wild: round === KEYS.length ? HIGH_C : tonic,
      line: level === 1 ? all : all.filter((n) => scale.includes(n % 12)),
      harmony: harmonyOf(chords),
      naming: level >= 5,
      fine: level === 6 ? 2 : 0,
    });
  }
  return made.get(id);
}
export const rulesOf = (state) => rulesFor(state.level, state.round);

/** The kind of chord these pitches make on a root, if it is allowed. */
export function chordKind(root, pitches, rules) {
  const mask = maskOf(pitches);
  return rules.chords.find((c) => c.root === root && c.mask === mask)?.kind;
}

export const isHome = (card, rules) => noteOf(card) === rules.wild;
/** Low C and high C need telling apart; nothing else does. */
export const noteName = (note, rules) => (note === 0 ? 'low ' : note === HIGH_C ? 'high ' : '') + rules.names[note];
export const cardName = (card, rules) => `${noteName(noteOf(card), rules)} ${LENGTHS[lengthOf(card)]} note`;
/** How many places above low C a note sits on the stave. */
export const stavePlace = (note, rules) => (note === HIGH_C ? 7 : LETTERS.indexOf(rules.names[note][0]));

/** 7, ½, 12½ */
export const points = (n) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n));
