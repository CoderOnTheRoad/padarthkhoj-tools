// ─────────────────────────────────────────────────────────────────────────────
// Structure Image Studio — three.js scene.
// Instanced spheres and cylinders (fast for thousands of atoms), finishes,
// outlines, highlight halos, ambient occlusion (GTAO), lighting presets,
// depth cueing, unit cell, polyhedra and displacement arrows. Renders the
// screen view and exact-size offscreen images for export.
// ─────────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';

const SPHERE = new THREE.SphereGeometry(1, 48, 32);
const CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false);
const CONE = new THREE.ConeGeometry(1, 1, 24);
const UP = new THREE.Vector3(0, 1, 0);

export const LIGHTS = {
  studio: { label: 'Studio', key: 1.35, fill: 0.3, hemi: 0.18, env: 0.38 },
  soft: { label: 'Soft', key: 0.8, fill: 0.45, hemi: 0.35, env: 0.6 },
  dramatic: { label: 'Dramatic', key: 2.0, fill: 0.08, hemi: 0.05, env: 0.15 },
  flat: { label: 'Flat (print)', key: 0.45, fill: 0.25, hemi: 0.9, env: 0.2 },
};
export const FINISHES = { glossy: 'Glossy', matte: 'Matte', flat: 'Flat (cartoon)' };

function makeMaterial(finish, opacity, side = THREE.FrontSide) {
  const common = { vertexColors: false, transparent: opacity < 1, opacity, side, depthWrite: opacity >= 1 };
  if (finish === 'matte') return new THREE.MeshStandardMaterial({ ...common, roughness: 0.78, metalness: 0 });
  if (finish === 'flat') {
    const tones = new Uint8Array([90, 170, 255]);
    const ramp = new THREE.DataTexture(tones, 3, 1, THREE.RedFormat); ramp.needsUpdate = true;
    ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
    return new THREE.MeshToonMaterial({ ...common, gradientMap: ramp });
  }
  return new THREE.MeshPhysicalMaterial({ ...common, roughness: 0.3, metalness: 0.02, clearcoat: 0.55, clearcoatRoughness: 0.22 });
}

