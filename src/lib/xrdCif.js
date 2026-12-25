// ─────────────────────────────────────────────────────────────────────────────
// CIF reader for the Powder XRD tool.
//
// Unlike the viewer's parser, diffraction needs every crystallographic detail
// that changes intensities, so this reader keeps:
//   • partial / mixed occupancy (two species on one site are both kept),
//   • oxidation states from _atom_site_type_symbol (O2-, Fe3+ → ionic f0),
//   • isotropic (U_iso / B_iso) and anisotropic (U_ij / B_ij) displacement,
//   • the full list of symmetry operations.
// It returns the unit cell and every atom of the full (P1) cell.
// ─────────────────────────────────────────────────────────────────────────────

const DEG = Math.PI / 180;

/** Split CIF text into tokens: handles comments, quotes and ;-text fields. */
export function tokenizeCif(text) {
  const tokens = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith(';')) { // multi-line text field
      const parts = [line.slice(1)];
      while (++i < lines.length && !lines[i].startsWith(';')) parts.push(lines[i]);
      tokens.push({ value: parts.join('\n').trim(), quoted: true });
      continue;
    }
    let j = 0;
    while (j < line.length) {
      const ch = line[j];
      if (ch === ' ' || ch === '\t') { j++; continue; }
      if (ch === '#') break;
      if (ch === "'" || ch === '"') {
        let k = j + 1;
        while (k < line.length && !(line[k] === ch && (k + 1 === line.length || /\s/.test(line[k + 1])))) k++;
        tokens.push({ value: line.slice(j + 1, k), quoted: true });
        j = k + 1;
        continue;
      }
      let k = j;
      while (k < line.length && !/\s/.test(line[k])) k++;
      tokens.push({ value: line.slice(j, k), quoted: false });
      j = k;
    }
  }
  return tokens;
}

/** Parse into data blocks: { name, tags: Map, loops: [{ names, rows }] }. */
export function parseCifBlocks(text) {
  const tokens = tokenizeCif(text), blocks = [];
  let block = null;
  const ensure = () => { if (!block) { block = { name: '', tags: new Map(), loops: [] }; blocks.push(block); } return block; };
  for (let i = 0; i < tokens.length; i++) {
    const { value, quoted } = tokens[i];
    const lower = value.toLowerCase();
    if (!quoted && lower.startsWith('data_')) { block = { name: value.slice(5), tags: new Map(), loops: [] }; blocks.push(block); continue; }
    if (!quoted && lower === 'loop_') {
      const names = [];
      while (i + 1 < tokens.length && !tokens[i + 1].quoted && tokens[i + 1].value.startsWith('_')) names.push(tokens[++i].value.toLowerCase());
      const values = [];
      while (i + 1 < tokens.length) {
        const next = tokens[i + 1];
        if (!next.quoted && (next.value.startsWith('_') || /^(loop_|data_|save_|global_|stop_)/i.test(next.value))) break;
        values.push(next.value); i++;
      }
      const rows = [];
      for (let r = 0; r + names.length <= values.length; r += names.length) rows.push(values.slice(r, r + names.length));
      ensure().loops.push({ names, rows });
      continue;
    }
    if (!quoted && value.startsWith('_')) {
      const next = tokens[i + 1];
      if (next && (next.quoted || !next.value.startsWith('_'))) { ensure().tags.set(lower, next.value); i++; }
      continue;
    }
  }
  return blocks;
}

/** Number from a CIF value, dropping the standard uncertainty "(12)". */
export function cifNumber(value) {
  if (value === undefined || value === null) return NaN;
  const text = String(value).trim();
  if (text === '.' || text === '?') return NaN;
  return Number(text.replace(/\(\d+\)$/, ''));
}

/** Fractional coordinate parser for symmetry formulas like "-x+1/2", "1/2+y", "x-y". */
export function parseSymop(text) {
  const parts = String(text).replace(/\s+/g, '').toLowerCase().split(',');
  if (parts.length !== 3) throw new Error(`Bad symmetry operation “${text}”.`);
  const R = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], t = [0, 0, 0];
  parts.forEach((part, row) => {
    const terms = part.match(/[+-]?[^+-]+/g) || [];
    terms.forEach(term => {
      const sign = term.startsWith('-') ? -1 : 1;
      const body = term.replace(/^[+-]/, '');
      const axis = body.match(/([xyz])$/);
      if (axis) {
        const coefText = body.slice(0, -1).replace(/\*$/, '');
        const coef = coefText ? fraction(coefText) : 1;
        R[row]['xyz'.indexOf(axis[1])] += sign * coef;
      } else t[row] += sign * fraction(body);
    });
  });
  return { R, t };
}

function fraction(text) {
  if (text.includes('/')) { const [a, b] = text.split('/').map(Number); return a / b; }
  return Number(text);
}

