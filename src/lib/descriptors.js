import { isMetal, looksIonic } from './bonding.js';
import { bondAtoms, cellParameters, cellVolume, pairName } from './structureSummary.js';
import { ELEMENTS, getAtomicMass } from '../data/elements.js';
import { compareStructures, movedCount } from './structureCompare.js';

// ─────────────────────────────────────────────────────────────────────────────
// Geometric descriptors for many structures at once.
//
// A descriptor is a small definition { name, kind, params }. The same list of
// definitions is evaluated for every structure, giving one table row per
// structure. Definitions can be saved as a template and shared as JSON.
// Everything is computed in the browser (works on GitHub Pages).
// ─────────────────────────────────────────────────────────────────────────────

export const DESCRIPTOR_FORMAT = 'padarthkhoj-descriptors';

const ELEMENT = { key: 'element', label: 'Element', type: 'element' };
const STAT_OPTIONS = (options, label = 'Statistic') => ({ key: 'stat', label, type: 'select', options });

/** Catalogue of descriptor kinds, their inputs and units. */
export const DESCRIPTOR_KINDS = {
  cell: {
    group: 'Whole structure', label: 'Cell / bulk property',
    fields: [{ key: 'field', label: 'Property', type: 'select', options: [
      ['a', 'a (Å)'], ['b', 'b (Å)'], ['c', 'c (Å)'], ['alpha', 'α (°)'], ['beta', 'β (°)'], ['gamma', 'γ (°)'],
      ['volume', 'Volume (Å³)'], ['density', 'Density (g/cm³)'], ['atoms', 'Number of atoms'], ['area', 'Surface area a×b (Å²)']] }],
    unit: p => ({ alpha: '°', beta: '°', gamma: '°', volume: 'Å³', density: 'g/cm³', atoms: '', area: 'Å²' })[p.field] ?? 'Å',
    name: p => p.field,
    help: 'Lattice lengths/angles, volume, density, atom count or the a×b surface area.',
  },
  count: {
    group: 'Whole structure', label: 'Atom count of an element', fields: [ELEMENT], unit: () => '',
    name: p => `n_${p.element}`, help: 'Number of atoms of one element.',
  },
  fraction: {
    group: 'Whole structure', label: 'Composition fraction', fields: [ELEMENT], unit: () => '%',
    name: p => `x_${p.element}`, help: 'Atomic percentage of one element (e.g. dopant level).',
  },
  vacuum: {
    group: 'Whole structure', label: 'Vacuum thickness along c', fields: [], unit: () => 'Å',
    name: () => 'vacuum', help: 'Largest empty gap along the c direction (measured perpendicular to the a–b plane).',
  },
  bond: {
    group: 'Bonds', label: 'Bond length / count for a pair',
    fields: [{ key: 'a', label: 'Element A', type: 'element' }, { key: 'b', label: 'Element B', type: 'element' },
      STAT_OPTIONS([['mean', 'Mean length'], ['min', 'Shortest'], ['max', 'Longest'], ['count', 'Number of bonds']])],
    unit: p => (p.stat === 'count' ? '' : 'Å'),
    name: p => `${p.stat === 'count' ? 'nb' : `d${p.stat}`}_${p.a}${p.b}`,
    help: 'Uses each structure’s current bond settings (threshold and pair cutoffs).',
  },
  nearest: {
    group: 'Bonds', label: 'Nearest A–B distance',
    fields: [{ key: 'a', label: 'Element A', type: 'element' }, { key: 'b', label: 'Element B', type: 'element' }],
    unit: () => 'Å', name: p => `dnn_${p.a}${p.b}`,
    help: 'Shortest distance between any A and any B atom (periodic), bonded or not.',
  },
  cn: {
    group: 'Coordination', label: 'Coordination number of an element',
    fields: [ELEMENT, { key: 'neighbor', label: 'Counting neighbours', type: 'element', any: true },
      STAT_OPTIONS([['mean', 'Mean'], ['min', 'Minimum'], ['max', 'Maximum']])],
    unit: () => '', name: p => `CN_${p.element}${p.neighbor && p.neighbor !== '*' ? `_${p.neighbor}` : ''}${p.stat === 'mean' ? '' : `_${p.stat}`}`,
    help: 'Number of bonded neighbours (from the bond settings), averaged over atoms of the element.',
  },
  cnAtom: {
    group: 'Coordination', label: 'Coordination number of one atom',
    fields: [{ key: 'atom', label: 'Atom number', type: 'number', min: 1, step: 1, value: 1 }],
    unit: () => '', name: p => `CN_atom${p.atom}`, help: 'Bonded neighbours of a single atom (atom numbers start at 1).',
  },
  gcn: {
    group: 'Coordination', label: 'Generalized coordination number (GCN)',
    fields: [{ key: 'atom', label: 'Atom number', type: 'number', min: 1, step: 1, value: 1 },
      { key: 'cnMax', label: 'CN max (bulk)', type: 'number', min: 1, step: 1, value: 12 }],
    unit: () => '', name: p => `GCN_atom${p.atom}`,
    help: 'GCN = Σ CN(neighbour) / CN_max over the bonded neighbours of one atom (CN_max = 12 for fcc top sites).',
  },
  neighbors: {
    group: 'Custom rule', label: 'Neighbour rule (centre · neighbour · cutoff)',
    fields: [{ key: 'center', label: 'Centre element', type: 'element' }, { key: 'neighbor', label: 'Neighbour element', type: 'element', any: true },
      { key: 'cutoff', label: 'Within (Å)', type: 'number', min: 0.1, step: 0.05, value: 2.5 },
      STAT_OPTIONS([['countMean', 'Neighbours per centre (mean)'], ['countTotal', 'Neighbours (total)'], ['min', 'Shortest distance'], ['mean', 'Mean distance'], ['max', 'Longest distance']])],
    unit: p => (p.stat?.startsWith('count') ? '' : 'Å'),
    name: p => `${p.center}_${p.neighbor === '*' ? 'any' : p.neighbor}_${p.stat}`,
    help: 'Counts or measures neighbours of a given element around each centre atom within a distance, independent of the drawn bonds.',
  },
  height: {
    group: 'Surface', label: 'Adsorbate height above surface',
    fields: [{ key: 'adsorbate', label: 'Adsorbate element', type: 'element' }, { key: 'surface', label: 'Surface element', type: 'element' }],
    unit: () => 'Å', name: p => `h_${p.adsorbate}`,
    help: 'Lowest adsorbate atom minus the top surface atom, measured perpendicular to the a–b plane.',
  },
  corrugation: {
    group: 'Surface', label: 'Layer corrugation (height spread)',
    fields: [ELEMENT], unit: () => 'Å', name: p => `corr_${p.element}`,
    help: 'Highest minus lowest atom of an element, perpendicular to the a–b plane (buckling of a sheet).',
  },
  rmsd: {
    group: 'Compare', label: 'Displacement from a reference structure',
    fields: [{ key: 'ref', label: 'Reference', type: 'structure' },
      STAT_OPTIONS([['rmsd', 'RMSD (matched atoms)'], ['max', 'Largest single displacement'], ['moved', 'Atoms moved more than cutoff'], ['new', 'Atoms with no partner (new)']]),
      { key: 'cutoff', label: 'Cutoff for “moved” (Å)', type: 'number', min: 0, step: 0.01, value: 0.1 }],
    unit: p => (p.stat === 'moved' || p.stat === 'new' ? '' : 'Å'),
    name: p => ({ max: 'maxdisp', moved: 'n_moved', new: 'n_new' })[p.stat] || 'rmsd',
    help: 'Atoms are matched by number when the order is the same, otherwise to the nearest atom of the same element (periodic). Unmatched atoms count as new.',
  },
  measurement: {
    group: 'From measure tool', label: 'A saved measurement',
    fields: [{ key: 'measure', label: 'Measurement name', type: 'measurement' }],
    unit: () => '', name: p => p.measure, help: 'Pulls a distance/angle/dihedral you made with ⟷ Measure (by its name).',
  },
  formula: {
    group: 'Formula', label: 'Formula from other descriptors',
    fields: [{ key: 'expr', label: 'Expression', type: 'text', placeholder: '(dmean_CoN - 1.90) / 1.90 * 100' }],
    unit: () => '', name: () => 'f1',
    help: 'Arithmetic on earlier descriptor names: + − × / ^ ( ) and abs, sqrt, ln, log10, exp, min, max, pow.',
  },
};

