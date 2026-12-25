import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADOPTED, adoptV1Settings, isOwnName, V1_NAMES } from '../src/lib/ownStorage.js';
import { clearStorage } from '../src/lib/appReset.js';
import { siteRoot, versionMenu } from '../src/lib/versionMenu.js';

const store = init => { const m = new Map(Object.entries(init)); return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), all: () => Object.fromEntries(m) }; };
const V1 = Object.fromEntries(Object.keys(V1_NAMES).map((k, i) => [k, `v1-${i}`]));

test('the look and templates of 1.0.0 are copied once and never changed', () => {
  const s = store(V1);
  assert.equal(adoptV1Settings(s), 6); for (const [from, to] of Object.entries(V1_NAMES)) assert.equal(s.getItem(to), V1[from]);
  s.setItem('qe-theme-light', 'changed in 1.0.0'); s.removeItem('pk-style'); assert.equal(adoptV1Settings(s), 0);
  assert.equal(s.getItem('pk-theme-light'), 'v1-0'); assert.equal(s.getItem('pk-style'), null);
  assert.equal(adoptV1Settings(store({})), 0); assert.equal(adoptV1Settings(null), 0);
});
test('a full reset keeps the data of 1.0.0 and of other sites, and does not copy the old look again', () => {
  const s = store({ ...V1, 'other-site': 'x' }); adoptV1Settings(s); s.setItem('padarthkhoj-assistant', '{}');
  clearStorage('all', { localStorage: s }); assert.deepEqual(s.all(), { ...V1, 'other-site': 'x', [ADOPTED]: '1' }); assert.equal(adoptV1Settings(s), 0);
});
test('no other file uses a storage name of 1.0.0', () => {
  const src = fileURLToPath(new URL('../src', import.meta.url));
  for (const file of fs.readdirSync(src, { recursive: true }).filter(f => /\.js$/.test(f) && path.basename(f) !== 'ownStorage.js')) {
    const text = fs.readFileSync(path.join(src, file), 'utf8'); for (const name of Object.keys(V1_NAMES)) assert.ok(!text.includes(`'${name}'`), `${file}: ${name}`);
  }
  assert.ok(Object.values(V1_NAMES).every(isOwnName) && !Object.keys(V1_NAMES).some(isOwnName));
});
test('version links: beside this copy when it is served as …/v2/, otherwise the live site', () => {
  assert.equal(siteRoot('http://localhost:8000/site/v2/?a=1#x'), 'http://localhost:8000/site/'); assert.equal(siteRoot('https://coderontheroad.github.io/padarthkhoj-tools/v2/index.html'), 'https://coderontheroad.github.io/padarthkhoj-tools/');
  assert.equal(siteRoot('http://localhost:5173/'), 'https://coderontheroad.github.io/padarthkhoj-tools/');
  assert.match(versionMenu('2.0.0', 'http://h/v2/'), /href="http:\/\/h\/v1\/" target="_blank" rel="noopener"/);
});
