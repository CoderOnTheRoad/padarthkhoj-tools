import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bibtex, citationHTML, citationText, PAPER, paperCard } from '../src/lib/paper.js';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const LINK = /<a href="https:\/\/doi\.org\/10\.1021\/acsaem\.6c03654" target="_blank" rel="noopener noreferrer">/;
test('citation, BibTeX and card of the published article agree with the publisher', () => {
  assert.equal(citationText(), 'Ghosh, S.; Jadhav, O.; Thapa, R. Padarthkhoj Tools: Platform-Independent Web-Based, Plugin for AI/ML-Assisted Pipeline in Material Discovery. ACS Appl. Energy Mater. 2026. https://doi.org/10.1021/acsaem.6c03654');
  const fields = Object.fromEntries([...bibtex().matchAll(/^ {2}(\w+) *= \{(.*)\},?$/gm)].map(m => [m[1], m[2]]));
  assert.deepEqual(fields, { author: 'Ghosh, Sourav and Jadhav, Om and Thapa, Ranjit', title: PAPER.title.replace('AI/ML', '{AI/ML}'), journal: 'ACS Applied Energy Materials', year: '2026', month: '12', issn: '2574-0962', doi: '10.1021/acsaem.6c03654', url: 'https://doi.org/10.1021/acsaem.6c03654' });
  assert.match(paperCard(), /Published in ACS Applied Energy Materials/); assert.match(paperCard(), LINK); assert.match(citationHTML(), LINK);
});
test('volume, issue and pages appear once they are filled in; before publication there is no link', () => {
  const p = { ...PAPER, year: '2027', volume: '10', issue: '2', pages: '101–115' };
  assert.match(citationText(p), /ACS Appl\. Energy Mater\. 2027, 10 \(2\), 101–115\. https/); assert.match(bibtex(p), /pages {3}= \{101--115\}/);
  const early = { ...PAPER, online: false, year: '', month: '' };
  assert.match(citationText(early), /, in press\. DOI: 10/); assert.match(bibtex(early), /note {4}= \{in press\}/);
  assert.doesNotMatch(paperCard(early) + citationHTML(early), /<a /);
});
test('README.md and CITATION.cff hold the same details as the app', () => {
  const readme = read('README.md'), cff = read('CITATION.cff'), article = cff.slice(cff.indexOf('preferred-citation:'));
  assert.ok(readme.includes(citationText())); assert.ok(readme.includes(bibtex()));
  for (const text of [PAPER.title, PAPER.journal, PAPER.doi, ...PAPER.authors.flat()]) assert.ok(article.includes(`"${text}"`), text);
  assert.equal(/status: in-press/.test(article), !PAPER.year); if (PAPER.year) assert.match(article, new RegExp(`year: ${PAPER.year}`));
});
test('the Cite button is first in the top bar, before the Assistant and Developer', () => {
  const html = read('index.html'), bar = html.slice(html.indexOf('class="topbar-right"'), html.indexOf('</header>'));
  assert.ok(bar.indexOf('id="cite-btn"') > 0 && bar.indexOf('id="cite-btn"') < bar.indexOf('id="developer-top-button"'));
  assert.match(read('src/main.js'), /getElementById\('cite-btn'\)\?\.addEventListener\('click', openCite\)/);
  assert.match(read('src/lib/assistant/assistantPanel.js'), /getElementById\('developer-top-button'\)\?\.before\(button\)/);
});
