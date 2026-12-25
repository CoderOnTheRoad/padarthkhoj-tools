// ─────────────────────────────────────────────────────────────────────────────
// Structure Gallery session files (.pkgallery.json): every structure with its
// label, per-structure settings and measurements, plus the shared settings,
// colours, descriptors, background and compare/view options. Plain JSON, so a
// colleague can open it in their browser (also on GitHub Pages).
// ─────────────────────────────────────────────────────────────────────────────

import { isFull } from './cifOrdering.js';

export const SESSION_FORMAT = 'padarthkhoj-gallery-session';
export const SESSION_EXTENSION = '.pkgallery.json';

const num = value => (Number.isFinite(Number(value)) ? Number(value) : 0);

/** Keep only what the viewer needs from a structure (drops parser extras). */
export function compactCif(cif) {
  return {
    cell: { a: num(cif.cell.a), b: num(cif.cell.b), c: num(cif.cell.c), alpha: num(cif.cell.alpha), beta: num(cif.cell.beta), gamma: num(cif.cell.gamma) },
    mat: cif.mat.map(row => row.map(num)),
    ...(cif.orderingProblem ? { orderingProblem: cif.orderingProblem } : {}),
    atoms: cif.atoms.map(atom => ({
      sym: atom.sym, label: atom.label, x: num(atom.x), y: num(atom.y), z: num(atom.z),
      fx: num(atom.fx), fy: num(atom.fy), fz: num(atom.fz), ...(atom.fixed ? { fixed: true } : {}), ...(isFull(atom.occupancy) ? {} : { occupancy: atom.occupancy }),
    })),
  };
}

export function buildSession({ items, shared, colours, descriptors, view, compare, measureCounts, activeId }) {
  const indexOf = id => items.findIndex(item => item.id === id);
  return {
    format: SESSION_FORMAT, version: 1, created: new Date().toISOString(), app: 'Padarthkhoj Tools — Structure Gallery',
    structures: items.map(item => ({
      name: item.name, label: item.label, format: item.format, cif: compactCif(item.cif),
      local: item.local,
      measurements: (item.measurements || []).map(({ name, type, atoms, periodic, value, atomsText }) => ({ name, type, atoms, periodic, value, atomsText })),
    })),
    shared, colours, descriptors,
    view: { ...view, activeIndex: Math.max(0, indexOf(activeId)) },
    compare: { ...compare, refIndex: Math.max(0, indexOf(compare.refId)), refId: undefined },
    measureCounts,
  };
}

/** Validate a session file (text or object). Throws a readable error. */
export function parseSession(input) {
  let data = input;
  if (typeof input === 'string') { try { data = JSON.parse(input); } catch { throw new Error('This session file is not valid JSON.'); } }
  if (data?.format !== SESSION_FORMAT) throw new Error('This is not a Structure Gallery session file.');
  if (!Array.isArray(data.structures) || !data.structures.length) throw new Error('The session contains no structures.');
  data.structures.forEach((entry, index) => {
    const cif = entry?.cif;
    if (!cif?.mat || cif.mat.length !== 3 || !Array.isArray(cif.atoms) || !cif.atoms.length) throw new Error(`Structure ${index + 1} in the session is incomplete.`);
    if (cif.atoms.some(atom => typeof atom.sym !== 'string' || ![atom.x, atom.y, atom.z, atom.fx, atom.fy, atom.fz].every(Number.isFinite))) {
      throw new Error(`Structure ${index + 1} has invalid atom data.`);
    }
  });
  return data;
}
