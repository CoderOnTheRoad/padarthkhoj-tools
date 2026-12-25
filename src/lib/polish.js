// ─────────────────────────────────────────────────────────────────────────────
// UI step 8 — polish:
//   • one line-icon set in place of text-symbol icons (⬡ ⚛ ∿ ⌨ …), the same look on every OS
//   • a keyboard-shortcut sheet ("?" key, or Settings › Keyboard shortcuts)
//   • a short busy state on the main button while its action runs (no double clicks)
// Scientific text (ΔG, ½hν, ∫, Å, θ, ⇌) is left alone. To revert: drop this module,
// its calls in main.js and the "UI step 8" section of calmUI.css.
// ─────────────────────────────────────────────────────────────────────────────

const P = {
  structure: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><circle cx="12" cy="12" r="2.4"/>',
  atom: '<circle cx="12" cy="12" r="1.8"/><ellipse cx="12" cy="12" rx="9" ry="3.6"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.6" transform="rotate(120 12 12)"/>',
  curve: '<path d="M3 15c3 0 3.5-8 6.5-8S12 17 15 17s3-6 6-6"/>',
  file: '<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4M9 12h6M9 15h6M9 18h4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',
  ring: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/><circle cx="12" cy="12" r="4"/>',
  peaks: '<path d="M3 19.5h18"/><path d="M5 19.5l1.6-8 1.6 8M10.5 19.5l1.5-15 1.5 15M16.5 19.5l1.3-6 1.3 6"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5"/><path d="M4 14v4.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V14"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M4 18.5h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10 10h.01M13 10h.01M16 10h.01M7 14h10"/>',
  book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
};
/** Text symbols used as icons → line icon. Exported for tests. */
export const GLYPHS = Object.freeze({
  '⬡': 'structure', '⚛': 'atom', '∿': 'curve', '⌨': 'keyboard', '⚙': 'gear', '◉': 'target', '⌬': 'ring', '⫶': 'peaks',
  '▦': 'grid', '⇪': 'upload', '①': 'upload', '📖': 'book', '↓': 'download', '＋': 'plus',
});
export const iconSvg = name => `<svg class="pk-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name]}</svg>`;

const SKIP = 'textarea, pre, code, svg, canvas, input, select, option, .vesta-dock, .pk-ico, [contenteditable="true"]';

/** Replace symbol icons inside root. Idempotent. */
export function swapGlyphIcons(root) {
  if (!root) return;
  // whole-element icons: an element whose only content is one symbol
  root.querySelectorAll('span, b, div, i, strong, button').forEach(el => {
    if (el.children.length || el.closest(SKIP)) return;
    const t = el.textContent.trim();
    const name = GLYPHS[t];
    if (!name || el.dataset.pkIco) return;
    el.dataset.pkIco = name;
    el.innerHTML = iconSvg(name);
    el.classList.add('pk-glyph');
  });
  // a leading symbol in a button or link label: "↓ Download", "＋ Add structures", "📖 Methods"
  root.querySelectorAll('button, a').forEach(btn => {
    if (btn.closest(SKIP)) return;
    const node = [...btn.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
    if (!node) return;
    const m = /^\s*(\S+?)\s+(?=\S)/u.exec(node.textContent);
    const name = m && GLYPHS[m[1]];
    if (!name) return;
    node.textContent = node.textContent.slice(m[0].length);
    btn.insertAdjacentHTML('afterbegin', iconSvg(name));
    btn.classList.add('pk-has-ico');
  });
}

// ── Keyboard-shortcut sheet ──────────────────────────────────────────────────
const MAC = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform || globalThis.navigator?.userAgent || '');
const MOD = MAC ? '⌘' : 'Ctrl';
/** The app's shortcuts, grouped. Exported for tests (each one exists in the code). */
export const SHORTCUTS = [
  ['Anywhere', [
    [[MOD, 'K'], 'Find a tool'],
    [[MOD, 'B'], 'Show or hide the menu'],
    [['\\'], 'Hide or show the tool\'s side panel'],
    [['?'], 'This list of shortcuts'],
    [['Esc'], 'Close a menu or dialog, clear the tool search, leave focus mode'],
  ]],
  ['Editing', [
    [[MOD, 'Z'], 'Undo'],
    [[MOD, '⇧', 'Z'], 'Redo (also Ctrl Y)'],
    [['Del'], 'Delete the selected atoms (where Delete is available)'],
    [[MOD, 'S'], 'Download the file (QE Input Studio)'],
  ]],
  ['3D views', [
    [['T'], 'Hide or show the toolbar (pointer over the view)'],
    [['←', '→', '↑', '↓'], 'Nudge the selection in Move mode (⇧ for 10 steps)'],
  ]],
  ['Tool search and panel edge', [
    [['↑', '↓', 'Enter'], 'Move through the matches, open one'],
    [['←', '→'], 'Resize the side panel (its edge focused); double-click resets'],
  ]],
];

