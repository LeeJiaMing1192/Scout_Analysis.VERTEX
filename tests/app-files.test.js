// Every file the app needs must be in the service worker's list, or the app
// won't open offline. And everything on the list must exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const listed = [...sw.match(/const APP_FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');

test('everything in the service worker list exists', () => {
  for (const f of listed) assert.ok(existsSync(join(root, f)), `${f} is listed in sw.js but missing`);
});

test('every app file is in the service worker list', () => {
  const files = [
    ...readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`),
    ...readdirSync(join(root, 'js/screens')).map((f) => `js/screens/${f}`),
    ...readdirSync(join(root, 'configs')).map((f) => `configs/${f}`),
    ...readdirSync(join(root, 'vendor')).filter((f) => !f.endsWith('.txt')).map((f) => `vendor/${f}`),
    'css/app.css', 'index.html', 'manifest.webmanifest', 'img/logo.png', 'img/override-field.jpg',
  ];
  for (const f of files) assert.ok(listed.includes(f), `${f} isn’t in sw.js APP_FILES`);
});

test('every route has its screen file', () => {
  const app = readFileSync(join(root, 'js/app.js'), 'utf8');
  for (const [, file] of app.matchAll(/^\s+\w+: \['(\w+)', '\w+'\]/gm)) {
    assert.ok(existsSync(join(root, `js/screens/${file}.js`)), `js/screens/${file}.js is missing`);
  }
});
