import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { COUNTER, browserSaysNo, cameFrom, countNote, countURL, countingOff, isWebsite, setCountingOff, visitsText } from '../src/lib/visitCount.js';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };

test('only the public website counts, never the downloaded app or a local copy', () => {
  assert.equal(isWebsite('https://coderontheroad.github.io/padarthkhoj-tools/v2/'), true);
  for (const href of ['http://localhost:8102/', 'http://127.0.0.1:5173/', 'file:///C:/app/index.html', 'https://example.org/padarthkhoj-tools/v2/', 'https://coderontheroad.github.io.evil.org/padarthkhoj-tools/', '']) assert.equal(isWebsite(href), false, href);
  assert.equal(countNote(), '');
});
test('a count holds the page, its name and the website the visitor came from, and nothing else', () => {
  const url = new URL(countURL({ path: 'tool-xrd-simulator', title: 'Powder XRD Simulator', event: true, referrer: 'https://www.linkedin.com/feed/update/123?secret=1' }));
  assert.equal(url.origin + url.pathname, COUNTER);
  assert.deepEqual([...url.searchParams.keys()], ['p', 't', 'e', 'r', 'rnd']);
  assert.equal(url.searchParams.get('r'), 'https://www.linkedin.com');
});
test('the source of a visit survives the forwarding from the main address, and the site itself is not a source', () => {
  const s = memory(), own = 'https://coderontheroad.github.io/padarthkhoj-tools/';
  s.setItem('pk-came-from', 'https://www.linkedin.com/'); assert.equal(cameFrom(own, s), 'https://www.linkedin.com/'); assert.equal(cameFrom(own, s), '');
  s.setItem('pk-came-from', ''); assert.equal(cameFrom(own, s), ''); assert.equal(cameFrom('https://doi.org/', memory()), 'https://doi.org/');
});
test('Home shows the visits and all counts, and nothing for an answer it cannot read', () => {
  const line = (visits, all) => visitsText({ count: visits }, all === undefined ? null : { count: all });
  assert.equal(line('90', '348'), '90 visits · 348 page views, tool opens and downloads since 28 December 2026');
  for (const text of ['1\u202f240', '1,240', '1.240']) assert.equal(line(text), '1,240 visits since 28 December 2026');
  assert.equal(line('1', '1'), '1 visit since 28 December 2026');
  assert.equal(line('90', '40'), '90 visits since 28 December 2026');   // the two numbers are up to four hours apart
  for (const answer of [{ count: '0' }, { count: '<b>500</b>' }, { count: '' }, {}, null]) assert.equal(visitsText(answer, { count: '348' }), '');
});
test('the visitor and the browser can say no', () => {
  const s = memory(); assert.equal(countingOff(s), false); setCountingOff(true, s); assert.equal(countingOff(s), true); setCountingOff(false, s); assert.equal(countingOff(s), false);
  assert.equal(browserSaysNo({ globalPrivacyControl: true }), true); assert.equal(browserSaysNo({ doNotTrack: '1' }), true); assert.equal(browserSaysNo({ doNotTrack: null }), false);
  assert.equal(setCountingOff(true, { setItem() { throw new Error('blocked'); } }), false);
});
test('the app is counted by tool id and tool title only', () => {
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.deepEqual(main.match(/count(?:Tool|Visit)\([^)]*\)/g), ['countTool(pageId, config.title)', 'countVisit()']);
});
