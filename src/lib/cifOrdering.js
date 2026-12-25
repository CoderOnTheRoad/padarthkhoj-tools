// ─────────────────────────────────────────────────────────────────────────────
// Ordered or not? Editing tools and QE inputs need one whole atom on every site.
// The readers do not throw: they describe the problem in `orderingProblem`, so view-only tools (XRD, gallery,
// images, Bader, PDOS) still open the file, while editing tools and the QE writers call requireOrdered().
// ─────────────────────────────────────────────────────────────────────────────
import { parseCIFFull } from './cifToQE.js';

/** An atom counts as full within this (0.999 is a rounded 1). */
export const isFull = occupancy => occupancy === undefined || occupancy === null || Math.abs(Number(occupancy) - 1) <= 1e-3;

const MARK = '# Not an ordered structure: ';
/** Comment that keeps the problem when a structure is handed on or saved as CIF text. */
export const orderingMark = problem => (problem ? `${MARK}${String(problem).replace(/[\r\n]+/g, ' ')}\n` : '');

const number = raw => (raw === null || raw === undefined ? NaN : Number(String(raw).replace(/\(\d+\)\s*$/, '')));
const siteText = (label, occupancy) => `Site ${label} has ${Number.isFinite(Number(occupancy)) && occupancy !== null ? `occupancy ${occupancy}` : 'an unknown occupancy'}.`;

/** Why atoms already read cannot be used as an ordered structure, or null. */
export function atomsOrderingProblem(atoms = []) {
  const atom = atoms.find(a => !isFull(a.occupancy ?? a.occ));
  return atom ? siteText(atom.label || atom.sym || atom.el || atom.element || '?', atom.occupancy ?? atom.occ) : null;
}

/** Why a CIF is not an explicit, fully occupied structure, or null. */
export function cifOrderingProblem(text) {
  const marked = new RegExp(`^${MARK}(.+)$`, 'm').exec(text);
  if (marked) return marked[1].trim();
  const data = parseCIFFull(text);
  const listed = data._space_group_symop_operation_xyz ?? data._symmetry_equiv_pos_as_xyz ?? [];
  const ops = (Array.isArray(listed) ? listed : [listed]).filter(Boolean);
  const it = data._space_group_it_number ?? data._symmetry_int_tables_number;
  const name = data['_space_group_name_h-m_alt'] ?? data['_symmetry_space_group_name_h-m'];
  if (!ops.length && ((it != null && Number(it) !== 1) || (name && String(name).replace(/\s/g, '').toUpperCase() !== 'P1'))) {
    return `The file names the space group ${name || `no. ${it}`} but lists no symmetry operations, so atoms may be missing.`;
  }
  for (const { keys, rows } of data.__loops__ || []) {
    if (!keys.includes('_atom_site_label') && !keys.includes('_atom_site_type_symbol')) continue;
    const fractional = keys.includes('_atom_site_fract_x');
    if (!fractional && !keys.includes('_atom_site_cartn_x')) continue;   // e.g. the anisotropic displacement loop
    if (!fractional && ops.some(op => String(op).replace(/\s/g, '').toLowerCase() !== 'x,y,z')) return 'The file has symmetry operations but only Cartesian coordinates.';
    const seen = [];
    for (const row of rows) {
      const xyz = ['x', 'y', 'z'].map(k => number(row[`_atom_site_${fractional ? 'fract' : 'cartn'}_${k}`]));
      if (!xyz.every(Number.isFinite)) continue;                         // not a placed atom: the readers skip it too
      const label = row._atom_site_label || row._atom_site_type_symbol || '?';
      if (keys.includes('_atom_site_occupancy')) {
        const occupancy = number(row._atom_site_occupancy);
        if (!isFull(occupancy)) return siteText(label, Number.isFinite(occupancy) ? occupancy : null);
      }
      // '.' (not applicable) and '?' are read as null; any code declares disorder
      for (const [key, what] of [['_atom_site_disorder_group', 'group'], ['_atom_site_disorder_assembly', 'assembly']]) {
        if (row[key] !== null && row[key] !== undefined) return `Site ${label} belongs to disorder ${what} ${row[key]}.`;
      }
      const el = /^[A-Z][a-z]?/.exec(String(row._atom_site_type_symbol || label))?.[0];
      const twin = seen.find(o => o.el !== el && Math.hypot(...xyz.map((v, i) => { const d = v - o.xyz[i]; return fractional ? d - Math.round(d) : d; })) < (fractional ? 1e-4 : 1e-3));
      if (twin) return `Sites ${twin.label} and ${label} hold different elements at the same position.`;
      seen.push({ xyz, el, label });
    }
  }
  return null;
}

/** Stop editing or QE writing when a structure (cifData, parsed CIF or model) is not ordered. */
export function requireOrdered(structure) {
  const problem = structure?.orderingProblem || atomsOrderingProblem(structure?.atoms);
  if (!problem) return;
  const error = new Error(`${problem} Editing and QE inputs need one whole atom on every site: use an ordered, fully occupied CIF.`);
  error.code = 'ORDERING_REQUIRED';
  throw error;
}