export const cleanName = name => {
  const cleaned = String(name || '').trim().replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `d_${cleaned || 'x'}`;
};

export function defaultName(kind, params) {
  return cleanName(DESCRIPTOR_KINDS[kind]?.name(params) || kind);
}

export function unitFor(def) { return DESCRIPTOR_KINDS[def.kind]?.unit(def.params) ?? ''; }

// ── Geometry helpers ─────────────────────────────────────────────────────────

const stats = values => values.length
  ? { min: Math.min(...values), max: Math.max(...values), mean: values.reduce((s, v) => s + v, 0) / values.length, count: values.length }
  : null;

function heights(cif) {
  // Height of each atom perpendicular to the a–b plane: fz × (V / |a×b|).
  const m = cif.mat, a = [m[0][0], m[1][0], m[2][0]], b = [m[0][1], m[1][1], m[2][1]];
  const area = Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
  const span = cellVolume(m) / area;
  return { span, area, z: cif.atoms.map(atom => atom.fz * span) };
}

/** All neighbour pairs within `cutoff` Å including periodic images; pairs (i,j,d). */
export function neighbourPairs(cif, cutoff) {
  const atoms = cif.atoms, m = cif.mat, pairs = [];
  // Perpendicular cell height for each lattice direction; search enough
  // periodic images to cover the cutoff even in small or skewed cells.
  const v = [0, 1, 2].map(k => [m[0][k], m[1][k], m[2][k]]), volume = cellVolume(m);
  const crossLen = (p, q) => Math.hypot(p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]);
  const reach = [0, 1, 2].map(k => Math.max(1, Math.ceil(cutoff / (volume / crossLen(v[(k + 1) % 3], v[(k + 2) % 3])) + 0.5)));
  const shifts = [];
  for (let x = -reach[0]; x <= reach[0]; x++) for (let y = -reach[1]; y <= reach[1]; y++) for (let z = -reach[2]; z <= reach[2]; z++) shifts.push([x, y, z]);
  const c2 = cutoff * cutoff;
  for (let i = 0; i < atoms.length; i++) {
    for (let j = 0; j < atoms.length; j++) {
      let fx = atoms[j].fx - atoms[i].fx, fy = atoms[j].fy - atoms[i].fy, fz = atoms[j].fz - atoms[i].fz;
      fx -= Math.round(fx); fy -= Math.round(fy); fz -= Math.round(fz);
      for (const [sx, sy, sz] of shifts) {
        if (i === j && sx === 0 && sy === 0 && sz === 0) continue;
        const gx = fx + sx, gy = fy + sy, gz = fz + sz;
        const dx = m[0][0] * gx + m[0][1] * gy + m[0][2] * gz, dy = m[1][0] * gx + m[1][1] * gy + m[1][2] * gz, dz = m[2][0] * gx + m[2][1] * gy + m[2][2] * gz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= c2) pairs.push({ i, j, d: Math.sqrt(d2) });
      }
    }
  }
  return pairs;
}

