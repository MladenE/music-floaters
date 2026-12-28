// Plays a whole game through the real screens in a browser, and checks every tap does what the rules say it should.
//   node tools/play-ui.mjs [style, default normal] [simple|3d, default simple] [url, default http://localhost:8787]
// Set STORY=0 to 5 to play that story opponent instead of three computer players, or LEVEL=1 to 6 to choose their rules.
// Set SHOTS to a folder to save a picture now and then.
// Set ROUNDS=1 to stop early, as 3D is slow on a machine with no graphics card. Needs `npm run dev` running and Playwright. Prints how the tactics did.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  addOptions, readPiles, roundsWon, totals, viewFor,
} from '../public/engine.js';
import { STYLES, botAction } from '../public/bot.js';
import { rulesOf } from '../public/theory.js';
import { STORY, goalCount, goalMet } from '../public/story.js';

const [styleName = 'normal', graphics = 'simple', url = 'http://localhost:8787'] = process.argv.slice(2);
const style = STYLES[styleName];
assert.ok(style, `Styles: ${Object.keys(STYLES).join(', ')}`);
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 375, height: 740 } });
const foe = STORY[process.env.STORY];
const level = foe ? Number(process.env.STORY) + 1 : Number(process.env.LEVEL) || 1;
await context.addInitScript(([g, n]) => {
  localStorage['music-floaters.graphics'] = JSON.stringify(g);
  localStorage['music-floaters.passed'] ??= n;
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
  await page.getByRole('group', { name: 'Opponents' }).getByRole('button', { name: graphics === '3d' ? '1' : '3', exact: true }).click();
  await page.getByRole('group', { name: 'Level' }).getByRole('button', { name: String(level), exact: true }).click();
  await page.getByRole('button', { name: 'Start a new game' }).click();
}

const game = () => page.evaluate((k) => JSON.parse(localStorage[k]), foe ? 'music-floaters.storyGame' : 'music-floaters.game');
const button = (name) => page.getByRole('button', { name, exact: true });
const tapCard = (c) => page.locator(`.hand [data-key="card-${c}"]`).click({ position: { x: 8, y: 30 } });
async function pick(cards) {
  const chosen = page.locator('.hand [aria-pressed=true]');
  while (await chosen.count()) await chosen.first().click({ position: { x: 8, y: 30 } });
  for (const c of cards) await tapCard(c);
}
const tally = { turns: 0, 'took the discard': 0, 'piles put down': 0, 'cards added': 0, 'wilds taken': 0, 'wilds swapped in': 0 };

const last = (await game()).rounds;
const stopAt = Number(process.env.ROUNDS) || last;
let shots = 0;
let misnamed = false;
const shoot = async (name) => { if (process.env.SHOTS && shots++ < 40) await page.screenshot({ path: `${process.env.SHOTS}/${level}-${String(shots).padStart(2, '0')}-${name}.png` }); };
for (;;) {
  const g = await game();
  if (g.scores.length >= stopAt) break;
  if (g.phase === 'gameEnd') break;
  if (g.phase === 'roundEnd') {
    await pass(3000);
    await shoot('result');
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
    const rules = rulesOf(g);
    const pile = g.piles.find((p) => p.id === a.pile);
    const choices = a.t === 'meld' ? readPiles(a.cards, rules) : addOptions(pile, a.card, rules);
    if (a.t === 'meld') {
      tally['piles put down']++;
      if (pile === undefined && g.piles.length > 2) await shoot('pick');
      await button('Put down').click();
    } else {
      tally[{ swap: 'wilds taken', replace: 'wilds swapped in' }[a.at.kind] ?? 'cards added']++;
      await page.locator(`[data-key="pile-${a.pile}"]`).click();
    }
    const naming = rules.naming && a.t === 'meld';
    if (naming && a.as.type === 'chord') {
      if (choices.some((o) => o.type !== 'chord')) await page.locator('[data-key=chord]').click();
      const name = async (root, kind) => {
        await page.locator(`[data-root="${root}"]`).click();
        await page.locator(`[data-kind="${kind}"]`).click();
        await shoot('name');
        await page.locator('[data-key=name]').click();
      };
      if (!misnamed) {
        // Get the first one wrong, to see what happens
        misnamed = true;
        await name((a.as.root + 1) % 12, 'major');
        await shoot('wrong');
        const after = await game();
        assert.deepEqual([after.piles.length, after.hands[0].length, after.fine[0]], [g.piles.length, g.hands[0].length, g.fine[0] + rules.fine]);
        await page.getByRole('button', { name: 'Try again' }).click();
        continue;
      }
      await name(a.as.root, a.as.kind);
    } else if (naming ? choices.filter((o) => o.type !== 'chord').length > 1 || choices.some((o) => o.type === 'chord') : choices.length > 1) {
      const shown = naming ? choices.filter((o) => o.type !== 'chord') : choices;
      const n = shown.findIndex((o) => (a.t === 'meld' ? ['type', 'start', 'root', 'kind'].every((k) => o[k] === a.as[k]) : ['kind', 'index', 'note'].every((k) => o[k] === a.at[k])));
      await shoot('choose');
      await page.locator('dialog[open] .option').nth(n).click();
    }
  }
  assert.notDeepEqual(await game(), g, `Nothing happened after ${JSON.stringify(a)}`);
}
const end = await game();
await pass(3000);
await page.locator('dialog[open] h2').waitFor();
await shoot('end');
assert.equal(end.scores.length, stopAt);
assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375, 'the page is too wide');
if (foe) {
  const view = viewFor(end, 0);
  const done = end.phase === 'gameEnd' && totals(end)[0] < totals(end)[1] && goalMet(view);
  assert.equal(await page.evaluate(() => Number(localStorage['music-floaters.passed'])), level - (done ? 0 : 1), 'progress is wrong');
  tally.goal = `${goalCount(view)} of ${foe.goal.need}`;
}
assert.deepEqual(errors, []);
console.log(`${styleName} tactics, ${graphics} graphics: ${await page.locator('dialog h2').innerText()}`);
console.log({ points: totals(end), 'rounds won': roundsWon(end), ...tally });
await browser.close();
