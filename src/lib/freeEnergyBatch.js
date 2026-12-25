// ─────────────────────────────────────────────────────────────────────────────
// Free energies for one or many catalysts from a typed reaction and output files.
//
//   1. The reaction is typed once, one step per line:      * + CO2 + H+ + e- -> *COOH
//      A branch is two steps that start from the same state.
//   2. Free molecules get one energy each (and a ZPE − TS correction).
//   3. Every surface state gets a file name; outputs are named  catalyst_state.out
//   4. All catalysts end up in one table, saved as one master file (CSV or Excel).
//
// Computational hydrogen electrode (Nørskov et al., J. Phys. Chem. B 108, 17886 (2004)):
// each (H⁺ + e⁻) pair is worth ½ G(H₂) at 0 V vs RHE.
//
//   ΔG(step) = G(surface after) − G(surface before) + Σ G(molecules made) − Σ G(molecules used) − n · ½ G(H₂)
//   G = E + correction (ZPE + ∫Cp dT − TS); n = pairs used minus pairs released by the step
//
// Pure functions only (no DOM), so they are unit-tested and benchmarked headlessly.
// ─────────────────────────────────────────────────────────────────────────────
import { RY_TO_EV, formatComp, parseFormula } from './freeEnergyBuilder.js';
import { analysePath } from './freeEnergyScience.js';

export const BATCH_FORMAT = 'PadarthKhoj free-energy batch';
export const BATCH_VERSION = 1;
export const VASP_ENERGIES = [
  { id: 'sigma0', name: 'energy(sigma→0)', note: 'E0 of the OSZICAR: the usual choice for comparing structures' },
  { id: 'free', name: 'free energy TOTEN', note: 'F: includes the electronic smearing entropy' },
  { id: 'noEntropy', name: 'energy without entropy', note: 'OUTCAR only' },
];

const SUBS = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9' };
const clean = t => String(t ?? '').replace(/[₀-₉]/g, d => SUBS[d]).replace(/⁺/g, '+').replace(/[⁻−–]/g, '-').replace(/[∗⋆]/g, '*').replace(/\u00a0/g, ' ');
const num = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const compOf = formula => parseFormula(formula.replace(/[-·]/g, ''));
const addComp = (a, b, k = 1) => { for (const [el, n] of Object.entries(b)) a[el] = (a[el] || 0) + n * k; return a; };
const trimComp = c => Object.fromEntries(Object.entries(c).filter(([, n]) => Math.abs(n) > 1e-9));
const coefText = c => (c === 1 ? '' : Number.isInteger(c) ? String(c) : c === 0.5 ? '1/2 ' : `${c} `);

// ── Reaction text ────────────────────────────────────────────────────────────

