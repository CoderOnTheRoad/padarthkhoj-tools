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

// ── v2.0.0: the same choice for relaxation and SCF, so the geometry can match the vibrational run ──
const {generatePWWorkflow,PROTOCOLS}=await import('../src/lib/qeGenerator.js');
test('relaxation and SCF: QE default writes nothing, Off writes .false., other values are refused',()=>{
  for(const protocol of ['relax','scf']){
    for(const setting of [undefined,null,'']) assert.doesNotMatch(generatePWWorkflow(protocol,data,{dftd3_threebody:setting}).files[0].text,/dftd3_threebody/);
    assert.match(generatePWWorkflow(protocol,data,{dftd3_threebody:'.false.'}).files[0].text,/^ {2}dftd3_threebody = \.false\.,/m);
    assert.throws(()=>generatePWWorkflow(protocol,data,{dftd3_threebody:'abc'}),/must be \.true\. or \.false\./);
    assert.doesNotMatch(generatePWWorkflow(protocol,data,{vdw_corr:'"grimme-d2"',dftd3_threebody:'.false.'}).files[0].text,/dftd3_threebody/);
  }
});
test('the vibrational card says single-q and does not promise a phonon dispersion',()=>{
  const {desc}=PROTOCOLS.find(p=>p.id==='phonon');assert.match(desc,/single-q/);assert.doesNotMatch(desc,/dispersion/i);
});
