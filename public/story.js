// Story mode: one opponent for each level, easiest first. `bot` is a style in bot.js. The level's rules are in theory.js.
// goal: the skill to show in one game, as well as beating them. `of` counts it from the facts the engine notes each round.
// `winning` is said just before they go out.
import { KEYS } from './theory.js';

const total = (key) => (rows, seat) => rows.reduce((sum, r) => sum + r[key][seat], 0);
const keysPlayed = (rows, seat) => new Set(rows.filter((r) => r.runs[seat] + r.chords[seat] > 0).map((r) => KEYS[r.round - 1])).size;

export const STORY = [
  { name: 'Pip', bot: 'gentle', plays: 'Still learning to read. Never takes the discard and never swaps cards.', hello: 'Is that one a D? Go easy on me.',
    goal: { need: 10, text: 'Read 10 notes', how: 'Play notes to the table as themselves, not as wilds.', of: total('notes') } },
  { name: 'Steph', bot: 'eager', plays: 'Takes handy discards. Never swaps, and gets stuck with long notes.', hello: 'One step at a time. That’s how scales work.',
    goal: { need: 2, text: 'Lay 2 scale runs', how: 'Three or more neighbours from the key’s scale, all one length.', of: total('runs') } },
  { name: 'Tria', bot: 'steady', plays: 'Swaps for wilds, but holds long notes too long.', hello: 'Good things come in threes.',
    goal: { need: 2, text: 'Lay 2 chords', how: 'A major or minor chord in the key, all one length.', of: total('chords') } },
  { name: 'Keyes', bot: 'normal', plays: 'Swaps for wilds and throws long notes away early.', hello: 'I’ve a key for every door. Have you?',
    goal: { need: 6, text: 'Lay runs or chords in 6 keys', how: 'Each key counts once, however many piles you lay in it.', of: keysPlayed } },
  { name: 'Dom', bot: 'hard', plays: 'Hides wilds, then goes out when you least expect it.', hello: 'Name it or lose it.',
    goal: { need: 5, text: 'Name 5 chords', how: 'Lay a chord and give its right name.', of: total('chords') } },
  { name: 'Nona', bot: 'master', plays: 'Remembers every discard and thinks the whole round through.', hello: 'I hear nine notes ahead.', winning: 'This is my last bar!',
    goal: { need: 8, text: 'Name 8 extended chords', how: 'Lay 6ths, 7ths, 9ths, or any of them without a 5th.', of: total('extended') } },
];

/** How far a player has got with an opponent's goal in this game, including the round in play. */
export function goalCount(view, seat = view.seat) {
  const rows = view.phase === 'play' ? [...view.history, { ...view.tally, round: view.round }] : view.history;
  return STORY[view.story].goal.of(rows, seat);
}
export const goalMet = (view, seat) => goalCount(view, seat) >= STORY[view.story].goal.need;
