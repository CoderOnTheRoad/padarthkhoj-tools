// ✦ Assistant — a figure caption and a methods sentence written from the page's own settings.
// Works without a model (fill-in templates); with a model the assistant only rewrites the wording,
// it must not add numbers that are not here.

const fmt = v => (typeof v === 'number' ? String(+v.toFixed(4)) : String(v ?? ''));
const list = a => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
const SPIN = { mirror: 'spin-down drawn as negative', both: 'both spins', up: 'spin up only', down: 'spin down only', sum: 'spin up + down summed' };
const SOURCE = { Cu: 'Cu Kα (λ = 1.5406 Å)', Mo: 'Mo Kα (λ = 0.7093 Å)', Co: 'Co Kα (λ = 1.7890 Å)', Fe: 'Fe Kα (λ = 1.9360 Å)', Cr: 'Cr Kα (λ = 2.2897 Å)', Ag: 'Ag Kα (λ = 0.5594 Å)' };

/** Current value of an action's parameter in a spec. */
function cur(spec, id, name) { return spec?.actions?.find(a => a.id === id)?.params?.find(p => p.name === name)?.current; }

/** { caption, methods, facts } for the open tool; facts = the values used (for the model to keep). */
export function writeCaption(pageId, spec) {
  const s = spec?.state || {}, c = (id, n) => cur(spec, id, n), facts = [];
  const note = (k, v) => { if (v !== undefined && v !== null && v !== '') facts.push(`${k}: ${fmt(v)}`); return v; };
  let caption, methods;
  switch (pageId) {
    case 'scientific-dos-plotter': {
      const sm = c('smoothing', 'method'), sig = c('smoothing', 'sigma'), lo = c('energyRange', 'min'), hi = c('energyRange', 'max');
      const curves = (s.visibleCurves || []).map(x => x.replace(/_up$/, '↑').replace(/_down$/, '↓')), ds = (s.datasets || []).filter(d => d.included).map(d => d.name);
      note('datasets', ds.join(', ')); note('curves', curves.join(', ')); note('smoothing', sm && sm !== 'none' ? `${sm} σ = ${sig} eV` : 'none');
      caption = `Projected density of states${ds.length ? ` of ${list(ds)}` : ''}${curves.length ? ` (${list(curves.slice(0, 8))}${curves.length > 8 ? ', …' : ''})` : ''}. Energies relative to the Fermi level (dashed line at 0 eV)${lo !== undefined && hi !== undefined ? `; shown from ${fmt(lo)} to ${fmt(hi)} eV` : ''}.${(s.spin === 'spin' || (s.datasets || []).some(d => d.spin === 'spin')) && c('mirrorSpinDown', 'on') ? ' Spin-down states are drawn as negative values.' : ''}`;
      methods = `The (P)DOS was plotted with Padarthkhoj Tools (DOS Plotter)${sm && sm !== 'none' ? `, with ${sm} smoothing of width σ = ${fmt(sig)} eV` : ''}; energies are given relative to E_F.`;
      break;
    }
    case 'pdos-analysis': {
      const orbs = c('orbitals', 'orbitals') || s.selectedOrbitals || [], sm = s.smoothing || '';
      note('elements', (s.elements || []).join(', ')); note('orbitals', orbs.join(', ')); note('spin', s.spin); note('smoothing', sm);
      caption = `Projected density of states of the ${s.selection === 'all' ? 'whole structure' : 'selected atoms'}${orbs.length ? `, ${list(orbs)} orbitals` : ''}${s.spin ? ` (${SPIN[s.spin] || s.spin})` : ''}. Energies relative to the Fermi level.`;
      methods = `Atom- and orbital-projected DOS were summed from the projwfc.x / VASP output with Padarthkhoj Tools (PDOS Analyzer)${sm && !/^none/.test(sm) ? `, ${sm.replace('σ=', 'σ = ')} eV smoothing` : ''}.`;
      break;
    }
    case 'xrd-simulator': {
      const src = c('source', 'source') || s.settings?.source, lam = c('wavelength', 'lambda'), lo = c('range', 'min'), hi = c('range', 'max'), size = c('crystallite', 'size');
      note('radiation', src === 'custom' ? `λ = ${lam} Å` : SOURCE[src] || src); note('2θ range', `${lo}–${hi}°`); note('crystallite size', size);
      const names = s.structures || [];
      caption = `Simulated powder X-ray diffraction pattern${names.length > 1 ? 's' : ''}${names.length ? ` of ${list(names)}` : ''} (${src === 'custom' ? `λ = ${fmt(lam)} Å` : SOURCE[src] || src} radiation, 2θ = ${fmt(lo)}–${fmt(hi)}°).`;
      methods = `Powder XRD patterns were simulated from the structures with Padarthkhoj Tools (kinematic intensities with Lorentz–polarisation factors${src === 'custom' ? `, λ = ${fmt(lam)} Å` : `, ${SOURCE[src] || src}`}${size ? `, Scherrer broadening for ${fmt(size)} nm crystallites` : ''}).`;
      break;
    }
    case 'free-energy-plotter': {
      const U = c('potential', 'U'), scale = c('potential', 'scale'), pH = c('potential', 'pH');
      note('U', `${U} V vs ${scale}`); note('pH', pH);
      caption = `Free-energy diagram${(s.pathways || []).length ? ` of the ${list(s.pathways)} pathway${s.pathways.length > 1 ? 's' : ''}` : ''} at U = ${fmt(U)} V vs ${scale}${scale !== 'RHE' && pH !== undefined ? ` and pH ${fmt(pH)}` : ''}.`;
      methods = 'Reaction free energies were obtained with the computational hydrogen electrode model (ΔG = ΔE + ΔZPE − TΔS − eU) and plotted with Padarthkhoj Tools.';
      break;
    }
    case 'bader-charge-analysis':
      note('elements', (s.elements || []).join(', '));
      caption = `Bader charges${(s.elements || []).length ? ` of ${list(s.elements)}` : ''}: red rings / colours mark atoms that lost electrons (+), green ones atoms that gained electrons (−).`;
      methods = 'Atomic charges were computed by Bader analysis of the charge density (bader code, ACF.dat) as valence electrons − Bader population, and visualised with Padarthkhoj Tools.';
      break;
    case 'data-plotter':
      note('series', (s.series || []).join(', '));
      caption = `${s.y || 'y'} versus ${s.x || 'x'}${(s.series || []).length ? ` for ${list((s.series || []).map(x => x.replace(/^\d+:\s*/, '').replace(/\s*\(.*\)$/, '')))}` : ''}.`;
      methods = 'Data were plotted with Padarthkhoj Tools (Data Plotter).';
      break;
    case 'image-studio':
      note('elements', (s.elements || []).join(', '));
      caption = `Structure of ${s.structure || 'the model'}${(s.elements || []).length ? ` (${list(s.elements)})` : ''}${c('cell', 'show') ? '; the unit cell is outlined' : ''}.`;
      methods = 'Structure images were rendered with Padarthkhoj Tools (Structure Image Studio).';
      break;
    default: {
      const set = (spec?.actions || []).flatMap(a => a.params.filter(p => p.current !== undefined && p.current !== '' && typeof p.current !== 'object').slice(0, 1).map(p => `${a.label.replace(/^Press .*/, '')}: ${fmt(p.current)}`)).filter(t => !t.startsWith(':')).slice(0, 8);
      set.forEach(t => facts.push(t));
      caption = set.length ? `Settings used: ${set.join('; ')}.` : 'No settings to describe on this page yet.';
      methods = 'Prepared with Padarthkhoj Tools.';
    }
  }
  return { caption: caption.replace(/\s+/g, ' ').trim(), methods: methods.replace(/\s+/g, ' ').trim(), facts };
}

/** Does the request ask for a caption / methods text? → 'caption' | 'methods' | 'both' | null. */
export function writingIntent(text) {
  const t = String(text || '').toLowerCase();
  const cap = /\b(caption|figure legend|figure text)\b/.test(t), meth = /\b(methods?|method section|computational details)\b/.test(t) && /\b(write|text|sentence|section|draft|give|make)\b/.test(t);
  return cap && meth ? 'both' : cap ? 'caption' : meth ? 'methods' : null;
}

/** Messages asking a model to polish the wording only. */
export function polishMessages(kind, draft, facts) {
  return [
    { role: 'system', content: 'You edit scientific figure captions and methods sentences. Rewrite the draft in clear, concise journal style. Keep every number, unit, element and method exactly as given; do not add facts, values or claims that are not in the draft or the facts list. Answer with the text only.' },
    { role: 'user', content: `${kind === 'methods' ? 'Methods sentence' : 'Figure caption'} draft:\n${draft}\n\nFacts (keep exactly):\n${facts.join('\n') || '(none)'}` },
  ];
}
