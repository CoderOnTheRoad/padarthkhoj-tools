// ─────────────────────────────────────────────────────────────────────────────
// One toolbar for every 3D viewer, at the top of the left dock, in the same order, with the
// same icons and labels everywhere:
//
//   (Edit)   only in result viewers such as Bader: unlocks Delete for this view.
//   Select   click atoms; Shift/Ctrl-click adds or removes; Shift-drag draws a box. Clicking Select
//            again opens All · None · Invert · by element.
//   Move     drag a selected atom to move the whole selection, or type an exact shift in Å.
//   Delete   delete the selected atoms.
//   Element  change the element of the selected atoms.
//   Freeze   fix or free the selected atoms (if_pos / selective dynamics).
//   Measure  the measure & scale menu (viewTools.js) goes in its slot.
//   Undo · Redo   the tool's own history.
//   View     dragging only turns the view; clicks do not change the selection.
//   Lock     the view stops turning and panning: a plain drag draws a selection box (zoom still works).
//
// Viewers that edit in place (Builder, Structure-to-QE) pass hooks. In the others (Intermediate Maker,
// Custom Pathway Designer, Gallery, …) Move, Delete, Element and Freeze open the structure in the Builder.
// A tool the viewer cannot do stays in its place, greyed out, with a tooltip that says why.
// ─────────────────────────────────────────────────────────────────────────────

import { modelFromCifData, writeStructure } from './structureFormats.js';
import {
  AXIS_COLOURS, alignTo, axisEnds, axisFromEnds, axisFromPlane, axisFromPoints, builtInAxes, centroid, flip, moveAlong, parsePoint, resolveAxis, rotateAbout, translate,
} from './transformTools.js';
import { helpButton } from './uiKit.js';

/** Small text that follows the mouse while dragging atoms (Å moved, ° turned). */
export function createDragReadout(host) {
  const el = document.createElement('div'); el.className = 'pk-drag-readout'; el.hidden = true; host.appendChild(el);
  return {
    show(clientX, clientY, text) { const r = host.getBoundingClientRect(); el.textContent = text; el.style.left = `${clientX - r.left + 14}px`; el.style.top = `${clientY - r.top + 12}px`; el.hidden = false; },
    hide() { el.hidden = true; },
    remove() { el.remove(); },
  };
}

const MOVE_HELP = `<p><b>Translate</b>: drag a selected atom to move the selection in the screen plane; nudge it up, down, left or right on the screen with the ▲ ▼ ◀ ▶ buttons or the arrow keys, by the step (Shift: 10 steps); or type Δx, Δy, Δz.</p>
<p><b>Rotate</b>: drag a selected atom to turn the selection about its own centre, or type an angle about x, y or z.</p>
<p><b>Axis</b>: choose an axis (x, y, z, the cell vectors a, b, c, or your own) and drag left/right to turn the selection about it, or type an angle. Your own axes pass through their own point; x, y, z, a, b, c pass through the centre of the selection.</p>
<ul><li><b>✎ Draw</b>: drag across the structure to draw an axis in 3D. Each end sits at the depth of the atom under it and snaps to atoms, bond midpoints and cell corners (hold Alt to place it freely); Shift keeps it along x, y, z, a, b or c. Then drag its two round handles to adjust it — turn the view and drag again to move an end in depth — or type the end points.</li>
<li><b>+ Toward me</b>: an axis along your line of sight through the centre of the selection. <b>+ Two atoms</b>, <b>+ Plane normal</b> (three atoms) and <b>+ Type points</b> make axes from atoms or numbers.</li>
<li><b>Move along</b>: shift the selection along the axis.</li>
<li><b>Flip</b>: <i>180° turn</i> about the axis; <i>Mirror ∥</i> in the plane that holds the axis and faces you; <i>Mirror ⟂</i> in the plane perpendicular to the axis. Mirrors change left- into right-handed.</li>
<li><b>Align a bond</b>: click two atoms; the selection turns about the first so that bond points along the axis.</li></ul>
<p>Shift-drag snaps to the step. Every drag or Apply is one undo step; Esc cancels a drag.</p>`;

const svg = body => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
export const RAIL_ICONS = {
  select: svg('<path d="M6 3.5l12.5 8-5.6 1.3 3.1 6.1-2.3 1.2-3.1-6.1L6.5 18z" stroke-width="1.2" stroke-linejoin="round"/>'),
  move: svg('<path d="M12 4.5v15M4.5 12h15" fill="none" stroke-width="1.7" stroke-linecap="round"/><path d="M12 2l3 3.4H9zM12 22l-3-3.4h6zM2 12l3.4-3v6zM22 12l-3.4 3V9z"/>'),
  delete: svg('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.8 7l.9 13h8.6l.9-13M10 10.5v6.5M14 10.5v6.5" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'),
  element: svg('<path d="M9 3.5h6M10 3.5v6.2L4.8 18.4A1.4 1.4 0 0 0 6 20.5h12a1.4 1.4 0 0 0 1.2-2.1L14 9.7V3.5" fill="none" stroke-width="1.7" stroke-linejoin="round"/><path d="M7.2 15h9.6l1.6 3.6H5.6z"/>'),
  freeze: svg('<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.6 4.4L12 6.6l2.4-2.2M9.6 19.6l2.4-2.2 2.4 2.2" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'),
  undo: svg('<path d="M9 14L4 9l5-5" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-3" fill="none" stroke-width="1.9" stroke-linecap="round"/>'),
  redo: svg('<path d="M15 14l5-5-5-5" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M19.5 9H10a5.5 5.5 0 0 0 0 11h3" fill="none" stroke-width="1.9" stroke-linecap="round"/>'),
  view: svg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="none" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.1"/>'),
  lock: svg('<rect x="5" y="10.5" width="14" height="10" rx="2" fill="none" stroke-width="1.7"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" fill="none" stroke-width="1.7"/><circle cx="12" cy="15.5" r="1.5"/>'),
  edit: svg('<path d="M4 20l1-4.5L15.5 5a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L8.5 19z" fill="none" stroke-width="1.7" stroke-linejoin="round"/><path d="M13.5 7l3.5 3.5" fill="none" stroke-width="1.7"/>'),
};
export const RAIL_TOOLS = ['select', 'move', 'delete', 'element', 'freeze', 'measure', 'undo', 'redo', 'view', 'lock'];
export const RAIL_LABELS = { edit: 'Edit', select: 'Select', move: 'Move', delete: 'Delete', element: 'Element', freeze: 'Freeze', measure: 'Measure', undo: 'Undo', redo: 'Redo', view: 'View', lock: 'Lock' };
export const RAIL_MODES = ['select', 'move', 'view'];
export const EDIT_TOOLS = ['move', 'delete', 'element', 'freeze'];

