import { attachViewTools } from './viewTools.js';
import { createDragReadout, createToolRail, shiftPositions } from './toolRail.js';
import { defaultMoveState, dragTransform, resolveAxis } from './transformTools.js';
import { createAxisDrawer, drawAxisOverlay } from './axisDraw.js';
import { clampInside, loadUiState, saveUiState, snapSide, uiKey } from './dockLayout.js';
import { invert3 } from './structureFormats.js';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ELEMENTS } from '../data/elements.js';
import {
  COLOUR_EVENT, applyTemplate, atomColour, buildTemplate, deleteTemplate, downloadTemplate, isCustomColour,
  listTemplates, resetAllColours, resetAtomColour, saveTemplate, setAtomColour, storeTemplate,
} from './atomColours.js';

// ─────────────────────────────────────────────────────────────────────────────
// VESTA-style rendering layer shared by every CIF viewer.
//
// It is attached once per viewer (setupVestaStyle) and only changes how things
// look: glossy physically-based atoms, two-colour cylinder bonds, camera-locked
// lighting, a crystal-axis triad and a floating view dock. Atom indices,
// selection, raycasting and the data model are untouched, so page logic and
// exports keep working. Everything is bundled by Vite and runs as static files,
// so it deploys to GitHub Pages without any server.
// ─────────────────────────────────────────────────────────────────────────────

export const ATOM_STYLES = {
  ball: { label: 'Ball & stick', bonds: true, bondRadius: 0.11 },
  space: { label: 'Space-filling', bonds: false, bondRadius: 0 },
  stick: { label: 'Stick', bonds: true, bondRadius: 0.16 },
  wire: { label: 'Wireframe', bonds: 'lines', bondRadius: 0 },
};

export const BACKDROPS = ['theme', 'white', 'black', 'studio', 'custom'];

/** Relative luminance (0–1) of a #rrggbb colour, to pick readable overlays. */
export const isDarkColour = hex => {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b < 0.35;
};

/** Set background mode (and colour for 'custom') and remember it for all viewers. */
export function setBackdrop(viewer, mode, colour) {
  if (!viewer.vesta || !BACKDROPS.includes(mode)) return;
  viewer.vesta.backdrop = mode;
  if (colour) viewer.vesta.backdropColour = colour;
  try {
    localStorage.setItem('pk-viewer-backdrop', mode);
    if (colour) localStorage.setItem('pk-viewer-backdrop-colour', colour);
  } catch { /* optional */ }
  applyBackdrop(viewer);
}

const AXIS_COLOURS = ['#ef4444', '#22c55e', '#3b82f6'];
const geometryCache = new Map();

export function sphereGeometry(radius) {
  const key = radius.toFixed(3);
  if (!geometryCache.has(key)) geometryCache.set(key, new THREE.SphereGeometry(radius, 40, 28));
  return geometryCache.get(key);
}

/** Display radius (Å) for an atom in the given style. `baseRadius` is the
 *  viewer's own ball-and-stick radius so existing layout code stays aligned. */
export function atomRadius(element, style, baseRadius) {
  const r = ELEMENTS[element]?.r || 1;
  if (style === 'space') return Math.max(0.35, r * 1.05);
  if (style === 'stick') return ATOM_STYLES.stick.bondRadius;
  if (style === 'wire') return 0.07;
  return baseRadius;
}

export function createAtomMaterial(colour, isLight) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colour),
    roughness: isLight ? 0.28 : 0.32,
    metalness: 0.02,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
    envMapIntensity: isLight ? 0.24 : 0.26,
  });
}

/** Colour of an element in this viewer: a per-viewer override (used by the
 *  Structure Gallery's "this structure only" scope) or the shared colour. */
export function viewerColour(viewer, element) {
  return viewer?.colourOverrides?.[element] || atomColour(element);
}

/** Build one atom mesh. Used by both base viewers' buildStructure(). */
export function createAtomMesh(viewer, element, baseRadius) {
  const colour = viewerColour(viewer, element);
  const style = viewer.vesta?.style || 'ball';
  const mesh = new THREE.Mesh(
    sphereGeometry(atomRadius(element, style, baseRadius)),
    createAtomMaterial(colour, viewer.isLight),
  );
  mesh.userData.baseRadius = baseRadius;
  mesh.userData.element = element;
  return mesh;
}

// ── Bonds ────────────────────────────────────────────────────────────────────

/** VESTA draws each bond as two half-cylinders coloured like their atoms. */
export function buildCylinderBonds(viewer, segments) {
  const style = ATOM_STYLES[viewer.vesta.style] || ATOM_STYLES.ball;
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true);
  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.38, metalness: 0.02, clearcoat: 0.35,
    envMapIntensity: viewer.isLight ? 0.5 : 0.65,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, segments.length * 2));
  const up = new THREE.Vector3(0, 1, 0), matrix = new THREE.Matrix4(), quat = new THREE.Quaternion();
  const colour = new THREE.Color();
  let n = 0;
  for (const { start, end, a, b } of segments) {
    const dir = end.clone().sub(start), length = dir.length();
    if (length < 1e-6) continue;
    quat.setFromUnitVectors(up, dir.clone().normalize());
    const mid = start.clone().addScaledVector(dir, 0.5);
    [[start, mid, a], [mid, end, b]].forEach(([p, q, element]) => {
      matrix.compose(p.clone().add(q).multiplyScalar(0.5), quat,
        new THREE.Vector3(style.bondRadius, length / 2, style.bondRadius));
      mesh.setMatrixAt(n, matrix);
      mesh.setColorAt(n, colour.set(viewerColour(viewer, element)));
      n++;
    });
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.userData.vestaBonds = true;
  mesh.raycast = () => {};
  return mesh;
}

// ── Lighting / theme ─────────────────────────────────────────────────────────

function studioTexture(isLight) {
  const canvas = document.createElement('canvas');
  canvas.width = 32; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  if (isLight) { g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#dfe6ee'); }
  else { g.addColorStop(0, '#1b2433'); g.addColorStop(0.55, '#0b0f18'); g.addColorStop(1, '#04060b'); }
  ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function applyBackdrop(viewer) {
  const v = viewer.vesta;
  if (viewer.scene.background?.isTexture) viewer.scene.background.dispose();
  const mode = v.backdrop;
  const custom = v.backdropColour || '#ffffff';
  viewer.scene.background = mode === 'white' ? new THREE.Color(0xffffff)
    : mode === 'black' ? new THREE.Color(0x000000)
      : mode === 'custom' ? new THREE.Color(custom)
        : mode === 'studio' ? studioTexture(viewer.isLight) : null;
  const darkBg = mode === 'custom' ? isDarkColour(custom) : mode === 'black' || (mode !== 'white' && !viewer.isLight);
  const boxColour = darkBg ? 0xa8b4c4 : 0x1f2937;
  viewer.bondLines?.forEach(line => {
    line.material.color.setHex(boxColour);
    line.material.opacity = darkBg ? 0.75 : 0.9;
  });
  viewer.vesta.dock?.classList.toggle('vesta-on-light', !darkBg);
  // "Theme" leaves the canvas transparent: the page behind it draws a soft shade (CSS .pk-bd-theme); exports are unaffected
  viewer.renderer?.domElement?.parentElement?.classList.toggle('pk-bd-theme', !viewer.scene.background);
  v.dock?.querySelector('[data-vesta-backdrop]')?.setAttribute('title', `Background: ${mode}`);
}

/** Re-apply VESTA lighting/materials. Called after a viewer's own setTheme(). */
export function applyVestaTheme(viewer) {
  if (!viewer.vesta) return;
  const light = viewer.isLight;
  viewer.renderer.toneMapping = THREE.NeutralToneMapping;
  viewer.renderer.toneMappingExposure = 1.0;
  if (viewer.ambientLight) viewer.ambientLight.intensity = 0.06;
  if (viewer.keyLight) viewer.keyLight.intensity = light ? 1.3 : 1.4;
  // scene.environmentIntensity (not material.envMapIntensity) scales scene.environment.
  viewer.scene.environmentIntensity = light ? 0.38 : 0.32;
  if (viewer.fillLight) { viewer.fillLight.intensity = light ? 0.22 : 0.28; viewer.fillLight.color.setHex(0xcfe0ff); }
  if (viewer.vesta.hemi) viewer.vesta.hemi.intensity = 0.16;
  viewer.atomMeshes?.forEach(mesh => {
    if (!mesh.material?.isMeshPhysicalMaterial) return;
    mesh.material.envMapIntensity = light ? 0.24 : 0.26;
  });
  applyBackdrop(viewer);
}

function setupEnvironment(viewer) {
  try {
    const pmrem = new THREE.PMREMGenerator(viewer.renderer);
    const room = new RoomEnvironment();
    viewer.vesta.envTexture = pmrem.fromScene(room, 0.04).texture;
    viewer.scene.environment = viewer.vesta.envTexture;
    room.traverse(object => { object.geometry?.dispose(); object.material?.dispose(); });
    pmrem.dispose();
  } catch { /* environment is a visual bonus; plain lights still work */ }

  // Camera-locked key + fill lights (VESTA keeps the light with the viewer, so
  // the visible face of the structure is always lit).
  viewer.scene.add(viewer.camera);
  if (viewer.keyLight) { viewer.camera.add(viewer.keyLight); viewer.keyLight.position.set(-8, 10, 7); }
  if (viewer.fillLight) { viewer.camera.add(viewer.fillLight); viewer.fillLight.position.set(8, -5, 4); }
  viewer.vesta.hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 0.45);
  viewer.scene.add(viewer.vesta.hemi);
}

// ── Style switching ─────────────────────────────────────────────────────────

export function setAtomStyle(viewer, style) {
  if (!ATOM_STYLES[style] || !viewer.vesta) return;
  viewer.vesta.style = style;
  viewer.atomMeshes.forEach(mesh => {
    const element = mesh.userData.element;
    const base = mesh.userData.baseRadius ?? 0.6;
    mesh.geometry = sphereGeometry(atomRadius(element, style, base));
  });
  viewer.fixedCages?.forEach(cage => { cage.visible = style !== 'wire'; });
  const styleMenu = viewer.vesta.dock?.querySelector('[data-vesta-menu="style"]');
  if (styleMenu) styleMenu.innerHTML = `${ICONS[style]}<span class="pk-btn-label">Style</span>`;
  viewer.vesta.dock?.querySelectorAll('[data-vesta-style]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.vestaStyle === style));
  });
  // renderBonds also rebuilds periodic edge copies (which clone atom meshes).
  viewer.rerenderBonds?.();
}