/** One side of a step: adsorbates on the surface, free molecules and (H⁺ + e⁻) pairs. */
function parseSide(text) {
  let s = ` ${text} `, pairs = 0;
  const issues = [];
  const take = (_, lead, a, b) => {
    const na = a ? Number(a) : 1, nb = b ? Number(b) : 1;
    if (na !== nb) issues.push('the numbers of H⁺ and e⁻ differ');
    pairs += Math.max(na, nb); return `${lead}§P`;
  };
  s = s.replace(/([\s+(])(\d+(?:\.\d+)?)?\s*\(\s*H\+\s*\+\s*§e\s*\)/g, (m, lead, a) => take(m, lead, a, a));
  s = s.replace(/([\s+(])(\d+(?:\.\d+)?)?\s*H\+\s*\+\s*(\d+(?:\.\d+)?)?\s*§e/g, take);
  s = s.replace(/([\s+(])(\d+(?:\.\d+)?)?\s*§e\s*\+\s*(\d+(?:\.\d+)?)?\s*H\+(?=\s*(?:\+|$))/g, take);
  if (/§e/.test(s) || /(^|[\s+])\d*\s*H\+(?=\s*(?:\+|$))/.test(s)) {
    issues.push('H⁺ and e⁻ must come together as (H⁺ + e⁻): steps with only a proton or only an electron are not supported');
    s = s.replace(/\d*\s*§e/g, '§P').replace(/(^|[\s+])\d*\s*H\+(?=\s*(?:\+|$))/g, '$1§P');
  }
  const ads = new Map(), mols = new Map();
  let surface = false;
  for (const raw of s.split('+')) {
    let t = raw.trim().replace(/\((g|l|aq|ads|s)\)$/i, '').replace(/_\{?(g|l|aq)\}?$/i, '').trim();
    if (t === '§P') continue;
    if (!t) { issues.push('a “+” has nothing after it (charged species such as NH4⁺ or OH⁻ are not supported)'); continue; }
    let count = 1;
    const coef = /^(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)\s*(?=[A-Za-z*(])/.exec(t);
    if (coef) { const [a, b] = coef[1].split('/').map(Number); count = b ? a / b : a; t = t.slice(coef[0].length).trim(); }
    const star = t.includes('*');
    const formula = t.replace(/\*/g, '').replace(/[_{}^\s]/g, '').replace(/^-+/, '');
    if (star) surface = true;
    if (!formula) { if (!star) issues.push(`“${raw.trim()}” is not understood`); continue; }
    if (/[-]$|^\d|[^A-Za-z0-9()\-·]/.test(formula)) { issues.push(`“${raw.trim()}” is not a chemical formula (charged species such as OH⁻ are not supported)`); continue; }
    try { compOf(formula); } catch (err) { issues.push(err.message.replace(/\.$/, '')); continue; }
    const into = star ? ads : mols;
    into.set(formula, (into.get(formula) || 0) + count);
  }
  return { ads, mols, pairs, surface, issues };
}

function stateOf(ads) {
  const list = [...ads.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const key = list.map(([f, c]) => `${c}:${f}`).join('|');
  const comp = {};
  list.forEach(([f, c]) => addComp(comp, compOf(f), c));
  const label = list.length ? list.map(([f, c]) => `${coefText(c)}*${f}`).join(' + ') : '*';
  return { key, label, clean: !list.length, adsorbates: list.map(([formula, count]) => ({ formula, count })), comp };
}

/** Key of a state written as text ("*COOH", "*", "*CO + *OH"); null when it is not a surface state. */
export function stateKey(label) {
  const side = parseSide(clean(label));
  return side.issues.length || side.mols.size || side.pairs ? null : stateOf(side.ads).key;
}

/** File name of a state: slab, COOH, 2CO, CO-OH. Letters, digits and hyphens only. */
export function defaultTag(state) {
  if (state.clean) return 'slab';
  return state.adsorbates.map(a => `${a.count === 1 ? '' : String(a.count).replace(/[^0-9]/g, '')}${a.formula.replace(/[^A-Za-z0-9-]/g, '')}`).join('-');
}

const sideText = (st, mols, pairs) => [st.label, ...[...mols].map(([m, c]) => `${coefText(c)}${m}`), ...(pairs ? [`${pairs === 1 ? '' : pairs}(H+ + e-)`] : [])].join(' + ');

/**
 * Read the reaction.
 * @returns {{
 *   steps: {line, text, from, to, used:[{name,count}], made:[{name,count}], pairsIn, pairsOut, n}[],
 *   states: {key, label, clean, adsorbates, comp, tag}[], molecules: string[], needsH2: boolean,
 *   paths: {name, nodes:{state, step, label, sig}[]}[], direction: 'reduction'|'oxidation'|'mixed'|'none',
 *   issues: {line, text}[], ok: boolean }}
 */
export function parseReaction(text) {
  const steps = [], issues = [], states = new Map();
  const lines = clean(text).split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) return;
    const no = i + 1;
    // e- becomes one token first, so that its minus sign is not taken for part of the arrow
    const tok = line.replace(/(^|[\s+(\d])e-(?!>)/g, '$1§e').replace(/(^|[\s+(\d])e(?=\s*(?:$|[+)]|<?[-=]+>|[→⟶⇒⇌↔]))/g, '$1§e');
    const sides = tok.split(/\s*(?:<[-=]+>|[-=]+>|[→⟶⇒⇌↔]|=)\s*/);
    if (sides.length !== 2 || !sides[0].trim() || !sides[1].trim()) { issues.push({ line: no, text: `Line ${no}: write one step as “left -> right”, for example “* + CO2 + H+ + e- -> *COOH”.` }); return; }
    const L = parseSide(sides[0]), R = parseSide(sides[1]);
    [...L.issues, ...R.issues].forEach(t => issues.push({ line: no, text: `Line ${no}: ${t}.` }));
    if (!L.surface && !R.surface) issues.push({ line: no, text: `Line ${no}: no surface (*) on either side. Mark adsorbed species with *, and the free site with a lone *.` });
    const from = stateOf(L.ads), to = stateOf(R.ads);
    for (const s of [from, to]) if (!states.has(s.key)) states.set(s.key, s);
    // Atoms: everything on the left must be on the right; a pair counts as one H
    const left = addComp({}, from.comp), right = addComp({}, to.comp);
    L.mols.forEach((c, m) => addComp(left, compOf(m), c)); R.mols.forEach((c, m) => addComp(right, compOf(m), c));
    if (L.pairs) addComp(left, { H: 1 }, L.pairs);
    if (R.pairs) addComp(right, { H: 1 }, R.pairs);
    const diff = trimComp(addComp(addComp({}, left), right, -1));
    if (Object.keys(diff).length) issues.push({ line: no, text: `Line ${no} is not balanced: the left side has ${formatComp(trimComp(left))}, the right side has ${formatComp(trimComp(right))}.` });
    const list = m => [...m.entries()].map(([name, count]) => ({ name, count }));
    steps.push({ line: no, text: `${sideText(from, L.mols, L.pairs)} -> ${sideText(to, R.mols, R.pairs)}`, from: from.key, to: to.key, used: list(L.mols), made: list(R.mols), pairsIn: L.pairs, pairsOut: R.pairs, n: L.pairs - R.pairs });
  });

  // File names, unique without regard to case
  const taken = new Set();
  const stateList = [...states.values()].sort((a, b) => (a.clean ? -1 : b.clean ? 1 : 0));
  stateList.forEach(s => {
    let tag = defaultTag(s) || 'state', k = 2;
    const base = tag;
    while (taken.has(tag.toLowerCase())) tag = `${base}${k++}`;
    taken.add(tag.toLowerCase()); s.tag = tag;
  });

  const molecules = new Set();
  steps.forEach(s => [...s.used, ...s.made].forEach(m => molecules.add(m.name)));
  const needsH2 = steps.some(s => s.n !== 0 || s.pairsIn || s.pairsOut);
  if (needsH2) molecules.add('H2');
  const up = steps.filter(s => s.n > 0).length, down = steps.filter(s => s.n < 0).length;
  const direction = up && down ? 'mixed' : up ? 'reduction' : down ? 'oxidation' : 'none';

  const paths = steps.length ? findPaths(steps, states, issues) : [];
  const fatal = issues.some(x => !x.soft);
  return { steps, states: stateList, molecules: [...molecules].sort((a, b) => (a === 'H2' ? -1 : b === 'H2' ? 1 : a.localeCompare(b))), needsH2, paths, direction, issues, ok: steps.length > 0 && !fatal };
}

const MAX_PATHS = 60;

/** Every route from the first state: follow the steps until a state repeats or nothing continues. */
function findPaths(steps, states, issues) {
  const start = steps[0].from, out = [], used = new Set();
  const sigOf = inv => [...inv.entries()].filter(([, v]) => Math.abs(v) > 1e-9).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => `${k}:${v}`).join(',');
  const walk = (nodes, seen, inv) => {
    if (out.length >= MAX_PATHS) return;
    const here = nodes[nodes.length - 1].state;
    const next = steps.map((s, i) => ({ s, i })).filter(({ s }) => s.from === here);
    if (!next.length) { out.push(nodes); return; }
    for (const { s, i } of next) {
      used.add(i);
      const inv2 = new Map(inv);
      s.made.forEach(m => inv2.set(m.name, (inv2.get(m.name) || 0) + m.count));
      s.used.forEach(m => inv2.set(m.name, (inv2.get(m.name) || 0) - m.count));
      inv2.set('§pairs', (inv2.get('§pairs') || 0) + s.n);
      const node = { state: s.to, step: i, sig: `${s.to}@${sigOf(inv2)}` };
      if (seen.has(s.to)) out.push([...nodes, node]);            // the cycle closes: the path ends here
      else walk([...nodes, node], new Set([...seen, s.to]), inv2);
    }
  };
  walk([{ state: start, step: -1, sig: `${start}@` }], new Set([start]), new Map());
  if (out.length >= MAX_PATHS) issues.push({ line: 0, text: `More than ${MAX_PATHS} routes: only the first ${MAX_PATHS} are used. Split the reaction into smaller parts.`, soft: true });
  steps.forEach((s, i) => { if (!used.has(i)) issues.push({ line: s.line, text: `Line ${s.line} is never reached: no earlier step ends in ${states.get(s.from).label}. The first line sets where the reaction starts.`, soft: true }); });

  // Names of the states along a path: the clean surface is shown with the molecules beside it
  const molText = list => list.map(m => `${coefText(m.count)}${m.name}`);
  const paths = out.map(nodes => ({
    nodes: nodes.map((n, k) => {
      const st = states.get(n.state);
      let label = st.label;
      if (st.clean) {
        const extra = k === 0 ? molText(steps[nodes[1]?.step]?.used || []) : molText(steps[n.step].made);
        if (extra.length) label = `* + ${extra.join(' + ')}`;
      }
      return { ...n, label };
    }),
  }));
  // A path is named after the first state that sets it apart
  const names = new Set();
  paths.forEach((p, i) => {
    let name = 'main';
    if (paths.length > 1) {
      const own = p.nodes.find(n => !paths.every(q => q.nodes.some(m => m.state === n.state)));
      name = own ? `via ${states.get(own.state).label}` : `path ${i + 1}`;
    }
    let k = 2; const base = name;
    while (names.has(name)) name = `${base} (${k++})`;
    names.add(name); p.name = name;
  });
  return paths;
}

// ── Free energies ────────────────────────────────────────────────────────────

/** Empty batch for a reaction; `old` keeps what the user already typed where it still applies. */
export function makeBatch(reactionText, old = null) {
  const parsed = parseReaction(reactionText);
  const batch = { version: BATCH_VERSION, reaction: reactionText, molecules: {}, states: {}, catalysts: [], vaspEnergy: old?.vaspEnergy || 'sigma0', ueq: old?.ueq ?? 'auto' };
  parsed.molecules.forEach(m => { batch.molecules[m] = { ...(old?.molecules?.[m] || {}) }; });
  const tags = new Set();
  parsed.states.forEach(s => {
    const prev = old?.states?.[s.key];
    let tag = prev?.tag && !tags.has(prev.tag.toLowerCase()) ? prev.tag : s.tag, k = 2;
    const base = tag;
    while (tags.has(tag.toLowerCase())) tag = `${base}${k++}`;
    tags.add(tag.toLowerCase());
    batch.states[s.key] = { tag, corr: prev?.corr ?? '' };
  });
  batch.catalysts = (old?.catalysts || []).map(c => ({ name: c.name, E: Object.fromEntries(parsed.states.map(s => [s.key, c.E?.[s.key] ?? null])), src: Object.fromEntries(parsed.states.filter(s => c.src?.[s.key]).map(s => [s.key, c.src[s.key]])) }));
  return { parsed, batch };
}

const molG = (batch, name) => { const m = batch.molecules?.[name], E = num(m?.E); return E === null ? null : E + (num(m?.corr) || 0); };

/** What is still missing before anything can be computed for every catalyst. */
export function missingInputs(parsed, batch) {
  const out = [];
  parsed.molecules.forEach(m => { if (molG(batch, m) === null) out.push(`Energy of ${m}`); });
  return out;
}

/**
 * Overall free energy of each path from the molecules alone (the surface cancels when a path ends
 * where it started), and the equilibrium potential that follows from it.
 */
export function pathThermo(parsed, batch) {
  return parsed.paths.map(p => {
    const first = p.nodes[0].state, last = p.nodes[p.nodes.length - 1].state;
    let dG = 0, n = 0, complete = true;
    p.nodes.slice(1).forEach(node => {
      const s = parsed.steps[node.step];
      n += s.n;
      const term = stepMolecules(parsed, batch, s);
      if (term === null) complete = false; else dG += term;
    });
    const closed = first === last;
    return { name: p.name, closed, electrons: n, dG: closed && complete ? dG : null, ueq: closed && complete && n ? -dG / n : null };
  });
}

/** Molecule and pair terms of one step (everything except the two surface energies). */
function stepMolecules(parsed, batch, s) {
  let v = 0;
  for (const m of s.made) { const g = molG(batch, m.name); if (g === null) return null; v += m.count * g; }
  for (const m of s.used) { const g = molG(batch, m.name); if (g === null) return null; v -= m.count * g; }
  if (s.n) { const h2 = molG(batch, 'H2'); if (h2 === null) return null; v -= s.n * h2 / 2; }
  return v;
}

/**
 * Free energies of one catalyst.
 * @returns {{ name, stepDG:(number|null)[], missing:string[], best:number|null,
 *   paths:{ name, levels:(number|null)[], complete, direction, UL, eta, ueq, dGmax, pds:number|null, chemMax:number|null }[] }}
 */
export function computeCatalyst(parsed, batch, cat, thermo = pathThermo(parsed, batch)) {
  const G = key => { const E = num(cat.E?.[key]); return E === null ? null : E + (num(batch.states?.[key]?.corr) || 0); };
  const missing = [];
  parsed.states.forEach(s => { if (G(s.key) === null) missing.push(batch.states[s.key]?.tag || s.label); });
  const stepDG = parsed.steps.map(s => {
    const a = G(s.from), b = G(s.to), mol = stepMolecules(parsed, batch, s);
    return a === null || b === null || mol === null ? null : b - a + mol;
  });
  const paths = parsed.paths.map((p, pi) => {
    const levels = [0], ns = [];
    let complete = true;
    p.nodes.slice(1).forEach(node => {
      const d = stepDG[node.step], prev = levels[levels.length - 1];
      if (d === null || prev === null) { complete = false; levels.push(null); } else levels.push(prev + d);
      ns.push(parsed.steps[node.step].n);
    });
    const up = ns.some(n => n > 0), down = ns.some(n => n < 0);
    const direction = up && down ? 'mixed' : up ? 'reduction' : down ? 'oxidation' : 'none';
    const res = { name: p.name, levels, complete, direction, UL: null, eta: null, ueq: null, dGmax: null, pds: null, chemMax: null };
    const typed = num(batch.ueq);
    res.ueq = batch.ueq === 'auto' || typed === null ? thermo[pi]?.ueq ?? null : typed;
    if (!complete) return res;
    const chem = ns.map((n, i) => ({ n, i, d: levels[i + 1] - levels[i] })).filter(x => x.n === 0);
    if (chem.length) res.chemMax = chem.reduce((m, x) => (x.d > m.d ? x : m)).i;
    if (direction === 'mixed' || direction === 'none') return res;
    // The benchmarked routine of the diagram does the electrochemistry
    const rows = levels.map((energy, i) => ({ branch: i + 1, subBranch: 'p', energy }));
    const a = analysePath(rows, rows, { direction, ueq: res.ueq, electrons: Object.fromEntries(ns.map((n, i) => [i + 2, Math.abs(n)])) });
    if (a.pds) { res.pds = a.pds.from.branch - 1; res.dGmax = a.dGmax; res.UL = a.UL; res.eta = a.eta; }
    return res;
  });
  // Most favourable path: the limiting potential closest to equilibrium
  let best = null;
  paths.forEach((p, i) => {
    if (p.UL === null) return;
    const better = best === null || (p.direction === 'oxidation' ? p.UL < paths[best].UL : p.UL > paths[best].UL);
    if (better) best = i;
  });
  return { name: cat.name, stepDG, missing, paths, best };
}

/** Rows for the diagram of one catalyst. */
export function diagramFor(parsed, result) {
  const main = result.best ?? 0, mp = parsed.paths[main];
  const usable = parsed.paths.map((p, i) => ({ p, i, r: result.paths[i] })).filter(x => x.r.complete);
  if (!usable.length) return null;
  const ns = p => p.nodes.slice(1).map(n => Math.abs(parsed.steps[n.step].n));
  // A branch that leaves the main path and comes back to it is drawn as its own states only
  const rejoin = usable.every(({ p, i }) => {
    if (i === main) return true;
    if (p.nodes.length !== mp.nodes.length) return false;
    const diff = p.nodes.map((n, k) => n.sig !== mp.nodes[k].sig);
    const first = diff.indexOf(true), last = diff.lastIndexOf(true);
    if (first < 1 || last === p.nodes.length - 1) return false;
    const a = ns(p), b = ns(mp);
    return a.every((v, k) => v === b[k]);
  }) && usable.some(x => x.i === main);
  const rows = [];
  usable.forEach(({ p, i, r }) => {
    p.nodes.forEach((n, k) => {
      if (rejoin && i !== main && n.sig === mp.nodes[k].sig) return;
      rows.push({ branch: k + 1, subBranch: p.name, energy: Math.round(r.levels[k] * 1e6) / 1e6, label: n.label, electrons: k ? Math.abs(parsed.steps[n.step].n) : 0 });
    });
  });
  const mainName = usable.some(x => x.i === main) ? mp.name : usable[0].p.name;
  const mr = result.paths[parsed.paths.findIndex(p => p.name === mainName)];
  const differ = !rejoin && usable.some(({ p }) => { const a = ns(p), b = ns(parsed.paths.find(q => q.name === mainName)); return a.some((v, k) => b[k] !== undefined && v !== b[k]); });
  return {
    rows, continuity: rejoin, mainBranch: mainName, direction: mr.direction === 'mixed' ? 'none' : mr.direction, ueq: mr.ueq,
    note: differ ? 'The paths transfer different numbers of H⁺/e⁻ at the same position: the Reaction tab of the diagram follows the main path. The batch table has the right value for every path.' : '',
  };
}

/** Rows for one diagram that compares catalysts along one path. */
export function compareRows(parsed, results, pathIndex) {
  const p = parsed.paths[pathIndex], rows = [];
  results.forEach(r => {
    const pr = r.paths[pathIndex];
    if (!pr?.complete) return;
    p.nodes.forEach((n, k) => rows.push({ branch: k + 1, subBranch: r.name, energy: Math.round(pr.levels[k] * 1e6) / 1e6, label: n.label, electrons: k ? Math.abs(parsed.steps[n.step].n) : 0 }));
  });
  const first = results.find(r => r.paths[pathIndex]?.complete)?.paths[pathIndex];
  return { rows, continuity: false, mainBranch: rows[0]?.subBranch ?? null, direction: first ? (first.direction === 'mixed' ? 'none' : first.direction) : 'none', ueq: first?.ueq ?? null, note: '' };
}

// ── File names ───────────────────────────────────────────────────────────────

const GENERIC = /^(outcar|oszicar|vasprun|pw|pwscf|scf|relax|vc-?relax|output|out|espresso|stdout|log|run|job|vasp|qe)$/i;
const GAS_DIR = /^(gas|gases|gas[_-]?phase|mol|mols|molecule|molecules|free|references?|refs?)$/i;

/** Name without folders, extension and OUTCAR mark: "Cu111_COOH_OUTCAR" → "Cu111_COOH". Empty for names such as OUTCAR or pw.out. */
export function fileStem(base) {
  let s = String(base).trim();
  s = s.replace(/\.(out|pwo|log|txt|xml|dat|outcar|oszicar)$/i, '');
  s = s.replace(/[_.-]?(OUTCAR|OSZICAR|vasprun)$/i, '').replace(/^(OUTCAR|OSZICAR|vasprun)[_.-]/i, '');
  return GENERIC.test(s) ? '' : s;
}

/**
 * Sort file paths into states of catalysts and free molecules.
 * Understood:  cat_state.out · cat_state.txt · cat_state_OUTCAR · cat/state.out · cat/state/OUTCAR · cat_state/OUTCAR
 *              H2O.out · gas_H2O.out · gas/H2O.out · H2O/OUTCAR
 * @param paths     file names, with folders when a folder was dropped ("run/Cu111/COOH.out")
 * @param tags      [{ key, tag }] file name of every state
 * @param molecules names of the free molecules
 * @returns [{ path, kind:'state'|'molecule'|'unmatched', catalyst?, key?, molecule?, why? }]
 */
export function matchFiles(paths, tags, molecules) {
  const split = paths.map(p => String(p).replace(/\\/g, '/').split('/').filter(Boolean));
  // A folder that holds everything is not part of any name
  let common = 0;
  while (split.length > 1 && split.every(s => s.length > common + 1 && s[common] === split[0][common])) common++;
  const tagList = [...tags].sort((a, b) => b.tag.length - a.tag.length);
  const slabTag = tags.find(t => t.key === '')?.tag?.toLowerCase();
  const findTag = t => tagList.find(x => x.tag === t) || tagList.find(x => x.tag.toLowerCase() === t.toLowerCase());
  const findMol = t => molecules.find(m => m === t) ?? (molecules.filter(m => m.toLowerCase() === t.toLowerCase()).length === 1 ? molecules.find(m => m.toLowerCase() === t.toLowerCase()) : undefined);
  const suffix = t => {
    for (const pass of [x => x, x => x.toLowerCase()]) for (const x of tagList) {
      const end = `_${pass(x.tag)}`, s = pass(t);
      if (s.length > end.length && s.endsWith(end)) return { key: x.key, catalyst: t.slice(0, t.length - end.length) };
    }
    return null;
  };
  // Folders that hold a clean-surface file are catalyst folders: a file called CO there is *CO, not the CO molecule
  const catalystDirs = new Set();
  split.forEach(s => {
    const stem = fileStem(s[s.length - 1]);
    if (!slabTag) return;
    if (stem && stem.toLowerCase() === slabTag) catalystDirs.add(s.slice(0, -1).join('/'));
    if (!stem && s.length > 1 && s[s.length - 2].toLowerCase() === slabTag) catalystDirs.add(s.slice(0, -2).join('/'));
  });

  return split.map((parts, i) => {
    const path = paths[i], rel = parts.slice(common), dirs = rel.slice(0, -1);
    const stem = fileStem(rel[rel.length - 1]), parent = dirs[dirs.length - 1], grand = dirs[dirs.length - 2];
    const dirKey = parts.slice(0, -1).join('/');
    const outer = common ? parts[common - 1] : undefined;      // the dropped folder itself
    const state = (key, catalyst) => ({ path, kind: 'state', key, catalyst });
    const mol = molecule => ({ path, kind: 'molecule', molecule });
    if (stem) {
      const pre = /^(?:gas|mol|molecule|free)[_-](.+)$/i.exec(stem);
      if (pre && findMol(pre[1]) !== undefined) return mol(findMol(pre[1]));
      if (parent && GAS_DIR.test(parent) && findMol(stem) !== undefined) return mol(findMol(stem));
      const tag = findTag(stem), m = findMol(stem);
      if (tag && (catalystDirs.has(dirKey) || m === undefined)) {
        const catalyst = parent ?? outer;
        if (catalyst && !GAS_DIR.test(catalyst)) return state(tag.key, catalyst);
        if (m === undefined) return { path, kind: 'unmatched', why: `this is the state “${tag.tag}”, but the catalyst is not in the name: use catalyst_${tag.tag}` };
      }
      if (m !== undefined) return mol(m);
      const s = suffix(stem);
      if (s) return state(s.key, s.catalyst);
      return { path, kind: 'unmatched', why: 'the name does not end in _state and is not a molecule of this reaction' };
    }
    // OUTCAR, pw.out …: the folders carry the name
    if (!parent) return { path, kind: 'unmatched', why: 'the name says neither the catalyst nor the state' };
    const tag = findTag(parent), up = grand ?? (dirs.length === 1 ? outer : undefined), isMol = findMol(parent) !== undefined;
    if (tag && up && !GAS_DIR.test(up) && (!isMol || catalystDirs.has(parts.slice(0, -2).join('/')))) return state(tag.key, up);
    if (isMol) return mol(findMol(parent));
    const s = suffix(parent);
    if (s) return state(s.key, s.catalyst);
    return { path, kind: 'unmatched', why: 'the folder name does not end in _state and is not a molecule of this reaction' };
  });
}

/** The file names to use, as shown to the user. */
export function expectedNames(tags, { code = 'qe', catalyst = '<catalyst>' } = {}) {
  const end = code === 'vasp' ? '_OUTCAR' : '.out';
  return tags.map(t => `${catalyst}_${t.tag}${end}`);
}

// ── Reading energies ─────────────────────────────────────────────────────────

const lastMatch = (text, re) => { let m, last = null; const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`); while ((m = g.exec(text))) last = m; return last; };
const countAtoms = list => { const c = {}; list.forEach(el => { c[el] = (c[el] || 0) + 1; }); return c; };

/**
 * Final energy of a pw.x output, an OUTCAR, an OSZICAR (or VASP screen output) or a vasprun.xml.
 * @returns {{ code:'qe'|'vasp', kind, E:number (eV), energies?:{sigma0,free,noEntropy}, used?:string,
 *             converged:boolean|null, why:string, comp:object|null }}
 */
export function readEnergy(text, { vaspEnergy = 'sigma0' } = {}) {
  const t = String(text);
  // Quantum ESPRESSO pw.x
  if (/Program PWSCF|^!\s+total energy\s+=/m.test(t)) {
    const final = lastMatch(t, /^!\s+total energy\s+=\s+(-?\d+\.\d+)\s+Ry/m);
    if (!final) throw new Error('no final energy (“! total energy”): the SCF did not finish');
    const after = t.slice(final.index);
    let converged = true, why = '';
    const relax = /BFGS Geometry Optimization|Damped Dynamics|Entering Dynamics/i.test(t);
    if (/convergence NOT achieved/i.test(after)) { converged = false; why = 'a later SCF did not converge'; }
    else if (relax && !/bfgs converged in|End of BFGS Geometry Optimization|End of damped dynamics|Wentzcovitch Damped Dynamics: convergence achieved/i.test(t)) { converged = false; why = /maximum number of steps has been reached/i.test(t) ? 'the relaxation stopped at the step limit' : 'the relaxation did not finish'; }
    else if (!/JOB DONE/.test(t)) { converged = false; why = 'the run did not end (no JOB DONE)'; }
    const atoms = [];
    const table = /site n\.\s+atom\s+positions[^\n]*\n((?:\s+\d+\s+\S+\s+tau\([^\n]*\n)+)/.exec(t);
    if (table) table[1].split('\n').forEach(l => { const m = /^\s+\d+\s+([A-Z][a-z]?)/.exec(l); if (m) atoms.push(m[1]); });
    return { code: 'qe', kind: 'pw.x output', E: Number(final[1]) * RY_TO_EV, converged, why, comp: atoms.length ? countAtoms(atoms) : null };
  }
  // VASP
  let energies = null, kind = '', converged = null, why = '', comp = null;
  const outcar = lastMatch(t, /energy\s+without entropy\s*=\s*(-?\d+\.\d+)\s+energy\(sigma->0\)\s*=\s*(-?\d+\.\d+)/);
  if (outcar) {
    const free = lastMatch(t, /free\s+energy\s+TOTEN\s*=\s*(-?\d+\.\d+)\s*eV/);
    energies = { noEntropy: Number(outcar[1]), sigma0: Number(outcar[2]), free: free ? Number(free[1]) : null };
    kind = 'OUTCAR';
    const nsw = /NSW\s*=\s*(\d+)/.exec(t), ibrion = /IBRION\s*=\s*(-?\d+)/.exec(t);
    const moving = nsw && Number(nsw[1]) > 0 && (!ibrion || Number(ibrion[1]) >= 0);
    const ended = /General timing and accounting|Voluntary context switches/.test(t);
    if (moving && /reached required accuracy/.test(t)) converged = true;
    else if (moving) { converged = false; why = ended ? 'the relaxation stopped at the step limit (NSW)' : 'the run did not end'; }
    else if (!ended) { converged = false; why = 'the run did not end'; }
    else converged = true;
    const els = [...t.matchAll(/VRHFIN\s*=\s*([A-Z][a-z]?)\s*:/g)].map(m => m[1]);
    const ions = /ions per type\s*=\s*([\d\s]+)/.exec(t)?.[1].trim().split(/\s+/).map(Number);
    if (els.length && ions && els.length === ions.length) { comp = {}; els.forEach((el, i) => { comp[el] = (comp[el] || 0) + ions[i]; }); }
  } else if (/<i name="e_0_energy">/.test(t)) {
    const g = name => { const m = lastMatch(t, new RegExp(`<i name="${name}">\\s*(-?\\d+\\.\\d+(?:[Ee][-+]?\\d+)?)`)); return m ? Number(m[1]) : null; };
    energies = { sigma0: g('e_0_energy'), free: g('e_fr_energy'), noEntropy: g('e_wo_entrp') };
    kind = 'vasprun.xml';
    const els = [...t.matchAll(/<rc><c>\s*([A-Z][a-z]?)\s*<\/c><c>\s*\d+\s*<\/c><\/rc>/g)].map(m => m[1]);
    if (els.length) comp = countAtoms(els);
  } else {
    const osz = lastMatch(t, /^\s*\d+\s+F=\s*([-+]?\.?\d[\d.]*(?:[Ee][-+]?\d+)?)\s+E0=\s*([-+]?\.?\d[\d.]*(?:[Ee][-+]?\d+)?)/m);
    if (osz) {
      energies = { free: Number(osz[1]), sigma0: Number(osz[2]), noEntropy: null };
      kind = 'OSZICAR';
      if (/reached required accuracy/.test(t)) converged = true;
      else why = 'this file does not say whether the run converged';
    }
  }
  if (!energies) throw new Error('no energy found: this is not a pw.x output, OUTCAR, OSZICAR or vasprun.xml');
  let used = vaspEnergy;
  if (energies[used] === null || energies[used] === undefined || !Number.isFinite(energies[used])) used = 'sigma0';
  if (!Number.isFinite(energies[used])) throw new Error('the energy in this file could not be read');
  return { code: 'vasp', kind, E: energies[used], energies, used, converged, why, comp };
}

/** Adsorbed atoms found in a file: its atoms minus the clean surface's. Null when that makes no sense. */
export function adsorbedInFile(comp, slabComp) {
  if (!comp || !slabComp) return null;
  const out = {};
  for (const el of new Set([...Object.keys(comp), ...Object.keys(slabComp)])) {
    const d = (comp[el] || 0) - (slabComp[el] || 0);
    if (d < 0) return false;
    if (d) out[el] = d;
  }
  return out;
}

/**
 * Put matched and read files into the batch.
 * @param files [{ path, text }] (or { path, read } already read)
 * @returns {{ added, replaced, molecules, problems:[{path, text}], unmatched:[{path, why}] }}
 */
export function addFiles(parsed, batch, files) {
  const tags = parsed.states.map(s => ({ key: s.key, tag: batch.states[s.key]?.tag || s.tag }));
  const matched = matchFiles(files.map(f => f.path), tags, parsed.molecules);
  const report = { added: 0, replaced: 0, molecules: 0, problems: [], unmatched: [] };
  const seen = new Set();
  matched.forEach((m, i) => {
    if (m.kind === 'unmatched') { report.unmatched.push({ path: m.path, why: m.why }); return; }
    let r;
    if (files[i].error) { report.problems.push({ path: m.path, text: files[i].error }); return; }
    try { r = files[i].read || readEnergy(files[i].text, { vaspEnergy: batch.vaspEnergy }); }
    catch (err) { report.problems.push({ path: m.path, text: err.message }); return; }
    const src = { file: m.path, code: r.code, kind: r.kind, converged: r.converged, why: r.why, comp: r.comp, ...(r.energies ? { energies: r.energies } : {}) };
    const E = Math.round(r.E * 1e8) / 1e8;
    if (m.kind === 'molecule') {
      const id = `mol|${m.molecule}`;
      if (seen.has(id)) { report.problems.push({ path: m.path, text: `a second file for ${m.molecule}: the first one is kept` }); return; }
      seen.add(id);
      batch.molecules[m.molecule] = { ...(batch.molecules[m.molecule] || {}), E, src };
      report.molecules++;
      return;
    }
    const id = `${m.catalyst}|${m.key}`;
    if (seen.has(id)) { report.problems.push({ path: m.path, text: `a second file for ${m.catalyst}, ${tags.find(t => t.key === m.key).tag}: the first one is kept` }); return; }
    seen.add(id);
    let cat = batch.catalysts.find(c => c.name === m.catalyst);
    if (!cat) { cat = { name: m.catalyst, E: {}, src: {} }; batch.catalysts.push(cat); }
    cat.src ||= {};
    if (num(cat.E[m.key]) !== null) report.replaced++; else report.added++;
    cat.E[m.key] = E; cat.src[m.key] = src;
  });
  return report;
}

/** Use another VASP energy for everything read from VASP files. */
export function applyVaspEnergy(batch, choice) {
  batch.vaspEnergy = choice;
  const pick = src => (src?.energies && Number.isFinite(src.energies[choice]) ? src.energies[choice] : src?.energies ? src.energies.sigma0 : null);
  batch.catalysts.forEach(c => Object.entries(c.src || {}).forEach(([k, src]) => { const v = pick(src); if (v !== null && Number.isFinite(v)) c.E[k] = v; }));
  Object.values(batch.molecules).forEach(m => { const v = pick(m.src); if (v !== null && Number.isFinite(v)) m.E = v; });
}

/** Things to look at before trusting the numbers: unconverged runs, mixed codes, files with the wrong atoms. */
export function checkBatch(parsed, batch) {
  const out = [];
  const codes = new Set();
  Object.values(batch.molecules).forEach(m => { if (m.src?.code && num(m.E) !== null) codes.add(m.src.code); });
  batch.catalysts.forEach(c => Object.values(c.src || {}).forEach(s => { if (s?.code) codes.add(s.code); }));
  if (codes.size > 1) out.push({ level: 'error', text: 'Quantum ESPRESSO and VASP files are mixed. Total energies of different codes cannot be combined: use one code for every surface and molecule.' });
  let bad = 0, wrong = 0;
  const cells = {};
  batch.catalysts.forEach(c => {
    const slab = c.src?.['']?.comp;
    parsed.states.forEach(s => {
      const src = c.src?.[s.key]; if (!src) return;
      const id = `${c.name}|${s.key}`;
      if (src.converged === false) { bad++; cells[id] = { level: 'warn', text: src.why || 'not converged' }; }
      if (!s.clean && src.comp && slab) {
        const got = adsorbedInFile(src.comp, slab), want = formatComp(trimComp(s.comp));
        const have = got === false ? 'fewer atoms than the clean surface' : formatComp(got);
        if (have !== want) { wrong++; cells[id] = { level: 'error', text: `the file has ${have} more than the clean surface, but ${s.label} needs ${want}` }; }
      }
    });
  });
  if (wrong) out.push({ level: 'error', text: `${wrong} file${wrong > 1 ? 's do' : ' does'} not hold the atoms of the state in the name (marked red in the table). Check the file names.` });
  if (bad) out.push({ level: 'warn', text: `${bad} calculation${bad > 1 ? 's' : ''} did not converge or did not finish (marked in the table). Their energies are used as they are.` });
  Object.entries(batch.molecules).forEach(([m, r]) => { if (r.src?.converged === false && num(r.E) !== null) out.push({ level: 'warn', text: `${m}: ${r.src.why || 'not converged'}.` }); });
  return { messages: out, cells };
}

// ── Master file ──────────────────────────────────────────────────────────────

/** The tables of the master file: { Reaction, States, Molecules, Energies, Settings } as arrays of rows. */
export function batchTables(parsed, batch) {
  const tagOf = s => batch.states[s.key]?.tag || s.tag;
  const flags = c => parsed.states.filter(s => c.src?.[s.key]?.converged === false).map(s => `${tagOf(s)}: ${c.src[s.key].why || 'not converged'}`).join('; ');
  return {
    Reaction: [['Reaction step'], ...parsed.steps.map(s => [s.text])],
    States: [['State', 'File name', 'Correction (eV)'], ...parsed.states.map(s => [s.label, tagOf(s), num(batch.states[s.key]?.corr) ?? ''])],
    Molecules: [['Molecule', 'E (eV)', 'Correction (eV)', 'Source'], ...parsed.molecules.map(m => { const r = batch.molecules[m] || {}; return [m, num(r.E) ?? '', num(r.corr) ?? '', r.src?.file || (num(r.E) !== null ? 'typed' : '')]; })],
    Energies: [['Catalyst', ...parsed.states.map(tagOf), 'Note'], ...batch.catalysts.map(c => [c.name, ...parsed.states.map(s => num(c.E?.[s.key]) ?? ''), flags(c)])],
    Settings: [['Setting', 'Value'], ['format', BATCH_FORMAT], ['version', BATCH_VERSION], ['energies', 'eV: total energies E; G = E + correction (ZPE + ∫Cp dT − TS)'], ['vasp_energy', batch.vaspEnergy || 'sigma0'], ['ueq', batch.ueq === 'auto' || num(batch.ueq) === null ? 'auto' : num(batch.ueq)]],
  };
}

const csvCell = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/** One CSV: the reaction, states, molecules and settings on lines starting with #, then the energy table. */
export function batchToCsv(parsed, batch) {
  const T = batchTables(parsed, batch), lines = [];
  lines.push([`#${BATCH_FORMAT}`, BATCH_VERSION]);
  T.Reaction.slice(1).forEach(r => lines.push(['#reaction', r[0]]));
  lines.push(['#state', ...T.States[0]]);
  T.States.slice(1).forEach(r => lines.push(['#state', ...r]));
  lines.push(['#molecule', ...T.Molecules[0]]);
  T.Molecules.slice(1).forEach(r => lines.push(['#molecule', ...r]));
  T.Settings.slice(4).forEach(r => lines.push(['#setting', ...r]));
  T.Energies.forEach(r => lines.push(r));
  return `${lines.map(r => r.map(csvCell).join(',')).join('\n')}\n`;
}

function csvRows(text) {
  const rows = []; let row = [], cur = '', q = false;
  const t = String(text).replace(/^\uFEFF/, '');
  const sep = (t.split(/\r?\n/).find(l => l.trim()) || '').includes('\t') ? '\t' : /;/.test(t.split(/\r?\n/)[0]) && !/,/.test(t.split(/\r?\n/)[0]) ? ';' : ',';
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c !== ''));
}

