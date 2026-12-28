import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const at = (p) => new URL(`../public/${p}`, import.meta.url);

test('every file the service worker caches exists', () => {
  const list = readFileSync(at('sw.js'), 'utf8').match(/APP_SHELL = \[([\s\S]*?)\]/)[1];
  for (const [, file] of list.matchAll(/'([^']+)'/g)) if (file !== './') assert.ok(existsSync(at(file)), file);
});

test('manifest icons exist', () => {
  for (const { src } of JSON.parse(readFileSync(at('manifest.webmanifest'))).icons) assert.ok(existsSync(at(src.split('?')[0])), src);
});
