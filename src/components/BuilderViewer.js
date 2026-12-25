// 3D viewer for the Structure Builder: ball-and-stick atoms and bonds (instanced, so thousands of atoms stay fast),
// the cell, selection (click, shift-click, rectangle drag), moving and turning the selected atoms with the mouse while
// the bonds update, clicking bonds, and overlays (cut planes, adsorption sites, symmetry elements, ghost atoms).
import * as THREE from 'three';
import { ELEMENTS } from '../data/elements.js';
import { atomColour } from '../lib/atomColours.js';
import { attachViewTools } from '../lib/viewTools.js';
import { shiftPositions } from '../lib/toolRail.js';
import { buildToolDock, cameraBasisOf, pickAtomsWith } from '../lib/vestaStyle.js';
import { createAxisDrawer, drawAxisOverlay } from '../lib/axisDraw.js';
import { defaultMoveState, dragTransform, resolveAxis } from '../lib/transformTools.js';
import { createDragReadout } from '../lib/toolRail.js';

const UP = new THREE.Vector3(0, 0, 1);
const PERSPECTIVE_FOV = 40, PARALLEL_FOV = 3;
const radiusOf = el => Math.max(0.2, Math.min(0.75, 0.42 * (ELEMENTS[el]?.r ?? 1)));

export class BuilderViewer {
  constructor(canvas, hooks = {}) {
    this.canvas = canvas;
    this.container = canvas.parentElement;
    this.hooks = hooks;
    this.mode = 'select';
    this.model = null;
    this.bonds = [];
    this.selection = new Set();
    this.selectedBond = -1;
    this.overlays = {};
    this.drag = null;
    this.isLight = document.documentElement.classList.contains('light-mode');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 2000);
    this.camera.up.copy(UP);
    this.target = new THREE.Vector3();
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    this.key = new THREE.DirectionalLight(0xffffff, 0.95);
    this.scene.add(this.key);
    this.fill = new THREE.DirectionalLight(0x99bbff, 0.3);
    this.scene.add(this.fill);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.overlayRoot = new THREE.Group(); this.scene.add(this.overlayRoot);
    this.sphere = new THREE.SphereGeometry(1, 20, 14);
    this.cylinder = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
    this.raycaster = new THREE.Raycaster();
    this.rect = document.createElement('div');
    this.rect.className = 'bv-rect'; this.rect.hidden = true;
    this.container.appendChild(this.rect);
    this._bindEvents();
    this.setTheme(this.isLight);
    this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(this.container);
    this.resize();
    this.parallel = false;
    // the tool rail every viewer shares (Select · Move · Delete · Measure · Undo · View), on the left edge
    this.locked = false;
    this.moveState = defaultMoveState();
    this.readout = createDragReadout(this.container);
    this._escDrag = e => { if (e.key === 'Escape' && this.cancelGrab()) { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener('keydown', this._escDrag, true);
    const moveState = () => { const axes = this.hooks.getAxes?.(); if (axes) this.moveState.axes = axes; return this.moveState; };
    this.toolDock = buildToolDock(this, {
      moveState,
      positions: () => (this.model?.atoms || []).map(a => [a.x, a.y, a.z]),
      cell: () => this.model?.mat || null,
      moveTo: moved => this.hooks.onMoveEnd?.(moved),
      cameraBasis: () => cameraBasisOf(this.camera),
      pickAtoms: (n, done, progress) => pickAtomsWith(fn => { this.pickHandler = fn; this.canvas.classList.toggle('bv-picking', Boolean(fn)); }, n, done, progress),
      redrawAxes: () => { this._drawer(); this.redrawAxes(); },
      axesChanged: () => this.hooks.onAxesChange?.(this.moveState.axes),
      drawAxis: (done, cancelled) => this._drawer().startDraw(done, cancelled),
      addAxis: (p1, p2, kind) => this._drawer().addAxis(p1, p2, kind),
      edit: () => 'inplace',
      caps: () => ({ move: true, delete: true, element: typeof this.hooks.onChangeElement === 'function', freeze: typeof this.hooks.onFreeze === 'function' }),
      hasStructure: () => Boolean(this.model?.atoms.length),
      selection: () => [...this.selection],
      setSelection: indices => this.setSelection(indices),
      elements: () => (this.model?.atoms || []).map(a => a.el),
      mode: () => this.mode,
      setMode: mode => { this.setMode(mode); this.hooks.onModeChange?.(mode); },
      canUndo: () => Boolean(this.hooks.canUndo?.()),
      undo: () => this.hooks.undo?.(),
      canRedo: () => Boolean(this.hooks.canRedo?.()),
      redo: () => this.hooks.redo?.(),
      remove: () => this.hooks.onDelete?.([...this.selection]),
      shift: v => this.hooks.onMoveEnd?.(shiftPositions(this.model.atoms, [...this.selection], v)),
      changeElement: sym => this.hooks.onChangeElement?.(sym),
      freeze: on => this.hooks.onFreeze?.(on),
      knownElement: sym => Boolean(ELEMENTS[sym]),
      locked: () => this.locked,
      setLocked: on => this.setLocked(on),
      source: () => null,
    }, {
      along: which => this.viewAlong(which),
      reset: () => this.viewAlong('reset'),
      png: () => { const a = document.createElement('a'); a.href = this.snapshot(); a.download = `${this.hooks.fileName?.() || 'structure'}.png`; a.click(); },
    });
    this.viewTools = attachViewTools(this, {
      group: 'builder', host: this.container, scaleCorner: 'right', dock: this.toolDock.dock, dockSlot: this.toolDock.rail.measureSlot,
      structure: () => {
        const m = this.model;
        if (!m?.atoms.length) return null;
        let inv = null;
        if (m.mat) { const [[a, b, c], [d, e, f], [g, h, i]] = m.mat, det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
          inv = [[(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det], [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det], [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det]]; }
        const len = k => (m.mat ? Math.hypot(m.mat[0][k], m.mat[1][k], m.mat[2][k]) : 10);
        return { mat: m.mat || null, cell: { a: len(0), b: len(1), c: len(2) },
          atoms: m.atoms.map(t => ({ sym: t.el, x: t.x, y: t.y, z: t.z, ...(inv ? { fx: inv[0][0] * t.x + inv[0][1] * t.y + inv[0][2] * t.z, fy: inv[1][0] * t.x + inv[1][1] * t.y + inv[1][2] * t.z, fz: inv[2][0] * t.x + inv[2][1] * t.y + inv[2][2] * t.z } : {}) })) };
      },
      centre: () => ({ x: 0, y: 0, z: 0 }),
      distance: () => this.camera.position.distanceTo(this.target),
      isParallel: () => this.parallel,
      setParallel: on => this.setParallel(on),
      setPick: fn => { this.pickHandler = fn; this.canvas.classList.toggle('bv-picking', Boolean(fn)); },
    });
    this._loop = () => { this.anim = requestAnimationFrame(this._loop); this._render(); };
    this._loop();
  }

  setTheme(isLight) {
    this.isLight = isLight;
    this.renderer.setClearColor(isLight ? 0xf7f8fa : 0x0b0e14, 1);
    if (this.cellLines) this.cellLines.material.color.set(isLight ? 0x8a94a6 : 0x3d5a80);
  }

  /** 'select' (click, box, drag the selection), 'move' (drag the selection; dragging elsewhere turns the view) or 'view'. */
  setMode(mode) { this.mode = mode; this.canvas.dataset.mode = mode; this.toolDock?.rail.update(true); this.redrawAxes?.(); }

  /** Lock the view: no turning or panning; a drag draws a selection box (zoom still works). */
  /** The 3D axis drawer (✎ Draw and the end handles), made on first use. */
  _drawer() {
    return this.axisDrawer ||= createAxisDrawer({
      host: this.container, canvas: this.canvas, camera: () => this.camera, scene: () => this.scene, offset: () => [0, 0, 0],
      positions: () => (this.model?.atoms || []).map(a => [a.x, a.y, a.z]), mat: () => this.model?.mat || null, selection: () => [...this.selection],
      state: () => { const axes = this.hooks.getAxes?.(); if (axes) this.moveState.axes = axes; return this.moveState; },
      active: () => this.mode === 'move' && this.moveState.mode === 'axis',
      changed: final => { this.redrawAxes(); this.toolDock?.rail.refreshAxes?.(); if (final) this.hooks.onAxesChange?.(this.moveState.axes); },
    });
  }

  /** Draw the user's axes (and the axis in use while Move · Axis is on) as arrows. */
  redrawAxes() {
    const st = this.hooks.getAxes ? { ...this.moveState, axes: this.hooks.getAxes() || [] } : this.moveState;
    const sel = [...this.selection], pos = (this.model?.atoms || []).map(a => [a.x, a.y, a.z]);
    drawAxisOverlay(this, this.scene, st, { mat: this.model?.mat || null, positions: pos, selection: sel, active: this.mode === 'move' && st.mode === 'axis' });
  }

  setLocked(on) { this.locked = Boolean(on); this.canvas.dataset.locked = String(this.locked); this.hooks.onLockChange?.(this.locked); this.toolDock?.rail.update(true); }

  resize() {
    const w = this.container.clientWidth || 400, h = this.container.clientHeight || 400;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = `${w}px`; this.canvas.style.height = `${h}px`;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  /** Orthographic look: a very narrow lens from far away (same framing, sizes almost independent of depth). */
  setParallel(on) {
    on = Boolean(on);
    if (on === this.parallel) return;
    const t = f => Math.tan(f * Math.PI / 360), k = on ? t(PERSPECTIVE_FOV) / t(PARALLEL_FOV) : t(PARALLEL_FOV) / t(PERSPECTIVE_FOV);
    this.parallel = on;
    this.camera.fov = on ? PARALLEL_FOV : PERSPECTIVE_FOV;
    const off = this.camera.position.clone().sub(this.target).multiplyScalar(k);
    this.camera.position.copy(this.target).add(off);
    this.camera.updateProjectionMatrix();
    this.viewTools?.renderPanel();
  }

  _render() {
    // clipping planes that hug the structure, so the depth buffer stays precise at any camera distance
    const d = this.camera.position.distanceTo(this.target), s = this._sphere, R = (s ? this.target.distanceTo(s.center) + s.radius : 50) * 1.2 + 5;
    this.camera.near = Math.max(0.05, d - R); this.camera.far = d + R;
    this.camera.updateProjectionMatrix();
    this.key.position.copy(this.camera.position).add(new THREE.Vector3(5, 8, 10));
    this.fill.position.copy(this.camera.position).multiplyScalar(-1);
    this.renderer.render(this.scene, this.camera);
    this.toolDock?.rail.update();
  }

  // ─── content ──────────────────────────────────────────────────────────────
  /** model: structure model; bonds: [{ i, j, v, order, hidden? }] from findBonds(model, { includeHidden: true }). */
  setModel(model, bonds, { fit = false } = {}) {
    const first = !this.model;
    this.model = model; this.bonds = bonds || [];
    this.selection = new Set([...this.selection].filter(i => i < model.atoms.length));
    if (this.selectedBond >= this.bonds.length) this.selectedBond = -1;
    this._rebuild();
    this.redrawAxes();
    this._sphere = this._bounds().getBoundingSphere(new THREE.Sphere());
    if (fit || first) this.fit();
    this.toolDock?.setEmpty(!model.atoms.length);
    this.viewTools?.refresh();
  }

  _clear(group) { while (group.children.length) { const c = group.children.pop(); c.geometry?.dispose?.(); if (c.material && c.material !== this.atomMat) c.material.dispose?.(); } }

  _rebuild() {
    this._clear(this.root);
    const m = this.model;
    if (!m) return;
    const byEl = new Map();
    m.atoms.forEach((a, i) => { if (!byEl.has(a.el)) byEl.set(a.el, []); byEl.get(a.el).push(i); });
    this.atomMeshes = [];
    this.instanceOf = new Array(m.atoms.length);
    const dummy = new THREE.Object3D();
    byEl.forEach((idx, el) => {
      const mat = new THREE.MeshPhongMaterial({ color: new THREE.Color(atomColour(el)), shininess: 70, specular: 0x333333 });
      const mesh = new THREE.InstancedMesh(this.sphere, mat, idx.length);
      mesh.userData = { kind: 'atoms', atoms: idx };
      idx.forEach((i, k) => { const a = m.atoms[i], r = radiusOf(a.el); dummy.position.set(a.x, a.y, a.z); dummy.scale.setScalar(r); dummy.updateMatrix(); mesh.setMatrixAt(k, dummy.matrix); this.instanceOf[i] = [mesh, k]; });
      mesh.instanceMatrix.needsUpdate = true;
      this.root.add(mesh); this.atomMeshes.push(mesh);
    });
    this._buildBonds();
    this._buildHalos();
    this._buildCell();
  }

  _buildBonds() {
    if (this.bondMesh) { this.root.remove(this.bondMesh); this.bondMesh.material.dispose(); this.bondMesh.dispose?.(); }
    const m = this.model, shown = this.bonds.map((b, k) => [b, k]).filter(([b]) => !b.hidden);
    this.bondIndex = [];
    const total = shown.reduce((s, [b]) => s + 2 * Math.min(3, Math.max(1, b.order || 1)), 0);
    const mesh = new THREE.InstancedMesh(this.cylinder, new THREE.MeshPhongMaterial({ shininess: 40 }), Math.max(1, total));
    mesh.count = total;
    const dummy = new THREE.Object3D(), col = new THREE.Color(), dir = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    let k = 0;
    shown.forEach(([b, bi]) => {
      const a = m.atoms[b.i], c = m.atoms[b.j];
      const p = new THREE.Vector3(a.x, a.y, a.z), v = new THREE.Vector3(...b.v);
      const q = new THREE.Vector3(c.x, c.y, c.z);
      const order = Math.min(3, Math.max(1, b.order || 1)), rad = order === 1 ? 0.1 : 0.055, sel = bi === this.selectedBond;
      // double and triple bonds: parallel sticks, offset perpendicular to the bond
      const side = new THREE.Vector3().crossVectors(v, Math.abs(v.z) < 0.9 * v.length() ? UP : new THREE.Vector3(1, 0, 0)).normalize();
      const offsets = order === 1 ? [0] : order === 2 ? [-0.09, 0.09] : [-0.13, 0, 0.13];
      [[p, v.clone().multiplyScalar(0.5), a.el], [q, v.clone().multiplyScalar(-0.5), c.el]].forEach(([start, half, el]) => {
        const L = half.length();
        dir.copy(half).normalize();
        offsets.forEach(o => {
          dummy.position.copy(start).addScaledVector(half, 0.5).addScaledVector(side, o);
          dummy.quaternion.setFromUnitVectors(Y, dir);
          dummy.scale.set(sel ? rad * 1.8 : rad, L, sel ? rad * 1.8 : rad);
          dummy.updateMatrix();
          mesh.setMatrixAt(k, dummy.matrix);
          mesh.setColorAt(k, sel ? col.set(0xffb020) : col.set(atomColour(el)));
          this.bondIndex[k] = bi; k++;
        });
      });
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.userData = { kind: 'bonds' };
    this.bondMesh = mesh;
    this.root.add(mesh);
  }

  _buildHalos() {
    if (this.haloMesh) { this.root.remove(this.haloMesh); this.haloMesh.material.dispose(); }
    if (this.fixedMesh) { this.root.remove(this.fixedMesh); this.fixedMesh.material.dispose(); }
    const m = this.model, sel = [...this.selection], fixed = m.atoms.map((a, i) => (a.move?.includes(false) ? i : -1)).filter(i => i >= 0);
    const make = (list, color, scale, opacity) => {
      const mesh = new THREE.InstancedMesh(this.sphere, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), Math.max(1, list.length));
      mesh.count = list.length;
      const d = new THREE.Object3D();
      list.forEach((i, k) => { const a = m.atoms[i]; d.position.set(a.x, a.y, a.z); d.scale.setScalar(radiusOf(a.el) * scale); d.updateMatrix(); mesh.setMatrixAt(k, d.matrix); });
      mesh.instanceMatrix.needsUpdate = true; mesh.userData = { kind: 'halo' }; mesh.raycast = () => {};
      this.root.add(mesh);
      return mesh;
    };
    this.haloMesh = make(sel, 0x22d3ee, 1.45, 0.38);
    this.fixedMesh = make(fixed, 0xef4444, 1.25, 0.22);
  }

  _buildCell() {
    if (this.cellLines) { this.root.remove(this.cellLines); this.cellLines.geometry.dispose(); }
    this.cellLines = null;
    const m = this.model;
    if (!m.mat) return;
    const a = new THREE.Vector3(m.mat[0][0], m.mat[1][0], m.mat[2][0]), b = new THREE.Vector3(m.mat[0][1], m.mat[1][1], m.mat[2][1]), c = new THREE.Vector3(m.mat[0][2], m.mat[1][2], m.mat[2][2]);
    const O = new THREE.Vector3(), corners = [O, a, b, c, a.clone().add(b), a.clone().add(c), b.clone().add(c), a.clone().add(b).add(c)];
    const E = [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4], [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7]];
    const g = new THREE.BufferGeometry().setFromPoints(E.flatMap(([i, j]) => [corners[i], corners[j]]));
    this.cellLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: this.isLight ? 0x8a94a6 : 0x3d5a80 }));
    this.cellLines.raycast = () => {};
    this.root.add(this.cellLines);
  }

