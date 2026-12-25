import * as THREE from 'three';

// ─────────────────────────────────────────────────────────────────────────────
// Distance / angle / dihedral measurements between atoms, with optional
// minimum-image (periodic) handling, plus a 3D overlay (dashed lines, angle
// arcs and value labels) drawn into a viewer scene.
// ─────────────────────────────────────────────────────────────────────────────

export const MEASURE_TYPES = {
  distance: { label: 'Distance', atoms: 2, unit: 'Å', prefix: 'd' },
  angle: { label: 'Angle', atoms: 3, unit: '°', prefix: 'a' },
  dihedral: { label: 'Dihedral', atoms: 4, unit: '°', prefix: 't' },
};

const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const add = (p, q) => [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const norm = u => Math.hypot(u[0], u[1], u[2]);

/** Shortest vector from atom a to atom b (minimum image when periodic). */
export function separation(cif, i, j, periodic = true) {
  const a = cif.atoms[i], b = cif.atoms[j];
  if (!periodic || !cif.mat || !Number.isFinite(a.fx) || !Number.isFinite(b.fx)) return [b.x - a.x, b.y - a.y, b.z - a.z];
  let fx = b.fx - a.fx, fy = b.fy - a.fy, fz = b.fz - a.fz;
  fx -= Math.round(fx); fy -= Math.round(fy); fz -= Math.round(fz);
  const m = cif.mat;
  // Rounding the fractional difference is not always the shortest image in a skewed cell (e.g. hexagonal),
  // so the neighbouring images are checked as well.
  let best = null, bd = Infinity;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
    const x = fx + i, y = fy + j, z = fz + k;
    const v = [m[0][0] * x + m[0][1] * y + m[0][2] * z, m[1][0] * x + m[1][1] * y + m[1][2] * z, m[2][0] * x + m[2][1] * y + m[2][2] * z], d = norm(v);
    if (d < bd - 1e-9) { bd = d; best = v; }
  }
  return best;
}

/** Cartesian points for a chain of atoms, each placed at the nearest image of
 *  the previous one so angles/dihedrals use bonded geometry across the cell. */
export function chainPoints(cif, indices, periodic = true) {
  const first = cif.atoms[indices[0]], points = [[first.x, first.y, first.z]];
  for (let n = 1; n < indices.length; n++) points.push(add(points[n - 1], separation(cif, indices[n - 1], indices[n], periodic)));
  return points;
}

export function measureValue(type, points) {
  if (type === 'distance') return norm(sub(points[1], points[0]));
  if (type === 'angle') {
    const u = sub(points[0], points[1]), v = sub(points[2], points[1]);
    return Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (norm(u) * norm(v))))) * 180 / Math.PI;
  }
  const b1 = sub(points[1], points[0]), b2 = sub(points[2], points[1]), b3 = sub(points[3], points[2]);
  const n1 = cross(b1, b2), n2 = cross(b2, b3), unit = b2.map(v => v / norm(b2)), m = cross(unit, n1);   // IUPAC sign: positive = clockwise looking along the middle bond
  return Math.atan2(dot(m, n2), dot(n1, n2)) * 180 / Math.PI;
}

/** Full measurement record for atoms `indices` (0-based) in a structure. */
export function measure(cif, type, indices, periodic = true) {
  const spec = MEASURE_TYPES[type];
  if (!spec || indices.length !== spec.atoms) throw new Error(`A ${type} needs ${spec?.atoms ?? '?'} atoms.`);
  if (indices.some(index => !cif.atoms[index])) throw new Error('Atom index out of range for this structure.');
  const points = chainPoints(cif, indices, periodic);
  return { type, atoms: [...indices], periodic, value: measureValue(type, points), points };
}

export const atomTag = (cif, index) => `${cif.atoms[index].sym}${index + 1}`;
export const formatValue = (type, value) => `${value.toFixed(type === 'distance' ? 3 : 2)} ${MEASURE_TYPES[type].unit}`;

/** Re-run a measurement's atom numbers on another structure when the atoms
 *  exist there and are the same elements; otherwise null. */
export function transferMeasurement(sourceCif, targetCif, record) {
  const sameElements = record.atoms.every(index => targetCif.atoms[index] && targetCif.atoms[index].sym === sourceCif.atoms[index]?.sym);
  return sameElements ? measure(targetCif, record.type, record.atoms, record.periodic) : null;
}