/** Build the batch from the five tables (missing tables are allowed except Reaction and Energies). */
export function batchFromTables(T) {
  const body = (rows, head) => (rows || []).filter(r => !head.test(String(r[0] ?? '').trim()));
  const stepsText = body(T.Reaction, /^reaction steps?$/i).map(r => r[0]).filter(Boolean).join('\n');
  if (!stepsText) throw new Error('This file has no reaction steps.');
  const { parsed, batch } = makeBatch(stepsText);
  if (!parsed.steps.length) throw new Error('The reaction steps in this file could not be read.');
  const keyOf = label => { const key = stateKey(label); return parsed.states.some(s => s.key === key) ? key : undefined; };
  body(T.States, /^state$/i).forEach(r => {
    const key = keyOf(String(r[0] ?? '')); if (key === undefined || key === null || !batch.states[key]) return;
    const tag = String(r[1] ?? '').trim().replace(/[^A-Za-z0-9.-]/g, '');
    if (tag) batch.states[key].tag = tag;
    batch.states[key].corr = num(r[2]) ?? '';
  });
  body(T.Molecules, /^molecule$/i).forEach(r => {
    const name = String(r[0] ?? '').trim();
    const m = parsed.molecules.find(x => x === name) || parsed.molecules.find(x => x.toLowerCase() === name.toLowerCase());
    if (!m) return;
    batch.molecules[m] = { E: num(r[1]) ?? '', corr: num(r[2]) ?? '', ...(r[3] && r[3] !== 'typed' ? { src: { file: String(r[3]) } } : {}) };
  });
  body(T.Settings, /^setting$/i).forEach(r => {
    if (r[0] === 'vasp_energy' && VASP_ENERGIES.some(v => v.id === r[1])) batch.vaspEnergy = r[1];
    if (r[0] === 'ueq') batch.ueq = num(r[1]) ?? 'auto';
  });
  const E = T.Energies || [];
  if (E.length) {
    const head = E[0].map(h => String(h ?? '').trim());
    const tagKey = new Map(parsed.states.map(s => [batch.states[s.key].tag.toLowerCase(), s.key]));
    parsed.states.forEach(s => { if (!tagKey.has(s.label.toLowerCase())) tagKey.set(s.label.toLowerCase(), s.key); });
    const cols = head.map((h, i) => (i === 0 ? null : tagKey.has(h.toLowerCase()) ? tagKey.get(h.toLowerCase()) : null));
    const unknown = head.filter((h, i) => i > 0 && cols[i] === null && h && !/^note$/i.test(h));
    if (unknown.length) throw new Error(`The energy table has columns that are not states of the reaction: ${unknown.join(', ')}.`);
    const names = new Set();
    E.slice(1).forEach(r => {
      const name = String(r[0] ?? '').trim(); if (!name) return;
      if (names.has(name)) throw new Error(`The catalyst “${name}” appears twice in the energy table.`);
      names.add(name);
      const cat = { name, E: Object.fromEntries(parsed.states.map(s => [s.key, null])), src: {} };
      cols.forEach((key, i) => { if (key !== null) cat.E[key] = num(r[i]); });
      batch.catalysts.push(cat);
    });
  }
  return { parsed, batch };
}

