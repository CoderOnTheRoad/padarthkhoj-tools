// ─────────────────────────────────────────────────────────────────────────────
// Ordered structures from a CIF with partial occupancy or disorder.
// Whole atoms are placed in the CIF's ratio, in the unit cell or a supercell, and arrangements that are the same
// crystal by symmetry are kept once. The user chooses the disorder group, the supercell and the structure; nothing is
// ranked by energy. No DOM here (window: components/OrderedStructureDialog.js).
//
// Same crystal: a symmetry operation h of the average structure (with every lattice translation T) maps arrangement A
// to B(x) = A(h x). When h does not keep the supercell lattice S, B still has the period of S if A repeats with the
// translations R_h·S, so those operations count as well.
// ─────────────────────────────────────────────────────────────────────────────
import { ATOMIC_NUMBERS } from './baderAnalysis.js';
import { cifNumber, latticeMatrix, parseCifBlocks, parseSymop, speciesFromSymbol } from './xrdCif.js';
import { writeCIF } from './structureFormats.js';
import { atomsOrderingProblem, orderingMark } from './cifOrdering.js';

const SAME = 0.05;        // Å: rows this close share one site
const TOO_CLOSE = 0.7;    // Å: shorter than H–H, so both positions cannot be filled
const EXACT = 0.002;      // occupancy: 0.333 still means 1/3
export const LIST_LIMIT = 60000;   // arrangements checked one by one; above this a random sample is made
export const KEEP_LIMIT = 500;     // distinct structures kept for the list
const MAX_SITES = 2000;

const wrap = v => { const r = v - Math.floor(v); return r > 1 - 1e-6 ? 0 : r; };
const mod = (v, n) => ((v % n) + n) % n;
const cart = (M, f) => [0, 1, 2].map(r => M[r][0] * f[0] + M[r][1] * f[1] + M[r][2] * f[2]);
const near = (M, p, q) => Math.hypot(...cart(M, [0, 1, 2].map(k => { const d = p[k] - q[k]; return d - Math.round(d); })));
const num = v => String(+Number(v).toFixed(4));

/** Read every partial site of a CIF. Throws a readable reason when whole atoms cannot be worked out. */
export function readDisordered(text) {
  if (text.includes(orderingMark('x').slice(0, -2))) throw new Error('This file was saved after sites had been merged. Open the original CIF.');
  const blocks = parseCifBlocks(text), block = blocks.find(b => b.loops.some(l => l.names.includes('_atom_site_fract_x')));
  if (!block) throw new Error('The CIF has no fractional atom positions.');
  const tag = n => block.tags.get(n), loop = n => block.loops.find(l => l.names.includes(n));
  const cell = Object.fromEntries(['length_a', 'length_b', 'length_c', 'angle_alpha', 'angle_beta', 'angle_gamma'].map(k => [k.split('_')[1], cifNumber(tag(`_cell_${k}`))]));
  if (!Object.values(cell).every(Number.isFinite)) throw new Error('The CIF has no complete unit cell.');
  const opName = ['_space_group_symop_operation_xyz', '_symmetry_equiv_pos_as_xyz'].find(n => loop(n) || tag(n));
  const listed = opName ? (loop(opName) ? loop(opName).rows.map(r => r[loop(opName).names.indexOf(opName)]) : [tag(opName)]) : [];
  const sg = (tag('_space_group_name_h-m_alt') || tag('_symmetry_space_group_name_h-m') || '').trim(), it = cifNumber(tag('_space_group_it_number') ?? tag('_symmetry_int_tables_number'));
  if (!listed.length && ((sg && !/^[?.]$/.test(sg) && sg.replace(/\s/g, '').toUpperCase() !== 'P1') || (Number.isFinite(it) && it !== 1))) throw new Error(`The file names the space group ${sg || it} but lists no symmetry operations, so atoms may be missing.`);
  const ops = (listed.length ? listed : ['x,y,z']).map(parseSymop);

  const sites = loop('_atom_site_fract_x'), col = n => sites.names.indexOf(`_atom_site_${n}`);
  const [cl, ct, co, cg, ca] = ['label', 'type_symbol', 'occupancy', 'disorder_group', 'disorder_assembly'].map(col), code = (row, c) => (c < 0 || /^[.?]$/.test(row[c]) ? '' : row[c]);
  const rows = [], assemblies = new Map();
  sites.rows.forEach((row, i) => {
    const f = ['x', 'y', 'z'].map(k => cifNumber(row[col(`fract_${k}`)]));
    if (!f.every(Number.isFinite)) return;
    const label = cl >= 0 ? row[cl] : `Site${i + 1}`, el = (speciesFromSymbol(ct >= 0 ? row[ct] : label) || speciesFromSymbol(label))?.element;
    if (!el || !ATOMIC_NUMBERS[el]) throw new Error(`Site ${label} has no recognisable element.`);
    const group = code(row, cg), assembly = code(row, ca), occ = co >= 0 ? cifNumber(row[co]) : 1;
    if (/^-/.test(group)) throw new Error(`Site ${label} is disordered about a symmetry element (group ${group}). This needs an ordered model made by hand.`);
    if (!Number.isFinite(occ)) throw new Error(`Site ${label} has an unknown occupancy, so the ratio is not known.`);
    if (occ < 0 || occ > 1 + EXACT) throw new Error(`Site ${label} has occupancy ${num(occ)}, which is not between 0 and 1.`);
    if (group) { if (!assemblies.has(assembly)) assemblies.set(assembly, new Map()); const g = assemblies.get(assembly); g.set(group, [...(g.get(group) || []), { label, occ }]); }
    rows.push({ label, el, f, occ, group, assembly });
  });
  if (!rows.length) throw new Error('No atoms could be read from the CIF.');
  return {
    name: block.name, cell, mat: latticeMatrix(cell.a, cell.b, cell.c, cell.alpha, cell.beta, cell.gamma), ops, rows,
    assemblies: [...assemblies].map(([key, groups]) => ({ key, groups: [...groups].map(([group, atoms]) => ({ group, labels: atoms.map(a => a.label), occ: Math.max(...atoms.map(a => a.occ)) })).sort((a, b) => b.occ - a.occ) })),
  };
}

