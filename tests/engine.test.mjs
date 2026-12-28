import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUNDS, addOptions, addToPile, apply, handPoints, isHomeSet, isStuck, isWild, leaders, leave, newGame, pileName, readPiles, roundsWon, standsFor, totals, viewFor,
} from '../public/engine.js';
import { LEVELS, cardOf, pitchNamed, rulesFor } from '../public/theory.js';
import { botAction, findPiles } from '../public/bot.js';

// 'F♯q' or 'F#q' is the F sharp quarter note. w, h, q and e are the lengths, and c is high C.
const c = (t) => cardOf('whqe'.indexOf(t.at(-1)), t[0] === 'c' ? 12 : pitchNamed(t.slice(0, -1).replace('#', '♯')));
const cs = (t) => t.split(' ').map(c);
const inKey = (key, level) => rulesFor(level, ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db', 'F#', 'c'].indexOf(key) + 1);
const sorted = (list) => [...list].sort((a, b) => a - b);
function rngFrom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A two-player game in play, with player 0 to move. Round 2, in G, unless told otherwise. */
function table(hand0, { level = 1, round = 2, piles = [], discard = '', hand1 = 'Cw C#h', drawn = true } = {}) {
  const s = newGame([{ name: 'A' }, { name: 'B' }], rngFrom(1), { level });
  const used = [...cs(hand0), ...cs(hand1), ...piles.flatMap((p) => p.cards), ...(discard ? cs(discard) : [])];
  return {
    ...s, round, turn: 0, drawn, hands: [cs(hand0), cs(hand1)], discard: discard ? cs(discard) : [],
    deck: Array.from({ length: 52 }, (_, i) => i).filter((x) => !used.includes(x)),
    piles: piles.map((p, i) => ({ ...p, id: i + 1 })), nextPile: 9,
  };
}
const one = (cards, rules, type) => { const list = readPiles(cs(cards), rules).filter((p) => !type || p.type === type); assert.equal(list.length, 1, `${cards}: ${JSON.stringify(list)}`); return list[0]; };
const names = (cards, rules) => readPiles(cs(cards), rules).map((p) => pileName(p, rules)).sort();
const G1 = inKey('G', 1); const G2 = inKey('G', 2);
const bees = (owner = 0) => ({ type: 'set', note: 11, cards: cs('Bw Bh Bq Ge'), owner });
const chordAs = (root, kind) => ({ type: 'chord', root: pitchNamed(root), kind });

test('a set is one note in different lengths, and the home note can stand in', () => {
  const p = one('Bw Bh Gq', G1, 'set');
  assert.ok(isWild(p, 2, G1));
  assert.equal(standsFor(p, 2, G1), 'B');
  assert.equal(names('Bw Bh Bq Be', G1).join(), 'four Bs');
});

test('low and high C match in a set, but not twice in one length', () => {
  one('Cw ch cq', G1);
  assert.deepEqual(names('Cw cw cq', G1), []);
  // Low C is wild in C, so a second whole C can stand for a length that is missing
  const C = inKey('C', 1);
  const p = one('Cw cw ch', C, 'set');
  assert.deepEqual(p.cards.map((_, i) => isWild(p, i, C)), [false, false, true]);
  assert.deepEqual(addOptions(p, c('ce'), C), [{ kind: 'swap', index: 2 }, { kind: 'join' }]);
});

test('runs go by semitones at level 1 and by the scale after that', () => {
  assert.deepEqual(names('Cq C#q Dq', G1), ['low C to D in quarter notes']);
  assert.deepEqual(names('Cq C#q Dq', G2), []);
  assert.deepEqual(names('Eq F#q Aq Bq', G2), []);
  assert.deepEqual(names('Dq Eq F#q', G2), ['D to F♯ in quarter notes']);
  assert.deepEqual(names('Dq Eq F#q', G1), []);
  assert.deepEqual(names('Aq Bq cq', G2), ['A to high C in quarter notes']);
  assert.deepEqual(names('Dq Eq F#h', G2), []);
  assert.deepEqual(names('Bq cq Cq', G2), []);
});

test('a home note in its own place in a run is locked', () => {
  const p = one('F#q Gq Aq', G2);
  assert.ok(!isWild(p, 1, G2));
  assert.deepEqual(addOptions(p, c('Gh'), G2).filter((o) => o.index === 1), []);
  const wild = readPiles(cs('F#q Gh Aq'), G2);
  assert.deepEqual(wild.map((x) => x.start), [3]);
  assert.ok(isWild(wild[0], 1, G2));
  assert.deepEqual(addOptions(wild[0], c('Gq'), G2).find((o) => o.index === 1), { kind: 'swap', index: 1 });
});

test('three or four home notes together are locked, whatever is tried', () => {
  const p = one('Gw Gh Gq', G1);
  assert.ok(isHomeSet(p, G1));
  assert.deepEqual(addOptions(p, c('Ge'), G1), [{ kind: 'join' }]);
  assert.deepEqual(addOptions(p, c('Ae'), G1), []);
});

test('a home note can be itself or a wild, and the plainer reading comes first', () => {
  const G3 = inKey('G', 3);
  assert.deepEqual(readPiles(cs('Gq Bq Dq'), G3).filter((p) => p.type === 'chord').map((p) => pileName(p, G3)), ['G major in quarter notes', 'B minor in quarter notes']);
});

test('chords need level 3, one length, a root and a 3rd', () => {
  const [G3, G5, G6] = [3, 5, 6].map((l) => inKey('G', l));
  assert.deepEqual(names('Aq cq Eq', G2), []);
  assert.deepEqual(names('Aq cq Eq', G3), ['A minor in quarter notes']);
  assert.deepEqual(names('Cq Eq Aq', G3), ['A minor in quarter notes']);
  assert.deepEqual(names('Aq cq Eh', G3), []);
  assert.deepEqual(names('Cq Eq Cw', G3), []);
  assert.deepEqual(names('Dq Fq Aq', G3), []); // F is not in G major
  assert.deepEqual(names('Dq Fq Aq', G5), ['D minor in quarter notes']);
  assert.deepEqual(names('Eq Gq Bq', inKey('D', 6)), ['E minor in quarter notes', 'G6 in quarter notes']); // never Cmaj7 without its root
  assert.deepEqual(names('Aq Cq Eq Gq', inKey('D', 5)), ['Am7 in quarter notes']);
  assert.deepEqual(names('Aq Cq Eq', G6), ['A minor in quarter notes', 'C6 in quarter notes']);
  assert.deepEqual(names('Aq Bq Cq Eq Gq', G6), ['Am9 in quarter notes']); // C6 with a maj7 is not a chord here
  assert.deepEqual(names('Dq Cq Aq', G5), []);
});

test('a chord holds one wild, and a home note used as itself does not count', () => {
  const G3 = inKey('G', 3);
  const wild = readPiles(cs('Aq Eq Gh'), G3).filter((p) => p.type === 'chord');
  assert.deepEqual(wild.map((p) => pileName(p, G3)), ['A minor in quarter notes']);
  assert.equal(readPiles(cs('Aq Gh Gw'), G3).some((p) => p.type === 'chord'), false);
  const G6 = inKey('G', 6);
  const both = readPiles(cs('Gq Bq Gh'), G6).filter((p) => p.type === 'chord');
  assert.ok(both.length && both.every((p) => p.cards.filter((_, i) => isWild(p, i, G6)).length === 1));
  const p = wild[0];
  assert.deepEqual(addOptions(p, c('Cq'), G3), [{ kind: 'swap', index: p.cards.indexOf(c('Gh')) }]);
  assert.deepEqual(addOptions(p, c('cq'), G3).length, 1);
  assert.deepEqual(addOptions(p, c('Gw'), G3), []); // that would be a second wild
});

test('a chord grows on its own root', () => {
  const G5 = inKey('G', 5);
  const am = one('Aq Cq Eq', G5);
  assert.deepEqual(addOptions(am, c('Gq'), G5).filter((o) => o.kind === 'grow'), [{ kind: 'grow', note: 7 }]);
  assert.equal(pileName(addToPile(am, c('Gq'), { kind: 'grow', note: 7 }, G5).pile, G5), 'Am7 in quarter notes');
  assert.deepEqual(addOptions(am, c('Gh'), G5).filter((o) => o.kind === 'grow'), [{ kind: 'grow', note: 7 }]); // as a wild
  assert.deepEqual(addOptions(am, c('Fq'), G5), []);
  assert.deepEqual(addOptions(one('Aq Cq Eq', inKey('G', 3)), c('Gq'), inKey('G', 3)).filter((o) => o.kind === 'grow'), []);
});

test('at levels 3 and 4 a chord that could be two things must be declared', () => {
  const G3 = inKey('G', 3);
  assert.deepEqual(names('Cq Eq Gh', G3).filter((n) => n.includes('m')), ['A minor in quarter notes', 'C major in quarter notes']);
  const s = table('Cq Eq Gh Bw', { level: 3 });
  assert.throws(() => apply(s, 0, { t: 'meld', cards: cs('Cq Eq Gh') }), /Say what/);
  assert.equal(apply(s, 0, { t: 'meld', cards: cs('Cq Eq Gh'), as: chordAs('A', 'minor') }).piles[0].root, 9);
});

test('level 5 chords must be named, and a wrong name costs nothing but the turn’s pride', () => {
  const s = table('Aq Cq Eq Bw', { level: 5 });
  const cards = cs('Aq Cq Eq');
  assert.throws(() => apply(s, 0, { t: 'meld', cards }), /Name the chord/);
  assert.throws(() => apply(s, 0, { t: 'meld', cards, as: { type: 'chord', root: 9, kind: 'constructor' } }), /not a chord/);
  const wrong = apply(s, 0, { t: 'meld', cards, as: chordAs('C', 'major') });
  assert.deepEqual([wrong.piles.length, sorted(wrong.hands[0]), wrong.fine], [0, sorted(s.hands[0]), [0, 0]]);
  assert.deepEqual([wrong.wrong.name, wrong.wrong.needs], ['C major', ['C', 'E', 'G']]);
  assert.deepEqual([viewFor(wrong, 0).wrong.n, viewFor(wrong, 1).wrong], [1, null]); // it lists their cards
  assert.doesNotMatch(wrong.log.at(-1).text, /A minor|quarter/);
  const right = apply(wrong, 0, { t: 'meld', cards, as: chordAs('A', 'minor') });
  assert.deepEqual([right.piles.length, right.wrong, right.tally.chords, right.tally.extended], [1, null, [1, 0], [0, 0]]);
});

test('level 6 fines a wrong name 2 points, even for the winner or after putting a card back', () => {
  let s = table('Aq Cq Bw', { level: 6, discard: 'Eq', drawn: false, hand1: 'Cw C#h Ge' });
  s = apply(s, 0, { t: 'draw', from: 'discard' });
  s = apply(s, 0, { t: 'meld', cards: cs('Aq Cq Eq'), as: chordAs('E', 'minor') });
  assert.deepEqual(s.fine, [2, 0]);
  s = apply(s, 0, { t: 'putBack' });
  assert.deepEqual([s.fine, s.misnamed, s.discard], [[2, 0], 1, cs('Eq')]);
  s = apply(s, 0, { t: 'draw', from: 'discard' });
  s = apply(s, 0, { t: 'meld', cards: cs('Aq Cq Eq'), as: chordAs('C', 'maj6') }); // also right, without its 5th
  assert.deepEqual(s.tally.extended, [1, 0]);
  s = apply(s, 0, { t: 'discard', card: c('Bw') });
  assert.deepEqual([s.scores, s.fines, s.winner], [[[2, 12]], [[2, 0]], 0]);
  assert.deepEqual([totals(s), roundsWon(s)], [[2, 12], [1, 0]]);
});

test('playing the note a wild stands for takes it, to keep', () => {
  let s = table('Be Dw', { piles: [bees(0)], hand1: 'Cw C#h Dq' });
  s = apply(s, 0, { t: 'add', pile: 1, card: c('Be'), at: { kind: 'swap', index: 3 } });
  assert.deepEqual(s.hands[0], cs('Dw Ge'));
  s = apply(s, 0, { t: 'discard', card: c('Dw') });
  assert.equal(s.turn, 1);
  assert.deepEqual(s.hands[0], cs('Ge'));
});

test('a wild can replace a plain card, which can be kept while another is discarded', () => {
  let s = table('Gh Dw D#e', { piles: [bees(0)], drawn: false });
  s = apply(s, 0, { t: 'draw', from: 'deck' });
  s = apply(s, 0, { t: 'add', pile: 1, card: c('Gh'), at: { kind: 'replace', index: 0 } });
  assert.ok(s.hands[0].includes(c('Bw')));
  assert.ok(isWild(s.piles[0], 0, G1));
  assert.equal(apply(s, 0, { t: 'discard', card: c('Dw') }).turn, 1);
});

test('a card taken from the discards must be played, or put back', () => {
  const s = table('Bw Bh Bq De Ee D#e Fe', { discard: 'Be', drawn: false });
  let t = apply(s, 0, { t: 'draw', from: 'discard' });
  t = apply(t, 0, { t: 'meld', cards: cs('De D#e Ee Fe') });
  assert.throws(() => apply(t, 0, { t: 'discard', card: c('Bw') }), /Play the B eighth note/);
  assert.equal(viewFor(t, 1).beforeTake, undefined);
  const back = apply(t, 0, { t: 'putBack' });
  assert.deepEqual([back.hands, back.discard, back.piles, back.drawn], [s.hands, s.discard, s.piles, false]);
  assert.equal(apply(back, 0, { t: 'draw', from: 'deck' }).drawn, true);
  t = apply(t, 0, { t: 'meld', cards: cs('Bw Bh Be') });
  t = apply(t, 0, { t: 'discard', card: c('Bq') });
  assert.equal(t.winner, 0);
  assert.throws(() => apply(s, 0, { t: 'putBack' }), /no card/);
});

test('a set of three can become four, and no more', () => {
  const set = one('Bw Bh Ge', G1, 'set');
  assert.deepEqual(addOptions(set, c('Bq'), G1).map((o) => o.kind), ['swap', 'join']);
  let s = table('Bq Dw D#e', { piles: [{ ...set, owner: 0 }] });
  s = apply(s, 0, { t: 'add', pile: 1, card: c('Bq'), at: { kind: 'join' } });
  assert.equal(s.piles[0].cards.length, 4);
  assert.deepEqual(addOptions(s.piles[0], c('Be'), G1).map((o) => o.kind), ['swap']);
});

test('no adding until you have a pile of your own', () => {
  const s = table('Be Dw', { piles: [bees(1)] });
  assert.throws(() => apply(s, 0, { t: 'add', pile: 1, card: c('Be'), at: { kind: 'swap', index: 3 } }), /your own/);
});

test('runs grow at both ends, to the next note of the scale, and stop at either C', () => {
  const A2 = inKey('A', 2);
  const grow = (card) => addOptions(one('Dq Eq F#q', A2), c(card), A2);
  assert.deepEqual([grow('C#q'), grow('G#q'), grow('Gq'), grow('Cq')], [[{ kind: 'low' }], [{ kind: 'high' }], [], []]);
  assert.deepEqual(addOptions(one('Aq Bq cq', G2), c('Cq'), G2), []);
  assert.deepEqual(addOptions(one('Aq Bq cq', G2), c('Gw'), G2).filter((o) => o.index === undefined), [{ kind: 'low' }]);
});

test('pick up once, play, then discard to finish', () => {
  let s = table('Bw Bh Bq De Fe', { discard: 'Be', drawn: false, hand1: 'Cw C#h Dq' });
  for (const a of [{ t: 'discard', card: c('De') }, { t: 'meld', cards: cs('Bw Bh Bq') }]) assert.throws(() => apply(s, 0, a), /Pick up/);
  s = apply(s, 0, { t: 'draw', from: 'discard' });
  assert.throws(() => apply(s, 0, { t: 'draw', from: 'deck' }), /once/);
  s = apply(s, 0, { t: 'meld', cards: cs('Bw Bh Bq Be') });
  s = apply(s, 0, { t: 'discard', card: c('Fe') });
  assert.equal(s.turn, 1);
  assert.deepEqual(s.discard, cs('Fe'));
});

test('going out ends the round, and the others count beats', () => {
  let s = table('Bw Bh Bq Be', { hand1: 'Dw Dh Dq De Ge' });
  assert.throws(() => apply(s, 0, { t: 'meld', cards: cs('Bw Bh Bq Be') }), /Keep one/);
  s = apply(s, 0, { t: 'meld', cards: cs('Bw Bh Bq') });
  assert.equal(s.phase, 'play');
  assert.throws(() => apply(s, 0, { t: 'add', pile: 9, card: c('Be'), at: { kind: 'join' } }), /Keep one/);
  s = apply(s, 0, { t: 'discard', card: c('Be') });
  assert.deepEqual([s.winner, s.phase, s.scores], [0, 'roundEnd', [[0, 13.5]]]);
  assert.equal(handPoints(cs('ce Ce'), inKey('C', 1)), 6.5); // only low C is wild in round 1
});

test('ties go to whoever won the most rounds, then are shared', () => {
  const players = [{}, {}, {}];
  assert.deepEqual(leaders({ players, scores: [[0, 9, 20], [9, 0, 20]] }), [0, 1]);
  assert.deepEqual(leaders({ players, scores: [[0, 4, 9], [0, 5, 0], [9, 0, 9]] }), [0]);
  assert.deepEqual(leaders({ players, scores: [[0, 1, 9], [0, 1, 9], [9, 0, 9]] }), [1]);
});

test('the discards become the deck when it runs out, keeping the top card', () => {
  const s = { ...table('Aw De', { discard: 'Ew Fw F#w', drawn: false }), deck: [] };
  const after = apply(s, 0, { t: 'draw', from: 'deck' });
  assert.deepEqual(after.discard, cs('F#w'));
  assert.equal(after.deck.length, 1);
});

test('bad input is refused', () => {
  const s = table('Bw Bh Bq Gw De');
  for (const a of [{}, { t: 'meld' }, { t: 'meld', cards: cs('Bw Bw Bh Bq') }, { t: 'meld', cards: cs('Bw Bh Bq Be') }, { t: 'add', pile: 1 }, { t: 'next' }]) {
    assert.throws(() => apply(s, 0, a));
  }
  assert.throws(() => apply(s, 1, { t: 'draw' }), /not your turn/);
});

test('a view hides other hands and the deck', () => {
  let s = newGame([{ name: 'A' }, { name: 'B' }], rngFrom(3));
  s = apply(s, s.turn, { t: 'draw', from: 'deck' });
  const v = viewFor(s, 1 - s.turn);
  assert.equal(v.hands[s.turn], null);
  assert.equal(v.deck, undefined);
  assert.equal(v.drawnCard, null);
});

for (const level of Object.keys(LEVELS).map(Number)) {
  test(`computer players finish whole games at level ${level}, with every card accounted for`, () => {
    let blocked = 0; let rounds = 0; let slowest = 0; const piles = { set: 0, run: 0, chord: 0 }; let turns = 0;
    for (let g = 0; g < 14; g++) {
      const rng = rngFrom(g + 10 + level * 100);
      const n = 2 + (g % 3);
      let s = newGame(Array.from({ length: n }, (_, i) => ({ name: `P${i}`, bot: ['easy', 'normal', 'hard'][(i + (g >> 2)) % 3] })), rng, { level });
      const start = s.turn;
      for (let moves = 0; s.phase !== 'gameEnd'; moves++) {
        assert.ok(moves < 20000, 'game never ends');
        if (s.phase === 'roundEnd') {
          s = apply(s, 0, { t: 'next' }, rng);
          assert.equal(s.turn, (start + s.round - 1) % n);
          continue;
        }
        const t0 = performance.now();
        const a = botAction(viewFor(s, s.turn));
        slowest = Math.max(slowest, performance.now() - t0);
        if (a.t === 'discard') turns++;
        if (a.t === 'meld') piles[a.as.type]++;
        s = apply(s, s.turn, a, rng);
        const all = [...s.deck, ...s.discard, ...s.hands.flat(), ...s.piles.flatMap((p) => p.cards)];
        assert.equal(all.length, 52);
        assert.equal(new Set(all).size, 52);
        if (s.phase !== 'play') { rounds++; if (s.stuck) blocked++; }
      }
      assert.equal(s.scores.length, LEVELS[level].rounds);
      assert.equal(totals(s).length, n);
      assert.equal(s.misnamed, undefined);
    }
    assert.equal(piles.chord > 0, level >= 3);
    console.log({ level, rounds, blocked, ...piles, turnsPerRound: (turns / rounds).toFixed(1), slowestMs: slowest.toFixed(0) });
  });
}

test('computer players find every pile that readPiles would allow', () => {
  const choose = (list, k) => (k === 0 ? [[]] : list.length < k ? [] : [...choose(list.slice(1), k - 1).map((x) => [list[0], ...x]), ...choose(list.slice(1), k)]);
  const rng = rngFrom(4);
  // Which home note or which C goes into a chord makes no odds, so any will do there
  const id = (cards, p) => (p.type === 'chord' ? [p.length, p.root, p.kind].join() : `${sorted(cards)}/${[p.type, p.note, p.start]}`);
  for (let i = 0; i < 90; i++) {
    const rules = rulesFor(1 + (i % 6), 1 + (i % 13));
    const deck = Array.from({ length: 52 }, (_, x) => x).sort(() => rng() - 0.5);
    // Half of the hands have plenty of wilds
    const hand = [...new Set([...(i % 2 ? [0, 1].map((l) => cardOf(l, rules.wild)) : []), ...deck])].slice(0, 8);
    const found = new Set(findPiles(hand, rules).map((m) => id(m.cards, m.as)));
    for (const size of [3, 4]) {
      for (const cards of choose(hand, size)) for (const p of readPiles(cards, rules)) {
        // They do not look at using a wild where they hold the real card
        if (p.type === 'run' && p.cards.some((_, k) => isWild(p, k, rules) && hand.includes(cardOf(p.length, rules.line[p.start + k])))) continue;
        assert.ok(found.has(id(cards, p)), `missed ${id(cards, p)} at level ${rules.level} in ${rules.key}`);
      }
    }
  }
});

test('each round starts with one card turned over, which the first player can take', () => {
  let s = newGame([{ name: 'A' }, { name: 'B' }], rngFrom(5), { rounds: 2 });
  for (const round of [1, 2]) {
    assert.deepEqual([s.round, s.discard.length, s.deck.length], [round, 1, 37]);
    const taken = apply(s, s.turn, { t: 'draw', from: 'discard' });
    assert.equal(taken.mustPlay, s.discard[0]);
    if (round === 1) s = apply({ ...s, phase: 'roundEnd' }, 0, { t: 'next' });
  }
});

test('a short game ends after its last round', () => {
  const s = { ...table('Aw', { discard: 'Ew' }), rounds: 3 };
  assert.equal(apply({ ...s, round: 2 }, 0, { t: 'discard', card: c('Aw') }).phase, 'roundEnd');
  assert.equal(apply({ ...s, round: 3 }, 0, { t: 'discard', card: c('Aw') }).phase, 'gameEnd');
});

test('the others play on when someone leaves, whenever it happens', () => {
  for (let g = 0; g < 30; g++) {
    const rng = rngFrom(g + 500);
    let s = newGame([{ name: 'A' }, { name: 'B' }, { name: 'C' }], rng, { level: 1 + (g % 6), rounds: 3 });
    const when = 3 + Math.floor(rng() * 60);
    const who = g % 3;
    for (let moves = 0; s.phase !== 'gameEnd'; moves++) {
      assert.ok(moves < 5000);
      if (moves === when) s = leave(s, who);
      if (s.phase === 'gameEnd') break;
      s = apply(s, s.turn, s.phase === 'play' ? botAction(viewFor(s, s.turn)) : { t: 'next' }, rng);
      if (moves >= when && s.phase === 'play') { assert.notEqual(s.turn, who); assert.equal(s.hands[who].length, 0); }
      assert.equal(new Set([...s.deck, ...s.discard, ...s.hands.flat(), ...s.piles.flatMap((p) => p.cards)]).size, 52);
    }
    if (s.gone) assert.ok(!leaders(s).includes(who));
  }
});

test('putting a card back does not bring back a player who left', () => {
  const start = { ...newGame([{ name: 'A' }, { name: 'B' }, { name: 'C' }], rngFrom(8)), turn: 0 };
  const s = apply(leave(apply(start, 0, { t: 'draw', from: 'discard' }), 1), 0, { t: 'putBack' });
  assert.deepEqual([s.gone, s.hands[1].length], [[false, true, false], 0]);
});

test('the last player left wins', () => {
  const s = leave(newGame([{ name: 'A' }, { name: 'B' }], rngFrom(9)), 0);
  assert.equal(s.phase, 'gameEnd');
  assert.deepEqual(leaders(s), [1]);
});

const full = (note, owner) => ({ type: 'set', note, cards: [0, 1, 2, 3].map((length) => cardOf(length, note)), owner });

test('a round ends when nobody can ever go out', () => {
  const piles = [full(11, 0), full(4, 1), full(7, 0)]; // the Gs are all down, so no wilds are left
  let s = table('Ah Dw', { hand1: 'D#h', piles });
  s = apply(s, 0, { t: 'discard', card: c('Ah') });
  assert.deepEqual([s.stuck, s.phase, s.winner], [true, 'roundEnd', 1]);
  assert.deepEqual(s.scores.at(-1), [4, 0]);
  assert.deepEqual([s.history.at(-1).winner, s.history.at(-1).won], [null, [1]]); // won, but did not go out
  const level = apply(table('Ah Dh', { hand1: 'D#h', piles }), 0, { t: 'discard', card: c('Ah') });
  assert.equal(level.winner, null);
  assert.deepEqual(level.scores.at(-1), [0, 0]);
  s = apply(s, 1, { t: 'next' });
  assert.deepEqual([s.stuck, s.phase], [false, 'play']);
});

test('after six reshuffles the lowest hand wins', () => {
  const s = { ...table('Ah De D#e Cq', { hand1: 'Dw Dh Dq' }), reshuffles: 6 };
  const end = apply(s, 0, { t: 'discard', card: c('Ah') });
  assert.deepEqual([end.phase, end.stuck, end.winner], ['roundEnd', 'reshuffles', 0]);
  assert.deepEqual(end.scores.at(-1), [0, 7]);
  assert.deepEqual([end.history.at(-1).winner, end.history.at(-1).won], [null, [0]]);
  assert.equal(apply({ ...s, reshuffles: 5 }, 0, { t: 'discard', card: c('Ah') }).phase, 'play');
});

test('a round goes on while anyone could still go out', () => {
  const stuck = (piles, options, hand = 'Ah') => isStuck(table(hand, { hand1: 'D#h', piles, ...options }));
  const gees = full(7, 0);
  assert.equal(stuck([gees]), true);
  assert.equal(stuck([full(11, 0)]), true); // loose wilds cannot free anything from a full set that ends the round
  assert.equal(stuck([gees], {}, 'Ah A#h Dw'), false); // enough cards for a new pile
  assert.equal(stuck([gees, { type: 'set', note: 11, cards: cs('Bw Bh Bq'), owner: 1 }]), false); // room for a fourth
  assert.equal(stuck([gees, { type: 'run', length: 1, start: 0, cards: cs('Ch C#h Dh'), owner: 1 }]), false); // a run can grow
  const chord = (level) => ({ ...one('Aq Cq Eq', inKey('G', level), 'chord'), owner: 1 });
  assert.equal(stuck([gees, chord(3)], { level: 3 }), true); // a triad cannot grow at level 3
  assert.equal(stuck([gees, chord(5)], { level: 5 }), true); // only a G could make it Am7, and they are all down
  assert.equal(stuck([chord(5)], { level: 5 }), false);
});
