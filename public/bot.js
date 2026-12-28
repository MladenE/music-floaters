// Computer players. They only use what a person in that seat could see: their hand, the table and the top discard.
import {
  addOptions, addToPile, cardPoints, handPoints, hasPile, readChord, readRuns, readSet, shuffle,
} from './engine.js';
import { cardOf, isHome, lengthOf, noteOf, pitchOf, rulesOf } from './theory.js';

const NODE_LIMIT = 4000;
const QUICK_LIMIT = 60; // when imagining how a round might go
// A bot stops swapping after this many plays in a turn, to keep its turns short.
const SWAP_LIMIT = 10;

function choose(list, k) {
  if (k === 0) return [[]];
  if (list.length < k) return [];
  const [head, ...tail] = list;
  return [...choose(tail, k - 1).map((c) => [head, ...c]), ...choose(tail, k)];
}

/** Every pile that can be made from a hand, as { cards, as } moves. */
export function findPiles(hand, rules) {
  const homes = hand.filter((c) => isHome(c, rules));
  const plain = hand.filter((c) => !isHome(c, rules));
  const out = [];
  const tried = new Set();
  const add = (cards, read) => {
    const key = [...cards].sort((a, b) => a - b).join();
    if (tried.has(key)) return;
    tried.add(key);
    for (const as of read(cards, rules)) out.push({ t: 'meld', cards, as });
  };
  for (const size of [3, 4]) for (const all of choose(homes, size)) add(all, readSet);
  for (const pitch of new Set(plain.map(pitchOf))) {
    const same = plain.filter((c) => pitchOf(c) === pitch);
    if (same.length + homes.length < 3) continue;
    for (const size of [3, 4]) {
      for (let n = 1; n <= Math.min(size, same.length); n++) {
        for (const some of choose(same, n)) for (const extra of choose(homes, size - n)) add([...some, ...extra], readSet);
      }
    }
  }
  const { line, wild, chords } = rules;
  tried.clear();
  for (const length of new Set(plain.map(lengthOf))) {
    const has = line.map((note) => hand.includes(cardOf(length, note)));
    const own = line.findIndex((note, i) => note === wild && has[i]);
    for (let start = 0; start + 3 <= line.length; start++) {
      let count = has[start] + has[start + 1];
      for (let end = start + 2; end < line.length; end++) {
        count += has[end];
        const ownIn = own >= start && own <= end ? 1 : 0;
        const gaps = end - start + 1 - count;
        if (count === ownIn || gaps > homes.length - ownIn) continue;
        const natural = line.slice(start, end + 1).map((note) => cardOf(length, note)).filter((c) => hand.includes(c));
        const spare = homes.filter((c) => !natural.includes(c));
        for (const extra of choose(spare, gaps)) add([...natural, ...extra], readRuns);
      }
    }
    if (!chords.length) continue;
    const held = Array.from({ length: 12 }, () => []); // the cards of this length for each pitch, wild last
    for (const c of [...plain, ...homes]) if (lengthOf(c) === length) held[pitchOf(c)].push(c);
    let mask = 0;
    held.forEach((cards, pitch) => { if (cards.length) mask |= 1 << pitch; });
    for (const chord of chords) {
      const missing = chord.mask & ~mask;
      if (missing & (missing - 1)) continue; // two or more notes short
      if (missing && !homes.length) continue;
      let picks = [[]];
      for (const pitch of chord.tones) if (held[pitch].length) picks = picks.flatMap((p) => held[pitch].map((c) => [...p, c])); // low or high C
      for (const pick of picks) {
        for (const extra of missing ? homes.filter((c) => !pick.includes(c)) : [null]) {
          const cards = extra === null ? pick : [...pick, extra];
          const as = readChord(cards, chord, rules);
          if (as) out.push({ t: 'meld', cards, as });
        }
      }
    }
  }
  return out;
}

/** Points left after discarding the highest card, which ends every turn. */
const pointsLeft = (hand, rules) => handPoints(hand, rules) - Math.max(...hand.map((c) => cardPoints(c, rules)));

/** Finds the run of moves that leaves the fewest points once a card is discarded. `out` means only that card is left. If `must` is a card, only plans that play it count.
 * `swaps` is false for no swapping, or a list of cards already placed this turn, which are not to be taken back. */
