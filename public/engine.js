// Floaters rules engine. Pure functions on plain JSON state, shared by the browser and the Worker.
// A card is a number 0-51: suit = floor(card / 13), rank = card % 13 + 1 (ace = 1, king = 13).

export const ROUNDS = 13;
export const HAND_SIZE = 7;
export const MIN_PILE = 3;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
export const FLOATER_POINTS = 15;
// Safety net: a round that has gone through the deck this many times ends, and everyone scores.
export const MAX_RESHUFFLES = 6;

export const SUITS = ['♠', '♥', '♣', '♦'];
export const SUIT_NAMES = ['spades', 'hearts', 'clubs', 'diamonds'];
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_NAMES = ['Ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King'];

export const rankOf = (c) => (c % 13) + 1;
export const suitOf = (c) => Math.floor(c / 13);
export const cardOf = (suit, rank) => suit * 13 + rank - 1;
export const rankLabel = (r) => RANKS[r - 1];
export const rankName = (r) => RANK_NAMES[r - 1];
export const cardLabel = (c) => rankLabel(rankOf(c)) + SUITS[suitOf(c)];
export const cardName = (c) => `${rankName(rankOf(c))} of ${SUIT_NAMES[suitOf(c)]}`;

export function cardPoints(card, floater) {
  const r = rankOf(card);
  return r === floater ? FLOATER_POINTS : Math.min(r, 10);
}
export const handPoints = (hand, floater) => hand.reduce((sum, c) => sum + cardPoints(c, floater), 0);

// ---------- Piles ----------
// { type: 'set', rank, cards } or { type: 'run', suit, start, cards }; run cards are in rank order.

/** True when the card at `i` is a floater standing in for another card, so it can be taken. */
export function isWild(pile, i) {
  const c = pile.cards[i];
  return pile.type === 'set' ? rankOf(c) !== pile.rank : c !== cardOf(pile.suit, pile.start + i);
}

/** Every pile these cards could make. More than one result means the player must declare which. */
export function readPiles(cards, floater) {
  const n = cards.length;
  if (n < MIN_PILE || new Set(cards).size !== n) return [];
  const floaters = cards.filter((c) => rankOf(c) === floater);
  const plain = cards.filter((c) => rankOf(c) !== floater);
  if (!plain.length) return n <= 4 ? [{ type: 'set', rank: floater, cards: [...cards] }] : [];

  const out = [];
  const rank = rankOf(plain[0]);
  if (n <= 4 && plain.every((c) => rankOf(c) === rank)) {
    out.push({ type: 'set', rank, cards: [...plain, ...floaters] });
  }
  const suit = suitOf(plain[0]);
  if (n <= 13 && plain.every((c) => suitOf(c) === suit)) {
    for (let start = 1; start + n - 1 <= 13; start++) {
      if (!plain.every((c) => rankOf(c) >= start && rankOf(c) < start + n)) continue;
      const slots = Array(n).fill(null);
      const spare = [];
      for (const c of cards) {
        const at = rankOf(c) - start;
        if (suitOf(c) === suit && at >= 0 && at < n) slots[at] = c;
        else spare.push(c);
      }
      out.push({ type: 'run', suit, start, cards: slots.map((c) => c ?? spare.shift()) });
    }
  }
  return out;
}

const samePile = (a, b) => a.type === b.type && a.rank === b.rank && a.suit === b.suit && a.start === b.start;

/**
 * Where `card` can go on a pile. 'low' / 'high' extend a run and 'join' makes a set of three into four; the others exchange it for the card at `index`:
 * 'swap' takes a floater by playing the card it stands for, 'replace' takes a plain card by playing a floater.
 */