/** Read a master CSV written by batchToCsv (also after editing in a spreadsheet). */
export function batchFromCsv(text) {
  const rows = csvRows(text);
  if (!rows.length || !rows[0][0].startsWith(`#${BATCH_FORMAT}`)) throw new Error('This is not a free-energy batch file: the first line should start with “#PadarthKhoj free-energy batch”.');
  if (Number(rows[0][1]) > BATCH_VERSION) throw new Error('This file was written by a newer version of the tool.');
  const T = { Reaction: [['Reaction step']], States: [], Molecules: [], Settings: [['Setting', 'Value']], Energies: [] };
  rows.slice(1).forEach(r => {
    const tag = r[0].toLowerCase();
    if (tag === '#reaction') T.Reaction.push([r.slice(1).filter(Boolean).join(', ')]);
    else if (tag === '#state') T.States.push(r.slice(1));
    else if (tag === '#molecule') T.Molecules.push(r.slice(1));
    else if (tag === '#setting') T.Settings.push(r.slice(1));
    else if (!r[0].startsWith('#')) T.Energies.push(r);
  });
  return batchFromTables(T);
}

/** Results as a table: one row per catalyst, ΔG of every step, then U_L and the limiting step of every path. */
export function resultsTable(parsed, results) {
  const sig = v => (v === null || v === undefined || !Number.isFinite(v) ? '' : Math.round(v * 1e6) / 1e6);
  const stepName = (p, k) => `${p.nodes[k].label} -> ${p.nodes[k + 1].label}`;
  const head = ['Catalyst', ...parsed.steps.map((s, i) => `dG step ${i + 1} (eV): ${s.text}`), 'Best path'];
  parsed.paths.forEach(p => head.push(`U_L (V vs RHE): ${p.name}`, `Limiting step: ${p.name}`, `dG of limiting step per electron (eV): ${p.name}`, `Overpotential (V): ${p.name}`));
  head.push('Missing');
  const rows = results.map(r => {
    const row = [r.name, ...r.stepDG.map(sig), r.best === null ? '' : parsed.paths[r.best].name];
    r.paths.forEach((p, i) => row.push(sig(p.UL), p.pds === null ? '' : stepName(parsed.paths[i], p.pds), sig(p.dGmax), sig(p.eta)));
    row.push(r.missing.join(' '));
    return row;
  });
  return [head, ...rows];
}

