import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { siteRoot, versionMenuHTML } from '../src/lib/versionMenu.js';

test('version links stay beside a copy served as /v1/ and otherwise use the live site', () => {
  assert.equal(siteRoot('http://localhost:8000/site/v1/?a=1#x'), 'http://localhost:8000/site/');
  assert.equal(siteRoot('http://localhost:5173/'), 'https://coderontheroad.github.io/padarthkhoj-tools/');
  assert.match(versionMenuHTML('http://h/v1/'), /href="http:\/\/h\/v2\/" target="_blank" rel="noopener"/);
  assert.match(versionMenuHTML('http://h/v1/'), /href="http:\/\/h\/versions\/"/);
});

test('the menu shows the version in package.json', () => {
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(versionMenuHTML('').includes(`Version ${version}<`));
});
