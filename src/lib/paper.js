import { escapeHTML } from './html.js';

export const PAPER = {
  title: 'Padarthkhoj Tools: Platform-Independent Web-Based, Plugin for AI/ML-Assisted Pipeline in Material Discovery',
  authors: ['Sourav Ghosh', 'Om Jadhav', 'Ranjit Thapa'],
  journal: 'ACS Applied Energy Materials',
  journalShort: 'ACS Appl. Energy Mater.',
  doi: '10.1021/acsaem.6c03654',
  online: false,
  year: '', volume: '', issue: '', pages: '',
};

export function paperStatus(paper = PAPER) {
  return `${paper.online ? 'Published in' : 'Accepted in'} ${paper.journal}`;
}

export function citationText(paper = PAPER) {
  const authors = paper.authors.map(name => {
    const parts = name.split(' ');
    const surname = parts.pop();
    return `${surname}, ${parts.map(part => `${part[0]}.`).join(' ')}`;
  }).join('; ');
  const volume = paper.volume ? `${paper.volume}${paper.issue ? ` (${paper.issue})` : ''}` : paper.issue;
  const details = paper.online
    ? [paper.year, volume, paper.pages].filter(Boolean).join(', ')
    : 'in press';
  return `${authors} ${paper.title}. ${paper.journalShort}${details ? `, ${details}` : ''}. DOI: ${paper.doi}`;
}

export function paperBibTeX(paper = PAPER) {
  const author = paper.authors.map(name => {
    const parts = name.split(' ');
    return `${parts.pop()}, ${parts.join(' ')}`;
  }).join(' and ');
  const fields = [
    ['author', author],
    ['title', paper.title.replace('AI/ML', '{AI/ML}')],
    ['journal', paper.journal],
  ];
  if (paper.online) {
    for (const [key, value] of [['year', paper.year], ['volume', paper.volume], ['number', paper.issue], ['pages', paper.pages]]) {
      if (value) fields.push([key, value]);
    }
  } else fields.push(['note', 'in press']);
  fields.push(['doi', paper.doi]);
  return `@article{ghosh_padarthkhoj_tools,\n${fields.map(([key, value]) => `  ${key.padEnd(7)} = {${value}}`).join(',\n')}\n}`;
}

export function paperCardHTML(paper = PAPER) {
  const doi = escapeHTML(paper.doi);
  const doiHTML = paper.online
    ? `<a href="${escapeHTML(`https://doi.org/${paper.doi}`)}" target="_blank" rel="noopener noreferrer">${doi}</a>`
    : doi;
  return `<section class="paper-card" aria-label="Recommended article citation">
    <p class="paper-status">${escapeHTML(paperStatus(paper))}</p>
    <h2>${escapeHTML(paper.title)}</h2>
    <p>${escapeHTML(paper.authors.join(', '))}</p>
    <p>DOI: ${doiHTML}</p>
    <div class="paper-actions">
      <button type="button" class="btn" data-paper-copy="citation">Copy citation</button>
      <button type="button" class="btn" data-paper-copy="bibtex">BibTeX</button>
    </div>
    <p class="paper-copy-status" role="status" aria-live="polite"></p>
  </section>`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const focused = document.activeElement;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('aria-label', 'Citation to copy');
    textarea.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none';
    // Keep the fallback inside a modal dialog when one is active.
    (focused?.closest('dialog') || document.body).appendChild(textarea);
    try {
      textarea.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      textarea.remove();
      focused?.focus();
    }
  }
}

export function bindPaperButtons(root, paper = PAPER) {
  root.querySelectorAll('[data-paper-copy]').forEach(button => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      const label = button.textContent;
      const status = button.closest('.paper-card').querySelector('.paper-copy-status');
      const text = button.dataset.paperCopy === 'bibtex' ? paperBibTeX(paper) : citationText(paper);
      const copied = await copyText(text);
      status.textContent = copied ? '' : 'Copy failed. Please select and copy the citation from the Cite window.';
      button.textContent = copied ? 'Copied ✓' : 'Copy failed';
      setTimeout(() => {
        button.textContent = label;
        button.disabled = false;
      }, 1500);
    });
  });
}
