// Music Floaters rules engine. Pure functions on plain JSON state, shared by the browser and the Worker.
// Cards, keys and chords are in theory.js. `rules` is always what rulesFor() gives for the level and round.
import {
  BEATS, KEYS, KINDS, LENGTHS, LEVELS, cardName, cardOf, chordKind, chordName, chordNotes, isHome, lengthOf, noteName, noteOf, pitchOf, rulesOf,
} from './theory.js';

export const ROUNDS = KEYS.length;
export const HAND_SIZE = 7;
export const MIN_PILE = 3;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const WILD_POINTS = 6;
// Safety net: a round that has gone through the deck this many times ends, and everyone scores.
export const MAX_RESHUFFLES = 6;

export const cardPoints = (card, rules) => (isHome(card, rules) ? WILD_POINTS : BEATS[lengthOf(card)]);
export const handPoints = (hand, rules) => hand.reduce((sum, c) => sum + cardPoints(c, rules), 0);

// ---------- Piles ----------
// { type: 'set', note: a pitch, cards }
// { type: 'run', length, start: a place in rules.line, cards }, in order from the lowest note
// { type: 'chord', length, root, kind, notes: the pitch each card stands for, cards }, from the lowest note

/** The lengths a set already has. A wild has not settled on one. */
const lengthsIn = (pile, rules) => pile.cards.filter((_, i) => !isWild(pile, i, rules)).map(lengthOf);

/** True when the home note at `i` is standing in for another card, so it can be taken. */
export function isWild(pile, i, rules) {
  const c = pile.cards[i];
  if (pile.type === 'run') return c !== cardOf(pile.length, rules.line[pile.start + i]);
  if (pile.type === 'chord') return lengthOf(c) !== pile.length || pitchOf(c) !== pile.notes[i];
  if (pitchOf(c) !== pile.note) return true;
  // In C, a low C and a high C of one length can share a set only if the wild one stands for another length.
  return isHome(c, rules) && pile.cards.some((d, j) => j !== i && pitchOf(d) === pile.note && lengthOf(d) === lengthOf(c));
}

/** The note a wild stands for, spelled for the key. */
export function standsFor(pile, i, rules) {
  return rules.names[pile.type === 'set' ? pile.note : pile.type === 'run' ? rules.line[pile.start + i] : pile.notes[i]];
}

const distinct = (list) => new Set(list).size === list.length;
const split = (cards, rules) => [cards.filter((c) => !isHome(c, rules)), cards.filter((c) => isHome(c, rules))];

export function readSet(cards, rules) {
  const [plain, homes] = split(cards, rules);
  if (cards.length < MIN_PILE || cards.length > LENGTHS.length) return [];
  const note = plain.length ? pitchOf(plain[0]) : rules.tonic;
  if (!plain.every((c) => pitchOf(c) === note) || !distinct(plain.map(lengthOf))) return [];
  return [{ type: 'set', note, cards: [...plain, ...homes] }];
}

export function readRuns(cards, rules) {
  const n = cards.length;
  const [plain] = split(cards, rules);
  const { line } = rules;
  if (n < MIN_PILE || n > line.length || !plain.length) return [];
  const length = lengthOf(plain[0]);
  const place = (c) => (lengthOf(c) === length ? line.indexOf(noteOf(c)) : -1);
  if (plain.some((c) => place(c) < 0)) return [];
  const out = [];
  for (let start = 0; start + n <= line.length; start++) {
    if (!plain.every((c) => place(c) >= start && place(c) < start + n)) continue;
    const slots = Array(n).fill(null);
    const spare = [];
    for (const c of cards) {
      const at = place(c) - start;
      if (place(c) >= 0 && at >= 0 && at < n) slots[at] = c;
      else spare.push(c);
    }
    out.push({ type: 'run', length, start, cards: slots.map((c) => c ?? spare.shift()) });
  }
  return out;
}

const byPitch = (pile, rules) => {
  const height = (i) => (isWild(pile, i, rules) ? pile.notes[i] : noteOf(pile.cards[i]));
  const order = pile.cards.map((_, i) => i).sort((a, b) => height(a) - height(b));
  return { ...pile, cards: order.map((i) => pile.cards[i]), notes: order.map((i) => pile.notes[i]) };
};

