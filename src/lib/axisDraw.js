// ─────────────────────────────────────────────────────────────────────────────
// Drawing an axis in 3D with the mouse, shared by the Builder and the other 3D viewers.
//
//   ✎ Draw   drag across the structure. Each end sits at the depth of the atom under it (or of the
//            selection centre on empty space) and snaps to atoms, bond midpoints and cell corners
//            (Alt: place freely). Shift locks the direction to the nearest of x, y, z, a, b, c.
//   Handles  the axis in use shows two round handles. Dragging one moves that end in the plane
//            facing you (snapping the same way); turn the view and drag again to move it in depth.
//
// env: { host, canvas, camera(), scene(), offset() → scene − Cartesian, positions(), mat(), selection(),
//        state() → move state, active() → show handles now?, changed() → redraw + save }
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { AXIS_COLOURS, axisEnds, axisFromEnds, builtInAxes, centroid, lockDirection, nearestSnap, norm, snapCandidates, unit } from './transformTools.js';

/**
 * The user's axes (and the axis in use while Move · Axis is on) as arrows in the scene.
 * offset: scene position minus Cartesian position (viewers that centre the structure).
 */
export function drawAxisOverlay(owner, scene, state, { mat = null, positions = [], selection = [], active = false, offset = [0, 0, 0] } = {}) {
  if (owner._axisGroup) { scene.remove(owner._axisGroup); owner._axisGroup.traverse(o => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); owner._axisGroup = null; }
  if (!scene || !state) return;
  const group = new THREE.Group(); group.name = 'pk-axes';
  const xs = positions.map(p => p[0]), ys = positions.map(p => p[1]), zs = positions.map(p => p[2]);
  const size = positions.length ? Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), Math.max(...zs) - Math.min(...zs)) : 6;
  const L = Math.max(4, size * 1.15);
  const arrow = (dir, point, colour, p2 = null) => {
    const d = new THREE.Vector3(...dir).normalize();
    // drawn axes run exactly from their first to their second end; the others are centred on their point
    const len = p2 ? Math.max(0.3, Math.hypot(p2[0] - point[0], p2[1] - point[1], p2[2] - point[2])) : L;
    const o = new THREE.Vector3(...point).add(new THREE.Vector3(...offset)); if (!p2) o.addScaledVector(d, -L / 2);
    const head = Math.min(1.2, Math.max(0.25, len * 0.12)), width = Math.min(0.6, head * 0.5);
    const a = new THREE.ArrowHelper(d, o, len, new THREE.Color(colour).getHex(), head, width);
    a.traverse(m => { if (m.material) { m.material.depthTest = false; m.material.transparent = true; m.material.opacity = 0.9; } m.renderOrder = 999; m.raycast = () => {}; });
    group.add(a);
  };
  (state.axes || []).forEach(a => { if (a.visible !== false) arrow(a.dir, a.point, a.colour || '#f59e0b', a.p2 || null); });
  if (active && !(state.axes || []).some(a => a.id === state.axisId)) {
    const built = builtInAxes(mat).find(a => a.id === state.axisId);
    if (built && selection.length) arrow(built.dir, centroid(positions, selection), '#94a3b8');
  }
  if (group.children.length) { scene.add(group); owner._axisGroup = group; }
}


