// ✦ Assistant — what the PDOS Analyzer lets the assistant change. Changes are made on the page's saved-state
// object (the same one undo and projects use) and put back with _restoreState, so the page redraws once and
// the change is one undo step.
import { summarizePdosRecords } from '../pdosAnalysis.js';
import { atomsWithin, formatAtomRanges } from '../pdosStructure.js';
import { SMOOTHING_METHODS } from '../dosAnalysis.js';

const SPIN = [
  { value: 'mirror', aliases: ['mirrored', 'mirror spin down', 'mirror the spins', 'up and down mirrored', 'down below zero'] },
  { value: 'both', aliases: ['up and down', 'both spins', 'separate'] },
  { value: 'up', aliases: ['spin up', 'up only', 'majority'] },
  { value: 'down', aliases: ['spin down', 'down only', 'minority'] },
  { value: 'sum', aliases: ['total', 'up+down', 'sum of spins', 'no spin', 'add up and down', 'up plus down', 'add the spins', 'sum the spins'] },
];

const ELEMENT_NAMES = { H: 'hydrogen', B: 'boron', C: 'carbon', N: 'nitrogen', O: 'oxygen', F: 'fluorine', Na: 'sodium', Mg: 'magnesium', Al: 'aluminium', Si: 'silicon', P: 'phosphorus', S: 'sulfur', Cl: 'chlorine', K: 'potassium', Ca: 'calcium', Ti: 'titanium', V: 'vanadium', Cr: 'chromium', Mn: 'manganese', Fe: 'iron', Co: 'cobalt', Ni: 'nickel', Cu: 'copper', Zn: 'zinc', Ga: 'gallium', Mo: 'molybdenum', Ru: 'ruthenium', Rh: 'rhodium', Pd: 'palladium', Ag: 'silver', Ir: 'iridium', Pt: 'platinum', Au: 'gold', Ce: 'cerium', W: 'tungsten', Se: 'selenium', Te: 'tellurium', Sn: 'tin', Pb: 'lead', Bi: 'bismuth', Sr: 'strontium', Ba: 'barium', La: 'lanthanum', Zr: 'zirconium', Nb: 'niobium' };
/** Element choices: the symbol, also found by its name ("iron" → Fe, "aluminum" too). */
const elementOptions = list => list.map(el => ({ value: el, aliases: [ELEMENT_NAMES[el], el === 'Al' ? 'aluminum' : null, el === 'S' ? 'sulphur' : null].filter(Boolean) }));

const META = {
  selectAll: ['Atoms', ['all', 'atoms', 'everything', 'select'], 'select all atoms'],
  selectElements: ['Atoms', ['element', 'elements', 'species', 'select', 'atoms'], 'only the Co atoms'],
  selectAtoms: ['Atoms', ['atoms', 'numbers', 'select', 'pick'], 'atoms 12-18'],
  selectNear: ['Atoms', ['near', 'within', 'distance', 'neighbours', 'around', 'radius', 'select'], 'all N within 3 Å of Fe'],
  curves: ['Curves', ['total', 'orbital', 'component', 'curves', 'plot'], 'show total and orbital curves'],
  orbitals: ['Curves', ['orbital', 'orbitals', 's', 'p', 'd', 'f'], 'only d orbitals'],
  spin: ['Display', ['spin', 'up', 'down', 'mirror', 'sum'], 'spin up and down'],
  smoothing: ['Display', ['smooth', 'smoothing', 'sigma', 'σ', 'broadening', 'gaussian', 'lorentzian'], 'Gaussian σ 0.2'],
  energyRange: ['Display', ['axes', 'axis', 'range', 'zoom', 'energy', 'limits'], 'energy −8 to 3 eV'],
  fullRange: ['Display', ['axes', 'axis', 'full', 'reset', 'zoom', 'range'], 'show the whole range'],
  integrationWindow: ['Analysis', ['integrate', 'integration', 'window', 'occupation'], 'integrate −5 to 0'],
  integrationOff: ['Analysis', ['integration', 'off'], 'integration off'],
};

