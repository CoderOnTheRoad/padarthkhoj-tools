// ─────────────────────────────────────────────────────────────────────────────
// ΔG builder: free energies of reaction states from DFT total energies with the
// computational hydrogen electrode (Nørskov et al., J. Phys. Chem. B 108, 17886 (2004)).
//
// Each state is described by its label, e.g. "CO2 + *", "*COOH", "*O + C2H4", "C2H4 + H2O":
//   • species with * are adsorbed: together they are one calculation of the surface with adsorbates
//   • species without * are gas molecules, taken from the gas reference table
//   • a lone * (or no adsorbate at all) means the clean surface
//   • H⁺/e⁻ pairs follow from the hydrogen count: each pair is worth ½ G(H₂) at 0 V vs RHE
//
//   G(state) = G(surface part) + Σ G(gas) + (H_max − H_state) · ½ G(H₂)
//   G(surface part) = E(surface + adsorbates) + (ZPE − TS) of the adsorbates, or E(clean surface)
//   ΔG(state) = G(state) − G(reference state)
// ─────────────────────────────────────────────────────────────────────────────

/** 1 Ry in eV (CODATA 2018). */
export const RY_TO_EV = 13.605693122994;

const ELEMENTS = new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe '
  + 'Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr').split(' '));

/** Element counts of a formula such as C2H4, Fe(OH)2 or CH3CH2OH. */
export function parseFormula(text) {
  const s = String(text).replace(/\s+/g, '');
  let i = 0;
  const group = () => {
    const out = {};
    while (i < s.length && s[i] !== ')') {
      let part;
      if (s[i] === '(') { i++; part = group(); i++; }
      else {
        // Two-letter symbol if it exists (Co, Cu), otherwise one letter (C then O in "CO")
        const two = /^[A-Z][a-z]/.exec(s.slice(i))?.[0], one = /^[A-Z]/.exec(s.slice(i))?.[0];
        const el = two && ELEMENTS.has(two) ? two : one && ELEMENTS.has(one) ? one : null;
        if (!el) throw new Error(`“${text}” is not a chemical formula (at “${s.slice(i)}”).`);
        i += el.length; part = { [el]: 1 };
      }
      const n = /^\d+/.exec(s.slice(i)); const k = n ? Number(n[0]) : 1; if (n) i += n[0].length;
      for (const [el, c] of Object.entries(part)) out[el] = (out[el] || 0) + c * k;
    }
    return out;
  };
  const res = group();
  if (i < s.length) throw new Error(`“${text}” has an unmatched bracket.`);
  return res;
}

const addComp = (a, b, k = 1) => { for (const [el, n] of Object.entries(b)) a[el] = (a[el] || 0) + n * k; return a; };
/** Composition as text, e.g. "C2 H4 O" (Hill order: C, H, then alphabetical). */
export function formatComp(comp) {
  const els = Object.keys(comp).filter(el => comp[el]).sort((a, b) => (a === 'C' ? -2 : a === 'H' ? -1 : 0) - (b === 'C' ? -2 : b === 'H' ? -1 : 0) || a.localeCompare(b));
  return els.map(el => (comp[el] === 1 ? el : `${el}${comp[el]}`)).join(' ') || '—';
}

/**
 * Read a state label: "2CO + *", "*CO+*CO", "*O + C2H4", "C2H4(g) + H2O".
 * Returns { adsorbates:[{formula, count}], gases:[{formula, count}], adsorbed (composition on the surface),
 *           comp (total), surface: true when it includes the surface }.
 */