/**
 * What each button shows for a given state (pure, so it can be tested without a browser).
 * edit: 'inplace' (the viewer edits atoms itself), 'builder' (editing tools open the Builder) or
 *       'locked' (a result viewer whose Edit switch is off).
 * caps: which editing tools work in place ({ move, delete, element, freeze }); default move + delete.
 */
export function railStates({ mode = 'select', edit = 'builder', hasStructure = false, selected = 0, canUndo = false, canRedo = false, caps = null, locked = false, editSwitch = null, multi = true }) {
  const inPlace = edit === 'inplace', s = selected === 1 ? '' : 's', can = { move: true, delete: true, element: false, freeze: false, ...(caps || {}) };
  const sel = selected ? `the ${selected} selected atom${s}` : '';
  const tool = (name, verb, needsSelection = true) => {
    if (edit === 'builder') {
      // the same rule as in the Builder: tools that act on atoms wait for a selection
      if (needsSelection && !selected) return { pressed: false, disabled: true, handoff: true, title: `${verb} in the Builder ↗ — select atoms first` };
      return { pressed: false, disabled: !hasStructure, handoff: true, title: `${verb} in the Builder ↗ — opens this structure there${sel ? `, with ${sel}` : ''}` };
    }
    if (edit === 'locked') return { pressed: false, disabled: true, handoff: false, title: `${verb} — turn on Edit first` };
    if (!can[name]) return { pressed: false, disabled: true, handoff: false, title: `${verb} — not available in this viewer` };
    return { pressed: false, disabled: !hasStructure || (needsSelection && !selected), handoff: false, title: needsSelection && !selected ? `${verb} — select atoms first` : `${verb} ${sel}`.trim() };
  };
  const move = tool('move', 'Move', false);
  move.pressed = inPlace && can.move && mode === 'move';
  if (inPlace && can.move) move.title = 'Move — drag a selected atom to move the selection, or type an exact shift';
  const del = tool('delete', 'Delete');
  if (inPlace && can.delete && selected) del.title = `Delete ${sel} (Del)`;
  return {
    edit: editSwitch ? { pressed: Boolean(editSwitch.on), disabled: !hasStructure, title: editSwitch.on ? 'Edit is on — select and delete atoms in this view. Click to turn it off' : 'Edit — unlock this view to select and delete atoms' } : null,
    select: { pressed: mode === 'select', disabled: !hasStructure || edit === 'locked', title: edit === 'locked' ? 'Select — turn on Edit first' : multi ? 'Select — click atoms; Shift/Ctrl-click adds or removes; Shift-drag draws a box. Click again for All, None, Invert and By element' : 'Select — click an atom' },
    move, delete: del,
    element: tool('element', 'Change element'),
    freeze: tool('freeze', 'Freeze or free'),
    undo: { pressed: false, disabled: !canUndo, title: canUndo ? 'Undo (Ctrl/⌘+Z)' : 'Nothing to undo' },
    redo: { pressed: false, disabled: !canRedo, title: canRedo ? 'Redo (Ctrl/⌘+Shift+Z)' : 'Nothing to redo' },
    view: { pressed: mode === 'view', disabled: !hasStructure, title: 'View — drag to turn the structure; clicks do not change the selection' },
    lock: { pressed: Boolean(locked), disabled: !hasStructure, title: locked ? 'View locked — a drag draws a selection box; click to unlock turning and panning' : 'Lock the view — stop turning and panning, so a drag draws a selection box' },
    shift: { disabled: !(inPlace && can.move) || !selected, text: selected ? `${selected} atom${s} selected` : 'Select the atoms to move first.' },
    handoff: edit === 'builder',
  };
}

/** Indices not in `selected` (0 … n−1). */
export function invertIndices(n, selected) { const s = new Set(selected); return Array.from({ length: n }, (_, i) => i).filter(i => !s.has(i)); }

/** Indices of atoms of element `el`: replace the selection, add to it, or remove from it. */
export function indicesOfElement(elements, el, current = [], how = 'replace') {
  const of = elements.map((e, i) => (e === el ? i : -1)).filter(i => i >= 0);
  if (how === 'add') return [...new Set([...current, ...of])];
  if (how === 'remove') { const drop = new Set(of); return current.filter(i => !drop.has(i)); }
  return of;
}

