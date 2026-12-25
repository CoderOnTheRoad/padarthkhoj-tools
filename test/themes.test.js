import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { THEMES, TOOL_GROUP, applyTheme, loadTheme, themeById } from '../src/lib/themes.js';

const fakeRoot = () => { const set = new Set(); return { set, classList: { toggle: (c, on) => { on ? set.add(c) : set.delete(c); }, contains: c => set.has(c) } }; };

test('five themes, Graphite first and the default', () => {
  assert.deepEqual(THEMES.map(t => t.id), ['graphite', 'graphite-tinted', 'aurora', 'periodic', 'notebook']);
  assert.equal(themeById('nope').id, 'graphite');
  assert.equal(loadTheme({ getItem: () => null }), 'graphite');
  assert.equal(loadTheme({ getItem: () => 'aurora' }), 'aurora');
});

test('applyTheme sets exactly one theme class and the right flags', () => {
  const r = fakeRoot();
  applyTheme('graphite', r);
  assert.ok(r.set.has('theme-graphite') && !r.set.has('pk-grouped') && !r.set.has('pk-themed'));
  applyTheme('graphite-tinted', r);
  assert.ok(r.set.has('theme-graphite-tinted') && r.set.has('pk-grouped') && !r.set.has('pk-themed') && !r.set.has('theme-graphite'));
  applyTheme('periodic', r);
  assert.ok(r.set.has('theme-periodic') && r.set.has('pk-grouped') && r.set.has('pk-themed'));
  assert.equal([...r.set].filter(c => c.startsWith('theme-')).length, 1);
});

const GROUPS = ['build', 'path', 'elec', 'energy', 'plot', 'qe'];
test('every tool belongs to a group', () => {
  assert.equal(Object.keys(TOOL_GROUP).length, 18);   // 17 tools + Figure Maker
  for (const g of Object.values(TOOL_GROUP)) assert.ok(GROUPS.includes(g));
});

test('each sidebar group has one colour of its own', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const groups = html.split('<div class="nav-group" ').slice(1).map(part => [...new Set([...part.matchAll(/data-page="([^"]+)"/g)].map(m => TOOL_GROUP[m[1]]))]);
  assert.deepEqual(groups, GROUPS.map(g => [g]));
});

test('every grouped theme defines six different group colours, readable on its panels', () => {
  const css = fs.readFileSync(new URL('../src/styles/calmUI.css', import.meta.url), 'utf8');
  const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const { id } of THEMES.filter(t => t.grouped)) for (const [mode, fallback] of [[':not(.light-mode)', '#111923'], ['.light-mode', '#fbfcfd']]) {
    const line = css.split('\n').find(l => l.startsWith(`:root.theme-${id}${mode} { --`));
    const value = name => line.match(new RegExp(`--${name}:(#\\w{6})`))?.[1];
    const colours = GROUPS.map(g => value(`grp-${g}`)); assert.equal(new Set(colours).size, 6, id + mode);
    for (const c of colours) assert.ok(contrast(c, value('bg-panel') || fallback) >= 4.5, `${id}${mode} ${c}`);
  }
});
