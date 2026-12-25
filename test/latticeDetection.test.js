import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findLattice, parseCIFSymmetry, symmetryNotes } from '../src/lib/cifSymmetry.js';
import { hexagonalSetting, parseCIF } from '../src/lib/cifParser.js';
import { generateQEInput } from '../src/lib/qeGenerator.js';
import { parseQEInputStructure } from '../src/lib/baderAnalysis.js';
import { cifDataFromCartesian } from '../src/lib/structureLoader.js';

// Pt(111) 3×3, 3 layers, γ = 60° (the ASE fcc111 setting) + OH.
function pt111Cif(gamma = 60) {
  const a = 2.775 * 3, lines = ['data_Pt111', `_cell_length_a ${a}`, `_cell_length_b ${a}`, '_cell_length_c 20', '_cell_angle_alpha 90', '_cell_angle_beta 90',
    `_cell_angle_gamma ${gamma}`, "_symmetry_space_group_name_H-M 'P 1'", 'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z'];
  let n = 0;
  [[0, 0], [1 / 3, 1 / 3], [2 / 3, 2 / 3]].forEach(([sx, sy], layer) => {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) lines.push(`Pt${++n} Pt ${((i + sx) / 3).toFixed(6)} ${((j + sy) / 3).toFixed(6)} ${((2 + layer * 2.27) / 20).toFixed(6)}`);
  });
  lines.push('O1 O 0.555556 0.111111 0.435000', 'H1 H 0.555556 0.111111 0.483500');
  return lines.join('\n') + '\n';
}

/** Distance between two points, using the nearest periodic image of `mat`. */
function imageDistance(mat, p, q) {
  const inv = invert(mat), d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const f = [0, 1, 2].map(r => inv[r][0] * d[0] + inv[r][1] * d[1] + inv[r][2] * d[2]).map(v => v - Math.round(v));
  return Math.hypot(...[0, 1, 2].map(r => mat[r][0] * f[0] + mat[r][1] * f[1] + mat[r][2] * f[2]));
}
function invert(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A / det, (c * h - b * i) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, (c * d - a * f) / det], [C / det, (b * g - a * h) / det, (a * e - b * d) / det]];
}

test('tolerances: rounding noise is recognised, real distortions are not', () => {
  assert.equal(findLattice(4, 4, 6, 90, 90, 119.995), 'hexagonal');
  assert.equal(findLattice(4, 4, 6, 90.004, 89.997, 120.008), 'hexagonal');
  assert.equal(findLattice(4, 4, 6, 90, 90, 119.98), 'triclinic');       // 0.02° is a real distortion
  assert.equal(findLattice(4, 4.002, 6, 90, 90, 120), 'triclinic');      // 0.05 % length difference
  assert.equal(findLattice(5, 5.0003, 4.9998, 90, 90, 90), 'cubic');     // 0.006 % noise
  assert.equal(findLattice(5, 5.01, 5, 90, 90, 90), 'orthorhombic');
  assert.equal(findLattice(4, 4, 6, 90, 90, 90.008), 'tetragonal');
  assert.equal(findLattice(4, 5, 6, 90, 95, 90), 'monoclinic');
  assert.equal(findLattice(4, 4, 6, 90, 90, 90.1), 'triclinic');
});

test('γ = 60° slab is converted to hexagonal ibrav = 4 without moving any atom', () => {
  const text = pt111Cif(60);
  assert.equal(parseCIFSymmetry(text).lattice, 'triclinic'); // the raw 60° cell alone
  const parsed = parseCIF(text);
  assert.equal(parsed.symmetry.lattice, 'hexagonal');
  assert.equal(parsed.symmetry.ibrav, 4);
  assert.ok(Math.abs(parsed.cell.gamma * 180 / Math.PI - 120) < 1e-9);
  assert.match(symmetryNotes(parsed.symmetry)[0], /rewritten as the equivalent γ = 120°/);
  // Rebuild the original 60° structure without conversion and compare every atom.
  const a = 2.775 * 3, original = text.split('\n').filter(l => /^(Pt|O|H)\d/.test(l)).map(l => l.split(/\s+/));
  const mat60 = [[a, a / 2, 0], [0, a * Math.sqrt(3) / 2, 0], [0, 0, 20]];
  assert.equal(parsed.atoms.length, original.length);
  parsed.atoms.forEach((atom, i) => {
    const [, sym, fx, fy, fz] = original[i];
    assert.equal(atom.sym, sym);
    const p = [0, 1, 2].map(r => mat60[r][0] * fx + mat60[r][1] * fy + mat60[r][2] * fz);
    assert.ok(imageDistance(parsed.mat, p, [atom.x, atom.y, atom.z]) < 1e-9, `atom ${i + 1} moved`);
    assert.ok(atom.fx >= 0 && atom.fx < 1, 'wrapped into the cell');
  });
  // Fractional rule x' = x + y (wrapped), y' = y.
  near(parsed.atoms[4].fx, 2 / 3, 1e-5); // Pt5: (1/3, 1/3) → (2/3, 1/3)
  near(parsed.atoms[4].fy, 1 / 3, 1e-5);
});

test('generated QE input (ibrav = 4) reproduces the original atoms exactly', () => {
  const parsed = parseCIF(pt111Cif(60));
  for (const coordFormat of ['crystal', 'angstrom']) {
    const input = generateQEInput('relax', parsed, { coordFormat });
    assert.match(input, /ibrav\s*=\s*4/);
    const back = parseQEInputStructure(input);
    const a = 2.775 * 3, mat60 = [[a, a / 2, 0], [0, a * Math.sqrt(3) / 2, 0], [0, 0, 20]];
    const original = pt111Cif(60).split('\n').filter(l => /^(Pt|O|H)\d/.test(l)).map(l => l.split(/\s+/));
    assert.equal(back.atoms.length, original.length);
    back.atoms.forEach((atom, i) => {
      const [, sym, fx, fy, fz] = original[i];
      assert.equal(atom.element, sym);
      const p = [0, 1, 2].map(r => mat60[r][0] * fx + mat60[r][1] * fy + mat60[r][2] * fz);
      assert.ok(imageDistance(back.lattMat, p, [atom.cx, atom.cy, atom.cz]) < 2e-5, `${coordFormat}: atom ${i + 1} differs`);
    });
    // Same lattice: QE's cell area and height match the original.
    near(Math.abs(back.lattMat[0][0] * back.lattMat[1][1] - back.lattMat[0][1] * back.lattMat[1][0]), a * a * Math.sqrt(3) / 2, 1e-4);
  }
});

test('cells that are not hexagonal-60 are left exactly as they were', () => {
  for (const gamma of [90, 120, 60.5]) {
    const parsed = parseCIF(pt111Cif(gamma));
    near(parsed.cell.gamma * 180 / Math.PI, gamma);
    assert.equal(parsed.symmetry.converted, undefined);
  }
  const plain = cifDataFromCartesian([[3, 0, 0], [0, 3, 0], [0, 0, 3]], [{ sym: 'C', x: 1, y: 1, z: 1 }]);
  assert.equal(hexagonalSetting({ ...plain, symmetry: null }).mat, plain.mat);
  // Existing fixtures behave as before.
  assert.equal(parseCIF(readFileSync('test/fixtures/triclinic.cif', 'utf8')).symmetry.lattice, 'triclinic');
});

function near(actual, expected, tol = 1e-9) { assert.ok(Math.abs(actual - expected) < tol, `${actual} ≠ ${expected}`); }