/** Normalise a typed element symbol ('fe' → 'Fe'); null when it is not an element of `known`. */
export function normaliseElement(text, known) {
  const t = String(text ?? '').trim(); if (!t) return null;
  const sym = t[0].toUpperCase() + t.slice(1).toLowerCase();
  return known(sym) ? sym : null;
}

/** [dx, dy, dz] from three input values; null when every value is zero or one is not a number. */
export function parseShift(values) {
  const v = [0, 1, 2].map(k => { const t = String(values?.[k] ?? '').trim(); return t === '' ? 0 : Number(t); });
  if (v.some(x => !Number.isFinite(x)) || v.every(x => x === 0)) return null;
  return v;
}

/** New Cartesian positions [[index, [x, y, z]], …] of `indices` shifted by v (Å). */
export function shiftPositions(atoms, indices, v) {
  return [...new Set(indices)].filter(i => atoms[i]).map(i => [i, [atoms[i].x + v[0], atoms[i].y + v[1], atoms[i].z + v[2]]]);
}

/** CIF text and file name of a viewer structure ({ mat, atoms: [{ el, x, y, z }], name }) for the Builder. */
export function builderPayload(source) {
  if (!source?.atoms?.length) return null;
  const base = String(source.name || 'structure').replace(/\.[A-Za-z0-9]{1,8}$/, '') || 'structure';
  const model = modelFromCifData({ mat: source.mat || null, atoms: source.atoms.map(a => ({ el: a.el, x: a.x, y: a.y, z: a.z })) }, { title: base });
  return { text: writeStructure(model, 'cif').text, name: `${base}.cif` };
}

/** Send a structure to the Builder (main.js opens it there). */
export function openInBuilder(source, selection = []) {
  const payload = builderPayload(source);
  const detail = payload ? { ...payload, selection: [...new Set(selection)].filter(i => Number.isInteger(i) && i >= 0 && i < source.atoms.length) } : null;
  if (detail) window.dispatchEvent(new CustomEvent('pk-open-builder', { detail }));
  return Boolean(detail);
}

/**
 * adapter: { edit() → 'inplace' | 'builder' | 'locked', caps?() → { move, delete, element, freeze }, hasStructure(),
 *   selection() → indices, setSelection?(indices), elements?() → element symbol of every atom index, multi?() → bool,
 *   mode(), setMode(mode), canUndo(), undo(), canRedo?(), redo?(), remove(), shift([dx, dy, dz]),
 *   changeElement?(symbol), freeze?(on), knownElement?(symbol) → bool, locked?(), setLocked?(on),
 *   editSwitch?() → { on } | null, setEdit?(on), source() → viewer structure for the Builder }
 * Returns { el, measureSlot, update(), close() }.
 */