// ── Camera presets ──────────────────────────────────────────────────────────

const spherical = viewer => viewer.spherical || viewer.sphericalRot;

export function latticeAxes(viewer) {
  const L = viewer.bondLattice;
  if (!L) return [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  return [0, 1, 2].map(i => new THREE.Vector3(L[0][i], L[1][i], L[2][i]));
}

/** Point the camera so it looks down `direction` (camera sits on +direction). */
export function viewAlong(viewer, direction) {
  const s = spherical(viewer); if (!s) return;
  const d = direction.clone().normalize();
  if (!Number.isFinite(d.x)) return;
  s.phi = Math.max(0.05, Math.min(Math.PI - 0.05, Math.acos(Math.max(-1, Math.min(1, d.y)))));
  s.theta = Math.atan2(d.x, d.z);
  viewer.panOffset = { x: 0, y: 0 };
  viewer._updateCamera();
}

export function resetView(viewer) {
  const s = spherical(viewer); if (!s) return;
  s.phi = 0.65; s.theta = 0.4;
  viewer.panOffset = { x: 0, y: 0 };
  if (viewer.vesta?.homeRadius) s.r = viewer.vesta.homeRadius;
  viewer._updateCamera();
}

// ── Projection ──────────────────────────────────────────────────────────────
// VESTA defaults to parallel projection. A true orthographic camera would break
// the perspective-based label layout and exports, so "parallel" uses a very
// narrow field of view with the camera pulled back by the same factor: the
// framing is identical but perspective distortion becomes negligible.
const PERSPECTIVE_FOV = 45, PARALLEL_FOV = 3;   // 3°: sizes differ by about 1 % across a cell's depth, so the scale bar holds everywhere
const distanceFor = parallel => parallel
  ? Math.tan(THREE.MathUtils.degToRad(PERSPECTIVE_FOV / 2)) / Math.tan(THREE.MathUtils.degToRad(PARALLEL_FOV / 2))
  : 1;

export function setParallel(viewer, parallel) {
  const v = viewer.vesta; if (!v) return;
  const s = spherical(viewer), next = distanceFor(parallel), ratio = next / (v.distanceScale || 1);
  v.parallel = Boolean(parallel);
  v.distanceScale = next;
  if (s) s.r *= ratio;
  if (v.homeRadius) v.homeRadius *= ratio;
  viewer.camera.fov = v.parallel ? PARALLEL_FOV : PERSPECTIVE_FOV;
  viewer.camera.far = 6000;
  viewer.camera.near = v.parallel ? 1 : 0.1;      // the camera is far away in parallel mode: keep the depth buffer precise
  viewer.camera.updateProjectionMatrix();
  viewer.viewTools?.renderPanel();
  viewer._updateCamera();
  v.dock?.querySelector('[data-vesta-parallel]')?.setAttribute('aria-pressed', String(v.parallel));
  try { localStorage.setItem('pk-viewer-parallel', v.parallel ? '1' : '0'); } catch { /* optional */ }
}

// ── Axis triad ──────────────────────────────────────────────────────────────

function drawTriad(viewer) {
  const canvas = viewer.vesta.triad; if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2), size = 56;
  if (canvas.width !== size * dpr) { canvas.width = size * dpr; canvas.height = size * dpr; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  const inv = viewer.camera.quaternion.clone().invert();
  const labels = viewer.bondLattice ? ['a', 'b', 'c'] : ['x', 'y', 'z'];
  const axes = latticeAxes(viewer).map((v, i) => ({ v: v.clone().normalize().applyQuaternion(inv), i }));
  axes.sort((p, q) => p.v.z - q.v.z);
  const c = size / 2, len = 16;
  const onLight = canvas.closest('.vesta-on-light');
  for (const { v, i } of axes) {
    const x = c + v.x * len, y = c - v.y * len;
    ctx.globalAlpha = v.z < -0.2 ? 0.55 : 1;
    ctx.strokeStyle = AXIS_COLOURS[i]; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(c, c); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = AXIS_COLOURS[i];
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
    const lx = c + v.x * (len + 7), ly = c - v.y * (len + 7);
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = onLight ? 'rgba(255,255,255,.95)' : 'rgba(6,8,16,.9)';
    ctx.strokeText(labels[i], lx, ly); ctx.fillText(labels[i], lx, ly);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = onLight ? '#334155' : '#cbd5e1';
  ctx.beginPath(); ctx.arc(c, c, 2.4, 0, Math.PI * 2); ctx.fill();
}

// ── Snapshot ────────────────────────────────────────────────────────────────

export async function snapshotPNG(viewer, scale = 3) {
  if (viewer._exporting) return;
  const r = viewer.renderer, w = viewer.container.clientWidth || 600, h = viewer.container.clientHeight || 400;
  const ratio = r.getPixelRatio();
  viewer._exporting = true;
  let blob;
  try {
    r.setPixelRatio(scale); r.setSize(w, h, false);
    r.render(viewer.scene, viewer.camera);
    const out = document.createElement('canvas');
    out.width = viewer.canvas.width; out.height = viewer.canvas.height;
    out.getContext('2d').drawImage(viewer.canvas, 0, 0);
    viewer.viewTools?.drawScaleBar(out.getContext('2d'), out.width, out.height);
    blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'));
  } finally {
    r.setPixelRatio(ratio); viewer.resizeRenderer(); viewer._exporting = false;
  }
  if (!blob) return;
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'structure_view.png'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}


// ── Atom colours & templates ────────────────────────────────────────────────

const PALETTE_ICON = '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 0 0 18c1.4 0 2-1 2-2 0-1.3-1-1.6-1-2.7 0-1 .8-1.6 1.9-1.6H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3z" fill="none" stroke-width="1.7" stroke-linejoin="round"/><circle cx="7.5" cy="11" r="1.5"/><circle cx="10" cy="7" r="1.5"/><circle cx="15" cy="7" r="1.5"/></svg>';
const escapeText = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

export function structureElements(viewer) {
  return [...new Set((viewer.atomMeshes || []).map(mesh => mesh.userData.element).filter(Boolean))];
}

/** Re-colour this viewer's atoms and bonds from the current colour table. */
export function refreshAtomColours(viewer) {
  if (!viewer.atomMeshes) return;
  viewer.atomMeshes.forEach(mesh => { if (mesh.userData.element) mesh.userData.origColor?.set(viewerColour(viewer, mesh.userData.element)); });
  if (viewer.records?.length && typeof viewer.applyCharges === 'function') {
    // Bader view: charge colouring decides atom colours; re-apply it.
    viewer.applyCharges(viewer.records, viewer.labelMode, viewer.labelScale, viewer.chargeOptions);
  } else {
    viewer.atomMeshes.forEach(mesh => { if (mesh.userData.element) mesh.material.color.set(viewerColour(viewer, mesh.userData.element)); });
  }
  viewer.rerenderBonds?.();
}

function colourPanelHTML() {
  return `<div class="vesta-colour-panel">
    <div class="vesta-colour-list" data-colour-list></div>
    <button type="button" class="vesta-text-btn" data-colour-reset-all>Reset all to default</button>
    <div class="vesta-flyout-title vesta-sub-title">Templates</div>
    <div class="vesta-row"><select data-template-select aria-label="Saved templates"></select>
      <button type="button" class="vesta-text-btn" data-template-apply>Apply</button>
      <button type="button" class="vesta-text-btn vesta-icon-btn" data-template-delete title="Delete saved template" aria-label="Delete saved template">✕</button></div>
    <div class="vesta-row"><input type="text" data-template-name maxlength="60" placeholder="Template name" aria-label="Template name">
      <button type="button" class="vesta-text-btn" data-template-save>Save</button></div>
    <div class="vesta-row">
      <button type="button" class="vesta-text-btn" data-template-export title="Download the current colours as a .json template">Export file</button>
      <button type="button" class="vesta-text-btn" data-template-import title="Load a .json colour template and apply it">Import file</button>
      <input type="file" data-template-file accept=".json,application/json" hidden></div>
    <div class="vesta-colour-msg" data-colour-msg aria-live="polite"></div>
  </div>`;
}

function renderColourPanel(viewer) {
  const panel = viewer.vesta?.dock?.querySelector('.vesta-colour-panel'); if (!panel) return;
  const elements = structureElements(viewer);
  panel.querySelector('[data-colour-list]').innerHTML = elements.length
    ? elements.map(symbol => `<label class="vesta-colour-row${isCustomColour(symbol) ? ' custom' : ''}">
        <input type="color" value="${atomColour(symbol)}" data-colour-element="${symbol}" aria-label="Colour for ${symbol}">
        <span class="vesta-el">${symbol}</span><code>${atomColour(symbol)}</code>
        <button type="button" class="vesta-icon-btn" data-colour-reset="${symbol}" title="Reset ${symbol} to default" aria-label="Reset ${symbol} to default">↺</button>
      </label>`).join('')
    : '<p class="vesta-colour-empty">Load a structure to edit its colours.</p>';
  const select = panel.querySelector('[data-template-select]'), previous = select.value;
  const names = Object.keys(listTemplates());
  select.innerHTML = names.length ? names.map(name => `<option value="${escapeText(name)}">${escapeText(name)}</option>`).join('')
    : '<option value="">No saved templates</option>';
  if (names.includes(previous)) select.value = previous;
  select.disabled = !names.length;
  panel.querySelector('[data-template-apply]').disabled = !names.length;
  panel.querySelector('[data-template-delete]').disabled = !names.length;
}

function colourMessage(viewer, text, isError = false) {
  const msg = viewer.vesta?.dock?.querySelector('[data-colour-msg]'); if (!msg) return;
  msg.textContent = text; msg.classList.toggle('error', isError);
  clearTimeout(viewer.vesta.msgTimer);
  viewer.vesta.msgTimer = setTimeout(() => { msg.textContent = ''; }, 4500);
}

function bindColourPanel(viewer) {
  const panel = viewer.vesta.dock.querySelector('.vesta-colour-panel');
  // Typing in the name box must not trigger page keyboard shortcuts.
  panel.addEventListener('keydown', event => event.stopPropagation());
  let frame = 0;
  panel.addEventListener('input', event => {
    const symbol = event.target.dataset?.colourElement; if (!symbol) return;
    setAtomColour(symbol, event.target.value, { silent: true });
    event.target.closest('.vesta-colour-row')?.querySelector('code')?.replaceChildren(event.target.value);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => refreshAtomColours(viewer));
  });
  panel.addEventListener('change', event => {
    const symbol = event.target.dataset?.colourElement;
    if (symbol) setAtomColour(symbol, event.target.value);  // persists + updates every viewer
    if (event.target.matches('[data-template-file]')) {
      const file = event.target.files?.[0]; event.target.value = '';
      if (!file) return;
      file.text().then(text => {
        const parsed = storeTemplate(text);
        applyTemplate(parsed);
        renderColourPanel(viewer);
        panel.querySelector('[data-template-select]').value = parsed.name;
        colourMessage(viewer, `Applied “${parsed.name}” (${Object.keys(parsed.colours).length} colours)` +
          (parsed.skipped.length ? ` · skipped: ${parsed.skipped.slice(0, 5).join(', ')}` : ''));
      }).catch(error => colourMessage(viewer, error.message, true));
    }
  });
  panel.addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button) return;
    const select = panel.querySelector('[data-template-select]'), nameInput = panel.querySelector('[data-template-name]');
    try {
      if (button.dataset.colourReset) resetAtomColour(button.dataset.colourReset);
      else if (button.hasAttribute('data-colour-reset-all')) { resetAllColours(); colourMessage(viewer, 'Default colours restored'); }
      else if (button.hasAttribute('data-template-apply') && select.value) {
        applyTemplate(listTemplates()[select.value]); colourMessage(viewer, `Applied “${select.value}”`);
      } else if (button.hasAttribute('data-template-delete') && select.value) {
        deleteTemplate(select.value); colourMessage(viewer, 'Template deleted'); renderColourPanel(viewer);
      } else if (button.hasAttribute('data-template-save')) {
        const saved = saveTemplate(nameInput.value, structureElements(viewer));
        nameInput.value = ''; renderColourPanel(viewer); select.value = saved.name;
        colourMessage(viewer, `Saved “${saved.name}” in this browser`);
      } else if (button.hasAttribute('data-template-export')) {
        const name = nameInput.value.trim() || select.value || 'My atom colours';
        downloadTemplate(buildTemplate(name, structureElements(viewer)));
        colourMessage(viewer, 'Template file downloaded');
      } else if (button.hasAttribute('data-template-import')) panel.querySelector('[data-template-file]').click();
    } catch (error) { colourMessage(viewer, error.message, true); }
  });
  viewer.vesta.onColours = () => { refreshAtomColours(viewer); renderColourPanel(viewer); };
  window.addEventListener(COLOUR_EVENT, viewer.vesta.onColours);
}