/** Largest-occupancy group of every assembly: only a starting value for the user's choice. */
export const defaultGroups = dis => Object.fromEntries(dis.assemblies.map(a => [a.key, a.groups[0].group]));

/**
 * The average structure for the chosen disorder groups: sites of the unit cell with their species, classes of
 * symmetry-equivalent partial sites, and the symmetry operations as site permutations.
 * `analyze(model)` (builder/symmetry.js) finds the true symmetry; without it the CIF's operations are used.
 */
export function averageStructure(dis, { groups = defaultGroups(dis), analyze = null } = {}) {
  const { mat } = dis;
  const rows = dis.rows.filter(r => !r.group || groups[r.assembly] === r.group).map(r => (r.group ? { ...r, occ: 1 } : r));
  const sites = [];
  for (const row of rows) {
    const own = [];
    for (const { R, t } of dis.ops) {
      const p = R.map((r, k) => wrap(r[0] * row.f[0] + r[1] * row.f[1] + r[2] * row.f[2] + t[k]));
      if (own.some(q => near(mat, p, q) < 0.01)) continue;
      own.push(p);
      let site = sites.find(s => near(mat, s.f, p) < SAME);
      if (!site) sites.push(site = { f: p, label: row.label, species: [] });
      const same = site.species.find(s => s.el === row.el);
      if (same) same.occ += row.occ; else site.species.push({ el: row.el, occ: row.occ });
    }
  }
  for (const s of sites) {
    s.species = s.species.filter(x => x.occ > EXACT).sort((x, y) => ATOMIC_NUMBERS[x.el] - ATOMIC_NUMBERS[y.el]);
    const sum = s.species.reduce((x, y) => x + y.occ, 0);
    if (sum > 1 + 0.01) throw new Error(`The occupancies at site ${s.label} add up to ${num(sum)}, more than 1.`);
    if (sum > 1) s.species.forEach(x => { x.occ /= sum; });
    s.full = s.species.length === 1 && s.species[0].occ >= 1 - EXACT;
  }
  const kept = sites.filter(s => s.species.length);
  if (!kept.length) throw new Error('Every site is empty.');
  const partial = kept.filter(s => !s.full);
  for (let i = 0; i < kept.length; i++) for (let j = i + 1; j < kept.length; j++) if (kept[i].full || kept[j].full) {
    const d = near(mat, kept[i].f, kept[j].f);
    if (d < TOO_CLOSE) throw new Error(`Sites ${kept[i].label} and ${kept[j].label} are only ${d.toFixed(2)} Å apart, so both cannot be filled${dis.assemblies.length ? ' with these disorder groups' : ''}.`);
  }

  // Symmetry of the average structure: each kind of site counts as its own "element"
  const key = s => s.species.map(x => `${x.el}${x.occ.toFixed(3)}`).join('+'), kinds = [...new Set(kept.map(key))], symbols = Object.keys(ATOMIC_NUMBERS);
  let ops = dis.ops, symmetry = 'cif';
  if (analyze) {
    try { ops = analyze({ mat, atoms: kept.map(s => { const [x, y, z] = cart(mat, s.f); return { el: symbols[kinds.indexOf(key(s))], x, y, z }; }) }).operations; symmetry = 'found'; } catch { /* the CIF's own operations */ }
  }
  // Operations as maps of partial sites: site i → site j shifted by whole cells
  const maps = [];
  for (const { R, t } of ops) {
    const to = partial.map(s => {
      const p = R.map((r, k) => r[0] * s.f[0] + r[1] * s.f[1] + r[2] * s.f[2] + t[k]);
      const j = partial.findIndex(q => key(q) === key(s) && near(mat, p, q.f) < SAME);
      return j < 0 ? null : { j, shift: p.map((v, k) => Math.round(v - partial[j].f[k])) };
    });
    if (to.every(Boolean) && R.flat().every(Number.isInteger)) maps.push({ R, to });
  }
  const cls = partial.map((_, i) => i), root = i => (cls[i] === i ? i : root(cls[i]));
  maps.forEach(m => m.to.forEach(({ j }, i) => { cls[root(i)] = root(j); }));
  const roots = [...new Set(partial.map((_, i) => root(i)))];
  partial.forEach((s, i) => { s.cls = roots.indexOf(root(i)); });
  const classes = roots.map((r, c) => { const own = partial.filter(s => s.cls === c), { species } = own[0]; return { label: own[0].label, n: own.length, species, vacancy: Math.max(0, 1 - species.reduce((x, y) => x + y.occ, 0)) }; });
  return { name: dis.name, cell: dis.cell, mat, sites: kept, partial, classes, maps: maps.length ? maps : [{ R: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], to: partial.map((_, j) => ({ j, shift: [0, 0, 0] })) }], symmetry, groups };
}

