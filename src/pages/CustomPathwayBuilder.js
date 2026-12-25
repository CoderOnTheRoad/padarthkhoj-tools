import { addTestButton } from '../lib/uiKit.js';
import { STRUCTURE_ACCEPT, structureAsCIF } from '../lib/structureLoader.js';
import { IntermediatePlacementViewer } from '../components/IntermediatePlacementViewer.js';
import { ElementKeyOverlay, viewerElements } from '../components/ElementKeyOverlay.js';
import { exportZIP, parseCIF } from '../lib/cifGenerator.js';
import { escapeHTML } from '../lib/html.js';
import { CUSTOM_PATHWAY_FORMAT, parseCustomPathwayJSON, serializeCustomPathway, templateFromCIF, validateCustomPathway } from '../lib/customPathway.js';
import { anglesFromDirection, buildIntermediateCIF, directionFromAngles, evaluatePlacement, evaluatePlacementVolume, placeAnchoredIntermediate } from '../lib/intermediateMaker.js';

import { refuseUnordered } from '../components/OrderedStructureDialog.js';
import { requireOrdered } from '../lib/cifOrdering.js';
import { showMessage } from '../lib/notify.js';
import { UndoStack, bindUndoKeys, downloadProject, parseProject, projectButtons, undoButtons } from '../lib/undoProject.js';
import { autoControlsTool } from '../lib/assistant/tools/autoControls.js';

const ASSIST = autoControlsTool();   // ✦ Assistant: this page's own controls as actions
const readText = file => new Promise((resolve, reject) => { const reader=new FileReader(); reader.onload=event=>resolve(event.target.result); reader.onerror=()=>reject(new Error(`Could not read ${file.name}`)); reader.readAsText(file); });
const cloneDirection = value => ({ x:value.x, y:value.y, z:value.z });
const download = (content, filename, type='application/json') => { const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([content],{type})); a.download=filename; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000); };
const safeBase = value => String(value || 'custom_pathway').replace(/\.[^.]+$/,'').replace(/[^A-Za-z0-9._-]+/g,'_');

export class CustomPathwayBuilderPage {
  /** ✦ Assistant: the page's visible settings and buttons (read from the page), applied like clicks. */
  assistantSpec() { return ASSIST.spec(this); }
  assistantApply(changes) { return ASSIST.apply(this, changes); }
  constructor(container) {
    this.container=container; this.pathway={name:'',intermediates:[]}; this.draft=null; this.draftBinding=-1; this.moleculeQueue=[]; this.dirty=false; this.pathwayExpanded=false;
    this.mode='builder'; this.parsed=null; this.filename='catalyst.cif'; this.activeIndex=-1; this.stage='surface'; this.viewLocked=false;
    this.anchor={distance:1.8,direction:directionFromAngles(0,60)}; this.clearanceRadius=1.2; this.minimumDistance=1.6; this.showClearance=true;
    this.templateId=''; this.placements=new Map(); this.generated=false; this.viewer=null;
    this._themeListener=event=>this.viewer?.setTheme(event.detail.isLight);
    this._beforeUnload=event=>{ if(!this.dirty)return; event.preventDefault(); event.returnValue=''; };
    window.addEventListener('theme-changed',this._themeListener); window.addEventListener('beforeunload',this._beforeUnload);
  }