export function measurementsCSV(rows) {
  const names = [];
  rows.forEach(row => row.measurements.forEach(m => { if (!names.some(n => n.name === m.name)) names.push({ name: m.name, unit: MEASURE_TYPES[m.type].unit }); }));
  const cell = value => { const text = value === undefined || value === null ? '' : String(value); return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
  const header = ['#', 'label', 'file', ...names.flatMap(({ name, unit }) => [`${name} (${unit})`, `${name} atoms`])];
  const lines = rows.map((row, index) => [index + 1, row.label, row.file, ...names.flatMap(({ name }) => {
    const m = row.measurements.find(entry => entry.name === name);
    return m ? [m.value.toFixed(m.type === 'distance' ? 4 : 3), m.atomsText] : ['', ''];
  })]);
  return [header, ...lines].map(line => line.map(cell).join(',')).join('\n') + '\n';
}

// ── 3D overlay ───────────────────────────────────────────────────────────────

const OVERLAY_COLOUR = 0xfacc15, PICK_COLOUR = 0x22d3ee;

/** Small, constant-on-screen label (does not grow when zooming in), so it
 *  never swallows the atoms it describes. `px` is the label height in CSS px. */
export function labelSprite(text, px = 17, { faint = false, colour = '#fde047' } = {}) {
  const ratio = 3, canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  const font = `600 ${11 * ratio}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.font = font;
  const padX = 5 * ratio, height = 17 * ratio, width = Math.ceil(ctx.measureText(text).width) + padX * 2;
  canvas.width = width; canvas.height = height;
  ctx.font = font;
  ctx.fillStyle = faint ? 'rgba(8,12,20,.55)' : 'rgba(8,12,20,.62)';
  ctx.beginPath(); ctx.roundRect(1, 1, width - 2, height - 2, 5 * ratio); ctx.fill();
  ctx.fillStyle = colour; ctx.textBaseline = 'middle'; ctx.fillText(text, padX, height / 2 + ratio * 0.5);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true, sizeAttenuation: false }));
  const aspect = width / height, size = new THREE.Vector2();
  // With sizeAttenuation off, on-screen height = scale.y / tan(fov/2) in NDC;
  // rescale every frame so the label stays `px` pixels tall in any lens/zoom.
  sprite.onBeforeRender = (renderer, _scene, camera) => {
    renderer.getSize(size);
    const k = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov || 45) / 2) / ((camera.zoom || 1) * Math.max(1, size.y));
    sprite.scale.set(px * aspect * k, px * k, 1);
  };
  sprite.renderOrder = 1001;
  return sprite;
}

function dashed(points, colour, dash) {
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({ color: colour, dashSize: dash, gapSize: dash * 0.7, depthTest: false, transparent: true }));
  line.computeLineDistances();
  line.renderOrder = 1000;
  return line;
}

export function clearOverlay(viewer) {
  const group = viewer.measureGroup; if (!group) return;
  group.traverse(object => { object.geometry?.dispose(); object.material?.map?.dispose(); object.material?.dispose(); });
  viewer.scene.remove(group);
  viewer.measureGroup = null;
}

/** Draw measurements (and in-progress picks) into a viewer showing `cif`. */
export function drawOverlay(viewer, cif, records, picks = [], { labels = true } = {}) {
  clearOverlay(viewer);
  const group = new THREE.Group();
  group.name = 'measurements';
  const centre = viewer.bondCentre || { x: 0, y: 0, z: 0 };
  const size = Math.max(cif.cell?.a || 10, cif.cell?.b || 10, cif.cell?.c || 10);
  const dash = Math.max(0.08, size * 0.008);
  const toScene = p => new THREE.Vector3(p[0] - centre.x, p[1] - centre.y, p[2] - centre.z);
  records.forEach(record => {
    const points = chainPoints(cif, record.atoms, record.periodic).map(toScene);
    group.add(dashed(points, OVERLAY_COLOUR, dash));
    let anchor;
    if (record.type === 'angle') {
      const [a, v, b] = points, u1 = a.clone().sub(v), u2 = b.clone().sub(v);
      const radius = Math.min(u1.length(), u2.length()) * 0.35, arc = [];
      const n1 = u1.clone().normalize(), n2 = u2.clone().normalize(), omega = n1.angleTo(n2);
      for (let k = 0; k <= 20; k++) {
        const t = k / 20, s = Math.sin(omega) || 1;
        const dir = n1.clone().multiplyScalar(Math.sin((1 - t) * omega) / s).add(n2.clone().multiplyScalar(Math.sin(t * omega) / s));
        arc.push(v.clone().addScaledVector(dir, radius));
      }
      group.add(dashed(arc, OVERLAY_COLOUR, dash * 0.6));
      anchor = arc[10].clone();
    } else if (record.type === 'dihedral') anchor = points[1].clone().lerp(points[2], 0.5);
    else anchor = points[0].clone().lerp(points[1], 0.5);
    if (!labels) return;
    const sprite = labelSprite(`${record.name} ${formatValue(record.type, record.value)}`);
    sprite.position.copy(anchor);
    sprite.center.set(0.5, -0.45); // sits just above the line, clear of the atoms
    group.add(sprite);
  });
  // Highlight picked atoms of a measurement in progress.
  picks.forEach((index, order) => {
    const atom = cif.atoms[index]; if (!atom) return;
    const ring = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 14),
      new THREE.MeshBasicMaterial({ color: PICK_COLOUR, wireframe: true, depthTest: false, transparent: true, opacity: 0.85 }));
    ring.position.copy(toScene([atom.x, atom.y, atom.z]));
    ring.renderOrder = 999;
    group.add(ring);
    const tag = labelSprite(String(order + 1), 15, { faint: true });
    tag.position.copy(ring.position);
    tag.center.set(-0.6, -0.6);
    group.add(tag);
  });
  viewer.scene.add(group);
  viewer.measureGroup = group;
}