export function bestPlays(hand, piles, owns, rules, swaps = [], must = null, limit = NODE_LIMIT) {
  let best = { plays: [], left: must === null ? pointsLeft(hand, rules) : Infinity, out: false };
  let nodes = 0;
  const seen = new Set();
  const search = (h, table, own, plays, replaced, placed) => {
    if (!h.length || best.out || nodes++ > limit) return;
    const key = `${[...h].sort((a, b) => a - b)}|${table.map((p) => p.cards).join('/')}`;
    if (seen.has(key)) return;
    seen.add(key);
    const left = pointsLeft(h, rules);
    if (left < best.left && !h.includes(must)) best = { plays, left, out: h.length === 1 };
    if (h.length === 1) return;
    for (const m of findPiles(h, rules)) {
      // New piles have no id yet, so the search does not add to them; the next pass of the bot's turn will.
      search(h.filter((c) => !m.cards.includes(c)), table, true, [...plays, m], replaced, placed);
    }
    if (!own) return;
    table.forEach((pile, i) => {
      for (const card of h) {
        for (const at of addOptions(pile, card, rules)) {
          const isReplace = at.kind === 'replace';
          if (at.kind === 'swap' && !swaps) continue;
          if (isReplace && (!swaps || replaced)) continue; // one per plan keeps the search small
          const { pile: next, taken } = addToPile(pile, card, at, rules);
          if (placed.includes(taken)) continue;
          const rest = h.filter((c) => c !== card);
          if (taken !== null) rest.push(taken);
          search(rest, table.with(i, next), own, [...plays, { t: 'add', pile: pile.id, card, at }], replaced || isReplace, [...placed, card]);
        }
      }
    });
  };
  search(hand, piles, owns, [], false, swaps || []);
  return best;
}

/**
 * How a bot plays. tools/strategy.mjs plays styles against each other to find what works.
 * swaps: exchange cards with piles. take: take the top discard when it leaves fewer points ('better'), whenever it
 * can be played ('always') or 'never'. hold: keep back 'nothing', 'wilds' or 'all' piles until about to go out.
 * danger: stop holding back once someone has this few cards. points: how keen to discard high cards.
 * pair / near: how much to value the same note in another length, and scale neighbours 1, 2 and 3 away. chord: notes that share a chord.
 * guard: how much to avoid discarding cards that fit the table.
 * think: imagine the rest of the round before each move. Up to `worlds` deals for each idea, `width` discards considered
 * for each plan, `turns` at most, for `ms` milliseconds. `proof` is how sure it must be to overrule the Hard player's move.
 */
export const NORMAL = {
  swaps: true, take: 'better', hold: 'nothing', danger: 2, points: 1.1, pair: 5, near: [3, 2, 1], chord: 3, guard: 3,
};
// The best tactics found by tools/strategy.mjs. Holding wilds back pays with 2 or 3 players, but not with 4.
const HARD = { ...NORMAL, points: 1.75, hold: 'wilds', danger: 3, withFour: { hold: 'nothing' } };
const EASY = { ...NORMAL, swaps: false, guard: 0 };
export const STYLES = {
  easy: EASY, normal: NORMAL, hard: HARD,
  // Story mode only, each measured to be harder than the last: docs/Balance.md
  gentle: { ...EASY, take: 'never', points: 0 },
  eager: { ...EASY, points: 0 },
  steady: { ...NORMAL, points: 0, guard: 0 },
  master: { ...HARD, think: { worlds: 120, width: 3, turns: 60, win: 0, proof: 1, ms: 800 } },
};

const swapsFor = (view, style) => style.swaps && (view.plays || 0) < SWAP_LIMIT && (view.placed ?? []);

/** How useful a card is to keep: the same note in other lengths, and near neighbours and chord notes in its own length. */
function keepValue(card, hand, rules, style) {
  if (isHome(card, rules)) return 100;
  const { line, harmony } = rules;
  const at = line.indexOf(noteOf(card));
  let value = 0;
  for (const c of hand) {
    if (c === card) continue;
    if (pitchOf(c) === pitchOf(card)) value += lengthOf(c) === lengthOf(card) ? 0 : style.pair;
    else if (lengthOf(c) === lengthOf(card)) {
      const near = line.indexOf(noteOf(c));
      if (at >= 0 && near >= 0) value += style.near[Math.abs(near - at) - 1] ?? 0;
      value += harmony[pitchOf(c) * 12 + pitchOf(card)] * style.chord;
    }
  }
  return value - cardPoints(card, rules) * style.points;
}

export function chooseDiscard(hand, piles, rules, style = NORMAL) {
  const score = (c) => {
    let v = keepValue(c, hand, rules, style);
    // Do not hand the next player a card that fits the table.
    if (style.guard && piles.some((p) => addOptions(p, c, rules).length)) v += style.guard;
    return v;
  };
  const scores = hand.map(score);
  return hand[scores.indexOf(Math.min(...scores))];
}