  render() {
    this.container.innerHTML=`<div class="im-layout cpb-layout">
      <section class="im-viewer"><canvas id="cpb-canvas"></canvas>
        <div class="im-upload" id="cpb-empty"><div class="cpb-empty-card"><div class="im-drop-icon">⌬</div><strong>Build a reusable adsorption pathway</strong><span>Upload molecule-only CIF files, then click the atom that attaches to the catalyst.</span></div></div>
        <div class="im-hud" id="cpb-hud" hidden><span id="cpb-file-label"></span><span id="cpb-selection-label">Select a binding atom</span></div>
        <div class="im-view-help pk-hint" id="cpb-help" hidden tabindex="0" aria-label="Mouse controls">Rotate, pan and zoom<br>Click one atom to mark the binding atom</div>
      </section>
      <aside class="im-panel cpb-panel"><header><h2>Custom Pathway Designer</h2><p>Reusable user-defined molecular pathways</p></header><div class="pk-undo-bar im-undo-bar" data-undo-slot></div>
        <div class="cpb-warning">⚠ Work on this page is not kept when you refresh or close the tab. <strong>Save the project</strong> (pathway, catalyst and placements) or export the pathway JSON first.</div>
        <div id="cpb-builder">
          <div class="im-section"><h3>1. Pathway definition</h3><label>Pathway name<input id="cpb-path-name" type="text" placeholder="e.g. CO₂ to formate"></label>
            <div class="cpb-multi-drop" id="cpb-multi-drop"><strong>Drop one or more intermediate structures here (CIF, XYZ, MOL, XSF, POSCAR, QE)</strong><span>Each molecule will open in sequence for binding-atom selection.</span><label class="btn btn-primary">Choose files<input id="cpb-molecule-file" type="file" accept="${STRUCTURE_ACCEPT}" multiple hidden></label></div><div class="cpb-queue-summary" id="cpb-queue-summary" hidden></div>
            <label class="btn btn-ghost im-wide">Import pathway JSON<input id="cpb-import" type="file" accept=".json,application/json" hidden></label>
          </div>
          <div class="im-section" id="cpb-draft" hidden><h3>2. Choose attachment atom</h3><p class="im-lock-note">Click the atom in the 3D molecule that must attach directly to the catalyst active site.</p><label>Intermediate name<input id="cpb-intermediate-name" type="text" placeholder="e.g. HCOO*"></label><div class="im-status waiting" id="cpb-binding-status">No binding atom selected.</div><button class="btn btn-primary im-wide" id="cpb-add" disabled>Add intermediate to pathway</button></div>
          <div class="im-section"><h3>3. Ordered pathway</h3><div class="cpb-list" id="cpb-list"><p class="cpb-list-empty">No intermediates added yet.</p></div>
            <div class="cpb-file-actions"><button class="btn btn-ghost" id="cpb-export" disabled>Export pathway JSON</button><button class="btn btn-primary" id="cpb-use" disabled>Use with catalyst →</button></div>
          </div>
        </div>
        <div id="cpb-placement" hidden>
          <div class="im-stepper"><span data-step="surface" class="active">1 Surface</span><span data-step="anchor">2 Anchor</span><span data-step="place">3 Pathway</span></div>
          <div class="im-stage" data-stage="surface"><div class="im-section"><h3>1. Catalyst surface</h3><label class="btn btn-primary im-wide">Upload catalyst structure<input id="cpb-catalyst-file" type="file" accept="${STRUCTURE_ACCEPT}" hidden></label><p class="im-lock-note">After loading, click exactly one catalyst atom as the active site.</p><div class="im-view-actions"><button class="btn btn-ghost" id="cpb-reset-site" disabled>Reset site</button><button class="btn btn-primary" id="cpb-lock" disabled>Lock view</button></div><button class="btn btn-primary im-wide" id="cpb-to-anchor" disabled>Continue to anchor</button><button class="btn btn-ghost im-wide" id="cpb-back-builder">← Edit pathway</button></div></div>
          <div class="im-stage" data-stage="anchor" hidden><div class="im-section"><h3>2. Adsorption anchor</h3><button class="btn btn-ghost im-wide" id="cpb-anchor-lock">Unlock view</button><label>Active site → binding atom<div class="im-range"><input id="cpb-distance-range" type="range" min="1" max="4" step=".01" value="1.8"><input id="cpb-distance" type="number" min=".1" max="10" step=".01" value="1.80"><span>Å</span></div></label><label>Clearance radius<div class="im-range"><input id="cpb-clearance" type="range" min=".3" max="4" step=".05" value="1.2"><input id="cpb-clearance-number" type="number" min=".1" max="10" step=".05" value="1.20"><span>Å</span></div></label><div class="im-angle-grid"><label>Azimuth °<input id="cpb-azimuth" type="number" value="0"></label><label>Elevation °<input id="cpb-elevation" type="number" value="60"></label></div><div class="im-view-actions"><button class="btn btn-ghost" id="cpb-back-surface">Back</button><button class="btn btn-primary" id="cpb-confirm-anchor">Use anchor</button></div><div class="im-status waiting" id="cpb-anchor-status"></div></div></div>
          <div class="im-stage" data-stage="place" hidden><div class="im-section"><h3>3. Generate pathway</h3><button class="btn btn-ghost im-wide" id="cpb-place-lock">Unlock view</button><p class="im-lock-note">Molecular axes are aligned outward from the selected site. Verify every structure before calculation.</p><button class="btn btn-primary im-wide" id="cpb-generate">Generate all intermediates</button><div id="cpb-tools" hidden><div class="im-path" id="cpb-path"></div><label>Preview<select id="cpb-template"></select></label><div class="im-angle-grid"><label>Twist °<input id="cpb-twist" type="number" value="0"></label><label>Tilt °<input id="cpb-tilt" type="number" min="-90" max="90" value="0"></label></div><label>Collision threshold<div class="im-range"><input id="cpb-min-distance" type="number" min=".1" max="5" step=".05" value="1.60"><span>Å</span></div></label><div class="im-view-actions"><button class="btn btn-ghost" id="cpb-toggle-clearance">Hide clearance</button><button class="btn btn-ghost" id="cpb-apply-all">Apply to all</button></div><div class="im-status waiting" id="cpb-status"></div></div><button class="btn btn-ghost im-wide" id="cpb-back-anchor">Back to anchor</button></div><div class="im-actions"><button class="btn btn-ghost" id="cpb-download" disabled>Download preview CIF</button><button class="btn btn-primary" id="cpb-download-all" disabled>Download all ZIP</button></div></div>
        </div>
      </aside></div>`;
    this.viewer=new IntermediatePlacementViewer(this.container.querySelector('#cpb-canvas'));this._setupElementKey('cpb');
    // tool rail: Undo uses this page's history; Move and Delete open the structure in the Builder
    this.viewer.editHooks={undo:()=>this.undo?.undo(),canUndo:()=>Boolean(this.undo?.canUndo)};
    this.viewer.onSelectionChange=indices=>this._selectionChanged(indices[0]??-1);
    this.viewer.onAnchorMove=direction=>{this._currentState().direction=cloneDirection(direction);this.anchor.direction=cloneDirection(direction);this._syncAnchor();this._updatePlacement();};
    this._bind(); this._renderList(); this._setupUndo();
    {
      const q = s => this.container.querySelector(s);
      addTestButton(q('#cpb-multi-drop'), { files: ['CO.cif', 'OOH.cif', 'NH3.cif'], input: q('#cpb-molecule-file'), where: 'append', label: 'Load test molecules (CO, OOH, NH₃)' });
      addTestButton(q('#cpb-catalyst-file')?.closest('label'), { files: ['halfc1.cif'], input: q('#cpb-catalyst-file'), label: 'Load test catalyst' });
    }
  }