// ── Dock UI ─────────────────────────────────────────────────────────────────

const ICONS = {
  studio: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke-width="1.8"/><circle cx="10" cy="12" r="2.6"/><circle cx="15.5" cy="10" r="1.8"/><path d="M3 16l5-3 4 3 4-2 5 3" fill="none" stroke-width="1.4"/></svg>',
  ball: '<svg viewBox="0 0 24 24"><circle cx="6.5" cy="15.5" r="3.6"/><circle cx="17.5" cy="8.5" r="3.6"/><path d="M9.3 13.7l5.4-3.4" stroke-width="2.2"/></svg>',
  space: '<svg viewBox="0 0 24 24"><circle cx="9" cy="13" r="6"/><circle cx="15.5" cy="10" r="5.2"/></svg>',
  stick: '<svg viewBox="0 0 24 24"><path d="M4 18l6-6 4 3 6-9" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  wire: '<svg viewBox="0 0 24 24"><path d="M4 18l6-6 4 3 6-9" stroke-width="1.4" fill="none"/><circle cx="4" cy="18" r="1.4"/><circle cx="10" cy="12" r="1.4"/><circle cx="14" cy="15" r="1.4"/><circle cx="20" cy="6" r="1.4"/></svg>',
  reset: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  parallel: '<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14" fill="none" stroke-width="1.9" stroke-linecap="round"/></svg>',
  spin: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="12" rx="9" ry="4" fill="none" stroke-width="1.6"/><path d="M17 6.5l3 1.6-2 2.6" fill="none" stroke-width="1.6"/><circle cx="12" cy="12" r="2.4"/></svg>',
  backdrop: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke-width="1.7"/><path d="M12 4a8 8 0 0 1 0 16z"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z" fill="none" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.4" fill="none" stroke-width="1.7"/></svg>',
};

const BONDS_ICON = '<svg viewBox="0 0 24 24"><path d="M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z" fill="none" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="3.6" r="2"/><circle cx="19.4" cy="16.2" r="2"/><circle cx="4.6" cy="16.2" r="2"/></svg>';

function closeMenus(viewer, except = null) {
  viewer.vesta?.dock?.querySelectorAll('.vesta-item.open').forEach(item => {
    if (item === except) return;
    item.classList.remove('open');
    item.querySelector('[data-vesta-menu]')?.setAttribute('aria-expanded', 'false');
  });
}