/** These cards as one particular chord from rules.chords, or null. */
export function readChord(cards, { root, kind, tones }, rules) {
  if (cards.length !== tones.length) return null;
  const [plain, homes] = split(cards, rules);
  if (!plain.length) return null;
  const length = lengthOf(plain[0]);
  const slots = Array(tones.length).fill(null);
  const spare = [];
  for (const c of [...plain, ...homes]) {
    const at = lengthOf(c) === length ? tones.indexOf(pitchOf(c)) : -1;
    if (at >= 0 && slots[at] === null) slots[at] = c;
    else if (isHome(c, rules)) spare.push(c);
    else return null;
  }
  if (spare.length > 1) return null; // one wild, to keep chords clear to name
  return byPitch({ type: 'chord', length, root, kind, notes: [...tones], cards: slots.map((c) => c ?? spare[0]) }, rules);
}

/**
 * Every pile these cards could make, those with the fewest wilds first. More than one result means the player must declare which.
 * A home note can be itself or a wild, so in G, the notes G B D are G major, or B minor with G standing in for F♯.
 */
export function readPiles(cards, rules) {
  if (cards.length < MIN_PILE || !distinct(cards)) return [];
  const found = [...readSet(cards, rules), ...readRuns(cards, rules), ...rules.chords.map((c) => readChord(cards, c, rules)).filter(Boolean)];
  const wilds = (pile) => pile.cards.filter((_, i) => isWild(pile, i, rules)).length;
  return found.sort((a, b) => wilds(a) - wilds(b));
}

const samePile = (a, b) => a.type === b.type && a.note === b.note && a.start === b.start && a.root === b.root && a.kind === b.kind;

/**
 * Where `card` can go on a pile. 'low' / 'high' extend a run, 'join' makes a set of three into four and 'grow' adds `note` to a
 * chord; the others exchange it for the card at `index`: 'swap' takes a wild by playing the note it stands for, 'replace' takes a
 * plain card by playing a wild.
 */
export function addOptions(pile, card, rules) {
  const out = [];
  const home = isHome(card, rules);
  const wilds = pile.cards.map((_, i) => isWild(pile, i, rules));
  const hasWild = wilds.includes(true);
  const taken = pile.type === 'set' && lengthsIn(pile, rules);
  const belongs = (i) => {
    if (pile.type === 'set') return pitchOf(card) === pile.note && !taken.includes(lengthOf(card));
    if (pile.type === 'run') return card === cardOf(pile.length, rules.line[pile.start + i]);
    return lengthOf(card) === pile.length && pitchOf(card) === pile.notes[i];
  };
  pile.cards.forEach((there, index) => {
    if (wilds[index]) {
      if (belongs(index)) out.push({ kind: 'swap', index });
    } else if (home && !isHome(there, rules) && (pile.type !== 'chord' || !hasWild || belongs(index))) out.push({ kind: 'replace', index });
  });
  if (pile.type === 'set') {
    if (pile.cards.length < LENGTHS.length && (home || belongs())) out.push({ kind: 'join' });
  } else if (pile.type === 'run') {
    const end = pile.start + pile.cards.length;
    if (pile.start > 0 && (home || belongs(-1))) out.push({ kind: 'low' });
    if (end < rules.line.length && (home || belongs(pile.cards.length))) out.push({ kind: 'high' });
  } else {
    for (const note of growth(pile, rules)) {
      if ((lengthOf(card) === pile.length && pitchOf(card) === note) || (home && !hasWild)) out.push({ kind: 'grow', note });
    }
  }
  return out;
}

/** Pitches that would turn a chord into a bigger one on the same root. */
export function growth(pile, rules) {
  const have = pile.notes.reduce((mask, p) => mask | (1 << p), 0);
  return rules.chords
    .filter((c) => c.root === pile.root && c.tones.length === pile.notes.length + 1 && (c.mask & have) === have)
    .map((c) => c.tones.find((p) => !pile.notes.includes(p)));
}

