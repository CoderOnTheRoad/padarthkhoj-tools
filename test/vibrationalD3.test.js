import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {parseCIF} from '../src/lib/cifParser.js';
import {generateQEInput,generateVibrationalWorkflow} from '../src/lib/qeGenerator.js';
const data=parseCIF(await readFile(new URL('./fixtures/triclinic.cif',import.meta.url),'utf8'));
test('D3 vibrational SCF always explicitly uses the supported two-body setting',()=>{
  for(const setting of [undefined,null,false,'.false.','.FALSE.',' .f. ']){
    const w=generateVibrationalWorkflow(data,{vdw_corr:'"dft-d3"',dftd3_threebody:setting});
    assert.equal(w.params.dftd3_threebody,'.false.');
    assert.match(w.files[0].text,/dftd3_threebody\s*=\s*\.false\./);
    assert.match(w.files[0].text,/geometry relaxed with the same two-body-D3/);
    assert.match(w.files[1].text,/Requires dftd3_threebody=\.false\./);
  }
});
test('unsupported three-body or malformed vibrational requests are rejected before export',()=>{
  for(const setting of [true,'.true.','.TRUE.',' .t. ',1,0,'garbage','']){
    assert.throws(()=>generateVibrationalWorkflow(data,{vdw_corr:'"dft-d3"',dftd3_threebody:setting}),/require dftd3_threebody=\.false\./);
  }
});
test('direct phonon SCF generation cannot bypass the D3 restriction',()=>{
  assert.throws(()=>generateQEInput('phonon-scf',data,{vdw_corr:"'dft-d3'",dftd3_threebody:'.true.'}),/three-body second derivatives/);
  assert.match(generateQEInput('phonon-scf',data,{vdw_corr:"'dft-d3'"}),/dftd3_threebody\s*=\s*\.false\./);
});
test('the restriction preserves non-vibrational D3 and non-D3 workflows',()=>{
  const scf=generateQEInput('scf',data,{vdw_corr:'"dft-d3"',dftd3_threebody:'.true.'});
  assert.match(scf,/dftd3_threebody\s*=\s*\.true\./);
  const plain=generateVibrationalWorkflow(data,{vdw_corr:'"none"',dftd3_threebody:'.true.'});
  assert.doesNotMatch(plain.files[0].text,/dftd3_threebody/);
  assert.doesNotMatch(plain.files[2].text,/dftd3_hess/);
  assert.doesNotMatch(plain.files[4].text,/^d3hess\.x/m);
});
