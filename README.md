# Music Floaters

A card game that teaches notes, scales and chords, for 2 to 4 players. It is based on Floaters, a 13-round rummy-style game.

**Status: playable.** All six levels work in story mode, against the computer and online. It has not been tested with real learners yet.

- [Rules](docs/Rules.md): how to play, and what each level adds
- [Design notes](docs/Design%20notes.md): what is decided and what is open
- [Balance](docs/Balance.md): the simulation results
- [Original rules](docs/Original%20rules.md): the game it grew from

## Run and test

```bash
npm install
npm run dev       # http://localhost:8787
npm test
npm run balance          # simulates the rules with a separate model
npm run balance:engine   # plays the real rules with the computer players
LEVEL=5 node tools/try-online.mjs            # needs npm run dev
STORY=2 node tools/play-ui.mjs hard simple   # needs npm run dev and Playwright
```

GitHub runs `npm test` on every push.

Plain HTML/CSS/JS with no build step, installable as a PWA. `docs/` is an Obsidian vault with a Kanban board.

## Layout

- `public/theory.js`: notes, keys, spelling, chords and what each level allows. `public/engine.js`: the rules, shared by the browser and the server. `public/bot.js`: the computer players. `public/brain.js` runs their thinking in the background
- `public/app.js`: the screens. `public/story.js`: the story opponents and their goals. `public/stats.js`: records and rewards
- `public/textures.js`: all card art, drawn in code. `public/scene.js`: the 3D table
- `public/sound.js` and `public/music.js`: sound effects and background music, made with Web Audio
- `public/cup.js`: tournaments for 5 to 16 players. `public/react.js`: emoji reactions
- `src/worker.js`: online rooms on Cloudflare Workers, one Durable Object per room. `src/push.js`: turn notifications
- `tools/balance.mjs` and `tools/balance-model.mjs`: the music rules simulation, separate from the engine. `tools/engine-balance.mjs`: the same check on the engine itself
- `tools/strategy.mjs`: compares computer player tactics
- `public/vendor/three.js`: bundled by `npm run build:three`, MIT licence. The font is Jost, under `public/fonts/OFL.txt`

If you add files to `public/`, add them to `APP_SHELL` in `sw.js` and bump `CACHE`.

## Deploy to Cloudflare

Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository** → pick this repo. Leave the build command empty and keep the deploy command `npx wrangler deploy`. It deploys as `music-floaters`, separate from the original game.

To try a branch before merging, use `npx wrangler preview` as the deploy command for other branches. Any binding added to `wrangler.jsonc` is needed under `previews` too.

## Licence

No licence. The author keeps all rights: you may read the code here, but not copy, change or share it without permission.

Third-party parts keep their own licences: three.js (MIT) and the Jost font (SIL Open Font License).