export function createToolRail(adapter) {
  const el = document.createElement('div');
  el.className = 'pk-rail';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Tools');
  const btn = (tool, extra = '') => `<button type="button" data-rail="${tool}" aria-label="${RAIL_LABELS[tool]}" ${extra}>${RAIL_ICONS[tool]}<span class="pk-btn-label">${RAIL_LABELS[tool]}</span><i class="pk-rail-out" aria-hidden="true">↗</i></button>`;
  const flyout = (tool, title, body) => `<div class="vesta-item pk-rail-${tool}" data-vesta-item="rail-${tool}">${btn(tool, 'aria-haspopup="true" aria-expanded="false"')}
      <div class="vesta-flyout pk-rail-fly" role="dialog" aria-label="${title}"><div class="vesta-flyout-title">${title}</div>${body}</div></div>`;
  el.innerHTML = `${btn('edit')}
    ${flyout('select', 'Select atoms', `<p class="pk-shift-hint">Click an atom; Shift- or Ctrl-click adds or removes. Shift-drag draws a box (Ctrl-drag removes). With <b>Lock</b> on, a plain drag draws a box.</p>
      <div class="vesta-row"><button type="button" class="vesta-text-btn" data-sel="all">All</button><button type="button" class="vesta-text-btn" data-sel="none">None</button><button type="button" class="vesta-text-btn" data-sel="invert">Invert</button></div>
      <div class="vesta-sub-title pk-sel-el-title">By element <small>(Shift adds)</small></div><div class="pk-sel-elements"></div><small class="pk-shift-sel pk-sel-count"></small>`)}
    ${flyout('move', 'Move selected atoms', `<div class="pk-mtabs" role="tablist"><button type="button" data-mtab="translate">Translate</button><button type="button" data-mtab="rotate">Rotate</button><button type="button" data-mtab="axis">Axis</button><span class="pk-mhelp"></span></div>
      <div data-mpanel="translate"><p class="pk-shift-hint">Drag a selected atom, or nudge it on the screen with the buttons or the arrow keys (Shift: ×10).</p>
        <div class="pk-nudge" role="group" aria-label="Nudge the selection on the screen">
          <button type="button" class="vesta-text-btn" data-nudge="up" title="Move up on the screen by the step (Shift: ×10)" aria-label="Up">▲</button>
          <button type="button" class="vesta-text-btn" data-nudge="left" title="Move left on the screen by the step (Shift: ×10)" aria-label="Left">◀</button>
          <span class="pk-nudge-step" aria-hidden="true"></span>
          <button type="button" class="vesta-text-btn" data-nudge="right" title="Move right on the screen by the step (Shift: ×10)" aria-label="Right">▶</button>
          <button type="button" class="vesta-text-btn" data-nudge="down" title="Move down on the screen by the step (Shift: ×10)" aria-label="Down">▼</button>
        </div>
        <div class="pk-shift-grid">${['dx', 'dy', 'dz'].map((n, k) => `<label>${n} (Å)<input type="number" step="0.1" value="0" data-shift="${k}"></label>`).join('')}</div>
        <div class="vesta-row"><label class="pk-inline">Step <input type="number" min="0.001" step="0.05" data-mset="transStep"> Å</label><button type="button" class="vesta-text-btn" data-shift-apply>Shift</button></div></div>
      <div data-mpanel="rotate" hidden><p class="pk-shift-hint">Drag a selected atom to turn the selection about its centre.</p>
        <div class="vesta-row"><label class="pk-inline">About <select data-mset="rotateAbout"><option>x</option><option>y</option><option>z</option></select></label><label class="pk-inline"><input type="number" step="any" value="90" data-rot-angle> °</label><button type="button" class="vesta-text-btn" data-rot-apply>Rotate</button></div>
        <div class="vesta-row"><label class="pk-inline">Step <input type="number" min="0.1" step="any" data-mset="angleStep"> ° <small>(Shift-drag snaps)</small></label></div></div>
      <div data-mpanel="axis" hidden>
        <div class="vesta-row"><label class="pk-inline pk-grow">Axis <select data-axis-select></select></label></div>
        <div class="vesta-row pk-wrap"><button type="button" class="vesta-text-btn pk-draw-btn" data-new-axis="draw" title="Drag across the structure to draw an axis in 3D. Ends snap to atoms, bond midpoints and cell corners (Alt: free); Shift locks it to x, y, z, a, b or c">✎ Draw</button><button type="button" class="vesta-text-btn" data-new-axis="toward" title="An axis pointing at you along the current view, through the centre of the selection">+ Toward me</button><button type="button" class="vesta-text-btn" data-new-axis="points" title="Click two atoms, or the two ends of a bond">+ Two atoms</button><button type="button" class="vesta-text-btn" data-new-axis="plane" title="Click three atoms: the axis is the normal of their plane, through their centre">+ Plane normal</button><button type="button" class="vesta-text-btn" data-new-axis="typed" title="Type two points in Å">+ Type points</button></div>
        <div class="pk-typed" hidden><div class="vesta-row"><input type="text" placeholder="from: x y z" data-typed="0"><input type="text" placeholder="to: x y z" data-typed="1"><button type="button" class="vesta-text-btn" data-typed-add>Add</button></div></div>
        <div class="pk-axes-list"></div>
        <div class="pk-axis-ends" hidden><div class="vesta-row"><label class="pk-inline pk-grow">From <input type="text" data-axis-end="0" aria-label="First end x y z (Å)"></label></div><div class="vesta-row"><label class="pk-inline pk-grow">To <input type="text" data-axis-end="1" aria-label="Second end x y z (Å)"></label></div><small class="pk-shift-hint">Drag the round handles in the view to move an end; turn the view and drag again to move it in depth.</small></div>
        <p class="pk-shift-hint">Drag a selected atom left/right to turn about the axis.</p>
        <div class="vesta-row pk-wrap"><label class="pk-inline"><input type="number" step="any" value="90" data-ax-angle> °</label><button type="button" class="vesta-text-btn" data-ax-rotate>Rotate</button><button type="button" class="vesta-text-btn" data-ax-quick="90">90°</button><button type="button" class="vesta-text-btn" data-ax-quick="180">180°</button><button type="button" class="vesta-text-btn" data-ax-quick="-90">−90°</button></div>
        <div class="vesta-row"><label class="pk-inline"><input type="number" step="any" value="1" data-ax-dist> Å</label><button type="button" class="vesta-text-btn" data-ax-along>Move along</button></div>
        <div class="vesta-row pk-wrap"><span class="pk-inline">Flip</span><button type="button" class="vesta-text-btn" data-ax-flip="turn" title="Turn 180° about the axis">180° turn</button><button type="button" class="vesta-text-btn" data-ax-flip="mirror" title="Mirror in the plane that holds the axis and faces you">Mirror ∥</button><button type="button" class="vesta-text-btn" data-ax-flip="perp" title="Mirror in the plane perpendicular to the axis">Mirror ⟂</button></div>
        <div class="vesta-row"><button type="button" class="vesta-text-btn" data-ax-align title="Click two atoms: the selection turns so that bond points along the axis">Align a bond with the axis…</button></div></div>
      <div class="vesta-row"><small class="pk-shift-sel pk-move-sel"></small></div>
      <small class="pk-shift-status pk-move-status" aria-live="polite"></small>`)}
    ${btn('delete')}
    ${flyout('element', 'Change element', `<p class="pk-shift-hint">New element for the selected atoms:</p>
        <div class="vesta-row"><input type="text" maxlength="3" placeholder="e.g. Fe" data-el-input aria-label="Element symbol"><button type="button" class="vesta-text-btn" data-el-apply>Apply</button></div>
        <small class="pk-shift-status pk-el-status" aria-live="polite"></small>`)}
    ${flyout('freeze', 'Freeze atoms', `<p class="pk-shift-hint">Frozen atoms keep their positions in a relaxation (if_pos = 0 in pw.x, F F F in POSCAR).</p>
        <div class="vesta-row"><button type="button" class="vesta-text-btn" data-freeze="1">❄︎ Freeze</button><button type="button" class="vesta-text-btn" data-freeze="0">Free</button></div>
        <small class="pk-shift-status pk-fz-status" aria-live="polite"></small>`)}
    <div class="vesta-sep pk-rail-sep" aria-hidden="true"></div><span data-rail-slot="measure" hidden></span>${btn('undo')}${btn('redo')}<div class="vesta-sep pk-rail-sep" aria-hidden="true"></div>${btn('view')}${btn('lock')}`;
  const q = s => el.querySelector(s);
  const items = Object.fromEntries(['select', 'move', 'element', 'freeze'].map(t => [t, q(`.pk-rail-${t}`)]));
  let key = '';

  const close = () => Object.entries(items).forEach(([t, item]) => { item.classList.remove('open'); q(`[data-rail="${t}"]`).setAttribute('aria-expanded', 'false'); });
  const open = tool => {
    el.closest('.vesta-dock')?.querySelectorAll('.vesta-item.open').forEach(item => { if (item !== items[tool]) { item.classList.remove('open'); item.querySelector('[data-vesta-menu],[data-rail]')?.setAttribute('aria-expanded', 'false'); } });
    items[tool].classList.add('open'); q(`[data-rail="${tool}"]`).setAttribute('aria-expanded', 'true');
    if (tool === 'select') renderElements();
    if (tool === 'element') setTimeout(() => q('[data-el-input]')?.focus(), 0);
    if (tool === 'move') syncMoveInputs();
  };
  const toggle = tool => (items[tool].classList.contains('open') ? close() : open(tool));
  const handoff = () => adapter.edit() === 'builder';
  const toBuilder = () => openInBuilder(adapter.source(), adapter.selection?.() || []);
  const setSel = indices => { adapter.setSelection?.(indices); update(true); renderElements(); };

  function renderElements() {
    const host = q('.pk-sel-elements'); const elements = adapter.elements?.() || [];
    const counts = new Map(); elements.forEach(e => { if (e) counts.set(e, (counts.get(e) || 0) + 1); });
    const html = [...counts].map(([e, n]) => `<button type="button" class="vesta-text-btn pk-el-chip" data-sel-el="${e}" title="Select every ${e} atom (Shift: add, Ctrl: remove)">${e} <small>${n}</small></button>`).join('');
    if (host.innerHTML !== html) host.innerHTML = html;
    q('.pk-sel-el-title').hidden = !counts.size;
    const n = adapter.selection().length; q('.pk-sel-count').textContent = `${n} of ${elements.length || '—'} atom${elements.length === 1 ? '' : 's'} selected`;
  }

  // ── Move: Translate · Rotate · Axis ──
  const ms = () => adapter.moveState?.() || null;
  const status = (text, error = false) => { const st = q('.pk-move-status'); st.textContent = text; st.classList.toggle('error', error); };
  const selected = () => adapter.selection();
  const commit = (moved, text) => { if (!moved?.length) return; adapter.moveTo ? adapter.moveTo(moved) : adapter.shift?.(null, moved); status(text); update(true); };
  const guard = fn => { try { fn(); } catch (err) { status(err.message, true); } };
  const needSel = () => { if (!selected().length) throw new Error('Select the atoms to move first.'); };
  const axisNow = () => resolveAxis(ms().axisId, ms(), adapter.cell?.() || null, adapter.positions(), selected());
  function setTab(tab) {
    const st = ms(); if (st) st.mode = tab;
    el.querySelectorAll('[data-mtab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.mtab === tab)));
    el.querySelectorAll('[data-mpanel]').forEach(p => { p.hidden = p.dataset.mpanel !== tab; });
    if (tab === 'axis') renderAxes();
    adapter.redrawAxes?.();
  }
  function syncMoveInputs() {
    const st = ms(); if (!st) return;
    el.querySelectorAll('[data-mset]').forEach(inp => { if (document.activeElement !== inp) inp.value = st[inp.dataset.mset]; });
    q('.pk-nudge-step').textContent = `${st.transStep} Å`;
    setTab(st.mode);
  }
  function renderAxes() {
    const st = ms(); if (!st) return;
    const sel = q('[data-axis-select]'); const builtIn = builtInAxes(adapter.cell?.() || null);
    sel.innerHTML = `<optgroup label="Built in">${builtIn.map(a => `<option value="${a.id}">${a.name}</option>`).join('')}</optgroup>${st.axes.length ? `<optgroup label="Your axes">${st.axes.map(a => `<option value="${a.id}">${escapeText(a.name)}</option>`).join('')}</optgroup>` : ''}`;
    if (![...builtIn, ...st.axes].some(a => a.id === st.axisId)) st.axisId = 'z';
    sel.value = st.axisId;
    const active = st.axes.find(a => a.id === st.axisId), endsBox = q('.pk-axis-ends');
    endsBox.hidden = !active;
    if (active) axisEnds(active, 4).forEach((p, k) => { const inp = q(`[data-axis-end="${k}"]`); if (document.activeElement !== inp) inp.value = p.map(v => (+v.toFixed(3)).toString()).join(' '); });
    q('.pk-axes-list').innerHTML = st.axes.map(a => `<div class="pk-axis-row" data-axis-row="${a.id}"><i style="background:${a.colour}"></i><input type="text" value="${escapeText(a.name)}" data-axis-name aria-label="Axis name"><label title="Show in the view"><input type="checkbox" data-axis-show ${a.visible !== false ? 'checked' : ''}>show</label><button type="button" class="vesta-text-btn vesta-icon-btn" data-axis-rev title="Reverse the direction">⇄</button><button type="button" class="vesta-text-btn vesta-icon-btn" data-axis-del title="Delete this axis">×</button></div>`).join('');
  }
  const escapeText = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function newAxis(kind) {
    const st = ms(); const n = st.axes.length; const name = `Axis ${n + 1}`; const colour = AXIS_COLOURS[n % AXIS_COLOURS.length];
    const addAxis = axis => { const id = `u${Date.now().toString(36)}${n}`; st.axes.push({ ...axis, id, colour, visible: true }); st.axisId = id; renderAxes(); adapter.redrawAxes?.(); adapter.axesChanged?.(); status(`${name} added.`); };
    if (kind === 'typed') { q('.pk-typed').hidden = !q('.pk-typed').hidden; return; }
    const added = (a, text) => { renderAxes(); adapter.redrawAxes?.(); adapter.axesChanged?.(); status(text || `${a.name} added.`); };
    if (kind === 'draw') {
      if (!adapter.drawAxis) { status('Drawing is not available in this viewer.', true); return; }
      status('Drag across the structure to draw the axis… (Shift: along x/y/z/a/b/c, Alt: no snapping, Esc: cancel)');
      adapter.drawAxis((p1, p2) => guard(() => { const a = adapter.addAxis(p1, p2, 'drawn'); added(a, `${a.name} drawn: ${Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]).toFixed(2)} Å. Drag its round handles to adjust it.`); }), message => status(message, true));
      return;
    }
    if (kind === 'toward') {
      guard(() => {
        const p = adapter.positions(), sel = selected().length ? selected() : p.map((_, i) => i), c = centroid(p, sel), v = adapter.cameraBasis().view;
        const a = adapter.addAxis ? adapter.addAxis(c.map((x, k) => x + v[k] * 2), c.map((x, k) => x - v[k] * 2), 'view') : null;
        if (a) added(a, `${a.name} points at you through the centre of the ${selected().length ? 'selection' : 'structure'}.`);
      });
      return;
    }
    if (!adapter.pickAtoms) { status('Picking atoms is not available in this viewer.', true); return; }
    const count = kind === 'plane' ? 3 : 2;
    status(`Click ${count} atoms in the view… (Esc cancels)`);
    adapter.pickAtoms(count, picked => guard(() => {
      const p = adapter.positions();
      addAxis(kind === 'plane' ? axisFromPlane(p[picked[0]], p[picked[1]], p[picked[2]], name) : axisFromPoints(p[picked[0]], p[picked[1]], name));
    }), k => status(`Atom ${k} of ${count} picked…`));
  }
  function addTyped() {
    guard(() => {
      const st = ms(); const n = st.axes.length;
      const axis = axisFromPoints(parsePoint(q('[data-typed="0"]').value), parsePoint(q('[data-typed="1"]').value), `Axis ${n + 1}`);
      const id = `u${Date.now().toString(36)}${n}`; st.axes.push({ ...axis, id, colour: AXIS_COLOURS[n % AXIS_COLOURS.length], visible: true }); st.axisId = id;
      q('.pk-typed').hidden = true; renderAxes(); adapter.redrawAxes?.(); adapter.axesChanged?.(); status(`${axis.name} added.`);
    });
  }
  function applyShift() {
    const v = parseShift([0, 1, 2].map(k => q(`[data-shift="${k}"]`).value));
    if (!v) { status('Type a shift other than 0, 0, 0.', true); return; }
    guard(() => {
      needSel(); const text = `Shifted by ${v.map(x => x.toFixed(2)).join(', ')} Å`;
      if (adapter.moveTo) commit(translate(adapter.positions(), selected(), v), text); else { adapter.shift(v); status(text); update(true); }
    });
  }
  function moveAction(b) {
    guard(() => {
      needSel(); const p = adapter.positions(), sel = selected();
      if (b.hasAttribute('data-rot-apply')) {
        const angle = Number(q('[data-rot-angle]').value); if (!Number.isFinite(angle) || !angle) throw new Error('Type an angle in degrees.');
        const about = ms().rotateAbout; commit(rotateAbout(p, sel, { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[about], centroid(p, sel), angle), `Turned ${angle}° about ${about}`);
        return;
      }
      const ax = axisNow();
      if (b.hasAttribute('data-ax-rotate') || b.dataset.axQuick) {
        const angle = b.dataset.axQuick ? Number(b.dataset.axQuick) : Number(q('[data-ax-angle]').value);
        if (!Number.isFinite(angle) || !angle) throw new Error('Type an angle in degrees.');
        commit(rotateAbout(p, sel, ax.dir, ax.point, angle), `Turned ${angle}° about ${ax.name}`);
      } else if (b.hasAttribute('data-ax-along')) {
        const d = Number(q('[data-ax-dist]').value); if (!Number.isFinite(d) || !d) throw new Error('Type a distance in Å.');
        commit(moveAlong(p, sel, ax.dir, d), `Moved ${d} Å along ${ax.name}`);
      } else if (b.dataset.axFlip) {
        const kind = b.dataset.axFlip; const facing = adapter.cameraBasis?.()?.view || null;
        commit(flip(p, sel, ax.dir, ax.point, kind, facing), { turn: `Turned 180° about ${ax.name}`, mirror: `Mirrored in the plane holding ${ax.name}`, perp: `Mirrored in the plane ⟂ ${ax.name}` }[kind]);
      } else if (b.hasAttribute('data-ax-align')) {
        if (!adapter.pickAtoms) throw new Error('Picking atoms is not available in this viewer.');
        status('Click the two atoms of the bond… (Esc cancels)');
        adapter.pickAtoms(2, picked => guard(() => { const pos = adapter.positions(); const a2 = axisNow(); commit(alignTo(pos, selected(), picked[0], picked[1], a2.dir, pos[picked[0]]), `Bond aligned with ${a2.name}`); }), k => status(`Atom ${k} of 2 picked…`));
      }
    });
  }
  // axis list editing
  el.addEventListener('input', e => {
    const st = ms(); if (!st) return;
    if (e.target.matches('[data-mset]')) { const k = e.target.dataset.mset; st[k] = k === 'rotateAbout' ? e.target.value : Math.max(0, Number(e.target.value) || st[k]); if (k === 'transStep') q('.pk-nudge-step').textContent = `${st.transStep} Å`; }
    if (e.target.matches('[data-axis-select]')) { st.axisId = e.target.value; renderAxes(); adapter.redrawAxes?.(); }
    const row = e.target.closest('[data-axis-row]'); if (!row) return; const axis = st.axes.find(a => a.id === row.dataset.axisRow); if (!axis) return;
    if (e.target.matches('[data-axis-name]')) { axis.name = e.target.value || axis.name; const opt = q(`[data-axis-select] option[value="${axis.id}"]`); if (opt) opt.textContent = axis.name; adapter.axesChanged?.(); }
    if (e.target.matches('[data-axis-show]')) { axis.visible = e.target.checked; adapter.redrawAxes?.(); adapter.axesChanged?.(); }
  });
  el.addEventListener('change', e => {
    if (e.target.matches('[data-axis-select]')) { ms().axisId = e.target.value; renderAxes(); adapter.redrawAxes?.(); }
    if (e.target.matches('[data-axis-end]')) guard(() => {
      const st = ms(), axis = st.axes.find(a => a.id === st.axisId); if (!axis) return;
      const ends = axisEnds(axis, 4); ends[Number(e.target.dataset.axisEnd)] = parsePoint(e.target.value);
      const next = axisFromEnds(ends[0], ends[1], axis.name, axis.kind || 'typed'); Object.assign(axis, { point: next.point, dir: next.dir, p2: next.p2 });
      renderAxes(); adapter.redrawAxes?.(); adapter.axesChanged?.(); status(`${axis.name} updated.`);
    });
  });

  // arrow keys nudge the selection while Move · Translate is on and the mouse is over this viewer
  let hovering = false; const viewerHost = () => el.closest('.vesta-dock')?.parentElement || null;
  let hostBound = null;
  const bindHover = () => { const h = viewerHost(); if (!h || h === hostBound) return; hostBound = h; h.addEventListener('pointerenter', () => { hovering = true; }); h.addEventListener('pointerleave', () => { hovering = false; }); };
  /** Move the selection one step left/right/up/down on the screen (×10 with Shift). */
  function nudge(where, big = false) {
    guard(() => {
      needSel();
      if (!adapter.moveTo || !adapter.cameraBasis) throw new Error('Nudging is not available in this viewer.');
      const cam = adapter.cameraBasis(), step = (Number(ms().transStep) || 0.1) * (big ? 10 : 1);
      const dir = { left: cam.right.map(v => -v), right: cam.right, up: cam.up, down: cam.up.map(v => -v) }[where];
      commit(translate(adapter.positions(), selected(), dir.map(v => v * step)), `Moved ${where} ${+step.toFixed(4)} Å`);
    });
  }
  const arrows = e => {
    if (!el.isConnected) return; bindHover();
    if (!hovering || adapter.mode() !== 'move' || ms()?.mode !== 'translate' || !adapter.moveTo || !adapter.cameraBasis) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (!selected().length || adapter.edit() !== 'inplace') return;
    e.preventDefault();
    nudge({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key], e.shiftKey);
  };
  document.addEventListener('keydown', arrows);
  setTimeout(bindHover, 0);

  function applyElement() {
    const status = q('.pk-el-status'); const sym = normaliseElement(q('[data-el-input]').value, adapter.knownElement || (() => true));
    if (!sym) { status.textContent = 'Type an element symbol, e.g. Fe.'; status.classList.add('error'); return; }
    if (!adapter.selection().length) { status.textContent = 'Select the atoms first.'; status.classList.add('error'); return; }
    status.classList.remove('error');
    const n = adapter.selection().length; adapter.changeElement(sym);
    status.textContent = `${n} atom${n === 1 ? '' : 's'} → ${sym}`; update(true);
  }
  function applyFreeze(on) {
    const status = q('.pk-fz-status'); const n = adapter.selection().length;
    if (!n) { status.textContent = 'Select the atoms first.'; return; }
    adapter.freeze(on); status.textContent = `${n} atom${n === 1 ? '' : 's'} ${on ? 'frozen' : 'free'}`; update(true);
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !el.contains(b) || b.disabled) return;
    // the Measure menu sits in the toolbar's slot but belongs to viewTools and the dock: let its clicks through
    if (b.closest('[data-vesta-item="measure"]')) return;
    e.stopPropagation();
    if (b.hasAttribute('data-shift-apply')) { applyShift(); return; }
    if (b.dataset.mtab) { setTab(b.dataset.mtab); return; }
    if (b.dataset.nudge) { nudge(b.dataset.nudge, e.shiftKey); return; }
    if (b.dataset.newAxis) { newAxis(b.dataset.newAxis); return; }
    if (b.hasAttribute('data-typed-add')) { addTyped(); return; }
    if (b.hasAttribute('data-axis-rev') || b.hasAttribute('data-axis-del')) {
      const st = ms(); const id = b.closest('[data-axis-row]').dataset.axisRow; const axis = st.axes.find(a => a.id === id);
      if (!axis) return;
      if (b.hasAttribute('data-axis-rev')) {
        // reverse: a drawn axis swaps its two ends, so the arrow and the handles turn round with it
        if (axis.p2) [axis.point, axis.p2] = [axis.p2, axis.point];
        axis.dir = axis.dir.map(v => -v);
        status(`${axis.name} reversed.`);
      } else {
        // delete in place: in the Builder this list is the one saved with the structure
        st.axes.splice(st.axes.indexOf(axis), 1);
        if (st.axisId === id) st.axisId = 'z';
        status(`${axis.name} deleted.`);
      }
      renderAxes(); adapter.redrawAxes?.(); adapter.axesChanged?.(); return;
    }
    if (b.hasAttribute('data-rot-apply') || b.hasAttribute('data-ax-rotate') || b.dataset.axQuick || b.hasAttribute('data-ax-along') || b.dataset.axFlip || b.hasAttribute('data-ax-align')) { moveAction(b); return; }
    if (b.hasAttribute('data-el-apply')) { applyElement(); return; }
    if (b.dataset.freeze !== undefined) { applyFreeze(b.dataset.freeze === '1'); return; }
    if (b.dataset.sel) {
      const n = adapter.elements?.().length ?? 0, cur = adapter.selection();
      setSel(b.dataset.sel === 'all' ? invertIndices(n, []) : b.dataset.sel === 'none' ? [] : invertIndices(n, cur)); return;
    }
    if (b.dataset.selEl) { setSel(indicesOfElement(adapter.elements?.() || [], b.dataset.selEl, adapter.selection(), e.shiftKey ? 'add' : (e.ctrlKey || e.metaKey) ? 'remove' : 'replace')); return; }
    const tool = b.dataset.rail; if (!tool) return;
    if (tool === 'edit') { adapter.setEdit?.(!adapter.editSwitch?.()?.on); close(); }
    else if (tool === 'select') { if (adapter.mode() === 'select' && adapter.multi?.() !== false) toggle('select'); else { close(); adapter.setMode('select'); } }
    else if (tool === 'view') { close(); adapter.setMode('view'); }
    else if (tool === 'lock') adapter.setLocked?.(!adapter.locked?.());
    else if (tool === 'move') {
      if (handoff()) { toBuilder(); return; }
      if (adapter.mode() === 'move' && items.move.classList.contains('open')) close();
      else { adapter.setMode('move'); open('move'); }
    } else if (tool === 'delete') { close(); if (handoff()) toBuilder(); else adapter.remove(); }
    else if (tool === 'element' || tool === 'freeze') { if (handoff()) toBuilder(); else toggle(tool); }
    else if (tool === 'undo') adapter.undo();
    else if (tool === 'redo') adapter.redo?.();
    update(true);
  });
  // typing in a flyout must not trigger page shortcuts (Delete, Ctrl+Z …); Enter applies, Escape closes
  el.querySelectorAll('.pk-rail-fly').forEach(fly => fly.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); if (e.target.matches('[data-shift]')) applyShift(); else if (e.target.matches('[data-el-input]')) applyElement(); else if (e.target.matches('[data-typed]')) addTyped(); else if (e.target.matches('[data-ax-angle]')) moveAction(q('[data-ax-rotate]')); else if (e.target.matches('[data-ax-dist]')) moveAction(q('[data-ax-along]')); else if (e.target.matches('[data-rot-angle]')) moveAction(q('[data-rot-apply]')); }
  }));

  /** Refresh the buttons (cheap when nothing changed: call it every frame). */
  function update(force = false) {
    const st = railStates({
      mode: adapter.mode(), edit: adapter.edit(), hasStructure: adapter.hasStructure(), selected: adapter.selection().length,
      canUndo: Boolean(adapter.canUndo()), canRedo: Boolean(adapter.canRedo?.()), caps: adapter.caps?.() || null,
      locked: Boolean(adapter.locked?.()), editSwitch: adapter.editSwitch?.() || null, multi: adapter.multi?.() !== false,
    });
    const k = JSON.stringify(st);
    if (!force && k === key) return;
    key = k;
    for (const tool of ['edit', 'select', 'move', 'delete', 'element', 'freeze', 'undo', 'redo', 'view', 'lock']) {
      const b = q(`[data-rail="${tool}"]`), s = st[tool];
      if (tool === 'edit') { b.hidden = !s; if (!s) continue; }
      b.disabled = s.disabled; b.title = s.title;
      b.classList.toggle('pk-handoff', Boolean(s.handoff));
      if (RAIL_MODES.includes(tool) || tool === 'lock' || tool === 'edit') b.setAttribute('aria-pressed', String(s.pressed)); else if (!items[tool]) b.removeAttribute('aria-pressed');
    }
    el.classList.toggle('pk-rail-handoff', st.handoff);
    el.querySelectorAll('[data-nudge], [data-shift-apply], [data-rot-apply], [data-ax-rotate], [data-ax-quick], [data-ax-along], [data-ax-flip], [data-ax-align]').forEach(b => { b.disabled = st.shift.disabled; });
    q('.pk-move-sel').textContent = st.shift.text;
    if (st.handoff || adapter.mode() !== 'move') { items.move.classList.remove('open'); q('[data-rail="move"]').setAttribute('aria-expanded', 'false'); }
    if (st.element.disabled || st.element.handoff) items.element.classList.remove('open');
    if (st.freeze.disabled || st.freeze.handoff) items.freeze.classList.remove('open');
    if (st.select.disabled || adapter.mode() !== 'select') items.select.classList.remove('open');
    if (items.select.classList.contains('open')) renderElements();
  }

  helpButton(MOVE_HELP, { title: 'Moving atoms', host: q('.pk-mhelp') });
  return { el, measureSlot: q('[data-rail-slot="measure"]'), update, close, refreshAxes: () => { if (items.move.classList.contains('open') && ms()?.mode === 'axis') renderAxes(); }, destroy: () => document.removeEventListener('keydown', arrows) };
}
