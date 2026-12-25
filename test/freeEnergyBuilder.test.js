import assert from 'node:assert/strict';
import test from 'node:test';

import { adsorbateFromFiles, buildFreeEnergies, formatComp, gasKey, parseFormula, parseStateLabel, RY_TO_EV } from '../src/lib/freeEnergyBuilder.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('formulas and state labels', () => {
  assert.deepEqual(parseFormula('C2H4'), { C: 2, H: 4 });
  assert.deepEqual(parseFormula('Fe(OH)2'), { Fe: 1, O: 2, H: 2 });
  assert.deepEqual(parseFormula('CH3CH2OH'), { C: 2, H: 6, O: 1 });
  assert.equal(formatComp({ O: 1, H: 4, C: 2 }), 'C2 H4 O');
  assert.equal(gasKey('H4C2'), gasKey('C2H4'));
  const a = parseStateLabel('2CO + *');
  assert.deepEqual(a.gases, [{ formula: 'CO', count: 2 }]); assert.equal(a.adsorbates.length, 0); assert.ok(a.surface);
  const b = parseStateLabel('*CO+*CO');
  assert.equal(b.adsorbates.length, 2); assert.deepEqual(b.adsorbed, { C: 2, O: 2 });
  const c = parseStateLabel('*O + C2H4(g)');
  assert.deepEqual(c.comp, { O: 1, C: 2, H: 4 });
  assert.deepEqual(parseStateLabel('1/2 H2').comp, { H: 1 });
  assert.deepEqual(parseStateLabel('* + H+ + e-').comp, {});
  assert.deepEqual(parseStateLabel('CO2 + 2(H+ + e-) + *').comp, { C: 1, O: 2 });
  assert.deepEqual(parseStateLabel('*CO-CO').adsorbed, { C: 2, O: 2 });
  assert.throws(() => parseStateLabel('*Xq7'), /formula/);
});

// OER on a model surface with chosen free energies: the builder must give them back exactly
test('OER: free energies from total energies (CHE) are recovered exactly', () => {
  const gas = { H2: { E: -6.77, corr: 0.0 }, H2O: { E: -14.22, corr: 0.0 } };
  const GH2 = -6.77, GH2O = -14.22, slab = -300;
  const target = [0, 1.5, 3.0, 4.2, 4.92];
  const labels = ['2H2O + *', '*OH + H2O', '*O + H2O', '*OOH', 'O2 + *'];
  const G1 = slab + 2 * GH2O;
  // states 2–4 are adsorbed; pairs released = 4 − H
  const corr = { 2: 0.35, 3: 0.07, 4: 0.40 };
  const systems = {
    'oer|2': { E: G1 + target[1] - GH2O - 1 * GH2 / 2 - corr[2], corr: corr[2] },
    'oer|3': { E: G1 + target[2] - GH2O - 2 * GH2 / 2 - corr[3], corr: corr[3] },
    'oer|4': { E: G1 + target[3] - 3 * GH2 / 2 - corr[4], corr: corr[4] },
  };
  const GO2 = G1 + target[4] - slab - 4 * GH2 / 2;
  const states = labels.map((label, i) => ({ key: `oer|${i + 1}`, label, path: 'oer', step: i + 1 }));
  const out = buildFreeEnergies(states, { slab: { E: slab }, gases: { ...gas, O2: { E: GO2, corr: 0 } }, systems });
  assert.deepEqual(out.missing, []);
  assert.ok(out.balance.ok, out.balance.issues.join('; '));
  out.results.forEach((r, i) => close(r.dG, target[i], 1e-9));
  assert.equal(out.direction, 'oxidation');
  assert.deepEqual(out.electrons, { 2: 1, 3: 1, 4: 1, 5: 1 });
  assert.deepEqual(out.gasesNeeded.sort(), ['H2', 'H2O', 'O2'].sort());
});

test('CO2 → CO: reduction, chemical desorption step has no electrons', () => {
  const states = [
    { key: 'm|1', label: 'CO2 + *', path: 'm', step: 1 },
    { key: 'm|2', label: '*COOH', path: 'm', step: 2 },
    { key: 'm|3', label: '*CO + H2O', path: 'm', step: 3 },
    { key: 'm|4', label: 'CO + H2O + *', path: 'm', step: 4 },
  ];
  const out = buildFreeEnergies(states, { slab: { E: -100 }, gases: { H2: { E: -6.8 }, CO2: { E: -23.0 }, H2O: { E: -14.2 }, CO: { E: -14.8 } }, systems: { 'm|2': { E: -126.2 }, 'm|3': { E: -115.5 } } });
  assert.equal(out.direction, 'reduction');
  assert.deepEqual(out.electrons, { 2: 1, 3: 1, 4: 0 });
  close(out.results[0].dG, 0);
  // *COOH: -126.2 + 1 × ½H2 vs CO2 + * + 2 × ½H2
  close(out.results[1].dG, (-126.2 + -3.4) - (-100 - 23.0 - 6.8));
});

test('missing energies and unbalanced labels are reported, not guessed', () => {
  const states = [
    { key: 'm|1', label: 'CO2 + *', path: 'm', step: 1 },
    { key: 'm|2', label: '*COOH', path: 'm', step: 2 },
    { key: 'm|3', label: '*CO', path: 'm', step: 3 },          // the H2O is missing → O does not balance
  ];
  const out = buildFreeEnergies(states, { gases: {} });
  assert.ok(out.missing.some(m => /H2/.test(m)));
  assert.ok(out.missing.some(m => /clean surface/.test(m)));
  assert.ok(out.missing.some(m => /\*COOH/.test(m)));
  assert.equal(out.results[1].dG, null);
  assert.ok(!out.balance.ok && out.balance.issues.some(t => /\*CO/.test(t)));
});

test('adsorbate from files and Ry conversion', () => {
  assert.deepEqual(adsorbateFromFiles({ Cu: 36, C: 1, O: 2, H: 1 }, { Cu: 36 }), { C: 1, O: 2, H: 1 });
  assert.equal(adsorbateFromFiles({ Cu: 35 }, { Cu: 36 }), null);
  close(RY_TO_EV, 13.605693122994, 1e-12);
});