export function addOptions(pile, card, floater) {
  const out = [];
  pile.cards.forEach((there, index) => {
    if (!isWild(pile, index)) {
      if (rankOf(card) === floater && rankOf(there) !== floater) out.push({ kind: 'replace', index });
      return;
    }
    const fits = pile.type === 'set' ? rankOf(card) === pile.rank : card === cardOf(pile.suit, pile.start + index);
    if (fits) out.push({ kind: 'swap', index });
  });
  if (pile.type === 'set' && pile.cards.length < 4 && (rankOf(card) === pile.rank || rankOf(card) === floater)) {
    out.push({ kind: 'join' });
  }
  if (pile.type === 'run') {
    const end = pile.start + pile.cards.length;
    const fits = (r) => rankOf(card) === floater || card === cardOf(pile.suit, r);
    if (pile.start > 1 && fits(pile.start - 1)) out.push({ kind: 'low' });
    if (end <= 13 && fits(end)) out.push({ kind: 'high' });
  }
  return out;
}

/** Returns { pile, taken }: the changed pile and the card taken from it, if any. */
export function addToPile(pile, card, at) {
  const cards = [...pile.cards];
  if (at.kind === 'swap' || at.kind === 'replace') {
    const taken = cards[at.index];
    cards[at.index] = card;
    return { pile: { ...pile, cards }, taken };
  }
  if (at.kind === 'low') return { pile: { ...pile, start: pile.start - 1, cards: [card, ...cards] }, taken: null };
  return { pile: { ...pile, cards: [...cards, card] }, taken: null };
}

export function pileName(pile) {
  if (pile.type === 'set') return `${pile.cards.length === 4 ? 'four' : 'three'} ${rankName(pile.rank)}s`;
  const end = pile.start + pile.cards.length - 1;
  return `${rankLabel(pile.start)} to ${rankLabel(end)} of ${SUIT_NAMES[pile.suit]}`;
}

// ---------- Game ----------