/** A hand and table after some plays. */
function afterPlays(hand, piles, plays, seat, rules) {
  let h = hand; let table = piles;
  for (const m of plays) {
    if (m.t === 'meld') {
      h = h.filter((c) => !m.cards.includes(c));
      table = [...table, { ...m.as, id: `new${table.length}`, owner: seat }];
    } else {
      const i = table.findIndex((p) => p.id === m.pile);
      const { pile, taken } = addToPile(table[i], m.card, m.at, rules);
      h = h.filter((c) => c !== m.card);
      if (taken !== null) h.push(taken);
      table = table.with(i, pile);
    }
  }
  return { hand: h, piles: table };
}

const canUse = (card, hand, piles, own, rules) => (own && piles.some((p) => addOptions(p, card, rules).length > 0))
  || findPiles([...hand, card], rules).some((m) => m.cards.includes(card));

/** Takes a whole turn in an imagined round, much as the Hard player would but thinking less. Changes `s`. */
function quickTurn(s, style, forced) {
  const { rules, turn } = s;
  const own = hasPile(s, turn);
  let hand = s.hands[turn];
  let plays;
  if (forced !== 'deck' && !s.drawn && s.discard.length) {
    const top = s.discard.at(-1);
    if (canUse(top, hand, s.piles, own, rules)) {
      const after = bestPlays([...hand, top], s.piles, own, rules, [], top, QUICK_LIMIT);
      if (after.plays.length && (forced || after.left < bestPlays(hand, s.piles, own, rules, [], null, QUICK_LIMIT).left)) {
        plays = after.plays;
        hand = [...hand, s.discard.pop()];
      }
    }
  }
  if (!plays) {
    if (!s.drawn) {
      if (!s.deck.length) {
        const top = s.discard.pop();
        s.deck = shuffle(s.discard);
        s.discard = top === undefined ? [] : [top];
        s.reshuffles++;
      }
      if (s.deck.length) hand = [...hand, s.deck.pop()];
    }
    const best = bestPlays(hand, s.piles, own, rules, [], null, QUICK_LIMIT);
    plays = best.plays;
    if (!best.out && style.hold === 'wilds' && plays.length && !s.hands.some((h, i) => i !== turn && h.length <= style.danger)) {
      const plain = hand.filter((c) => !isHome(c, rules));
      if (plain.length < hand.length) plays = plain.length ? bestPlays(plain, s.piles, own, rules, [], null, QUICK_LIMIT).plays : [];
    }
  }
  const next = afterPlays(hand, s.piles, plays, turn, rules);
  endQuickTurn(s, next, chooseDiscard(next.hand, next.piles, rules, style));
}

function endQuickTurn(s, { hand, piles }, card) {
  s.piles = piles;
  s.hands = s.hands.with(s.turn, hand.filter((c) => c !== card));
  s.discard.push(card);
  s.drawn = false;
  if (hand.length === 1) s.winner = s.turn;
  s.turn = (s.turn + 1) % s.hands.length;
}

/**
 * Plays the rest of the round many times over for each idea, and picks the one that turns out best. The cards it
 * cannot see are dealt at random each time, so it never peeks; it only rules out cards that have been discarded
 * (view.memory), as a player with a good memory would.
 */
