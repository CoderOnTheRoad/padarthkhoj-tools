// ─────────────────────────────────────────────────────────────────────────────
// The settings panel of every tool: drag its inner edge to resize it, ⟨ ⟩ (or the \ key)
// to hide and show it. Width and hidden/shown are remembered per tool. One registry
// below names each tool's panel; tools not listed are found by their layout.
// ─────────────────────────────────────────────────────────────────────────────
import { clampPanelWidth, loadUiState, saveUiState, uiKey } from './dockLayout.js';
import { foldSection } from './uiKit.js';

/** Every tool's panel opens at this width until the user resizes it. */
export const PANEL_DEFAULT_WIDTH = 320;

/** Foldable sections in each tool's panel: [section selector, its heading (a direct child)]. */
export const PANEL_SECTIONS = Object.freeze({
  'structure-builder': ['.sb-sec', 'h3'],
  'intermediate-maker': ['.im-section', 'h3'],
  'custom-pathway-builder': ['.im-section', 'h3'],
  'bader-charge-analysis': ['.bca-section', 'h3'],
  'scientific-dos-plotter': ['.sdp-section', '.sdp-section-head, h3', 'first'],
  'orbital-metrics-calculator': ['.omc-card', 'h3, .omc-card-head'],
  'zpe-ts-calculator': ['.zts-card', 'h3'],
  'xrd-simulator': ['.xrd-card', '.xrd-title', 'first'],
  'pdos-analysis': ['.pdos-card', '.pdos-section-title', 'first'],
  'free-energy-plotter': ['.fep-section:not(.fep-acc)', '.fep-sh', 'first'],
  'input-editor': ['.sidebar-section', '.section-title', 'first'],
  'structure-gallery': ['.sg-sec', 'h3', 'first'],
  // many cards per tab: only the first of each tab starts open (the selection card is never folded)
  'image-studio': ['.ist-card:not(.ist-sel)', '.ist-h', 'first'],
});

/** Whether a section starts open: all of them, or with 'first' only the first section of its group. */
export function startsOpen(rule, indexInGroup) { return rule !== 'first' || indexInGroup === 0; }

/** Give each panel section a fold arrow (open by default; the choice is remembered per tool and section). */
function foldPanelSections(panel, pageId) {
  const spec = PANEL_SECTIONS[pageId];
  if (!spec || !panel) return;
  const [secSel, headSel, rule] = spec;
  panel.querySelectorAll(`${secSel}:not(.pk-fold)`).forEach(sec => {
    const head = [...sec.children].find(c => c.matches(headSel));
    const title = head?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!head || !title) return;
    const group = [...(sec.parentElement?.children || [])].filter(c => c.matches(secSel));
    // 'first' panels use a new key, so choices saved while every section opened by default don't keep them all open
    foldSection(sec, { open: startsOpen(rule, group.indexOf(sec)), heading: head, key: `${pageId}:${rule === 'first' ? 'f:' : ''}${title}` });
  });
}

/** Each tool's settings panel (CSS selector); missing tools are detected from the layout. */
export const SIDE_PANELS = Object.freeze({
  'cif-editor': '.cif-control-panel',
  'input-editor': '.editor-sidebar',
  'output-processor': '.qp-sidebar',
  'structure-gallery': '.sg-side',
  'vis-multi-cif-generator': '.vg-right-col',
  'xrd-simulator': '.xrd-controls',
  'structure-builder': '.sb-panel',
  'intermediate-maker': '.im-panel',
  'custom-pathway-builder': '.im-panel',
  'bader-charge-analysis': '.bca-panel',
  'free-energy-plotter': '.fep-sidebar',
  'pdos-analysis': '.pdos-controls',
  'scientific-dos-plotter': '.sdp-sidebar',
  'data-plotter': '.dp-panel',
  'figure-maker': '.fm-panel',
  'orbital-metrics-calculator': '.omc-panel',
  'zpe-ts-calculator': '.zts-panel',
});
const NO_PANEL = new Set(['home', 'developer-profile', 'protocol-selector']);
const CHEVRON = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const LEFT = 'M14.5 6l-6 6 6 6', RIGHT = 'M9.5 6l6 6-6 6';