  _bind() {
    const q=s=>this.container.querySelector(s);
    q('#cpb-path-name').addEventListener('input',event=>{this.pathway.name=event.target.value;this._markDirty();this._updateBuilderButtons();this.undoBuild.recordSoon(600);});
    q('#cpb-molecule-file').addEventListener('change',event=>{this._enqueueMolecules(event.target.files);event.target.value='';});
    const multiDrop=q('#cpb-multi-drop');
    multiDrop.addEventListener('dragover',event=>{event.preventDefault();multiDrop.classList.add('drag');});
    multiDrop.addEventListener('dragleave',()=>multiDrop.classList.remove('drag'));
    multiDrop.addEventListener('drop',event=>{event.preventDefault();multiDrop.classList.remove('drag');this._enqueueMolecules(event.dataTransfer.files);});
    q('#cpb-import').addEventListener('change',event=>this._importJSON(event.target.files[0]));
    q('#cpb-add').addEventListener('click',()=>this._addDraft()); q('#cpb-export').addEventListener('click',()=>this._exportJSON()); q('#cpb-use').addEventListener('click',()=>this._startPlacement());
    q('#cpb-list').addEventListener('click',event=>this._listAction(event));
    q('#cpb-catalyst-file').addEventListener('change',event=>this._loadCatalyst(event.target.files[0])); q('#cpb-reset-site').addEventListener('click',()=>this._resetSite());
    ['#cpb-lock','#cpb-anchor-lock','#cpb-place-lock'].forEach(s=>q(s).addEventListener('click',()=>this._setLocked(!this.viewLocked)));
    q('#cpb-to-anchor').addEventListener('click',()=>{this._setLocked(true);this._setStage('anchor');this._updatePlacement();}); q('#cpb-back-surface').addEventListener('click',()=>{this._setStage('surface');this._setLocked(false);this.viewer.clearPlacement();}); q('#cpb-confirm-anchor').addEventListener('click',()=>{this._setStage('place');this._updatePlacement();}); q('#cpb-back-anchor').addEventListener('click',()=>{this._setStage('anchor');this._updatePlacement();}); q('#cpb-back-builder').addEventListener('click',()=>this._returnBuilder());
    [['#cpb-distance',v=>this.anchor.distance=Math.max(.1,Number(v)||1.8)],['#cpb-distance-range',v=>this.anchor.distance=Number(v)],['#cpb-clearance',v=>this.clearanceRadius=Number(v)],['#cpb-clearance-number',v=>this.clearanceRadius=Math.max(.1,Number(v)||1.2)],['#cpb-azimuth',v=>{const a=anglesFromDirection(this.anchor.direction);this.anchor.direction=directionFromAngles(Number(v)||0,a.elevation);}],['#cpb-elevation',v=>{const a=anglesFromDirection(this.anchor.direction);this.anchor.direction=directionFromAngles(a.azimuth,Number(v)||0);}]].forEach(([s,fn])=>q(s).addEventListener('input',event=>{fn(event.target.value);this._syncAnchor();this._updatePlacement();}));
    q('#cpb-generate').addEventListener('click',()=>this._generate()); q('#cpb-template').addEventListener('change',event=>{this.templateId=event.target.value;this._syncPath();this._updatePlacement();}); q('#cpb-path').addEventListener('click',event=>{const button=event.target.closest('[data-template]');if(button){this.templateId=button.dataset.template;q('#cpb-template').value=this.templateId;this._syncPath();this._updatePlacement();}});
    q('#cpb-twist').addEventListener('input',event=>{this._currentState().twist=Number(event.target.value)||0;this._updatePlacement();});q('#cpb-tilt').addEventListener('input',event=>{this._currentState().tilt=Number(event.target.value)||0;this._updatePlacement();});q('#cpb-min-distance').addEventListener('input',event=>{this.minimumDistance=Math.max(.1,Number(event.target.value)||1.6);this._updatePlacement();});q('#cpb-toggle-clearance').addEventListener('click',()=>{this.showClearance=!this.showClearance;q('#cpb-toggle-clearance').textContent=this.showClearance?'Hide clearance':'Show clearance';this._updatePlacement();});q('#cpb-apply-all').addEventListener('click',()=>this._applyAll());q('#cpb-download').addEventListener('click',()=>this._downloadCurrent());q('#cpb-download-all').addEventListener('click',()=>this._downloadAll());
  }

