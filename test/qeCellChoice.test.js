// Full or primitive cell in the QE input, checked on the atoms as they are after editing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { exportCIF, parseCIF } from '../src/lib/cifParser.js';
import { applyCombination, parseCIF as parseVariant } from '../src/lib/cifGenerator.js';
import { generateBaderWorkflow, generateBandsWorkflow, generateChargeWorkflow, generateDOSWorkflow, generatePWWorkflow, generateQEInput, generateVibrationalWorkflow, resolveQECell } from '../src/lib/qeGenerator.js';
import { readQEInput } from '../src/lib/structureFormats.js';

const CIF = fs.readFileSync(new URL('./fixtures/nacl-fm3m.cif', import.meta.url), 'utf8');
const nacl = () => parseCIF(CIF);
const count = (atoms, key) => atoms.reduce((out, a) => { out[a[key]] = (out[a[key]] || 0) + 1; return out; }, {});
const written = (cif, params, protocol = 'scf') => {
  const text = generateQEInput(protocol, cif, params), q = readQEInput(text);
  return { text, atoms: count(q.atoms, 'el'), ibrav: Number(text.match(/ibrav\s*=\s*(-?\d+),/)[1]), nat: Number(text.match(/nat\s*=\s*(\d+)/)[1]) };
};
const EDITS = {
  'one Na replaced by K': [cif => { cif.atoms[0].sym = 'K'; }, { K: 1, Na: 3, Cl: 4 }],
  'one Na deleted': [cif => { cif.atoms.splice(0, 1); }, { Na: 3, Cl: 4 }],
  'one Na moved': [cif => { cif.atoms[0].fx += 0.02; }, { Na: 4, Cl: 4 }],
};

test('unedited NaCl: full cell by default, primitive cell on request', () => {
  const full = written(nacl());
  assert.deepEqual([full.ibrav, full.nat, full.atoms], [0, 8, { Na: 4, Cl: 4 }]);
  assert.match(full.text, /CELL_PARAMETERS/);
  const small = written(nacl(), { cellChoice: 'primitive' });
  assert.deepEqual([small.ibrav, small.nat, small.atoms], [2, 2, { Na: 1, Cl: 1 }]);
  assert.match(small.text, /primitive cell, 2 of 8 atoms/);
});

for (const [name, [edit, atoms]] of Object.entries(EDITS)) {
  test(`${name}: every atom is kept and the primitive cell is refused`, () => {
    const cif = nacl(); edit(cif);
    const total = Object.values(atoms).reduce((x, y) => x + y, 0);
    for (const protocol of ['scf', 'relax', 'bands-scf']) {
      const w = written(cif, {}, protocol);
      assert.deepEqual([w.ibrav, w.nat, w.atoms], [0, total, atoms]);
      assert.match(w.text, /no longer follow them/);
    }
    assert.equal(resolveQECell('scf', cif, {}).primitive.available, false);
    assert.throws(() => generateQEInput('scf', cif, { cellChoice: 'primitive' }), /full cell/i);
    assert.throws(() => generateQEInput('scf', cif, { ibrav: 2 }), /does not fit this structure/);
  });
}

test('all four Na replaced: the copies match again, so both cells are possible', () => {
  const cif = nacl(); cif.atoms.forEach(a => { if (a.sym === 'Na') a.sym = 'K'; });
  assert.deepEqual(written(cif).atoms, { K: 4, Cl: 4 });
  assert.deepEqual(written(cif, { cellChoice: 'primitive' }).atoms, { K: 1, Cl: 1 });
});

test('fixing one of four equivalent atoms blocks the primitive cell', () => {
  const cif = nacl(); cif.atoms[0].fixed = true;
  assert.match(resolveQECell('scf', cif, {}).primitive.reason, /fixed/);
});

test('every workflow keeps the edited atoms; bands of the unedited crystal use the primitive cell', () => {
  const edited = nacl(); edited.atoms[0].sym = 'K';
  const flows = c => [generatePWWorkflow('scf', c), generatePWWorkflow('relax', c), generateDOSWorkflow(c), generateChargeWorkflow(c), generateBaderWorkflow(c), generateVibrationalWorkflow(c), generateBandsWorkflow(c)];
  for (const { files } of flows(edited)) for (const f of files.filter(x => /&SYSTEM/.test(x.text))) assert.match(f.text, /nat\s*=\s*8,/, f.filename);
  const bands = generateBandsWorkflow(nacl());
  assert.match(bands.files[0].text, /ibrav\s*=\s*2,/); assert.match(bands.files[1].text, /ibrav\s*=\s*2,/);
  assert.equal(bands.params.bandWarning, '');
  const folded = generateBandsWorkflow(nacl(), { ...bands.params, cellChoice: 'full' });
  assert.match(folded.files[1].text, /nat\s*=\s*8,/); assert.match(folded.params.bandWarning, /4 primitive cells/);
  assert.equal(folded.params.bandPathReset, true);
});

test('two atoms on one position stop the input', () => {
  const cif = nacl(); Object.assign(cif.atoms[1], { fx: 1, fy: 0, fz: 0 });   // = atom 0 through the periodic boundary
  assert.throws(() => generateQEInput('scf', cif), /same position/);
});

test('a plain P1 box keeps its own ibrav and all atoms', () => {
  const cif = parseCIF("data_x\n_cell_length_a 20\n_cell_length_b 20\n_cell_length_c 20\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nC1 C 0.5 0.5 0.5\nO1 O 0.5 0.5 0.5564\n");
  const w = written(cif);
  assert.deepEqual([w.ibrav, w.nat], [1, 2]);
});

test('generated variants replace only the chosen site and are saved as P1', () => {
  const parsed = parseVariant(CIF), na = parsed.atoms.filter(a => a.element === 'Na');
  for (const [sites, atoms] of [[[na[0]], { Na: 3, K: 1, Cl: 4 }], [na, { K: 4, Cl: 4 }]]) {
    const out = parseCIF(applyCombination(parsed, sites.map(a => ({ atomId: a.id, element: 'K' })), 'NaCl.cif'));
    assert.deepEqual(count(out.atoms, 'sym'), atoms);
    assert.equal(out.symmetryOperationCount, 1);
    out.atoms.forEach((a, i) => ['fx', 'fy', 'fz'].forEach(k => assert.ok(Math.abs(a[k] - parsed.atoms[i][{ fx: 'x', fy: 'y', fz: 'z' }[k]]) < 1e-9)));
  }
  assert.throws(() => applyCombination(parsed, [{ atomId: 99, element: 'K' }], 'x'), /Invalid/);
});

test('an edited structure saved from the editor reads back with the same atoms', () => {
  const cif = nacl(); cif.atoms[0].sym = 'K';
  const text = exportCIF({ cifData: cif }), back = parseCIF(text);
  assert.match(text, /'P 1'/);
  assert.deepEqual(count(back.atoms, 'sym'), { K: 1, Na: 3, Cl: 4 });
});
