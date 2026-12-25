// ─────────────────────────────────────────────────────────────────────────────
// Where the 3D toolbar sits (snapped to an edge or floating) and how wide a tool's
// settings panel is, plus remembering both per tool. Pure functions (and a guarded
// localStorage), so they are unit-tested without a browser.
// ─────────────────────────────────────────────────────────────────────────────

export const DOCK_SIDES = Object.freeze(['left', 'right', 'top', 'bottom', 'float']);

/**
 * The edge a dropped toolbar snaps to: the nearest edge within `threshold` px, otherwise 'float'.
 * rect: the toolbar's box { x, y, w, h } inside a view of size { width, height }.
 */
export function snapSide(rect, view, threshold = 40) {
  const gaps = [['left', rect.x], ['right', view.width - (rect.x + rect.w)], ['top', rect.y], ['bottom', view.height - (rect.y + rect.h)]];
  const [side, gap] = gaps.reduce((best, g) => (g[1] < best[1] ? g : best));
  return gap <= threshold ? side : 'float';
}

/** Keep a box of size w × h inside the view, `margin` px from the edges. */
export function clampInside(x, y, w, h, view, margin = 8) {
  return {
    x: Math.round(Math.max(margin, Math.min(view.width - w - margin, x))),
    y: Math.round(Math.max(margin, Math.min(view.height - h - margin, y))),
  };
}

/** A panel width within its limits: at least `min`, at most `maxShare` of the page and the page minus `keep` px for the view. */
export function clampPanelWidth(width, { min = 260, maxShare = 0.6, pageWidth = 1400, keep = 320 } = {}) {
  const max = Math.max(min, Math.min(pageWidth * maxShare, pageWidth - keep));
  return Math.round(Math.max(min, Math.min(max, Number(width) || min)));
}

/** Remembered UI state: { ...defaults, ...saved } (only keys the defaults know, of the same type). */
export function loadUiState(key, defaults, storage = safeStorage()) {
  let saved;
  try { saved = JSON.parse(storage?.getItem(key) || 'null'); } catch { saved = null; }
  const out = { ...defaults };
  if (saved && typeof saved === 'object') for (const k of Object.keys(defaults)) if (saved[k] !== undefined && (defaults[k] === null || typeof saved[k] === typeof defaults[k])) out[k] = saved[k];
  return out;
}
export function saveUiState(key, state, storage = safeStorage()) { try { storage?.setItem(key, JSON.stringify(state)); } catch { /* storage full or blocked: nothing to remember */ } }
function safeStorage() { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } }

/** The name the page's UI state is remembered under. */
export const uiKey = (what, page) => `pk-ui:${what}:${page || 'default'}`;
