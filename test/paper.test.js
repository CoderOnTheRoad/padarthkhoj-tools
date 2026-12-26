import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bibtex, citationText, PAPER, paperCard } from '../src/lib/paper.js';

const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
test('citation, BibTeX and card for the paper in press', () => {
  assert.equal(citationText(), 'Ghosh, S.; Jadhav, O.; Thapa, R. Padarthkhoj Tools: Platform-Independent Web-Based, Plugin for AI/ML-Assisted Pipeline in Material Discovery. ACS Appl. Energy Mater., in press. DOI: 10.1021/acsaem.6c03654');
  assert.match(bibtex(), /author {2}= \{Ghosh, Sourav and Jadhav, Om and Thapa, Ranjit\}/); assert.match(bibtex(), /note {4}= \{in press\}/); assert.doesNotMatch(bibtex(), /year|volume|undefined/);
  assert.match(paperCard(), /Accepted in ACS Applied Energy Materials/); assert.doesNotMatch(paperCard(), /<a /);
});
test('once it is online: a link, "Published", year, volume and pages', () => {
  const p = { ...PAPER, online: true, year: '2027', volume: '10', issue: '2', pages: '101–115' };
  assert.match(paperCard(p), /Published in/); assert.match(paperCard(p), /href="https:\/\/doi\.org\/10\.1021\/acsaem\.6c03654"/);
  assert.match(citationText(p), /ACS Appl\. Energy Mater\. 2027, 10 \(2\), 101–115\. DOI/); assert.match(bibtex(p), /pages {3}= \{101--115\}/); assert.doesNotMatch(bibtex(p), /in press/);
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