/** Whole atoms per class for a supercell: [{ label, sites, parts: [{ el | null (empty), occ, count, got }] }], exact, worst error, ways. */
export function compositionFor(avg, n) {
  const V = n[0] * n[1] * n[2];
  let worst = 0, logWays = 0;
  const lf = k => { let s = 0; for (let i = 2; i <= k; i++) s += Math.log(i); return s; };
  const classes = avg.classes.map(c => {
    const sites = c.n * V, parts = [...c.species.map(s => ({ el: s.el, occ: s.occ })), ...(c.vacancy > EXACT ? [{ el: null, occ: c.vacancy }] : [])];
    const total = parts.reduce((x, p) => x + p.occ, 0);
    parts.forEach(p => { p.want = sites * p.occ / total; p.count = Math.floor(p.want + 1e-9); });
    let left = sites - parts.reduce((x, p) => x + p.count, 0);
    for (const p of [...parts].sort((a, b) => (b.want - b.count) - (a.want - a.count))) { if (left <= 0) break; p.count++; left--; }
    logWays += lf(sites) - parts.reduce((x, p) => x + lf(p.count), 0);
    parts.forEach(p => { p.got = p.count / sites; worst = Math.max(worst, Math.abs(p.got - p.occ)); delete p.want; });
    return { label: c.label, sites, parts };
  });
  return { classes, exact: worst <= EXACT, worst, ways: Math.round(Math.exp(logWays) * 1e6) / 1e6, sites: avg.sites.length * V };
}

/** Smallest supercell with the exact ratio (then the most cube-like one); otherwise the closest ratio up to 8 cells. */
export function suggestSupercell(avg, { maxCells = 64, maxSites = 400 } = {}) {
  const L = [avg.cell.a, avg.cell.b, avg.cell.c], shape = n => { const l = n.map((v, k) => v * L[k]); return Math.max(...l) / Math.min(...l); };
  const all = [];
  for (let a = 1; a <= 4; a++) for (let b = 1; b <= 4; b++) for (let c = 1; c <= 4; c++) if (a * b * c <= maxCells && (a * b * c === 1 || a * b * c * avg.sites.length <= maxSites)) all.push([a, b, c]);
  const V = n => n[0] * n[1] * n[2], rated = all.map(n => ({ n, V: V(n), shape: shape(n), ...(({ exact, worst }) => ({ exact, worst }))(compositionFor(avg, n)) }));
  const exact = rated.filter(r => r.exact).sort((x, y) => x.V - y.V || x.shape - y.shape);
  const close = rated.filter(r => r.V <= 8).sort((x, y) => x.worst - y.worst || x.V - y.V || x.shape - y.shape);
  return (exact[0] || close[0]).n;
}

