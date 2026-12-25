// ─────────────────────────────────────────────────────────────────────────────
// Small shared UI helpers used to keep tool screens simple.
//
// Both helpers MOVE existing elements (buttons, help paragraphs) into a menu or
// popup instead of re-creating them, so the page code that owns those elements
// (ids, click handlers, disabled states) keeps working unchanged.
// ─────────────────────────────────────────────────────────────────────────────

let openPop = null;
const closeOpen = () => { if (openPop) { openPop.hidden = true; openPop.previousElementSibling?.setAttribute('aria-expanded', 'false'); openPop = null; } };
// Page-wide listeners are added on first use, so this module can also be imported outside a browser (benchmarks).
let listening = false;
function listen() {
  if (listening || typeof document === 'undefined') return;
  listening = true;
  document.addEventListener('pointerdown', e => { if (openPop && !e.target.closest('.pk-menu, .pk-help')) closeOpen(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeOpen(); });
}

/** Place a fixed-position popup next to its trigger and keep it inside the window. */
function place(pop, trigger, side = 'below') {
  Object.assign(pop.style, { left: '0px', top: '0px' });
  const r0 = pop.getBoundingClientRect(); // where (0,0) really lands (ancestors may be transformed)
  const b = trigger.getBoundingClientRect(), w = r0.width, h = r0.height, pad = 8;
  // Stay inside the tool's area so the app's side menu (drawn above the page) never covers the popup
  const area = trigger.closest('#page-content')?.getBoundingClientRect();
  const minL = Math.max(pad, (area?.left ?? 0) + pad), maxL = Math.min(innerWidth, area?.right ?? innerWidth) - w - pad;
  let left, top;
  if (side === 'left') { left = b.left - w - 8; top = b.top + b.height / 2 - h / 2; if (left < minL) left = b.right + 8; }
  else { left = b.right - w; top = b.bottom + 6; if (left < minL) left = b.left; if (top + h > innerHeight - pad) top = b.top - h - 6; }
  left = Math.min(Math.max(minL, left), Math.max(minL, maxL));
  top = Math.min(Math.max(pad, top), innerHeight - h - pad);
  Object.assign(pop.style, { left: `${left - r0.left}px`, top: `${top - r0.top}px` });
}

function toggle(pop, trigger, side) {
  listen();
  const show = pop.hidden;
  closeOpen();
  if (!show) return;
  pop.hidden = false; trigger.setAttribute('aria-expanded', 'true'); openPop = pop;
  place(pop, trigger, side);
}

/**
 * Gather existing buttons into one dropdown ("Export ▾").
 * The trigger is disabled while every item is disabled, mirroring the page's own state.
 * @param {HTMLElement[]} items  buttons/links already in the page (they are moved)
 * @param {{label?:string, title?:string, className?:string, before?:Node}} opts
 */
export function makeMenu(items, { label = 'Export', title = 'Download or export', className = '', before = null } = {}) {
  items = items.filter(Boolean);
  if (!items.length) return null;
  const host = before?.parentNode || items[0].parentNode, anchor = before || items[0];
  const wrap = document.createElement('div');
  wrap.className = `pk-menu ${className}`.trim();
  wrap.innerHTML = `<button type="button" class="pk-menu-btn" aria-haspopup="menu" aria-expanded="false" title="${title}">${label}<span class="pk-caret" aria-hidden="true">▾</span></button><div class="pk-menu-pop" role="menu" hidden></div>`;
  host.insertBefore(wrap, anchor);
  const trigger = wrap.firstElementChild, pop = wrap.lastElementChild;
  items.forEach(el => { el.dataset.pkClass = el.className; el.className = 'pk-menu-item'; /* drop toolbar styling; ids and handlers stay */ el.setAttribute('role', 'menuitem'); pop.appendChild(el); });
  const sync = () => {
    const off = items.every(el => el.disabled || el.getAttribute('aria-disabled') === 'true' || el.hidden);
    trigger.disabled = off;
    trigger.title = off ? `${title} — nothing to export yet` : title;
    if (off && !pop.hidden) closeOpen();
  };
  new MutationObserver(sync).observe(pop, { subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'aria-disabled'] });
  sync();
  trigger.addEventListener('click', () => toggle(pop, trigger, 'below'));
  pop.addEventListener('click', e => { if (e.target.closest('.pk-menu-item')) setTimeout(closeOpen, 0); });
  return wrap;
}

/**
 * Put help content behind a small "?" button.
 * @param {HTMLElement} content  element already in the page (moved into the popup), or an HTML string
 * @param {{title?:string, host?:HTMLElement, before?:Node, side?:'below'|'left', label?:string}} opts
 */
export function helpButton(content, { title = 'Help', host = null, before = null, side = 'below', label = '?' } = {}) {
  const wrap = document.createElement('span');
  wrap.className = 'pk-help';
  wrap.innerHTML = `<button type="button" class="pk-help-btn" aria-expanded="false" title="${title}" aria-label="${title}">${label}</button><div class="pk-help-pop" role="dialog" aria-label="${title}" hidden><b class="pk-help-title">${title}</b></div>`;
  const trigger = wrap.firstElementChild, pop = wrap.lastElementChild;
  if (typeof content === 'string') pop.insertAdjacentHTML('beforeend', content);
  else if (content) { const target = host || content.parentNode; if (!host && !before) target.insertBefore(wrap, content); pop.appendChild(content); content.hidden = false; content.classList.add('pk-help-body'); }
  if (host) host.insertBefore(wrap, before);
  else if (before) before.parentNode.insertBefore(wrap, before);
  trigger.addEventListener('click', () => toggle(pop, trigger, side));
  return wrap;
}