export const tableToCsv = rows => `${rows.map(r => r.map(csvCell).join(',')).join('\n')}\n`;

// ── Excel (a plain .xlsx written and read without a spreadsheet library) ─────

const xmlEsc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlUn = v => String(v).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
const colName = i => { let s = ''; for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

function sheetXml(rows) {
  const widths = []; rows.forEach(r => r.forEach((v, j) => { widths[j] = Math.min(60, Math.max(widths[j] || 8, String(v ?? '').length + 2)); }));
  const cell = (v, i, j) => { const ref = `${colName(j)}${i + 1}`; return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : v === '' || v === null || v === undefined ? '' : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`; };
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, j) => cell(v, i, j)).join('')}</row>`).join('')}</sheetData></worksheet>`;
}

/** Workbook as a zip object (JSZip instance is passed in so that this file has no hard dependency). */
export function buildWorkbook(JSZip, sheets) {
  const names = Object.keys(sheets), zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  zip.folder('_rels').file('.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.folder('xl').file('workbook.xml', `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  zip.folder('xl').folder('_rels').file('workbook.xml.rels', `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`);
  names.forEach((n, i) => zip.folder('xl').folder('worksheets').file(`sheet${i + 1}.xml`, sheetXml(sheets[n])));
  return zip;
}

/** Sheets of a workbook as { name: rows }. Reads files written here and files saved again by Excel or LibreOffice. */
export async function readWorkbook(JSZip, data) {
  const zip = await JSZip.loadAsync(data);
  const get = async p => (zip.file(p) ? zip.file(p).async('string') : null);
  const shared = [];
  const sst = await get('xl/sharedStrings.xml');
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => xmlUn(x[1])).join(''));
  const wb = await get('xl/workbook.xml'), rels = await get('xl/_rels/workbook.xml.rels');
  if (!wb || !rels) throw new Error('This is not an Excel workbook.');
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="([^"]+)"/.exec(m[0])?.[1]]));
  const out = {};
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = xmlUn(/name="([^"]*)"/.exec(m[0])?.[1] ?? ''), rid = /r:id="([^"]+)"/.exec(m[0])?.[1];
    let path = target.get(rid); if (!path) continue;
    path = path.startsWith('/') ? path.slice(1) : `xl/${path}`;
    const xml = await get(path); if (!xml) continue;
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /r="([A-Z]+)\d+"/.exec(cm[1])?.[1], type = /t="([^"]+)"/.exec(cm[1])?.[1], body = cm[2] || '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val = '';
        if (type === 's') val = shared[Number(v)] ?? '';
        else if (type === 'inlineStr') val = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => xmlUn(x[1])).join('');
        else if (type === 'str' || type === 'b' || type === 'e') val = xmlUn(v ?? '');
        else if (v !== undefined && v !== '') val = Number(v);
        const j = ref ? colIndex(ref) : row.length;
        while (row.length < j) row.push('');
        row[j] = typeof val === 'string' ? val.trim() : val;
      }
      if (row.some(c => c !== '')) rows.push(row);
    }
    out[name] = rows;
  }
  return out;
}

/** Master workbook: Reaction, States, Molecules, Energies, Settings and (when given) Results. */
export function batchToWorkbook(JSZip, parsed, batch, results = null) {
  const T = batchTables(parsed, batch);
  return buildWorkbook(JSZip, { Energies: T.Energies, Reaction: T.Reaction, States: T.States, Molecules: T.Molecules, Settings: T.Settings, ...(results ? { Results: resultsTable(parsed, results) } : {}) });
}

export async function batchFromWorkbook(JSZip, data) {
  const sheets = await readWorkbook(JSZip, data);
  if (!sheets.Reaction || !sheets.Energies) throw new Error('This workbook is not a free-energy batch file: it needs the sheets “Reaction” and “Energies”.');
  return batchFromTables(sheets);
}
