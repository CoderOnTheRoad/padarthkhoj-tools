import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { parseCIF, exportCIF, markCIFAsP1 } from '../src/lib/cifParser.js';
import { parseCIF as parseVariant, applyCombination } from '../src/lib/cifGenerator.js';
import { cifToQE } from '../src/lib/cifToQE.js';
import { generateQEInput } from '../src/lib/qeGenerator.js';
const cif=readFileSync(new URL('./fixtures/nacl-fm3m.cif',import.meta.url),'utf8');
const counts = atoms => atoms.reduce((result,a) => {const e=a.sym||a.element;result[e]=(result[e]||0)+1;return result;},{});
const sortedPositions = atoms => atoms.map(a=>[a.fx,a.fy,a.fz].join(',')).sort();
test('192 rocksalt operations expand two asymmetric sites to exactly Na4Cl4',()=>{
 const p=parseCIF(cif);
 assert.equal(p.symmetryOperationCount,192);assert.equal(p.asymmetricAtomCount,2);
 assert.deepEqual(counts(p.atoms),{Na:4,Cl:4});
 const expected=['0,0,0','0,0.5,0.5','0.5,0,0.5','0.5,0.5,0','0.5,0.5,0.5','0.5,0,0','0,0.5,0','0,0,0.5'].sort();
 assert.deepEqual(sortedPositions(p.atoms),expected);
 assert.equal(cifToQE(cif,'crystal',10).atomCount,8);
 const qe=generateQEInput('scf',p);
 assert.match(qe,/ibrav\s*= 0,/);assert.match(qe,/CELL_PARAMETERS/);
 assert.equal(p.symmetry.sourceIbrav,2);
});
test('single and all equivalent-site substitutions preserve eight explicit sites through CIF and QE exports',()=>{
 const p=parseVariant(cif),original=parseCIF(cif),na=p.atoms.filter(a=>a.element==='Na');
 for(const selected of [[na[0]],na]){
  const text=applyCombination(p,selected.map(a=>({atomId:a.id,element:'K'})),'NaCl');
  const edited=parseCIF(text);assert.equal(edited.atoms.length,8);assert.equal(edited.symmetryOperationCount,1);
  assert.deepEqual(counts(edited.atoms),selected.length===1?{K:1,Na:3,Cl:4}:{K:4,Cl:4});
  assert.deepEqual(sortedPositions(edited.atoms),sortedPositions(original.atoms));
  for(let i=0;i<8;i++) assert.equal(edited.atoms[i].sym,selected.some(a=>a.id===i)?'K':original.atoms[i].sym);
  assert.equal(parseCIF(exportCIF({cifData:edited})).atoms.length,8);
  const qe=generateQEInput('scf',edited,{useIbrav:false});assert.match(qe,/nat\s*= 8,/);
  assert.equal(cifToQE(text,'angstrom',10).atomCount,8);
 }
});
test('the two originally equivalent positions can receive different replacements',()=>{
 const p=parseVariant(cif),na=p.atoms.filter(a=>a.element==='Na');
 const result=parseCIF(applyCombination(p,[{atomId:na[0].id,element:'K'},{atomId:na[1].id,element:'Li'}],'mixed'));
 assert.deepEqual(counts(result.atoms),{K:1,Li:1,Na:2,Cl:4});
});
test('editor substitution of one expanded site round-trips without restoring its original symmetry',()=>{
 const p=parseCIF(cif);p.atoms[0].sym='K';
 markCIFAsP1(p);assert.equal(p.symmetry.itNumber,1);assert.equal(p.symmetry.ibrav,0);
 const edited=parseCIF(exportCIF({cifData:p}));assert.deepEqual(counts(edited.atoms),{K:1,Na:3,Cl:4});assert.equal(edited.symmetryOperationCount,1);
});

