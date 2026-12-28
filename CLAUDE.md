# Music Floaters

A music-teaching version of the card game Floaters. This repo is public: keep private or personal details out of it.

## Where things stand

- All six levels work: in story mode, against the computer, online and in tournaments
- Read `docs/Rules.md` for the rules, `docs/Design notes.md` for decisions and open questions, and `docs/Music Floaters Board.md` for what is left
- The story opponents' portraits reuse the old picture cards' faces, and are due to be redrawn
- There is deliberately no licence: the author keeps all rights. Do not add one

## Things to know

- A card is a number 0-51. `floor(card / 13)` is the note length, and `card % 13` is the note, from low C to high C. A pitch is `note % 12`, where both Cs are 0
- `theory.js` holds everything about keys, spelling, chords and levels. `rulesFor(level, round)` gives what a round allows, and most functions in `engine.js` and `bot.js` take that as `rules`
- State holds `level` and `round`, never the key or the wild. Use `rulesOf(state)`
- The wild is the key's home note, and the keys do not go up in order. A home note can be itself or a wild, so many hands read more than one way
- `isStuck` in `engine.js` relies on `addOptions` and `growth` to know what can still be added
- `bot.js` finds piles with its own faster search, `findPiles`. A test checks it against `readPiles`, so change both
- At levels 5 and 6 a wrong chord name is a move, not an error: see `misname`. `scores` include the fines, so use `wonRound` rather than looking for a 0
- `tools/balance-model.mjs` is a separate model of the same rules, and leaves out naming and some swaps

## Checks

- `npm test` before every commit. Tests for the original rules should change along with the rules, not be skipped
- GitHub also runs the tests on every push
- `npm run balance` and `npm run balance:engine` after changing any rule, and update `docs/Balance.md`
- After changing files in `public/`, bump `CACHE` in `sw.js` if the file list changed
