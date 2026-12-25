import * as THREE from 'three';
import { VisSelectViewer } from './VisSelectViewer.js';
import { syncPeriodicEdgeAtoms } from '../lib/periodicEdgeAtoms.js';
import { atomNumbersToMeshes, meshesToAtomNumbers, supercellAtoms } from '../lib/pdosStructure.js';

// ─────────────────────────────────────────────────────────────────────────────
// 3D picking for the PDOS Analyzer (visual selection V2).
//
// Built on VisSelectViewer, so it keeps the VESTA dock, the tool rail (Select:
// All / None / Invert / By element, Shift-drag box, Lock, Measure) and bonds.
// Differences:
//   • a selection is a set of structure atoms, drawn in one colour;
//   • supercell images are real meshes; mesh k is structure atom (k mod N) + 1,
//     and picking any image picks the atom (all of its images light up);
//   • atoms without PDOS files are faded and cannot be picked;
//   • picking can be blocked (structure does not match the PDOS data);
//   • labels (off / selected / all) and a hover card with a mini PDOS.
// ─────────────────────────────────────────────────────────────────────────────

const PICK_COLOUR = 0x00d4ff;
const HIGHLIGHT_COLOUR = 0xffd400;   // hover link from the graph (groups)

export class PdosStructureViewer extends VisSelectViewer {
  constructor(canvas) {
    super(canvas);
    this.atomCount = 0;
    this.imageCount = 1;
    this.pickable = null;           // Set of atom numbers with PDOS data, or null = all
    this.pickingBlocked = false;
    this.labelMode = 'selected';    // 'off' | 'selected' | 'all'
    this.previewFor = null;         // atomNumber → { title, lines[], curve:{values, up, down}|null }
    this.onAtomsChange = null;      // (atomNumbers[]) → void
    this._picked = new Set();       // atom numbers
    this._labelKey = '';
    this._setupOverlay();
  }

  // ── Structure ────────────────────────────────────────────────────────────
  /** Draw a readPdosStructure() result, repeated na×nb×nc. Keeps the picked atoms. */
  setStructure(structure, repeats = [1, 1, 1]) {
    const keep = [...this._picked];
    const sc = supercellAtoms(structure, repeats);
    this.structure = structure;
    this.atomCount = structure.atomCount;
    this.imageCount = sc.imageCount;
    this.buildStructure({ atoms: sc.atoms, lattMat: sc.mat, name: structure.title || structure.filename });
    this.atomMeshes.forEach((mesh, k) => {
      const atom = sc.atoms[k];
      Object.assign(mesh.userData, { atomNumber: atom.unique + 1, image: atom.image, label: atom.label });
    });
    this._picked = new Set(keep.filter(n => n <= this.atomCount));
    if (this.atomColourMap) this.setAtomColours(this.atomColourMap);
    this._applyPickable();
    this._syncSelection(false);
    this._labelKey = '';
  }

  /** Atom numbers that have PDOS data (others are faded and cannot be picked). */
  setPickable(numbers) {
    this.pickable = numbers ? new Set(numbers) : null;
    if (this.pickable) this._picked = new Set([...this._picked].filter(n => this.pickable.has(n)));
    this._applyPickable();
    this._syncSelection(false);
  }

  setPickingBlocked(blocked) {
    this.pickingBlocked = Boolean(blocked);
    this.canvas.dataset.pickBlocked = this.pickingBlocked ? 'true' : 'false';
    if (this.pickingBlocked) { this._picked.clear(); this._syncSelection(false); }
  }

  setLabelMode(mode) { this.labelMode = ['off', 'selected', 'all'].includes(mode) ? mode : 'selected'; this._labelKey = ''; }

  _applyPickable() {
    this.atomMeshes.forEach(mesh => {
      const n = mesh.userData.atomNumber;
      const faded = this.pickable && !this.pickable.has(n);
      mesh.userData.faded = Boolean(faded);
      if (!mesh.material) return;
      mesh.material.transparent = Boolean(faded);
      mesh.material.opacity = faded ? 0.22 : 1;
      mesh.material.depthWrite = !faded;
      mesh.material.needsUpdate = true;
    });
  }

  // ── Selection: atom numbers ↔ meshes ───────────────────────────────────────
  _canPick(n) { return !this.pickingBlocked && n >= 1 && n <= this.atomCount && (!this.pickable || this.pickable.has(n)); }

  /** Clicked mesh (VisSelectViewer calls this with the mesh index). */
  _toggleAtom(meshIdx) {
    const n = this.atomMeshes[meshIdx]?.userData.atomNumber;
    if (!this._canPick(n)) return;
    if (this._picked.has(n)) this._picked.delete(n); else this._picked.add(n);
    this._syncSelection(true);
  }