test('both editing interfaces alert on disorder and preserve the previously loaded structure',async()=>{
 const { CifEditorPage }=await import('../src/pages/CifEditor.js');
 const { VisMultiCifGeneratorPage }=await import('../src/pages/VisMultiCifGenerator.js');
 const previousReader=globalThis.FileReader,previousAlert=globalThis.alert,alerts=[];
 const bad=cif.replace('Na1 Na 0 0 0 1','Na1 Na 0 0 0 0.5');
 globalThis.FileReader=class{readAsText(){this.onload({target:{result:bad}});}};
 globalThis.alert=message=>alerts.push(message);
 try{
  const editor=Object.create(CifEditorPage.prototype),previous=parseCIF(cif);editor.appState={cifData:previous};
  editor._loadFile({name:'partial.cif'});assert.equal(editor.appState.cifData,previous);
  const variant=Object.create(VisMultiCifGeneratorPage.prototype);variant._state={parsed:previous};
  variant._loadCif('partial.cif',bad);assert.equal(variant._state.parsed,previous);
  assert.equal(alerts.length,2);assert.ok(alerts.every(message=>message.includes('explicitly ordered')));
 }finally{globalThis.FileReader=previousReader;globalThis.alert=previousAlert;}
});
test('occupancy and disorder are rejected before editing or coordinate conversion',()=>{
 const cases=[cif.replace('Na1 Na 0 0 0 1','Na1 Na 0 0 0 0.5'),cif.replace('Na1 Na 0 0 0 1','Na1 Na 0 0 0 ?'),cif.replace('_atom_site_occupancy','_atom_site_disorder_group\n_atom_site_occupancy').replace('Na1 Na 0 0 0 1','Na1 Na 0 0 0 1 1').replace('Cl1 Cl 0.5 0.5 0.5 1','Cl1 Cl 0.5 0.5 0.5 . 1'),cif.replace('Na1 Na 0 0 0 1','Na1 Na 0 0 0 1\nK1 K 1 0 0 1')];
 for(const text of cases) for(const read of [parseCIF,parseVariant,t=>cifToQE(t,'crystal',8)])assert.throws(()=>read(text),/explicitly ordered/);
});
test('symmetry-generated mixed-species coincidences are rejected',()=>{
 const text=cif.replace('Cl1 Cl 0.5 0.5 0.5 1','Cl1 Cl 0 0.5 0.5 1');
 for(const read of [parseCIF,parseVariant,t=>cifToQE(t,'crystal',8)])assert.throws(()=>read(text),/different species/);
});
test('direct exports reject partial occupancies and invalid substitution selections',()=>{
 const parsed=parseCIF(cif);parsed.atoms[0].occupancy=.5;
 assert.throws(()=>exportCIF({cifData:parsed}),/explicitly ordered/);assert.throws(()=>generateQEInput('scf',parsed),/explicitly ordered/);
 const p=parseVariant(cif);assert.throws(()=>applyCombination(p,[{atomId:99,element:'K'}],'invalid'),/Invalid/);
 assert.throws(()=>applyCombination(p,[{atomId:0,element:'K'},{atomId:0,element:'Li'}],'invalid'),/Invalid/);
});
test('omitted occupancy and an explicit unit value with uncertainty remain supported',()=>{
 for(const text of [cif.replace('_atom_site_occupancy\n','').replace('Na1 Na 0 0 0 1','Na1 Na 0 0 0').replace('Cl1 Cl 0.5 0.5 0.5 1','Cl1 Cl 0.5 0.5 0.5'),cif.replace('Na1 Na 0 0 0 1','Na1 Na 0 0 0 1.0(2)')])assert.equal(parseCIF(text).atoms.length,8);
});

test('non-P1 metadata without operations and Cartesian symmetry inputs request explicit fractional sites',()=>{
 const noOps=cif.replace(/loop_\n_space_group_symop_operation_xyz\n[\s\S]*?\n\nloop_/, 'loop_');
 const cart=cif.replaceAll('_atom_site_fract_', '_atom_site_Cartn_');
 for(const text of [noOps,cart])for(const read of [parseCIF,parseVariant,t=>cifToQE(t,'angstrom',8)])assert.throws(()=>read(text),/explicitly ordered/);
});
