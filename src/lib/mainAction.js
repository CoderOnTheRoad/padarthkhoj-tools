// ─────────────────────────────────────────────────────────────────────────────
// One main button per screen (UI step 7).
// Each tool names its main action below. That button gets the filled accent style
// (.pk-main); every other filled-looking button in the tool becomes an outlined
// secondary (.pk-demoted). On/off toggles that used the filled colour to show
// "on" get an accent tint instead (.pk-toggle-on). Clear/Remove/Delete buttons are
// quiet until hovered (.pk-quiet-danger). A disabled main button says why.
// Only classes and titles change: no button's behaviour is touched.
// ─────────────────────────────────────────────────────────────────────────────

/** Buttons the tools style as filled accent buttons. */
export const FILLED = '.btn-primary, .fep-btn-p, .ist-btn.primary, .pdos-button.primary, .sdp-btn.primary, .sg-primary, .vg-btn-p, .xrd-btn.primary, .zts-calculate, #omc-calculate, .qp-dlp';

/** Buttons that use the filled colour to mean "on" (mode switches, locks). */
export const TOGGLES = '#bca-excel-mode, #bca-viz-mode, #im-lock-view, #im-anchor-lock, #im-pathway-lock';

/**
 * Each tool's main action: candidates in order (CSS selector, optionally "selector|text regex").
 * The first enabled visible one wins; if all are disabled, the first visible one.
 * `why` is shown as the tooltip while the main button is disabled.
 */
export const MAIN_ACTIONS = Object.freeze({
  // the Builder's finishing action is saving the structure (every tab keeps its own action buttons as outlined)
  'structure-builder': { pick: ['.sb-panel .btn-primary|^save as'], why: 'Load or create a structure first' },
  'vis-multi-cif-generator': { pick: ['.vg-btn-p'], why: 'Load a structure and select atoms first' },
  'structure-gallery': { pick: ['.sg-primary'] },
  'image-studio': { pick: ['.ist-btn.primary'], why: 'Open a structure first' },
  'xrd-simulator': { pick: ['.xrd-btn.primary'] },
  'intermediate-maker': { pick: ['#im-to-anchor', '.im-panel .btn-primary.im-wide', '.im-panel .btn-primary'], why: 'Select the active-site atom first' },
  'custom-pathway-builder': { pick: ['#cpb-use', '#cpb-add'], why: 'Define the pathway first' },
  'bader-charge-analysis': { pick: ['#bca-xlsx', '.bca-panel .btn-primary'], why: 'Upload ACF.dat and its structure first' },
  'pdos-analysis': { pick: ['.pdos-toolbar-actions .pk-menu-btn|^export'], why: 'Load PDOS files first' },
  'scientific-dos-plotter': { pick: ['.sdp-btn.primary', '.sdp-sidebar button|^export'], why: 'Load a dataset first' },
  'orbital-metrics-calculator': { pick: ['#omc-calculate'], why: 'Upload PDOS files first' },
  'zpe-ts-calculator': { pick: ['#zts-calculate'], why: 'Enter at least one frequency first' },
  'free-energy-plotter': { pick: ['#fep-batch-btn'] },
  'cif-editor': { pick: ['#btn-create-input'], why: 'Load a structure first' },
  'input-editor': { pick: ['#btn-download-in'], why: 'Create or open an input file first' },
  'output-processor': { pick: ['.qp-dlp'], why: 'Load a QE output file first' },
});

const DANGER = /^\s*(clear|remove|delete)\b/i;

const visible = el => Boolean(el.offsetParent) && !el.closest('[hidden]');

/** Resolve one "selector|regex" candidate inside root. Exported for tests. */
export function findCandidates(root, spec) {
  const cut = spec.indexOf('|');                       // only the first | separates selector and text pattern
  const sel = cut < 0 ? spec : spec.slice(0, cut), re = cut < 0 ? '' : spec.slice(cut + 1);
  const rx = re ? new RegExp(re, 'i') : null;
  return [...root.querySelectorAll(sel)].filter(el => !el.matches(TOGGLES) && (!rx || rx.test(el.textContent.replace(/[↓＋+→∑]/g, '').trim())));
}

/** Choose the main button among visible candidates: first enabled, else first. Exported for tests. */
export function chooseMain(lists) {
  const all = lists.flat();
  return all.find(el => !el.disabled) || all[0] || null;
}

const setClass = (el, cls, on) => { if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on); };

function apply(content, pageId) {
  const spec = MAIN_ACTIONS[pageId];
  const main = spec ? chooseMain(spec.pick.map(s => findCandidates(content, s).filter(visible))) : null;
  content.querySelectorAll('.pk-main').forEach(el => { if (el !== main) { setClass(el, 'pk-main', false); if (el.dataset.pkWhy) { el.removeAttribute('title'); delete el.dataset.pkWhy; } } });
  if (main) {
    setClass(main, 'pk-main', true);
    setClass(main, 'pk-demoted', false);
    // a disabled main button explains itself (only if the tool gave it no tooltip of its own)
    if (main.disabled && spec.why && (!main.title || main.dataset.pkWhy)) { if (main.title !== spec.why) { main.title = spec.why; main.dataset.pkWhy = '1'; } }
    else if (!main.disabled && main.dataset.pkWhy) { main.removeAttribute('title'); delete main.dataset.pkWhy; }
  }
  content.querySelectorAll(FILLED).forEach(el => {
    if (el === main) return;
    const toggle = el.matches(TOGGLES);
    setClass(el, 'pk-toggle-on', toggle && el.classList.contains('btn-primary'));
    setClass(el, 'pk-demoted', !toggle);
  });
  // toggles that are off lose their tint
  content.querySelectorAll(`.pk-toggle-on:not(.btn-primary)`).forEach(el => setClass(el, 'pk-toggle-on', false));
  content.querySelectorAll('button').forEach(el => {
    if (el === main || el.closest('.vesta-dock, .pk-panel-chrome, .pk-reset-dialog')) return;
    setClass(el, 'pk-quiet-danger', DANGER.test(el.textContent));
  });
}

/** Watch a tool's page and keep its buttons styled as above. Returns { dispose }. */
export function watchMainAction(content, pageId) {
  if (!content) return { dispose() {} };
  let queued = false, disposed = false;
  const run = () => { queued = false; if (!disposed) apply(content, pageId); };
  const schedule = () => { if (!queued) { queued = true; setTimeout(run, 30); } };   // a timer, not rAF: rAF pauses in background tabs
  const mo = new MutationObserver(schedule);
  mo.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'style', 'class'] });
  schedule();
  return { dispose() { disposed = true; mo.disconnect(); } };
}
