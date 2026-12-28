// Plays a whole game through the real screens in a browser, and checks every tap does what the rules say it should.
//   node tools/play-ui.mjs [style, default normal] [simple|3d, default simple] [url, default http://localhost:8787]
// Set STORY=0 to 5 to play that story opponent instead of three computer players.
// Set ROUNDS=1 to stop early, as 3D is slow on a machine with no graphics card. Needs `npm run dev` running and Playwright. Prints how the tactics did, to compare with docs/Strategy.md.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  ROUNDS, addOptions, readPiles, roundsWon, totals, viewFor,
} from '../public/engine.js';
import { STYLES, botAction } from '../public/bot.js';
import { STORY } from '../public/story.js';

const [styleName = 'normal', graphics = 'simple', url = 'http://localhost:8787'] = process.argv.slice(2);
const style = STYLES[styleName];
assert.ok(style, `Styles: ${Object.keys(STYLES).join(', ')}`);
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 375, height: 740 } });
const foe = STORY[process.env.STORY];
await context.addInitScript(([g, n]) => {
  localStorage['music-floaters.graphics'] = JSON.stringify(g);
  localStorage['music-floaters.beaten'] ??= n;
}, [graphics, process.env.STORY || '0']);
const page = await context.newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

// Simple graphics can skip the pauses. 3D runs in real time, as a skipped second would still draw every frame.
if (graphics !== '3d') await page.clock.install();
const pass = (ms) => (graphics === '3d' ? page.waitForTimeout(ms) : page.clock.runFor(ms));
await page.goto(url);
if (graphics === '3d') await page.waitForFunction(() => document.body.classList.contains('scene'));
if (foe) {
  await page.getByRole('button', { name: 'Story mode' }).click();
  await page.locator(`[data-key=foe-${process.env.STORY}]`).click();
  await page.getByRole('button', { name: `Play ${foe.name}`, exact: true }).click();
} else {
  await page.getByRole('button', { name: 'Play the computer' }).click();
  await page.getByRole('button', { name: graphics === '3d' ? '1' : '3', exact: true }).click();
  await page.getByRole('button', { name: 'Start a new game' }).click();
}

const game = () => page.evaluate((k) => JSON.parse(localStorage[k]), foe ? 'music-floaters.storyGame' : 'music-floaters.game');
const button = (name) => page.getByRole('button', { name, exact: true });
const tapCard = (c) => page.locator(`.hand [data-key="card-${c}"]`).click({ position: { x: 8, y: 30 } });
async function pick(cards) {
  for (const el of await page.locator('.hand [aria-pressed=true]').all()) await el.click({ position: { x: 8, y: 30 } });
  for (const c of cards) await tapCard(c);
}
const tally = { turns: 0, 'took the discard': 0, 'piles put down': 0, 'cards added': 0, 'floaters taken': 0, 'floaters swapped in': 0 };

const stopAt = Number(process.env.ROUNDS) || ROUNDS;
for (;;) {
  const g = await game();
  if (g.scores.length >= stopAt) break;
  if (g.phase === 'gameEnd') break;
  if (g.phase === 'roundEnd') {
    await pass(3000);
    await page.getByRole('button', { name: /^Start round/ }).click();
    continue;
  }
  if (g.turn !== 0) {
    await pass(graphics === '3d' ? 200 : 950);
    continue;
  }
  const a = botAction(viewFor(g, 0), style);
  if (a.t === 'draw') {
    if (a.from === 'discard') tally['took the discard']++;
    await page.locator(`[data-key=${a.from}]`).click();
  } else if (a.t === 'putBack') await button('Put back').click();
  else if (a.t === 'discard') {
    tally.turns++;
    await pick([a.card]);
    await button('Discard').click();
  } else {
    await pick(a.t === 'meld' ? a.cards : [a.card]);
    const pile = g.piles.find((p) => p.id === a.pile);
    const choices = a.t === 'meld' ? readPiles(a.cards, g.floater) : addOptions(pile, a.card, g.floater);
    if (a.t === 'meld') {
      tally['piles put down']++;
      await button('Put down').click();
    } else {
      tally[{ swap: 'floaters taken', replace: 'floaters swapped in' }[a.at.kind] ?? 'cards added']++;
      await page.locator(`[data-key="pile-${a.pile}"]`).click();
    }
    if (choices.length > 1) {
      const n = choices.findIndex((o) => (a.t === 'meld' ? o.type === a.as.type && o.start === a.as.start : o.kind === a.at.kind && o.index === a.at.index));
      await page.locator('dialog[open] .option').nth(n).click();
    }
  }
  assert.notDeepEqual(await game(), g, `Nothing happened after ${JSON.stringify(a)}`);
}
const end = await game();
await pass(3000);
await page.locator('dialog[open] h2').waitFor();
assert.equal(end.scores.length, stopAt);
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375, 'the page is too wide');
if (foe) {
  const best = totals(end)[0] < totals(end)[1];
  if (stopAt === ROUNDS && best) assert.equal(await page.evaluate(() => localStorage['music-floaters.beaten']), String(Number(process.env.STORY) + 1), 'the win was not recorded');
}
assert.deepEqual(errors, []);
console.log(`${styleName} tactics, ${graphics} graphics: ${await page.locator('dialog h2').innerText()}`);
console.log({ points: totals(end), 'rounds won': roundsWon(end), ...tally });
await browser.close();
