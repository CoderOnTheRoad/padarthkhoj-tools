import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {parseCIF} from '../src/lib/cifParser.js';
import {generateQEInput,generateDOSWorkflow} from '../src/lib/qeGenerator.js';
import {defaultPseudo,getPseudosForElement,PSEUDOPOTENTIALS,suggestedPseudoFiles} from '../src/data/pseudos.js';
import {InputEditorPage} from '../src/pages/InputEditor.js';
const data=parseCIF(await readFile(new URL('./fixtures/triclinic.cif',import.meta.url),'utf8'));
const element=data.atoms[0].sym;
const valid=getPseudosForElement(element).at(-1);
test('an explicit valid catalogue selection is preserved and exported warnings explain the scope',()=>{
  const text=generateQEInput('scf',data,{speciesParams:{[element]:{pseudo:valid}}});
  assert.ok(text.includes(valid));
  assert.match(text,/UPF contents and compatibility are not checked/);
  assert.match(text,/Defaults are starting values, not converged recommendations/);
});
test('invalid, empty, null and wrong-element requests fail instead of being silently replaced',()=>{
  const other=element==='O'?'C':'O';
  for(const pseudo of ['not-in-catalogue.UPF','',null,getPseudosForElement(other)[0]]){
    const params={speciesParams:{[element]:{pseudo}}};
    assert.throws(()=>generateQEInput('scf',data,params),/Invalid pseudopotential selection/);
    assert.throws(()=>generateDOSWorkflow(data,params),/Invalid pseudopotential selection/);
  }
});
test('omitted selection retains the labelled catalogue starting entry and user cutoffs remain editable',()=>{
  const text=generateQEInput('scf',data,{ecutwfc:'85',ecutrho:'680'});
  assert.ok(text.includes(defaultPseudo(element)));
  assert.match(text,/ecutwfc\s*=\s*85/);
  assert.match(text,/ecutrho\s*=\s*680/);
});
test('the settings panel labels unverified defaults and retains an invalid selection visibly',()=>{
  const page=Object.create(InputEditorPage.prototype);page.activeIdx=0;
  page.files=[{protocolId:'scf',cifData:data,params:{speciesParams:{[element]:{pseudo:'invalid.UPF'}}}}];
  const html=page._renderSidebar();
  assert.match(html,/Invalid selection — choose a catalogue entry/);
  assert.match(html,/The initial catalogue entry is not a recommendation/);
  assert.match(html,/Cutoffs are not read from UPF files/);
});

// ── v2.0.0: one functional for all starting files, and a warning when the chosen files differ ──
const {mixedFunctionals,pseudoFunctional}=await import('../src/lib/pseudoInfo.js');
const {checkPwInput}=await import('../src/lib/qeInputHelp.js');
const nacl=parseCIF(await readFile(new URL('./fixtures/nacl-fm3m.cif',import.meta.url),'utf8'));
test('every element starts with a scalar-relativistic PBE file from the catalogue',()=>{
  const elements=[...new Set(PSEUDOPOTENTIALS.map(n=>n.match(/^[A-Z][a-z]?(?=[._])/)[0]))];
  assert.equal(elements.length,108);
  for(const el of elements){const file=defaultPseudo(el);assert.ok(getPseudosForElement(el).includes(file),el);assert.equal(pseudoFunctional(file),'PBE',file);assert.doesNotMatch(file,/rel-|star1s/);}
  for(const [el,file] of Object.entries(suggestedPseudoFiles())) assert.equal(defaultPseudo(el),file);
  assert.equal(defaultPseudo('na'),defaultPseudo('Na'));assert.equal(defaultPseudo('Xx'),undefined);
});
test('the functional is read from the file name only',()=>{
  for(const [name,want] of [['Fe.pbe-spn-kjpaw_psl.1.0.0.UPF','PBE'],['Cl.pbesol-n-kjpaw_psl.0.1.UPF','PBEsol'],['Hg.rel-pz-dn-rrkjus_psl.0.2.2.UPF','LDA'],['fe_pbe_v1.5.uspp.F.UPF','PBE'],['Fe_ONCV_PBE-1.2.upf','PBE'],['Al.bp-n-van_ak.UPF','BP86'],['Mn.upf',''],['Fe.UPF',''],[undefined,'']]) assert.equal(pseudoFunctional(name),want,String(name));
  assert.equal(mixedFunctionals([['Na','Na.pbe-x.UPF'],['Mn','Mn.upf']]),'');
});
test('different functionals give a warning in the input, the panel and the input check; same ones do not',()=>{
  const mixed={speciesParams:{Cl:{pseudo:'Cl.pbesol-n-kjpaw_psl.0.1.UPF'}}};
  const text=generateQEInput('scf',nacl,mixed),plain=generateQEInput('scf',nacl);
  assert.match(text,/^! WARNING: .*Na PBE, Cl PBEsol/m);assert.doesNotMatch(plain,/WARNING: pseudo/);
  const found=t=>checkPwInput(t).some(x=>/different functionals/.test(x.text));
  assert.ok(found(text));assert.ok(!found(plain));assert.ok(!found(text.replace('&SYSTEM',"&SYSTEM\n  input_dft = 'PBE',")));
  const page=Object.create(InputEditorPage.prototype);page.activeIdx=0;const html=params=>{page.files=[{protocolId:'scf',cifData:nacl,params}];return page._renderSidebar();};
  assert.match(html(mixed),/data-mixed-pseudos/);assert.doesNotMatch(html({}),/data-mixed-pseudos/);
});
