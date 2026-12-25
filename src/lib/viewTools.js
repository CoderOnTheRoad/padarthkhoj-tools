// ─────────────────────────────────────────────────────────────────────────────
// Measure & scale tools shared by every 3D viewer:
//   • distances, angles and dihedrals by clicking atoms (drawn on the structure, listed, CSV);
//   • a scale bar (Å) that follows the zoom, in round steps (1, 2, 5, 10 …);
//   • cell lengths written on the cell edges;
//   • the choice between orthographic (parallel) and perspective projection.
//
// Scale: one screen pixel at the view centre covers 2·d·tan(fov/2) / H ångström (d: camera distance, H: view
// height in pixels). The viewers' "orthographic" mode is a very narrow lens seen from far away, so the same formula
// holds and the scale is (almost) the same at every depth; in perspective it is exact only at the depth of the
// view centre, which the bar then says.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { MEASURE_TYPES, clearOverlay, drawOverlay, formatValue, labelSprite, measure } from './measurements.js';

const NICE = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
/** Largest round length (Å) whose bar is at most `maxPx` pixels wide. */
export function niceScale(pxPerA, maxPx = 120) { let best = NICE[0]; for (const L of NICE) if (L * pxPerA <= maxPx) best = L; return best; }
export const scaleLabel = L => (L >= 10 ? `${L} Å (${L / 10} nm)` : `${L} Å`);
/** Spacing (Å) of the small ticks of a ruler drawn at `pxPerA` pixels per ångström (at least 7 px apart), and how many make a numbered tick. */
export function rulerTicks(pxPerA) {
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].find(s => s * pxPerA >= 7) ?? 200;
  return { step, every: /^5/.test(String(step).replace('0.', '')) ? 2 : 5 };
}
export const pixelsPerAngstrom = (heightPx, distance, fovDeg) => heightPx / (2 * distance * Math.tan(fovDeg * Math.PI / 360));

// Settings shared by all viewers of a group (e.g. every pane of the builder), kept for the session.
const GROUPS = new Map();
const groupOf = name => { if (!GROUPS.has(name)) GROUPS.set(name, { scale: false, cell: false, auto: false, members: new Set() }); return GROUPS.get(name); };

const RULER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17 17 3l4 4L7 21z M7.5 12.5l2 2 M10.5 9.5l2 2 M13.5 6.5l2 2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></svg>';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * adapter: { group, host (positioned element over the canvas), dock? (toolbar to add the menu to; otherwise a floating
 *   button is added to the host), dockSlot? (element of the dock the menu replaces: its place in the tool rail), structure() → { atoms: [{ sym, x, y, z, fx?, fy?, fz? }], mat, cell: { a, b, c } } | null,
 *   centre() → { x, y, z } subtracted from positions in the scene, distance() → camera distance to the view centre,
 *   isParallel(), setParallel(on), setPick(fn | null) → atom clicks go to fn(index) while measuring }
 */
