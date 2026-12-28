# Music Floaters

A card game that teaches notes, scales and chords, for 2 to 4 players. It is based on Floaters, a 13-round rummy-style game.

**Status: just started.** The app here is still the original Floaters under a new name. The music rules are drafted and simulated, but not built.

- [Rules](docs/Rules.md): the draft music rules
- [Design notes](docs/Design%20notes.md): what is decided and what is open
- [Balance](docs/Balance.md): the simulation results
- [Original rules](docs/Original%20rules.md): what the app plays today

## Run and test

```bash
npm install
npm run dev       # http://localhost:8787
npm test
npm run balance   # simulates the draft music rules
node tools/try-online.mjs
node tools/play-ui.mjs hard simple   # needs Playwright
```

Plain HTML/CSS/JS with no build step, installable as a PWA. `docs/` is an Obsidian vault with a Kanban board.

## Layout

- `public/engine.js`: the rules, shared by the browser and the server. `public/bot.js`: the computer players. `public/brain.js` runs their thinking in the background
- `public/app.js`: the screens. `public/story.js`: the story opponents. `public/stats.js`: records and rewards
- `public/textures.js`: all card art, drawn in code. `public/scene.js`: the 3D table
- `public/sound.js` and `public/music.js`: sound effects and background music, made with Web Audio
- `public/cup.js`: tournaments for 5 to 16 players. `public/react.js`: emoji reactions
- `src/worker.js`: online rooms on Cloudflare Workers, one Durable Object per room. `src/push.js`: turn notifications
- `tools/balance.mjs` and `tools/balance-model.mjs`: the music rules simulation, separate from the engine
- `tools/strategy.mjs`: compares computer player tactics in the original rules
- `public/vendor/three.js`: bundled by `npm run build:three`, MIT licence. The font is Jost, under `public/fonts/OFL.txt`

If you add files to `public/`, add them to `APP_SHELL` in `sw.js` and bump `CACHE`.

## Deploy to Cloudflare

Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository** → pick this repo. Leave the build command empty and keep the deploy command `npx wrangler deploy`. It deploys as `music-floaters`, separate from the original game.