export function parseStateLabel(label) {
  const text = String(label ?? '').trim();
  if (!text) throw new Error('This state has no label.');
  const adsorbates = [], gases = [];
  let surface = false;
  // Explicit H⁺ and e⁻ terms are implied by the hydrogen count, so they are dropped first
  const cleaned = text
    .replace(/\d*\s*\(\s*H\s*\^?\{?\+\}?\s*\+\s*e\s*\^?\{?[-−]\}?\s*\)/gi, ' ')
    .replace(/(^|[\s+])\d*\s*H\s*\^?\{?\+\}?(?=\s|$)/g, '$1 ')
    .replace(/(^|[\s+])\d*\s*e\s*\^?\{?[-−]\}?(?=\s|$)/g, '$1 ');
  for (const raw of cleaned.split(/\s*\+\s*/)) {
    let t = raw.trim().replace(/\((g|l|aq|ads)\)$/i, '').replace(/_\{?(g|l|aq)\}?$/i, '').trim();
    if (!t) continue;
    // Coefficient: 2, 0.5 or 1/2
    const coef = /^(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)\s*/.exec(t);
    let count = 1;
    if (coef) { const [num, den] = coef[1].split('/').map(Number); count = den ? num / den : num; t = t.slice(coef[0].length); }
    const star = t.includes('*');
    // Bond marks such as *CO-CO or *CO–*CO are ignored for the composition
    const formula = t.replace(/[*\-–·]/g, '').replace(/[_{}^]/g, '');
    if (star) surface = true;
    if (!formula) continue;                                          // a lone * is the clean surface
    parseFormula(formula);                                          // throws on nonsense
    (star ? adsorbates : gases).push({ formula, count });
  }
  const adsorbed = {}, comp = {};
  adsorbates.forEach(a => addComp(adsorbed, parseFormula(a.formula), a.count));
  addComp(comp, adsorbed);
  gases.forEach(g => addComp(comp, parseFormula(g.formula), g.count));
  return { adsorbates, gases, adsorbed, comp, surface: surface || !adsorbates.length };
}

/** Canonical name of a gas, so "C2H4", "C2H4(g)" and "H4C2" share one reference. */
export function gasKey(formula) { return formatComp(parseFormula(formula)).replace(/ /g, ''); }

/**
 * Free energies of all states.
 * @param states [{ key, label, path, step }]
 * @param input  { slab: { E }, gases: { [gasKey]: { E, corr } }, systems: { [key]: { E, corr } }, refKey }
 * @returns { results:[{ key, G, dG, H, pairs, parts }], missing:[text], balance:{ ok, issues:[text] }, electrons:{[step]:n},
 *            direction:'reduction'|'oxidation'|'none', gasesNeeded:[gasKey] }
 */