/** Bond criterion identical to the viewer's (covalent radii × threshold, pair
 *  cutoffs, optional metal–metal skip), but searched over all periodic images so
 *  small cells get the full coordination (e.g. 6 O around Ti in a 5-atom cell). */
function bondGraph(context) {
  if (context.graph) return context.graph;
  const { cif } = context, atoms = bondAtoms(cif), bond = context.bond || {};
  const skipMetalMetal = bond.skipMetalMetal ?? looksIonic(atoms), scale = Math.max(0.2, Number(bond.scale) || 1.15);
  const rules = new Map((bond.rules || []).map(rule => [pairName(rule.a, rule.b), rule]));
  const radius = el => ELEMENTS[el]?.r || 1, elements = [...new Set(atoms.map(atom => atom.element))];
  let cutoff = 0;
  elements.forEach(x => elements.forEach(y => {
    const rule = rules.get(pairName(x, y));
    cutoff = Math.max(cutoff, rule ? Number(rule.max) || 0 : (radius(x) + radius(y)) * scale);
  }));
  const neighbours = atoms.map(() => []), bonds = [];
  if (bond.visible !== false && cutoff > 0) {
    neighbourPairs(cif, cutoff).forEach(({ i, j, d }) => {
      const a = atoms[i].element, b = atoms[j].element, rule = rules.get(pairName(a, b));
      if (!rule && skipMetalMetal && isMetal(a) && isMetal(b)) return;
      const min = rule ? Math.max(0, Number(rule.min) || 0) : 0.1;
      const max = rule ? Number(rule.max) : (radius(a) + radius(b)) * scale;
      if (d < min || d > max) return;
      neighbours[i].push({ j, d });
      if (i <= j) bonds.push({ i, j, distance: d }); // each bond once (self-image bonds appear twice, keep both halves)
    });
  }
  // Self-image bonds (i === j) were listed in both directions; halve them.
  // Each ±shift pair has the same length, so sorting and taking every other one is exact.
  const selfBonds = bonds.filter(entry => entry.i === entry.j).sort((p, q) => p.i - q.i || p.distance - q.distance);
  const unique = bonds.filter(entry => entry.i !== entry.j).concat(selfBonds.filter((_, index) => index % 2 === 0));
  context.graph = { bonds: unique, neighbours, atoms };
  return context.graph;
}

