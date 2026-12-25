import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPwInput, explainParam, paramsIn, readPwInput } from '../src/lib/qeInputHelp.js';
import { explainQeError, looksLikeQeError } from '../src/lib/qeErrors.js';
import { writeCaption, writingIntent } from '../src/lib/assistant/writing.js';

const GOOD = `&CONTROL
  calculation = 'relax', prefix = 'fe'
/
&SYSTEM
  ibrav = 0, nat = 2, ntyp = 1, ecutwfc = 40, ecutrho = 320
  occupations = 'smearing', smearing = 'mv', degauss = 0.01
  nspin = 2, starting_magnetization(1) = 0.5
/
&ELECTRONS
  conv_thr = 1.0d-8, mixing_beta = 0.3
/
&IONS
/
ATOMIC_SPECIES
Fe 55.845 Fe.pbe-spn-kjpaw_psl.1.0.0.UPF
CELL_PARAMETERS {angstrom}
2.87 0 0
0 2.87 0
0 0 2.87
ATOMIC_POSITIONS {crystal}
Fe 0 0 0
Fe 0.5 0.5 0.5
K_POINTS automatic
8 8 8 0 0 0
`;

test('pw.x input: a sound input passes; namelists and cards are read', () => {
  const r = readPwInput(GOOD);
  assert.equal(r.namelists.SYSTEM.ecutwfc, '40'); assert.equal(r.namelists.SYSTEM['starting_magnetization(1)'], '0.5');
  assert.equal(r.cards.ATOMIC_POSITIONS.lines.length, 2); assert.equal(r.cards.K_POINTS.option, 'automatic');
  const res = checkPwInput(GOOD);
  assert.deepEqual(res.filter(x => x.level !== 'tip'), [], JSON.stringify(res));
});

test('pw.x input: common mistakes are found', () => {
  const bad = GOOD.replace('nat = 2', 'nat = 3').replace('ecutrho = 320', 'ecutrho = 100').replace('&IONS\n/\n', '').replace("degauss = 0.01", '').replace('starting_magnetization(1) = 0.5', '').replace('{crystal}', '');
  const by = Object.fromEntries(checkPwInput(bad).map(x => [x.param, x.level]));
  assert.equal(by.nat, 'error'); assert.equal(by.ecutrho, 'error'); assert.equal(by.ion_dynamics, 'error');
  assert.equal(by.degauss, 'warning'); assert.equal(by['starting_magnetization(i)'], 'warning'); assert.equal(by.ATOMIC_POSITIONS, 'warning');
  const uspp = checkPwInput(GOOD.replace('ecutrho = 320', 'ecutrho = 200'));
  assert.ok(uspp.some(x => x.param === 'ecutrho' && x.level === 'warning'), 'PAW with 5 × ecutwfc');
  assert.ok(checkPwInput(GOOD.replace("'relax'", "'vc-relax'")).some(x => x.param === 'cell_dynamics'));
  assert.ok(checkPwInput(GOOD.replace('Fe 0.5 0.5 0.5', 'Co 0.5 0.5 0.5')).some(x => x.param === 'ATOMIC_SPECIES' && /Co/.test(x.text)));
});

test('pw.x input: real inputs in the repo read without false errors', () => {
  for (const f of ['public/examples/halfc1_scf.in', 'public/examples/2NCB_Ag_vcrelax.in']) {
    const res = checkPwInput(readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
    assert.deepEqual(res.filter(x => x.level === 'error'), [], f);
  }
});

test('pw.x parameters are explained', () => {
  assert.equal(explainParam('ECUTRHO').namelist, 'SYSTEM');
  assert.equal(explainParam('starting_magnetization(2)').name, 'starting_magnetization(i)');
  assert.deepEqual(paramsIn('what is degauss and smearing?').map(p => p.name), ['degauss', 'smearing']);
  assert.equal(explainParam('banana'), null);
});

test('QE errors: known messages explained, ordinary requests are not errors', () => {
  const e = explainQeError(' %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%\n Error in routine cdiaghg (12):\n S matrix not positive definite\n %%%%%%%%%%%%%%%%');
  assert.equal(e[0].id, 'cholesky'); assert.ok(e[0].fixes.length >= 3); assert.match(e[0].line, /cdiaghg/);
  assert.equal(explainQeError('     convergence NOT achieved after 100 iterations: stopping')[0].id, 'scf-not-converged');
  assert.ok(looksLikeQeError('Error in routine readpp (1): file Fe.UPF not found'));
  assert.equal(looksLikeQeError('energy range -5 to 2'), false);
  assert.equal(explainQeError('legend outside').length, 0);
});

test('caption and methods text from the page settings', () => {
  assert.equal(writingIntent('write a caption'), 'caption'); assert.equal(writingIntent('write the methods text'), 'methods'); assert.equal(writingIntent('energy range -5 to 2'), null);
  const spec = { state: { structures: ['rutile'], settings: { source: 'Cu' } }, actions: [{ id: 'source', params: [{ name: 'source', current: 'Cu' }] }, { id: 'range', params: [{ name: 'min', current: 10 }, { name: 'max', current: 80 }] }] };
  const r = writeCaption('xrd-simulator', spec);
  assert.match(r.caption, /rutile/); assert.match(r.caption, /1\.5406 Å/); assert.match(r.caption, /10–80°/);
  assert.ok(r.facts.length >= 2);
  assert.match(writeCaption('unknown', { actions: [{ id: 'a', label: 'Grid size', params: [{ name: 'value', current: 4 }] }] }).caption, /Grid size: 4/);
});