export function buildFreeEnergies(states, input = {}) {
  const parsed = states.map(s => { try { return { ...s, info: parseStateLabel(s.label) }; } catch (err) { return { ...s, error: err.message }; } });
  const missing = [], issues = [];
  parsed.filter(s => s.error).forEach(s => issues.push(`${s.label || `${s.path}, step ${s.step}`}: ${s.error}`));
  const ok = parsed.filter(s => !s.error);
  const gasesNeeded = new Set(['H2']);
  ok.forEach(s => s.info.gases.forEach(g => gasesNeeded.add(gasKey(g.formula))));

  // Atom balance: everything except hydrogen must be the same in every state
  const heavy = c => Object.fromEntries(Object.entries(c).filter(([el, n]) => el !== 'H' && n));
  const ref = ok.find(s => s.key === input.refKey) || ok[0];
  if (ref) {
    const want = formatComp(heavy(ref.info.comp));
    ok.forEach(s => { const got = formatComp(heavy(s.info.comp)); if (got !== want) issues.push(`${s.label}: has ${got} besides hydrogen, but ${ref.label} has ${want}. Check the label.`); });
  }

  const gasG = key => { const g = input.gases?.[key]; return g && Number.isFinite(Number(g.E)) && g.E !== '' && g.E !== null ? Number(g.E) + (Number(g.corr) || 0) : null; };
  const H = s => s.info.comp.H || 0;
  const Hmax = ok.length ? Math.max(...ok.map(H)) : 0;
  const gH2 = gasG('H2');
  if (gH2 === null) missing.push('Gas reference H2 (needed for every H⁺/e⁻ pair)');
  const slabE = input.slab && input.slab.E !== '' && input.slab.E !== null && Number.isFinite(Number(input.slab.E)) ? Number(input.slab.E) : null;

  const results = ok.map(s => {
    const parts = [];
    let G = 0, complete = true;
    if (s.info.adsorbates.length) {
      const sys = input.systems?.[s.key];
      if (!sys || sys.E === '' || sys.E === null || !Number.isFinite(Number(sys.E))) { complete = false; missing.push(`Energy of ${s.label}`); }
      else { G += Number(sys.E) + (Number(sys.corr) || 0); parts.push(['surface + adsorbates', Number(sys.E) + (Number(sys.corr) || 0)]); }
    } else if (slabE === null) { complete = false; if (!missing.includes('Energy of the clean surface')) missing.push('Energy of the clean surface'); }
    else { G += slabE; parts.push(['clean surface', slabE]); }
    for (const g of s.info.gases) {
      const k = gasKey(g.formula), v = gasG(k);
      if (v === null) { complete = false; const m = `Gas reference ${k}`; if (!missing.includes(m)) missing.push(m); }
      else { G += g.count * v; parts.push([`${g.count > 1 ? g.count : ''}${k}(g)`, g.count * v]); }
    }
    const pairs = Hmax - H(s);
    if (pairs && gH2 !== null) { G += pairs * gH2 / 2; parts.push([`${pairs} × ½H2 (H⁺/e⁻)`, pairs * gH2 / 2]); }
    else if (pairs && gH2 === null) complete = false;
    return { key: s.key, label: s.label, path: s.path, step: s.step, H: H(s), pairs, parts, G: complete ? G : null };
  });

  const refRes = results.find(r => r.key === ref?.key);
  results.forEach(r => { r.dG = r.G !== null && refRes?.G != null ? r.G - refRes.G : null; });

  // H⁺/e⁻ pairs per step along each path, and the direction of the reaction
  const electrons = {};
  let up = 0, down = 0;
  const byPath = new Map();
  ok.forEach(s => { if (!byPath.has(s.path)) byPath.set(s.path, []); byPath.get(s.path).push(s); });
  for (const list of byPath.values()) {
    list.sort((a, b) => a.step - b.step);
    list.forEach((s, i) => { if (!i) return; const d = H(s) - H(list[i - 1]); if (d > 0) up += d; if (d < 0) down -= d; if (s.path === ref?.path) electrons[s.step] = Math.abs(d); });
  }
  const direction = up && !down ? 'reduction' : down && !up ? 'oxidation' : up || down ? (up >= down ? 'reduction' : 'oxidation') : 'none';
  if (up && down) issues.push('Hydrogen goes both up and down along the paths: check the labels (a reaction is usually only a reduction or only an oxidation).');

  return { results, missing, balance: { ok: !issues.length, issues }, electrons, direction, gasesNeeded: [...gasesNeeded] };
}

/** Energy (eV) and composition of a QE output: final total energy and the final structure's atoms. */
export function qeOutputSummary(parsed) {
  if (!parsed || !Number.isFinite(parsed.finalEnergyRy)) throw new Error('No final total energy (“! total energy”) found in this file.');
  const atoms = parsed.final?.atoms || parsed.initial?.atoms || [];
  const comp = {};
  atoms.forEach(a => { comp[a.elem] = (comp[a.elem] || 0) + 1; });
  return { E: parsed.finalEnergyRy * RY_TO_EV, comp, converged: !!(parsed.convergenceAchieved && parsed.jobDone), relaxed: !!parsed.isRelaxed };
}

/** Adsorbate found in a calculation: its atoms minus the clean surface's atoms (or null if that does not make sense). */
export function adsorbateFromFiles(stateComp, slabComp) {
  const out = {};
  for (const el of new Set([...Object.keys(stateComp || {}), ...Object.keys(slabComp || {})])) {
    const d = (stateComp?.[el] || 0) - (slabComp?.[el] || 0);
    if (d < 0) return null;
    if (d) out[el] = d;
  }
  return out;
}