// ── Formula parser (safe: no eval) ───────────────────────────────────────────

const FUNCTIONS = {
  abs: Math.abs, sqrt: Math.sqrt, ln: Math.log, log: Math.log, log10: Math.log10, exp: Math.exp,
  min: Math.min, max: Math.max, pow: Math.pow, round: Math.round,
};

export function evaluateFormula(expr, variables) {
  const tokens = String(expr).match(/\d*\.\d+(?:[eE][+-]?\d+)?|\d+(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|[-+*/^(),]|\S/g) || [];
  let pos = 0;
  const peek = () => tokens[pos], next = () => tokens[pos++];
  const expect = t => { if (next() !== t) throw new Error(`expected “${t}”`); };
  const parseExpr = () => {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') value = next() === '+' ? value + parseTerm() : value - parseTerm();
    return value;
  };
  const parseTerm = () => {
    let value = parseFactor();
    while (peek() === '*' || peek() === '/') value = next() === '*' ? value * parseFactor() : value / parseFactor();
    return value;
  };
  const parseFactor = () => {
    const base = parseUnary();
    if (peek() === '^') { next(); return base ** parseFactor(); }
    return base;
  };
  const parseUnary = () => {
    if (peek() === '-') { next(); return -parseUnary(); }
    if (peek() === '+') { next(); return parseUnary(); }
    return parsePrimary();
  };
  const parsePrimary = () => {
    const token = next();
    if (token === undefined) throw new Error('unexpected end of formula');
    if (token === '(') { const value = parseExpr(); expect(')'); return value; }
    if (/^[\d.]/.test(token)) return Number(token);
    if (/^[A-Za-z_]/.test(token)) {
      if (peek() === '(') {
        const fn = FUNCTIONS[token]; if (!fn) throw new Error(`unknown function “${token}”`);
        next(); const args = [];
        if (peek() !== ')') { args.push(parseExpr()); while (peek() === ',') { next(); args.push(parseExpr()); } }
        expect(')');
        return fn(...args);
      }
      if (token === 'pi') return Math.PI;
      if (!(token in variables)) throw new Error(`unknown name “${token}”`);
      const value = variables[token];
      if (value === null || !Number.isFinite(value)) throw new Error(`“${token}” has no value here`);
      return value;
    }
    throw new Error(`unexpected “${token}”`);
  };
  const value = parseExpr();
  if (pos < tokens.length) throw new Error(`unexpected “${tokens[pos]}”`);
  return value;
}

// ── Evaluation ───────────────────────────────────────────────────────────────

/** Evaluate one descriptor on one structure. Returns { value } or { error }. */
function evaluateOne(def, context, values) {
  const { cif } = context, p = def.params || {};
  const of = el => cif.atoms.map((atom, index) => (atom.sym === el ? index : -1)).filter(index => index >= 0);
  const missing = el => ({ error: `no ${el} atoms` });
  switch (def.kind) {
    case 'cell': {
      if (p.field === 'atoms') return { value: cif.atoms.length };
      if (p.field === 'volume') return { value: cellVolume(cif.mat) };
      if (p.field === 'area') return { value: heights(cif).area };
      if (p.field === 'density') {
        const mass = cif.atoms.reduce((sum, atom) => sum + (getAtomicMass(atom.sym) || 0), 0);
        return { value: mass * 1.66053906660 / cellVolume(cif.mat) };
      }
      return { value: cellParameters(cif.mat)[p.field] };
    }
    case 'count': return { value: of(p.element).length };
    case 'fraction': return { value: 100 * of(p.element).length / cif.atoms.length };
    case 'vacuum': {
      const { span, z } = heights(cif), fz = z.map(v => ((v / span) % 1 + 1) % 1).sort((a, b) => a - b);
      let gap = 1 - fz[fz.length - 1] + fz[0];
      for (let k = 1; k < fz.length; k++) gap = Math.max(gap, fz[k] - fz[k - 1]);
      return { value: gap * span };
    }
    case 'bond': {
      const { bonds, atoms } = bondGraph(context), key = pairName(p.a, p.b);
      const lengths = bonds.filter(({ i, j }) => pairName(atoms[i].element, atoms[j].element) === key).map(bond => bond.distance);
      if (p.stat === 'count') return { value: lengths.length };
      const s = stats(lengths);
      return s ? { value: s[p.stat] } : { error: `no ${key} bonds` };
    }
    case 'nearest': {
      const A = of(p.a), B = of(p.b);
      if (!A.length) return missing(p.a); if (!B.length) return missing(p.b);
      let best = Infinity;
      for (const cutoff of [4, 8, 16]) {
        neighbourPairs(cif, cutoff).forEach(({ i, j, d }) => { if (cif.atoms[i].sym === p.a && cif.atoms[j].sym === p.b) best = Math.min(best, d); });
        if (Number.isFinite(best)) break;
      }
      return Number.isFinite(best) ? { value: best } : { error: 'none within 16 Å' };
    }
    case 'cn': {
      const centres = of(p.element); if (!centres.length) return missing(p.element);
      const { neighbours, atoms } = bondGraph(context);
      const counts = centres.map(i => neighbours[i].filter(n => !p.neighbor || p.neighbor === '*' || atoms[n.j].element === p.neighbor).length);
      return { value: stats(counts)[p.stat || 'mean'] };
    }
    case 'cnAtom': case 'gcn': {
      const index = Number(p.atom) - 1;
      if (!cif.atoms[index]) return { error: `no atom ${p.atom}` };
      const { neighbours } = bondGraph(context);
      if (def.kind === 'cnAtom') return { value: neighbours[index].length };
      const cnMax = Number(p.cnMax) || 12;
      return { value: neighbours[index].reduce((sum, n) => sum + neighbours[n.j].length, 0) / cnMax };
    }
    case 'neighbors': {
      const centres = of(p.center); if (!centres.length) return missing(p.center);
      const cutoff = Number(p.cutoff) || 2.5, isNeighbour = j => !p.neighbor || p.neighbor === '*' || cif.atoms[j].sym === p.neighbor;
      const key = `n${cutoff}`; context.pairs = context.pairs || {};
      const pairs = context.pairs[key] || (context.pairs[key] = neighbourPairs(cif, cutoff));
      const centreSet = new Set(centres), perCentre = new Map(centres.map(i => [i, 0])), distances = [];
      pairs.forEach(({ i, j, d }) => { if (centreSet.has(i) && isNeighbour(j)) { perCentre.set(i, perCentre.get(i) + 1); distances.push(d); } });
      if (p.stat === 'countTotal') return { value: distances.length };
      if (p.stat === 'countMean') return { value: distances.length / centres.length };
      const s = stats(distances);
      return s ? { value: s[p.stat] } : { error: `no neighbours within ${cutoff} Å` };
    }
    case 'height': {
      const { z } = heights(cif), A = of(p.adsorbate), S = of(p.surface);
      if (!A.length) return missing(p.adsorbate); if (!S.length) return missing(p.surface);
      return { value: Math.min(...A.map(i => z[i])) - Math.max(...S.map(i => z[i])) };
    }
    case 'corrugation': {
      const { z } = heights(cif), A = of(p.element); if (!A.length) return missing(p.element);
      const zs = A.map(i => z[i]);
      return { value: Math.max(...zs) - Math.min(...zs) };
    }
    case 'rmsd': {
      const ref = context.structures?.find(entry => String(entry.id) === String(p.ref));
      if (!ref) return { error: 'reference not loaded' };
      const result = compareStructures(cif, ref.cif);
      if (p.stat === 'new') return { value: result.newAtoms.length };
      if (!result.stats.matched) return { error: 'no atoms could be matched to the reference' };
      if (p.stat === 'moved') return { value: movedCount(result, Number(p.cutoff ?? 0.1)) };
      return { value: p.stat === 'max' ? result.stats.max : result.stats.rmsd };
    }
    case 'measurement': {
      const m = context.measurements?.find(entry => entry.name === p.measure);
      return m ? { value: m.value, unit: m.type === 'distance' ? 'Å' : '°' } : { error: `no “${p.measure}” here` };
    }
    case 'formula':
      try { return { value: evaluateFormula(p.expr, values) }; } catch (error) { return { error: error.message }; }
    default: return { error: `unknown kind ${def.kind}` };
  }
}

/** Evaluate all definitions on one structure, in order (formulas can use earlier names). */
export function evaluateDescriptors(defs, context) {
  const values = {}, results = {};
  defs.forEach(def => {
    const result = evaluateOne(def, context, values);
    results[def.name] = result;
    values[def.name] = Number.isFinite(result.value) ? result.value : null;
  });
  return results;
}

const csvCell = value => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function describeDefinition(def, structureName = id => id) {
  const p = def.params || {}, kind = DESCRIPTOR_KINDS[def.kind];
  const parts = (kind?.fields || []).map(field => {
    const raw = p[field.key];
    const value = field.type === 'structure' ? structureName(raw) : field.type === 'select' ? (field.options.find(([v]) => v === raw)?.[1] ?? raw) : raw === '*' ? 'any' : raw;
    return `${field.label.toLowerCase()} ${value}`;
  });
  return `${kind?.label || def.kind}${parts.length ? ` — ${parts.join(', ')}` : ''}`;
}

/** rows: [{ label, file, results }] */
export function descriptorsCSV(defs, rows, describe = describeDefinition) {
  const header = ['#', 'label', 'file', ...defs.map(def => (unitFor(def) ? `${def.name} (${unitFor(def)})` : def.name))];
  const lines = rows.map((row, index) => [index + 1, row.label, row.file, ...defs.map(def => {
    const result = row.results[def.name];
    return result && Number.isFinite(result.value) ? Number(result.value.toPrecision(8)) : '';
  })]);
  const notes = ['', '# Descriptor definitions', ...defs.map(def => `# ${def.name}: ${describe(def)}`)];
  return [header, ...lines].map(line => line.map(csvCell).join(',')).join('\n') + '\n' + notes.map(csvCell).join('\n') + '\n';
}

// ── Templates ────────────────────────────────────────────────────────────────

const TEMPLATE_KEY = 'pk-descriptor-templates';

export function parseDescriptorTemplate(input) {
  let data = input;
  if (typeof input === 'string') { try { data = JSON.parse(input); } catch { throw new Error('This file is not valid JSON.'); } }
  const list = Array.isArray(data) ? data : data?.descriptors;
  if (!Array.isArray(list) || !list.length) throw new Error('No “descriptors” list found in this template.');
  const defs = list.filter(def => DESCRIPTOR_KINDS[def?.kind]).map(def => ({ name: cleanName(def.name), kind: def.kind, params: { ...(def.params || {}) } }));
  if (!defs.length) throw new Error('The template has no recognised descriptors.');
  return { name: String(data.name || 'Imported descriptors').slice(0, 60), descriptors: defs };
}

export function buildDescriptorTemplate(name, defs) {
  return { format: DESCRIPTOR_FORMAT, version: 1, name: String(name || 'My descriptors').slice(0, 60), created: new Date().toISOString(),
    descriptors: defs.map(({ name: n, kind, params }) => ({ name: n, kind, params })) };
}

export function listDescriptorTemplates() {
  try { return JSON.parse(globalThis.localStorage?.getItem(TEMPLATE_KEY) || '{}'); } catch { return {}; }
}

export function storeDescriptorTemplate(template) {
  const parsed = parseDescriptorTemplate(template), all = listDescriptorTemplates();
  all[parsed.name] = buildDescriptorTemplate(parsed.name, parsed.descriptors);
  try { globalThis.localStorage?.setItem(TEMPLATE_KEY, JSON.stringify(all)); } catch { /* optional */ }
  return parsed;
}

export function deleteDescriptorTemplate(name) {
  const all = listDescriptorTemplates(); delete all[name];
  try { globalThis.localStorage?.setItem(TEMPLATE_KEY, JSON.stringify(all)); } catch { /* optional */ }
}