/** Returns { pile, taken }: the changed pile and the card taken from it, if any. */
export function addToPile(pile, card, at, rules) {
  const cards = [...pile.cards];
  if (at.kind === 'swap' || at.kind === 'replace') {
    const taken = cards[at.index];
    cards[at.index] = card;
    return { pile: { ...pile, cards }, taken };
  }
  if (at.kind === 'low') return { pile: { ...pile, start: pile.start - 1, cards: [card, ...cards] }, taken: null };
  if (at.kind === 'grow') {
    const notes = [...pile.notes, at.note];
    return { pile: byPitch({ ...pile, kind: chordKind(pile.root, notes, rules), notes, cards: [...cards, card] }, rules), taken: null };
  }
  return { pile: { ...pile, cards: [...cards, card] }, taken: null };
}

export function pileName(pile, rules) {
  if (pile.type === 'set') return `${pile.cards.length === 4 ? 'four' : 'three'} ${rules.names[pile.note]}s`;
  const lengths = `${LENGTHS[pile.length]} notes`;
  if (pile.type === 'chord') return `${chordName(pile, rules)} in ${lengths}`;
  return `${noteName(rules.line[pile.start], rules)} to ${noteName(rules.line[pile.start + pile.cards.length - 1], rules)} in ${lengths}`;
}
/** Three or four home notes together, which nobody can take. */
export const isHomeSet = (pile, rules) => pile.type === 'set' && pile.note === rules.tonic && pile.cards.every((c) => isHome(c, rules));

// ---------- Game ----------

