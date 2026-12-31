// ───────────────────────────────────────────────────────
// The article about Padarthkhoj Tools: the one place its details are kept for the app.
// Published online on 29 December 2026, details from the publisher's citation files. Still to come: volume, issue and pages.
// CITATION.cff and README.md hold the same details; test/paper.test.js fails when they differ.
// ───────────────────────────────────────────────────────
import { escapeHTML } from './html.js';
import { bindCitationFiles, citationFilesHTML } from './paperFiles.js';

export const PAPER = Object.freeze({
  title: 'Padarthkhoj Tools: Platform-Independent Web-Based, Plugin for AI/ML-Assisted Pipeline in Material Discovery',
  authors: [['Ghosh', 'Sourav'], ['Jadhav', 'Om'], ['Thapa', 'Ranjit']],
  journal: 'ACS Applied Energy Materials', journalShort: 'ACS Appl. Energy Mater.',
  doi: '10.1021/acsaem.6c03654', online: true, year: '2026', month: '12', published: '2026-12-29', issn: '2574-0962', volume: '', issue: '', pages: '',
});

const initials = given => given.split(/[\s-]+/).map(w => `${w[0]}.`).join(' ');
const where = p => (p.year ? ' ' + [`${p.year}`, p.volume && `${p.volume}${p.issue ? ` (${p.issue})` : ''}`, p.pages].filter(Boolean).join(', ') : ', in press');
export const paperStatus = (p = PAPER) => `${p.online ? 'Published' : 'Accepted'} in ${p.journal}`;

export const paperURL = (p = PAPER) => `https://doi.org/${p.doi}`;

/** One line in ACS style. The DOI is a full address, so that it stays a link in Word, e-mails and PDFs. */
export const citationText = (p = PAPER) => `${p.authors.map(([family, given]) => `${family}, ${initials(given)}`).join('; ')} ${p.title}. ${p.journalShort}${where(p)}. ${p.online ? paperURL(p) : `DOI: ${p.doi}`}`;
const link = (p, text) => `<a href="${escapeHTML(paperURL(p))}" target="_blank" rel="noopener noreferrer">${escapeHTML(text)}</a>`;
/** The same line for a page, with the DOI as a link. */
export const citationHTML = (p = PAPER) => (p.online ? escapeHTML(citationText(p)).replace(escapeHTML(paperURL(p)), link(p, paperURL(p))) : escapeHTML(citationText(p)));

export function bibtex(p = PAPER) {
  const fields = { author: p.authors.map(a => a.join(', ')).join(' and '), title: p.title.replace('AI/ML', '{AI/ML}'), journal: p.journal, year: p.year, month: p.month, volume: p.volume, number: p.issue, pages: p.pages.replace(/[–-]+/, '--'), note: p.year ? '' : 'in press', issn: p.issn, doi: p.doi, url: p.online ? paperURL(p) : '' };
  return `@article{ghosh_padarthkhoj_tools,\n${Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `  ${k.padEnd(7)} = {${v}}`).join(',\n')}\n}\n`;
}

/** Journal, title, authors, DOI and the two copy buttons. */
export function paperCard(p = PAPER) {
  return `<section class="pk-paper" aria-label="Article about Padarthkhoj Tools"><p class="pk-paper-status">${escapeHTML(paperStatus(p))}</p>
    <p class="pk-paper-title">${escapeHTML(p.title)}</p><p class="pk-paper-authors">${escapeHTML(p.authors.map(([family, given]) => `${given} ${family}`).join(', '))}</p>
    <div class="pk-paper-row"><span>DOI: ${p.online ? link(p, p.doi) : escapeHTML(p.doi)}</span>
    <button type="button" data-copy-paper="text">Copy citation</button><button type="button" data-copy-paper="bibtex">Copy BibTeX</button></div>${p.online ? citationFilesHTML() : ''}</section>`;
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no clipboard permission: the older way */ }
  const area = Object.assign(document.createElement('textarea'), { value: text }); area.style.cssText = 'position:fixed;opacity:0';
  (document.querySelector('dialog[open]') || document.body).append(area); area.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}
/** Make the copy buttons inside `root` work. */
export function bindPaper(root) {
  bindCitationFiles(root, PAPER, bibtex());
  root.querySelectorAll('[data-copy-paper]').forEach(button => button.addEventListener('click', async event => {
    event.preventDefault(); event.stopPropagation();
    const label = button.dataset.copyPaper === 'text' ? 'Copy citation' : 'Copy BibTeX', text = button.dataset.copyPaper === 'text' ? citationText() : bibtex();
    if (await copy(text)) { button.textContent = 'Copied ✓'; setTimeout(() => { button.textContent = label; }, 1600); } else window.prompt('Copy the citation:', text.replace(/\n\s*/g, ' '));
  }));
}

/** The "Cite" window. */
export function openCite() {
  document.querySelector('.pk-cite')?.remove();
  const box = document.createElement('dialog'); box.className = 'pk-cite'; box.setAttribute('aria-labelledby', 'pk-cite-title');
  box.innerHTML = `<header><h2 id="pk-cite-title">Cite Padarthkhoj Tools</h2><button type="button" data-close aria-label="Close">×</button></header>${paperCard()}
    <p class="pk-cite-text">${citationHTML()}</p><p class="pk-cite-note">Please also give the version you used (shown at the right end of the bottom bar).</p>`;
  document.body.append(box); bindPaper(box);
  box.querySelector('[data-close]').addEventListener('click', () => box.close());
  box.addEventListener('click', event => { if (event.target === box) box.close(); });
  box.addEventListener('close', () => box.remove());
  box.showModal();
}