export function pdosAssistantSpec(page) {
  if (!page.records?.length) return { actions: [], state: { note: 'No PDOS files loaded yet — drop QE projwfc.x files or a VASP DOSCAR first.' } };
  const summary = summarizePdosRecords(page.records), species = summary.species.filter(s => s && s !== 'Unknown');
  summary.orbitals = summary.orbitals.filter(Boolean);
  const atomCount = Math.max(...summary.atoms.map(a => a.atomNumber));
  const structure = page._visualReady?.() ? page.structure : null;
  const els = structure ? [...new Set(structure.atoms.map(a => a.el))] : species;
  const opt = p => ({ ...p, optional: true });
  const actions = [
    { id: 'selectAll', label: 'Select all atoms', params: [] },
    { id: 'selectElements', label: 'Select elements', help: 'all atoms of these elements', params: [{ name: 'elements', type: 'list', options: elementOptions(species) }] },
    { id: 'selectAtoms', label: 'Select atoms', help: 'atoms by number', params: [{ name: 'atoms', type: 'atoms', max: atomCount }] },
    { id: 'curves', label: 'Curves', help: 'which curves: total, per orbital (s, p, d), per component (px, dxy …)', params: [opt({ name: 'total', type: 'boolean' }), opt({ name: 'orbital', type: 'boolean' }), opt({ name: 'component', type: 'boolean' })] },
    { id: 'orbitals', label: 'Orbitals', params: [{ name: 'orbitals', type: 'list', options: summary.orbitals, allowAll: true }] },
    { id: 'spin', label: 'Spin view', params: [{ name: 'view', type: 'enum', options: SPIN }] },
    { id: 'smoothing', label: 'Smoothing', params: [{ name: 'method', type: 'enum', options: SMOOTHING_METHODS.map(m => ({ value: m.id, aliases: [m.label] })) }, opt({ name: 'sigma', type: 'number', min: 0.001, max: 2, unit: 'eV' })] },
    { id: 'energyRange', label: 'Energy range shown', params: [{ name: 'min', type: 'number', min: -200, max: 200, unit: 'eV' }, { name: 'max', type: 'number', min: -200, max: 200, unit: 'eV' }], check: a => (a.min >= a.max ? 'Energy range: “from” must be below “to”.' : '') },
    { id: 'fullRange', label: 'Show the whole energy range', params: [] },
    { id: 'integrationWindow', label: 'Integration window', params: [{ name: 'from', type: 'number', min: -200, max: 200, unit: 'eV' }, { name: 'to', type: 'number', min: -200, max: 200, unit: 'eV' }], check: a => (a.from >= a.to ? 'Integration window: “from” must be below “to”.' : '') },
    { id: 'integrationOff', label: 'Integration window off', params: [] },
  ];
  if (structure) actions.splice(3, 0, {
    id: 'selectNear', label: 'Select atoms near', help: 'atoms within a radius (Å) of centre atoms; centre = element symbol(s) or atom numbers; only = keep only these elements',
    params: [{ name: 'centre', type: 'string', label: 'centre', options: elementOptions(els) }, { name: 'radius', type: 'number', min: 0, max: 30, unit: 'Å' }, opt({ name: 'only', type: 'list', options: elementOptions(els), label: 'only elements' }), opt({ name: 'includeCentre', type: 'boolean' }), opt({ name: 'how', type: 'enum', options: [{ value: 'replace', aliases: ['select', 'new'] }, { value: 'add', aliases: ['also', 'plus'] }, { value: 'remove', aliases: ['without', 'minus'] }] })],
    check: a => (centreAtoms(structure, a.centre).length ? '' : `Select near: no atom matches the centre “${a.centre}”.`),
  });
  const st = page._pdosState();
  const cur = { spin: { view: st.spinView }, smoothing: { method: st.analysis.smoothMethod, sigma: st.analysis.smoothSigma }, integrationWindow: { from: st.analysis.intMin, to: st.analysis.intMax },
    curves: { ...st.curves }, orbitals: { orbitals: st.orbitals }, selectElements: { elements: st.selection.species }, selectAtoms: { atoms: st.selection.manual || formatAtomRanges(st.selection.picked) },
    energyRange: page.viewRange ? { min: +page.viewRange.min.toFixed(2), max: +page.viewRange.max.toFixed(2) } : {}, selectNear: { radius: 3, includeCentre: false, how: 'replace' } };
  for (const a of actions) {
    const [group, keywords, example] = META[a.id] || ['Other', [], ''];
    Object.assign(a, { group, keywords, example });
    for (const p of a.params || []) { const v = cur[a.id]?.[p.name]; if (v !== undefined && v !== '' && v !== null && !(Array.isArray(v) && !v.length)) p.current = v; }
  }
  return {
    actions,
    state: {
      atoms: atomCount, elements: species, orbitals: summary.orbitals, structure: Boolean(structure),
      selection: st.selection.mode === 'visual' ? `picked ${formatAtomRanges(st.selection.picked) || 'none'}` : st.selection.mode === 'species' ? `elements ${st.selection.species.join(', ')}` : st.selection.mode === 'manual' ? `atoms ${st.selection.manual}` : st.selection.mode,
      curves: st.curves, selectedOrbitals: st.orbitals, spin: st.spinView, smoothing: `${st.analysis.smoothMethod} σ=${st.analysis.smoothSigma}`,
      integration: st.analysis.intEnabled ? [st.analysis.intMin, st.analysis.intMax] : 'off',
    },
    examples: [
      { user: 'select all O within 3 Å of Fe', answer: { reply: 'Selecting the O atoms within 3 Å of every Fe.', goto: null, actions: [{ action: 'selectNear', centre: 'Fe', radius: 3, only: ['O'], includeCentre: false }] } },
      { user: 'd orbitals of Co, spin up and down, sigma 0.2', answer: { reply: 'Co d orbitals, both spins, σ = 0.2 eV.', goto: null, actions: [{ action: 'selectElements', elements: ['Co'] }, { action: 'orbitals', orbitals: ['d'] }, { action: 'spin', view: 'both' }, { action: 'smoothing', method: 'gaussian', sigma: 0.2 }] } },
      { user: 'atoms 12-18', answer: { reply: 'Selecting atoms 12–18.', goto: null, actions: [{ action: 'selectAtoms', atoms: '12-18' }] } },
    ],
  };
}