/** Find the panel: the registered selector, or the side column of the tool's main layout. */
function findPanel(content, pageId) {
  const sel = SIDE_PANELS[pageId];
  if (sel) return content.querySelector(sel);
  const box = content.getBoundingClientRect();
  const candidates = [...content.querySelectorAll('aside, [class*="panel"], [class*="sidebar"], [class*="controls"], [class*="side"]')].filter(el => {
    const r = el.getBoundingClientRect(), parent = el.parentElement;
    if (!parent || parent.children.length < 2) return false;
    const siblings = [...parent.children].filter(c => c !== el && !/splitter|resizer/.test(c.className));
    return r.height >= box.height * 0.6 && r.width >= 200 && r.width <= box.width * 0.6 && siblings.length && (el === firstReal(parent) || el === lastReal(parent));
  });
  return candidates.sort((a, b) => b.getBoundingClientRect().height - a.getBoundingClientRect().height)[0] || null;
}
const real = parent => [...parent.children].filter(c => !/splitter|resizer/.test(c.className) && getComputedStyle(c).display !== 'none');
const firstReal = parent => real(parent)[0];
const lastReal = parent => real(parent).at(-1);

/**
 * Add resize + hide/show to the tool's settings panel. Returns { dispose() } (also when there is no panel).
 * Runs after the page has rendered and keeps watching, so panels that appear later (after a file loads) still get it.
 */
export function enhanceSidePanel(content, pageId) {
  let disposed = false, chrome = null, attached = null, queued = false;
  if (!content || NO_PANEL.has(pageId)) return { dispose() {} };
  // Panels may appear late (e.g. only after a file is loaded) or be re-rendered,
  // so keep watching the page until it is left.
  const check = () => {
    queued = false;
    if (disposed) return;
    if (attached && !attached.isConnected) { chrome?.dispose(); chrome = null; attached = null; }
    if (attached) { foldPanelSections(attached, pageId); return; }
    const panel = findPanel(content, pageId);
    if (panel && panel.getBoundingClientRect().width > 0) { attached = panel; panel.classList.add('pk-tool-panel'); chrome = attach(content, panel, pageId); foldPanelSections(panel, pageId); }
  };
  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
  const mo = new MutationObserver(schedule);
  mo.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
  schedule();
  return { dispose() { disposed = true; mo.disconnect(); chrome?.dispose(); } };
}

