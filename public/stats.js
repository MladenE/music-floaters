// Records and rewards. The engine notes the facts of each round (state.history, and state.tally for the round in play).
// This turns them into awards for the game on the table, and into one player's own totals, which stay on their device.
import { ROUNDS, isGone, leaders, totals } from './engine.js';

/** Who won a round. `winner` is only whoever went out, as a stuck round goes to the lowest hand. */
const wonBy = (r) => r.won ?? (r.winner === null ? [] : [r.winner]);
const sumOf = (rows, key, seat) => rows.reduce((sum, r) => sum + r[key][seat], 0);

/** Highlights of the game so far: { ms, rounds, awards: [{ key, seats, value }] }. An award nobody has earned is left out. */
export function gameStats(view) {
  const done = view.history ?? [];
  const rows = view.tally && view.phase === 'play' ? [...done, view.tally] : done;
  const won = done.filter((r) => r.winner !== null);
  const awards = [];
  const best = (key, values, pick) => {
    const found = values.filter((x) => x.value > 0);
    if (!found.length) return;
    const value = pick(...found.map((x) => x.value));
    awards.push({ key, value, seats: [...new Set(found.filter((x) => x.value === value).map((x) => x.seat))] });
  };
  const each = (value) => view.players.map((_, seat) => ({ seat, value: value(seat) }));
  best('fastest', won.map((r) => ({ seat: r.winner, value: r.ms })), Math.min);
  best('turns', won.map((r) => ({ seat: r.winner, value: r.turns[r.winner] })), Math.min);
  best('inOne', each((i) => won.filter((r) => r.inOne && r.winner === i).length), Math.max);
  best('out', each((i) => done.filter((r) => wonBy(r).includes(i)).length), Math.max);
  best('piles', each((i) => sumOf(rows, 'piles', i)), Math.max);
  best('runs', each((i) => sumOf(rows, 'runs', i)), Math.max);
  best('chords', each((i) => sumOf(rows, 'chords', i)), Math.max);
  best('wilds', each((i) => sumOf(rows, 'wilds', i)), Math.max);
  return { ms: rows.reduce((sum, r) => sum + r.ms, 0), rounds: done.length, awards };
}

/** A player's totals before their first game. Records are null until set. */
export const NO_STATS = {
  games: 0, wins: 0, cups: 0, rounds: 0, won: 0, out: 0, inOne: 0, piles: 0, runs: 0, chords: 0, wilds: 0, ms: 0, run: 0, bestRun: 0,
  fastest: null, turns: null, mostPiles: null, lowest: null, beaten: 0, seen: [],
};

/** Totals that are records, and which way is better. */
const RECORDS = { fastest: Math.min, turns: Math.min, mostPiles: Math.max, lowest: Math.min };

export const REWARDS = [
  { key: 'first', icon: '🎉', name: 'First one out', how: 'Go out in a round', goal: 1, of: (s) => s.out },
  { key: 'inOne', icon: '💥', name: 'Out in one', how: 'Put your whole hand down in one turn', goal: 1, of: (s) => s.inOne },
  { key: 'quick', icon: '⚡', name: 'Quick finish', how: 'Go out within 3 turns', goal: 1, of: (s) => Number(s.turns !== null && s.turns <= 3) },
  { key: 'minute', icon: '⏱️', name: 'Under a minute', how: 'Go out in under a minute', goal: 1, of: (s) => Number(s.fastest !== null && s.fastest < 60_000) },
  { key: 'run', icon: '🎩', name: 'Hat-trick', how: 'Win 3 rounds in a row', goal: 3, of: (s) => s.bestRun },
  { key: 'thief', icon: '🛟', name: 'Wild thing', how: 'Take 10 wilds from piles', goal: 10, of: (s) => s.wilds },
  { key: 'builder', icon: '🃏', name: 'Pile driver', how: 'Put down 100 piles', goal: 100, of: (s) => s.piles },
  { key: 'low', icon: '🪶', name: 'Light as a feather', how: 'Finish 13 rounds with under 12 points', goal: 1, of: (s) => Number(s.lowest !== null && s.lowest < 12) },
  { key: 'regular', icon: '🪑', name: 'Regular', how: 'Finish 10 games', goal: 10, of: (s) => s.games },
  { key: 'scales', icon: '🪜', name: 'Up the ladder', how: 'Lay 25 runs', goal: 25, of: (s) => s.runs },
  { key: 'chords', icon: '🎶', name: 'In harmony', how: 'Lay 25 chords', goal: 25, of: (s) => s.chords },
  { key: 'keys', icon: '🗝️', name: 'Key holder', how: 'Finish level 4 in Story mode', goal: 4, of: (s) => s.beaten },
  { key: 'maestro', icon: '👑', name: 'Maestro', how: 'Finish level 6 in Story mode', goal: 6, of: (s) => s.beaten },
  { key: 'cup', icon: '🏆', name: 'Champion', how: 'Win a tournament', goal: 1, of: (s) => s.cups },
];
export const earned = (stats) => REWARDS.filter((r) => r.of(stats) >= r.goal).map((r) => r.key);