function buildDock(viewer) {
  const dock = document.createElement('div');
  dock.className = 'vesta-dock';
  dock.setAttribute('role', 'toolbar');
  dock.setAttribute('aria-label', 'Structure view controls');
  const styleButtons = Object.entries(ATOM_STYLES).map(([key, { label }]) =>
    `<button type="button" data-vesta-style="${key}" title="${label}" aria-label="${label}" aria-pressed="${key === viewer.vesta.style}">${ICONS[key]}<span>${label}</span></button>`).join('');
  const LABELS = { style: 'Style', view: 'Axes', colours: 'Colours', bonds: 'Bonds', more: 'More' };
  const menu = (name, title, icon, body, extra = '') => `
    <div class="vesta-item" data-vesta-item="${name}">
      <button type="button" data-vesta-menu="${name}" title="${title}" aria-label="${title}" aria-haspopup="true" aria-expanded="false" ${extra}>${icon}<span class="pk-btn-label">${LABELS[name] || title}</span></button>
      <div class="vesta-flyout" role="menu" aria-label="${title}"><div class="vesta-flyout-title">${title}</div>${body}</div>
    </div>`;
  dock.innerHTML = `
    <div class="vesta-sep pk-rail-sep"></div>
    ${menu('style', 'Atom style', ICONS[viewer.vesta.style], `<div class="vesta-style-list">${styleButtons}</div>`)}
    ${menu('view', 'View direction', '<b class="vesta-abc">abc</b>', `<div class="vesta-axes">
      <button type="button" data-vesta-view="0" title="View along a">a</button>
      <button type="button" data-vesta-view="1" title="View along b">b</button>
      <button type="button" data-vesta-view="2" title="View along c">c</button>
      <button type="button" data-vesta-view="-1" title="View along a* (reciprocal)" class="vesta-recip">a*</button>
      <button type="button" data-vesta-view="-2" title="View along b* (reciprocal)" class="vesta-recip">b*</button>
      <button type="button" data-vesta-view="-3" title="View along c* (reciprocal)" class="vesta-recip">c*</button>
    </div>`)}
    ${menu('colours', 'Atom colours', PALETTE_ICON, colourPanelHTML())}
    ${menu('bonds', 'Bonds & unit cell', BONDS_ICON, '<div class="vesta-bond-slot"></div>')}
    <div class="vesta-sep"></div>
    <button type="button" data-vesta-reset title="Reset view" aria-label="Reset view">${ICONS.reset}<span class="pk-btn-label">Reset</span></button>
    <button type="button" data-vesta-snap title="Save high-resolution PNG of this view" aria-label="Save PNG">${ICONS.camera}<span class="pk-btn-label">PNG</span></button>
    ${menu('more', 'More view options', '<b class="vesta-more">⋯</b>', `<div class="vesta-style-list">
      <button type="button" data-vesta-parallel title="Parallel projection (VESTA default) — toggle perspective" aria-pressed="${viewer.vesta.parallel}">${ICONS.parallel}<span>Parallel projection</span></button>
      <button type="button" data-vesta-spin title="Auto-rotate" aria-pressed="false">${ICONS.spin}<span>Auto-rotate</span></button>
      <button type="button" data-vesta-backdrop title="Background">${ICONS.backdrop}<span>Change background</span></button>
      <button type="button" data-vesta-studio title="Open in Structure Image Studio — publication figures">${ICONS.studio}<span>Open in Image Studio</span></button>
      <button type="button" data-vesta-figure title="Send this structure, as seen, to the Figure Maker (a vector ball-and-stick drawing you can turn and scale there)">${ICONS.studio}<span>Send to Figure Maker</span></button>
    </div>`)}
    <canvas class="vesta-triad" width="56" height="56" aria-hidden="true"></canvas>`;
  ['pointerdown', 'mousedown', 'click', 'wheel', 'contextmenu'].forEach(type =>
    dock.addEventListener(type, event => event.stopPropagation(), { passive: type === 'wheel' }));
  // the shared tool rail (Select · Move · Delete · Measure · Undo · View) heads the dock
  viewer.vesta.rail = createToolRail(railAdapter(viewer));
  dock.prepend(viewer.vesta.rail.el);

  // The existing Bonds / box / edges controls move into the "Bonds" menu so
  // they no longer float over page panels in the top-right corner.
  if (viewer.bondUI) {
    dock.querySelector('.vesta-bond-slot').appendChild(viewer.bondUI);
    viewer.bondUI.querySelector('.bond-popover')?.removeAttribute('hidden');
  }

  dock.addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button || !dock.contains(button)) return;
    if (button.dataset.vestaMenu) {
      const item = button.closest('.vesta-item'), open = !item.classList.contains('open');
      closeMenus(viewer, item);
      if (open && item.dataset.vestaItem === 'colours') renderColourPanel(viewer);
      item.classList.toggle('open', open);
      button.setAttribute('aria-expanded', String(open));
      return;
    }
    if (button.closest('.bond-ui, .vesta-colour-panel')) return; // handled by their own listeners
    if (button.dataset.vestaStyle) setAtomStyle(viewer, button.dataset.vestaStyle);
    else if (button.dataset.vestaView !== undefined) {
      const index = Number(button.dataset.vestaView), axes = latticeAxes(viewer);
      if (index >= 0) viewAlong(viewer, axes[index]);
      else {
        // Reciprocal axis k* is perpendicular to the other two real axes.
        const k = -index - 1, [p, q] = [axes[(k + 1) % 3], axes[(k + 2) % 3]];
        viewAlong(viewer, p.clone().cross(q));
      }
    } else if (button.hasAttribute('data-vesta-parallel')) setParallel(viewer, !viewer.vesta.parallel);
    else if (button.hasAttribute('data-vesta-reset')) resetView(viewer);
    else if (button.hasAttribute('data-vesta-spin')) {
      viewer.vesta.spin = !viewer.vesta.spin;
      button.setAttribute('aria-pressed', String(viewer.vesta.spin));
    } else if (button.hasAttribute('data-vesta-backdrop')) {
      const next = BACKDROPS[(BACKDROPS.indexOf(viewer.vesta.backdrop) + 1) % BACKDROPS.length];
      setBackdrop(viewer, next);
    } else if (button.hasAttribute('data-vesta-snap')) snapshotPNG(viewer).catch(() => {});
    else if (button.hasAttribute('data-vesta-studio')) openInImageStudio(viewer);
    else if (button.hasAttribute('data-vesta-figure')) sendStructureToFigure(viewer);
    if (button.closest('[data-vesta-item="style"], [data-vesta-item="view"]') || button.hasAttribute('data-vesta-studio') || button.hasAttribute('data-vesta-figure') || button.hasAttribute('data-vesta-backdrop')) closeMenus(viewer);
  });
  viewer.vesta.onOutside = event => { if (!dock.contains(event.target)) closeMenus(viewer); };
  viewer.vesta.onKey = event => { if (event.key === 'Escape') closeMenus(viewer); };
  document.addEventListener('pointerdown', viewer.vesta.onOutside);
  document.addEventListener('keydown', viewer.vesta.onKey);

  // Hidden until a structure is shown (review item 12); afterBuildStructure toggles it.
  dock.classList.add('vesta-dock-empty');
  viewer.container.appendChild(dock);
  viewer.vesta.dock = dock;
  bindColourPanel(viewer);
  viewer.vesta.triad = dock.querySelector('.vesta-triad');

  // Keep the dock in free space on the left edge, between whatever badges or
  // hints the page shows there. Re-checked on resize and periodically because
  // page overlays appear and disappear as the user works.
  const place = () => placeDock(viewer);
  viewer.vesta.dockChrome = attachDockChrome(dock, viewer.container, place);
  viewer.vesta.placeObserver = new ResizeObserver(place);
  viewer.vesta.placeObserver.observe(viewer.container);
  viewer.vesta.placeTimer = setInterval(place, 600);
  requestAnimationFrame(place);
}

const TOOLS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14" fill="none" stroke-width="2" stroke-linecap="round"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="17" r="2"/></svg>';

/**
 * The toolbar's grip: drag it to float the toolbar anywhere over the view or drop it near an edge to
 * snap it there (left / right: a column; top / bottom: a row). – hides it to a small "Tools" pill;
 * T (with the mouse over the view) hides and shows it; double-click the grip to put it back on the left.
 * The place is remembered per tool.
 */
export function attachDockChrome(dock, host, place) {
  const key = uiKey('dock', document.body?.dataset.page);
  const st = loadUiState(key, { side: 'left', x: -1, y: -1, hidden: false });
  dock.pkDock = st;
  const grip = document.createElement('div'); grip.className = 'pk-dock-grip';
  grip.title = 'Drag to move the toolbar: drop it near an edge to snap it there · double-click: back to the left';
  grip.innerHTML = '<span class="pk-grip-dots" aria-hidden="true"></span><button type="button" class="pk-dock-hide" aria-label="Hide the toolbar" title="Hide the toolbar (T)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" fill="none" stroke-width="2.4" stroke-linecap="round"/></svg></button>';
  dock.prepend(grip);
  const pill = document.createElement('button'); pill.type = 'button'; pill.className = 'pk-dock-pill';
  pill.title = 'Show the toolbar (T)'; pill.setAttribute('aria-label', 'Show the toolbar'); pill.innerHTML = `${TOOLS_ICON}<span>Tools</span>`;
  host.appendChild(pill);
  ['pointerdown', 'mousedown', 'click', 'wheel', 'dblclick'].forEach(type => pill.addEventListener(type, e => e.stopPropagation(), { passive: type === 'wheel' }));
  const save = () => saveUiState(key, st);
  function apply() {
    dock.dataset.side = st.side;
    dock.classList.toggle('pk-dock-horizontal', st.side === 'top' || st.side === 'bottom');
    dock.classList.toggle('pk-dock-collapsed', st.hidden);
    pill.hidden = !st.hidden; pill.dataset.side = st.side;
    dock.querySelectorAll('.vesta-item.open').forEach(item => item.classList.remove('open'));
    requestAnimationFrame(place);
  }
  const setHidden = hidden => { st.hidden = hidden; save(); apply(); };
  grip.querySelector('.pk-dock-hide').addEventListener('click', e => { e.stopPropagation(); setHidden(true); });
  pill.addEventListener('click', () => setHidden(false));
  grip.addEventListener('dblclick', e => { e.stopPropagation(); Object.assign(st, { side: 'left', x: -1, y: -1 }); save(); apply(); });
  grip.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.pk-dock-hide')) return;
    e.preventDefault(); grip.setPointerCapture?.(e.pointerId);
    const h = host.getBoundingClientRect(), d = dock.getBoundingClientRect();
    const dx = e.clientX - d.left, dy = e.clientY - d.top;
    dock.classList.add('pk-dock-dragging');
    dock.querySelectorAll('.vesta-item.open').forEach(item => item.classList.remove('open'));
    const move = ev => {
      const p = clampInside(ev.clientX - h.left - dx, ev.clientY - h.top - dy, d.width, d.height, { width: h.width, height: h.height }, 4);
      Object.assign(dock.style, { left: `${p.x}px`, top: `${p.y}px`, right: 'auto', bottom: 'auto', transform: 'none' });
      dock.dataset.snap = snapSide({ x: p.x, y: p.y, w: d.width, h: d.height }, { width: h.width, height: h.height });
    };
    const up = ev => {
      grip.removeEventListener('pointermove', move); dock.classList.remove('pk-dock-dragging');
      const r = dock.getBoundingClientRect(), x = r.left - h.left, y = r.top - h.top;
      const side = snapSide({ x, y, w: r.width, h: r.height }, { width: h.width, height: h.height });
      Object.assign(st, { side, x: Math.round(x), y: Math.round(y) }); delete dock.dataset.snap; save(); apply();
      void ev;
    };
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up, { once: true }); grip.addEventListener('pointercancel', up, { once: true });
  });
  let hovering = false;
  const enter = () => { hovering = true; }, leave = () => { hovering = false; };
  host.addEventListener('pointerenter', enter); host.addEventListener('pointerleave', leave);
  const keyT = e => {
    if (!hovering || (e.key !== 't' && e.key !== 'T') || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault(); setHidden(!st.hidden);
  };
  document.addEventListener('keydown', keyT);
  apply();
  return {
    state: st, apply,
    dispose() { document.removeEventListener('keydown', keyT); host.removeEventListener('pointerenter', enter); host.removeEventListener('pointerleave', leave); pill.remove(); },
  };
}

