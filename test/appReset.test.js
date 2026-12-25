import test from 'node:test';
import assert from 'node:assert/strict';
import { planReset, clearStorage, clearAsyncStores, applyPendingReset, KEEP_ON_LOOK_RESET } from '../src/lib/appReset.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    clear: () => m.clear(),
    keys: () => [...m.keys()],
  };
}

const SAMPLE = {
  'pk-theme-light': 'true', 'pk-comfort': '{}', 'pk-ui:panel:pdos-analysis': '{}',
  'pk-dos-templates-v1': '[]', 'pk-atom-colour-templates': '[]', 'pk-viewer-style': 'ball',
};

test('planReset: look keeps saved templates, all deletes every key', () => {
  const keys = Object.keys(SAMPLE);
  const look = planReset(keys, 'look');
  for (const k of KEEP_ON_LOOK_RESET) assert.ok(!look.includes(k));
  assert.equal(look.length, 4);
  assert.deepEqual(planReset(keys, 'all'), keys);
  assert.throws(() => planReset(keys, 'nope'));
});

test('clearStorage look: removes look keys only and leaves sessionStorage', () => {
  const env = { localStorage: memStorage(SAMPLE), sessionStorage: memStorage({ 'pk-builder-workspace': '{}' }) };
  const s = clearStorage('look', env);
  assert.deepEqual(env.localStorage.keys().sort(), ['pk-atom-colour-templates', 'pk-dos-templates-v1']);
  assert.equal(env.sessionStorage.length, 1);
  assert.equal(s.localStorage, 4);
});

test('clearStorage all: empties localStorage and sessionStorage', () => {
  const env = { localStorage: memStorage(SAMPLE), sessionStorage: memStorage({ 'pk-a': '1', 'pk-b': '2' }) };
  const s = clearStorage('all', env);
  assert.equal(env.localStorage.length, 0);
  assert.equal(env.sessionStorage.length, 0);
  assert.deepEqual(s, { localStorage: 6, sessionStorage: 2 });
});

test('clearAsyncStores: deletes only the databases and model of this version; tolerates missing APIs', async () => {
  const deleted = [], cachesDeleted = [];
  const env = {
    indexedDB: {
      databases: async () => [{ name: 'pk-dataplotter' }, { name: 'padarthkhoj-figure-maker' }, { name: 'another-site' }, {}],
      deleteDatabase(name) { deleted.push(name); const req = {}; queueMicrotask(() => req.onsuccess()); return req; },
    },
    caches: { keys: async () => ['webllm/model', 'another-site'], delete: async n => { cachesDeleted.push(n); return true; } },
  };
  assert.deepEqual(await clearAsyncStores(env), { indexedDB: 2, caches: 1 });
  assert.deepEqual(deleted, ['pk-dataplotter', 'padarthkhoj-figure-maker']);
  assert.deepEqual(cachesDeleted, ['webllm/model']);
  assert.deepEqual(await clearAsyncStores({}), { indexedDB: 0, caches: 0 });
});

test('applyPendingReset: clears on the fresh load and removes the flag from the address', () => {
  let replaced = null;
  const env = {
    location: { href: 'http://localhost:5173/?pk-reset=all#pdos' },
    history: { replaceState: (_s, _t, u) => { replaced = u; } },
    localStorage: memStorage(SAMPLE), sessionStorage: memStorage({ 'pk-builder-workspace': '{}' }),
  };
  assert.equal(applyPendingReset(env), 'all');
  assert.equal(env.localStorage.length, 0);
  assert.equal(env.sessionStorage.length, 0);
  assert.equal(replaced, '/');

  const untouched = { location: { href: 'http://localhost:5173/?x=1' }, history: { replaceState() { throw new Error('should not run'); } }, localStorage: memStorage(SAMPLE) };
  assert.equal(applyPendingReset(untouched), null);
  assert.equal(untouched.localStorage.length, 6);
});
