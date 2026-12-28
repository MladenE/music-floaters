import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUNDS, addOptions, apply, cardOf, handPoints, isStuck, isWild, leaders, leave, newGame, readPiles, totals, viewFor,
} from '../public/engine.js';
import { botAction } from '../public/bot.js';

const R = { A: 1, J: 11, Q: 12, K: 13 };
const c = (t) => cardOf('SHCD'.indexOf(t.at(-1)), R[t.slice(0, -1)] || Number(t.slice(0, -1)));
const cs = (t) => t.split(' ').map(c);
function rngFrom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A two-player game in play, with player 0 to move. */
function table(hand0, { floater = 1, piles = [], discard = '', hand1 = '2S 3H', drawn = true } = {}) {
  const s = newGame([{ name: 'A' }, { name: 'B' }], rngFrom(1));
  const used = [...cs(hand0), ...cs(hand1), ...piles.flatMap((p) => p.cards), ...(discard ? cs(discard) : [])];
  return {
    ...s, round: floater, floater, turn: 0, drawn, hands: [cs(hand0), cs(hand1)], discard: discard ? cs(discard) : [],
    deck: Array.from({ length: 52 }, (_, i) => i).filter((x) => !used.includes(x)),
    piles: piles.map((p, i) => ({ ...p, id: i + 1 })), nextPile: 9,
  };
}
const kings = (owner = 0) => ({ type: 'set', rank: 13, cards: cs('KS KH KC AS'), owner });

test('three kings and a floater make a set', () => {
  const [p, ...more] = readPiles(cs('KS KH AS KC'), 1);
  assert.equal(more.length, 0);
  assert.equal(p.type, 'set');
  assert.ok(isWild(p, 3));
});

test('2 3 floater 5 6 makes a run', () => {
  const [p, ...more] = readPiles(cs('6H 2H KS 3H 5H'), 13);
  assert.equal(more.length, 0);
  assert.deepEqual(p.cards, cs('2H 3H KS 5H 6H'));
});

test('invalid piles', () => {
  for (const t of ['KS KH', '2H 3H', '2H 3H 4S', '2H 3H 5H 6H', 'QH KH AH', '2S 2H 3D']) {
    assert.equal(readPiles(cs(t), 9).length, 0, t);
  }
});

test('aces are low', () => assert.equal(readPiles(cs('AH 2H 3H 4H'), 9).length, 1));

test('a 10 with three floaters must be declared', () => {
  const opts = readPiles(cs('10H 5S 5H 5C'), 5);
  assert.ok(opts.some((o) => o.type === 'set' && o.rank === 10));
  assert.ok(opts.some((o) => o.type === 'run' && o.start === 10));
  const s = table('10H 5S 5H 5C 2D', { floater: 5 });
  assert.throws(() => apply(s, 0, { t: 'meld', cards: cs('10H 5S 5H 5C') }), /Say what/);
  const as = opts.find((o) => o.start === 10);
  assert.equal(apply(s, 0, { t: 'meld', cards: cs('10H 5S 5H 5C'), as }).piles[0].start, 10);
});

test('three or four floaters together, or a floater in its own place, are killed', () => {
  const [set] = readPiles(cs('5S 5H 5C 5D'), 5);
  assert.ok(set.cards.every((_, i) => !isWild(set, i)));
  const [three] = readPiles(cs('5S 5H 5C'), 5);
  assert.ok(three.cards.every((_, i) => !isWild(three, i)));
  assert.deepEqual(addOptions(three, c('5D'), 5), [{ kind: 'join' }]);
  assert.deepEqual(addOptions(three, c('6D'), 5), []);
  const [run] = readPiles(cs('4H 5H 6H 7H'), 5);
  assert.ok(run.cards.every((_, i) => !isWild(run, i)));
  assert.deepEqual(addOptions(run, c('5S'), 5).filter((o) => o.kind === 'swap' || o.index === 1), []);
});

test('swapping a king for the floater, and keeping it in hand', () => {
  let s = table('KD 9S', { piles: [kings(0)], hand1: '2S 3H 4C' });
  s = apply(s, 0, { t: 'add', pile: 1, card: c('KD'), at: { kind: 'swap', index: 3 } });
  assert.deepEqual(s.hands[0], cs('9S AS'));
  s = apply(s, 0, { t: 'discard', card: c('9S') });
  assert.equal(s.turn, 1);
  assert.deepEqual(s.hands[0], cs('AS'));
});

test('a floater can replace a plain card, which can be kept while another is discarded', () => {
  let s = table('AH 9S 4D', { piles: [kings(0)], drawn: false });
  s = apply(s, 0, { t: 'draw', from: 'deck' });
  s = apply(s, 0, { t: 'add', pile: 1, card: c('AH'), at: { kind: 'replace', index: 0 } });
  assert.ok(s.hands[0].includes(c('KS')));
  assert.ok(isWild(s.piles[0], 0));
  s = apply(s, 0, { t: 'discard', card: c('9S') });
  assert.equal(s.turn, 1);
});