  /** Used by the tool rail (All, None, Invert, By element) and the box: mesh indices → atoms. */
  setSelectionIndices(meshIndices) {
    if (this.pickingBlocked) return;
    this._picked = new Set(meshesToAtomNumbers(meshIndices, this.atomCount || 1).filter(n => this._canPick(n)));
    this._syncSelection(true);
  }

  /** Set the picked atoms from outside (atom numbers, 1-based). */
  setAtoms(numbers, notify = false) {
    this._picked = new Set((numbers || []).filter(n => this._canPick(n)));
    this._syncSelection(notify);
  }

  getAtoms() { return [...this._picked].sort((a, b) => a - b); }

  clearSelection() { this.setAtoms([], true); }
  selectAll() { this.setAtoms(Array.from({ length: this.atomCount }, (_, i) => i + 1), true); }

  _syncSelection(notify) {
    const meshes = atomNumbersToMeshes(this.getAtoms(), this.atomCount, this.imageCount);
    this._selOrder = meshes;
    this.selected = new Map(meshes.map((m, k) => [m, k]));
    this._refreshVisuals();
    this._labelKey = '';
    this.vesta?.rail?.update(true);
    if (notify) this.onAtomsChange?.(this.getAtoms());
    this.onSelectionChange?.(this.getSelectedIndices());
  }

  _refreshVisuals() {
    this.atomMeshes.forEach(mesh => {
      const on = this._picked?.has(mesh.userData.atomNumber);
      if (!mesh.material?.emissive) return;
      // While atoms are coloured by a value, a glow would hide that colour: picked atoms are shown by size only.
      const glow = on && !this.atomColourMap, hl = this._highlight?.has(mesh.userData.atomNumber);
      mesh.material.emissive.setHex(hl ? HIGHLIGHT_COLOUR : glow ? PICK_COLOUR : 0x000000);
      mesh.material.emissiveIntensity = hl ? 0.85 : glow ? 0.6 : 0;
      mesh.scale.setScalar(hl ? 1.45 : on ? (this.atomColourMap ? 1.4 : 1.25) : 1);
    });
    syncPeriodicEdgeAtoms(this);
  }

  // ── Labels and hover card ──────────────────────────────────────────────────
  _setupOverlay() {
    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'pdos-atom-labels';
    this.labelLayer.setAttribute('aria-hidden', 'true');
    this.container.appendChild(this.labelLayer);
    this.hoverCard = document.createElement('div');
    this.hoverCard.className = 'pdos-atom-card';
    this.hoverCard.hidden = true;
    this.container.appendChild(this.hoverCard);
    this._hoverFrame = 0;
    this._onHover = e => {
      if (this._hoverFrame) return;
      const { clientX, clientY } = e;
      this._hoverFrame = requestAnimationFrame(() => { this._hoverFrame = 0; this._hover(clientX, clientY); });
    };
    this._onLeave = () => { this.hoverCard.hidden = true; if (this._hoverAtom) this.onHoverAtom?.(0); this._hoverAtom = 0; };
    this.canvas.addEventListener('pointermove', this._onHover);
    this.canvas.addEventListener('pointerleave', this._onLeave);
    this.canvas.addEventListener('pointerdown', this._onLeave);
  }

  _hover(clientX, clientY) {
    if (this.mouse?.down || this.mouse?.rdown || !this.atomMeshes.length) { this.hoverCard.hidden = true; return; }
    const rect = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera({ x: ((clientX - rect.left) / rect.width) * 2 - 1, y: -((clientY - rect.top) / rect.height) * 2 + 1 }, this.camera);
    const hit = this.raycaster.intersectObjects(this.atomMeshes.filter(m => m.visible), false)[0];
    const n = hit?.object.userData.atomNumber;
    if (!n) { this.hoverCard.hidden = true; if (this._hoverAtom) this.onHoverAtom?.(0); this._hoverAtom = 0; return; }
    if (n !== this._hoverAtom) {
      this._hoverAtom = n; this.onHoverAtom?.(n);
      const info = this.previewFor?.(n) || { title: `Atom ${n}`, lines: [] };
      this.hoverCard.innerHTML = `<strong>${info.title}</strong>${info.lines.map(l => `<small>${l}</small>`).join('')}${info.curve ? '<canvas width="180" height="46"></canvas>' : ''}`;
      if (info.curve) drawSparkline(this.hoverCard.querySelector('canvas'), info.curve, info.zero);
    }
    const hostRect = this.container.getBoundingClientRect();
    let x = clientX - hostRect.left + 14, y = clientY - hostRect.top + 14;
    this.hoverCard.hidden = false;
    const w = this.hoverCard.offsetWidth, h = this.hoverCard.offsetHeight;
    if (x + w > hostRect.width - 4) x = clientX - hostRect.left - w - 12;
    if (y + h > hostRect.height - 4) y = clientY - hostRect.top - h - 12;
    this.hoverCard.style.transform = `translate(${Math.max(4, x)}px, ${Math.max(4, y)}px)`;
  }