export function openShortcuts() {
  document.querySelector('.pk-keys-backdrop')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'pk-keys-backdrop pk-dialog-backdrop';
  wrap.innerHTML = `<div class="pk-keys pk-dialog" role="dialog" aria-modal="true" aria-labelledby="pk-keys-title">
    <header class="pk-dialog-head"><h2 id="pk-keys-title">Keyboard shortcuts</h2><button type="button" class="pk-dialog-x" aria-label="Close">${'×'}</button></header>
    <div class="pk-keys-body">${SHORTCUTS.map(([group, rows]) => `<section><h3>${group}</h3><dl>${rows.map(([keys, what]) =>
      `<div><dt>${keys.map(k => `<kbd>${k}</kbd>`).join('')}</dt><dd>${what}</dd></div>`).join('')}</dl></section>`).join('')}</div>
  </div>`;
  document.body.append(wrap);
  const prev = document.activeElement;
  const close = () => { wrap.remove(); removeEventListener('keydown', onKey, true); prev?.focus?.(); };
  const onKey = e => { if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); e.stopPropagation(); close(); } };
  addEventListener('keydown', onKey, true);
  wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
  wrap.querySelector('.pk-dialog-x').addEventListener('click', close);
  wrap.querySelector('.pk-dialog-x').focus();
}

// ── Busy state on the main button ────────────────────────────────────────────
function watchBusy(content) {
  const onClick = e => {
    const btn = e.target.closest?.('.pk-main');
    if (!btn || btn.disabled || btn.classList.contains('pk-busy') || !content.contains(btn)) return;
    btn.classList.add('pk-busy'); btn.setAttribute('aria-busy', 'true');
    let quiet = null; const started = Date.now();
    const done = () => { mo.disconnect(); clearTimeout(quiet); clearTimeout(cap); btn.classList.remove('pk-busy'); btn.removeAttribute('aria-busy'); };
    const settle = () => { clearTimeout(quiet); quiet = setTimeout(done, Math.max(350, 600 - (Date.now() - started))); };
    const mo = new MutationObserver(m => { if (m.some(r => !btn.contains(r.target))) settle(); });
    mo.observe(content, { childList: true, subtree: true, attributes: true, characterData: true });
    const cap = setTimeout(done, 15000);          // never stays stuck
    settle();
  };
  content.addEventListener('click', onClick, true);
  return () => content.removeEventListener('click', onClick, true);
}

/** Per tool page: icons + busy state. Returns { dispose }. */
export function watchPolish(content) {
  if (!content) return { dispose() {} };
  let queued = false, disposed = false;
  const run = () => { queued = false; if (!disposed) swapGlyphIcons(content); };
  const mo = new MutationObserver(() => { if (!queued) { queued = true; setTimeout(run, 40); } });
  mo.observe(content, { childList: true, subtree: true, characterData: true });
  run();
  const stopBusy = watchBusy(content);
  return { dispose() { disposed = true; mo.disconnect(); stopBusy(); } };
}

/** Once at start-up: the "?" key and a Settings entry for the shortcut sheet. */
export function setupPolish() {
  addEventListener('keydown', e => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('.pk-keys-backdrop')) return;
    e.preventDefault(); openShortcuts();
  });
  const pop = document.getElementById('sf-pop');
  const reset = pop?.querySelector('#app-reset')?.closest('.sf-pop-sec');
  if (pop && reset && !pop.querySelector('#sf-keys')) {
    reset.insertAdjacentHTML('afterbegin', `<button type="button" id="sf-keys" class="sf-reset sf-keys"><span aria-hidden="true">⌨</span>Keyboard shortcuts<kbd>?</kbd></button>`);
    pop.querySelector('#sf-keys').addEventListener('click', () => { document.getElementById('sf-settings')?.click(); openShortcuts(); });
  }
  swapGlyphIcons(document.getElementById('sidebar'));
}
