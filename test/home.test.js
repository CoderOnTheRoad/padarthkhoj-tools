import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BENCHMARK, TASKS, TOOL_LINES } from '../src/lib/homeContent.js';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const html = read('index.html'), main = read('src/main.js');
const tools = [...html.slice(html.indexOf('class="nav-group"')).matchAll(/class="nav-item[^"]*" data-page="([^"]+)"/g)].map(m => m[1]);

test('Home describes every sidebar tool, and nothing else', () => {
  assert.equal(tools.length, 18); assert.deepEqual(Object.keys(TOOL_LINES).sort(), [...tools].sort());
  for (const id of TASKS.flatMap(t => t.tools)) assert.ok(tools.includes(id), id);
});
test('the app opens on Home, and Home is the first sidebar item', () => {
  assert.match(main, /else navigate\('home'\)/);
  assert.equal(html.match(/class="nav-item[^"]*" data-page="([^"]+)"/)[1], 'home');
});
test('the benchmark numbers on Home are those of the newest changelog entry', () => {
  assert.ok(read('CHANGELOG.md').match(/\*\*\d+ suites, [\d,]+/)[0].endsWith(`${BENCHMARK.suites} suites, ${BENCHMARK.checks}`));
});
test('the logo files used by the app exist', () => {
  for (const file of ['padarthkhoj-logo.webp', 'padarthkhoj-symbol.png', 'apple-touch-icon.png', 'og-card.png']) assert.ok(fs.existsSync(new URL(`../public/${file}`, import.meta.url)), file);
  assert.match(html, /class="app-logo"[^>]*><img src="\.\/padarthkhoj-logo\.webp"/);
});