/**
 * Put the toolbar where its remembered side says: on the left or right edge (in the largest free stretch
 * between the page's badges), centred on the top or bottom edge, or floating where it was dropped.
 * Too little room: icons only. Menus open away from the edge.
 */
export function placeDock(viewer) {
  const dock = viewer.vesta?.dock, container = viewer.container;
  if (!dock || !container || dock.classList.contains('pk-dock-dragging')) return;
  const box = container.getBoundingClientRect();
  if (!box.height) return;
  const st = dock.pkDock || { side: 'left' }, side = st.side || 'left', margin = 10, gap = 8;
  if (st.hidden) return;
  const horizontal = side === 'top' || side === 'bottom';
  // Measure final sizes: a size change still animating would answer “does it fit?” differently every time
  dock.classList.add('pk-dock-measuring');
  dock.classList.toggle('vesta-compact', false);
  let left, top;
  dock.style.maxWidth = horizontal ? `${Math.round(box.width - 2 * margin)}px` : '';
  if (horizontal) dock.style.left = `${margin}px`;   // measure the row with the full width available
  if (horizontal) {
    // a row; when it does not fit it wraps, and beyond two rows the labels go (icons only)
    if (dock.offsetHeight > 112) dock.classList.add('vesta-compact');
    left = Math.max(margin, (box.width - dock.offsetWidth) / 2);
    top = side === 'top' ? margin : box.height - dock.offsetHeight - margin;
  } else if (side === 'float') {
    if (dock.offsetHeight > box.height - 2 * margin) dock.classList.add('vesta-compact');
    const p = clampInside(st.x, st.y, dock.offsetWidth, dock.offsetHeight, { width: box.width, height: box.height });
    left = p.x; top = p.y;
  } else {
    // the largest free vertical stretch on this edge, between the page's own badges and hints;
    // keep clear of the tab that brings a hidden settings panel back on that edge
    const right = side === 'right', tab = container.closest('#page-content')?.querySelector(`.pk-panel-reopen.pk-panel-${side}:not([hidden])`);
    const edge = margin + (tab ? tab.offsetWidth + 4 : 0), stripEdge = right ? box.right - margin - dock.offsetWidth - 14 : box.left + margin + dock.offsetWidth + 14;
    const blocked = [];
    for (const el of container.children) {
      if (el === dock || el === viewer.canvas || el.tagName === 'CANVAS' || el.classList.contains('pk-dock-pill') || el.classList.contains('pk-axis-layer')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.height > box.height * 0.8) continue;
      if (right ? (r.right <= stripEdge || r.left >= box.right) : (r.left >= stripEdge || r.right <= box.left)) continue;
      blocked.push([r.top - box.top - gap, r.bottom - box.top + gap]);
    }
    blocked.sort((p, q) => p[0] - q[0]);
    let best = [margin, margin], cursor = margin;
    for (const [t, b] of blocked) {
      if (t > cursor && t - cursor > best[1] - best[0]) best = [cursor, t];
      cursor = Math.max(cursor, b);
    }
    const end = box.height - margin;
    if (end - cursor > best[1] - best[0]) best = [cursor, end];
    const free = best[1] - best[0];
    if (dock.offsetHeight > free) dock.classList.add('vesta-compact');
    const height = dock.offsetHeight;
    top = height <= free ? best[0] + (free - height) / 2 : Math.max(margin, Math.min(best[0], box.height - height - margin));
    left = right ? box.width - dock.offsetWidth - edge : edge;
  }
  void dock.offsetHeight;
  dock.classList.remove('pk-dock-measuring');
  Object.assign(dock.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, right: 'auto', bottom: 'auto' });
  // menus open away from the edge: beside a column, below / above a row; floating: towards the wider side
  const opensLeft = side === 'right' || (side === 'float' && left + dock.offsetWidth / 2 > box.width / 2);
  dock.classList.toggle('pk-fly-left', opensLeft);
  dock.querySelectorAll('.vesta-item').forEach(item => {
    const b = item.firstElementChild; if (!b) return;
    const fly = item.querySelector('.vesta-flyout'), flyH = fly?.offsetHeight || 0, flyW = fly?.offsetWidth || 0;
    if (horizontal) {
      const want = b.offsetLeft - 6, maxLeft = Math.max(-left + margin, box.width - left - flyW - margin);
      item.style.setProperty('--fly-left', `${Math.round(Math.min(want, maxLeft))}px`);
    } else {
      const want = b.offsetTop - 6, maxTop = Math.max(0, box.height - top - flyH - margin);
      item.style.setProperty('--fly-top', `${Math.round(Math.min(want, maxTop))}px`);
    }
  });
}

// ── Lifecycle ───────────────────────────────────────────────────────────────

/** Send this viewer's structure (and viewing direction) to the Image Studio page. */
export function openInImageStudio(viewer) {
  const source = viewer.studioSource;
  if (!source?.atoms?.length) return;
  const cam = viewer.camera, target = viewer.controls?.target || new THREE.Vector3(0, 0, 0);
  const dir = new THREE.Vector3().subVectors(target, cam.position).normalize();
  window.dispatchEvent(new CustomEvent('pk-open-image-studio', {
    detail: { source, name: source.name || 'structure', orientation: { dir: dir.toArray(), up: cam.up.toArray() } },
  }));
}

/** Send this viewer's structure and viewing direction to the Figure Maker (drawn there as a live vector structure). */
export function sendStructureToFigure(viewer) {
  const source = viewer.studioSource;
  if (!source?.atoms?.length) return;
  const cam = viewer.camera, target = viewer.controls?.target || new THREE.Vector3(0, 0, 0);
  const dir = new THREE.Vector3().subVectors(target, cam.position).normalize();
  window.dispatchEvent(new CustomEvent('pk-send-figure', {
    detail: { name: source.name || 'structure', structure: { mat: source.mat || null, atoms: source.atoms.map(a => ({ el: a.el, x: a.x, y: a.y, z: a.z })), name: source.name || 'structure' }, orientation: { dir: dir.toArray(), up: cam.up.toArray() }, at: Date.now() },
  }));
}