/** Column lattice matrix (a along x, b in the xy plane). Angles in degrees. */
export function latticeMatrix(a, b, c, alpha, beta, gamma) {
  const ca = Math.cos(alpha * DEG), cb = Math.cos(beta * DEG), cg = Math.cos(gamma * DEG), sg = Math.sin(gamma * DEG);
  const cx = c * cb, cy = c * (ca - cb * cg) / sg, cz = Math.sqrt(Math.max(0, c * c - cx * cx - cy * cy));
  return [[a, b * cg, cx], [0, b * sg, cy], [0, 0, cz]];
}

const ION_RE = /^([A-Z][a-z]?)(?:([+-])(\d+)|(\d*)([+-]))?/;

/** "Fe3+", "Fe+3", "O2-", "O-2", "Fe" → { element:'Fe', ion:'Fe3+' | null }. */
export function speciesFromSymbol(text) {
  const clean = String(text || '').replace(/[^A-Za-z0-9+-]/g, '');
  const m = clean.match(ION_RE);
  if (!m) return null;
  let element = m[1];
  if (element === 'D' || element === 'T') element = 'H'; // deuterium/tritium scatter like H
  const sign = m[2] || m[5], digits = m[2] ? m[3] : m[4];
  if (!sign) return { element, ion: null };
  const charge = digits === '' || digits === undefined ? 1 : Number(digits);
  return { element, ion: charge === 0 ? null : `${element}${charge}${sign}` };
}

const wrap = v => { const r = v - Math.floor(v); return r > 1 - 1e-9 ? 0 : r; };

/**
 * Read a CIF for diffraction. Returns
 *   { name, mat, cell:{a,b,c,alpha,beta,gamma (deg)}, atoms:[{ element, ion, label, fx,fy,fz, occ, B?, beta? }],
 *     symmetryCount, spaceGroup, warnings:[] }
 * B is the isotropic Debye–Waller B (Å²); beta is the 3×3 anisotropic tensor in
 * reciprocal-lattice units (T = exp(−hᵀ·beta·h)), already rotated for each atom.
 */
