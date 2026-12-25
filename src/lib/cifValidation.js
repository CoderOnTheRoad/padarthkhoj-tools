import { parseCIFFull } from './cifData.js';

export function orderingError(detail) {
  const error = new Error(`${detail} Supply an explicitly ordered, fully occupied CIF before editing or QE conversion; disorder is not resolved automatically.`);
  error.code = 'CIF_ORDERING_REQUIRED';
  return error;
}

export function assertOrderedAtoms(atoms) {
  for (const atom of atoms) {
    if (atom.occupancy !== undefined && Number(atom.occupancy) !== 1) {
      throw orderingError(`Site ${atom.label || atom.sym || atom.element || ''} has non-unit or unknown occupancy.`);
    }
  }
}

export function assertOrderedCIF(text) {
  const data = parseCIFFull(text);
  const operations = (data._space_group_symop_operation_xyz || data._symmetry_equiv_pos_as_xyz || []);
  const ops = (Array.isArray(operations) ? operations : [operations]).filter(Boolean);
  const number = data._space_group_it_number ?? data._symmetry_int_tables_number;
  const name = data['_space_group_name_h-m_alt'] ?? data['_symmetry_space_group_name_h-m'];
  if (!ops.length && ((number != null && Number(number) !== 1) || (name && String(name).replace(/\s/g, '').toUpperCase() !== 'P1'))) {
    throw orderingError('Non-P1 symmetry is declared without explicit symmetry operations.');
  }
  for (const loop of data.__loops__ || []) {
    if (!loop.keys.includes('_atom_site_label') && !loop.keys.includes('_atom_site_type_symbol')) continue;
    if (loop.keys.includes('_atom_site_cartn_x') && !loop.keys.includes('_atom_site_fract_x') && ops.some(op => String(op).replace(/\s/g, '').toLowerCase() !== 'x,y,z')) {
      throw orderingError('Symmetry expansion requires fractional atom coordinates.');
    }
    const coordinates = [];
    for (const row of loop.rows) {
      const label = row._atom_site_label || row._atom_site_type_symbol || 'unknown';
      if (loop.keys.includes('_atom_site_occupancy')) {
        const raw = row._atom_site_occupancy;
        const value = raw == null ? NaN : Number(String(raw).replace(/\(\d+\)/, ''));
        if (value !== 1) throw orderingError(`Site ${label} has occupancy ${raw ?? 'unknown'}.`);
      }
      for (const key of ['_atom_site_disorder_group', '_atom_site_disorder_assembly']) {
        // CIF '.' (not applicable) is tokenized as null. Explicit codes denote disorder.
        if (loop.keys.includes(key) && row[key] != null) throw orderingError(`Site ${label} declares ${key}.`);
      }
      const fractional = loop.keys.includes('_atom_site_fract_x');
      const keys = fractional ? ['_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z'] : ['_atom_site_cartn_x', '_atom_site_cartn_y', '_atom_site_cartn_z'];
      const xyz = keys.map(key => row[key] == null ? NaN : Number(String(row[key]).replace(/\(\d+\)/, '')));
      if (xyz.some(v => !Number.isFinite(v))) continue;
      const element = String(row._atom_site_type_symbol || label).match(/^[A-Z][a-z]?/)?.[0];
      for (const other of coordinates) {
        const distance2 = xyz.reduce((sum, v, i) => {
          const delta = fractional ? (v - other.xyz[i]) - Math.round(v - other.xyz[i]) : v - other.xyz[i];
          return sum + delta * delta;
        }, 0);
        if (distance2 < (fractional ? 1e-8 : 1e-6) && element !== other.element) {
          throw orderingError(`Different species coincide at sites ${other.label} and ${label}.`);
        }
      }
      coordinates.push({ xyz, element, label });
    }
  }
  return data;
}