/** "Fe", "Fe, Co", "12 14-16" → atom numbers (1-based) in the structure. */
export function centreAtoms(structure, centre) {
  const text = String(centre || '').trim();
  const nums = text.match(/\d+(\s*[-–]\s*\d+)?/g);
  if (nums && !/[a-z]/i.test(text.replace(/\d|[-–,\s]/g, ''))) {
    const out = [];
    for (const n of nums) { const [a, b = a] = n.split(/[-–]/).map(x => Number(x.trim())); for (let k = Math.min(a, b); k <= Math.max(a, b); k += 1) if (k >= 1 && k <= structure.atomCount) out.push(k); }
    return [...new Set(out)];
  }
  const want = new Set(text.split(/[\s,;]+/).map(s => s.replace(/[^A-Za-z]/g, '')).filter(Boolean).map(s => s[0].toUpperCase() + s.slice(1).toLowerCase()));
  return structure.atoms.filter(a => want.has(a.el)).map(a => a.index);
}

export function pdosAssistantApply(page, changes) {
  const st = page._pdosState(), notes = [];
  const visual = page._visualReady?.();
  const pickAtoms = (list, how = 'replace') => {
    const current = st.selection.mode === 'visual' ? st.selection.picked : [];
    const set = new Set(how === 'replace' ? [] : current);
    list.forEach(n => (how === 'remove' ? set.delete(n) : set.add(n)));
    const atoms = [...set].sort((a, b) => a - b);
    if (visual) { st.selection.mode = 'visual'; st.selection.picked = atoms; } else { st.selection.mode = 'manual'; st.selection.manual = formatAtomRanges(atoms); }
    return atoms.length;
  };
  for (const { id, args: a } of changes) {
    switch (id) {
      case 'selectAll': st.selection.mode = 'all'; break;
      case 'selectElements': st.selection.mode = 'species'; st.selection.species = a.elements; break;
      case 'selectAtoms': pickAtoms(a.atoms); break;
      case 'selectNear': {
        const centres = centreAtoms(page.structure, a.centre);
        const found = atomsWithin(page.structure, centres, a.radius, { includeCentres: a.includeCentre ?? false, elements: a.only?.length ? a.only : null });
        const pickable = new Set(page._pickableAtoms?.() || found.map(f => f.atomNumber));
        const n = pickAtoms(found.map(f => f.atomNumber).filter(x => pickable.has(x)), a.how || 'replace');
        notes.push(`${n} atom${n === 1 ? '' : 's'} selected`);
        break;
      }
      case 'curves': ['total', 'orbital', 'component'].forEach(k => { if (a[k] !== undefined) st.curves[k] = a[k]; }); if (!st.curves.total && !st.curves.orbital && !st.curves.component) st.curves.total = true; break;
      case 'orbitals': st.orbitals = a.orbitals[0] === '*' ? summarizePdosRecords(page.records).orbitals : a.orbitals; if (!st.curves.orbital && !st.curves.component) st.curves.orbital = true; break;
      case 'spin': st.spinView = a.view; break;
      case 'smoothing': st.analysis.smoothMethod = a.method; if (a.sigma !== undefined) st.analysis.smoothSigma = a.sigma; break;
      case 'energyRange': st.view.range = { min: a.min, max: a.max }; break;
      case 'fullRange': st.view.range = null; break;
      case 'integrationWindow': Object.assign(st.analysis, { intEnabled: true, intMin: a.from, intMax: a.to }); break;
      case 'integrationOff': st.analysis.intEnabled = false; break;
      default: notes.push(`skipped ${id}`);
    }
  }
  page._restoreState(st);
  if (st.view.range === null) page.viewRange = null; else page.viewRange = { ...st.view.range };
  page._draw?.();
  page.undo?.record();
  return notes.join('; ');
}