/**
 * Make a section foldable: its heading becomes a toggle and everything after it hides while folded.
 * The open/closed choice is remembered per key (light per-viewer convenience).
 * @param {HTMLElement} section
 * @param {{open?:boolean, key?:string, heading?:HTMLElement}} opts
 */
export function foldSection(section, { open = false, key = '', heading = null } = {}) {
  if (!section || section.classList.contains('pk-fold')) return;
  const h = heading || section.querySelector('h2, h3, h4, .ist-h, [data-fold-head]');
  if (!h) return;
  const storeKey = key ? `pk-fold:${key}` : '';
  try { const v = storeKey && localStorage.getItem(storeKey); if (v === '1' || v === '0') open = v === '1'; } catch { /* storage unavailable */ }
  section.classList.add('pk-fold');
  h.classList.add('pk-fold-head');
  h.setAttribute('role', 'button'); h.tabIndex = 0;
  // only the user's own choice is remembered, so a changed default still reaches sections never touched
  const set = (on, remember = true) => {
    section.classList.toggle('pk-folded', !on); h.setAttribute('aria-expanded', String(on));
    try { if (storeKey && remember) localStorage.setItem(storeKey, on ? '1' : '0'); } catch { /* storage unavailable */ }
  };
  set(open, false);
  const flip = e => { if (e.target.closest('button, a, input, select, label') && e.target !== h) return; set(section.classList.contains('pk-folded')); };
  h.addEventListener('click', flip);
  h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(e); } });
}

// ── "Load test data" buttons ────────────────────────────────────────────────
// Example files live in public/examples/ (copied from the benchmark set) and are
// fetched only when the button is pressed, so they never slow down page loading.

/** Fetch example files from public/examples/ as File objects. */
// An entry is a file name, or { src, name } when the stored name differs from the name the tool expects
// (e.g. QE PDOS names contain '#', which static web hosts do not serve).
export async function fetchExamples(entries) {
  return Promise.all(entries.map(async entry => {
    const { src, name } = typeof entry === 'string' ? { src: entry, name: entry } : entry;
    const res = await fetch(new URL(`examples/${encodeURIComponent(src)}`, document.baseURI));
    const type = res.headers.get('content-type') || '';
    if (!res.ok || type.includes('text/html')) throw new Error(`Could not load the test file ${name}${res.ok ? '' : ` (${res.status})`}.`);
    return new File([await res.blob()], name, { type: 'text/plain' });
  }));
}

/** Put files into an existing <input type=file> and fire its change event, exactly like a user pick. */
export function feedInput(input, files) {
  if (!input) throw new Error('This tool is not ready for files yet.');
  const dt = new DataTransfer();
  files.forEach(f => dt.items.add(f));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Add a "Load test data" button.
 * @param {Element} anchor  element to place the button next to (or inside, with where:'append')
 * @param {{files:string[], input?:Element|(()=>Element), where?:'after'|'append'|'prepend'|'before',
 *          label?:string, title?:string, then?:(files:File[])=>void|Promise<void>, hideWith?:Element}} opts
 */
export function addTestButton(anchor, { files, input, where = 'after', label = 'Load test data', title = '', then = null, hideWith = null } = {}) {
  if (!anchor) return null;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'pk-test-btn';
  btn.innerHTML = `<span aria-hidden="true">▸</span> ${label}`;
  btn.title = title || `Load example files from the Padarthkhoj benchmark set: ${files.map(f => f.name || f).join(', ')}`;
  const stop = e => e.stopPropagation(); // never let the click open the surrounding file picker
  ['pointerdown', 'mousedown'].forEach(t => btn.addEventListener(t, stop));
  btn.addEventListener('click', async e => {
    e.preventDefault(); e.stopPropagation();
    const text = btn.innerHTML; btn.disabled = true; btn.textContent = 'Loading test data…';
    try {
      const loaded = await fetchExamples(files);
      if (input) feedInput(typeof input === 'function' ? input() : input, loaded);
      if (then) await then(loaded);
    } catch (err) {
      const { showMessage } = await import('./notify.js');
      showMessage(err.message, 'error');
    } finally { btn.disabled = false; btn.innerHTML = text; }
  });
  if (where === 'append') anchor.appendChild(btn);
  else if (where === 'prepend') anchor.prepend(btn);
  else if (where === 'before') anchor.before(btn);
  else anchor.after(btn);
  if (hideWith) {
    const sync = () => { btn.hidden = hideWith.hidden || hideWith.style.display === 'none' || !hideWith.isConnected; };
    new MutationObserver(sync).observe(hideWith, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
    sync();
  }
  return btn;
}

/** Small wait for pages whose loaders are asynchronous. */
export const settle = (ms = 300) => new Promise(r => setTimeout(r, ms));
