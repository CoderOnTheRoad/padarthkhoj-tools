// ─────────────────────────────────────────────────────────────────────────────
// Shared vs per-structure display settings for the Structure Gallery.
//
// Every setting has a shared value. A structure may override any of them
// ("this structure only"). Applying a change to "all structures" sets the
// shared value and clears that override everywhere, so it really reaches all.
// Shared atom colours are the app-wide colour table (atomColours.js); only
// per-structure colour overrides live here.
// ─────────────────────────────────────────────────────────────────────────────

export const pairKey = (a, b) => [a, b].sort().join('|');

export function createShared() {
  return {
    style: 'ball',
    box: true,
    edges: false,
    repeat: [1, 1, 1],
    elements: {}, // element → 'fade' | 'hide' (absent = shown)
    bond: { visible: true, scale: 1.15, skipMetalMetal: null, rules: [] },
  };
}

export function createLocal() {
  return { bond: {}, rules: [], colours: {}, elements: {} };
}

export function hasLocalSettings(local) {
  if (!local) return false;
  return ['style', 'box', 'edges', 'repeat'].some(key => key in local)
    || Object.keys(local.bond).length > 0 || local.rules.length > 0 || Object.keys(local.colours).length > 0
    || Object.keys(local.elements || {}).length > 0;
}

/** Effective settings for one structure. */
export function effectiveSettings(shared, local = createLocal()) {
  const rules = new Map(shared.bond.rules.map(rule => [pairKey(rule.a, rule.b), { ...rule, scope: 'all' }]));
  local.rules.forEach(rule => rules.set(pairKey(rule.a, rule.b), { ...rule, scope: 'this' }));
  return {
    style: local.style ?? shared.style,
    box: local.box ?? shared.box,
    edges: local.edges ?? shared.edges,
    repeat: local.repeat ?? shared.repeat ?? [1, 1, 1],
    elements: Object.fromEntries(Object.entries({ ...(shared.elements || {}), ...(local.elements || {}) }).filter(([, mode]) => mode !== 'show')),
    bond: {
      visible: local.bond.visible ?? shared.bond.visible,
      scale: local.bond.scale ?? shared.bond.scale,
      skipMetalMetal: local.bond.skipMetalMetal ?? shared.bond.skipMetalMetal,
      rules: [...rules.values()],
    },
    colours: { ...local.colours },
  };
}

/** Set a simple setting ('style' | 'box' | 'edges') for the chosen scope. */
export function setSetting(shared, items, active, scope, key, value) {
  if (scope === 'all') {
    shared[key] = value;
    items.forEach(item => { delete item.local[key]; });
  } else if (active) active.local[key] = value;
}

/** Set a bond setting ('visible' | 'scale' | 'skipMetalMetal'). */
export function setBondSetting(shared, items, active, scope, key, value) {
  if (scope === 'all') {
    shared.bond[key] = value;
    items.forEach(item => { delete item.local.bond[key]; });
  } else if (active) active.local.bond[key] = value;
}

/** Add or replace a pair rule, e.g. { a:'C', b:'C', min:1.2, max:1.7 }. */
export function setPairRule(shared, items, active, scope, rule) {
  const key = pairKey(rule.a, rule.b), clean = { a: rule.a, b: rule.b, min: Number(rule.min), max: Number(rule.max) };
  if (!(clean.max >= clean.min) || clean.min < 0) throw new Error('Maximum must be at least the minimum distance.');
  if (scope === 'all') {
    shared.bond.rules = [...shared.bond.rules.filter(r => pairKey(r.a, r.b) !== key), clean];
    items.forEach(item => { item.local.rules = item.local.rules.filter(r => pairKey(r.a, r.b) !== key); });
  } else if (active) active.local.rules = [...active.local.rules.filter(r => pairKey(r.a, r.b) !== key), clean];
}

export function removePairRule(shared, active, ruleScope, a, b) {
  const key = pairKey(a, b);
  if (ruleScope === 'all') shared.bond.rules = shared.bond.rules.filter(r => pairKey(r.a, r.b) !== key);
  else if (active) active.local.rules = active.local.rules.filter(r => pairKey(r.a, r.b) !== key);
}

/** Per-structure colour (shared colours are handled by atomColours.js). */
export function setLocalColour(active, element, hex) {
  if (!active) return;
  if (hex) active.local.colours[element] = hex; else delete active.local.colours[element];
}

export function clearLocalColours(items, elements) {
  items.forEach(item => { elements.forEach(element => { delete item.local.colours[element]; }); });
}

/** Element display mode: 'show' | 'fade' | 'hide'. A "this only" 'show'
 *  is stored explicitly so it can override a shared fade/hide. */
export function setElementMode(shared, items, active, scope, element, mode) {
  shared.elements ||= {};
  if (scope === 'all') {
    if (mode === 'show') delete shared.elements[element]; else shared.elements[element] = mode;
    items.forEach(item => { if (item.local.elements) delete item.local.elements[element]; });
  } else if (active) {
    active.local.elements ||= {};
    active.local.elements[element] = mode;
  }
}

/** Display-only supercell: repeat the cell na × nb × nc. Atom k of copy c is
 *  index c·N + k, so `index % N` gives the original atom. */
export function supercellCif(cif, [na, nb, nc] = [1, 1, 1]) {
  if (na === 1 && nb === 1 && nc === 1) return cif;
  const m = cif.mat, col = k => [m[0][k], m[1][k], m[2][k]], [a, b, c] = [col(0), col(1), col(2)];
  const atoms = [];
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) for (let k = 0; k < nc; k++) {
    const shift = [0, 1, 2].map(axis => a[axis] * i + b[axis] * j + c[axis] * k);
    cif.atoms.forEach(atom => atoms.push({
      ...atom, x: atom.x + shift[0], y: atom.y + shift[1], z: atom.z + shift[2],
      fx: (atom.fx + i) / na, fy: (atom.fy + j) / nb, fz: (atom.fz + k) / nc,
    }));
  }
  return {
    ...cif, atoms,
    cell: { ...cif.cell, a: cif.cell.a * na, b: cif.cell.b * nb, c: cif.cell.c * nc },
    mat: m.map(row => [row[0] * na, row[1] * nb, row[2] * nc]),
  };
}