test('a card taken from the discards must be played, or put back', () => {
  const s = table('KS KH KC 2D 3D 4D 5D', { discard: 'KD', drawn: false });
  let t = apply(s, 0, { t: 'draw', from: 'discard' });
  t = apply(t, 0, { t: 'meld', cards: cs('2D 3D 4D 5D') });
  assert.throws(() => apply(t, 0, { t: 'discard', card: c('KS') }), /Play the K/);
  assert.equal(viewFor(t, 1).beforeTake, undefined);
  const back = apply(t, 0, { t: 'putBack' });
  assert.deepEqual([back.hands, back.discard, back.piles, back.drawn], [s.hands, s.discard, s.piles, false]);
  assert.equal(apply(back, 0, { t: 'draw', from: 'deck' }).drawn, true);
  t = apply(t, 0, { t: 'meld', cards: cs('KS KH KD') });
  t = apply(t, 0, { t: 'discard', card: c('KC') });
  assert.equal(t.winner, 0);
  assert.throws(() => apply(s, 0, { t: 'putBack' }), /no card/);
});

test('three cards make a pile, and a set of three can become four', () => {
  assert.equal(readPiles(cs('2H 3H 4H'), 9).length, 1);
  const [set] = readPiles(cs('KS KH AS'), 1);
  assert.deepEqual(addOptions(set, c('KD'), 1).map((o) => o.kind), ['swap', 'join']);
  let s = table('KC 2D 3D', { piles: [{ ...set, owner: 0 }] });
  s = apply(s, 0, { t: 'add', pile: 1, card: c('KC'), at: { kind: 'join' } });
  assert.equal(s.piles[0].cards.length, 4);
  assert.deepEqual(addOptions(s.piles[0], c('KD'), 1).map((o) => o.kind), ['swap']);
});

test('no adding until you have a pile of your own', () => {
  const s = table('KD 9S', { piles: [kings(1)] });
  assert.throws(() => apply(s, 0, { t: 'add', pile: 1, card: c('KD'), at: { kind: 'swap', index: 3 } }), /your own/);
});

test('runs extend at both ends but do not wrap', () => {
  const run = { type: 'run', suit: 1, start: 10, cards: cs('10H JH QH KH') };
  assert.deepEqual(addOptions(run, c('9H'), 5), [{ kind: 'low' }]);
  assert.deepEqual(addOptions(run, c('AH'), 5), []);
});

test('pick up once, play, then discard to finish', () => {
  let s = table('KS KH KC 2D 8D', { discard: 'KD', drawn: false, hand1: '2S 3H 4C' });
  for (const a of [{ t: 'discard', card: c('2D') }, { t: 'meld', cards: cs('KS KH KC') }]) {
    assert.throws(() => apply(s, 0, a), /Pick up/);
  }
  s = apply(s, 0, { t: 'draw', from: 'discard' });
  assert.throws(() => apply(s, 0, { t: 'draw', from: 'deck' }), /once/);
  s = apply(s, 0, { t: 'meld', cards: cs('KS KH KC KD') });
  s = apply(s, 0, { t: 'discard', card: c('8D') });
  assert.equal(s.turn, 1);
  assert.deepEqual(s.discard, cs('8D'));
});

test('going out ends the round; pictures 10, ace 1, floater 15', () => {
  let s = table('KS KH KC KD', { floater: 5, hand1: 'QS AH 5D 7C' });
  assert.throws(() => apply(s, 0, { t: 'meld', cards: cs('KS KH KC KD') }), /Keep one/);
  s = apply(s, 0, { t: 'meld', cards: cs('KS KH KC') });
  assert.equal(s.phase, 'play');
  assert.throws(() => apply(s, 0, { t: 'add', pile: 9, card: c('KD'), at: { kind: 'join' } }), /Keep one/);
  s = apply(s, 0, { t: 'discard', card: c('KD') });
  assert.equal(s.winner, 0);
  assert.equal(s.phase, 'roundEnd');
  assert.deepEqual(s.scores, [[0, 33]]);
  assert.equal(handPoints(cs('AH'), 1), 15);
});

test('ties go to whoever won the most rounds, then are shared', () => {
  const players = [{}, {}, {}];
  assert.deepEqual(leaders({ players, scores: [[0, 9, 20], [9, 0, 20]] }), [0, 1]);
  assert.deepEqual(leaders({ players, scores: [[0, 4, 9], [0, 5, 0], [9, 0, 9]] }), [0]);
  assert.deepEqual(leaders({ players, scores: [[0, 1, 9], [0, 1, 9], [9, 0, 9]] }), [1]);
});

test('the discards become the deck when it runs out, keeping the top card', () => {
  const s = { ...table('9S 2D', { discard: '4S 5S 6S', drawn: false }), deck: [] };
  const after = apply(s, 0, { t: 'draw', from: 'deck' });
  assert.deepEqual(after.discard, cs('6S'));
  assert.equal(after.deck.length, 1);
});

