// Draws the app icons with the pre-installed Playwright browser: node tools/build-icons.mjs
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const HEART = 'M0 48C-10 26-48 4-48-20C-48-50-10-54 0-26C10-54 48-50 48-20C48 4 10 26 0 48Z';
const CARD = 'x="-103" y="-146" width="206" height="292" rx="24"';
const point = (turn) => `${256 + 500 * Math.cos(turn * Math.PI / 6)} ${256 + 500 * Math.sin(turn * Math.PI / 6)}`;
const rays = Array.from({ length: 12 }, (_, i) => `<path d="M256 256L${point(i)}L${point(i + 0.5)}Z"/>`).join('');
// Brighter than the colours in the app, to stand out on a Home Screen. The ?v= in index.html and the manifest makes phones fetch a new version.
const art = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%">
<defs><radialGradient id="g" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="#1fe08f"/><stop offset="1" stop-color="#009a5b"/></radialGradient><clipPath id="c"><rect ${CARD}/></clipPath></defs>
<rect width="512" height="512" fill="url(#g)"/><g fill="#fff" opacity=".13">${rays}</g>
<g transform="translate(256 256) rotate(9) scale(${1.2 * scale})">
<rect ${CARD} fill="#00d5d0" transform="translate(12 -12)"/><rect ${CARD} fill="#ffc400" transform="translate(-12 12)"/><rect ${CARD} fill="#fff"/>
<g clip-path="url(#c)"><g transform="translate(18 22) scale(2.05)"><path transform="translate(4 -4)" fill="#00d5d0" d="${HEART}"/><path transform="translate(-4 4)" fill="#ffc400" d="${HEART}"/><path fill="#ff1774" d="${HEART}"/></g></g>
<text x="-86" y="-72" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-weight="800" font-size="80" fill="#17161a">F</text></g></svg>`;
const browser = await chromium.launch();
for (const [file, size, scale] of [['icon-192', 192, 1], ['icon-512', 512, 1], ['icon-maskable-512', 512, 0.8], ['apple-touch-icon', 180, 1]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}</style><div style="width:${size}px;height:${size}px">${art(scale)}</div>`);
  await page.screenshot({ path: new URL(`../public/icons/${file}.png`, import.meta.url).pathname });
  await page.close();
}
await browser.close();