export function shuffle(cards, rng = Math.random) {
  const a = [...cards];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** players: [{ name, bot? }]. rounds: fewer than 13 for a short game. */
export function newGame(players, rng = Math.random, rounds = ROUNDS) {
  if (players.length < MIN_PLAYERS || players.length > MAX_PLAYERS) throw new Error('Floaters needs 2 to 4 players.');
  const state = {
    players: players.map((p) => ({ name: p.name, bot: p.bot || null })),
    rounds,
    scores: [],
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
  s.floater = round;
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
  // ms played, then for each player: turns started, piles put down, floaters taken, and the turn of their first pile
  s.tally = { ms: 0, turns: Array(n).fill(0), piles: Array(n).fill(0), floaters: Array(n).fill(0), first: Array(n).fill(0) };
  s.lastMove = now;
  startTurn(s);
  say(s, s.turn, `starts round ${round}`);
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
        say(s, seat, `took the ${cardLabel(card)}`);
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
      if (back.tally) Object.assign(back, { lastMove: now, tally: { ...back.tally, ms: s.tally.ms } });
      say(back, seat, `put the ${cardLabel(s.mustPlay)} back`);
      return back;
    }
    case 'meld': {
      checkDrawn();
      if (!Array.isArray(action.cards)) throw new Error('Choose some cards first.');
      const options = readPiles(action.cards, s.floater);
      if (!options.length) throw new Error('Those cards do not make a pile.');
      const pile = action.as ? options.find((o) => samePile(o, action.as)) : options.length === 1 && options[0];
      if (!pile) throw new Error('Say what this pile is first.');
      action.cards.forEach(take);
      checkOneLeft();
      s.piles.push({ ...pile, id: s.nextPile++, owner: seat });
      countPlay(s, action.cards);
      if (s.tally) {
        s.tally.piles[seat]++;
        s.tally.first[seat] ||= s.tally.turns[seat];
      }
      const killed = pile.type === 'set' && pile.rank === s.floater;
      say(s, seat, killed ? `sank ${pile.cards.length === 4 ? 'four' : 'three'} floaters` : `put down ${pileName(pile)}`);
      break;
    }
    case 'add': {
      checkDrawn();
      const i = s.piles.findIndex((p) => p.id === action.pile);
      if (i < 0) throw new Error('That pile is not on the table.');
      if (!hasPile(s, seat)) throw new Error('Put down a pile of your own first.');
      if (!action.at || !hand.includes(action.card)) throw new Error('You do not have that card.');
      const at = addOptions(s.piles[i], action.card, s.floater)
        .find((o) => o.kind === action.at.kind && o.index === action.at.index);
      if (!at) throw new Error('That card does not fit there.');
      take(action.card);
      const { pile, taken } = addToPile(s.piles[i], action.card, at);
      s.piles[i] = pile;
      if (taken !== null) hand.push(taken);
      if (at.kind === 'swap' && s.tally) s.tally.floaters[seat]++;
      checkOneLeft();
      countPlay(s, [action.card]);
      s.placed = [...(s.placed ?? []), action.card];
      say(s, seat, taken !== null
        ? `swapped ${at.kind === 'replace' ? 'the floater ' : ''}${cardLabel(action.card)} for ${at.kind === 'swap' ? 'the floater ' : 'the '}${cardLabel(taken)}`
        : `added ${cardLabel(action.card)}`);
      break;
    }
    case 'discard': {
      checkDrawn();
      if ((s.mustPlay ?? null) !== null) throw new Error(`Play the ${cardLabel(s.mustPlay)} first, or put it back.`);
      take(action.card);
      s.discard.push(action.card);
      say(s, seat, `discarded ${cardLabel(action.card)}`);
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

/**
 * Whether nobody can ever go out. A hand never grows from one turn to the next, so a player with one or two cards can't
 * make a new pile, only add to one. Once everyone is down to that and no card in play fits on the end of any pile, the
 * round would go round for ever. Only true when it is certain.
 */
export function isStuck(s) {
  if (s.hands.some((h, i) => !isGone(s, i) && h.length >= MIN_PILE)) return false;
  const down = s.piles.flatMap((p) => p.cards);
  const loose = new Set(Array.from({ length: 52 }, (_, c) => c).filter((c) => !down.includes(c)));
  // Cards that could be swapped out of a pile count too, and each may free another.
  for (let size = -1; size !== loose.size;) {
    size = loose.size;
    for (const pile of s.piles) {
      for (const card of [...loose]) {
        for (const at of addOptions(pile, card, s.floater)) {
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
  const left = s.hands.map((h, i) => (isGone(s, i) ? Infinity : handPoints(h, s.floater)));
  return left.flatMap((n, i) => (n === Math.min(...left) ? [i] : []));
}

/** out: who went out, if anyone. won: who wins the round and scores 0, which is more than one if a stuck round is level. */
function endRound(s, out, won = [out]) {
  s.winner = won.length === 1 ? won[0] : null;
  s.scores.push(s.hands.map((h, i) => (isGone(s, i) ? null : won.includes(i) ? 0 : handPoints(h, s.floater)))); // no score for a player who has left
  if (s.tally) {
    const { first, ...facts } = s.tally;
    (s.history ??= []).push({ round: s.round, winner: out, won, inOne: out !== null && first[out] === facts.turns[out], ...facts });
  }
  s.phase = s.round >= (s.rounds ?? ROUNDS) ? 'gameEnd' : 'roundEnd';
}

export const totals = (s) => s.players.map((_, i) => s.scores.reduce((sum, r) => sum + (r[i] ?? 0), 0));

/** Rounds each player won. Only a winner can score 0, as everyone else holds a card. */
export const roundsWon = (s) => s.players.map((_, i) => s.scores.filter((r) => r[i] === 0).length);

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
  const { deck, hands, drawnCard, discard, beforeTake, ...rest } = s;
  const over = s.phase !== 'play';
  return structuredClone({
    ...rest,
    seat,
    deckCount: deck.length,
    discardCount: discard.length,
    discard: discard.slice(-1),
    drawnCard: s.turn === seat ? drawnCard : null,
    counts: hands.map((h) => h.length),
    hands: hands.map((h, i) => (i === seat || over ? h : null)),
  });
}
