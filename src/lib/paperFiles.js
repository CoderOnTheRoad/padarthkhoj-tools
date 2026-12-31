// The citation of the article as files, for the same reference managers as on the publisher's page.
// Same fields as the publisher's files (29 December 2026), without the abstract. Volume, issue and pages follow PAPER.
const family = a => (Array.isArray(a) ? a.join(', ') : a.replace(/^(.*) (\S+)$/, '$2, $1'));   // "Ghosh, Sourav"
const lines = (rows, gap) => `${rows.filter(([, v]) => v).map(([k, v]) => k + gap + v).join('\r\n')}\r\n`;
const parts = p => { const [first = '', last = ''] = p.pages.split(/[–-]+/); return { url: `https://doi.org/${p.doi}`, first, last }; };

export function citationRIS(p) {
  const { url, first, last } = parts(p);
  return `${lines([['TY', 'JOUR'], ...p.authors.map(a => ['AU', family(a)]), ['T1', p.title], ['PY', p.year], ['Y1', p.published.replaceAll('-', '/')], ['DO', p.doi], ['JO', p.journal], ['JA', p.journalShort], ['VL', p.volume], ['IS', p.issue], ['SP', first], ['EP', last], ['SN', p.issn], ['UR', url]], '  - ')}ER  - \r\n`;
}
export function citationENW(p) {
  return lines([['%0', 'Journal Article'], ...p.authors.map(a => ['%A', family(a)]), ['%T', p.title], ['%D', p.year], ['%V', p.volume], ['%N', p.issue], ['%P', p.pages], ['%R', p.doi], ['%J', p.journal], ['%@', p.issn], ['%U', parts(p).url]], ' ');
}
export function citationTagged(p) {
  const { url, first, last } = parts(p);
  return lines([['RT', 'Journal Article'], ...p.authors.map(a => ['A1', family(a)]), ['T1', p.title], ['JF', p.journal], ['JO', p.journalShort], ['YR', p.year], ['VO', p.volume], ['IS', p.issue], ['SP', first], ['OP', last], ['DO', p.doi], ['SN', p.issn], ['UL', url]], ' ');
}

/** Program, file ending. The order is the publisher's. */
export const CITATION_FILES = [['Zotero', 'ris'], ['Reference Manager', 'ris'], ['EasyBib', 'ris'], ['Bookends', 'ris'], ['Mendeley', 'ris'], ['Papers', 'ris'], ['EndNote', 'enw'], ['EndNote Fusion', 'txt'], ['BibTeX', 'bib']];
export const citationFileName = ending => `padarthkhoj-tools-citation.${ending}`;
export const citationFile = (ending, p, bibtex) => ({ ris: citationRIS, enw: citationENW, txt: citationTagged, bib: () => bibtex })[ending](p);

export const citationFilesHTML = () => `<details class="paper-files"><summary>Download citation file</summary><ul>${CITATION_FILES.map(([name, ending]) => `<li><button type="button" data-paper-file="${ending}">${name} <span>.${ending}</span></button></li>`).join('')}</ul></details>`;

export function bindCitationFiles(root, p, bibtex) {
  root.querySelectorAll('[data-paper-file]').forEach(button => button.addEventListener('click', event => {
    event.preventDefault(); event.stopPropagation();
    const ending = button.dataset.paperFile, url = URL.createObjectURL(new Blob([citationFile(ending, p, bibtex)], { type: 'text/plain;charset=utf-8' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: citationFileName(ending) });
    (button.closest('dialog') || document.body).append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }));
}
