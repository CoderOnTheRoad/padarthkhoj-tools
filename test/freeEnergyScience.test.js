import assert from 'node:assert/strict';
import test from 'node:test';

import { analyseDiagram, applyPreset, cumulativeElectrons, defaultReaction, formatDG, nernstSlope, REACTION_PRESETS, reactionPaths, shiftRows, toRHE } from '../src/lib/freeEnergyScience.js';

const path = (energies, sb = 'a', start = 1) => energies.map((energy, i) => ({ branch: start + i, subBranch: sb, energy }));
const react = (over = {}) => ({ ...defaultReaction(), ...over });
const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('ideal OER catalyst (Man et al. 2011): every step 1.23 eV, zero overpotential', () => {
  const rows = path([0, 1.23, 2.46, 3.69, 4.92]);
  const [res] = analyseDiagram(rows, react({ direction: 'oxidation', ueq: 1.23 }));
  close(res.UL, 1.23); close(res.eta, 0);
  res.steps.forEach(s => close(s.dG, 1.23));
});

test('OER at the scaling-relation optimum gives the 0.37 V minimum overpotential', () => {
  for (const x of [0.2, 0.8, 1.5]) {
    const rows = path([0, x, x + 1.6, x + 3.2, 4.92]);
    const [res] = analyseDiagram(rows, react({ direction: 'oxidation', ueq: 1.23 }));
    close(res.UL, 1.6); close(res.eta, 0.37, 1e-12);
  }
});

test('ORR: limiting potential, overpotential and the potential-determining step', () => {
  // O2 4.92 → *OOH 4.10 → *O 2.60 → *OH 0.90 → H2O 0 ; steps −0.82, −1.50, −1.70, −0.90 → U_L = 0.82 V
  const rows = path([4.92, 4.10, 2.60, 0.90, 0.0]);
  const [res] = analyseDiagram(rows, react({ direction: 'reduction', ueq: 1.23 }));
  close(res.UL, 0.82, 1e-9); close(res.eta, 0.41, 1e-9);
  assert.equal(res.pds.from.branch, 1);
  // At U = U_L every electrochemical step is downhill or flat, and the PDS is exactly flat
  const shifted = shiftRows(rows, react({ direction: 'reduction', U: res.UL }));
  const [atUL] = analyseDiagram(shifted, react({ direction: 'reduction' }));
  atUL.steps.forEach(s => assert.ok(s.dG <= 1e-12));
  close(atUL.steps[0].dG, 0, 1e-12);
});

test('HER: overpotential equals |ΔG(*H)| on either side of the volcano', () => {
  for (const g of [0.1, -0.2]) {
    const [res] = analyseDiagram(path([0, g, 0]), react({ direction: 'reduction', ueq: 0 }));
    close(res.eta, Math.abs(g), 1e-12);
  }
});

test('chemical steps do not set the limiting potential but are reported', () => {
  const rows = path([0, 0.4, -0.3, 0.0]); // CO2 → *COOH → *CO → CO(g); desorption +0.3 eV
  const r = applyPreset(defaultReaction(), 'co2-co', rows);
  const [res] = analyseDiagram(rows, r);
  close(res.UL, -0.4, 1e-12);
  close(res.chemicalMax.dG, 0.3, 1e-12);
  assert.equal(res.totalElectrons, 2);
});

test('SHE scale with pH gives the same diagram as the equivalent RHE potential', () => {
  const rows = path([0, 0.5, 1.1, 1.0]);
  const pH = 7, Ushe = -0.5, Urhe = toRHE(Ushe, 'SHE', pH);
  close(Urhe, Ushe + nernstSlope() * pH);
  close(nernstSlope(298.15), 0.0591597, 1e-6);
  const a = shiftRows(rows, react({ direction: 'reduction', U: Ushe, scale: 'SHE', pH }));
  const b = shiftRows(rows, react({ direction: 'reduction', U: Urhe, scale: 'RHE' }));
  a.forEach((r, i) => close(r.energy, b[i].energy, 1e-12));
});

test('every preset transfers the expected number of electrons', () => {
  const expected = { oer: 4, orr4: 4, orr2: 2, her: 2, 'co2-co': 2, 'co2-hcooh': 2, 'co2-ch3oh': 6, 'co2-ch4': 8, 'co-c2h4': 8, nrr: 6 };
  for (const p of REACTION_PRESETS.filter(x => x.id !== 'custom')) {
    assert.equal(p.electrons.length, p.states.length - 1, p.id);
    const rows = path(p.states.map(() => 0));
    const N = cumulativeElectrons(rows, applyPreset(defaultReaction(), p.id, rows));
    assert.equal(N.get(rows.length), expected[p.id], p.id);
  }
});

test('a side branch runs along the main path before and after it', () => {
  const rows = [...path([0, -2.4, -2.3, -2.0, -2.8, -2.6, -3.3, -3.3, -2.7, -2.2], 'main'), ...path([-2.4, -4.5, -2.8], 'ethanol', 8)];
  const paths = reactionPaths(rows, 'main');
  assert.deepEqual(paths[1].states.map(s => s.branch), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(paths[1].states.slice(7).map(s => s.subBranch), ['ethanol', 'ethanol', 'ethanol']);
});

test('ΔG text keeps the sign, uses a true minus and never prints −0.00', () => {
  assert.equal(formatDG(0.656), '+0.66 eV');
  assert.equal(formatDG(-1.5, { decimals: 1 }), '−1.5 eV');
  assert.equal(formatDG(-0.001), '0.00 eV');
  assert.equal(formatDG(0.66, { sign: false, unit: true }), '0.66 eV');
});

test('without a chosen main path, the longest branch is the main path', () => {
  const rows = [...path([0, -1, -2, -3, -4], 'zz-main'), ...path([-1.5, -2.5], 'aa-side', 3)];
  assert.equal(reactionPaths(rows)[0].name, 'zz-main');
  assert.equal(reactionPaths(rows, 'aa-side')[0].name, 'aa-side');
});