function attach(content, panel, pageId) {
  const parent = panel.parentElement;
  const cBox = content.getBoundingClientRect(), pBox = panel.getBoundingClientRect();
  const side = pBox.left + pBox.width / 2 > cBox.left + cBox.width / 2 ? 'right' : 'left';
  const isGrid = getComputedStyle(parent).display.includes('grid') && real(parent).length === 2;
  const defaultWidth = PANEL_DEFAULT_WIDTH;   // same opening width in every tool
  const key = uiKey('panel', pageId);
  const st = loadUiState(key, { width: 0, hidden: false });
  const oldSplitters = [...parent.children].filter(c => /splitter|resizer/.test(c.className));
  oldSplitters.forEach(s => { s.dataset.pkHiddenBy = 'panel'; s.style.setProperty('display', 'none', 'important'); });
  if (getComputedStyle(content).position === 'static') content.style.position = 'relative';
  // the view beside the panel must be allowed to shrink again (its canvas has a fixed pixel width)
  // and must fill whatever the panel leaves (old splitters pinned it to a fixed pixel width)
  real(parent).filter(c => c !== panel).forEach(c => {
    c.style.minWidth = '0';
    if (!isGrid) { c.style.setProperty('flex', '1 1 0', 'important'); c.style.setProperty('width', 'auto', 'important'); c.style.setProperty('max-width', 'none', 'important'); }
  });

  const layer = document.createElement('div'); layer.className = `pk-panel-chrome pk-panel-${side}`;
  layer.innerHTML = `<div class="pk-panel-handle" role="separator" aria-orientation="vertical" aria-label="Resize the panel" title="Drag to resize the panel · double-click for the default width"></div>
    <button type="button" class="pk-panel-toggle" aria-label="Hide the panel" title="Hide the panel (\\)">${CHEVRON(side === 'right' ? RIGHT : LEFT)}</button>`;
  const reopen = document.createElement('button'); reopen.type = 'button'; reopen.className = `pk-panel-reopen pk-panel-${side}`;
  reopen.title = 'Show the panel (\\)'; reopen.setAttribute('aria-label', 'Show the panel');
  reopen.innerHTML = `${CHEVRON(side === 'right' ? LEFT : RIGHT)}<span>Panel</span>`;
  content.append(layer, reopen);
  const handle = layer.querySelector('.pk-panel-handle'), toggle = layer.querySelector('.pk-panel-toggle');

  const limits = () => ({ min: Math.min(260, defaultWidth), maxShare: 0.6, pageWidth: content.getBoundingClientRect().width, keep: 320 });
  const relayout = () => { window.dispatchEvent(new Event('resize')); };
  // Narrow screens stack the panel above or below the view: then it takes the full width and no handle shows
  const isStacked = () => {
    if (isGrid) return false;
    const cs = getComputedStyle(parent);
    return !cs.display.includes('flex') || cs.flexDirection.startsWith('column');
  };
  let stacked = null;
  function applyWidth(w) {
    if (isStacked()) {
      ['width', 'min-width', 'max-width', 'flex'].forEach(p => panel.style.removeProperty(p));
      return 0;
    }
    const width = clampPanelWidth(w, limits());
    if (isGrid) parent.style.setProperty('grid-template-columns', side === 'right' ? `minmax(0, 1fr) ${width}px` : `${width}px minmax(0, 1fr)`, 'important');
    else { ['width', 'min-width', 'max-width'].forEach(p => panel.style.setProperty(p, `${width}px`, 'important')); panel.style.setProperty('flex', `0 0 ${width}px`, 'important'); }
    return width;
  }
  function apply() {
    panel.classList.toggle('pk-panel-hidden', st.hidden);
    if (st.hidden) {
      panel.style.setProperty('display', 'none', 'important');
      if (isGrid) parent.style.setProperty('grid-template-columns', 'minmax(0, 1fr)', 'important');
    } else {
      panel.style.removeProperty('display');
      applyWidth(st.width || defaultWidth);
    }
    stacked = isStacked();
    layer.hidden = st.hidden || stacked; reopen.hidden = !st.hidden;
    place(); relayout();
  }
  function place() {
    if (stacked !== null && isStacked() !== stacked) { apply(); return; }   // crossed the narrow-screen breakpoint
    if (st.hidden || stacked) return;
    const c = content.getBoundingClientRect(), p = panel.getBoundingClientRect();
    const x = side === 'right' ? p.left - c.left : p.right - c.left;
    Object.assign(layer.style, { left: `${Math.round(x)}px`, top: `${Math.round(p.top - c.top)}px`, height: `${Math.round(p.height)}px` });
  }
  const setHidden = hidden => { st.hidden = hidden; saveUiState(key, st); apply(); };
  toggle.addEventListener('click', () => setHidden(true));
  reopen.addEventListener('click', () => setHidden(false));

  // drag the inner edge
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault(); handle.setPointerCapture?.(e.pointerId);
    const p = panel.getBoundingClientRect(); layer.classList.add('dragging'); document.body.classList.add('pk-panel-resizing');
    const move = ev => { st.width = applyWidth(side === 'right' ? p.right - ev.clientX : ev.clientX - p.left); place(); };
    const up = () => { handle.removeEventListener('pointermove', move); layer.classList.remove('dragging'); document.body.classList.remove('pk-panel-resizing'); saveUiState(key, st); relayout(); };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up, { once: true }); handle.addEventListener('pointercancel', up, { once: true });
  });
  handle.addEventListener('dblclick', () => { st.width = 0; saveUiState(key, st); apply(); });
  handle.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault(); const grow = (e.key === 'ArrowLeft') === (side === 'right');
    st.width = applyWidth((st.width || panel.getBoundingClientRect().width) + (grow ? 20 : -20)); saveUiState(key, st); place(); relayout();
  });
  handle.tabIndex = 0;

  const key2 = e => {
    if (e.key !== '\\' || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"], .cm-editor')) return;
    if (!content.isConnected) return;
    e.preventDefault(); setHidden(!st.hidden);
  };
  document.addEventListener('keydown', key2);
  const ro = new ResizeObserver(place); ro.observe(content); ro.observe(panel);
  const timer = setInterval(place, 700);
  apply();
  return {
    dispose() {
      document.removeEventListener('keydown', key2); ro.disconnect(); clearInterval(timer); layer.remove(); reopen.remove();
    },
  };
}