function think(view, best, hard, style) {
  const { seat, piles } = view;
  const rules = rulesOf(view);
  const { worlds, width, turns, win } = style.think;
  const hand = view.hands[seat];
  const own = hasPile(view, seat);
  const top = view.discard[0];
  const ideas = []; // { first: the action to take, start: how an imagined round carries on from it }
  if (!view.drawn && (view.deckCount || view.discardCount > 1)) {
    if (top === undefined || view.putBack || !canUse(top, hand, piles, own, rules)) return { t: 'draw', from: 'deck' };
    for (const from of hard.from === 'deck' ? ['deck', 'discard'] : ['discard', 'deck']) ideas.push({ first: { t: 'draw', from }, start: (s) => quickTurn(s, style, from) });
  } else {
    const plain = hand.filter((c) => !isHome(c, rules));
    const plans = [best.plays];
    for (const plays of [plain.length ? bestPlays(plain, piles, own, rules, swapsFor(view, style)).plays : [], []]) {
      if (!plans.some((p) => p.length === plays.length)) plans.push(plays);
    }
    for (const plays of plans) {
      const next = afterPlays(hand, piles, plays, seat, rules);
      const likely = [...next.hand].sort((a, b) => keepValue(a, next.hand, rules, style) - keepValue(b, next.hand, rules, style));
      if (hard.t === 'discard' && !plays.length) likely.unshift(...likely.splice(likely.indexOf(hard.card), 1));
      for (const card of likely.slice(0, width)) ideas.push({ first: plays[0] ?? { t: 'discard', card }, start: (s) => endQuickTurn(s, next, card) });
    }
    if (ideas.length === 1) return ideas[0].first;
    const same = (a) => a.t === hard.t && a.card === hard.card && String(a.cards) === String(hard.cards) && a.pile === hard.pile;
    ideas.sort((a, b) => same(b.first) - same(a.first));
  }

  const discard = view.memory ?? view.discard;
  const seen = new Set([...hand, ...piles.flatMap((p) => p.cards), ...discard]);
  const unseen = Array.from({ length: 52 }, (_, c) => c).filter((c) => !seen.has(c));
  // The first idea is what the Hard player would do. Another has to do better by more than luck would explain.
  const n = ideas.length;
  const sum = Array(n).fill(0); const squares = Array(n).fill(0); // of each idea's lead over the first
  const live = new Set(ideas.keys());
  const error = (k, count) => Math.sqrt(Math.max(squares[k] / count - (sum[k] / count) ** 2, 0.1) / count);
  const started = Date.now();
  let done = 0;
  while (done < worlds && live.size > 1 && (done < 24 || Date.now() - started < style.think.ms)) {
    const deck = shuffle(unseen);
    const hands = view.counts.map((count, i) => (i === seat ? hand : deck.splice(0, count)));
    let first = 0;
    for (const k of live) {
      const s = { rules, turn: seat, drawn: view.drawn, hands, piles, deck: [...deck], discard: [...discard], reshuffles: 0, winner: null };
      ideas[k].start(s);
      for (let t = 0; s.winner === null && t < turns; t++) quickTurn(s, style);
      const points = s.hands.map((h) => handPoints(h, rules));
      const mine = points[seat];
      const result = (points.reduce((a, b) => a + b, 0) - mine) / (points.length - 1) - mine + (s.winner === seat ? win : 0);
      if (k === 0) first = result;
      else {
        sum[k] += result - first;
        squares[k] += (result - first) ** 2;
      }
    }
    done++;
    // Stop spending time on ideas that are clearly worse.
    if (done >= 24 && done % 8 === 0) for (const k of live) if (k && sum[k] / done + 1.5 * error(k, done) < 0) live.delete(k);
  }
  let pick = 0; let lead = 0;
  for (const k of live) {
    const sure = k ? sum[k] / done - style.think.proof * error(k, done) : 0;
    if (sure > lead) { pick = k; lead = sure; }
  }
  return ideas[pick].first;
}

/** Whether a computer player has picked up and can now go out, which it always does if it can. */
export function canGoOut(view, style = STYLES[view.players[view.seat].bot] ?? NORMAL) {
  return view.drawn && bestPlays(view.hands[view.seat], view.piles, hasPile(view, view.seat), rulesOf(view), swapsFor(view, style), view.mustPlay ?? null).out;
}

/** The bot's next single action, given viewFor(state, seat). Call again until its turn ends. */
export function botAction(view, chosen = STYLES[view.players[view.seat].bot] ?? NORMAL) {
  const style = view.players.length === 4 ? { ...chosen, ...chosen.withFour } : chosen;
  const { seat, piles } = view;
  const rules = rulesOf(view);
  const hand = view.hands[seat];
  const swaps = swapsFor(view, style);
  const must = view.mustPlay ?? null;
  const own = hasPile(view, seat);
  const best = bestPlays(hand, piles, own, rules, swaps, must);
  if (must !== null) return best.plays[0] ?? { t: 'putBack' };

  if (style.think && !best.out) return think(view, best, botAction(view, { ...style, think: null }), style);

  const danger = view.counts.some((n, i) => i !== seat && !view.gone?.[i] && n <= style.danger);
  if (!view.drawn) {
    const top = view.discard[0];
    if (top !== undefined && !view.putBack && style.take !== 'never') {
      const after = bestPlays([...hand, top], piles, own, rules, swaps, top);
      const allowed = style.hold !== 'all' || after.out || danger;
      if (allowed && after.left < (style.take === 'always' ? Infinity : best.left)) return { t: 'draw', from: 'discard' };
    }
    if (view.deckCount || view.discardCount > 1) return { t: 'draw', from: 'deck' };
  }
  let plays = best.plays;
  if (!best.out && !danger) {
    if (style.hold === 'all') plays = [];
    else if (style.hold === 'wilds') {
      const plain = hand.filter((c) => !isHome(c, rules));
      plays = plain.length ? bestPlays(plain, piles, own, rules, swaps).plays : [];
    }
  }
  if (plays.length) return plays[0];
  return { t: 'discard', card: chooseDiscard(hand, piles, rules, style) };
}
