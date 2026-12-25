// ─────────────────────────────────────────────────────────────────────────────
// Undo/redo and project files shared by the tools.
//
//   UndoStack   snapshots of a tool's state (JSON text), undo/redo with Ctrl/⌘+Z,
//               Ctrl/⌘+Shift+Z or Ctrl/⌘+Y, and ↶ ↷ buttons.
//   Projects    one JSON file per tool: { format: 'padarthkhoj-project', tool, version, saved, data }.
//               A project from another tool is refused with a message naming the right tool.
// ─────────────────────────────────────────────────────────────────────────────

export class UndoStack {
  /**
   * @param capture  () => state object (anything JSON can hold)
   * @param restore  (state) => void — put the tool back into that state
   * @param onChange () => void — called when canUndo / canRedo may have changed
   */
  constructor({ capture, restore, onChange = () => {}, limit = 100 }) {
    Object.assign(this, { capture, restore, onChange, limit });
    this.list = []; this.index = -1; this.restoring = false; this._timer = null;
  }
  /** Start a fresh history from the current state (after loading a file). */
  reset() { clearTimeout(this._timer); this.list = [JSON.stringify(this.capture())]; this.index = 0; this.onChange(); }
  /** Record the current state now, if it differs from the last one. */
  record() {
    clearTimeout(this._timer); this._timer = null;
    if (this.restoring) return;
    const snap = JSON.stringify(this.capture());
    if (this.index >= 0 && this.list[this.index] === snap) return;
    this.list.splice(this.index + 1); this.list.push(snap);
    if (this.list.length > this.limit) this.list.shift();
    this.index = this.list.length - 1;
    this.onChange();
  }
  /** Record after a pause (typing, dragging), so one gesture is one undo step. */
  recordSoon(ms = 400) { if (this.restoring) return; clearTimeout(this._timer); this._timer = setTimeout(() => this.record(), ms); }
  get canUndo() { return this.index > 0; }
  get canRedo() { return this.index < this.list.length - 1; }
  step(delta) {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; this.record(); }   // a pending change is a step of its own
    const target = this.index + delta;
    if (target < 0 || target >= this.list.length) return false;
    this.index = target;
    this.restoring = true;
    try {
      this.restore(JSON.parse(this.list[target]));
      // Store the state as the tool now captures it (same content, maybe other key order), so a redraw after
      // the restore does not look like a new change and cut off the redo steps.
      try { this.list[target] = JSON.stringify(this.capture()); } catch { /* keep the old snapshot */ }
    } finally { this.restoring = false; }
    this.onChange();
    return true;
  }
  undo() { return this.step(-1); }
  redo() { return this.step(1); }
}

/** ↶ Undo / ↷ Redo buttons. Returns { el, update }. `className` adds the host tool's button class. */
export function undoButtons(stack, { className = '' } = {}) {
  const el = document.createElement('span');
  el.className = 'pk-undo';
  el.innerHTML = `<button type="button" class="pk-undo-btn ${className}" data-undo title="Undo (Ctrl/⌘+Z)" aria-label="Undo" disabled>↶<span> Undo</span></button>`
    + `<button type="button" class="pk-undo-btn ${className}" data-redo title="Redo (Ctrl/⌘+Shift+Z)" aria-label="Redo" disabled>↷<span> Redo</span></button>`;
  el.querySelector('[data-undo]').addEventListener('click', () => stack.undo());
  el.querySelector('[data-redo]').addEventListener('click', () => stack.redo());
  const update = () => { el.querySelector('[data-undo]').disabled = !stack.canUndo; el.querySelector('[data-redo]').disabled = !stack.canRedo; };
  return { el, update };
}

/**
 * Ctrl/⌘+Z, Ctrl/⌘+Shift+Z and Ctrl/⌘+Y while `container` is on the page. Typing fields keep their own undo.
 * Returns a function that removes the listener.
 */