export function createAxisDrawer(env) {
  const layer = document.createElement('div'); layer.className = 'pk-axis-layer'; env.host.appendChild(layer);
  const marker = document.createElement('div'); marker.className = 'pk-snap-marker'; marker.hidden = true; layer.appendChild(marker);
  const hint = document.createElement('div'); hint.className = 'pk-axis-hint'; hint.hidden = true; layer.appendChild(hint);
  const handles = [0, 1].map(k => { const h = document.createElement('div'); h.className = 'pk-axis-handle'; h.dataset.end = String(k); h.hidden = true; h.title = 'Drag to move this end (it snaps to atoms; Alt: free). Turn the view and drag again to move it in depth.'; layer.appendChild(h); return h; });
  const owner = {};   // holds the preview arrow group
  let session = null, handleDrag = null, frame = 0, disposed = false;

  const rect = () => env.canvas.getBoundingClientRect();
  const off = () => env.offset?.() || [0, 0, 0];
  const toScene = p => new THREE.Vector3(p[0] + off()[0], p[1] + off()[1], p[2] + off()[2]);
  /** Cartesian point → { sx, sy (px in the canvas), z (NDC depth), depth (distance from the camera) }. */
  const project = p => {
    const cam = env.camera(), v = toScene(p), r = rect(), ndc = v.clone().project(cam);
    return { sx: (ndc.x + 1) / 2 * r.width, sy: (1 - ndc.y) / 2 * r.height, z: ndc.z, depth: v.distanceTo(cam.position) };
  };
  /** Screen point → Cartesian point at the NDC depth z. */
  const unproject = (clientX, clientY, z) => {
    const r = rect(), v = new THREE.Vector3((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1, z).unproject(env.camera());
    const o = off(); return [v.x - o[0], v.y - o[1], v.z - o[2]];
  };
  const referenceZ = () => {
    const pos = env.positions(), sel = env.selection();
    const c = sel.length ? centroid(pos, sel) : pos.length ? centroid(pos, pos.map((_, i) => i)) : [0, 0, 0];
    return project(c).z;
  };
  const screenCandidates = () => { const r = rect(); return snapCandidates(env.positions(), env.mat()).map(c => ({ ...c, ...project(c.pos) })).filter(c => c.z > -1 && c.z < 1 && c.sx >= -20 && c.sy >= -20 && c.sx <= r.width + 20 && c.sy <= r.height + 20); };
  /** Where an end goes for this mouse position: a snap point, or the given depth. */
  const placeAt = (e, cands, z) => {
    const r = rect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const snap = e.altKey ? null : nearestSnap(x, y, cands, 12);
    if (snap) return { pos: [...snap.pos], snap };
    return { pos: unproject(e.clientX, e.clientY, z), snap: null };
  };
  const showMarker = snap => {
    if (!snap) { marker.hidden = true; return; }
    marker.hidden = false; marker.style.left = `${snap.sx + env.canvas.offsetLeft}px`; marker.style.top = `${snap.sy + env.canvas.offsetTop}px`;
    marker.dataset.kind = snap.kind; marker.title = snap.kind;
  };
  const showHint = (e, text) => { if (!text) { hint.hidden = true; return; } const r = env.host.getBoundingClientRect(); hint.hidden = false; hint.textContent = text; hint.style.left = `${e.clientX - r.left + 14}px`; hint.style.top = `${e.clientY - r.top + 14}px`; };
  const preview = (p1, p2) => drawAxisOverlay(owner, env.scene(), norm([p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]]) > 1e-6 ? { axes: [{ point: p1, p2, dir: unit([p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]]), colour: '#fbbf24', visible: true }] } : null, { positions: env.positions(), offset: off() });
  const clearPreview = () => drawAxisOverlay(owner, env.scene(), null);
  const swallowClick = () => { const stop = e => { e.stopPropagation(); e.preventDefault(); }; env.host.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => env.host.removeEventListener('click', stop, true), 400); };

  // ── ✎ Draw ──
  function startDraw(done, cancelled = () => {}) {
    stopDraw();
    const cands = screenCandidates(), z0 = referenceZ();
    env.canvas.classList.add('pk-drawing-axis');
    const s = session = { start: null, end: null, cands, z0, done, cancelled };
    const hover = e => { if (s.start) return; const r = rect(); const snap = e.altKey ? null : nearestSnap(e.clientX - r.left, e.clientY - r.top, cands, 12); showMarker(snap); };
    const down = e => {
      if (e.button !== 0 || e.target !== env.canvas) return;
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
      const at = placeAt(e, cands, z0); s.start = at.pos; s.startZ = at.snap ? at.snap.z : z0; s.end = at.pos;
      showMarker(at.snap);
    };
    const move = e => {
      if (!s.start) { hover(e); return; }
      const at = placeAt(e, cands, s.startZ); let end = at.pos, lock = null;
      if (e.shiftKey) { const l = lockDirection([end[0] - s.start[0], end[1] - s.start[1], end[2] - s.start[2]], env.mat()); end = [s.start[0] + l.vec[0], s.start[1] + l.vec[1], s.start[2] + l.vec[2]]; lock = l.axis; }
      s.end = end; showMarker(e.shiftKey ? null : at.snap); preview(s.start, end);
      const len = norm([end[0] - s.start[0], end[1] - s.start[1], end[2] - s.start[2]]);
      showHint(e, `${len.toFixed(2)} Å${lock ? ` · along ${lock}` : ''}${at.snap && !e.shiftKey ? ` · ${at.snap.kind}` : ''}`);
    };
    const up = e => {
      if (!s.start || e.button !== 0) return;
      e.preventDefault(); e.stopPropagation(); swallowClick();
      const p1 = s.start, p2 = s.end; stopDraw();
      if (norm([p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]]) < 0.05) { cancelled('The axis is too short: drag from one end to the other.'); return; }
      done(p1, p2);
    };
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stopDraw(); cancelled('Drawing cancelled.'); } };
    s.listeners = [[env.host, 'pointerdown', down, true], [env.host, 'mousedown', stopMouse, true], [window, 'pointermove', move, false], [window, 'pointerup', up, true], [window, 'keydown', key, true]];
    s.listeners.forEach(([t, type, fn, cap]) => t.addEventListener(type, fn, cap));
  }
  // the viewers turn the view on mousedown: keep the mouse to the drawing while it is on
  function stopMouse(e) { if (session && e.target === env.canvas && e.button === 0) { e.stopPropagation(); e.stopImmediatePropagation?.(); } }
  function stopDraw() {
    if (!session) return;
    session.listeners?.forEach(([t, type, fn, cap]) => t.removeEventListener(type, fn, cap));
    session = null; marker.hidden = true; hint.hidden = true; env.canvas.classList.remove('pk-drawing-axis'); clearPreview();
  }

  // ── handles on the axis in use ──
  const activeAxis = () => { const st = env.state(); return (st?.axes || []).find(a => a.id === st.axisId) || null; };
  function placeHandles() {
    frame = disposed ? 0 : requestAnimationFrame(placeHandles);
    const axis = env.active() && !session ? activeAxis() : null;
    if (!axis || axis.visible === false) { handles.forEach(h => { h.hidden = true; }); return; }
    const ends = axisEnds(axis, 4);
    ends.forEach((p, k) => {
      const s = project(p), h = handles[k];
      h.hidden = !(s.z > -1 && s.z < 1); h.style.left = `${s.sx + env.canvas.offsetLeft}px`; h.style.top = `${s.sy + env.canvas.offsetTop}px`;
      h.style.borderColor = axis.colour || '#f59e0b';
    });
  }
  handles.forEach(h => h.addEventListener('pointerdown', e => {
    const axis = activeAxis(); if (!axis || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); h.setPointerCapture?.(e.pointerId);
    const k = Number(h.dataset.end), ends = axisEnds(axis, 4);
    handleDrag = { axis, k, ends: ends.map(p => [...p]), z: project(ends[k]).z, cands: screenCandidates(), id: e.pointerId };
    h.classList.add('dragging');
  }));
  const handleMove = e => {
    const d = handleDrag; if (!d || e.pointerId !== d.id) return;
    const at = placeAt(e, d.cands, d.z), other = d.ends[1 - d.k];
    if (norm([at.pos[0] - other[0], at.pos[1] - other[1], at.pos[2] - other[2]]) < 0.05) return;
    d.ends[d.k] = at.pos; showMarker(at.snap);
    const next = axisFromEnds(d.ends[0], d.ends[1], d.axis.name, d.axis.kind || 'drawn');
    Object.assign(d.axis, { point: next.point, dir: next.dir, p2: next.p2 });
    env.changed(false);
    showHint(e, `${norm([d.ends[1][0] - d.ends[0][0], d.ends[1][1] - d.ends[0][1], d.ends[1][2] - d.ends[0][2]]).toFixed(2)} Å${at.snap ? ` · ${at.snap.kind}` : ''}`);
  };
  const handleUp = e => { const d = handleDrag; if (!d || e.pointerId !== d.id) return; handleDrag = null; marker.hidden = true; hint.hidden = true; handles.forEach(h => h.classList.remove('dragging')); env.changed(true); };
  window.addEventListener('pointermove', handleMove); window.addEventListener('pointerup', handleUp);
  frame = requestAnimationFrame(placeHandles);

  return {
    startDraw, stopDraw, drawing: () => Boolean(session),
    /** A new user axis from two Cartesian end points, added to the move state and made the axis in use. */
    addAxis(p1, p2, kind = 'drawn') {
      const st = env.state(); const n = st.axes.length;
      const axis = { ...axisFromEnds(p1, p2, `Axis ${n + 1}`, kind), id: `u${Date.now().toString(36)}${n}`, colour: AXIS_COLOURS[n % AXIS_COLOURS.length], visible: true };
      st.axes.push(axis); st.axisId = axis.id; env.changed(true); return axis;
    },
    dispose() { disposed = true; cancelAnimationFrame(frame); stopDraw(); window.removeEventListener('pointermove', handleMove); window.removeEventListener('pointerup', handleUp); layer.remove(); },
  };
}
