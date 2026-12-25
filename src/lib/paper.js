// ───────────────────────────────────────────────────────
// The article about Padarthkhoj Tools: the one place its details are kept for the app.
// When the publisher posts it: set online: true (the DOI becomes a link) and fill in year, then volume, issue and pages.
// CITATION.cff and README.md hold the same details; test/paper.test.js fails when they differ.
// ───────────────────────────────────────────────────────
import { escapeHTML } from './html.js';

export const PAPER = Object.freeze({
  title: 'Padarthkhoj Tools: Platform-Independent Web-Based, Plugin for AI/ML-Assisted Pipeline in Material Discovery',
  authors: [['Ghosh', 'Sourav'], ['Jadhav', 'Om'], ['Thapa', 'Ranjit']],
  journal: 'ACS Applied Energy Materials', journalShort: 'ACS Appl. Energy Mater.',
  doi: '10.1021/acsaem.6c03654', online: false, year: '', volume: '', issue: '', pages: '',
});

const initials = given => given.split(/[\s-]+/).map(w => `${w[0]}.`).join(' ');
const where = p => (p.year ? ' ' + [`${p.year}`, p.volume && `${p.volume}${p.issue ? ` (${p.issue})` : ''}`, p.pages].filter(Boolean).join(', ') : ', in press');
export const paperStatus = (p = PAPER) => `${p.online ? 'Published' : 'Accepted'} in ${p.journal}`;

/** One line in ACS style. */
export const citationText = (p = PAPER) => `${p.authors.map(([family, given]) => `${family}, ${initials(given)}`).join('; ')} ${p.title}. ${p.journalShort}${where(p)}. DOI: ${p.doi}`;

export function bibtex(p = PAPER) {
  const fields = { author: p.authors.map(a => a.join(', ')).join(' and '), title: p.title.replace('AI/ML', '{AI/ML}'), journal: p.journal, year: p.year, volume: p.volume, number: p.issue, pages: p.pages.replace(/[–-]+/, '--'), note: p.year ? '' : 'in press', doi: p.doi };
  return `@article{ghosh_padarthkhoj_tools,\n${Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `  ${k.padEnd(7)} = {${v}}`).join(',\n')}\n}\n`;
}

/** Journal, title, authors, DOI and the two copy buttons. */
export function paperCard(p = PAPER) {
  const doi = escapeHTML(p.doi);
  return `<section class="pk-paper" aria-label="Article about Padarthkhoj Tools"><p class="pk-paper-status">${escapeHTML(paperStatus(p))}</p>
    <p class="pk-paper-title">${escapeHTML(p.title)}</p><p class="pk-paper-authors">${escapeHTML(p.authors.map(([family, given]) => `${given} ${family}`).join(', '))}</p>
    <div class="pk-paper-row"><span>DOI: ${p.online ? `<a href="https://doi.org/${doi}" target="_blank" rel="noopener noreferrer">${doi}</a>` : doi}</span>
    <button type="button" data-copy-paper="text">Copy citation</button><button type="button" data-copy-paper="bibtex">BibTeX</button></div></section>`;
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no clipboard permission: the older way */ }
  const area = Object.assign(document.createElement('textarea'), { value: text }); area.style.cssText = 'position:fixed;opacity:0';
  (document.querySelector('dialog[open]') || document.body).append(area); area.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}
/** Make the copy buttons inside `root` work. */
export function bindPaper(root) {
  root.querySelectorAll('[data-copy-paper]').forEach(button => button.addEventListener('click', async event => {
    event.preventDefault(); event.stopPropagation();
    const label = button.dataset.copyPaper === 'text' ? 'Copy citation' : 'BibTeX', text = button.dataset.copyPaper === 'text' ? citationText() : bibtex();
    if (await copy(text)) { button.textContent = 'Copied ✓'; setTimeout(() => { button.textContent = label; }, 1600); } else window.prompt('Copy the citation:', text.replace(/\n\s*/g, ' '));
  }));
}

/** The "Cite" window. */
export function openCite() {
  document.querySelector('.pk-cite')?.remove();
  const box = document.createElement('dialog'); box.className = 'pk-cite'; box.setAttribute('aria-labelledby', 'pk-cite-title');
  box.innerHTML = `<header><h2 id="pk-cite-title">Cite Padarthkhoj Tools</h2><button type="button" data-close aria-label="Close">×</button></header>${paperCard()}
    <p class="pk-cite-text">${escapeHTML(citationText())}</p><p class="pk-cite-note">Please also give the version you used (shown at the right end of the bottom bar).</p>`;
  document.body.append(box); bindPaper(box);
  box.querySelector('[data-close]').addEventListener('click', () => box.close());
  box.addEventListener('click', event => { if (event.target === box) box.close(); });
  box.addEventListener('close', () => box.remove());
  box.showModal();
}