export function setupVestaStyle(viewer) {
  let backdrop = 'theme', style = 'ball', parallel = true, backdropColour = '#ffffff';
  try {
    parallel = localStorage.getItem('pk-viewer-parallel') !== '0';
    backdrop = localStorage.getItem('pk-viewer-backdrop') || 'theme';
    backdropColour = localStorage.getItem('pk-viewer-backdrop-colour') || backdropColour;
    style = localStorage.getItem('pk-viewer-style') || 'ball';
  } catch { /* storage may be unavailable */ }
  viewer.vesta = {
    style: ATOM_STYLES[style] ? style : 'ball',
    backdrop: BACKDROPS.includes(backdrop) ? backdrop : 'theme', backdropColour,
    spin: false, homeRadius: null, lastTriadKey: '', parallel, distanceScale: 1,
  };
  setupEnvironment(viewer);
  buildDock(viewer);
  applyVestaTheme(viewer);
  setParallel(viewer, parallel);

  const remember = () => { try { localStorage.setItem('pk-viewer-style', viewer.vesta.style); } catch { /* optional */ } };
  viewer.vesta.dock.addEventListener('click', remember);

  // Per-frame hook: wrap the renderer's render() for this viewer's scene so it
  // works with every subclass's own _animate() loop. Exports (which set
  // _exporting) render untouched.
  const baseRender = viewer.renderer.render.bind(viewer.renderer);
  viewer.renderer.render = (scene, camera) => {
    if (scene === viewer.scene && !viewer._exporting && viewer.vesta) {
      const s = spherical(viewer);
      if (viewer.vesta.spin && s && !viewer.mouse?.down) { s.theta += 0.0045; viewer._updateCamera(); }
    }
    baseRender(scene, camera);
    if (scene === viewer.scene && !viewer._exporting && viewer.vesta) {
      const key = viewer.camera.quaternion.toArray().map(n => n.toFixed(4)).join(',') + (viewer.bondLattice ? 'L' : '') + viewer.vesta.backdrop + viewer.vesta.backdropColour;
      if (key !== viewer.vesta.lastTriadKey) { viewer.vesta.lastTriadKey = key; drawTriad(viewer); }
      viewer.vesta.rail?.update();
    }
  };
  attachTools(viewer);
  attachAtomDrag(viewer);
}

/** Measure & scale tools for a viewer with the dock: structure, camera distance and projection as this file keeps them. */
function attachTools(viewer) {
  // while measuring, atom clicks go to the measure tool instead of the page's selection
  ['selectAtom', '_toggleAtom'].forEach(name => {
    if (typeof viewer[name] !== 'function') return;
    const original = viewer[name].bind(viewer);
    viewer[name] = (index, ...rest) => (viewer._measurePick ? (index >= 0 ? viewer._measurePick(index) : undefined) : original(index, ...rest));
  });
  viewer.viewTools = attachViewTools(viewer, {
    group: 'viewer', host: viewer.container, dock: viewer.vesta.dock, dockSlot: viewer.vesta.rail?.measureSlot,
    structure: () => {
      const atoms = viewer.bondAtoms, L = viewer.bondLattice;
      if (!atoms?.length || !(viewer.atomMeshes?.length > 0)) return null;
      const len = k => (L ? Math.hypot(L[0][k], L[1][k], L[2][k]) : 10);
      return { atoms: atoms.map(a => ({ sym: a.element, x: a.cart.x, y: a.cart.y, z: a.cart.z, fx: a.frac?.x, fy: a.frac?.y, fz: a.frac?.z })), mat: L || null, cell: { a: len(0), b: len(1), c: len(2) } };
    },
    isEmpty: () => !(viewer.atomMeshes?.length > 0),
    centre: () => viewer.bondCentre || { x: 0, y: 0, z: 0 },
    distance: () => spherical(viewer)?.r || viewer.camera.position.length(),
    isParallel: () => Boolean(viewer.vesta?.parallel),
    setParallel: on => setParallel(viewer, on),
    setPick: fn => { viewer._measurePick = fn; },
  });
}

// ── Tool rail: Select · Move · Delete · Measure · Undo · View ───────────────
// A page that edits atoms in place sets viewer.editHooks = { onMoveEnd(moved: [[index, [x, y, z]], …]),
// onDelete(), undo(), canUndo() }. Without onMoveEnd/onDelete, Move and Delete open the structure in the
// Builder; undo()/canUndo() alone wire the Undo button to the page's own history.

/** Selected atom indices of any of these viewers. */
export function selectionOf(viewer) {
  if (viewer.selectedMeshIndices) return [...viewer.selectedMeshIndices];
  if (viewer._selOrder) return [...viewer._selOrder];
  return [];
}
// Optional hooks: onChangeElement(symbol), onFreeze(on), redo(), canRedo(). A result viewer (Bader) sets
// viewer.editSwitch = { on, set(on) }: while it is off the editing tools are locked.
const editsInPlace = viewer => typeof viewer.editHooks?.onMoveEnd === 'function' || typeof viewer.editHooks?.onDelete === 'function';
const movesInPlace = viewer => typeof viewer.editHooks?.onMoveEnd === 'function' && (!viewer.editSwitch || viewer.editSwitch.on);
/** Can atoms be picked several at a time (box, All, Invert …) in this viewer right now? */
const multiSelectable = viewer => !viewer.singleSelect && (!viewer.editSwitch || viewer.editSwitch.on);

/** Replace the selection of any of these viewers with `indices`. */
export function setSelectionOf(viewer, indices) {
  const n = viewer.atomMeshes?.length ?? 0;
  const list = [...new Set(indices)].filter(i => Number.isInteger(i) && i >= 0 && i < n);
  if (typeof viewer.setSelectionIndices === 'function') viewer.setSelectionIndices(list);
  else if (viewer.selected instanceof Map && Array.isArray(viewer._selOrder)) {
    viewer.selected.clear(); viewer._selOrder = [];
    list.forEach((i, k) => { viewer._selOrder.push(i); viewer.selected.set(i, k); });
    viewer._refreshVisuals?.(); viewer.onSelectionChange?.(viewer.getSelectedIndices());
  } else if (viewer.selectedMeshIndices && typeof viewer.selectAtom === 'function') {
    viewer.selectAtom(-1, false); list.forEach(i => viewer.selectAtom(i, true));
  }
  viewer.vesta?.rail?.update(true);
}

/** Right, up and viewing directions of a camera in world space (unit vectors). */
export function cameraBasisOf(camera) {
  camera.updateMatrixWorld();
  const e = camera.matrixWorld.elements, u = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
  return { right: u([e[0], e[1], e[2]]), up: u([e[4], e[5], e[6]]), view: u([-e[8], -e[9], -e[10]]) };
}

/**
 * Let the user click `count` different atoms (for a new axis or Align). setPick(fn | null) routes atom
 * clicks to fn(index) the way measuring does. Esc cancels. done(indices) runs after the last click.
 */
export function pickAtomsWith(setPick, count, done, progress = () => {}) {
  const picked = [];
  const stop = () => { setPick(null); window.removeEventListener('keydown', esc, true); };
  const esc = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(); progress(0, true); } };
  window.addEventListener('keydown', esc, true);
  setPick(index => {
    if (!Number.isInteger(index) || index < 0 || picked.includes(index)) return;
    picked.push(index); progress(picked.length);
    if (picked.length >= count) { stop(); done(picked); }
  });
  return stop;
}

/** Lock the view: no turning or panning, a plain drag draws a selection box (zoom still works). */
export function setViewLocked(viewer, on) {
  viewer.dockLocked = Boolean(on);
  if (viewer.canvas) viewer.canvas.dataset.locked = viewer.dockLocked ? 'true' : 'false';
  viewer.vesta?.rail?.update(true);
}

export function setToolMode(viewer, mode) {
  viewer.toolMode = mode;
  viewer.canvas.dataset.tool = mode;
  if (mode !== 'move') viewer.canvas.style.cursor = '';
  viewer.vesta?.rail?.update(true);
  if (viewer.moveState) redrawViewerAxes(viewer);
}

function railAdapter(viewer) {
  const hooks = () => viewer.editHooks || {};
  return {
    edit: () => (viewer.editSwitch && !viewer.editSwitch.on ? 'locked' : editsInPlace(viewer) ? 'inplace' : 'builder'),
    caps: () => { const h = hooks(); return { move: typeof h.onMoveEnd === 'function', delete: typeof h.onDelete === 'function', element: typeof h.onChangeElement === 'function', freeze: typeof h.onFreeze === 'function' }; },
    hasStructure: () => viewer.atomMeshes?.length > 0,
    selection: () => selectionOf(viewer),
    setSelection: indices => setSelectionOf(viewer, indices),
    elements: () => (viewer.atomMeshes || []).map(m => m.userData.element || null),
    multi: () => multiSelectable(viewer),
    mode: () => viewer.toolMode || 'select',
    setMode: mode => setToolMode(viewer, mode),
    canUndo: () => Boolean(hooks().canUndo?.()),
    undo: () => hooks().undo?.(),
    canRedo: () => Boolean(hooks().canRedo?.()),
    redo: () => hooks().redo?.(),
    remove: () => hooks().onDelete?.(),
    shift: v => hooks().onMoveEnd?.(shiftPositions((viewer.bondAtoms || []).map(a => a.cart), selectionOf(viewer), v)),
    changeElement: sym => hooks().onChangeElement?.(sym),
    freeze: on => hooks().onFreeze?.(on),
    knownElement: sym => Boolean(ELEMENTS[sym]),
    locked: () => Boolean(viewer.dockLocked),
    setLocked: on => setViewLocked(viewer, on),
    editSwitch: () => (viewer.editSwitch ? { on: Boolean(viewer.editSwitch.on) } : null),
    setEdit: on => viewer.editSwitch?.set?.(on),
    source: () => viewer.studioSource,
    // Move · Translate / Rotate / Axis
    moveState: () => (viewer.moveState ||= defaultMoveState()),
    positions: () => cartesianOf(viewer),
    cell: () => viewer.bondLattice || null,
    moveTo: moved => hooks().onMoveEnd?.(moved),
    cameraBasis: () => cameraBasisOf(viewer.camera),
    pickAtoms: (n, done, progress) => pickAtomsWith(fn => { viewer._measurePick = fn; }, n, done, progress),
    redrawAxes: () => { drawerOf(viewer); redrawViewerAxes(viewer); },
    axesChanged: () => {},
    drawAxis: (done, cancelled) => drawerOf(viewer).startDraw(done, cancelled),
    addAxis: (p1, p2, kind) => drawerOf(viewer).addAxis(p1, p2, kind),
  };
}

