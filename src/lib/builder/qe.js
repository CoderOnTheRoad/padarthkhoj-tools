// Quantum ESPRESSO input for a built structure: the site's pw.x writer plus, for slabs, the dipole correction
// (Bengtsson, PRB 59, 12301 (1999)): a sawtooth potential along c with its discontinuity in the vacuum
// (pw.x: tefield, dipfield in &CONTROL; edir, emaxpos, eopreg, eamp in &SYSTEM — see INPUT_PW).
import { writeQEInput } from '../structureFormats.js';
import { inv3, mulMV, pos } from './core.js';

/** Fractions along c where the vacuum starts and ends (slab centred or not). */
export function vacuumWindow(model) {
  const inv = inv3(model.mat);
  const f = model.atoms.map(a => { const z = mulMV(inv, pos(a))[2]; return z - Math.floor(z); }).sort((a, b) => a - b);
  let gap = f[0] + 1 - f[f.length - 1], start = f[f.length - 1];
  for (let i = 1; i < f.length; i++) if (f[i] - f[i - 1] > gap) { gap = f[i] - f[i - 1]; start = f[i - 1]; }
  return { start, gap };
}

/** pw.x input text. options.dipole adds the dipole correction along c with the sawtooth inside the vacuum. */
export function qeInputFor(model, { dipole = false } = {}) {
  let text = writeQEInput(model);
  if (dipole && model.mat) {
    const { start, gap } = vacuumWindow(model);
    const eopreg = Math.min(0.1, gap / 3), emaxpos = ((start + gap / 2 - eopreg / 2) % 1 + 1) % 1;
    text = text.replace(/&CONTROL\n/, '&CONTROL\n  tefield = .true.\n  dipfield = .true.\n');
    text = text.replace(/&SYSTEM\n/, `&SYSTEM\n  edir = 3\n  emaxpos = ${emaxpos.toFixed(4)}\n  eopreg = ${eopreg.toFixed(4)}\n  eamp = 0.0\n`);
    text = text.replace(/K_POINTS automatic\n\s*(\d+) (\d+) \d+/, (m, a, b) => `K_POINTS automatic\n  ${a} ${b} 1`);
  }
  return text;
}
