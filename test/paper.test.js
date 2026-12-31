import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { PAPER, paperStatus, citationText, citationHTML, paperBibTeX, paperCardHTML, bindPaperButtons } from '../src/lib/paper.js';

test('published article agrees with the publisher and links the DOI', () => {
  assert.equal(paperStatus(), 'Published in ACS Applied Energy Materials');
  assert.match(citationText(), /ACS Appl\. Energy Mater\. 2026\. https:\/\/doi\.org\/10\.1021\/acsaem\.6c03654$/);
  for (const [key, value] of [['year', '2026'], ['month', '12'], ['issn', '2574-0962'], ['doi', PAPER.doi], ['url', `https://doi.org/${PAPER.doi}`]]) assert.match(paperBibTeX(), new RegExp(`${key}\\s+= \\{${value}\\}`));
  assert.doesNotMatch(citationText() + paperBibTeX(), /in press|undefined|\{\}/);
  for (const html of [paperCardHTML(), citationHTML()]) assert.match(html, /<a href="https:\/\/doi\.org\/10\.1021\/acsaem\.6c03654" target="_blank" rel="noopener noreferrer">/);
});

test('accepted article omits publication numbers and keeps DOI as text', () => {
  const paper = { ...PAPER, online: false, year: '', month: '' };
  assert.equal(paperStatus(paper), 'Accepted in ACS Applied Energy Materials');
  assert.match(citationText(paper), /, in press\. DOI: 10/);
  assert.match(paperBibTeX(paper), /note\s+= \{in press\}/);
  assert.doesNotMatch(paperCardHTML(paper) + citationHTML(paper), /href=/);
});

test('published article includes supplied metadata and secure DOI link', () => {
  const paper = { ...PAPER, online: true, year: '2027', volume: '10', issue: '2', pages: '100–110' };
  assert.match(paperStatus(paper), /^Published in/);
  assert.match(citationText(paper), /2027, 10 \(2\), 100–110/);
  const html = paperCardHTML(paper);
  assert.match(html, /href="https:\/\/doi.org\/10.1021\/acsaem.6c03654" target="_blank" rel="noopener noreferrer"/);
  for (const value of ['2027', '10', '2', '100–110']) assert.ok(paperBibTeX(paper).includes(`{${value}}`));
  const empty = { ...PAPER, year: '', month: '' };
  assert.doesNotMatch(citationText(empty), /undefined|\(\)|in press/);
  assert.doesNotMatch(paperBibTeX(empty), /\{\}|in press/);
});

test('article card escapes supplied text', () => {
  const html = paperCardHTML({ ...PAPER, title: '<script>alert(1)</script>', authors: ['A & B'] });
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('A &amp; B'));
  assert.doesNotMatch(html, /<script>/);
});

test('README reproduces the app citation and BibTeX exactly, with matching CFF metadata', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes(citationText()));
  assert.ok(readme.includes(`\`\`\`bibtex\n${paperBibTeX()}\n\`\`\``));
  const cff = readFileSync(new URL('../CITATION.cff', import.meta.url), 'utf8');
  const preferred = cff.split('preferred-citation:\n')[1];
  for (const value of [PAPER.title, PAPER.journal, PAPER.doi]) assert.ok(preferred.includes(`"${value}"`));
  const names = [...preferred.matchAll(/family-names: "([^"]+)"\n\s+given-names: "([^"]+)"/g)].map(([, family, given]) => `${given} ${family}`);
  assert.deepEqual(names, PAPER.authors);
  assert.doesNotMatch(preferred, /in-press/);
  assert.match(preferred, new RegExp(`year: ${PAPER.year}\\n`));
  assert.match(cff, /version: "1.0.0"/);
  assert.match(cff, /date-released: "2026-09-29"/);
});

test('copy controls report success only after clipboard or fallback succeeds', async () => {
  const originals = Object.fromEntries(['navigator', 'document', 'setTimeout'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  let copiedText;
  let fallbackResult = true;
  let removed = 0;
  let restored = 0;
  const status = { textContent: '' };
  const button = { textContent: 'Copy citation', dataset: { paperCopy: 'citation' }, closest: () => ({ querySelector: () => status }), addEventListener: (_, handler) => { button.click = handler; } };
  const clipboard = { writeText: async text => { copiedText = text; } };
  const document = {
    activeElement: { closest: () => null, focus: () => { restored++; } },
    body: { appendChild: () => {} },
    createElement: () => ({ style: {}, setAttribute: () => {}, select: () => {}, remove: () => { removed++; } }),
    execCommand: () => fallbackResult,
  };
  try {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard } });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
    Object.defineProperty(globalThis, 'setTimeout', { configurable: true, value: () => {} });
    bindPaperButtons({ querySelectorAll: selector => (selector === '[data-paper-copy]' ? [button] : []) });
    await button.click();
    assert.equal(copiedText, citationText());
    assert.equal(button.textContent, 'Copied ✓');
    button.textContent = 'BibTeX'; button.dataset.paperCopy = 'bibtex';
    await button.click();
    assert.equal(copiedText, paperBibTeX());
    clipboard.writeText = async () => { throw new Error('Blocked'); };
    await button.click();
    assert.equal(button.textContent, 'Copied ✓');
    fallbackResult = false;
    await button.click();
    assert.equal(button.textContent, 'Copy failed');
    assert.match(status.textContent, /Copy failed/);
    assert.equal(removed, 2);
    assert.equal(restored, 2);
  } finally {
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