export class StudioRenderer {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, -1000, 1000);
    this.persp = new THREE.PerspectiveCamera(30, 1, 0.1, 5000);
    this.camera = this.ortho;
    this.ortho.position.set(0, 0, 50); this.persp.position.set(0, 0, 50);
    this._setupLights();
    this._setupEnvironment();
    this.controls = new TrackballControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { rotateSpeed: 3.2, zoomSpeed: 1.2, panSpeed: 0.8, staticMoving: true });
    this.controls.addEventListener('change', () => { this.needsRender = true; this.onCameraChange?.(); });
    this.radius = 10;
    this.viewHeight = 20; // world units visible vertically (ortho at zoom 1)
    this.picking = [];
    this.needsRender = true;
    this._resize = new ResizeObserver(() => this.resize()); this._resize.observe(container);
    this.resize();
    const loop = () => { this._raf = requestAnimationFrame(loop); this.controls.update(); if (this.needsRender) { this.render(); this.needsRender = false; } };
    loop();
  }

  dispose() {
    cancelAnimationFrame(this._raf); this._resize.disconnect(); this.controls.dispose();
    this._clear(); this.composer?.dispose?.(); this.renderer.dispose(); this.renderer.domElement.remove();
    this.envTexture?.dispose();
  }

  _setupLights() {
    this.key = new THREE.DirectionalLight(0xffffff, 1.35);
    this.fill = new THREE.DirectionalLight(0xdfe8ff, 0.3);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445566, 0.18);
    [this.ortho, this.persp].forEach(cam => { this.scene.add(cam); });
    this.scene.add(this.hemi);
    this._attachLights(this.camera);
  }
  _attachLights(cam) {
    cam.add(this.key); cam.add(this.fill);
    this.key.position.set(-8, 10, 7); this.fill.position.set(8, -5, 4);
    this.key.target.position.set(0, 0, -1); this.fill.target.position.set(0, 0, -1);
    cam.add(this.key.target); cam.add(this.fill.target);
  }
  _setupEnvironment() {
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const room = new RoomEnvironment();
      this.envTexture = pmrem.fromScene(room, 0.04).texture;
      this.scene.environment = this.envTexture;
      pmrem.dispose();
    } catch { /* optional */ }
  }

  resize() {
    const { width, height } = this.container.getBoundingClientRect();
    if (width < 2 || height < 2) return;
    this.width = width; this.height = height;
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = `${width}px`; this.renderer.domElement.style.height = `${height}px`;
    this._updateProjection(this.camera, width / height, 1);
    this.composer = null; // rebuilt lazily at the new size
    this.controls.handleResize?.();
    this.needsRender = true;
  }

  _updateProjection(cam, aspect, heightFactor) {
    if (cam.isOrthographicCamera) {
      const h = this.viewHeight * heightFactor / 2;
      cam.left = -h * aspect; cam.right = h * aspect; cam.top = h; cam.bottom = -h;
    } else {
      const base = THREE.MathUtils.degToRad(this.fov || 30) / 2;
      cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(base) * heightFactor));
      cam.aspect = aspect;
    }
    cam.updateProjectionMatrix();
  }

  // ── Look ────────────────────────────────────────────────────────────────
  setAppearance(g) {
    this.g = g;
    const L = LIGHTS[g.light] || LIGHTS.studio;
    this.key.intensity = L.key; this.fill.intensity = L.fill; this.hemi.intensity = L.hemi;
    this.scene.environmentIntensity = g.finish === 'flat' ? 0 : L.env;
    this.renderer.toneMapping = g.finish === 'flat' ? THREE.NoToneMapping : THREE.NeutralToneMapping;
    this.background = g.background === 'transparent' ? null
      : new THREE.Color(g.background === 'black' ? '#000000' : g.background === 'custom' ? g.backgroundColour : '#ffffff');
    // The background is painted outside WebGL (CSS on screen, a 2D fill on export)
    // so tone mapping cannot tint it: "white" stays exactly #ffffff.
    this.scene.background = null;
    this.container.style.background = this.background ? `#${this.background.getHexString()}` : 'repeating-conic-gradient(#d9dde2 0% 25%, #ffffff 0% 50%) 50% / 18px 18px';
    this.fov = g.fov;
    const wanted = g.projection === 'persp' ? this.persp : this.ortho;
    if (wanted !== this.camera) this._switchCamera(wanted);
    this._updateProjection(this.camera, (this.width || 1) / (this.height || 1), 1);
    this._applyFog();
    this.composer = null;
    this.needsRender = true;
  }

  _switchCamera(next) {
    const prev = this.camera;
    next.position.copy(prev.position); next.quaternion.copy(prev.quaternion); next.up.copy(prev.up);
    if (next.isPerspectiveCamera) {
      // keep the apparent size: distance so that the view height matches
      const dist = (this.viewHeight / prev.zoom) / 2 / Math.tan(THREE.MathUtils.degToRad(this.fov || 30) / 2);
      const dir = new THREE.Vector3().subVectors(prev.position, this.controls.target).normalize();
      next.position.copy(this.controls.target).addScaledVector(dir, dist);
      next.near = Math.max(0.1, dist / 100); next.far = dist + this.radius * 40 + 500;
    } else {
      const dist = prev.position.distanceTo(this.controls.target);
      next.zoom = this.viewHeight / (2 * dist * Math.tan(THREE.MathUtils.degToRad(this.fov || 30) / 2));
      const dir = new THREE.Vector3().subVectors(prev.position, this.controls.target).normalize();
      next.position.copy(this.controls.target).addScaledVector(dir, this.radius * 4 + 50);
    }
    prev.remove(this.key); prev.remove(this.fill); prev.remove(this.key.target); prev.remove(this.fill.target);
    this._attachLights(next);
    this.camera = next;
    this.controls.object = next;
    this.controls.update();
  }

  _applyFog() {
    const cue = this.g?.depthCue || 0;
    if (!cue) { this.scene.fog = null; return; }
    const d = this.camera.position.distanceTo(this.controls.target);
    const colour = this.background || new THREE.Color('#ffffff');
    this.scene.fog = new THREE.Fog(colour, d - this.radius * (1 - cue * 0.6), d + this.radius * (1.6 - cue));
  }

  // ── Scene content ───────────────────────────────────────────────────────
  _clear() {
    this.root.traverse(o => { if (o.isMesh || o.isLineSegments) { if (o.geometry !== SPHERE && o.geometry !== CYLINDER && o.geometry !== CONE) o.geometry.dispose(); [].concat(o.material).forEach(m => { m.gradientMap?.dispose(); m.dispose(); }); } });
    this.root.clear();
    this.picking = [];
  }

  /**
   * scene: { atoms:[{x,y,z}], looks:[{radius,colour,opacity,hidden,halo,style}], bonds:[{a,b,look}],
   *          centre:[x,y,z], cell:{edges:[[p,q]...], colour, width, dashed} | null,
   *          polyhedra:[{points:[[x,y,z]...], colour, opacity, edges}], arrows:[{from,to,colour,width}] }
   */
  build(scene) {
    this._clear();
    const g = this.g, [cx, cy, cz] = scene.centre;
    this.root.position.set(-cx, -cy, -cz);
    this.atomData = scene.atoms; this.looks = scene.looks;
    const outline = g.outline?.on ? { colour: new THREE.Color(g.outline.colour), w: 0.02 * (g.outline.width || 1) } : null;
    const tmp = new THREE.Object3D(), colour = new THREE.Color();

    // Atoms, grouped by opacity
    const buckets = new Map();
    scene.atoms.forEach((a, i) => {
      const l = scene.looks[i]; if (l.hidden) return;
      const op = Math.round(l.opacity * 100) / 100;
      if (!buckets.has(op)) buckets.set(op, []);
      buckets.get(op).push(i);
    });
    for (const [op, list] of buckets) {
      const mesh = new THREE.InstancedMesh(SPHERE, makeMaterial(g.finish, op), list.length);
      list.forEach((i, k) => {
        const a = scene.atoms[i], r = scene.looks[i].radius;
        tmp.position.set(a.x, a.y, a.z); tmp.scale.setScalar(r); tmp.updateMatrix();
        mesh.setMatrixAt(k, tmp.matrix); mesh.setColorAt(k, colour.set(scene.looks[i].colour));
      });
      mesh.userData.indices = list; mesh.renderOrder = op < 1 ? 2 : 0;
      this.root.add(mesh); this.picking.push(mesh);
      if (outline && op >= 1) this.root.add(this._shell(list.map(i => [scene.atoms[i], scene.looks[i].radius + outline.w * 2]), outline.colour, 1));
    }
    // Highlight halos, one set per colour
    const halos = new Map();
    scene.atoms.forEach((a, i) => { const l = scene.looks[i]; if (l.halo && !l.hidden) halos.set(l.halo, [...(halos.get(l.halo) || []), [a, l.radius * 1.3 + 0.12]]); });
    halos.forEach((items, c) => this.root.add(this._shell(items, new THREE.Color(c), 0.5)));

    // Bonds: two half-cylinders per bond, grouped by opacity
    const halves = new Map();
    scene.bonds.forEach(b => {
      const op = Math.round(b.look.opacity * 100) / 100;
      if (!halves.has(op)) halves.set(op, []);
      const A = scene.atoms[b.a], B = scene.atoms[b.b], mid = [(A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2];
      halves.get(op).push([[A.x, A.y, A.z], mid, b.look.radius, b.look.colourA], [mid, [B.x, B.y, B.z], b.look.radius, b.look.colourB]);
    });
    for (const [op, list] of halves) {
      const mesh = new THREE.InstancedMesh(CYLINDER, makeMaterial(g.finish, op), list.length);
      list.forEach(([p, q, r, c], k) => { cylinderMatrix(tmp, p, q, r); mesh.setMatrixAt(k, tmp.matrix); mesh.setColorAt(k, colour.set(c)); });
      mesh.renderOrder = op < 1 ? 2 : 0;
      this.root.add(mesh);
      if (outline && op >= 1) {
        const shell = new THREE.InstancedMesh(CYLINDER, new THREE.MeshBasicMaterial({ color: outline.colour, side: THREE.BackSide }), list.length);
        list.forEach(([p, q, r], k) => { cylinderMatrix(tmp, p, q, r + outline.w * 2); shell.setMatrixAt(k, tmp.matrix); });
        this.root.add(shell);
      }
    }

    // Unit cell
    if (scene.cell) {
      const segs = [];
      scene.cell.edges.forEach(([p, q]) => {
        if (!scene.cell.dashed) { segs.push([p, q]); return; }
        const len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), n = Math.max(1, Math.round(len / 0.5));
        for (let k = 0; k < n; k += 2) segs.push([lerp(p, q, k / n), lerp(p, q, Math.min(1, (k + 1) / n))]);
      });
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(scene.cell.colour), toneMapped: false });
      const mesh = new THREE.InstancedMesh(CYLINDER, mat, segs.length);
      segs.forEach(([p, q], k) => { cylinderMatrix(tmp, p, q, scene.cell.width); mesh.setMatrixAt(k, tmp.matrix); });
      this.root.add(mesh);
    }

    // Polyhedra
    (scene.polyhedra || []).forEach(p => {
      try {
        const geo = new ConvexGeometry(p.points.map(v => new THREE.Vector3(...v)));
        const mat = makeMaterial(g.finish === 'flat' ? 'flat' : 'matte', p.opacity);
        mat.color = new THREE.Color(p.colour); mat.side = THREE.DoubleSide; mat.depthWrite = p.opacity >= 0.99;
        const mesh = new THREE.Mesh(geo, mat); mesh.renderOrder = 1;
        this.root.add(mesh);
        if (p.edges) {
          const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 1), new THREE.LineBasicMaterial({ color: new THREE.Color(p.colour).multiplyScalar(0.55) }));
          this.root.add(lines);
        }
      } catch { /* degenerate (coplanar) set: skip */ }
    });

    // Arrows
    const arrows = scene.arrows || [];
    if (arrows.length) {
      const shafts = new THREE.InstancedMesh(CYLINDER, makeMaterial(g.finish, 1), arrows.length);
      const heads = new THREE.InstancedMesh(CONE, makeMaterial(g.finish, 1), arrows.length);
      arrows.forEach((ar, k) => {
        const dir = new THREE.Vector3(ar.to[0] - ar.from[0], ar.to[1] - ar.from[1], ar.to[2] - ar.from[2]);
        const len = dir.length(), headLen = Math.min(len * 0.45, ar.width * 5);
        const shaftEnd = new THREE.Vector3(...ar.from).addScaledVector(dir.clone().normalize(), Math.max(0, len - headLen));
        cylinderMatrix(tmp, ar.from, shaftEnd.toArray(), ar.width); shafts.setMatrixAt(k, tmp.matrix); shafts.setColorAt(k, colour.set(ar.colour));
        tmp.position.copy(shaftEnd).addScaledVector(dir.clone().normalize(), headLen / 2);
        tmp.quaternion.setFromUnitVectors(UP, dir.clone().normalize()); tmp.scale.set(ar.width * 2.4, headLen, ar.width * 2.4); tmp.updateMatrix();
        heads.setMatrixAt(k, tmp.matrix); heads.setColorAt(k, colour.set(ar.colour));
      });
      this.root.add(shafts, heads);
    }
    this.needsRender = true;
  }

  _shell(items, colour, opacity) {
    const mat = new THREE.MeshBasicMaterial({ color: colour, side: THREE.BackSide, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, toneMapped: false });
    const mesh = new THREE.InstancedMesh(SPHERE, mat, items.length);
    const tmp = new THREE.Object3D();
    items.forEach(([a, r], k) => { tmp.position.set(a.x, a.y, a.z); tmp.scale.setScalar(r); tmp.updateMatrix(); mesh.setMatrixAt(k, tmp.matrix); });
    return mesh;
  }

  // ── Camera ──────────────────────────────────────────────────────────────
  frame(radius) {
    this.radius = Math.max(2, radius);
    this.viewHeight = this.radius * 2.3;
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize();
    if (!Number.isFinite(dir.x) || dir.lengthSq() < 0.5) dir.set(0, 0, 1);
    this.controls.target.set(0, 0, 0);
    this.ortho.zoom = 1; this.ortho.updateProjectionMatrix();
    const dist = this.camera.isPerspectiveCamera ? this.viewHeight / 2 / Math.tan(THREE.MathUtils.degToRad(this.fov || 30) / 2) : this.radius * 4 + 50;
    this.camera.position.copy(dir.multiplyScalar(dist));
    this.ortho.near = -this.radius * 20; this.ortho.far = this.radius * 40 + 200;
    if (this.camera.isPerspectiveCamera) { this.persp.near = Math.max(0.1, dist / 100); this.persp.far = dist + this.radius * 40 + 500; }
    this._updateProjection(this.camera, this.width / this.height, 1);
    this.controls.update(); this._applyFog(); this.needsRender = true;
  }

  /**
   * Zoom so that the given points (structure coordinates, plus a margin) fill a
   * frame of aspect `aspect` occupying `heightFactor` of the view height.
   */
  fitPoints(points, aspect, heightFactor = 1, margin = 1.2) {
    if (!points.length) return;
    const q = this.camera.quaternion.clone().invert(), v = new THREE.Vector3();
    let hx = 0, hy = 0;
    points.forEach(([x, y, z, r = 0]) => {
      v.set(x, y, z).add(this.root.position).applyQuaternion(q);
      hx = Math.max(hx, Math.abs(v.x) + r); hy = Math.max(hy, Math.abs(v.y) + r);
    });
    const needed = 2 * Math.max(hy, hx / aspect) * margin / heightFactor;
    if (this.camera.isOrthographicCamera) { this.camera.zoom = this.viewHeight / Math.max(1e-3, needed); this.camera.updateProjectionMatrix(); }
    else {
      const dist = needed / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
      const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target).normalize();
      this.camera.position.copy(this.controls.target).addScaledVector(dir, dist + Math.max(hx, hy));
    }
    this.controls.update(); this._applyFog(); this.needsRender = true;
  }

  /** Look along `dir` (unit vector, from camera towards the structure) with `up`. */
  lookAlong(dir, up = null) {
    const d = new THREE.Vector3(...dir).normalize();
    let u = up ? new THREE.Vector3(...up) : new THREE.Vector3(0, 1, 0);
    if (Math.abs(u.clone().normalize().dot(d)) > 0.98) u = Math.abs(d.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const dist = this.camera.position.distanceTo(this.controls.target) || this.radius * 4;
    this.camera.position.copy(this.controls.target).addScaledVector(d, -dist);
    this.camera.up.copy(u.sub(d.clone().multiplyScalar(u.dot(d))).normalize());
    this.camera.lookAt(this.controls.target);
    this.controls.update(); this._applyFog(); this.needsRender = true;
  }

  /** Rotate the view by `deg` about a screen axis ('x' right, 'y' up, 'z' towards viewer). */
  rotateScreen(axis, deg) {
    const cam = this.camera, t = this.controls.target;
    const back = new THREE.Vector3().subVectors(cam.position, t);
    const right = new THREE.Vector3().crossVectors(cam.up, back).normalize();
    const vec = axis === 'x' ? right : axis === 'y' ? cam.up.clone().normalize() : back.clone().normalize();
    const q = new THREE.Quaternion().setFromAxisAngle(vec, THREE.MathUtils.degToRad(deg));
    back.applyQuaternion(q); cam.up.applyQuaternion(q);
    cam.position.copy(t).add(back); cam.lookAt(t);
    this.controls.update(); this.needsRender = true;
  }

  getCamera() {
    const c = this.camera;
    return { position: c.position.toArray(), up: c.up.toArray(), target: this.controls.target.toArray(), zoom: c.zoom, projection: c.isPerspectiveCamera ? 'persp' : 'ortho', viewHeight: this.viewHeight, radius: this.radius };
  }
  setCamera(v) {
    if (!v) return;
    if (v.viewHeight) this.viewHeight = v.viewHeight;
    if (v.radius) this.radius = v.radius;
    const c = this.camera;
    c.position.fromArray(v.position); c.up.fromArray(v.up); this.controls.target.fromArray(v.target || [0, 0, 0]);
    if (c.isOrthographicCamera && v.zoom) c.zoom = v.zoom;
    c.lookAt(this.controls.target);
    this._updateProjection(c, this.width / this.height, 1);
    this.controls.update(); this._applyFog(); this.needsRender = true;
  }
  /** Direction from camera to target (unit) and up, for hand-offs and batch export. */
  orientation() {
    const d = new THREE.Vector3().subVectors(this.controls.target, this.camera.position).normalize();
    return { dir: d.toArray(), up: this.camera.up.toArray() };
  }

  // ── Picking ─────────────────────────────────────────────────────────────
  pick(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.camera);
    const hit = ray.intersectObjects(this.picking, false)[0];
    return hit ? hit.object.userData.indices[hit.instanceId] : null;
  }

  /** Screen position (CSS px in the viewport) of a world point in structure coordinates. */
  project(p, camera = this.camera, w = this.width, h = this.height) {
    const v = new THREE.Vector3(p[0], p[1], p[2]).add(this.root.position).project(camera);
    return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, z: v.z };
  }

  /** A Cartesian direction as seen on screen: [right, up] components (length ≤ 1). */
  screenAxis(d) {
    const v = new THREE.Vector3(...d).applyQuaternion(this.camera.quaternion.clone().invert());
    return [v.x, v.y];
  }

  /** Pixels per Å on screen (orthographic only). */
  pixelsPerAngstrom(h = this.height, heightFactor = 1) {
    if (!this.camera.isOrthographicCamera) return null;
    return h / (this.viewHeight * heightFactor / this.camera.zoom);
  }

  // ── Rendering ───────────────────────────────────────────────────────────
  _composer(width, height, camera, samples = 4) {
    const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples });
    const composer = new EffectComposer(this.renderer, target);
    composer.setPixelRatio(1);
    composer.setSize(width, height);
    composer.addPass(new RenderPass(this.scene, camera));
    if (this.g?.ao?.on && this.g.finish !== 'flat') {
      const ao = new GTAOPass(this.scene, camera, width, height);
      ao.updateGtaoMaterial({ radius: Math.max(0.6, this.radius * 0.08) * (0.6 + 0.4 * (this.g.ao.strength || 1)), distanceExponent: 1.4, thickness: 1.5, scale: 1, samples: 16 });
      ao.updatePdMaterial?.({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
      ao.blendIntensity = Math.min(1.5, 0.6 + 0.5 * (this.g.ao.strength || 1));
      composer.addPass(ao);
    }
    composer.addPass(new OutputPass());
    return composer;
  }

  render() {
    if (!this.width) return;
    this.renderer.setClearColor(0x000000, 0);
    if (!this.composer || this.composer._camera !== this.camera) {
      this.composer?.dispose?.();
      const pr = this.renderer.getPixelRatio();
      this.composer = this._composer(Math.round(this.width * pr), Math.round(this.height * pr), this.camera);
      this.composer.setPixelRatio(pr); this.composer.setSize(this.width, this.height);
      this.composer._camera = this.camera;
    }
    this.composer.render();
    this.onRender?.();
  }

  /**
   * Render an exact-size image. `heightFactor` < 1 shrinks the vertical extent so
   * the export matches the on-screen frame guide. Returns a 2D canvas.
   */
  renderImage(width, height, { heightFactor = 1, transparent = false } = {}) {
    const max = this.renderer.capabilities.maxRenderbufferSize || 8192;
    if (width > max || height > max) throw new Error(`This browser can render at most ${max} × ${max} px. Lower the DPI or size.`);
    const cam = this.camera.clone();
    this._updateProjection(cam, width / height, heightFactor);
    const prevPR = this.renderer.getPixelRatio(), prevSize = new THREE.Vector2();
    this.renderer.getSize(prevSize);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    const composer = this._composer(width, height, cam);
    this.renderer.setClearColor(0x000000, 0);
    composer.render();
    const out = document.createElement('canvas'); out.width = width; out.height = height;
    const ctx = out.getContext('2d');
    if (!transparent && this.background) { ctx.fillStyle = `#${this.background.getHexString()}`; ctx.fillRect(0, 0, width, height); }
    ctx.drawImage(this.renderer.domElement, 0, 0);
    composer.dispose?.(); composer.renderTarget1?.dispose(); composer.renderTarget2?.dispose();
    this.renderer.setPixelRatio(prevPR); this.renderer.setSize(prevSize.x, prevSize.y, false);
    this.composer = null; this.needsRender = true;
    out.camera = cam;
    return out;
  }
}

function cylinderMatrix(obj, p, q, r) {
  const a = new THREE.Vector3(...p), b = new THREE.Vector3(...q), d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  obj.position.copy(a).addScaledVector(d, 0.5);
  obj.quaternion.setFromUnitVectors(UP, len > 1e-9 ? d.normalize() : UP);
  obj.scale.set(r, len, r);
  obj.updateMatrix();
}
const lerp = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