  _markDirty(){this.dirty=true;}

  // ── Undo / redo (one history for the pathway list, one for the placement) and project files ──
  _pathwayState(){return{name:this.pathway.name,intermediates:JSON.parse(JSON.stringify(this.pathway.intermediates))};}
  _applyPathwayState(st){this.pathway={name:String(st.name||''),intermediates:st.intermediates||[]};this.container.querySelector('#cpb-path-name').value=this.pathway.name;this._renderList();}
  _placementState(){return{stage:this.stage,activeIndex:this.activeIndex,anchor:{distance:this.anchor.distance,direction:cloneDirection(this.anchor.direction)},clearanceRadius:this.clearanceRadius,minimumDistance:this.minimumDistance,showClearance:this.showClearance,generated:this.generated,templateId:this.templateId,placements:Object.fromEntries([...this.placements].map(([k,v])=>[k,{...v,direction:cloneDirection(v.direction)}]))};}
  _applyPlacementState(st){
    if(!this.parsed)return;
    const q=x=>this.container.querySelector(x),items=this.pathway.intermediates;
    this.anchor={distance:Number(st.anchor?.distance)||1.8,direction:cloneDirection(st.anchor?.direction||directionFromAngles(0,60))};
    this.clearanceRadius=Number(st.clearanceRadius)||1.2;this.minimumDistance=Number(st.minimumDistance)||1.6;this.showClearance=st.showClearance!==false;
    this.activeIndex=Number.isInteger(st.activeIndex)&&st.activeIndex<this.parsed.atoms.length?st.activeIndex:-1;
    this.placements=new Map(Object.entries(st.placements||{}).filter(([id])=>items.some(t=>t.id===id)).map(([id,v])=>[id,{distance:Number(v.distance)||1.8,direction:cloneDirection(v.direction),twist:Number(v.twist)||0,tilt:Number(v.tilt)||0}]));
    this.generated=Boolean(st.generated)&&this.activeIndex>=0&&items.length>0&&items.every(t=>this.placements.has(t.id));
    this._renderPath();
    this.templateId=items.some(t=>t.id===st.templateId)?st.templateId:items[0]?.id||'';
    q('#cpb-template').value=this.templateId;
    q('#cpb-tools').hidden=!this.generated;q('#cpb-download').disabled=!this.generated;q('#cpb-download-all').disabled=!this.generated;
    q('#cpb-toggle-clearance').textContent=this.showClearance?'Hide clearance':'Show clearance';q('#cpb-min-distance').value=this.minimumDistance.toFixed(2);
    this.viewer.selectActive(this.activeIndex);
    const stage=this.activeIndex<0?'surface':['surface','anchor','place'].includes(st.stage)?st.stage:'surface';
    this._setStage(stage);
    if(stage!=='surface')this._setLocked(true);else{this._setLocked(false);this.viewer.clearPlacement();}
    this._syncAnchor();this._syncPath();this._updateSurface();
    if(stage!=='surface')this._updatePlacement();
  }
  _setupUndo(){
    const onChange=()=>this._undoUi?.update();
    this.undoBuild=new UndoStack({capture:()=>this._pathwayState(),restore:st=>{this._applyPathwayState(st);this._markDirty();},onChange});
    this.undoPlace=new UndoStack({capture:()=>this._placementState(),restore:st=>this._applyPlacementState(st),onChange});
    const active=()=>(this.mode==='builder'?this.undoBuild:this.undoPlace);
    this.undo={undo:()=>active().undo(),redo:()=>active().redo(),get canUndo(){return active().canUndo;},get canRedo(){return active().canRedo;}};
    this._undoUi=undoButtons(this.undo,{className:'btn btn-ghost'});
    this.container.querySelector('[data-undo-slot]').append(this._undoUi.el,projectButtons({className:'btn btn-ghost',onSave:()=>this._saveProject(),onOpen:(text,file)=>this._openProject(text,file)}));
    this._unbindKeys=bindUndoKeys(this.container,this.undo);
    this.undoBuild.reset();this.undoPlace.reset();
  }
  _saveProject(){
    if(!this.pathway.intermediates.length&&!this.pathway.name.trim()){showMessage('Nothing to save yet: add intermediates first.','warning');return;}
    const data={pathway:this._pathwayState(),mode:this.mode,catalyst:this.mode==='placement'&&this.parsed?{name:this.filename,cif:this.catalystCif}:null,placement:this.mode==='placement'&&this.parsed?this._placementState():null};
    const name=downloadProject('custom-pathway',data,`${safeBase(this.pathway.name||'custom')}_pathway`);
    this.dirty=false;showMessage(`Saved ${name}.`,'success');
  }
  _openProject(text,file){
    try{
      let obj=null;try{obj=JSON.parse(text);}catch{/* reported by parseProject */}
      if(obj?.format===CUSTOM_PATHWAY_FORMAT){this._importText(text);return;}   // a pathway JSON exported earlier
      const {data}=parseProject(text,'custom-pathway');
      const raw=data.pathway||{};
      const pathway=raw.intermediates?.length?validateCustomPathway({format:CUSTOM_PATHWAY_FORMAT,version:1,pathway:{name:raw.name||'pathway',intermediates:raw.intermediates}}):{name:'',intermediates:[]};
      pathway.name=String(raw.name||'');
      if(this.mode==='placement')this._returnBuilder();
      this.draft=null;this.moleculeQueue=[];this._renderQueue();this.container.querySelector('#cpb-draft').hidden=true;
      this._applyPathwayState(pathway);this.undoBuild.reset();
      if(data.mode==='placement'&&data.catalyst?.cif&&pathway.intermediates.length&&pathway.name){
        this._startPlacement();this._openCatalyst(data.catalyst.name||'catalyst.cif',data.catalyst.cif);
        this._applyPlacementState(data.placement||{});this.undoPlace.reset();
      }
      this.dirty=false;this._undoUi.update();
      showMessage(`Opened ${file?.name||'the project'}: ${pathway.intermediates.length} intermediate${pathway.intermediates.length===1?'':'s'}${data.mode==='placement'&&data.catalyst?' with the catalyst and placements':''}.`,'success');
    }catch(error){showMessage(error.message);}
  }
  _enqueueMolecules(fileList){const files=[...fileList],valid=files.filter(file=>/\.(cif|vasp|poscar|contcar|in|pwi|out|pwo|log|txt|xsf|axsf|xyz|extxyz|mol|sdf|sd)$/i.test(file.name)||/^(POSCAR|CONTCAR)/i.test(file.name));if(valid.length!==files.length)showMessage(`${files.length-valid.length} file(s) that are not structure files were skipped.`,'warning');this.moleculeQueue.push(...valid);this._renderQueue();this._updateBuilderButtons();if(!this.draft)this._loadNextMolecule();}
  _loadNextMolecule(){const file=this.moleculeQueue.shift();this._renderQueue();if(file)this._loadMolecule(file);}
  _renderQueue(){const host=this.container.querySelector('#cpb-queue-summary');if(!host)return;host.hidden=!this.moleculeQueue.length;if(!this.moleculeQueue.length){host.innerHTML='';return;}host.innerHTML=`<strong>${this.moleculeQueue.length} intermediate${this.moleculeQueue.length===1?'':'s'} waiting</strong><span>${this.moleculeQueue.slice(0,3).map(file=>escapeHTML(file.name)).join(' · ')}${this.moleculeQueue.length>3?` · +${this.moleculeQueue.length-3} more`:''}</span>`;}
  async _loadMolecule(file){if(!file)return;let text='';try{text=structureAsCIF(file.name,await readText(file)).text;const parsed=parseCIF(text);if(!parsed.atoms.length)throw new Error('No atoms found in the CIF.');requireOrdered(parsed);this.draft={parsed,filename:file.name};this.draftBinding=-1;this._updateBuilderButtons();this.viewer.buildStructure(parsed);this.container.querySelector('#cpb-empty').hidden=true;this.container.querySelector('#cpb-hud').hidden=false;this.container.querySelector('#cpb-help').hidden=false;this.container.querySelector('#cpb-file-label').textContent=`${file.name} · ${parsed.atoms.length} atoms${this.moleculeQueue.length?` · ${this.moleculeQueue.length} queued`:''}`;this.container.querySelector('#cpb-selection-label').textContent='Select a binding atom';this.container.querySelector('#cpb-draft').hidden=false;this.container.querySelector('#cpb-intermediate-name').value=safeBase(file.name);this.container.querySelector('#cpb-add').disabled=true;}catch(error){if(error.code==='ORDERING_REQUIRED')refuseUnordered(error,{name:file.name,text,onUse:(name,cif)=>{this.moleculeQueue.unshift(new File([cif],name));this._renderQueue();if(!this.draft)this._loadNextMolecule();}});else showMessage(`${file.name}: ${error.message}`);this._loadNextMolecule();}}
  _selectionChanged(index){if(this.mode==='builder'){if(!this.draft)return;this.draftBinding=index;const atom=this.draft.parsed.atoms[index];this.container.querySelector('#cpb-selection-label').textContent=`Binding atom: ${atom.element} ${index+1}`;this.container.querySelector('#cpb-binding-status').className='im-status valid';this.container.querySelector('#cpb-binding-status').textContent=`Selected ${atom.element}, atom ${index+1}. It will be placed at the adsorption anchor.`;this.container.querySelector('#cpb-add').disabled=false;}else{this.activeIndex=index;this._updateSurface();}}
  _addDraft(){try{const label=this.container.querySelector('#cpb-intermediate-name').value.trim();if(this.pathway.intermediates.some(item=>item.label.toLowerCase()===label.toLowerCase()))throw new Error(`An intermediate named “${label}” already exists.`);const template=templateFromCIF(this.draft.parsed,this.draftBinding,{name:label,sourceFilename:this.draft.filename});this.pathway.intermediates.push(template);this._markDirty();this.undoBuild.record();this.container.querySelector('#cpb-draft').hidden=true;this.draft=null;this._renderList();if(this.moleculeQueue.length){this._loadNextMolecule();}else{this.viewer.buildStructure({atoms:[],lattMat:null});this.container.querySelector('#cpb-empty').hidden=false;this.container.querySelector('#cpb-hud').hidden=true;this.container.querySelector('#cpb-help').hidden=true;}}catch(error){showMessage(error.message);}}
  _renderList(){const list=this.container.querySelector('#cpb-list'),items=this.pathway.intermediates;if(!items.length)list.innerHTML='<p class="cpb-list-empty">No intermediates added yet.</p>';else{const visible=this.pathwayExpanded?items:items.slice(0,5);list.innerHTML=visible.map((item,index)=>`<div class="cpb-list-item"><span class="cpb-order">${index+1}</span><div><strong>${escapeHTML(item.label)}</strong><small>${escapeHTML(item.sourceFilename)} · binding ${item.atoms[item.bindingAtom].element} ${item.bindingAtom+1}</small></div><button data-action="up" data-index="${index}" title="Move up">↑</button><button data-action="down" data-index="${index}" title="Move down">↓</button><button data-action="delete" data-index="${index}" title="Delete">×</button></div>`).join('')+(items.length>5?`<button class="cpb-list-toggle" data-action="toggle-list">${this.pathwayExpanded?'Show less':`View all ${items.length} intermediates`}</button>`:'');}this._updateBuilderButtons();}
  _listAction(event){const button=event.target.closest('[data-action]');if(!button)return;const action=button.dataset.action;if(action==='toggle-list'){this.pathwayExpanded=!this.pathwayExpanded;this._renderList();return;}const index=Number(button.dataset.index),items=this.pathway.intermediates;if(action==='delete')items.splice(index,1);if(action==='up'&&index>0)[items[index-1],items[index]]=[items[index],items[index-1]];if(action==='down'&&index<items.length-1)[items[index+1],items[index]]=[items[index],items[index+1]];this._markDirty();this._renderList();this.undoBuild.record();}
  _updateBuilderButtons(){const valid=this.pathway.name.trim()&&this.pathway.intermediates.length;this.container.querySelector('#cpb-export').disabled=!valid;this.container.querySelector('#cpb-use').disabled=!valid||Boolean(this.draft)||this.moleculeQueue.length>0;}
  async _importJSON(file){if(!file)return;try{const text=await readText(file);let obj=null;try{obj=JSON.parse(text);}catch{/* reported below */}if(obj?.format==='padarthkhoj-project'){this._openProject(text,file);return;}this._importText(text);}catch(error){showMessage(error.message);}finally{this.container.querySelector('#cpb-import').value='';}}
  _importText(text){this.pathway=parseCustomPathwayJSON(text);this.container.querySelector('#cpb-path-name').value=this.pathway.name;this._markDirty();this._renderList();this.undoBuild.record();showMessage(`Imported “${this.pathway.name}” with ${this.pathway.intermediates.length} intermediates.`);}
  _exportJSON(){try{download(serializeCustomPathway(this.pathway),`${safeBase(this.pathway.name)}.pathway.json`);this.dirty=false;}catch(error){showMessage(error.message);}}
  _startPlacement(){this.mode='placement';this.undoPlace?.reset();this.viewer.buildStructure({atoms:[],lattMat:null});this.container.querySelector('#cpb-builder').hidden=true;this.container.querySelector('#cpb-placement').hidden=false;this.container.querySelector('#cpb-empty').innerHTML='<div class="cpb-empty-card"><div class="im-drop-icon">◉</div><strong>Upload a catalyst CIF</strong><span>Then select the atom that acts as the adsorption site.</span></div>';this.container.querySelector('#cpb-empty').hidden=false;this.container.querySelector('#cpb-hud').hidden=true;this.container.querySelector('#cpb-help').hidden=true;this._renderPath();this._setStage('surface');}
  _returnBuilder(){this.mode='builder';this._undoUi?.update();this.parsed=null;this.activeIndex=-1;this._setLocked(false);this.viewer.buildStructure({atoms:[],lattMat:null});this.container.querySelector('#cpb-placement').hidden=true;this.container.querySelector('#cpb-builder').hidden=false;this.container.querySelector('#cpb-empty').innerHTML='<div class="cpb-empty-card"><div class="im-drop-icon">⌬</div><strong>Build a reusable adsorption pathway</strong><span>Upload molecule-only CIF files, then click the atom that attaches to the catalyst.</span></div>';this.container.querySelector('#cpb-empty').hidden=false;this.container.querySelector('#cpb-hud').hidden=true;this.container.querySelector('#cpb-help').hidden=true;}
  async _loadCatalyst(file){if(!file)return;let text='';try{text=structureAsCIF(file.name,await readText(file)).text;this._openCatalyst(file.name,text);this._setLocked(false);this._setStage('surface');this._updateSurface();this.undoPlace.reset();}catch(error){if(error.code==='ORDERING_REQUIRED')refuseUnordered(error,{name:file.name,text,onUse:(name,cif)=>this._loadCatalyst(new File([cif],name))});else showMessage(error.message);}}
  _openCatalyst(name,text){const parsed=parseCIF(text);if(!parsed.atoms.length)throw new Error('No atoms found in the catalyst CIF.');requireOrdered(parsed);this.parsed=parsed;this.catalystCif=text;this.filename=name;this.activeIndex=-1;this.generated=false;this.placements.clear();this.viewer.buildStructure(parsed);this.container.querySelector('#cpb-empty').hidden=true;this.container.querySelector('#cpb-hud').hidden=false;this.container.querySelector('#cpb-help').hidden=false;this.container.querySelector('#cpb-file-label').textContent=`${name} · ${parsed.atoms.length} atoms`;this.container.querySelector('#cpb-selection-label').textContent='Select the active-site atom';}
  _setStage(stage){this.stage=stage;if(this.mode==='placement')this.undoPlace?.recordSoon(150);this.container.querySelectorAll('#cpb-placement [data-stage]').forEach(node=>node.hidden=node.dataset.stage!==stage);this.container.querySelectorAll('#cpb-placement [data-step]').forEach(node=>node.classList.toggle('active',node.dataset.step===stage));}
  _setLocked(locked){this.viewLocked=Boolean(locked&&this.activeIndex>=0);this.viewer.setViewLocked(this.viewLocked);['#cpb-lock','#cpb-anchor-lock','#cpb-place-lock'].forEach(s=>{const b=this.container.querySelector(s);b.textContent=this.viewLocked?'Unlock view':'Lock view';});}
  _resetSite(){this._setLocked(false);this.activeIndex=-1;this.viewer.activeIndex=-1;this.viewer.clearSelection();this.viewer.clearPlacement();this._updateSurface();}
  _updateSurface(){if(this.parsed)this.undoPlace?.recordSoon(150);const has=this.activeIndex>=0;this.container.querySelector('#cpb-reset-site').disabled=!has;this.container.querySelector('#cpb-lock').disabled=!has;this.container.querySelector('#cpb-to-anchor').disabled=!has;if(this.parsed)this.container.querySelector('#cpb-selection-label').textContent=has?`Active site: ${this.parsed.atoms[this.activeIndex].element} ${this.activeIndex+1}`:'Select the active-site atom';}
  _syncAnchor(){const a=anglesFromDirection(this.anchor.direction);this.container.querySelector('#cpb-distance').value=this.anchor.distance.toFixed(2);this.container.querySelector('#cpb-distance-range').value=this.anchor.distance;this.container.querySelector('#cpb-clearance').value=this.clearanceRadius;this.container.querySelector('#cpb-clearance-number').value=this.clearanceRadius.toFixed(2);this.container.querySelector('#cpb-azimuth').value=a.azimuth.toFixed(1);this.container.querySelector('#cpb-elevation').value=a.elevation.toFixed(1);}
  _renderPath(){const items=this.pathway.intermediates;this.templateId=items[0]?.id||'';this.container.querySelector('#cpb-path').innerHTML=items.map(item=>`<button data-template="${escapeHTML(item.id)}">${escapeHTML(item.label)}</button>`).join('<span>→</span>');this.container.querySelector('#cpb-template').innerHTML=items.map(item=>`<option value="${escapeHTML(item.id)}">${escapeHTML(item.label)}</option>`).join('');}
  _template(){return this.pathway.intermediates.find(item=>item.id===this.templateId)||this.pathway.intermediates[0];}
  _currentState(){if(!this.generated)return {distance:this.anchor.distance,direction:this.anchor.direction,twist:0,tilt:0};return this.placements.get(this.templateId)||this.placements.values().next().value;}
  _placement(){const state=this._currentState(),atoms=placeAnchoredIntermediate(this._template(),this.parsed.atoms[this.activeIndex],state),collision=evaluatePlacement(this.parsed.atoms,atoms,this.activeIndex,this.minimumDistance),volume=evaluatePlacementVolume(this.parsed.atoms,atoms,this.activeIndex,this.clearanceRadius);return{state,atoms,collision,volume,valid:collision.valid&&volume.catalystAtomsInside===0};}
  _updatePlacement(){if(!this.parsed||this.activeIndex<0)return;this.undoPlace?.recordSoon(350);if(this.stage==='anchor'||!this.generated){const volume=evaluatePlacementVolume(this.parsed.atoms,[{...this.parsed.atoms[this.activeIndex],x:this.parsed.atoms[this.activeIndex].cx+this.anchor.direction.x*this.anchor.distance,y:this.parsed.atoms[this.activeIndex].cy+this.anchor.direction.y*this.anchor.distance,z:this.parsed.atoms[this.activeIndex].cz+this.anchor.direction.z*this.anchor.distance,binding:true}],this.activeIndex,this.clearanceRadius);this.viewer.showAnchor({activeIndex:this.activeIndex,distance:this.anchor.distance,direction:this.anchor.direction,showClearance:true,clearanceRadius:this.clearanceRadius,valid:volume.catalystAtomsInside===0});this.container.querySelector('#cpb-anchor-status').textContent=volume.catalystAtomsInside?`Warning: ${volume.catalystAtomsInside} catalyst atom(s) enter the clearance sphere.`:'Anchor region is clear.';this.container.querySelector('#cpb-anchor-status').className=`im-status ${volume.catalystAtomsInside?'invalid':'valid'}`;return;}const result=this._placement();this.viewer.showAnchor({activeIndex:this.activeIndex,distance:result.state.distance,direction:result.state.direction,atoms:result.atoms,showAtoms:true,showClearance:this.showClearance,clearanceRadius:this.clearanceRadius,valid:result.valid});const status=this.container.querySelector('#cpb-status');status.className=`im-status ${result.valid?'valid':'invalid'}`;status.textContent=result.valid?`Valid initial placement. Closest non-bonded contact: ${Number.isFinite(result.collision.closest)?result.collision.closest.toFixed(2):'—'} Å.`:`Warning: ${result.collision.collisions} close contact(s); ${result.volume.catalystAtomsInside} catalyst atom(s) in clearance region.`;}
  _generate(){this.placements.clear();this.pathway.intermediates.forEach(item=>this.placements.set(item.id,{distance:this.anchor.distance,direction:cloneDirection(this.anchor.direction),twist:0,tilt:0}));this.generated=true;this.container.querySelector('#cpb-tools').hidden=false;this.container.querySelector('#cpb-download').disabled=false;this.container.querySelector('#cpb-download-all').disabled=false;this._syncPath();this._updatePlacement();}
  _syncPath(){if(!this.generated)return;const s=this._currentState();this.container.querySelector('#cpb-twist').value=s.twist;this.container.querySelector('#cpb-tilt').value=s.tilt;this.container.querySelectorAll('#cpb-path [data-template]').forEach(button=>button.classList.toggle('active',button.dataset.template===this.templateId));}
  _applyAll(){const source=this._currentState();this.placements.forEach(state=>Object.assign(state,{distance:source.distance,direction:cloneDirection(source.direction),twist:source.twist,tilt:source.tilt}));this._updatePlacement();}
  _fileFor(template){const state=this.placements.get(template.id),atoms=placeAnchoredIntermediate(template,this.parsed.atoms[this.activeIndex],state),name=`${safeBase(this.filename)}_${safeBase(template.label)}.cif`;return{name,content:buildIntermediateCIF(this.parsed,atoms,name)};}
  _downloadCurrent(){const file=this._fileFor(this._template());download(file.content,file.name,'chemical/x-cif');}
  async _downloadAll(){const files=this.pathway.intermediates.map((template,index)=>{const file=this._fileFor(template);return{name:`${String(index+1).padStart(2,'0')}_${file.name}`,content:file.content};});files.push({name:'custom_pathway.json',content:serializeCustomPathway(this.pathway)});files.push({name:'placement.json',content:JSON.stringify({warning:'Initial placements only; inspect and optimize every structure.',pathway:this.pathway.name,activeAtomIndex:this.activeIndex+1,placements:Object.fromEntries(this.placements)},null,2)});await exportZIP(files,`${safeBase(this.filename)}_${safeBase(this.pathway.name)}_intermediates.zip`);}
  /** Element key (balls + symbols) over the 3D view, with "Save picture (PNG)" = view + key. */
  _setupElementKey(pre){
    this.elementKey=new ElementKeyOverlay(this.viewer.container,{source:()=>viewerElements(this.viewer),theme:()=>this.viewer.isLight});
    const box=document.createElement('div');box.className='im-section';box.innerHTML=this.elementKey.controlsHtml(pre+'-ekey',{saveButton:true});
    this.container.querySelector('.im-panel')?.appendChild(box);
    this.elementKey.bindControls(box,{onSave:async()=>{const blob=await this.elementKey.snapshot(this.viewer,2);if(!blob)return;const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=pre==='cpb'?'pathway_view.png':'intermediate_view.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);}});
  }
  destroy(){this._unbindKeys?.();window.removeEventListener('theme-changed',this._themeListener);window.removeEventListener('beforeunload',this._beforeUnload);this.elementKey?.dispose();this.viewer?.dispose();}
}