export function readCifForXrd(text) {
  const blocks = parseCifBlocks(text);
  const block = blocks.find(b => b.loops.some(l => l.names.includes('_atom_site_fract_x'))) || blocks[0];
  if (!block) throw new Error('No CIF data block found.');
  const warnings = [];
  const tag = name => block.tags.get(name);
  const cell = {
    a: cifNumber(tag('_cell_length_a')), b: cifNumber(tag('_cell_length_b')), c: cifNumber(tag('_cell_length_c')),
    alpha: cifNumber(tag('_cell_angle_alpha') ?? 90), beta: cifNumber(tag('_cell_angle_beta') ?? 90), gamma: cifNumber(tag('_cell_angle_gamma') ?? 90),
  };
  if (![cell.a, cell.b, cell.c, cell.alpha, cell.beta, cell.gamma].every(Number.isFinite)) throw new Error('The CIF has no complete unit cell (_cell_length_* / _cell_angle_*).');
  const mat = latticeMatrix(cell.a, cell.b, cell.c, cell.alpha, cell.beta, cell.gamma);

  // Symmetry operations
  const loopWith = name => block.loops.find(l => l.names.includes(name));
  const symLoop = loopWith('_space_group_symop_operation_xyz') || loopWith('_symmetry_equiv_pos_as_xyz');
  let ops = [];
  if (symLoop) {
    const col = symLoop.names.indexOf(symLoop.names.includes('_space_group_symop_operation_xyz') ? '_space_group_symop_operation_xyz' : '_symmetry_equiv_pos_as_xyz');
    ops = symLoop.rows.map(row => parseSymop(row[col]));
  } else {
    const single = tag('_space_group_symop_operation_xyz') || tag('_symmetry_equiv_pos_as_xyz');
    if (single) ops = [parseSymop(single)];
  }
  const spaceGroup = (tag('_space_group_name_h-m_alt') || tag('_symmetry_space_group_name_h-m') || '').trim();
  if (!ops.length) {
    ops = [parseSymop('x,y,z')];
    if (spaceGroup && spaceGroup.replace(/\s/g, '').toUpperCase() !== 'P1') {
      warnings.push(`The CIF names space group ${spaceGroup} but lists no symmetry operations, so only the atoms written in the file are used (as P1). Export the CIF with its symmetry operations for a correct pattern.`);
    }
  }

  // Atom sites
  const siteLoop = loopWith('_atom_site_fract_x');
  if (!siteLoop) throw new Error('The CIF has no atom positions (_atom_site_fract_x/y/z).');
  const col = name => siteLoop.names.indexOf(name);
  const cLabel = col('_atom_site_label'), cType = col('_atom_site_type_symbol');
  const cx = col('_atom_site_fract_x'), cy = col('_atom_site_fract_y'), cz = col('_atom_site_fract_z');
  const cOcc = col('_atom_site_occupancy'), cU = col('_atom_site_u_iso_or_equiv'), cB = col('_atom_site_b_iso_or_equiv');
  const cAdp = col('_atom_site_adp_type');

  // Anisotropic displacement by label
  const anisoLoop = loopWith('_atom_site_aniso_label');
  const aniso = new Map();
  if (anisoLoop) {
    const ac = name => anisoLoop.names.indexOf(name);
    const isB = ac('_atom_site_aniso_b_11') >= 0 && ac('_atom_site_aniso_u_11') < 0;
    const key = isB ? 'b' : 'u';
    const idx = ['11', '22', '33', '12', '13', '23'].map(k => ac(`_atom_site_aniso_${key}_${k}`));
    if (idx.every(i => i >= 0)) {
      anisoLoop.rows.forEach(row => {
        const v = idx.map(i => cifNumber(row[i]));
        if (v.every(Number.isFinite)) aniso.set(row[ac('_atom_site_aniso_label')], { values: v, isB });
      });
    }
  }

  // Reciprocal lengths for converting U_ij to beta_ij
  const rec = reciprocalLengths(cell);
  const toBeta = ({ values: [u11, u22, u33, u12, u13, u23], isB }) => {
    const f = isB ? 0.25 : 2 * Math.PI * Math.PI; // B_ij = 8π² U_ij; beta = 2π² a*_i a*_j U_ij = ¼ a*_i a*_j B_ij
    const s = [rec.a, rec.b, rec.c];
    const U = [[u11, u12, u13], [u12, u22, u23], [u13, u23, u33]];
    return U.map((r, i) => r.map((v, j) => f * s[i] * s[j] * v));
  };

  const atoms = [];
  let unknown = 0;
  siteLoop.rows.forEach((row, siteIndex) => {
    const label = cLabel >= 0 ? row[cLabel] : `Site${siteIndex + 1}`;
    const species = speciesFromSymbol(cType >= 0 ? row[cType] : label) || speciesFromSymbol(label);
    if (!species) { unknown++; return; }
    const f = [cifNumber(row[cx]), cifNumber(row[cy]), cifNumber(row[cz])];
    if (!f.every(Number.isFinite)) return;
    const occRaw = cOcc >= 0 ? cifNumber(row[cOcc]) : 1;
    const occ = Number.isFinite(occRaw) ? occRaw : 1;
    let B = null;
    const uIso = cU >= 0 ? cifNumber(row[cU]) : NaN, bIso = cB >= 0 ? cifNumber(row[cB]) : NaN;
    if (Number.isFinite(uIso)) B = 8 * Math.PI * Math.PI * uIso;
    else if (Number.isFinite(bIso)) B = bIso;
    const adpType = cAdp >= 0 ? String(row[cAdp]).toLowerCase() : '';
    const anisoEntry = aniso.get(label);
    const beta0 = anisoEntry && (adpType === '' || adpType.startsWith('uani') || adpType.startsWith('bani')) ? toBeta(anisoEntry) : null;

    const seen = [];
    ops.forEach(({ R, t }) => {
      const p = [0, 1, 2].map(r => wrap(R[r][0] * f[0] + R[r][1] * f[1] + R[r][2] * f[2] + t[r]));
      const duplicate = seen.some(q => {
        const d = [0, 1, 2].map(k => { let v = p[k] - q[k]; v -= Math.round(v); return v; });
        const cart = [0, 1, 2].map(r => mat[r][0] * d[0] + mat[r][1] * d[1] + mat[r][2] * d[2]);
        return Math.hypot(...cart) < 0.01;
      });
      if (duplicate) return;
      seen.push(p);
      const atom = { element: species.element, ion: species.ion, label, fx: p[0], fy: p[1], fz: p[2], occ };
      if (beta0) atom.beta = rotateBeta(beta0, R);
      else if (B !== null) atom.B = B;
      atoms.push(atom);
    });
  });
  if (!atoms.length) throw new Error('No atoms could be read from the CIF.');
  if (unknown) warnings.push(`${unknown} atom site(s) without a recognisable element were skipped.`);
  return { name: block.name, mat, cell, atoms, symmetryCount: ops.length, spaceGroup, warnings };
}

/** |a*|, |b*|, |c*| for a cell with angles in degrees. */
export function reciprocalLengths(cell) {
  const inv = invert3(latticeMatrix(cell.a, cell.b, cell.c, cell.alpha, cell.beta, cell.gamma));
  return { a: Math.hypot(...inv[0]), b: Math.hypot(...inv[1]), c: Math.hypot(...inv[2]) };
}

/** beta' = R·beta·Rᵀ for an atom generated by the rotation R (fractional). */
function rotateBeta(beta, R) {
  const RB = R.map(r => [0, 1, 2].map(j => r[0] * beta[0][j] + r[1] * beta[1][j] + r[2] * beta[2][j]));
  return RB.map(r => [0, 1, 2].map(j => r[0] * R[j][0] + r[1] * R[j][1] + r[2] * R[j][2]));
}

export function invert3(m) {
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
