// Tournaments, for rooms with too many players for one table. Everyone is drawn into groups, the best at each table go
// through, and the last table is the final. The Worker runs this; the page uses it to explain the plan.
import { MAX_PLAYERS, isGone, leaders, leave, newGame, roundsWon, shuffle, totals } from './engine.js';

export const MAX_ENTRANTS = 16;
export const CUP_ROUNDS = [3, 5, 13];

/** How many sit at each table: as few tables as possible, as even as possible. */
export function tableSizes(n) {
  const tables = Math.ceil(n / MAX_PLAYERS);
  return Array.from({ length: tables }, (_, i) => Math.floor(n / tables) + (i < n % tables ? 1 : 0));
}

/** How many go through from a table of this size. */
export const places = (size) => (size > 2 ? 2 : 1);

/** Every stage for n players: [{ name, tables: [{ name, size, slots }] }]. A slot is { from: table in the stage before, place }. */
export function planCup(n) {
  const stages = [{ name: 'Group stage', tables: tableSizes(n).map((size, i) => ({ name: `Group ${'ABCD'[i]}`, size, slots: null })) }];
  while (stages.at(-1).tables.length > 1) {
    const before = stages.at(-1).tables;
    const slots = [0, 1].flatMap((place) => before.flatMap(({ size }, from) => (place < places(size) ? [{ from, place }] : [])));
    const tables = tableSizes(slots.length).map((size) => ({ size, slots: [] }));
    // Winners are spread out first, then each runner-up goes where they have met the fewest people
    for (const slot of slots) {
      const met = (t) => t.slots.filter((s) => s.from === slot.from).length;
      const open = tables.filter((t) => t.slots.length < t.size);
      open.sort((a, b) => met(a) - met(b) || a.slots.length - b.slots.length);
      open[0].slots.push(slot);
    }
    const final = tables.length === 1;
    stages.push({ name: final ? 'Final' : 'Semi-finals', tables: tables.map((t, i) => ({ name: final ? 'Final' : `Semi-final ${i + 1}`, ...t })) });
  }
  return stages;
}

const over = (t) => t.game?.phase === 'gameEnd';

function start(table, seats, names, { rounds, level }, rng, out = []) {
  table.seats = seats;
  table.lots = shuffle(seats.map((_, i) => i), rng); // settles anything points and rounds won cannot
  table.game = newGame(seats.map((p) => ({ name: names[p] })), rng, { rounds, level });
  seats.forEach((p, i) => { if (out.includes(p)) table.game = leave(table.game, i); });
}

/** cup: { rounds, level, stages }, as planned above. Each table that has started also has seats (which player sits where), lots and game. */
export function newCup(names, rounds, rng = Math.random, level = 1) {
  const cup = { rounds, level, stages: planCup(names.length) };
  const draw = shuffle(names.map((_, i) => i), rng);
  for (const table of cup.stages[0].tables) start(table, draw.splice(0, table.size), names, cup, rng);
  return cup;
}

/** Seats at a table, best first: lowest total, then most rounds won, then drawn by lot. Anyone who left comes last. */
export function ranking({ game, lots }) {
  const sum = totals(game);
  const won = roundsWon(game);
  return sum.map((_, i) => i).sort((a, b) => isGone(game, a) - isGone(game, b) || sum[a] - sum[b] || won[b] - won[a] || lots[a] - lots[b]);
}

/** Starts the next stage if everyone in this one has finished. out: players who have been taken out. Returns its tables, or none if it is not time yet. */
export function advance(cup, names, rng = Math.random, out = []) {
  const next = cup.stages.findIndex((s) => !s.tables[0].game);
  if (next < 0 || !cup.stages[next - 1].tables.every(over)) return [];
  const before = cup.stages[next - 1].tables;
  const { tables } = cup.stages[next];
  for (const table of tables) {
    start(table, table.slots.map(({ from, place }) => before[from].seats[ranking(before[from])[place]]), names, cup, rng, out);
  }
  return tables;
}

/** The latest table this player sat at: { table, stage }. */
export function seatIn(cup, player) {
  for (let stage = cup.stages.length - 1; stage >= 0; stage--) {
    const table = cup.stages[stage].tables.find((t) => t.seats?.includes(player));
    if (table) return { table, stage };
  }
  return {};
}

export const cupOver = (cup) => over(cup.stages.at(-1).tables[0]);

/** What everyone can see: scores and progress, but no cards. Players are numbers, in the order they joined the room. */
export function cupView(cup) {
  return {
    rounds: cup.rounds,
    level: cup.level,
    stages: cup.stages.map((stage) => ({
      name: stage.name,
      tables: stage.tables.map((t) => {
        if (!t.game) return { name: t.name, size: t.size, slots: t.slots };
        const { phase, round, turn } = t.game;
        const order = ranking(t);
        const sum = totals(t.game);
        return {
          name: t.name,
          size: t.size,
          done: over(t),
          round,
          turn: phase === 'play' ? t.seats[turn] : null,
          rows: order.map((i) => ({ player: t.seats[i], points: sum[i], out: isGone(t.game, i) })), // best first
        };
      }),
    })),
    champions: cupOver(cup) ? leaders(cup.stages.at(-1).tables[0].game).map((i) => cup.stages.at(-1).tables[0].seats[i]) : null,
  };
}