const cartesianOf = viewer => (viewer.bondAtoms || []).map(a => [a.cart.x, a.cart.y, a.cart.z]);
/** Scene minus Cartesian position (some viewers centre the structure). */
function sceneOffset(viewer) {
  const m = viewer.atomMeshes?.[0], a = viewer.bondAtoms?.[0];
  return m && a ? [m.position.x - a.cart.x, m.position.y - a.cart.y, m.position.z - a.cart.z] : [0, 0, 0];
}
/** The 3D axis drawer (✎ Draw and the end handles) of a viewer, made on first use. */
function drawerOf(viewer) {
  return viewer.axisDrawer ||= createAxisDrawer({
    host: viewer.container, canvas: viewer.canvas, camera: () => viewer.camera, scene: () => viewer.scene,
    offset: () => sceneOffset(viewer), positions: () => cartesianOf(viewer), mat: () => viewer.bondLattice || null, selection: () => selectionOf(viewer),
    state: () => (viewer.moveState ||= defaultMoveState()),
    active: () => viewer.toolMode === 'move' && viewer.moveState?.mode === 'axis',
    changed: () => { redrawViewerAxes(viewer); viewer.vesta?.rail?.refreshAxes?.(); },
  });
}
export function redrawViewerAxes(viewer) {
  if (!viewer.scene) return;
  const st = viewer.moveState || null;
  drawAxisOverlay(viewer, viewer.scene, st, { mat: viewer.bondLattice || null, positions: cartesianOf(viewer), selection: selectionOf(viewer), active: viewer.toolMode === 'move' && st?.mode === 'axis', offset: sceneOffset(viewer) });
}

/**
 * Move mode: drag a selected atom and the whole selection follows on the plane facing the camera; bonds and
 * measurements update while dragging. On release the page gets the new positions as one edit (one undo step).
 * In View mode clicks on the structure do nothing (except while measuring).
 */
function attachAtomDrag(viewer) {
  const canvas = viewer.canvas, host = viewer.container, ray = new THREE.Raycaster();
  let drag = null, frame = 0, hoverFrame = 0, clickGuard = 0;
  const ndc = e => { const r = canvas.getBoundingClientRect(); return new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
  const hitAtom = e => {
    ray.setFromCamera(ndc(e), viewer.camera);
    const h = ray.intersectObjects((viewer.atomMeshes || []).filter(m => m.visible), false)[0];
    return h && Number.isInteger(h.object.userData.atomIdx) ? { index: h.object.userData.atomIdx, point: h.point } : null;
  };
  const toFracOf = (inv, p) => ({ x: inv[0][0] * p.x + inv[0][1] * p.y + inv[0][2] * p.z, y: inv[1][0] * p.x + inv[1][1] * p.y + inv[1][2] * p.z, z: inv[2][0] * p.x + inv[2][1] * p.y + inv[2][2] * p.z });
  const live = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; viewer.rerenderBonds?.(); if (viewer.viewTools?.records.length) viewer.viewTools.refresh(); });
  };
  const restore = d => d.sel.forEach((i, k) => {
    viewer.atomMeshes[i]?.position.copy(d.mesh[k]);
    if (viewer.bondAtoms[i]) { viewer.bondAtoms[i].cart = d.cart[k]; viewer.bondAtoms[i].frac = d.frac[k]; }
  });

  const down = e => {
    if (viewer._measurePick) return;
    if (e.button !== 0 || viewer.toolMode !== 'move' || !movesInPlace(viewer)) { boxDown(e); return; }
    const sel = selectionOf(viewer), hit = sel.length ? hitAtom(e) : null;
    if (!hit || !sel.includes(hit.index)) { boxDown(e); return; }   // not on the selection: box, rotate or click as usual
    e.preventDefault();                              // no compatibility mouse events: the viewer does not orbit
    canvas.setPointerCapture?.(e.pointerId);
    if (viewer.mouse) { viewer.mouse.down = false; viewer.mouse.rdown = false; }
    let inv;
    try { inv = viewer.bondLattice ? invert3(viewer.bondLattice) : null; } catch { inv = null; }
    const st = viewer.moveState || defaultMoveState();
    drag = {
      how: st.mode, snapStep: Number(st.angleStep) || 0, base: cartesianOf(viewer), offset: sceneOffset(viewer),
      id: e.pointerId, sel, x: e.clientX, y: e.clientY, moved: false, inv, start: hit.point.clone(),
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(viewer.camera.getWorldDirection(new THREE.Vector3()), hit.point),
      mesh: sel.map(i => viewer.atomMeshes[i].position.clone()),
      cart: sel.map(i => ({ ...viewer.bondAtoms[i].cart })),
      frac: sel.map(i => (viewer.bondAtoms[i].frac ? { ...viewer.bondAtoms[i].frac } : null)),
    };
    canvas.classList.add('pk-dragging-atoms');
  };
  const readout = createDragReadout(host);
  // Esc while dragging atoms puts them back
  const escDrag = e => { if (e.key === 'Escape' && drag) { e.preventDefault(); e.stopPropagation(); finish({ pointerId: drag.id }, false); } };
  window.addEventListener('keydown', escDrag, true);
  // ── Box selection (Shift-drag, or any drag while the view is locked) and the view lock ──
  let box = null;
  const rect = document.createElement('div'); rect.className = 'pk-box-rect'; rect.hidden = true; host.appendChild(rect);
  const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  // the viewers' own mouse handlers do not run for a prevented pointerdown: reset their drag state
  const quiet = e => { e.preventDefault(); if (viewer.mouse) { viewer.mouse.down = false; viewer.mouse.rdown = false; viewer.mouse.moved = false; } };
  function boxDown(e) {
    const locked = Boolean(viewer.dockLocked);
    if (locked && e.button !== 0) { quiet(e); return; }                          // no panning while locked
    if (e.button !== 0) return;
    const wantBox = viewer.toolMode !== 'view' && multiSelectable(viewer) && (locked || e.shiftKey);
    if (!wantBox) { if (locked) quiet(e); return; }                              // locked: never turn the view
    quiet(e);                                                                    // no turning: this drag draws a box
    canvas.setPointerCapture?.(e.pointerId);
    const [x, y] = local(e);
    box = { id: e.pointerId, x0: x, y0: y, x1: x, y1: y, moved: false, how: e.ctrlKey || e.metaKey ? 'remove' : e.shiftKey ? 'add' : 'replace' };
  }
  function boxMove(e) {
    if (!box || e.pointerId !== box.id) return false;
    const [x, y] = local(e); box.x1 = x; box.y1 = y;
    if (!box.moved && Math.hypot(x - box.x0, y - box.y0) < 4) return true;
    box.moved = true;
    Object.assign(rect.style, { left: `${Math.min(x, box.x0) + canvas.offsetLeft}px`, top: `${Math.min(y, box.y0) + canvas.offsetTop}px`, width: `${Math.abs(x - box.x0)}px`, height: `${Math.abs(y - box.y0)}px` });
    rect.hidden = false; return true;
  }
  function boxUp(e) {
    if (!box || e.pointerId !== box.id) return false;
    const b = box; box = null; rect.hidden = true; canvas.releasePointerCapture?.(e.pointerId);
    if (!b.moved) return true;                                                    // a click: the viewer selects as usual
    clickGuard = performance.now();
    const [x0, x1] = [Math.min(b.x0, b.x1), Math.max(b.x0, b.x1)], [y0, y1] = [Math.min(b.y0, b.y1), Math.max(b.y0, b.y1)];
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, v = new THREE.Vector3();
    viewer.camera.updateMatrixWorld();
    const picked = (viewer.atomMeshes || []).map((m, i) => {
      if (!m.visible || (m.layers && !m.layers.isEnabled(0))) return -1;
      m.getWorldPosition(v).project(viewer.camera);
      const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h;
      return v.z < 1 && sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1 ? i : -1;
    }).filter(i => i >= 0);
    const cur = selectionOf(viewer);
    const next = b.how === 'add' ? [...cur, ...picked] : b.how === 'remove' ? cur.filter(i => !picked.includes(i)) : picked;
    setSelectionOf(viewer, next);
    return true;
  }

  const move = e => {
    if (boxMove(e)) return;
    if (!drag) { hover(e); return; }
    if (e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
    drag.moved = true;
    if (drag.how === 'rotate' || drag.how === 'axis') {
      // Move · Rotate: trackball about the selection centre; Move · Axis: turn about the chosen axis
      const st = viewer.moveState || defaultMoveState();
      const axis = drag.how === 'axis' ? resolveAxis(st.axisId, st, viewer.bondLattice || null, drag.base, drag.sel) : null;
      const r = dragTransform(drag.base, drag.sel, { mode: drag.how, dx: e.clientX - drag.x, dy: e.clientY - drag.y, camera: cameraBasisOf(viewer.camera), axis: axis?.dir, point: axis?.point, snap: e.shiftKey ? drag.snapStep : 0 });
      r.moved.forEach(([i, p]) => {
        viewer.atomMeshes[i]?.position.set(p[0] + drag.offset[0], p[1] + drag.offset[1], p[2] + drag.offset[2]);
        const a = viewer.bondAtoms[i]; a.cart = { x: p[0], y: p[1], z: p[2] }; if (a.frac && drag.inv) a.frac = toFracOf(drag.inv, a.cart);
      });
      readout.show(e.clientX, e.clientY, `${r.angle < 0 ? '−' : ''}${Math.abs(r.angle).toFixed(1)}°${axis ? ` about ${axis.name}` : ''}`);
      live(); return;
    }
    ray.setFromCamera(ndc(e), viewer.camera);
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(drag.plane, p)) return;
    const d = p.sub(drag.start);
    drag.sel.forEach((i, k) => {
      viewer.atomMeshes[i].position.copy(drag.mesh[k]).add(d);
      const c = drag.cart[k], a = viewer.bondAtoms[i];
      a.cart = { x: c.x + d.x, y: c.y + d.y, z: c.z + d.z };
      if (drag.frac[k] && drag.inv) a.frac = toFracOf(drag.inv, a.cart);
    });
    readout.show(e.clientX, e.clientY, `${d.length().toFixed(2)} Å`);
    live();
  };
  const finish = (e, commit) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null; readout.hide();
    canvas.classList.remove('pk-dragging-atoms');
    canvas.releasePointerCapture?.(e.pointerId);
    if (!d.moved) return;                            // a plain click: the viewer selects as usual
    clickGuard = performance.now();                  // …but the click that ends a drag must not reselect
    const moved = d.sel.map(i => [i, [viewer.bondAtoms[i].cart.x, viewer.bondAtoms[i].cart.y, viewer.bondAtoms[i].cart.z]]);
    restore(d);                                      // the page applies the move as one undoable edit
    if (commit) viewer.editHooks.onMoveEnd(moved);
    else { viewer.rerenderBonds?.(); viewer.viewTools?.refresh(); }
  };
  const up = e => { if (!boxUp(e)) finish(e, true); }, cancel = e => { if (box && e.pointerId === box.id) { box = null; rect.hidden = true; } finish(e, false); };
  function hover(e) {
    if (viewer.toolMode !== 'move' || hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      const h = movesInPlace(viewer) ? hitAtom(e) : null;
      canvas.style.cursor = h && selectionOf(viewer).includes(h.index) ? 'move' : '';
    });
  }
  // Runs before the viewer's own click handler (capture on the parent).
  const click = e => {
    if (e.target !== canvas) return;
    if (performance.now() - clickGuard < 400) { clickGuard = 0; e.stopPropagation(); return; }
    if (viewer.toolMode === 'view' && !viewer._measurePick) e.stopPropagation();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', cancel);
  host.addEventListener('click', click, true);
  viewer.vesta.detachDrag = () => {
    cancelAnimationFrame(frame); cancelAnimationFrame(hoverFrame);
    canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', cancel);
    host.removeEventListener('click', click, true);
    window.removeEventListener('keydown', escDrag, true);
    rect.remove(); readout.remove();
  };
}

