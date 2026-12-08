import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {parseCIF} from '../src/lib/cifParser.js';
import {generateQEInput,generateDOSWorkflow} from '../src/lib/qeGenerator.js';
import {getPseudosForElement} from '../src/data/pseudos.js';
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
  assert.ok(text.includes(getPseudosForElement(element)[0]));
  assert.match(text,/ecutwfc\s*=\s*85/);
  assert.match(text,/ecutrho\s*=\s*680/);
});
test('the settings panel labels unverified defaults and retains an invalid selection visibly',()=>{
  const page=new InputEditorPage(null,{});
  page.files=[{protocolId:'scf',cifData:data,params:{speciesParams:{[element]:{pseudo:'invalid.UPF'}}}}];
  const html=page._renderSidebar();
  assert.match(html,/Invalid selection — choose a catalogue entry/);
  assert.match(html,/The initial catalogue entry is not a recommendation/);
  assert.match(html,/Cutoffs are not read from UPF files/);
});