/**
 * Adds whatever is new in this game to the player's totals. Safe to call again with the same game, as `seen` remembers how
 * much of it has been counted. skip: the computer was playing for them, so nothing counts.
 * Returns { stats, records, rewards }, the last two being what is new.
 */
export function record(stats, view, { skip = false, champion = false, beaten = 0 } = {}) {
  const s = { ...NO_STATS, ...stats, won: stats.won ?? stats.out ?? 0 }; // these used to be the same thing
  s.beaten = Math.max(s.beaten, beaten);
  const news = () => {
    const had = earned({ ...NO_STATS, ...stats });
    return {
      stats: s,
      records: Object.keys(RECORDS).filter((k) => (stats[k] ?? null) !== null && s[k] !== stats[k]), // the first time is not a record broken
      rewards: earned(s).filter((k) => !had.includes(k)),
    };
  };
  if (!view.id || !view.history) return news(); // started before there were stats
  const { seat, history } = view;
  const old = s.seen.find((g) => g.id === view.id) ?? { id: view.id, round: 0, over: false };
  const mark = { ...old };
  const beat = (key, value) => { s[key] = s[key] === null ? value : RECORDS[key](s[key], value); };
  for (const r of history) {
    if (r.round <= mark.round) continue;
    mark.round = r.round;
    if (skip) continue;
    s.rounds++;
    s.ms += r.ms;
    s.piles += r.piles[seat];
    s.runs += r.runs[seat];
    s.chords += r.chords[seat];
    s.wilds += r.wilds[seat];
    if (!wonBy(r).includes(seat)) { s.run = 0; continue; }
    s.won++;
    s.run++;
    s.bestRun = Math.max(s.bestRun, s.run);
    if (r.winner !== seat) continue;
    s.out++;
    if (r.inOne) s.inOne++;
    beat('fastest', r.ms);
    beat('turns', r.turns[seat]);
  }
  if (view.phase === 'gameEnd' && !mark.over) {
    mark.over = true;
    if (!skip && !isGone(view, seat)) {
      const best = leaders(view);
      s.games++;
      if (best.length === 1 && best[0] === seat) s.wins++;
      if (champion) s.cups++;
      const piles = sumOf(history, 'piles', seat);
      if (piles) beat('mostPiles', piles);
      if (view.scores.length === ROUNDS) beat('lowest', totals(view)[seat]);
    }
  }
  if (mark.round !== old.round || mark.over !== old.over) s.seen = [...s.seen.filter((g) => g.id !== view.id), mark].slice(-30);
  return news();
}

/** 45 s, 2 min 5 s, 3 h 20 min */
export function timeText(ms) {
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs} s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins} min${secs % 60 ? ` ${secs % 60} s` : ''}`;
  return `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ''}`;
}