  _animate() {
    if (this.paused) { this.animId = requestAnimationFrame(() => this._animate()); return; }
    super._animate();
    this._updateLabels();
  }

  /**
   * Colour atoms by a value (Map atomNumber → '#rrggbb'); atoms not in the map turn grey.
   * null restores the element colours.
   */
  /** Light up atoms for a moment (hovering a group on the graph); null = none. Does not change the picks. */
  setHighlight(numbers) {
    const next = numbers?.length ? new Set(numbers) : null;
    if (!next && !this._highlight) return;
    this._highlight = next; this._refreshVisuals();
  }

  setAtomColours(map) {
    this.atomColourMap = map || null;
    this.atomMeshes.forEach(mesh => {
      if (!mesh.material?.color) return;
      if (!map) { if (mesh.userData.origColor) mesh.material.color.copy(mesh.userData.origColor); return; }
      mesh.material.color.set(map.get(mesh.userData.atomNumber) || (this.isLight ? '#c5cbd3' : '#3a414b'));
    });
    this._refreshVisuals();
  }

  /** Stop drawing (e.g. while a dialog covers the view); the loop keeps ticking but does no work. */
  setPaused(paused) { this.paused = Boolean(paused); }

  _updateLabels() {
    if (!this.labelLayer) return;
    const mode = this.labelMode;
    const key = `${mode}|${this.camera.matrixWorld.elements.map(v => v.toFixed(3)).join(',')}|${this.canvas.clientWidth}x${this.canvas.clientHeight}|${this._picked.size}`;
    if (key === this._labelKey) return;
    this._labelKey = key;
    if (mode === 'off' || !this.atomMeshes.length) { this.labelLayer.replaceChildren(); return; }
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1, v = new THREE.Vector3();
    const left = this.canvas.offsetLeft, top = this.canvas.offsetTop;
    // label one mesh per atom: the home-cell copy (mesh index < N)
    const out = [];
    for (let k = 0; k < Math.min(this.atomCount, this.atomMeshes.length); k += 1) {
      const mesh = this.atomMeshes[k], n = mesh.userData.atomNumber;
      if (mode === 'selected' && !this._picked.has(n)) continue;
      if (!mesh.visible || mesh.userData.faded) continue;
      mesh.getWorldPosition(v).project(this.camera);
      if (v.z > 1 || v.x < -1.05 || v.x > 1.05 || v.y < -1.05 || v.y > 1.05) continue;
      const el = document.createElement('span');
      el.textContent = mesh.userData.label ? `${mesh.userData.element}${n}` : String(n);
      el.className = this._picked.has(n) ? 'on' : '';
      el.style.transform = `translate(${left + (v.x + 1) / 2 * w}px, ${top + (1 - v.y) / 2 * h}px)`;
      out.push(el);
    }
    this.labelLayer.replaceChildren(...out);
  }

  dispose() {
    cancelAnimationFrame(this._hoverFrame);
    this.canvas.removeEventListener('pointermove', this._onHover);
    this.canvas.removeEventListener('pointerleave', this._onLeave);
    this.canvas.removeEventListener('pointerdown', this._onLeave);
    this.labelLayer?.remove();
    this.hoverCard?.remove();
    super.dispose();
  }
}

/** Small DOS curve (total; spin-down drawn below the axis) on a canvas. */
function drawSparkline(canvas, curve, zeroIndex = null) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  const up = curve.up || curve.values, down = curve.down;
  const max = Math.max(1e-12, ...up.map(Math.abs), ...(down || []).map(Math.abs));
  const mid = down ? H / 2 : H - 3, scale = (down ? H / 2 - 3 : H - 6) / max;
  const style = getComputedStyle(canvas);
  const accent = style.getPropertyValue('--accent').trim() || '#00d4ff';
  ctx.clearRect(0, 0, W, H);
  const line = (vals, sign) => {
    ctx.beginPath();
    vals.forEach((v, i) => { const x = i / (vals.length - 1) * W, y = mid - sign * Math.abs(v) * scale; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.stroke();
  };
  ctx.lineWidth = 1.2; ctx.strokeStyle = accent; line(up, 1);
  if (down) { ctx.globalAlpha = 0.7; line(down, -1); ctx.globalAlpha = 1; }
  ctx.strokeStyle = 'rgba(128,128,128,.5)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(W, mid); ctx.stroke();
  if (Number.isFinite(zeroIndex)) {
    const x = zeroIndex * W;
    ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); ctx.setLineDash([]);
  }
}