/**
 * The same left dock with only the tool rail, for a viewer without the VESTA layer (the Builder).
 * Returns { dock, rail, setEmpty(empty), dispose() }; pass `dock` and `rail.measureSlot` to attachViewTools.
 */
export function buildToolDock(viewer, adapter, view = null) {
  const dock = document.createElement('div');
  dock.className = 'vesta-dock pk-tool-dock';
  dock.setAttribute('role', 'toolbar');
  dock.setAttribute('aria-label', 'Structure tools');
  ['pointerdown', 'mousedown', 'click', 'wheel', 'contextmenu', 'dblclick'].forEach(type =>
    dock.addEventListener(type, event => event.stopPropagation(), { passive: type === 'wheel' }));
  const rail = createToolRail(adapter);
  dock.appendChild(rail.el);
  // the same view buttons as the other viewers' docks, where this viewer supports them
  if (view) {
    const extra = document.createElement('div'); extra.className = 'pk-dock-view';
    extra.innerHTML = `<div class="vesta-sep pk-rail-sep"></div>
      <div class="vesta-item" data-vesta-item="view"><button type="button" data-vesta-menu="view" title="View direction" aria-label="View direction" aria-haspopup="true" aria-expanded="false"><b class="vesta-abc">abc</b><span class="pk-btn-label">Axes</span></button>
        <div class="vesta-flyout" role="menu" aria-label="View direction"><div class="vesta-flyout-title">View direction</div><div class="vesta-axes">
          <button type="button" data-dock-view="a" title="View along a">a</button><button type="button" data-dock-view="b" title="View along b">b</button><button type="button" data-dock-view="c" title="View along c">c</button>
          <button type="button" data-dock-view="top" title="Look down onto the surface (along a × b)" style="grid-column: span 3; width: auto">top (a × b)</button></div></div></div>
      <button type="button" data-dock-reset title="Reset view" aria-label="Reset view">${ICONS.reset}<span class="pk-btn-label">Reset</span></button>
      <button type="button" data-dock-png title="Save a PNG of this view" aria-label="Save PNG">${ICONS.camera}<span class="pk-btn-label">PNG</span></button>`;
    dock.appendChild(extra);
    extra.addEventListener('click', event => {
      const b = event.target.closest('button'); if (!b) return;
      if (b.dataset.dockView) { view.along?.(b.dataset.dockView); b.closest('.vesta-item')?.classList.remove('open'); }
      else if (b.hasAttribute('data-dock-reset')) view.reset?.();
      else if (b.hasAttribute('data-dock-png')) view.png?.();
    });
  }
  const closeAll = except => dock.querySelectorAll('.vesta-item.open').forEach(item => {
    if (item === except) return;
    item.classList.remove('open'); item.querySelector('[data-vesta-menu]')?.setAttribute('aria-expanded', 'false');
  });
  dock.addEventListener('click', event => {
    const button = event.target.closest('[data-vesta-menu]'); if (!button) return;
    const item = button.closest('.vesta-item'), open = !item.classList.contains('open');
    closeAll(item); rail.close();
    item.classList.toggle('open', open); button.setAttribute('aria-expanded', String(open));
  });
  const outside = event => { if (!dock.contains(event.target)) { closeAll(); rail.close(); } };
  const key = event => { if (event.key === 'Escape') { closeAll(); rail.close(); } };
  document.addEventListener('pointerdown', outside);
  document.addEventListener('keydown', key);
  viewer.container.appendChild(dock);
  const placing = { vesta: { dock }, container: viewer.container, canvas: viewer.canvas }, place = () => placeDock(placing);
  const chrome = attachDockChrome(dock, viewer.container, place);
  const ro = new ResizeObserver(place); ro.observe(viewer.container);
  const timer = setInterval(place, 600);
  requestAnimationFrame(place);
  return {
    dock, rail,
    setEmpty: empty => { dock.classList.toggle('vesta-dock-empty', Boolean(empty)); if (empty) { closeAll(); rail.close(); } else place(); },
    dispose: () => { chrome.dispose(); ro.disconnect(); clearInterval(timer); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); dock.remove(); },
  };
}

/** Call at the end of a viewer's buildStructure(). */
export function afterBuildStructure(viewer, { keepView = false } = {}) {
  if (!viewer.vesta) return;
  // buildStructure() frames the cell for a 45° lens; rescale for parallel mode (not when it kept the view).
  const s = spherical(viewer);
  if (!keepView) {
    if (s) { s.r *= viewer.vesta.distanceScale || 1; viewer._updateCamera(); }
    viewer.vesta.homeRadius = s?.r ?? null;
  }
  viewer.vesta.lastTriadKey = '';
  viewer.vesta.dock?.classList.toggle('vesta-dock-empty', !(viewer.atomMeshes?.length > 0));
  viewer.viewTools?.refresh();
  if (!(viewer.atomMeshes?.length > 0)) closeMenus(viewer);
  applyBackdrop(viewer);
}

export function disposeVestaStyle(viewer) {
  if (!viewer.vesta) return;
  viewer.viewTools?.dispose(); viewer.viewTools = null;
  viewer.axisDrawer?.dispose(); viewer.axisDrawer = null;
  viewer.vesta.detachDrag?.();
  clearInterval(viewer.vesta.placeTimer);
  viewer.vesta.dockChrome?.dispose();
  viewer.vesta.placeObserver?.disconnect();
  document.removeEventListener('pointerdown', viewer.vesta.onOutside);
  document.removeEventListener('keydown', viewer.vesta.onKey);
  window.removeEventListener(COLOUR_EVENT, viewer.vesta.onColours);
  viewer.vesta.dock?.remove();
  viewer.vesta.envTexture?.dispose();
  if (viewer.scene?.background?.isTexture) viewer.scene.background.dispose();
  viewer.vesta = null;
}