export function bindUndoKeys(container, stack) {
  const onKey = e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !container.isConnected) return;
    if (e.target.closest?.('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]), textarea, select, [contenteditable="true"]')) return;
    if (document.querySelector('.pk-saveas, .fep-bld')) return;                      // a dialog is open
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) { e.preventDefault(); stack.undo(); }
    else if ((key === 'z' && e.shiftKey) || key === 'y') { e.preventDefault(); stack.redo(); }
  };
  document.addEventListener('keydown', onKey);
  return () => document.removeEventListener('keydown', onKey);
}

// ── Project files ────────────────────────────────────────────────────────────

export const PROJECT_FORMAT = 'padarthkhoj-project';
export const PROJECT_TOOLS = {
  'intermediate-maker': { name: 'Intermediate Maker', ext: '.pkintermediates.json' },
  'custom-pathway': { name: 'Custom Pathway Designer', ext: '.pkpathway.json' },
  'dos-plotter': { name: 'DOS Plotter', ext: '.pkdos.json' },
  'xrd': { name: 'Powder XRD Simulator', ext: '.pkxrd.json' },
  'variants': { name: 'Multi-structure generator', ext: '.pkvariants.json' },
  'structure-builder': { name: 'Surface & Molecule Builder', ext: '.pkbuilder.json' },
  'pdos-analysis': { name: 'PDOS Analyzer', ext: '.pkpdos.json' },
};

/** Project file text for a tool. */
export function buildProject(tool, data, version = 1) {
  if (!PROJECT_TOOLS[tool]) throw new Error(`Unknown tool “${tool}”.`);
  return JSON.stringify({ format: PROJECT_FORMAT, tool, toolName: PROJECT_TOOLS[tool].name, version, saved: new Date().toISOString(), data }, null, 1);
}

/** Which tool a JSON file belongs to (also the older project formats), or null. */
export function projectOwner(obj) {
  if (obj?.format === PROJECT_FORMAT) return PROJECT_TOOLS[obj.tool]?.name || obj.toolName || 'another tool';
  if (obj?.format === 'padarthkhoj-gallery-session') return 'Structure Gallery';
  if (obj?.app === 'padarthkhoj-free-energy') return 'Free Energy Diagram Studio';
  if (obj?.format === 'padarthkhoj-image-studio' || obj?.format === 'padarthkhoj-image-template') return 'Structure Image Studio';
  return null;
}

/** Read a project file (text) for `tool`. Returns { data, version }. Throws readable errors. */
export function parseProject(text, tool) {
  let obj;
  try { obj = JSON.parse(text); } catch { throw new Error('This file is not a project file (not valid JSON).'); }
  if (obj?.format === PROJECT_FORMAT && obj.tool === tool) {
    if (!obj.data || typeof obj.data !== 'object') throw new Error('This project file is empty or damaged.');
    return { data: obj.data, version: obj.version || 1 };
  }
  const owner = projectOwner(obj);
  if (owner) throw new Error(`This is a ${owner} project. Open it in ${owner}.`);
  throw new Error(`This is not a ${PROJECT_TOOLS[tool].name} project file.`);
}

/** Download a project file. `base` is the file name without extension. */
export function downloadProject(tool, data, base = 'project') {
  const name = `${String(base || 'project').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'project'}${PROJECT_TOOLS[tool].ext}`;
  const url = URL.createObjectURL(new Blob([buildProject(tool, data)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/** Save / Open project buttons. `onSave()` and `onOpen(text, file)` are called by them. Returns the element. */
export function projectButtons({ onSave, onOpen, className = '' }) {
  const el = document.createElement('span');
  el.className = 'pk-proj';
  el.innerHTML = `<button type="button" class="pk-undo-btn ${className}" data-proj-save title="Save everything on this page as a project file">⤓<span> Save project</span></button>`
    + `<label class="pk-undo-btn ${className}" title="Open a saved project file">⤒<span> Open project</span><input type="file" accept=".json,application/json" data-proj-open hidden></label>`;
  el.querySelector('[data-proj-save]').addEventListener('click', () => onSave());
  el.querySelector('[data-proj-open]').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await onOpen(await f.text(), f); });
  return el;
}