  setSelection(indices, { silent = false } = {}) {
    this.selection = new Set(indices);
    if (this.model) this._buildHalos();
    if (!silent) this.hooks.onSelectionChange?.([...this.selection]);
    if (this.mode === 'move' && this.moveState?.mode === 'axis') this.redrawAxes();
  }

  setSelectedBond(k) { this.selectedBond = k; if (this.model) this._buildBonds(); }

  // ─── overlays ─────────────────────────────────────────────────────────────
  /** name: 'planes' [{ points, color, opacity }], 'sites' [{ p, color, label, active }], 'symmetry' { centre, axes, mirrors, inversion }, 'ghost' { atoms, opacity }. */
  setOverlay(name, data) {
    if (this.overlays[name]) { this.overlayRoot.remove(this.overlays[name]); this._clear(this.overlays[name]); }
    delete this.overlays[name];
    if (!data) return;
    const g = new THREE.Group();
    if (name === 'planes') data.forEach(pl => {
      if (pl.points.length < 3) return;
      const pts = pl.points.map(p => new THREE.Vector3(...p)), c = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
      const pos = [];
      for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; pos.push(c.x, c.y, c.z, p.x, p.y, p.z, q.x, q.y, q.z); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: pl.color || 0xf59e0b, transparent: true, opacity: pl.opacity ?? 0.35, side: THREE.DoubleSide, depthWrite: false }));
      mesh.raycast = () => {}; g.add(mesh);
      const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: pl.color || 0xf59e0b }));
      edge.raycast = () => {}; g.add(edge);
    });
    if (name === 'sites') data.forEach((s, k) => {
      const mesh = new THREE.Mesh(this.sphere, new THREE.MeshBasicMaterial({ color: s.color || 0x10b981, transparent: true, opacity: s.active ? 0.95 : 0.6, depthTest: false }));
      mesh.position.set(...s.p); mesh.scale.setScalar(s.active ? 0.32 : 0.2); mesh.renderOrder = 5; mesh.userData = { kind: 'site', site: k };
      g.add(mesh);
    });
    if (name === 'symmetry') {
      const c = new THREE.Vector3(...data.centre), L = data.size || 4;
      (data.axes || []).forEach(ax => {
        const d = new THREE.Vector3(...ax.axis).normalize().multiplyScalar(L);
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([c.clone().sub(d), c.clone().add(d)]), new THREE.LineBasicMaterial({ color: ax.order >= 3 ? 0xe11d48 : 0x2563eb }));
        line.raycast = () => {}; g.add(line);
      });
      (data.mirrors || []).forEach(n => {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(L * 0.9, 40), new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
        disc.position.copy(c); disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...n).normalize()); disc.raycast = () => {};
        g.add(disc);
      });
      if (data.inversion) { const s = new THREE.Mesh(this.sphere, new THREE.MeshBasicMaterial({ color: 0x111827 })); s.position.copy(c); s.scale.setScalar(0.12); s.raycast = () => {}; g.add(s); }
    }
    if (name === 'ghost') {
      const byEl = new Map(); data.atoms.forEach(a => { if (!byEl.has(a.el)) byEl.set(a.el, []); byEl.get(a.el).push(a); });
      const d = new THREE.Object3D();
      byEl.forEach((list, el) => {
        const mesh = new THREE.InstancedMesh(this.sphere, new THREE.MeshPhongMaterial({ color: new THREE.Color(atomColour(el)), transparent: true, opacity: data.opacity ?? 0.25, depthWrite: false }), list.length);
        list.forEach((a, k) => { d.position.set(a.x, a.y, a.z); d.scale.setScalar(radiusOf(el) * (a.highlight ? 1.15 : 0.85)); d.updateMatrix(); mesh.setMatrixAt(k, d.matrix); });
        mesh.instanceMatrix.needsUpdate = true; mesh.raycast = () => {};
        g.add(mesh);
      });
      if (data.cell) {
        const [a, b, c] = data.cell.map(v => new THREE.Vector3(...v)), O = new THREE.Vector3(...(data.origin || [0, 0, 0]));
        const corners = [O, O.clone().add(a), O.clone().add(b), O.clone().add(c), O.clone().add(a).add(b), O.clone().add(a).add(c), O.clone().add(b).add(c), O.clone().add(a).add(b).add(c)];
        const E = [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [2, 4], [2, 6], [3, 5], [3, 6], [4, 7], [5, 7], [6, 7]];
        const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(E.flatMap(([i, j]) => [corners[i], corners[j]])), new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.4, gapSize: 0.25 }));
        lines.computeLineDistances(); lines.raycast = () => {}; g.add(lines);
      }
    }
    this.overlays[name] = g;
    this.overlayRoot.add(g);
  }

  // ─── camera ───────────────────────────────────────────────────────────────
  _bounds() {
    const pts = [];
    if (this.model?.atoms.length) this.model.atoms.forEach(a => pts.push(new THREE.Vector3(a.x, a.y, a.z)));
    if (this.model?.mat) { const m = this.model.mat; [[0, 0, 0], [1, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach(f => pts.push(new THREE.Vector3(m[0][0] * f[0] + m[0][1] * f[1] + m[0][2] * f[2], m[1][0] * f[0] + m[1][1] * f[1] + m[1][2] * f[2], m[2][0] * f[0] + m[2][1] * f[1] + m[2][2] * f[2]))); }
    Object.values(this.overlays).forEach(g => g.traverse(o => { if (o.position && o !== g && o.type === 'Mesh') pts.push(o.position.clone()); }));
    if (!pts.length) pts.push(new THREE.Vector3());
    const box = new THREE.Box3().setFromPoints(pts);
    return box;
  }

  fit(direction = null) {
    this.resize();   // the pane may just have been created or resized
    const box = this._bounds(), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length() || 10;
    this.target.copy(c);
    const dir = direction ? new THREE.Vector3(...direction).normalize() : this.camera.position.clone().sub(this.target).normalize();
    if (!direction && (!Number.isFinite(dir.x) || dir.length() < 0.5)) dir.set(0.55, -0.75, 0.38).normalize();
    const dist = size / (2 * Math.tan((this.camera.fov * Math.PI) / 360)) * 1.05 / Math.min(1, this.camera.aspect || 1);
    this.camera.position.copy(c).addScaledVector(dir, Math.max(dist, 4));
    if (direction && Math.abs(dir.dot(UP)) > 0.99) this.camera.up.set(0, 1, 0); else this.camera.up.copy(UP);
    this.camera.lookAt(this.target);
  }

  /** Look along a cell axis ('a', 'b', 'c'), down onto the surface ('top') or reset. */
  viewAlong(which) {
    const m = this.model?.mat;
    if (which === 'reset' || !m) return this.fit([0.55, -0.75, 0.38]);
    const col = k => [m[0][k], m[1][k], m[2][k]];
    const v = { a: col(0), b: col(1), c: col(2) }[which];
    if (which === 'top') { const a = col(0), b = col(1); return this.fit([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]); }
    this.fit(v.map(x => -x));
  }

  _orbit(dx, dy) {
    const off = this.camera.position.clone().sub(this.target);
    const right = new THREE.Vector3().crossVectors(this.camera.up, off).normalize();
    const q1 = new THREE.Quaternion().setFromAxisAngle(this.camera.up, -dx * 0.008);
    const q2 = new THREE.Quaternion().setFromAxisAngle(right, -dy * 0.008);
    off.applyQuaternion(q1).applyQuaternion(q2);
    this.camera.up.applyQuaternion(q2);
    this.camera.position.copy(this.target).add(off);
    this.camera.lookAt(this.target);
  }

  _pan(dx, dy) {
    // one pixel of mouse travel moves the view by one pixel
    const dist = this.camera.position.distanceTo(this.target), s = 2 * dist * Math.tan(this.camera.fov * Math.PI / 360) / (this.canvas.clientHeight || 600);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0), up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
    const d = right.multiplyScalar(-dx * s).add(up.multiplyScalar(dy * s));
    this.camera.position.add(d); this.target.add(d);
  }

  // ─── picking and mouse ────────────────────────────────────────────────────
  _ndc(e) { const r = this.canvas.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }

  pick(e) {
    this.raycaster.setFromCamera(this._ndc(e), this.camera);
    const sites = this.overlays.sites ? this.raycaster.intersectObjects(this.overlays.sites.children, false) : [];
    if (sites.length) return { kind: 'site', site: sites[0].object.userData.site };
    const hits = this.raycaster.intersectObjects([...(this.atomMeshes || []), ...(this.bondMesh ? [this.bondMesh] : [])], false);
    if (!hits.length) return null;
    const h = hits[0];
    if (h.object.userData.kind === 'atoms') return { kind: 'atom', index: h.object.userData.atoms[h.instanceId], point: h.point };
    if (h.object.userData.kind === 'bonds') return { kind: 'bond', index: this.bondIndex[h.instanceId], point: h.point };
    return null;
  }

  /** Screen position (px, relative to the canvas) of a point. */
  project(p) { const v = new THREE.Vector3(...p).project(this.camera), r = this.canvas.getBoundingClientRect(); return [(v.x + 1) / 2 * r.width, (1 - v.y) / 2 * r.height, v.z]; }

  _bindEvents() {
    const c = this.canvas;
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      this.hooks.onPointerDown?.();
      c.setPointerCapture(e.pointerId);
      const hit = e.button === 0 ? this.pick(e) : null;
      const r = c.getBoundingClientRect();
      this.drag = { x: e.clientX, y: e.clientY, x0: e.clientX - r.left, y0: e.clientY - r.top, button: e.button, hit, moved: false, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey };
      if (e.button === 0 && (this.mode === 'select' || this.mode === 'move') && hit?.kind === 'atom' && this.selection.has(hit.index) && !this.pickHandler && !this.hooks.lockMove?.()) {
        // grab the selection: move (drag) or turn (shift-drag) it
        const cen = [...this.selection].reduce((s, i) => s.add(new THREE.Vector3(this.model.atoms[i].x, this.model.atoms[i].y, this.model.atoms[i].z)), new THREE.Vector3()).multiplyScalar(1 / this.selection.size);
        const normal = this.camera.getWorldDirection(new THREE.Vector3());
        this.drag.grab = { plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point), start: hit.point.clone(), centre: cen, turn: e.shiftKey && this.mode !== 'move', cx: e.clientX, cy: e.clientY, snap: e.shiftKey, how: this.mode === 'move' ? this.moveState.mode : 'translate', base: this.model.atoms.map(a => [a.x, a.y, a.z]), total: new THREE.Vector3(), quat: new THREE.Quaternion() };
      }
    });
    c.addEventListener('pointermove', e => {
      const d = this.drag;
      if (!d) { this._hover(e); return; }
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.abs(e.clientX - d.x0 - c.getBoundingClientRect().left) + Math.abs(e.clientY - d.y0 - c.getBoundingClientRect().top) > 3) d.moved = true;
      d.x = e.clientX; d.y = e.clientY;
      if (!this.locked && (d.button === 2 || d.button === 1 || (d.button === 0 && this.mode === 'view' && d.shift))) { this._pan(dx, dy); this.hooks.onCamera?.(this); return; }
      if (d.grab) { this._dragSelection(e, d); return; }
      // a box: drag from empty space in Select mode, or any drag while the view is locked
      if (d.button === 0 && this.mode !== 'view' && (this.mode === 'select' || this.locked) && (!d.hit || this.locked) && d.moved && !this.pickHandler) {
        const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        Object.assign(this.rect.style, { left: `${Math.min(x, d.x0)}px`, top: `${Math.min(y, d.y0)}px`, width: `${Math.abs(x - d.x0)}px`, height: `${Math.abs(y - d.y0)}px` });
        this.rect.hidden = false; d.rect = [Math.min(x, d.x0), Math.min(y, d.y0), Math.max(x, d.x0), Math.max(y, d.y0)];
        return;
      }
      if (d.button === 0 && !this.locked) { this._orbit(dx, dy); this.hooks.onCamera?.(this); }
    });
    const end = e => {
      const d = this.drag; this.drag = null;
      if (!d) return;
      this.rect.hidden = true;
      if (d.grab && d.moved) { this._finishGrab(d, e); return; }
      if (d.rect) { this._rectSelect(d.rect, d); return; }
      if (d.moved || d.button !== 0) return;
      const hit = d.hit;
      if (hit?.kind === 'site') { this.hooks.onSiteClick?.(hit.site); return; }
      if (hit?.kind === 'bond') { this.selectedBond = hit.index; this._buildBonds(); this.hooks.onBondClick?.(hit.index, e); return; }
      if (this.selectedBond >= 0 && !hit) { this.selectedBond = -1; this._buildBonds(); this.hooks.onBondClick?.(-1, e); }
      if (hit?.kind === 'atom' && this.pickHandler) { this.pickHandler(hit.index); return; }   // measuring
      if (this.mode === 'view') return;   // View: clicks only look, they do not change the selection
      if (hit?.kind === 'atom') {
        this.hooks.onAtomClick?.(hit.index, e);
        if (d.shift || d.ctrl) { const s = new Set(this.selection); if (s.has(hit.index)) s.delete(hit.index); else s.add(hit.index); this.setSelection([...s]); }
        else this.setSelection([hit.index]);
      } else if (!d.shift && !d.ctrl && this.mode === 'select') this.setSelection([]);
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const off = this.camera.position.clone().sub(this.target), f = Math.exp(e.deltaY * 0.0012);
      off.multiplyScalar(Math.min(Math.max(f, 0.5), 2));
      const min = this.parallel ? 1.5 * Math.tan(PERSPECTIVE_FOV * Math.PI / 360) / Math.tan(PARALLEL_FOV * Math.PI / 360) : 1.5;
      if (off.length() < min) off.setLength(min);
      this.camera.position.copy(this.target).add(off);
      this.hooks.onCamera?.(this);
    }, { passive: false });
  }

  _hover(e) {
    if (this._hoverPending) return;
    this._hoverPending = true;
    requestAnimationFrame(() => {
      this._hoverPending = false;
      const h = this.pick(e);
      this.canvas.style.cursor = h?.kind === 'atom' && this.selection.has(h.index) && this.mode !== 'view' ? 'move' : h && this.mode !== 'view' ? 'pointer' : this.mode === 'select' ? 'crosshair' : 'grab';
      this.hooks.onHover?.(h, e);
    });
  }

  _rectSelect([x0, y0, x1, y1], d) {
    const picked = this.model.atoms.map((a, i) => [i, this.project([a.x, a.y, a.z])]).filter(([, [x, y, z]]) => z < 1 && x >= x0 && x <= x1 && y >= y0 && y <= y1).map(([i]) => i);
    let s;
    if (d.ctrl) { s = new Set(this.selection); picked.forEach(i => s.delete(i)); }
    else if (d.shift) { s = new Set(this.selection); picked.forEach(i => s.add(i)); }
    else s = new Set(picked);
    this.setSelection([...s]);
  }

  _outside(e) { const r = this.canvas.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; }

  _dragSelection(e, d) {
    const out = this._outside(e);
    document.body.classList.toggle('sb-dragging-out', out);
    if (out && this.hooks.onDropOutside) return;   // over another window: the atoms will be copied there on release
    const g = d.grab, ray = (this.raycaster.setFromCamera(this._ndc(e), this.camera), this.raycaster.ray);
    const p = new THREE.Vector3();
    if (!ray.intersectPlane(g.plane, p)) return;
    const atoms = this.model.atoms;
    if (!g.turn && (g.how === 'rotate' || g.how === 'axis')) {
      // Move · Rotate (trackball about the selection centre) or Move · Axis (turn about the chosen axis)
      const sel = [...this.selection], st = this.moveState;
      let axis = null;
      if (g.how === 'axis') { const a = resolveAxis(st.axisId, { ...st, axes: this.hooks.getAxes?.() || st.axes }, this.model.mat || null, g.base, sel); axis = a; }
      const { moved, angle } = dragTransform(g.base, sel, { mode: g.how, dx: e.clientX - g.cx, dy: e.clientY - g.cy, camera: cameraBasisOf(this.camera), axis: axis?.dir, point: axis?.point, snap: e.shiftKey ? Number(st.angleStep) || 0 : 0 });
      moved.forEach(([i, p]) => { atoms[i].x = p[0]; atoms[i].y = p[1]; atoms[i].z = p[2]; });
      this.readout.show(e.clientX, e.clientY, `${angle >= 0 ? '' : '−'}${Math.abs(angle).toFixed(1)}°${axis ? ` about ${axis.name}` : ''}`);
      this._liveUpdate(); return;
    }
    if (g.turn) {
      const v0 = g.start.clone().sub(g.centre), v1 = p.clone().sub(g.centre);
      const axisView = this.camera.getWorldDirection(new THREE.Vector3());
      // trackball: rotation axis perpendicular to the drag, in the screen plane, plus spin about the view direction
      const dragVec = p.clone().sub(g.start);
      const axis = new THREE.Vector3().crossVectors(axisView, dragVec);
      const angle = dragVec.length() * 0.35;
      g.quat = axis.length() > 1e-6 ? new THREE.Quaternion().setFromAxisAngle(axis.normalize(), angle) : new THREE.Quaternion();
      void v0; void v1;
      this.selection.forEach(i => { const b = new THREE.Vector3(...g.base[i]).sub(g.centre).applyQuaternion(g.quat).add(g.centre); atoms[i].x = b.x; atoms[i].y = b.y; atoms[i].z = b.z; });
    } else {
      g.total = p.clone().sub(g.start);
      this.selection.forEach(i => { atoms[i].x = g.base[i][0] + g.total.x; atoms[i].y = g.base[i][1] + g.total.y; atoms[i].z = g.base[i][2] + g.total.z; });
      this.readout.show(e.clientX, e.clientY, `${g.total.length().toFixed(2)} Å`);
    }
    this._liveUpdate();
  }

  _liveUpdate() {
    // move instances, then ask the page for the bonds of the moved structure (throttled to one per frame)
    const d = new THREE.Object3D();
    this.selection.forEach(i => { const a = this.model.atoms[i], [mesh, k] = this.instanceOf[i]; d.position.set(a.x, a.y, a.z); d.scale.setScalar(radiusOf(a.el)); d.updateMatrix(); mesh.setMatrixAt(k, d.matrix); mesh.instanceMatrix.needsUpdate = true; });
    this._buildHalos();
    if (this._livePending) return;
    this._livePending = true;
    requestAnimationFrame(() => {
      this._livePending = false;
      const res = this.hooks.liveBonds?.(this.model, [...this.selection]);
      if (res) { this.bonds = res; this._buildBonds(); }
      if (this.viewTools?.records.length) this.viewTools.refresh();   // measurements follow the atoms being dragged
    });
  }

  /** Esc while dragging: put the atoms back and forget the drag. */
  cancelGrab() {
    const d = this.drag; if (!d?.grab) return false;
    this.selection.forEach(i => { [this.model.atoms[i].x, this.model.atoms[i].y, this.model.atoms[i].z] = d.grab.base[i]; });
    this.drag = null; this.readout.hide(); document.body.classList.remove('sb-dragging-out'); this._rebuild(); return true;
  }

  _finishGrab(d, e) {
    this.readout.hide();
    const g = d.grab, atoms = this.model.atoms;
    document.body.classList.remove('sb-dragging-out');
    if (e && this._outside(e) && this.hooks.onDropOutside) {
      this.selection.forEach(i => { [atoms[i].x, atoms[i].y, atoms[i].z] = g.base[i]; });
      this._rebuild();
      this.hooks.onDropOutside([...this.selection], e.clientX, e.clientY);
      return;
    }
    // put the base positions back: the page applies the move as one undoable edit
    const moved = [...this.selection].map(i => [i, [atoms[i].x, atoms[i].y, atoms[i].z]]);
    this.selection.forEach(i => { [atoms[i].x, atoms[i].y, atoms[i].z] = g.base[i]; });
    this.hooks.onMoveEnd?.(moved);
  }

  /** View direction and up vector (for linked views). */
  getView() { return { dir: this.camera.position.clone().sub(this.target).normalize().toArray(), up: this.camera.up.toArray() }; }
  setView({ dir, up }) {
    const dist = this.camera.position.distanceTo(this.target);
    this.camera.up.fromArray(up);
    this.camera.position.copy(this.target).addScaledVector(new THREE.Vector3().fromArray(dir), dist);
    this.camera.lookAt(this.target);
  }

  /** Point under the mouse, on the plane through the view centre facing the camera. */
  worldAt(clientX, clientY) {
    this.raycaster.setFromCamera(this._ndc({ clientX, clientY }), this.camera);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()), this.target);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, p) ? p.toArray() : this.target.toArray();
  }

  /** Viewer image as a PNG data URL. */
  snapshot() {
    this._render();
    const out = document.createElement('canvas'); out.width = this.canvas.width; out.height = this.canvas.height;
    const ctx = out.getContext('2d'); ctx.drawImage(this.canvas, 0, 0);
    this.viewTools?.drawScaleBar(ctx, out.width, out.height);
    return out.toDataURL('image/png');
  }

  dispose() {
    window.removeEventListener('keydown', this._escDrag, true);
    this.axisDrawer?.dispose();
    this.readout?.remove();
    this.viewTools?.dispose();
    this.toolDock?.dispose();
    cancelAnimationFrame(this.anim);
    this._ro.disconnect();
    this._clear(this.root); Object.values(this.overlays).forEach(g => this._clear(g));
    this.sphere.dispose(); this.cylinder.dispose();
    this.renderer.dispose();
    this.rect.remove();
  }
}
