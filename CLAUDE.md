# Music Floaters

A music-teaching version of the card game Floaters. This repo is public: keep private or personal details out of it.

## Where things stand

- The app is a working copy of original Floaters: suits, A-K and 13 rounds. No music rules are built yet
- Read `docs/Rules.md` for the target rules, `docs/Design notes.md` for decisions and open questions, and `docs/Music Floaters Board.md` for the order of work
- Reed and Viola in `public/story.js` are placeholders. All six opponents are due to be replaced, one per level

## What carries over

| Part | Plan |
| --- | --- |
| `src/`, `cup.js`, `scene.js`, `react.js`, `sw.js` | Mostly keep |
| `textures.js`, `app.js`, `stats.js`, `story.js`, `sound.js`, `index.html` | Adapt |
| `engine.js` pile rules and scoring, `bot.js` | Rework |

## Things to know

- A card is a number 0-51. `floor(card / 13)` is the suit, which becomes the note length. `card % 13` is the rank, which becomes low C to high C
- `engine.js` is pure functions on JSON state and runs in both the browser and the Worker. It has no idea of a level yet, and needs one, because levels change which piles are valid
- In the original, `floater` is the round number. Here the wild is the key's home note, and the keys do not go up in order
- `isStuck` in `engine.js` relies on `addOptions` to know what can still be added, so teach `addOptions` how chords grow
- `bot.js` finds piles with its own code, separate from `readPiles` in `engine.js`. Change both
- `tools/balance-model.mjs` already has working logic for all six levels. Use it as a guide, but it leaves out naming and some swaps

## Checks

- `npm test` before every commit. Tests for the original rules should change along with the rules, not be skipped
- `npm run balance` after changing any rule, and update `docs/Balance.md`
- After changing files in `public/`, bump `CACHE` in `sw.js` if the file list changed
