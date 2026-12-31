import test from 'node:test';
import assert from 'node:assert/strict';
import { CITATION_FILES, citationENW, citationFile, citationFilesHTML, citationRIS, citationTagged } from '../src/lib/paperFiles.js';
import { PAPER } from '../src/lib/paper.js';

const title = 'Padarthkhoj Tools: Platform-Independent Web-Based, Plugin for AI/ML-Assisted Pipeline in Material Discovery', url = 'https://doi.org/10.1021/acsaem.6c03654';
test('the citation files hold what the publisher\'s files hold', () => {
  assert.deepEqual(citationRIS(PAPER).split('\r\n'), ['TY  - JOUR', 'AU  - Ghosh, Sourav', 'AU  - Jadhav, Om', 'AU  - Thapa, Ranjit', `T1  - ${title}`, 'PY  - 2026', 'Y1  - 2026/12/29', 'DO  - 10.1021/acsaem.6c03654', 'JO  - ACS Applied Energy Materials', 'JA  - ACS Appl. Energy Mater.', 'SN  - 2574-0962', `UR  - ${url}`, 'ER  - ', '']);
  assert.deepEqual(citationENW(PAPER).split('\r\n'), ['%0 Journal Article', '%A Ghosh, Sourav', '%A Jadhav, Om', '%A Thapa, Ranjit', `%T ${title}`, '%D 2026', '%R 10.1021/acsaem.6c03654', '%J ACS Applied Energy Materials', '%@ 2574-0962', `%U ${url}`, '']);
  assert.deepEqual(citationTagged(PAPER).split('\r\n'), ['RT Journal Article', 'A1 Ghosh, Sourav', 'A1 Jadhav, Om', 'A1 Thapa, Ranjit', `T1 ${title}`, 'JF ACS Applied Energy Materials', 'JO ACS Appl. Energy Mater.', 'YR 2026', 'DO 10.1021/acsaem.6c03654', 'SN 2574-0962', `UL ${url}`, '']);
});
test('volume, issue and pages go into every file once they are known', () => {
  const p = { ...PAPER, volume: '10', issue: '2', pages: '101–115' };
  assert.match(citationRIS(p), /VL {2}- 10\r\nIS {2}- 2\r\nSP {2}- 101\r\nEP {2}- 115/); assert.match(citationENW(p), /%V 10\r\n%N 2\r\n%P 101–115/); assert.match(citationTagged(p), /VO 10\r\nIS 2\r\nSP 101\r\nOP 115/);
});
test('all nine programs of the publisher\'s page have a button and a file', () => {
  assert.deepEqual(CITATION_FILES.map(([name]) => name), ['Zotero', 'Reference Manager', 'EasyBib', 'Bookends', 'Mendeley', 'Papers', 'EndNote', 'EndNote Fusion', 'BibTeX']);
  assert.equal(citationFilesHTML().match(/data-paper-file/g).length, 9);
  for (const [, ending] of CITATION_FILES) assert.ok(citationFile(ending, PAPER, '@article{x}').length > 5, ending);
});