export function shuffle(cards, rng = Math.random) {
  const a = [...cards];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** players: [{ name, bot? }]. level: 1 to 6. rounds: as many as the level has, unless a tournament says otherwise. */
export function newGame(players, rng = Math.random, { level = 1, rounds = LEVELS[level].rounds } = {}) {
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('Music Floaters needs 2 to 4 players.');
  const state = {
    players: players.map((p) => ({ name: p.name, bot: p.bot || null })),
    level,
    rounds,
    scores: [], // with any fines included
    fines: [], // points for wrong chord names in each finished round
    id: crypto.randomUUID(), // so each device counts a game once in its stats
    history: [], // the facts of each finished round, for the stats
    firstStarter: Math.floor(rng() * players.length),
    log: [],
  };
  return deal(state, 1, rng);
}

const LONGEST_PAUSE = 120_000; // a gap between moves counts for no more play than this, as games can wait for days

/** Counts the time since the last move towards the round. */
function tick(s, now) {
  if (!s.tally) return; // dealt before there were stats
  s.tally.ms += Math.min(Math.max(now - s.lastMove, 0), LONGEST_PAUSE);
  s.lastMove = now;
}

function deal(s, round, rng, now = Date.now()) {
  const n = s.players.length;
  const deck = shuffle(Array.from({ length: 52 }, (_, i) => i), rng);
  s.round = round;
  s.phase = 'play';
  s.hands = s.players.map((_, i) => (isGone(s, i) ? [] : deck.splice(0, HAND_SIZE)));
  s.deck = deck;
  s.discard = [s.deck.pop()]; // turned over, so the first player has a choice too
  s.piles = [];
  s.nextPile = 1;
  s.reshuffles = 0;
  s.turn = nextSeat(s, (s.firstStarter + round - 2 + n) % n);
  s.winner = null;
  s.stuck = false;
  s.log = [];
  s.fine = Array(n).fill(0); // for wrong chord names this round
  s.wrong = null;
  // ms played, then for each player: turns started, piles put down, how many of those were runs, chords and extended chords,
  // notes played as themselves, wilds taken, and the turn of their first pile
  s.tally = { ms: 0, ...Object.fromEntries(['turns', 'piles', 'runs', 'chords', 'extended', 'notes', 'wilds', 'first'].map((k) => [k, Array(n).fill(0)])) };
  s.lastMove = now;
  startTurn(s);
  say(s, s.turn, `starts round ${round}, in ${rulesOf(s).key} major`);
  return s;
}

/** Whether this player was taken out before the end. */
export const isGone = (s, seat) => Boolean(s.gone?.[seat]);

function nextSeat(s, seat) {
  const n = s.players.length;
  let next = (seat + 1) % n;
  while (isGone(s, next)) next = (next + 1) % n;
  return next;
}

/** Takes a player out for good. Their cards go under the deck, their piles stay, and the others play on without them. */
export function leave(prev, seat) {
  const s = structuredClone(prev);
  if (isGone(s, seat)) return s;
  s.gone = s.players.map((_, i) => i === seat || isGone(s, i));
  if (s.phase === 'gameEnd') return s;
  const left = s.players.flatMap((_, i) => (s.gone[i] ? [] : [i]));
  if (s.phase === 'play') {
    say(s, seat, 'left the game');
    s.deck.unshift(...s.hands[seat].splice(0));
    if (s.beforeTake) s.beforeTake = leave(s.beforeTake, seat);
  }
  if (left.length < 2) {
    // Nobody to play against, so the last player wins without finishing the round
    if (s.phase === 'play') s.hands = s.hands.map(() => []);
    s.winner = left[0] ?? null;
    s.phase = 'gameEnd';
  } else if (s.phase === 'play' && s.turn === seat) endTurn(s);
  return s;
}

function startTurn(s) {
  if (s.tally) s.tally.turns[s.turn]++;
  s.drawn = false;
  s.drawnCard = null;
  s.plays = 0;
  s.placed = []; // cards added to piles this turn, which computer players leave where they are
  s.mustPlay = null; // a card taken from the discards, until it is played
  s.beforeTake = null; // the state to go back to if the player puts that card back
  s.putBack = false;
}

function countPlay(s, cards) {
  s.plays = (s.plays || 0) + 1;
  if (cards.includes(s.mustPlay)) {
    s.mustPlay = null;
    s.beforeTake = null;
  }
}

function say(s, seat, text) {
  s.log.push({ seat, text });
  if (s.log.length > 40) s.log.shift();
}

export const hasPile = (s, seat) => s.piles.some((p) => p.owner === seat);
/** Whether there is an unseen card to pick up. The top discard does not count, as taking it means playing it. */
export const canDraw = (s) => !s.drawn && (s.deck.length > 0 || s.discard.length > 1);

/** Applies one action for `seat` and returns the new state. Throws an Error with a player-facing message if not allowed. */
export function apply(prev, seat, action, rng = Math.random, now = Date.now()) {
  const s = structuredClone(prev);
  if (action.t === 'next') {
    if (s.phase !== 'roundEnd') throw new Error('The round is not over yet.');
    return deal(s, s.round + 1, rng, now);
  }
  if (s.phase !== 'play') throw new Error('The round is over.');
  if (seat !== s.turn) throw new Error('It is not your turn.');
  tick(s, now);
  s.wrong = null;
  const rules = rulesOf(s);
  const hand = s.hands[seat];
  const take = (card) => {
    const i = hand.indexOf(card);
    if (i < 0) throw new Error('You do not have that card.');
    hand.splice(i, 1);
  };

  const checkDrawn = () => {
    if (canDraw(s)) throw new Error('Pick up a card first.');
  };
  const checkOneLeft = () => {
    if (!hand.length) throw new Error('Keep one card back to discard.');
  };

  switch (action.t) {
    case 'draw': {
      if (s.drawn) throw new Error('You can only pick up once per turn.');
      let card;
      if (action.from === 'discard') {
        if (!s.discard.length) throw new Error('There is no discarded card to take.');
        card = s.discard.pop();
        s.mustPlay = card;
        s.beforeTake = prev;
        say(s, seat, `took the ${cardName(card, rules)}`);
      } else {
        if (!s.deck.length) {
          if (s.discard.length < 2) throw new Error('The deck is empty.');
          const top = s.discard.pop();
          s.deck = shuffle(s.discard, rng);
          s.discard = [top];
          s.reshuffles++;
        }
        card = s.deck.pop();
        say(s, seat, 'picked up from the deck');
      }
      hand.push(card);
      s.drawn = true;
      s.drawnCard = card;
      break;
    }
    case 'putBack': {
      if ((s.mustPlay ?? null) === null) throw new Error('There is no card to put back.');
      const back = structuredClone(s.beforeTake);
      back.putBack = true;
      back.fine = s.fine; // a wrong name still counts
      back.misnamed = s.misnamed;
      if (back.tally) Object.assign(back, { lastMove: now, tally: { ...back.tally, ms: s.tally.ms } });
      say(back, seat, `put the ${cardName(s.mustPlay, rules)} back`);
      return back;
    }
    case 'meld': {
      checkDrawn();
      if (!Array.isArray(action.cards)) throw new Error('Choose some cards first.');
      const options = readPiles(action.cards, rules);
      if (!options.length) throw new Error('Those cards do not make a pile.');
      if (action.cards.length >= hand.length) throw new Error('Keep one card back to discard.');
      const pile = action.as ? options.find((o) => samePile(o, action.as)) : options.length === 1 && options[0];
      if (rules.naming && action.as?.type === 'chord' && !pile && options.some((o) => o.type === 'chord')) {
        action.cards.forEach(take); // checks they hold them all
        hand.push(...action.cards);
        misname(s, seat, action, rules);
        break;
      }
      if (!pile) throw new Error('Say what this pile is first.');
      if (rules.naming && pile.type === 'chord' && !action.as) throw new Error('Name the chord first.');
      action.cards.forEach(take);
      s.piles.push({ ...pile, id: s.nextPile++, owner: seat });
      countPlay(s, action.cards);
      if (s.tally) {
        s.tally.piles[seat]++;
        s.tally.first[seat] ||= s.tally.turns[seat];
        if (pile.type === 'run') s.tally.runs[seat]++;
        if (pile.type === 'chord') s.tally.chords[seat]++;
        if (KINDS[pile.kind]?.extended) s.tally.extended[seat]++;
        s.tally.notes[seat] += pile.cards.filter((_, i) => !isWild(pile, i, rules)).length;
      }
      say(s, seat, `put down ${pileName(pile, rules)}`);
      break;
    }
    case 'add': {
      checkDrawn();
      const i = s.piles.findIndex((p) => p.id === action.pile);
      if (i < 0) throw new Error('That pile is not on the table.');
      if (!hasPile(s, seat)) throw new Error('Put down a pile of your own first.');
      if (!action.at || !hand.includes(action.card)) throw new Error('You do not have that card.');
      const at = addOptions(s.piles[i], action.card, rules)
        .find((o) => o.kind === action.at.kind && o.index === action.at.index && o.note === action.at.note);
      if (!at) throw new Error('That card does not fit there.');
      take(action.card);
      const { pile, taken } = addToPile(s.piles[i], action.card, at, rules);
      s.piles[i] = pile;
      if (taken !== null) hand.push(taken);
      if (s.tally) {
        if (at.kind === 'swap') s.tally.wilds[seat]++;
        if (!isWild(pile, pile.cards.indexOf(action.card), rules)) s.tally.notes[seat]++;
      }
      checkOneLeft();
      countPlay(s, [action.card]);
      s.placed = [...(s.placed ?? []), action.card];
      say(s, seat, taken !== null
        ? `swapped ${at.kind === 'replace' ? 'the wild ' : ''}${cardName(action.card, rules)} for ${at.kind === 'swap' ? 'the wild ' : 'the '}${cardName(taken, rules)}`
        : at.kind === 'grow' ? `made ${pileName(pile, rules)}` : `added ${cardName(action.card, rules)}`);
      break;
    }
    case 'discard': {
      checkDrawn();
      if ((s.mustPlay ?? null) !== null) throw new Error(`Play the ${cardName(s.mustPlay, rules)} first, or put it back.`);
      take(action.card);
      s.discard.push(action.card);
      say(s, seat, `discarded ${cardName(action.card, rules)}`);
      if (hand.length) {
        endTurn(s);
      } else {
        say(s, seat, 'is out!');
        endRound(s, seat);
      }
      break;
    }
    default:
      throw new Error('Unknown move.');
  }
  return s;
}

/** A chord given the wrong name goes back to the hand, with the reason why. */
function misname(s, seat, { as, cards }, rules) {
  const { root, kind } = as;
  if (!Object.hasOwn(KINDS, kind) || !Number.isInteger(root) || root < 0 || root > 11) throw new Error('That is not a chord.');
  s.misnamed = (s.misnamed ?? 0) + 1; // so a page can tell one mistake from the next
  s.fine[seat] += rules.fine;
  const name = chordName(as, rules);
  s.wrong = { seat, n: s.misnamed, name, needs: chordNotes(as, rules), cards, fine: rules.fine };
  say(s, seat, `called a chord ${name}, which was wrong${rules.fine ? `, for ${rules.fine} points` : ''}`);
}

/**
 * Whether nobody can ever go out. A hand never grows from one turn to the next, so a player with one or two cards can't
 * make a new pile, only add to one. Once everyone is down to that and no card in play fits on the end of any pile, the
 * round would go round for ever. Only true when it is certain.
 */
export function isStuck(s) {
  const rules = rulesOf(s);
  if (s.hands.some((h, i) => !isGone(s, i) && h.length >= MIN_PILE)) return false;
  const down = s.piles.flatMap((p) => p.cards);
  const loose = new Set(Array.from({ length: 52 }, (_, c) => c).filter((c) => !down.includes(c)));
  // Cards that could be swapped out of a pile count too, and each may free another.
  for (let size = -1; size !== loose.size;) {
    size = loose.size;
    for (const pile of s.piles) {
      // A chord may lose its wild before it grows, so look past the limit of one.
      if (pile.type === 'chord' && growth(pile, rules).length && [...loose].some((c) => isHome(c, rules))) return false;
      for (const card of [...loose]) {
        for (const at of addOptions(pile, card, rules)) {
          if (at.index === undefined) return false;
          loose.add(pile.cards[at.index]);
        }
      }
    }
  }
  return true;
}

function endTurn(s) {
  const tooLong = s.reshuffles >= MAX_RESHUFFLES;
  if (tooLong || isStuck(s)) {
    s.stuck = tooLong ? 'reshuffles' : true;
    endRound(s, null, lowestHands(s));
    return;
  }
  s.turn = nextSeat(s, s.turn);
  startTurn(s);
}

/** Seats with the fewest points left in hand, who win a stuck round. */
function lowestHands(s) {
  const left = s.hands.map((h, i) => (isGone(s, i) ? Infinity : handPoints(h, rulesOf(s))));
  return left.flatMap((n, i) => (n === Math.min(...left) ? [i] : []));
}

/** out: who went out, if anyone. won: who wins the round and scores 0, which is more than one if a stuck round is level. */
function endRound(s, out, won = [out]) {
  s.winner = won.length === 1 ? won[0] : null;
  s.scores.push(s.hands.map((h, i) => (isGone(s, i) ? null : (won.includes(i) ? 0 : handPoints(h, rulesOf(s))) + s.fine[i])));
  s.fines.push(s.fine); // no score for a player who has left
  if (s.tally) {
    const { first, ...facts } = s.tally;
    (s.history ??= []).push({ round: s.round, winner: out, won, inOne: out !== null && first[out] === facts.turns[out], ...facts });
  }
  s.phase = s.round >= (s.rounds ?? ROUNDS) ? 'gameEnd' : 'roundEnd';
}

export const totals = (s) => s.players.map((_, i) => s.scores.reduce((sum, r) => sum + (r[i] ?? 0), 0));

/** Seats that won finished round `n`, counting from 0. Only a winner can score 0 before fines, as everyone else holds a card. */
export const wonRound = (s, n) => s.scores[n].flatMap((p, i) => (p !== null && p === (s.fines?.[n]?.[i] ?? 0) ? [i] : []));
/** Rounds each player won. */
export const roundsWon = (s) => s.players.map((_, i) => s.scores.filter((_r, n) => wonRound(s, n).includes(i)).length);

/** Seats with the lowest total, out of those still playing. */
export function lowest(s) {
  const t = totals(s).map((v, i) => (isGone(s, i) ? Infinity : v));
  const low = Math.min(...t);
  return t.flatMap((v, i) => (v === low ? [i] : []));
}

/** The winner: lowest total, then most rounds won. More than one seat only if both are level. */
export function leaders(s) {
  const tied = lowest(s);
  const won = roundsWon(s);
  const most = Math.max(...tied.map((i) => won[i]));
  return tied.filter((i) => won[i] === most);
}

/** What `seat` is allowed to see: other hands and the deck are counts only until the round ends. */
export function viewFor(s, seat) {
  const { deck, hands, drawnCard, discard, beforeTake, wrong, ...rest } = s;
  const over = s.phase !== 'play';
  return structuredClone({
    ...rest,
    seat,
    deckCount: deck.length,
    discardCount: discard.length,
    discard: discard.slice(-1),
    drawnCard: s.turn === seat ? drawnCard : null,
    wrong: wrong?.seat === seat ? wrong : null, // it says which cards they hold
    counts: hands.map((h) => h.length),
    hands: hands.map((h, i) => (i === seat || over ? h : null)),
  });
}
