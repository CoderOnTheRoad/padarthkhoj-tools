import { getAtomicMass } from '../data/elements.js';
import { findBonds, looksIonic } from './bonding.js';

// Geometry summary for one structure: composition, cell, volume, density and
// bond counts per element pair (using the structure's effective bond settings).

const AMU_PER_A3_TO_G_PER_CM3 = 1.66053906660;

export function bondAtoms(cifData) {
  return cifData.atoms.map(atom => ({
    element: atom.sym,
    cart: { x: atom.x, y: atom.y, z: atom.z },
    frac: Number.isFinite(atom.fx) ? { x: atom.fx, y: atom.fy, z: atom.fz } : null,
  }));
}

export function cellVolume(mat) {
  const [[a, b, c], [d, e, f], [g, h, i]] = mat;
  return Math.abs(a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g));
}

/** Hill order: C, H, then alphabetical (alphabetical throughout if no carbon). */
export function composition(atoms) {
  const counts = {};
  atoms.forEach(atom => { counts[atom.sym] = (counts[atom.sym] || 0) + 1; });
  const keys = Object.keys(counts).sort();
  const order = counts.C ? ['C', ...(counts.H ? ['H'] : []), ...keys.filter(k => k !== 'C' && k !== 'H')] : keys;
  return { counts, formula: order.map(el => `${el}${counts[el] > 1 ? counts[el] : ''}`).join('') };
}

/** Cell lengths (Å) and angles (degrees) straight from the lattice matrix, so
 *  every input format reports the same way. */
export function cellParameters(mat) {
  const v = [0, 1, 2].map(k => [mat[0][k], mat[1][k], mat[2][k]]);
  const len = u => Math.hypot(...u);
  const ang = (u, w) => Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (len(u) * len(w))))) * 180 / Math.PI;
  return { a: len(v[0]), b: len(v[1]), c: len(v[2]), alpha: ang(v[1], v[2]), beta: ang(v[0], v[2]), gamma: ang(v[0], v[1]) };
}

export const pairName = (a, b) => [a, b].sort().join('–');

export function summariseStructure(cifData, bondSettings = {}) {
  const { counts, formula } = composition(cifData.atoms);
  const volume = cellVolume(cifData.mat);
  const mass = cifData.atoms.reduce((sum, atom) => sum + (getAtomicMass(atom.sym) || 0), 0);
  const bonds = {};
  if (bondSettings.visible !== false) {
    const atoms = bondAtoms(cifData);
    const settings = { ...bondSettings, skipMetalMetal: bondSettings.skipMetalMetal ?? looksIonic(atoms) };
    findBonds(atoms, cifData.mat, settings).forEach(({ i, j, distance }) => {
      const key = pairName(atoms[i].element, atoms[j].element);
      const entry = bonds[key] || (bonds[key] = { count: 0, min: Infinity, max: 0, sum: 0 });
      entry.count++; entry.sum += distance;
      entry.min = Math.min(entry.min, distance); entry.max = Math.max(entry.max, distance);
    });
    Object.values(bonds).forEach(entry => { entry.mean = entry.sum / entry.count; delete entry.sum; });
  }
  return {
    formula, counts, atoms: cifData.atoms.length, cell: cellParameters(cifData.mat), volume,
    density: volume > 0 ? mass * AMU_PER_A3_TO_G_PER_CM3 / volume : null, bonds,
  };
}

const csvCell = value => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const fixed = (value, digits) => Number.isFinite(value) ? value.toFixed(digits) : '';

/** rows: [{ label, file, format, summary }] → CSV text with one column group per bond pair. */
export function summaryCSV(rows) {
  const pairs = [...new Set(rows.flatMap(row => Object.keys(row.summary.bonds)))].sort();
  const header = ['#', 'label', 'file', 'format', 'formula', 'atoms', 'a (Å)', 'b (Å)', 'c (Å)', 'alpha (°)', 'beta (°)', 'gamma (°)', 'volume (Å³)', 'density (g/cm³)',
    ...pairs.flatMap(pair => [`${pair} count`, `${pair} min (Å)`, `${pair} mean (Å)`, `${pair} max (Å)`])];
  const lines = rows.map((row, index) => {
    const { summary: s } = row;
    return [index + 1, row.label, row.file, row.format, s.formula, s.atoms,
      fixed(s.cell.a, 4), fixed(s.cell.b, 4), fixed(s.cell.c, 4), fixed(s.cell.alpha, 3), fixed(s.cell.beta, 3), fixed(s.cell.gamma, 3),
      fixed(s.volume, 3), fixed(s.density, 4),
      ...pairs.flatMap(pair => {
        const bond = s.bonds[pair];
        return bond ? [bond.count, fixed(bond.min, 4), fixed(bond.mean, 4), fixed(bond.max, 4)] : [0, '', '', ''];
      })];
  });
  return [header, ...lines].map(line => line.map(csvCell).join(',')).join('\n') + '\n';
}