export function attachViewTools(viewer, adapter) {
  const g = groupOf(adapter.group || 'default');
  const tools = {
    viewer, adapter, group: g, measureEnabled: adapter.measure !== false,
    type: null, picks: [], periodic: true, _records: [], store: null, overlay: { scene: viewer.scene, measureGroup: null, bondCentre: { x: 0, y: 0, z: 0 } },
    get records() { return (this.store ? this.store.get() : this._records) || []; },
    set records(r) { if (this.store) this.store.set(r); else this._records = r; },
  };
  g.members.add(tools);
  const host = adapter.host;

  // ── DOM ───────────────────────────────────────────────────────────────────
  const scaleEl = document.createElement('div');
  scaleEl.className = `vt-scale${adapter.scaleCorner === 'right' ? ' vt-scale-right' : ''}`; scaleEl.hidden = true;
  scaleEl.innerHTML = '<div class="vt-scale-bar"></div><span class="vt-scale-text"></span><small class="vt-scale-note"></small>';
  const banner = document.createElement('div');
  banner.className = 'vt-banner'; banner.hidden = true; banner.setAttribute('role', 'status');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('vt-rulers');
  host.append(scaleEl, banner, svg);
  tools.rulers = [];

  const panel = document.createElement('div');
  panel.className = 'vt-panel';
  panel.innerHTML = `
    <div class="vt-sec" data-vt-measure>
      <div class="vt-title">Measure — click atoms</div>
      <div class="vt-types" role="group" aria-label="Measurement type">${Object.entries(MEASURE_TYPES).map(([k, s]) => `<button type="button" data-vt-type="${k}" aria-pressed="false" title="${s.label}: click ${s.atoms} atoms">${s.label}</button>`).join('')}</div>
      <div class="vt-status" aria-live="polite"></div>
      <ul class="vt-list"></ul>
      <div class="vt-row"><label title="Use the nearest periodic image, so bonds across the cell edge measure correctly"><input type="checkbox" data-vt-periodic checked> Periodic</label><span class="vt-grow"></span><button type="button" data-vt-csv title="Save the measurements as CSV">CSV</button><button type="button" data-vt-clear>Clear</button></div>
    </div>
    <div class="vt-sec">
      <div class="vt-title">Scale</div>
      <label class="vt-check"><input type="checkbox" data-vt-scale> Scale bar (Å)</label>
      <label class="vt-check"><input type="checkbox" data-vt-cell> Cell lengths on the edges</label>
      <label class="vt-check" title="Tick marks along the a, b and c edges of the cell: the cell itself becomes a ruler"><input type="checkbox" data-vt-ticks> Tick marks on the cell edges</label>
      <div class="vt-types" role="group" aria-label="Projection"><button type="button" data-vt-parallel="1" title="Parallel projection: the same scale at every depth">Orthographic</button><button type="button" data-vt-parallel="0" title="Near atoms look larger; the scale bar holds at the view centre">Perspective</button></div>
      <small class="vt-note"></small>
    </div>
    <div class="vt-sec">
      <div class="vt-title">Ruler</div>
      <div class="vt-row"><button type="button" data-vt-ruler-add title="Put a ruler on the view: drag it, or drag its ends">＋ Add ruler</button><span class="vt-grow"></span></div>
      <ul class="vt-list" data-vt-rulers></ul>
      <small class="vt-note vt-ruler-note">Drag the ruler or its ends. An end dropped on an atom sticks to it; between two atoms it reads the true distance, otherwise the distance as seen on the screen. Double-click a ruler to remove it.</small>
    </div>`;
  let item = null, fab = null;
  if (adapter.dock) {
    item = document.createElement('div');
    item.className = 'vesta-item'; item.dataset.vestaItem = 'measure';
    item.innerHTML = `<button type="button" data-vesta-menu="measure" title="Measure distances and angles · scale bar" aria-label="Measure and scale" aria-haspopup="true" aria-expanded="false">${RULER}<span class="pk-btn-label">Measure</span></button><div class="vesta-flyout vt-flyout" role="menu" aria-label="Measure and scale"></div>`;
    item.querySelector('.vesta-flyout').appendChild(panel);
    if (adapter.dockSlot) adapter.dockSlot.replaceWith(item);   // its place in the tool rail
    else adapter.dock.insertBefore(item, adapter.dock.firstChild);
  } else {
    fab = document.createElement('div');
    fab.className = 'vt-fab';
    fab.innerHTML = `<button type="button" class="vt-fab-btn" title="Measure distances and angles · scale bar" aria-label="Measure and scale" aria-expanded="false">${RULER}</button><div class="vt-pop" hidden></div>`;
    fab.querySelector('.vt-pop').appendChild(panel);
    ['pointerdown', 'mousedown', 'click', 'wheel', 'contextmenu', 'dblclick'].forEach(t => fab.addEventListener(t, e => e.stopPropagation(), { passive: t === 'wheel' }));
    fab.querySelector('.vt-fab-btn').addEventListener('click', () => { const pop = fab.querySelector('.vt-pop'); pop.hidden = !pop.hidden; fab.querySelector('.vt-fab-btn').setAttribute('aria-expanded', String(!pop.hidden)); });
    tools._outside = e => { if (!fab.contains(e.target)) { fab.querySelector('.vt-pop').hidden = true; fab.querySelector('.vt-fab-btn').setAttribute('aria-expanded', 'false'); } };
    document.addEventListener('pointerdown', tools._outside);
    host.appendChild(fab);
  }
  const q = s => panel.querySelector(s);

  // ── measurements ──────────────────────────────────────────────────────────
  const tag = (cif, i) => `${cif.atoms[i].sym}${i + 1}`;
  const nextName = type => { const p = MEASURE_TYPES[type].prefix; return p + (Math.max(0, ...tools.records.filter(r => r.name?.startsWith(p)).map(r => Number(r.name.slice(p.length)) || 0)) + 1); };

  function setType(type) {
    tools.type = tools.measureEnabled ? type : null; tools.picks = [];
    adapter.setPick?.(tools.type ? pick : null);
    host.classList.toggle('vt-measuring', Boolean(tools.type));
    render(); draw();
  }

  function pick(index) {
    const cif = tools.cif; if (!cif || !tools.type) return;
    index %= cif.atoms.length;
    if (tools.picks.includes(index)) { tools.picks = tools.picks.filter(i => i !== index); render(); draw(); return; }
    tools.picks.push(index);
    if (tools.picks.length === MEASURE_TYPES[tools.type].atoms) {
      try {
        const rec = measure(cif, tools.type, tools.picks, tools.periodic);
        tools.records = [...tools.records, { type: rec.type, atoms: rec.atoms, periodic: rec.periodic, value: rec.value, name: nextName(tools.type), els: rec.atoms.map(i => cif.atoms[i].sym), n: cif.atoms.length }];
      } catch { /* invalid pick: start again */ }
      tools.picks = [];
    }
    render(); draw();
  }

  /** Recompute every measurement on the current structure; drop those whose atoms are gone or changed. */
  function validate() {
    const cif = tools.cif;
    if (!cif) { if (tools.records.length) tools.records = []; return; }
    const kept = [];
    for (const r of tools.records) {
      if (r.n && cif.atoms.length < r.n) continue;                       // atoms were deleted: the numbers may have shifted
      if (r.atoms.some((i, k) => !cif.atoms[i] || (r.els && cif.atoms[i].sym !== r.els[k]))) continue;
      kept.push({ ...r, value: measure(cif, r.type, r.atoms, r.periodic).value });
    }
    if (kept.length !== tools.records.length || kept.some((r, k) => r.value !== tools.records[k].value)) tools.records = kept;
  }

  function draw() {
    const cif = tools.cif;
    tools.overlay.bondCentre = adapter.centre();
    if (!cif || (!tools.records.length && !tools.picks.length)) { clearOverlay(tools.overlay); return; }
    drawOverlay(tools.overlay, cif, tools.records, tools.picks.filter(i => cif.atoms[i]));
  }

  function drawCell() {
    if (tools.cellGroup) { tools.cellGroup.traverse(o => { o.material?.map?.dispose(); o.material?.dispose(); }); viewer.scene.remove(tools.cellGroup); tools.cellGroup = null; }
    const cif = tools.cif;
    if (!g.cell || !cif?.mat) return;
    const c = adapter.centre(), grp = new THREE.Group(); grp.name = 'cell-lengths';
    ['a', 'b', 'c'].forEach((name, k) => {
      const v = [cif.mat[0][k], cif.mat[1][k], cif.mat[2][k]], len = Math.hypot(...v);
      const s = labelSprite(`${name} = ${len.toFixed(3)} Å`, 16, { colour: ['#fca5a5', '#86efac', '#93c5fd'][k] });
      s.position.set(v[0] / 2 - c.x, v[1] / 2 - c.y, v[2] / 2 - c.z);
      s.center.set(0.5, 1.25);
      grp.add(s);
    });
    viewer.scene.add(grp);
    tools.cellGroup = grp;
  }

  /** Tick marks every 1 Å (longer and numbered every 5 Å) along the three cell edges from the origin, drawn in 3D. */
  function drawTicks() {
    if (tools.tickGroup) { tools.tickGroup.traverse(o => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }); viewer.scene.remove(tools.tickGroup); tools.tickGroup = null; }
    const cif = tools.cif;
    if (!g.ticks || !cif?.mat) return;
    const c = adapter.centre(), grp = new THREE.Group(); grp.name = 'cell-ticks';
    const col = k => new THREE.Vector3(cif.mat[0][k], cif.mat[1][k], cif.mat[2][k]);
    const origin = new THREE.Vector3(-c.x, -c.y, -c.z), pts = [];
    const light = viewer.isLight || Boolean(host.closest('.vesta-on-light'));
    for (let k = 0; k < 3; k++) {
      const edge = col(k), len = edge.length(), e = edge.clone().normalize();
      const other = col((k + 1) % 3), out = other.sub(e.clone().multiplyScalar(other.dot(e))).normalize().multiplyScalar(-1);
      const step = len > 120 ? 10 : len > 60 ? 5 : 1, major = step * 5;
      for (let n = 0; n * step <= len + 1e-6; n++) {
        const d = n * step, big = n % 5 === 0, base = origin.clone().addScaledVector(e, d);
        pts.push(base, base.clone().addScaledVector(out, (big ? 0.5 : 0.25) * Math.max(1, step / 2)));
        if (big && d > 0 && len / major <= 14) {
          const sp = labelSprite(String(d), 13, { faint: true, colour: '#e2e8f0' });
          sp.position.copy(base).addScaledVector(out, 0.5 * Math.max(1, step / 2)); sp.center.set(0.5, 1.2);
          grp.add(sp);
        }
      }
    }
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: light ? 0x1e293b : 0xe2e8f0 }));
    lines.raycast = () => {};
    grp.add(lines);
    viewer.scene.add(grp);
    tools.tickGroup = grp;
  }

  // ── ruler: a graduated line on the view, with free or atom-bound ends ──────
  const V = new THREE.Vector3();
  const sizeOf = () => [host.clientWidth || 600, host.clientHeight || 400];
  function atomScreen(i, W, H) {
    const a = tools.cif?.atoms[i]; if (!a) return null;
    const c = adapter.centre(); V.set(a.x - c.x, a.y - c.y, a.z - c.z).project(viewer.camera);
    return [(V.x + 1) / 2 * W, (1 - V.y) / 2 * H, V.z];
  }
  const endXY = (e, W, H) => (e.atom !== undefined && atomScreen(e.atom, W, H)) || [e.fx * W, e.fy * H];
  /** Everything needed to draw ruler r in a W × H view: ends, length (Å), ticks and the text. */
  function geometry(r, W, H) {
    const cif = tools.cif, p0 = endXY(r.a, W, H), p1 = endXY(r.b, W, H), px = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const bound = r.a.atom !== undefined && r.b.atom !== undefined && cif?.atoms[r.a.atom] && cif?.atoms[r.b.atom];
    let len, text;
    if (bound) {
      const A = cif.atoms[r.a.atom], B = cif.atoms[r.b.atom];
      len = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z);
      text = `${len.toFixed(3)} Å  ${tag(cif, r.a.atom)}–${tag(cif, r.b.atom)}`;
    } else {
      len = px / tools.pxPerA(H);
      text = `${adapter.isParallel?.() ? '' : '≈ '}${len.toFixed(2)} Å on screen`;
    }
    const scale = len > 1e-6 ? px / len : 1, { step, every } = rulerTicks(scale), ticks = [];
    const ux = px ? (p1[0] - p0[0]) / px : 1, uy = px ? (p1[1] - p0[1]) / px : 0;
    const skip = Math.max(1, Math.ceil(34 / (step * every * scale)));   // numbers at least 34 px apart
    for (let n = 0; n * step <= len + 1e-6 && n < 2000; n++) {
      const d = n * step * scale, big = n % every === 0;
      ticks.push({ x: p0[0] + ux * d, y: p0[1] + uy * d, big, label: big && n > 0 && (n / every) % skip === 0 ? String(Number((n * step).toFixed(1))) : null });
    }
    return { p0, p1, px, len, text, ticks, nx: -uy, ny: ux, bound };
  }

  function rulerSVG(r, k, W, H) {
    const G = geometry(r, W, H), f = n => n.toFixed(1), s = G.ny < 0 || (G.ny === 0 && G.nx < 0) ? -1 : 1, nx = G.nx * s, ny = G.ny * s;   // ticks point down the screen
    const d = G.ticks.map(t => `M${f(t.x)} ${f(t.y)}L${f(t.x + nx * (t.big ? 11 : 6))} ${f(t.y + ny * (t.big ? 11 : 6))}`).join('');
    const labels = G.ticks.filter(t => t.label).map(t => `<text class="vt-r-num" x="${f(t.x + nx * 21)}" y="${f(t.y + ny * 21)}">${t.label}</text>`).join('');
    const mx = (G.p0[0] + G.p1[0]) / 2 - nx * 16, my = (G.p0[1] + G.p1[1]) / 2 - ny * 16;
    return `<g data-ruler="${k}"><title>Ruler: drag to move, drag an end to stretch or turn, double-click to remove</title>
      <line class="vt-r-hit" data-part="body" x1="${f(G.p0[0])}" y1="${f(G.p0[1])}" x2="${f(G.p1[0])}" y2="${f(G.p1[1])}"/>
      <path class="vt-r-out" d="M${f(G.p0[0])} ${f(G.p0[1])}L${f(G.p1[0])} ${f(G.p1[1])}${d}"/><path class="vt-r-line" d="M${f(G.p0[0])} ${f(G.p0[1])}L${f(G.p1[0])} ${f(G.p1[1])}${d}"/>
      ${labels}<text class="vt-r-text" x="${f(mx)}" y="${f(my)}">${esc(G.text)}</text>
      <circle class="vt-r-end${r.a.atom !== undefined ? ' bound' : ''}" data-part="a" cx="${f(G.p0[0])}" cy="${f(G.p0[1])}" r="6.5"/><circle class="vt-r-end${r.b.atom !== undefined ? ' bound' : ''}" data-part="b" cx="${f(G.p1[0])}" cy="${f(G.p1[1])}" r="6.5"/></g>`;
  }

  function updateRulers(force = false) {
    if (!tools.rulers.length || !tools.cif) { if (svg.childNodes.length) svg.innerHTML = ''; tools._rulerKey = ''; return; }
    const [W, H] = sizeOf(), cam = viewer.camera;
    const key = `${W}|${H}|${cam.fov}|${cam.matrixWorld.elements.map(x => x.toFixed(4)).join(',')}|${JSON.stringify(tools.rulers)}|${tools.cif.atoms.length}`;
    if (!force && key === tools._rulerKey) return;
    tools._rulerKey = key;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = tools.rulers.map((r, k) => rulerSVG(r, k, W, H)).join('');
    const items = panel.querySelectorAll('[data-vt-rulers] em');
    tools.rulers.forEach((r, k) => { if (items[k]) items[k].textContent = geometry(r, W, H).text; });
  }

  function renderRulerList() {
    const [W, H] = sizeOf();
    q('[data-vt-rulers]').innerHTML = tools.cif ? tools.rulers.map((r, k) => `<li><b>r${k + 1}</b><span></span><em>${esc(geometry(r, W, H).text)}</em><button type="button" data-vt-ruler-del="${k}" aria-label="Remove ruler ${k + 1}">×</button></li>`).join('') : '';
  }

  function addRuler() {
    if (!tools.cif) return;
    const n = tools.rulers.length, y = 0.62 + 0.07 * (n % 4);
    tools.rulers.push({ a: { fx: 0.32, fy: y }, b: { fx: 0.68, fy: y } });
    if (!adapter.isParallel?.()) { g.auto = true; setPar(true); }   // a ruler on the screen is only right when sizes do not depend on depth
    each(t => t.renderPanel());
    updateRulers(true);
  }
  function removeRuler(k) { tools.rulers.splice(k, 1); render(); updateRulers(true); }

  /** Nearest atom to a screen point, within `reach` pixels (the one nearest to the viewer when several overlap). */
  function atomNear(x, y, W, H, reach = 13) {
    let best = -1, bd = reach, bz = Infinity;
    tools.cif.atoms.forEach((_, i) => {
      const p = atomScreen(i, W, H); if (!p || p[2] > 1) return;
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < reach && (d < bd - 3 || (Math.abs(d - bd) <= 3 && p[2] < bz))) { best = i; bd = d; bz = p[2]; }
    });
    return best;
  }

  svg.addEventListener('pointerdown', e => {
    const part = e.target.dataset?.part, grp = e.target.closest('[data-ruler]');
    if (!part || !grp || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const r = tools.rulers[Number(grp.dataset.ruler)], rect = host.getBoundingClientRect(), [W, H] = sizeOf();
    const start = [e.clientX, e.clientY], a0 = endXY(r.a, W, H), b0 = endXY(r.b, W, H);
    let moved = false;
    const move = ev => {
      const x = ev.clientX - rect.left, y = ev.clientY - rect.top, dx = ev.clientX - start[0], dy = ev.clientY - start[1];
      if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
      if (!moved) return;
      if (part === 'body') { r.a = { fx: (a0[0] + dx) / W, fy: (a0[1] + dy) / H }; r.b = { fx: (b0[0] + dx) / W, fy: (b0[1] + dy) / H }; }
      else { const i = atomNear(x, y, W, H); r[part] = i >= 0 ? { atom: i } : { fx: x / W, fy: y / H }; }
      updateRulers(true);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
  svg.addEventListener('dblclick', e => { const grp = e.target.closest('[data-ruler]'); if (grp) { e.stopPropagation(); removeRuler(Number(grp.dataset.ruler)); } });
  ['mousedown', 'click', 'contextmenu'].forEach(t => svg.addEventListener(t, e => { if (e.target.closest('[data-ruler]')) e.stopPropagation(); }));

  /** Rulers on an exported image of the same view (W × H pixels). */
  function drawRulersOn(ctx, W, H) {
    const [w, h] = sizeOf();
    if (!tools.rulers.length || !tools.cif || Math.abs(W / H - w / h) > 0.02) return;
    const u = H / h;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const r of tools.rulers) {
      const G = geometry(r, W, H), s = G.ny < 0 || (G.ny === 0 && G.nx < 0) ? -1 : 1, nx = G.nx * s, ny = G.ny * s;
      const path = () => { ctx.beginPath(); ctx.moveTo(G.p0[0], G.p0[1]); ctx.lineTo(G.p1[0], G.p1[1]); G.ticks.forEach(t => { ctx.moveTo(t.x, t.y); ctx.lineTo(t.x + nx * (t.big ? 11 : 6) * u, t.y + ny * (t.big ? 11 : 6) * u); }); ctx.stroke(); };
      ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineWidth = 4.5 * u; path(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8 * u; path();
      const text = (t, x, y, size) => { ctx.font = `600 ${size * u}px "JetBrains Mono", ui-monospace, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3.2 * u; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(t, x, y); ctx.fillStyle = '#fff'; ctx.fillText(t, x, y); };
      G.ticks.filter(t => t.label).forEach(t => text(t.label, t.x + nx * 21 * u, t.y + ny * 21 * u, 10));
      text(G.text, (G.p0[0] + G.p1[0]) / 2 - nx * 16 * u, (G.p0[1] + G.p1[1]) / 2 - ny * 16 * u, 12);
    }
    ctx.restore();
  }

  function csv() {
    const cif = tools.cif; if (!cif || !tools.records.length) return;
    const lines = [['name', 'type', 'atoms', 'value', 'unit', 'periodic'], ...tools.records.map(r => [r.name, r.type, r.atoms.map(i => tag(cif, i)).join('-'), r.value.toFixed(r.type === 'distance' ? 4 : 3), MEASURE_TYPES[r.type].unit, r.periodic ? 'yes' : 'no'])];
    const blob = new Blob([lines.map(l => l.join(',')).join('\n') + '\n'], { type: 'text/csv' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'measurements.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  // ── panel ─────────────────────────────────────────────────────────────────
  function render() {
    const cif = tools.cif, par = Boolean(adapter.isParallel?.());
    q('[data-vt-measure]').hidden = !tools.measureEnabled;
    panel.querySelectorAll('[data-vt-type]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vtType === tools.type)));
    let status = cif ? 'Pick a type, then click atoms in the view.' : 'Open a structure first.';
    if (tools.type && cif) {
      const need = MEASURE_TYPES[tools.type].atoms, have = tools.picks.filter(i => cif.atoms[i]);
      status = have.length ? `${have.map(i => tag(cif, i)).join(' – ')} · ${need - have.length} more` : `Click ${need} atoms${tools.type === 'angle' ? ' (the middle one is the corner)' : ''}. Esc to stop.`;
    }
    q('.vt-status').textContent = status;
    q('.vt-list').innerHTML = cif ? tools.records.map((r, k) => `<li><b>${esc(r.name)}</b><span>${r.atoms.map(i => esc(tag(cif, i))).join('–')}</span><em>${formatValue(r.type, r.value)}</em><button type="button" data-vt-del="${k}" aria-label="Remove ${esc(r.name)}">×</button></li>`).join('') : '';
    q('[data-vt-csv]').disabled = q('[data-vt-clear]').disabled = !tools.records.length;
    q('[data-vt-scale]').checked = g.scale; q('[data-vt-cell]').checked = g.cell;
    q('[data-vt-cell]').disabled = q('[data-vt-ticks]').disabled = !cif?.mat;
    q('[data-vt-ticks]').checked = Boolean(g.ticks);
    q('[data-vt-ruler-add]').disabled = !cif;
    renderRulerList();
    panel.querySelectorAll('[data-vt-parallel]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.vtParallel === '1') === par)));
    q('.vt-note').textContent = g.scale ? (par ? 'Orthographic: the bar holds at every depth.' : 'Perspective: the bar holds at the depth of the view centre; nearer atoms look larger.') : '';
    banner.hidden = !tools.type;
    if (tools.type) banner.textContent = `Measuring ${MEASURE_TYPES[tools.type].label.toLowerCase()}: ${status}`;
    scaleEl.hidden = !g.scale;
    tools._scaleKey = '';
  }

  const each = fn => g.members.forEach(fn);
  const setPar = on => { g.parallel = on; each(t => t.adapter.setParallel?.(on)); };
  panel.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.vtType) setType(tools.type === b.dataset.vtType ? null : b.dataset.vtType);
    else if (b.dataset.vtDel !== undefined) { tools.records = tools.records.filter((_, k) => k !== Number(b.dataset.vtDel)); render(); draw(); }
    else if (b.hasAttribute('data-vt-clear')) { tools.records = []; tools.picks = []; render(); draw(); }
    else if (b.hasAttribute('data-vt-csv')) csv();
    else if (b.hasAttribute('data-vt-ruler-add')) addRuler();
    else if (b.dataset.vtRulerDel !== undefined) removeRuler(Number(b.dataset.vtRulerDel));
    else if (b.dataset.vtParallel !== undefined) { g.auto = false; setPar(b.dataset.vtParallel === '1'); each(t => t.renderPanel()); }
  });
  panel.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('[data-vt-periodic]')) tools.periodic = t.checked;
    else if (t.matches('[data-vt-scale]')) tools.setScale(t.checked);
    else if (t.matches('[data-vt-ticks]')) { g.ticks = t.checked; each(m => { m.drawTicks(); m.renderPanel(); }); }
    else if (t.matches('[data-vt-cell]')) { g.cell = t.checked; each(m => { m.drawCell(); m.renderPanel(); }); }
  });
  tools._key = e => {
    if (!tools.type || e.key !== 'Escape' || e.target.closest?.('input, select, textarea')) return;
    if (tools.picks.length) { tools.picks = []; render(); draw(); } else setType(null);
  };
  document.addEventListener('keydown', tools._key);

  // ── scale bar ─────────────────────────────────────────────────────────────
  tools.pxPerA = (heightPx = host.clientHeight || 400) => pixelsPerAngstrom(heightPx, Math.max(1e-6, adapter.distance()), viewer.camera.fov || 45);

  /** Scale on: switch to orthographic (and back to what it was when the scale is turned off again). */
  tools.setScale = on => {
    g.scale = Boolean(on);
    const par = Boolean(adapter.isParallel?.());
    if (g.scale && !par) { g.auto = true; setPar(true); }
    else if (!g.scale && g.auto) { g.auto = false; setPar(false); }
    each(t => t.renderPanel());
  };

  function tick() {
    if (tools.cif && adapter.isEmpty?.()) tools.refresh();   // the structure was cleared
    updateRulers();
    if (!g.scale || !tools.cif) { if (!scaleEl.hidden && !tools.cif) scaleEl.hidden = true; return; }
    const ppa = tools.pxPerA(), L = niceScale(ppa), par = Boolean(adapter.isParallel?.());
    const key = `${L}|${Math.round(L * ppa)}|${par}`;
    if (key === tools._scaleKey) return;
    tools._scaleKey = key;
    scaleEl.hidden = false;
    scaleEl.querySelector('.vt-scale-bar').style.width = `${Math.max(2, L * ppa)}px`;
    scaleEl.querySelector('.vt-scale-text').textContent = scaleLabel(L);
    scaleEl.querySelector('.vt-scale-note').textContent = par ? '' : '≈ at the view centre';
  }

  /** Draw the scale bar on an exported image (2D context of `width` × `height` pixels) when it is switched on. */
  tools.drawScaleBar = (ctx, width, height, { force = false } = {}) => {
    drawRulersOn(ctx, width, height);
    if ((!g.scale && !force) || !tools.cif) return false;
    const ppa = tools.pxPerA(height), u = height / 600, L = niceScale(ppa, 150 * u), w = L * ppa;
    const x1 = width - 22 * u, x0 = x1 - w, y = height - 30 * u;
    const stroke = (colour, lw) => { ctx.strokeStyle = colour; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.moveTo(x0, y - 5 * u); ctx.lineTo(x0, y + 5 * u); ctx.moveTo(x1, y - 5 * u); ctx.lineTo(x1, y + 5 * u); ctx.stroke(); };
    ctx.save();
    stroke('rgba(0,0,0,.75)', 5.5 * u); stroke('#ffffff', 2.6 * u);
    const text = scaleLabel(L) + (adapter.isParallel?.() ? '' : ' (at the view centre)');
    ctx.font = `600 ${13 * u}px "JetBrains Mono", ui-monospace, monospace`; ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3.5 * u; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.lineJoin = 'round'; ctx.strokeText(text, x1, y - 8 * u);
    ctx.fillStyle = '#ffffff'; ctx.fillText(text, x1, y - 8 * u);
    ctx.restore();
    return true;
  };

  const baseRender = viewer.renderer.render.bind(viewer.renderer);
  viewer.renderer.render = (scene, camera) => { baseRender(scene, camera); if (scene === viewer.scene && !viewer._exporting && !tools.disposed) tick(); };

  // ── API ───────────────────────────────────────────────────────────────────
  tools.renderPanel = render;
  tools.drawCell = drawCell;
  tools.drawTicks = drawTicks;
  tools.addRuler = addRuler;
  tools.rulerText = k => (tools.rulers[k] && tools.cif ? geometry(tools.rulers[k], ...sizeOf()).text : null);
  tools.setType = setType;
  tools.pick = pick;
  /** Call when the structure changed (new file, atoms moved …). */
  tools.refresh = () => { tools.cif = adapter.structure(); validate(); tools.picks = tools.picks.filter(i => tools.cif?.atoms[i]); tools.rulers.forEach(r => ['a', 'b'].forEach(e => { if (r[e].atom !== undefined && !tools.cif?.atoms[r[e].atom]) r[e] = { fx: 0.5, fy: 0.5 }; })); draw(); drawCell(); drawTicks(); render(); updateRulers(true); };
  tools.setMeasureEnabled = on => { tools.measureEnabled = Boolean(on); if (!on && tools.type) setType(null); render(); };
  tools.dispose = () => {
    tools.disposed = true;
    g.members.delete(tools);
    adapter.setPick?.(null);
    document.removeEventListener('keydown', tools._key);
    if (tools._outside) document.removeEventListener('pointerdown', tools._outside);
    clearOverlay(tools.overlay);
    if (tools.tickGroup) viewer.scene.remove(tools.tickGroup);
    svg.remove();
    scaleEl.remove(); banner.remove(); item?.remove(); fab?.remove();
  };
  // a viewer created while the scale is on (another pane, another tool) starts in the same projection
  if (g.parallel !== undefined && Boolean(adapter.isParallel?.()) !== g.parallel) adapter.setParallel?.(g.parallel);
  tools.refresh();
  return tools;
}