function randomFrom(seed) {   // mulberry32: the same seed gives the same sample in every browser
  let a = (Number(seed) || 0) >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Different arrangements of whole atoms on the partial sites of an n[0]×n[1]×n[2] supercell.
 * Returns { mode: 'all' | 'sample', ways, distinct (all mode), structures: [{ fill: Uint8Array, ways }], seed }.
 * fill[x] = index into the class's parts (compositionFor), x = cell · partial.length + site.
 */
export function arrangements(avg, n, { seed = 1, wanted = 20 } = {}) {
  const comp = compositionFor(avg, n), m = avg.partial.length, V = n[0] * n[1] * n[2], size = m * V;
  if (comp.sites > MAX_SITES) throw new Error(`This supercell has ${comp.sites} sites. Choose one with at most ${MAX_SITES}.`);
  const cellAt = c => [Math.floor(c / (n[1] * n[2])), Math.floor(c / n[2]) % n[1], c % n[2]], cellId = v => (mod(v[0], n[0]) * n[1] + mod(v[1], n[1])) * n[2] + mod(v[2], n[2]);
  const cells = Array.from({ length: V }, (_, c) => cellAt(c)), addT = cells.map(a => Int32Array.from(cells, b => cellId(a.map((v, k) => v + b[k]))));
  const empty = comp.classes.map(c => c.parts.findIndex(p => p.el === null)), clsOf = x => avg.partial[x % m].cls;

  // h(x) before the lattice translation, and the translations A must have for h to keep the supercell's period
  const ops = avg.maps.map(({ R, to }) => ({
    site: Int32Array.from({ length: size }, (_, x) => to[x % m].j),
    cell: Int32Array.from({ length: size }, (_, x) => { const c = cells[Math.floor(x / m)], s = to[x % m].shift; return cellId([0, 1, 2].map(k => R[k][0] * c[0] + R[k][1] * c[1] + R[k][2] * c[2] + s[k])); }),
    needs: [...new Set([0, 1, 2].map(j => cellId([0, 1, 2].map(k => R[k][j] * n[j]))))].filter(Boolean),
  }));
  const repeats = (A, T) => { for (let x = 0; x < size; x++) if (A[x] !== A[addT[T][Math.floor(x / m)] * m + x % m]) return false; return true; };
  const usable = A => { const known = new Map(); return ops.filter(h => h.needs.every(T => { if (!known.has(T)) known.set(T, repeats(A, T)); return known.get(T); })); };
  const text = A => String.fromCharCode(...A);
  const images = A => { const out = new Set(); for (const h of usable(A)) for (let T = 0; T < V; T++) { const B = new Uint8Array(size), add = addT[T]; for (let x = 0; x < size; x++) B[x] = A[add[h.cell[x]] * m + h.site[x]]; out.add(text(B)); } return out; };
  const smallest = A => {   // canonical image, compared from the first site on so most are dropped at once
    let best = A;
    for (const h of usable(A)) for (let T = 0; T < V; T++) {
      const add = addT[T]; let x = 0, v = 0;
      for (; x < size; x++) { v = A[add[h.cell[x]] * m + h.site[x]]; if (v !== best[x]) break; }
      if (x < size && v < best[x]) { const B = new Uint8Array(size); for (let y = 0; y < size; y++) B[y] = A[add[h.cell[y]] * m + h.site[y]]; best = B; }
    }
    return best;
  };

  // Split positions: neighbours that cannot both be filled
  const rival = Array.from({ length: size }, () => []);
  const at = x => { const c = cells[Math.floor(x / m)], { f } = avg.partial[x % m]; return f.map((v, k) => (v + c[k]) / n[k]); }, big = avg.mat.map(r => r.map((v, k) => v * n[k]));
  if (avg.partial.some((s, i) => avg.partial.some((q, j) => j > i && near(avg.mat, s.f, q.f) < TOO_CLOSE))) {
    const pos = Array.from({ length: size }, (_, x) => at(x));
    for (let x = 0; x < size; x++) for (let y = x + 1; y < size; y++) if (near(big, pos[x], pos[y]) < TOO_CLOSE) { rival[x].push(y); rival[y].push(x); }
  }
  const filled = (A, x) => A[x] !== 255 && A[x] !== empty[clsOf(x)], allowed = (A, x, v) => v === empty[clsOf(x)] || !rival[x].some(y => filled(A, y));

  if (comp.ways <= LIST_LIMIT) {
    const seen = new Set(), structures = [], left = comp.classes.map(c => c.parts.map(p => p.count)), A = new Uint8Array(size).fill(255);
    let distinct = 0;
    const walk = x => {
      if (x === size) {
        if (seen.has(text(A))) return;
        const same = images(A); same.forEach(s => seen.add(s)); distinct++;
        if (structures.length < KEEP_LIMIT) structures.push({ fill: A.slice(), ways: same.size });
        return;
      }
      const l = left[clsOf(x)];
      for (let v = 0; v < l.length; v++) if (l[v] > 0 && allowed(A, x, v)) { l[v]--; A[x] = v; walk(x + 1); A[x] = 255; l[v]++; }
    };
    walk(0);
    if (!distinct) throw new Error('Split positions are too close to be filled in this ratio. Try a larger supercell.');
    return { mode: 'all', ways: comp.ways, distinct, structures, comp, n, seed: null };
  }

  const random = randomFrom(seed), found = new Map(), order = Array.from({ length: size }, (_, x) => x);
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const draw = () => {
    const A = new Uint8Array(size); for (let x = 0; x < size; x++) A[x] = empty[clsOf(x)] >= 0 ? empty[clsOf(x)] : 255;
    const mix = shuffle([...order]);
    for (let c = 0; c < comp.classes.length; c++) {
      const own = mix.filter(x => clsOf(x) === c), todo = comp.classes[c].parts.flatMap((p, v) => (p.el === null ? [] : Array(p.count).fill(v)));
      for (const x of own) { if (!todo.length) break; if (!rival[x].some(y => filled(A, y))) A[x] = todo.pop(); }
      if (todo.length) return null;
    }
    return A;
  };
  for (let tries = 0; tries < wanted * 25 + 200 && found.size < wanted; tries++) { const A = draw(); if (A) { const B = smallest(A), k = text(B); if (!found.has(k)) found.set(k, { fill: B, ways: null }); } }
  if (!found.size) throw new Error('Split positions are too close to be filled in this ratio. Try a larger supercell.');
  return { mode: 'sample', ways: comp.ways, distinct: null, structures: [...found.values()], comp, n, seed };
}

/** One arrangement as a structure model (structureFormats.js), sites in the order of the CIF. */
export function orderedModel(avg, result, index, { title = avg.name || 'ordered' } = {}) {
  const { n, comp, structures } = result, { fill } = structures[index], m = avg.partial.length, V = n[0] * n[1] * n[2];
  const mat = avg.mat.map(r => r.map((v, k) => v * n[k])), atoms = [];
  for (const s of avg.sites) for (let c = 0; c < V; c++) {
    const el = s.full ? s.species[0].el : comp.classes[s.cls].parts[fill[c * m + avg.partial.indexOf(s)]].el;
    if (!el) continue;
    const cell = [Math.floor(c / (n[1] * n[2])), Math.floor(c / n[2]) % n[1], c % n[2]], [x, y, z] = cart(avg.mat, s.f.map((v, k) => v + cell[k]));
    atoms.push({ el, label: el, x, y, z, occ: 1 });
  }
  return { source: 'cif', title, mat, pbc: [true, true, true], atoms, symmetryOps: 1, partialSites: 0, frames: 1, notes: [], speciesLabels: false };
}

/** Element counts as a formula, e.g. "Au2 Cu2". */
export function formulaOf(atoms) {
  const count = {}; atoms.forEach(a => { count[a.el] = (count[a.el] || 0) + 1; });
  return Object.keys(count).sort().map(el => `${el}${count[el] > 1 ? count[el] : ''}`).join(' ');
}

/** P1 CIF of one arrangement with a comment saying how it was made. */
export function orderedCIF(avg, result, index, file = '') {
  const model = orderedModel(avg, result, index), problem = atomsOrderingProblem(model.atoms), { n, seed, mode, structures, distinct } = result, line = t => String(t).replace(/[\r\n]+/g, ' ');
  if (problem) throw new Error(problem);
  const groups = Object.entries(avg.groups || {}).map(([a, g]) => `${a ? `assembly ${a}: ` : ''}group ${g}`).join(', ');
  return `# Ordered structure ${index + 1} of ${mode === 'all' ? `${distinct} different ones` : `${structures.length} in a random sample (seed ${seed})`}, made from ${line(file || avg.name || 'a CIF')}\n`
    + `# Supercell ${n.join(' x ')}; whole atoms placed by Padarthkhoj Tools${groups ? `; disorder ${line(groups)}` : ''}; not ranked by energy\n${writeCIF(model)}`;
}