test('bad input is refused', () => {
  const s = table('KS KH KC AS 9D');
  for (const a of [{}, { t: 'meld' }, { t: 'meld', cards: cs('KS KS KH KC') }, { t: 'meld', cards: cs('KS KH KC KD') }, { t: 'add', pile: 1 }, { t: 'next' }]) {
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

test('computer players finish whole games with every card accounted for', () => {
  let blocked = 0; let rounds = 0; let slowest = 0; const wins = { easy: 0, normal: 0, hard: 0 }; let turns = 0;
  for (let g = 0; g < 40; g++) {
    const rng = rngFrom(g + 10);
    const n = 2 + (g % 3);
    let s = newGame(Array.from({ length: n }, (_, i) => ({ name: `P${i}`, bot: ['easy', 'normal', 'hard'][(i + (g >> 2)) % 3] })), rng);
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
      if (a.t === 'discard' || a.t === 'end') turns++;
      s = apply(s, s.turn, a, rng);
      const all = [...s.deck, ...s.discard, ...s.hands.flat(), ...s.piles.flatMap((p) => p.cards)];
      assert.equal(all.length, 52);
      assert.equal(new Set(all).size, 52);
      if (s.phase !== 'play') { rounds++; if (s.stuck) blocked++; else wins[s.players[s.winner].bot]++; }
    }
    assert.equal(s.scores.length, ROUNDS);
    assert.equal(totals(s).length, n);
  }
  console.log({ rounds, blocked, wins, turnsPerRound: (turns / rounds).toFixed(1), slowestMs: slowest.toFixed(0) });
});

test('each round starts with one card turned over, which the first player can take', () => {
  let s = newGame([{ name: 'A' }, { name: 'B' }], rngFrom(5), 2);
  for (const round of [1, 2]) {
    assert.deepEqual([s.round, s.discard.length, s.deck.length], [round, 1, 37]);
    const taken = apply(s, s.turn, { t: 'draw', from: 'discard' });
    assert.equal(taken.mustPlay, s.discard[0]);
    if (round === 1) s = apply({ ...s, phase: 'roundEnd' }, 0, { t: 'next' });
  }
});

test('a short game ends after its last round', () => {
  const s = { ...table('9S', { discard: '4S' }), rounds: 3 };
  assert.equal(apply({ ...s, round: 2 }, 0, { t: 'discard', card: c('9S') }).phase, 'roundEnd');
  assert.equal(apply({ ...s, round: 3 }, 0, { t: 'discard', card: c('9S') }).phase, 'gameEnd');
});

test('the others play on when someone leaves, whenever it happens', () => {
  for (let g = 0; g < 30; g++) {
    const rng = rngFrom(g + 500);
    let s = newGame([{ name: 'A' }, { name: 'B' }, { name: 'C' }], rng, 3);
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

test('a round ends when nobody can ever go out', () => {
  const full = (rank, owner) => ({ type: 'set', rank, cards: [0, 1, 2, 3].map((suit) => cardOf(suit, rank)), owner });
  const piles = [full(12, 0), full(6, 1), full(1, 0)];
  let s = table('9H 4S', { floater: 5, hand1: '3H', piles });
  s = apply(s, 0, { t: 'discard', card: c('9H') });
  assert.equal(s.stuck, true);
  assert.equal(s.phase, 'roundEnd');
  assert.equal(s.winner, 1);
  assert.deepEqual(s.scores.at(-1), [4, 0]);
  assert.deepEqual([s.history.at(-1).winner, s.history.at(-1).won], [null, [1]]); // won, but did not go out
  const level = apply(table('9H 3S', { floater: 5, hand1: '3H', piles }), 0, { t: 'discard', card: c('9H') });
  assert.equal(level.winner, null);
  assert.deepEqual(level.scores.at(-1), [0, 0]);
  s = apply(s, 1, { t: 'next' });
  assert.equal(s.stuck, false);
  assert.equal(s.phase, 'play');
});

test('after six reshuffles the lowest hand wins', () => {
  const s = { ...table('9H 4S 8D 2C', { floater: 5, hand1: '3H QC KD' }), reshuffles: 6 };
  const end = apply(s, 0, { t: 'discard', card: c('9H') });
  assert.deepEqual([end.phase, end.stuck, end.winner], ['roundEnd', 'reshuffles', 0]);
  assert.deepEqual(end.scores.at(-1), [0, 23]);
  assert.deepEqual([end.history.at(-1).winner, end.history.at(-1).won], [null, [0]]);
  assert.equal(apply({ ...s, reshuffles: 5 }, 0, { t: 'discard', card: c('9H') }).phase, 'play');
});

test('a round goes on while anyone could still go out', () => {
  const full = { type: 'set', rank: 12, cards: cs('QS QH QC QD'), owner: 0 };
  const stuck = (options, hand = '9H') => isStuck(table(hand, { floater: 5, hand1: '3H', ...options }));
  assert.equal(stuck({ piles: [full] }), true);
  assert.equal(stuck({ piles: [full] }, '9H 8H 2S'), false); // enough cards for a new pile
  assert.equal(stuck({ piles: [full, { type: 'set', rank: 6, cards: cs('6S 6H 6C'), owner: 1 }] }), false); // room for a fourth
  assert.equal(stuck({ piles: [full, { type: 'run', suit: 1, start: 7, cards: cs('7H 8H 9H'), owner: 1 }] }, '2S'), false); // a run can grow
});
