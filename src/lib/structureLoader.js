import { parseCIF } from './cifParser.js';
import { generateCIF, parseQEOutput } from './qeParser.js';
import { boxMolecule, detectFormat, FORMAT_LABELS, readStructure, STRUCTURE_ACCEPT, writeStructure } from './structureFormats.js';

// ─────────────────────────────────────────────────────────────────────────────
// Load any supported structure file into the viewer's cifData shape:
//   { cell:{a,b,c,alpha,beta,gamma}, mat:[[..],[..],[..]] (columns = a,b,c),
//     atoms:[{ sym, label, x,y,z (Å), fx,fy,fz }] }
// Supported: CIF, VASP POSCAR/CONTCAR, QE input (pw.x) and QE output (final or latest
// geometry), XSF, XYZ / extended XYZ and MOL/SDF — see structureFormats.js.
// ─────────────────────────────────────────────────────────────────────────────

function invert3(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error('The cell is singular (zero volume).');
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det],
  ];
}

// Radians, matching parseCIF's cell object.
const angle = (u, v) => Math.acos(Math.max(-1, Math.min(1,
  (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v)))));

/** Build cifData from a column lattice matrix and Cartesian atoms. */
export function cifDataFromCartesian(mat, atoms) {
  const inv = invert3(mat), cols = [0, 1, 2].map(k => [mat[0][k], mat[1][k], mat[2][k]]);
  return {
    cell: {
      a: Math.hypot(...cols[0]), b: Math.hypot(...cols[1]), c: Math.hypot(...cols[2]),
      alpha: angle(cols[1], cols[2]), beta: angle(cols[0], cols[2]), gamma: angle(cols[0], cols[1]),
    },
    mat,
    atoms: atoms.map((atom, index) => {
      const { x, y, z } = atom;
      return {
        sym: atom.sym, label: atom.label || `${atom.sym}${index + 1}`, x, y, z,
        fx: inv[0][0] * x + inv[0][1] * y + inv[0][2] * z,
        fy: inv[1][0] * x + inv[1][1] * y + inv[1][2] * z,
        fz: inv[2][0] * x + inv[2][1] * y + inv[2][2] * z,
      };
    }),
  };
}

export { detectFormat, FORMAT_LABELS, STRUCTURE_ACCEPT };

/**
 * Parse a structure file. Returns { cifData, format, model, notices }. Throws readable errors.
 * A molecule without a cell (XYZ, MOL, XSF MOLECULE) is put in a box with `vacuum` Å on each side,
 * unless options.molecules is false (tools that need a real crystal, such as XRD).
 */
export function loadStructure(name, text, { vacuum = 7.5, molecules = true } = {}) {
  const model = readStructure(name, text);
  const notices = [...model.notes];
  let cifData;
  if (model.source === 'cif') cifData = model.cifData;
  else if (model.source === 'qe-out') {
    const result = parseQEOutput(text), geometry = result.final || result.initial;
    cifData = parseCIF(generateCIF(geometry, name));
  } else {
    let m = model;
    if (!m.mat) {
      if (!molecules) throw new Error('This file is a molecule without a unit cell; this tool needs a crystal.');
      m = boxMolecule(model, vacuum);
      notices.push(`Molecule without a cell: shown in a ${m.mat[0][0].toFixed(1)} × ${m.mat[1][1].toFixed(1)} × ${m.mat[2][2].toFixed(1)} Å box (${vacuum} Å of vacuum on each side).`);
    }
    cifData = cifDataFromCartesian(m.mat, m.atoms.map(a => ({ sym: a.el, label: a.label, x: a.x, y: a.y, z: a.z })));
  }
  if (!cifData?.atoms?.length) throw new Error('No atoms could be read from this file.');
  // Atoms fixed in every direction (POSCAR F F F, QE 0 0 0) show as frozen in the viewers
  if (model.source !== 'cif' && cifData.atoms.length === model.atoms.length) model.atoms.forEach((a, i) => { if (a.move?.every(m => !m)) cifData.atoms[i].fixed = true; });
  if (!cifData.mat) throw new Error('No unit cell could be read from this file.');
  return { cifData, format: model.source, model, notices };
}

/**
 * Any supported structure file as CIF text, for tools built on a CIF parser.
 * CIF files come back unchanged; other formats are written as P1 CIFs (molecules in a box).
 * Returns { text, name (with .cif), format, notices }.
 */
export function structureAsCIF(name, text, { vacuum = 7.5, molecules = true } = {}) {
  const format = detectFormat(name, text);
  if (format === 'cif') return { text, name, format, notices: [] };
  const model = readStructure(name, text);
  if (!model.mat && !molecules) throw new Error('This file is a molecule without a unit cell; this tool needs a crystal.');
  const notices = [...model.notes];
  if (!model.mat) notices.push(`Molecule without a cell: put in a box with ${vacuum} Å of vacuum on each side.`);
  const { text: cif } = writeStructure(model, 'cif', { vacuum });
  return { text: cif, name: String(name || 'structure').replace(/\.[^.]+$/, '') + '.cif', format, notices };
}
