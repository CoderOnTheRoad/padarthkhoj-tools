import { showMessage } from '../lib/notify.js';
import { addTestButton } from '../lib/uiKit.js';
import { generateBaderWorkflow, generateBandsWorkflow, generateChargeWorkflow, generateDOSWorkflow, generatePWWorkflow, generateQEInput, generateVibrationalWorkflow, getSuggestedBandPath, bandStructureModel, resolveQECell, IBRAV_OPTIONS, OCCUPATION_OPTIONS, SMEARING_OPTIONS, vacuumDirections } from '../lib/qeGenerator.js';
import { defaultPseudo, getPseudosForElement } from '../data/pseudos.js';
import { mixedFunctionals } from '../lib/pseudoInfo.js';
import { isBreak, readCoordinate } from '../lib/bandPathInput.js';
import { bandSymmetryNote } from '../lib/bandSymmetry.js';
import { analyzeCrystal } from '../lib/builder/symmetry.js';
import { loadMoyo } from '../lib/builder/loaders.js';
import { getIbravLabel, symmetryNotes } from '../lib/cifSymmetry.js';
import { UndoStack, bindUndoKeys, undoButtons } from '../lib/undoProject.js';
import { autoControlsTool } from '../lib/assistant/tools/autoControls.js';

const ASSIST = autoControlsTool();   // ✦ Assistant: this page's own controls as actions

export class InputEditorPage {
  /** ✦ Assistant: the page's visible settings and buttons (read from the page), applied like clicks. */
  assistantSpec() { return ASSIST.spec(this); }
  assistantApply(changes) { return ASSIST.apply(this, changes); }
  constructor(container, appState) {
    this.container = container;
    this.appState = appState;
    this.files = [];    // [{ name, content }]
    this.activeIdx = 0;
    this._sidebarWidth = 300;
    this._onSplitterMove = event => this._resizeSidebarFromPointer(event.clientX);
    this._onSplitterUp = () => this._stopSidebarResize();
    // Undo/redo of typing, protocol settings, new and closed files. Structures stay out of the snapshots.
    this._cifs = new Map(); this._nextCid = 1;
    this.undo = new UndoStack({ capture: () => this._editorState(), restore: state => this._applyEditorState(state), onChange: () => this._undoUi?.update() });
    this._undoUi = undoButtons(this.undo, { className: 'btn btn-ghost' });
    this._unbindKeys = bindUndoKeys(container, this.undo);
    this.undo.reset();
  }

  _editorState() {
    return {
      activeIdx: this.activeIdx,
      files: this.files.map(file => {
        if (file.cifData && !file._cid) { file._cid = this._nextCid++; this._cifs.set(file._cid, file.cifData); }
        return { ...file, cifData: undefined };
      }),
    };
  }

  _applyEditorState(state) {
    const shared = new Map();   // files of one workflow share one params object
    this.files = state.files.map(file => {
      const restored = { ...file, cifData: file._cid ? this._cifs.get(file._cid) : undefined };
      if (restored.workflowId) { if (!shared.has(restored.workflowId)) shared.set(restored.workflowId, restored.params); restored.params = shared.get(restored.workflowId); }
      return restored;
    });
    this.activeIdx = Math.min(Math.max(0, state.activeIdx), Math.max(0, this.files.length - 1));
    this.render();
  }

  render() {
    // DOS protocol produces four coordinated files that share one params object.
    if (this.appState.generatedInputs?.length) {
      const incoming = this.appState.generatedInputs;
      const sharedParams = incoming[0].params || { speciesParams: {} };
      incoming.forEach(item => {
        if (this.files.some(f => f.name === item.filename)) return;
        this.files.push({
          name: item.filename,
          content: item.text,
          protocolId: item.protocolId,
          cifData: item.cifData,
          params: sharedParams,
          workflowId: item.workflowId,
        });
      });
      this.activeIdx = Math.max(0, this.files.findIndex(f => f.workflowId === incoming[0].workflowId));
      this.appState.generatedInputs = null;
    }

    // Pre-populate from generated input if available
    if (this.appState.generatedInput && !this.files.find(f => f.name === this.appState.generatedInput.filename)) {
      this.files.push({ 
        name: this.appState.generatedInput.filename, 
        content: this.appState.generatedInput.text,
        protocolId: this.appState.generatedInput.protocolId,
        cifData: this.appState.generatedInput.cifData,
        params: {
          speciesParams: {},
          ...(this.appState.generatedInput.params || {})
        }
      });
      this.activeIdx = this.files.length - 1;
      this.appState.generatedInput = null;
    }

    this.container.innerHTML = `
      <div class="input-editor-layout">

        <!-- Upload strip -->
        <div style="padding:10px 16px; border-bottom:1px solid var(--border); background:var(--bg-panel); display:flex; align-items:center; gap:10px; flex-shrink:0;">
          ${this.files.length ? `
          <div class="drop-zone in-drop-slim" id="in-drop-zone" title="Open more .in / .pwi files (or drop them here)">
            <span class="in-drop-slim-ico">⌨</span><span>Open or drop more <b>.in</b> / <b>.pwi</b> files</span>
          </div>` : `
          <div class="drop-zone" id="in-drop-zone" style="padding:10px 20px; flex-direction:row; gap:12px; width:auto; flex:1; border-radius:var(--radius-sm);">
            <div class="drop-icon" style="font-size:1.4rem; margin:0;">⌨</div>
            <div>
              <div class="drop-main" style="font-size:var(--fs-md); text-align:left;">Upload .in or .pwi files</div>
              <div class="drop-sub" style="text-align:left;">Drag, drop or click — multiple files supported</div>
            </div>
            <div class="drop-tags" style="margin:0;"><span class="tag tag-in">.in</span><span class="tag tag-in">.pwi</span></div>
          </div>`}
          <input type="file" id="in-file-input" accept=".in,.pwi" multiple style="display:none">
          <button class="btn btn-ghost" id="btn-new-in-file">+ New File</button>
          <button class="btn btn-primary" id="btn-download-in" style="display:${this.files.length ? '' : 'none'}">↓ Download</button>
          <span class="pk-undo-bar" data-undo-slot style="margin-left:auto"></span>
        </div>

        <!-- FILE TABS -->
        <div class="file-tabs-bar" id="file-tabs-bar">
          ${this._renderTabsHTML()}
          <div class="file-tab-add" id="btn-add-tab" title="New blank file">+</div>
        </div>

        <div class="editor-main-container flex-1 overflow-hidden flex flex-row">
          <!-- EDITOR BODY -->
          <div class="editor-area flex-1" id="editor-area">
            ${this.files.length === 0 ? this._emptyState() : `
              <div class="line-numbers" id="line-numbers">1</div>
              <textarea id="editor-textarea" spellcheck="false" autocorrect="off" autocapitalize="off">${this._escapeHTML(this.files[this.activeIdx]?.content || '')}</textarea>
            `}
          </div>

          <!-- RESIZABLE DIVIDER -->
          ${this.files[this.activeIdx]?.protocolId ? `<div class="editor-splitter" id="editor-splitter" role="separator" aria-label="Resize editor and protocol settings" aria-orientation="vertical" aria-valuemin="220" aria-valuenow="${this._sidebarWidth}" tabindex="0" title="Drag to resize; use left/right arrow keys">
            <div class="splitter-dots"></div>
          </div>` : ''}

          <!-- SIDEBAR PANEL -->
          ${this._renderSidebar()}
        </div>

        <!-- STATUS BAR -->
        <div class="editor-statusbar">
          <span class="editor-status-item" id="ln-col-info">Ln 1, Col 1</span>
          <span class="editor-status-item" id="line-count-info">${this.files[this.activeIdx] ? this.files[this.activeIdx].content.split('\n').length + ' lines' : '0 lines'}</span>
          <span class="editor-status-item" style="margin-left:auto; opacity:0.6">Ctrl+S — Download active file</span>
        </div>
      </div>
    `;

    this._bindEvents();
    if (!this.files.length) addTestButton(this.container.querySelector('#in-drop-zone'), { files: ['halfc1_scf.in'], input: this.container.querySelector('#in-file-input'), title: 'Load the benchmark SCF input: halfc1_scf.in (204 atoms, C116 N8 H80)' });
    this._bindSidebarEvents();
    this._setupEditorSplitter();
    this._refreshLineNumbers();
    this.container.querySelector('[data-undo-slot]')?.append(this._undoUi.el);
    this._undoUi.update();
    this.undo.record();
  }

  _renderSidebar() {
    const file = this.files[this.activeIdx];
    // Hand-written files have no protocol settings, so the editor gets the full width
    if (!file || !file.protocolId) return '';

    const p = file.params || {};
    if (file.protocolId === 'dos-post' || file.protocolId === 'dos-submit') {
      return this._renderDOSUtilitySidebar(file, p);
    }
    if (file.protocolId === 'bands-path') return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px"><div class="sidebar-header"><span class="sidebar-title">Band Path</span><span class="tag tag-proto">bands-path</span></div><div class="sidebar-content"><div class="sidebar-section"><div class="section-title">BAND PATH</div>${this._renderBandPathBuilder(p)}</div></div></div>`;
    if (file.protocolId === 'bands-post' || file.protocolId === 'bands-submit') return this._renderBandsPostSidebar(file, p);
    if (file.protocolId === 'charge-post' || file.protocolId === 'charge-submit') return this._renderChargeUtilitySidebar(file, p);
    if (file.protocolId === 'bader-all' || file.protocolId === 'bader-valence' || file.protocolId === 'bader-submit') return this._renderBaderUtilitySidebar(file, p);
    if (file.protocolId === 'phonon-hess' || file.protocolId === 'phonon-ph' || file.protocolId === 'phonon-dyn' || file.protocolId === 'phonon-submit') return this._renderVibrationalUtilitySidebar(file, p);
    if (file.protocolId === 'scf-submit' || file.protocolId === 'relax-submit') return this._renderPWSubmitSidebar(file);
    const cifData = file.cifData;
    const uniqueElems = cifData ? [...new Set(cifData.atoms.map(a => a.sym))] : [];
    const vacuum = file.protocolId === 'relax' && cifData ? vacuumDirections(cifData) : [];
    const mixedPseudos = mixedFunctionals(uniqueElems.map(sym => [sym, p.speciesParams?.[sym]?.pseudo ?? defaultPseudo(sym)]));

    return `
      <div class="editor-sidebar" style="width:${this._sidebarWidth}px">
        <div class="sidebar-header">
          <span class="sidebar-title">Protocol Settings</span>
          <span class="tag tag-proto">${file.protocolId || 'manual'}</span>
        </div>
        
        <div class="sidebar-content">
          ${!file.protocolId ? `
            <div style="padding:20px; text-align:center; color:var(--text-dim); font-size:var(--fs-md);">
              No protocol active for this file. Sidebar settings are only available for files generated via Protocol Selector.
            </div>
          ` : `
            ${vacuum.length && p.calculation !== 'relax' ? `<div role="alert" data-vacuum-warning style="font-size:max(11px, 0.67rem); color:var(--warning, #d97706); margin:0 0 12px; line-height:1.5;">This looks like a ${['slab', 'wire', 'molecule'][vacuum.length - 1]}: empty space along ${vacuum.map(v => `${v.axis} (${v.gap.toFixed(1)} Å)`).join(', ')}. With a variable cell the vacuum can change too. The usual choice is CONTROL → Relaxation mode → “Atoms only in a fixed cell”.</div>` : ''}
            <div class="sidebar-section">
              <div class="section-title">LATTICE / IBRAV</div>
              ${this._renderCellChoice(file, p)}
              <div class="field">
                <label style="font-size:var(--fs-xs);">ibrav — Bravais Lattice Index</label>
                <select data-param="ibrav" id="ibrav-select" style="font-family:var(--font-mono); font-size:var(--fs-sm);">
                  <option value="" ${p.ibrav === undefined || p.ibrav === null || p.ibrav === '' ? 'selected' : ''}>↩ Follow the cell choice</option>
                  ${IBRAV_OPTIONS.map(o => `<option value="${o.value}" ${String(p.ibrav) === String(o.value) ? 'selected' : ''}>${o.label}</option>`).join('')}
                </select>
                <div style="font-size:max(11px, 0.67rem); color:var(--text-dim); margin-top:5px; line-height:1.5;">
                  Detected: <strong style="color:var(--accent)">${file.cifData?.symmetry ? getIbravLabel(file.cifData.symmetry.ibrav ?? 0) : 'N/A'}</strong>
                  ${file.cifData?.symmetry?.sgName ? `<br>Space Group: <strong>${file.cifData.symmetry.sgName}</strong>` : ''}
                  ${file.cifData?.symmetry?.itNumber ? ` (IT #${file.cifData.symmetry.itNumber})` : ''}
                  ${symmetryNotes(file.cifData?.symmetry).map(note => `<br><span style="color:var(--warn, #f59e0b);">ⓘ ${note.replace(/[<>&]/g, '')}</span>`).join('')}
                </div>
              </div>
            </div>

            <div class="sidebar-section">
              <div class="section-title">CONTROL</div>
              ${file.protocolId === 'relax' ? `<div class="field">
                <label for="relax-mode">Relaxation mode</label>
                <select id="relax-mode" data-param="calculation">
                  <option value="vc-relax" ${p.calculation !== 'relax' ? 'selected' : ''}>Variable cell and atoms (vc-relax)</option>
                  <option value="relax" ${p.calculation === 'relax' ? 'selected' : ''}>Atoms only in a fixed cell (relax)</option>
                </select>
              </div>` : ''}
              <div class="field">
                <label>prefix</label>
                <input type="text" data-param="prefix" value="${p.prefix || ''}" placeholder="pwscf">
              </div>
              <div class="field">
                <label>outdir</label>
                <input type="text" data-param="outdir" value="${p.outdir || ''}" placeholder="./tmp">
              </div>
              <div class="field">
                <label>pseudo_dir</label>
                <input type="text" data-param="pseudo_dir" value="${p.pseudo_dir || ''}" placeholder="./upf_files">
              </div>
              <div class="field-row">
                <div class="field">
                  <label>nstep</label>
                  <input type="number" data-param="nstep" value="${p.nstep || ''}" placeholder="200">
                </div>
                <div class="field">
                  <label>forc_conv_thr</label>
                  <input type="text" data-param="forc_conv_thr" value="${p.forc_conv_thr || ''}" placeholder="7.77876e-04">
                </div>
              </div>
              ${!file.workflowId || file.workflowId?.startsWith('pw-') || file.protocolId === 'dos-scf' || file.protocolId === 'bands-scf' || file.protocolId === 'charge-scf' || file.protocolId === 'bader-scf' || file.protocolId === 'phonon-scf' ? `<div class="field">
                <label>${file.workflowId ? 'SCF occupations' : 'occupations'}</label>
                <select data-param="occupations">
                  ${OCCUPATION_OPTIONS.map(option => `
                    <option value='${option.value}' ${(p.occupations === option.value || (!p.occupations && option.value === '"smearing"')) ? 'selected' : ''}>
                      ${option.label}
                    </option>
                  `).join('')}
                </select>
                <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); margin-top:4px; line-height:1.4;">
                  Fixed is intended for gapped insulators. Tetrahedra requires a uniform automatically generated k-point grid.
                </div>
              </div>` : ''}
            </div>

            ${file.workflowId?.startsWith('dos-') ? `
              <div class="sidebar-section">
                <div class="section-title">DOS WORKFLOW — IMPORTANT</div>
                <div style="font-size:max(11px, 0.67rem); color:var(--text-dim); line-height:1.5; margin-bottom:10px;">
                  These settings regenerate all four workflow files. Keep prefix/outdir identical. Convergence-test k meshes and nbnd before production use.
                </div>
                ${file.protocolId === 'dos-scf' ? `<div class="field-row">
                  <div class="field"><label>SCF kx</label><input type="number" min="1" data-param="scfKx" value="${p.scfKx}"></div>
                  <div class="field"><label>SCF ky</label><input type="number" min="1" data-param="scfKy" value="${p.scfKy}"></div>
                  <div class="field"><label>SCF kz</label><input type="number" min="1" data-param="scfKz" value="${p.scfKz}"></div>
                </div>` : ''}
                ${file.protocolId === 'dos-nscf' ? `<div class="field-row">
                  <div class="field"><label>NSCF kx</label><input type="number" min="1" data-param="nscfKx" value="${p.nscfKx}"></div>
                  <div class="field"><label>NSCF ky</label><input type="number" min="1" data-param="nscfKy" value="${p.nscfKy}"></div>
                  <div class="field"><label>NSCF kz</label><input type="number" min="1" data-param="nscfKz" value="${p.nscfKz}"></div>
                </div>
                <div class="field">
                  <label>nbnd — NSCF bands</label>
                  <input type="number" min="1" data-param="nbnd" value="${p.nbnd}">
                  <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); margin-top:4px;">Default: 4 × number of atoms. Increase carefully if the required unoccupied states are not covered.</div>
                </div>
                <div class="field">
                  <label>NSCF occupations</label>
                  <select data-param="nscfOccupations">
                    ${OCCUPATION_OPTIONS.map(option => `
                      <option value='${option.value}' ${p.nscfOccupations === option.value ? 'selected' : ''}>${option.label}</option>
                    `).join('')}
                  </select>
                  <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); margin-top:4px;">DOS default: Blöchl tetrahedra. Use the alternatives only when scientifically appropriate.</div>
                </div>` : ''}
              </div>
            ` : ''}

            ${file.workflowId?.startsWith('bands-') ? `
              <div class="sidebar-section">
                <div class="section-title">BANDS WORKFLOW — IMPORTANT</div>
                <div style="font-size:max(11px, 0.67rem); color:var(--text-dim); line-height:1.5; margin-bottom:10px;">
                  Keep prefix/outdir identical across all three QE files. The path is chosen from the cell and is a starting point: verify it for your crystal.
                </div>
                ${file.protocolId === 'bands-scf' ? `<div class="field-row">
                  <div class="field"><label>SCF kx</label><input type="number" min="1" data-param="scfKx" value="${p.scfKx}"></div>
                  <div class="field"><label>SCF ky</label><input type="number" min="1" data-param="scfKy" value="${p.scfKy}"></div>
                  <div class="field"><label>SCF kz</label><input type="number" min="1" data-param="scfKz" value="${p.scfKz}"></div>
                </div>` : ''}
                ${file.protocolId === 'bands-nscf' ? `
                  <div class="field"><label>NSCF occupations</label><select data-param="nscfOccupations">
                    ${OCCUPATION_OPTIONS.map(option => `<option value='${option.value}' ${p.nscfOccupations === option.value ? 'selected' : ''}>${option.label}</option>`).join('')}
                  </select></div>
                  <div class="field"><label>NSCF smearing</label><select data-param="nscfSmearing">
                    ${SMEARING_OPTIONS.map(option => `<option value='${option.value}' ${p.nscfSmearing === option.value ? 'selected' : ''}>${option.label}</option>`).join('')}
                  </select><div style="font-size:max(11px, 0.62rem); color:var(--text-dim); margin-top:4px;">Default: Gaussian. Used when occupations='smearing'.</div></div>
                  ${this._renderBandPathBuilder(p)}
                ` : ''}
              </div>
            ` : ''}

            ${file.workflowId?.startsWith('charge-') || file.workflowId?.startsWith('bader-') ? `
              <div class="sidebar-section">
                <div class="section-title">${file.workflowId.startsWith('bader-') ? 'BADER CHARGE WORKFLOW' : 'CHARGE DENSITY WORKFLOW'}</div>
                <div style="font-size:max(11px, 0.67rem); color:var(--text-dim); line-height:1.5; margin-bottom:10px;">This SCF creates the saved charge density consumed by pp.x. Convergence-test the mesh and cutoffs before production use.</div>
                <div class="field-row">
                  <div class="field"><label>SCF kx</label><input type="number" min="1" data-param="scfKx" value="${p.scfKx}"></div>
                  <div class="field"><label>SCF ky</label><input type="number" min="1" data-param="scfKy" value="${p.scfKy}"></div>
                  <div class="field"><label>SCF kz</label><input type="number" min="1" data-param="scfKz" value="${p.scfKz}"></div>
                </div>
              </div>
            ` : ''}

            ${file.workflowId?.startsWith('phonon-') ? `
              <div class="sidebar-section"><div class="section-title">VIBRATIONAL WORKFLOW</div>
                <div style="font-size:max(11px, 0.67rem); color:var(--text-dim); line-height:1.5; margin-bottom:10px;">The Hessian step is generated and executed only for DFT-D3. Changing vdw_corr regenerates the Hessian, phonon, and submit files accordingly.</div>
                <div class="field-row"><div class="field"><label>SCF kx</label><input type="number" min="1" data-param="scfKx" value="${p.scfKx}"></div><div class="field"><label>SCF ky</label><input type="number" min="1" data-param="scfKy" value="${p.scfKy}"></div><div class="field"><label>SCF kz</label><input type="number" min="1" data-param="scfKz" value="${p.scfKz}"></div></div>
                ${/['"]dft-d3['"]/i.test(p.vdw_corr || '') ? `<div class="field"><label for="vib-d3-threebody">dftd3_threebody</label><input id="vib-d3-threebody" type="text" value=".false." readonly aria-describedby="vib-d3-restriction"><div id="vib-d3-restriction" style="font-size:max(11px, 0.67rem); color:var(--text-dim); margin-top:5px; line-height:1.5;">Fixed for this workflow: d3hess.x cannot handle the three-body term. Relax the geometry with the same setting (Structural Relaxation → Three-body D3 term → Off).</div></div>` : ''}
              </div>
            ` : ''}

            ${file.workflowId?.startsWith('pw-') ? `<div class="sidebar-section"><div class="section-title">K-POINT MESH</div><div class="field-row"><div class="field"><label>kx</label><input type="number" min="1" data-param="kx" value="${p.kx}"></div><div class="field"><label>ky</label><input type="number" min="1" data-param="ky" value="${p.ky}"></div><div class="field"><label>kz</label><input type="number" min="1" data-param="kz" value="${p.kz}"></div></div><div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">Convergence-test this automatic mesh for the actual system.</div></div>` : ''}

            <div class="sidebar-section">
              <div class="section-title">ELECTRONS</div>
              <div class="field-row">
                <div class="field"><label for="el-conv-thr">conv_thr (Ry)</label><input id="el-conv-thr" type="text" data-param="conv_thr" value="${this._escapeHTML(String(p.conv_thr || ''))}" placeholder="1.0D-7"></div>
                <div class="field"><label for="el-mixing-beta">mixing_beta</label><input id="el-mixing-beta" type="number" min="0" max="1" step="any" data-param="mixing_beta" value="${this._escapeHTML(String(p.mixing_beta || ''))}" placeholder="0.5"></div>
              </div>
              <div class="field"><label for="el-scf-policy">SCF convergence policy</label><select id="el-scf-policy" data-param="scf_must_converge">
                <option value="" ${!p.scf_must_converge ? 'selected' : ''}>QE default (require convergence)</option>
                <option value=".true." ${p.scf_must_converge === '.true.' ? 'selected' : ''}>Require convergence</option>
                ${file.protocolId === 'relax' || p.scf_must_converge === '.false.' ? `<option value=".false." ${p.scf_must_converge === '.false.' ? 'selected' : ''}>Allow unconverged ionic steps</option>` : ''}
              </select>${file.protocolId === 'relax' ? `<div style="font-size:max(11px, 0.67rem); color:var(--text-dim); margin-top:5px; line-height:1.5;">Allowing unconverged ionic steps can affect energies and forces. Check every electronic convergence result.</div>` : ''}</div>
            </div>

            <div class="sidebar-section">
              <div class="section-title">SYSTEM</div>
              <p style="font-size:max(11px, 0.67rem); color:var(--text-dim); line-height:1.5; margin:0 0 10px;">Starting values require independent convergence tests. Cutoffs are not read from UPF files; the cell-length k-mesh estimate is not a converged recommendation.</p>
              <div class="field-row">
                <div class="field">
                  <label>ecutwfc (Ry)</label>
                  <input type="text" data-param="ecutwfc" value="${p.ecutwfc || ''}" placeholder="40.0000e+01">
                </div>
                <div class="field">
                  <label>ecutrho (Ry)</label>
                  <input type="text" data-param="ecutrho" value="${p.ecutrho || ''}" placeholder="4.0000e+02">
                </div>
              </div>
              <div class="field-row">
                <div class="field">
                  <label>nspin</label>
                  <select data-param="nspin">
                    <option value="1" ${p.nspin == '1' ? 'selected' : ''}>1 (non-polarized)</option>
                    <option value="2" ${p.nspin == '2' || !p.nspin ? 'selected' : ''}>2 (polarized)</option>
                  </select>
                </div>
                ${!file.workflowId || file.workflowId?.startsWith('pw-') || file.protocolId === 'dos-scf' || file.protocolId === 'bands-scf' || file.protocolId === 'bands-nscf' || file.protocolId === 'charge-scf' || file.protocolId === 'bader-scf' || file.protocolId === 'phonon-scf' ? `<div class="field">
                  <label>degauss</label>
                  <input type="text" data-param="degauss" value="${p.degauss || ''}" placeholder="1.00000e-02">
                </div>` : '<div class="field"></div>'}
              </div>
              <div class="field">
                <label>vdw_corr</label>
                <select data-param="vdw_corr">
                  <option value='"dft-d3"' ${p.vdw_corr === '"dft-d3"' || !p.vdw_corr ? 'selected' : ''}>DFT-D3</option>
                  <option value='""' ${p.vdw_corr === '""' ? 'selected' : ''}>None</option>
                  <option value='"grimme-d2"' ${p.vdw_corr === '"grimme-d2"' ? 'selected' : ''}>Grimme-D2</option>
                  <option value='"xdm"' ${p.vdw_corr === '"xdm"' || p.vdw_corr === "'xdm'" ? 'selected' : ''}>XDM</option>
                </select>
              </div>
              ${file.workflowId?.startsWith('pw-') && (!p.vdw_corr || /["']dft-d3["']/i.test(p.vdw_corr)) ? `
                <div class="field"><label for="pw-d3-threebody">Three-body D3 term</label>
                  <select id="pw-d3-threebody" data-param="dftd3_threebody">
                    <option value="" ${!p.dftd3_threebody ? 'selected' : ''}>QE default (on)</option>
                    <option value=".false." ${p.dftd3_threebody === '.false.' ? 'selected' : ''}>Off (two-body only)</option>
                  </select>
                  <div style="font-size:max(11px, 0.67rem); color:var(--text-dim); margin-top:5px; line-height:1.5;">Choose Off before a vibrational (phonon) run, so both use the same D3 model. Use one setting for all energies you compare.</div>
                </div>` : ''}
              ${/["']xdm["']/i.test(p.vdw_corr || '') ? `
                <div style="font-size:max(11px, 0.65rem); color:var(--text-dim); line-height:1.45; margin-bottom:8px;">
                  PBE, B86bPBE, PW86PBE, and BLYP use QE's built-in XDM coefficients. Leave both overrides blank unless you have validated parameters for another functional.
                </div>
                <div class="field-row">
                  <div class="field">
                    <label>xdm_a1 (optional)</label>
                    <input type="text" data-param="xdm_a1" value="${p.xdm_a1 || ''}" placeholder="QE default">
                  </div>
                  <div class="field">
                    <label>xdm_a2 Å (optional)</label>
                    <input type="text" data-param="xdm_a2" value="${p.xdm_a2 || ''}" placeholder="QE default">
                  </div>
                </div>
              ` : ''}
              ${!file.workflowId || file.workflowId?.startsWith('pw-') || file.protocolId === 'dos-scf' || file.protocolId === 'bands-scf' || file.protocolId === 'bands-nscf' || file.protocolId === 'charge-scf' || file.protocolId === 'bader-scf' || file.protocolId === 'phonon-scf' ? `<div class="field">
                <label>smearing</label>
                <select data-param="smearing">
                  ${SMEARING_OPTIONS.map(option => `
                    <option value='${option.value}' ${(p.smearing === option.value || (!p.smearing && option.value === '"gaussian"')) ? 'selected' : ''}>
                      ${option.label}
                    </option>
                  `).join('')}
                </select>
                <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); margin-top:4px; line-height:1.4;">
                  Used only with occupations='smearing'. Always convergence-test degauss for energies, forces, and metallic occupations.
                </div>
              </div>` : ''}
            </div>

            <div class="sidebar-section">
              <div class="section-title">SPECIES SETTINGS</div>
              ${uniqueElems.length === 0 ? `
                <div style="font-size:var(--fs-xs); color:var(--text-dim); font-style:italic;">No species data found for this file.</div>
              ` : `
                <p style="font-size:max(11px, 0.67rem); color:var(--text-dim); line-height:1.5; margin:0 0 10px;">The initial catalogue entry is not a recommendation: it is a PBE file, PAW for most elements. UPF contents are not checked. Verify XC consistency, valence and relativistic treatment, cutoff requirements, and availability in pseudo_dir.</p>
                ${mixedPseudos ? `<div role="alert" data-mixed-pseudos style="font-size:max(11px, 0.67rem); color:var(--warning, #d97706); line-height:1.5; margin-bottom:10px;">Different functionals: ${this._escapeHTML(mixedPseudos)} (from the file names). pw.x stops with “conflicting values” unless input_dft is set. Choose files with the same functional.</div>` : ''}
                <div style="display:flex; flex-direction:column; gap:12px;">
                  ${uniqueElems.map(sym => {
                    const sp = (p.speciesParams && p.speciesParams[sym]) || {};
                    const availablePseudos = getPseudosForElement(sym);
                    const selectedPseudo = sp.pseudo === undefined ? defaultPseudo(sym) : sp.pseudo;
                    const invalidPseudo = sp.pseudo !== undefined && !availablePseudos.includes(sp.pseudo);
                    return `
                      <div class="species-card">
                        <div class="species-header">
                          <span class="species-badge">${sym}</span>
                          <span class="species-name">${sym} settings</span>
                        </div>
                        <div class="field">
                          <label>Pseudopotential (element-filtered catalogue)</label>
                          <select data-species="${sym}" data-field="pseudo" style="display: block !important;" ${availablePseudos.length ? '' : 'disabled'}>
                            ${invalidPseudo ? `<option value="${this._escapeHTML(String(sp.pseudo))}" selected disabled>Invalid selection — choose a catalogue entry</option>` : ''}
                            ${availablePseudos.length
                              ? availablePseudos.map(ps => `<option value="${ps}" ${selectedPseudo === ps ? 'selected' : ''}>${ps}</option>`).join('')
                              : '<option disabled selected>No allowed pseudopotential available</option>'}
                          </select>
                        </div>
                        ${p.nspin == '2' || !p.nspin ? `
                          <div class="field">
                            <label>Starting Magnetization</label>
                            <input type="text" data-species="${sym}" data-field="mag" value="${sp.mag || ''}" placeholder="0.00000e+00">
                          </div>
                        ` : ''}
                      </div>
                    `;
                  }).join('')}
                </div>
              `}
            </div>

            <div style="margin-top:auto; padding:12px; background:var(--bg-panel); border-radius:var(--radius-sm); border:1px solid var(--border);">
              <div style="font-size:max(11px, 0.65rem); color:var(--text-dim); line-height:1.4">
                Changing these values will re-generate the input file content. Manual changes in the editor will be overwritten if you modify these settings.
              </div>
            </div>
          `}
        </div>
      </div>
    `;
  }

  _renderDOSUtilitySidebar(file, p) {
    if (file.protocolId === 'dos-submit') {
      return `
        <div class="editor-sidebar" style="width:${this._sidebarWidth}px">
          <div class="sidebar-header"><span class="sidebar-title">Submit Script</span><span class="tag tag-proto">dos-submit</span></div>
          <div class="sidebar-content">
            <div class="sidebar-section">
              <div class="section-title">EXECUTION ORDER</div>
              <div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.65;">
                This tab has no QE parameter dropdowns. It runs SCF → NSCF → DOS sequentially. Add only the scheduler, module, MPI, or launcher commands required by your computing environment.
              </div>
            </div>
          </div>
        </div>`;
    }

    return `
      <div class="editor-sidebar" style="width:${this._sidebarWidth}px">
        <div class="sidebar-header"><span class="sidebar-title">DOS Settings</span><span class="tag tag-proto">dos-post</span></div>
        <div class="sidebar-content">
          <div class="sidebar-section">
            <div class="section-title">SHARED — DO NOT MISMATCH</div>
            <div class="field"><label>prefix</label><input type="text" data-param="prefix" value="${p.prefix || ''}"></div>
            <div class="field"><label>outdir</label><input type="text" data-param="outdir" value="${p.outdir || ''}"></div>
            <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">These must match the SCF and NSCF files exactly.</div>
          </div>
          <div class="sidebar-section">
            <div class="section-title">DOS ENERGY GRID</div>
            <div class="field-row">
              <div class="field"><label>Emin (eV)</label><input type="text" data-param="dosEmin" value="${p.dosEmin}"></div>
              <div class="field"><label>Emax (eV)</label><input type="text" data-param="dosEmax" value="${p.dosEmax}"></div>
            </div>
            <div class="field"><label>DeltaE (eV)</label><input type="text" data-param="dosDeltaE" value="${p.dosDeltaE}"></div>
            <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">These tags are optional. A smaller DeltaE gives a finer grid and a larger output file.</div>
          </div>
        </div>
      </div>`;
  }

  /** Full or primitive cell for this input, with the reason when the primitive one cannot be used. */
  _renderCellChoice(file, p) {
    if (!file.cifData) return '';
    const { ibrav, choice, placement } = this._cellOf(file, p), info = resolveQECell(file.protocolId, file.cifData, { useIbrav: false }).primitive;
    const byIbrav = choice === 'ibrav';
    const note = byIbrav ? 'Set by the ibrav below.' : !info.available ? info.reason
      : choice === 'primitive' ? 'Same crystal with fewer atoms. Use a denser k mesh than for the full cell.' : 'The primitive cell is the same crystal and runs faster.';
    return `<div class="field">
      <label style="font-size:var(--fs-xs);">Cell in QE input</label>
      <select data-param="cellChoice">
        ${byIbrav ? '<option value="" selected>Set by ibrav</option>' : ''}
        <option value="full" ${choice === 'full' ? 'selected' : ''}>Full cell (${file.cifData.atoms.length} atoms)</option>
        <option value="primitive" ${choice === 'primitive' ? 'selected' : ''} ${info.available ? '' : 'disabled'}>Primitive cell${info.available ? ` (${info.atoms} atoms)` : ' — not available'}</option>
      </select>
      <div style="font-size:max(11px, 0.67rem); color:var(--text-dim); margin-top:5px; line-height:1.5;">Written: ibrav = ${ibrav}, ${placement.atoms.length} atoms. ${this._escapeHTML(note)}</div>
    </div>`;
  }

  /** The cell of a file; the full one when its settings no longer fit the structure. */
  _cellOf(file, p) {
    try { return resolveQECell(file.protocolId, file.cifData, p); } catch { return resolveQECell(file.protocolId, file.cifData, { useIbrav: false }); }
  }

  /** The special point of this lattice that a vertex is (same label and coordinates), or undefined. */
  _specialPoint(p, point) { return (p.bandPoints || []).find(q => q.label === point.label && ['x', 'y', 'z'].every(k => point[k] !== '' && Math.abs(Number(point[k]) - q[k]) < 1e-9)); }

  _renderBandPathBuilder(p) {
    const pts = p.bandPoints || [], path = p.kPath || [], small = 'font-size:max(11px, 0.64rem); line-height:1.5;';
    const fmt = v => (Math.abs(v) < 5e-7 ? 0 : v).toFixed(3);
    const shown = v => (typeof v === 'number' && Number.isFinite(v) ? String(+v.toFixed(8)) : String(v ?? ''));
    const button = (action, index, sign, title, off) => `<button type="button" data-k-action="${action}" data-k-index="${index}" title="${title}" aria-label="${title}: point ${index + 1}" ${off ? 'disabled' : ''}>${sign}</button>`;
    return `<div style="margin-top:12px;">
      <div class="field">
        <label>Lattice of this cell</label>
        <div style="font-size:var(--fs-sm); line-height:1.5;"><strong>${this._escapeHTML(p.bandLattice || '—')}</strong><br><span style="color:var(--text-dim);">Standard path: ${this._escapeHTML(p.bandPathText || '—')}</span></div>
        <button type="button" class="btn btn-ghost" data-band-reset style="margin-top:6px; padding:3px 8px; font-size:max(11px, 0.65rem);" title="Replace the path below with the standard path for this cell">↺ Use the standard path</button>
      </div>
      ${p.bandPathError ? `<div role="alert" data-band-error class="kp-note kp-error">✕ ${this._escapeHTML(p.bandPathError)} Until then the NSCF file is a draft and the submit script stops before pw.x.</div>` : ''}
      ${p.bandPathReset ? `<div style="${small} color:#f59e0b; margin-bottom:8px;">The cell changed, so the path was reset to the standard path of the new cell.</div>` : ''}
      ${p.bandWarning ? `<div class="kp-note kp-warn">⚠ ${this._escapeHTML(p.bandWarning)}</div>` : ''}
      <div class="kp-note kp-warn" data-band-symmetry role="status" hidden></div>
      <div style="${small} color:var(--text-dim); margin-bottom:10px;">Points follow Setyawan &amp; Curtarolo, Comput. Mater. Sci. 49, 299 (2010), and are written in the reciprocal vectors of the cell pw.x builds from this input, so they stay correct for any ibrav. The path is a starting point: check that it fits your crystal.
        <a data-band-docs href="docs/k-paths.html#${encodeURIComponent((/\((\w+)\)$/.exec(p.bandLattice || '') || [])[1] || 'steps')}" target="_blank" rel="noopener" style="display:inline-block; margin-top:4px; color:var(--accent, #7aa7ff); font-weight:600;">📖 How the path is chosen (with references)</a></div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:7px;">
        <label style="font-size:var(--fs-xs);">K_POINTS crystal_b path</label>
        <button type="button" class="btn btn-ghost" data-k-action="add" style="padding:3px 8px; font-size:max(11px, 0.65rem);">+ Point</button>
      </div>
      ${path.map((point, index) => {
        const known = this._specialPoint(p, point), last = index === path.length - 1, jump = !last && isBreak(point);
        return `<div class="kp-point">
        <div class="kp-row"><b>${index + 1}</b>
          <select data-k-index="${index}" data-k-field="special" title="High-symmetry point of this lattice" aria-label="Point ${index + 1}: special point">${known ? '' : '<option value="" selected>Typed point</option>'}${pts.map(q => `<option value="${this._escapeHTML(q.label)}" ${known === q ? 'selected' : ''}>${this._escapeHTML(q.name)} (${fmt(q.x)}, ${fmt(q.y)}, ${fmt(q.z)})</option>`).join('')}</select>
          ${button('up', index, '▴', 'Move up', !index)}${button('down', index, '▾', 'Move down', last)}${button('remove', index, '×', 'Remove', false)}</div>
        <div class="kp-row kp-xyz"><input type="text" data-k-index="${index}" data-k-field="label" value="${this._escapeHTML(point.label ?? '')}" title="Label" aria-label="Point ${index + 1}: label">
          ${['x', 'y', 'z'].map(k => `<input type="text" data-k-index="${index}" data-k-field="${k}" value="${this._escapeHTML(shown(point[k]))}" placeholder="${k}" title="${k}: number or fraction, such as 1/3" aria-label="Point ${index + 1}: ${k}">`).join('')}</div>
        ${last ? '' : `<div class="kp-row kp-next"><label>Points to next <input type="number" min="1" max="10000" data-k-index="${index}" data-k-field="points" value="${this._escapeHTML(String(point.points ?? ''))}" ${jump ? 'disabled' : ''}></label>
          <label><input type="checkbox" data-k-index="${index}" data-k-field="break" ${jump ? 'checked' : ''}> Break after it</label></div>`}
      </div>`;
      }).join('')}
      <div style="${small} color:var(--text-dim);">A break starts a new branch (for example U | X). The path file (_path.json) lists the rows of each segment in the band output, for plotting.</div>
    </div>`;
  }

  /** Extra segments needed when the atoms have lower symmetry than the lattice (space group from moyo, loaded on first use). */
  async _showBandSymmetry(file) {
    const host = () => this.container.querySelector('[data-band-symmetry]');
    if (!host() || !file?.cifData) return;
    const key = file.params.bandCellKey;
    try {
      let found = this._bandSymmetry;
      if (!found || found.key !== key || found.cif !== file.cifData) {
        const { A, model } = bandStructureModel(file.cifData, file.params); if (!model) return;
        await loadMoyo();
        const sg = analyzeCrystal(model, 1e-3);
        found = this._bandSymmetry = { key, cif: file.cifData, A, sg, rotations: sg.operations.map(o => o.R), standard: getSuggestedBandPath(file.cifData, file.params).kPath };
      }
      const box = host(); if (!box || this.files[this.activeIdx] !== file || file.params.bandCellKey !== key || file.params.bandPathError) return;
      const text = bandSymmetryNote(found, file.params.kPath);
      box.textContent = text; box.hidden = !text;
    } catch (error) {
      const box = host(); if (box) { box.textContent = `The crystal symmetry was not checked: ${error.message}`; box.hidden = false; }
    }
  }

  _renderBandsPostSidebar(file, p) {
    if (file.protocolId === 'bands-submit') {
      return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px">
        <div class="sidebar-header"><span class="sidebar-title">Submit Script</span><span class="tag tag-proto">bands-submit</span></div>
        <div class="sidebar-content"><div class="sidebar-section"><div class="section-title">EXECUTION ORDER</div>
          <div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.65;">This tab has no QE parameter dropdowns. It runs SCF → band-path NSCF → bands.x sequentially. Add only the scheduler, module, MPI, or launcher commands required by your computing environment.</div>
        </div></div>
      </div>`;
    }
    return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px">
      <div class="sidebar-header"><span class="sidebar-title">Bands Settings</span><span class="tag tag-proto">bands-post</span></div>
      <div class="sidebar-content">
        <div class="sidebar-section"><div class="section-title">&amp;BANDS</div>
          <div class="field"><label>prefix</label><input type="text" data-param="prefix" value="${p.prefix || ''}"></div>
          <div class="field"><label>outdir</label><input type="text" data-param="outdir" value="${p.outdir || ''}"></div>
          <div class="field"><label>filband</label><input type="text" data-param="filband" value="${p.filband || ''}"></div>
          <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">Run this file with bands.x. Prefix and outdir must match both pw.x stages; filband is the output file written by bands.x.</div>
        </div>
      </div>
    </div>`;
  }

  _renderChargeUtilitySidebar(file, p) {
    if (file.protocolId === 'charge-submit') {
      return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px">
        <div class="sidebar-header"><span class="sidebar-title">Submit Script</span><span class="tag tag-proto">charge-submit</span></div>
        <div class="sidebar-content"><div class="sidebar-section"><div class="section-title">EXECUTION ORDER</div>
          <div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.65;">This tab has no QE parameter controls. It runs the SCF with pw.x and then charge-density post-processing with pp.x. Add only locally required scheduler, module, MPI, or launcher commands.</div>
        </div></div>
      </div>`;
    }
    return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px">
      <div class="sidebar-header"><span class="sidebar-title">Charge Density Settings</span><span class="tag tag-proto">charge-post</span></div>
      <div class="sidebar-content">
        <div class="sidebar-section"><div class="section-title">&amp;INPUTPP</div>
          <div class="field"><label>prefix</label><input type="text" data-param="prefix" value="${p.prefix || ''}"></div>
          <div class="field"><label>outdir</label><input type="text" data-param="outdir" value="${p.outdir || ''}"></div>
          <div class="field"><label>filplot</label><input type="text" data-param="chargeFilplot" value="${p.chargeFilplot || ''}"></div>
          <div class="field"><label>plot_num</label><input type="number" data-param="chargePlotNum" value="${p.chargePlotNum}"></div>
          <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">Default plot_num=0 generates total electron density. Change it only after checking the pp.x documentation for the intended quantity.</div>
        </div>
        <div class="sidebar-section"><div class="section-title">&amp;PLOT</div>
          <div class="field-row"><div class="field"><label>nfile</label><input type="number" min="1" data-param="chargeNfile" value="${p.chargeNfile}"></div><div class="field"><label>iflag</label><input type="number" data-param="chargeIflag" value="${p.chargeIflag}"></div></div>
          <div class="field"><label>output_format</label><input type="number" data-param="chargeOutputFormat" value="${p.chargeOutputFormat}"></div>
          <div class="field"><label>fileout</label><input type="text" data-param="chargeFileout" value="${p.chargeFileout || ''}"></div>
          <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">Defaults iflag=3 and output_format=6 produce a 3D Gaussian cube file. Keep the .cube extension when using format 6.</div>
        </div>
      </div>
    </div>`;
  }

  _renderBaderUtilitySidebar(file, p) {
    if (file.protocolId === 'bader-submit') {
      return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px">
        <div class="sidebar-header"><span class="sidebar-title">Submit Script</span><span class="tag tag-proto">bader-submit</span></div>
        <div class="sidebar-content"><div class="sidebar-section"><div class="section-title">EXECUTION ORDER</div>
          <div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.65;">Runs SCF with pw.x, then the all-electron and valence-density inputs with pp.x. The resulting cube files are inputs for an external Bader program; this script does not run the Bader executable itself.</div>
        </div></div>
      </div>`;
    }
    const isAll = file.protocolId === 'bader-all';
    const filplotKey = isAll ? 'allFilplot' : 'valenceFilplot';
    const fileoutKey = isAll ? 'allFileout' : 'valenceFileout';
    return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px">
      <div class="sidebar-header"><span class="sidebar-title">${isAll ? 'All-Electron Density' : 'Valence Density'}</span><span class="tag tag-proto">${file.protocolId}</span></div>
      <div class="sidebar-content">
        <div class="sidebar-section"><div class="section-title">&amp;INPUTPP</div>
          <div class="field"><label>prefix</label><input type="text" data-param="prefix" value="${p.prefix || ''}"></div>
          <div class="field"><label>outdir</label><input type="text" data-param="outdir" value="${p.outdir || ''}"></div>
          <div class="field"><label>filplot</label><input type="text" data-param="${filplotKey}" value="${p[filplotKey] || ''}"></div>
          <div class="field"><label>plot_num</label><input type="text" value="${isAll ? '21 — all-electron density' : '0 — valence density'}" disabled></div>
          <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">The Bader workflow fixes plot_num to ${isAll ? '21 for reconstructed all-electron density' : '0 for valence electron density'}, following the uploaded examples.</div>
        </div>
        <div class="sidebar-section"><div class="section-title">&amp;PLOT</div>
          <div class="field-row"><div class="field"><label>nfile</label><input type="number" min="1" data-param="baderNfile" value="${p.baderNfile}"></div><div class="field"><label>iflag</label><input type="number" data-param="baderIflag" value="${p.baderIflag}"></div></div>
          <div class="field"><label>output_format</label><input type="number" data-param="baderOutputFormat" value="${p.baderOutputFormat}"></div>
          <div class="field"><label>fileout</label><input type="text" data-param="${fileoutKey}" value="${p[fileoutKey] || ''}"></div>
          <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">Defaults iflag=3 and output_format=6 produce the 3D Gaussian cube required by common Bader workflows.</div>
        </div>
      </div>
    </div>`;
  }

  _renderVibrationalUtilitySidebar(file, p) {
    if (file.protocolId === 'phonon-submit') {
      return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px"><div class="sidebar-header"><span class="sidebar-title">Submit Script</span><span class="tag tag-proto">phonon-submit</span></div><div class="sidebar-content"><div class="sidebar-section"><div class="section-title">EXECUTION ORDER</div><div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.65;">Runs pw.x → ${p.usesD3 ? 'd3hess.x → ' : ''}ph.x → dynmat.x. The d3hess.x command is included only when the SCF uses DFT-D3.</div></div></div></div>`;
    }
    if (file.protocolId === 'phonon-hess') {
      return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px"><div class="sidebar-header"><span class="sidebar-title">DFT-D3 Hessian</span><span class="tag tag-proto">phonon-hess</span></div><div class="sidebar-content"><div class="sidebar-section"><div class="section-title">&amp;INPUT — d3hess.x</div>
        ${p.usesD3 ? `<div class="field"><label>prefix</label><input type="text" data-param="prefix" value="${p.prefix || ''}"></div><div class="field"><label>outdir</label><input type="text" data-param="outdir" value="${p.outdir || ''}"></div><div class="field"><label>filhess</label><input type="text" data-param="hessFile" value="${p.hessFile || ''}"></div><div class="field"><label>step (optional)</label><input type="text" data-param="hessStep" value="${p.hessStep || ''}" placeholder="QE default"></div><div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">filhess must match dftd3_hess in the ph.x input.</div>` : `<div style="font-size:var(--fs-sm); color:#f59e0b; line-height:1.6;">Hessian generation is disabled because the SCF vdw_corr is not DFT-D3. Select DFT-D3 on the SCF tab to enable it.</div>`}
      </div></div></div>`;
    }
    if (file.protocolId === 'phonon-ph') {
      return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px"><div class="sidebar-header"><span class="sidebar-title">Phonon Settings</span><span class="tag tag-proto">phonon-ph</span></div><div class="sidebar-content"><div class="sidebar-section"><div class="section-title">&amp;INPUTPH — ph.x</div>
        <div class="field"><label>prefix</label><input type="text" data-param="prefix" value="${p.prefix || ''}"></div><div class="field"><label>outdir</label><input type="text" data-param="outdir" value="${p.outdir || ''}"></div><div class="field"><label>tr2_ph</label><input type="text" data-param="phTr2" value="${p.phTr2}"></div><div class="field"><label>fildyn</label><input type="text" data-param="dynFile" value="${p.dynFile || ''}"></div>
        <div class="field-row"><div class="field"><label>qx</label><input type="text" data-param="qx" value="${p.qx}"></div><div class="field"><label>qy</label><input type="text" data-param="qy" value="${p.qy}"></div><div class="field"><label>qz</label><input type="text" data-param="qz" value="${p.qz}"></div></div>
        <div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">Default q=(0,0,0) computes Γ-point vibrational modes. For DFT-D3, dftd3_hess is inserted automatically and matches the Hessian file.</div>
      </div></div></div>`;
    }
    return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px"><div class="sidebar-header"><span class="sidebar-title">Dynmat Settings</span><span class="tag tag-proto">phonon-dyn</span></div><div class="sidebar-content"><div class="sidebar-section"><div class="section-title">&amp;INPUT — dynmat.x</div><div class="field"><label>fildyn</label><input type="text" data-param="dynFile" value="${p.dynFile || ''}"></div><div class="field"><label>asr</label><select data-param="dynAsr"><option value="crystal" ${p.dynAsr === 'crystal' ? 'selected' : ''}>crystal</option><option value="simple" ${p.dynAsr === 'simple' ? 'selected' : ''}>simple</option><option value="one-dim" ${p.dynAsr === 'one-dim' ? 'selected' : ''}>one-dim</option><option value="zero-dim" ${p.dynAsr === 'zero-dim' ? 'selected' : ''}>zero-dim</option><option value="no" ${p.dynAsr === 'no' ? 'selected' : ''}>no</option></select></div><div style="font-size:max(11px, 0.62rem); color:var(--text-dim); line-height:1.45;">Default asr='crystal'. Choose the acoustic sum rule appropriate to the system dimensionality.</div></div></div></div>`;
  }

  _renderPWSubmitSidebar(file) {
    const isSCF = file.protocolId === 'scf-submit';
    return `<div class="editor-sidebar" style="width:${this._sidebarWidth}px"><div class="sidebar-header"><span class="sidebar-title">Submit Script</span><span class="tag tag-proto">${file.protocolId}</span></div><div class="sidebar-content"><div class="sidebar-section"><div class="section-title">${isSCF ? 'SCF' : 'STRUCTURAL RELAXATION'}</div><div style="font-size:var(--fs-sm); color:var(--text-dim); line-height:1.65;">Runs the generated ${isSCF ? 'SCF' : 'structural-relaxation'} input with pw.x and records output using tee. Add only the scheduler, module, MPI, or launcher commands required by your computing environment.</div></div></div></div>`;
  }

  _escapeHTML(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  _emptyState() {
    return `
      <div class="pk-empty" style="flex:1;">
        <b>⌨</b><h3>No input file open</h3><p>Upload a file or create a new one.</p>
      </div>
    `;
  }

  _renderTabsHTML() {
    if(this.files.length>6)return `<div class="input-compact-files"><button data-file-idx="${Math.max(0,this.activeIdx-1)}" ${this.activeIdx<=0?'disabled':''}>‹</button><select id="input-active-file">${this.files.map((file,index)=>`<option value="${index}" ${index===this.activeIdx?'selected':''}>${this._escapeHTML(file.name)}</option>`).join('')}</select><button data-file-idx="${Math.min(this.files.length-1,this.activeIdx+1)}" ${this.activeIdx>=this.files.length-1?'disabled':''}>›</button><span>${this.files.length} files</span><button class="file-tab-close" data-close-idx="${this.activeIdx}" title="Close active file">×</button></div>`;
    return this.files.map((f, i) => `
      <div class="file-tab ${i === this.activeIdx ? 'active' : ''}" data-file-idx="${i}">
        <span>${f.name}</span>
        <span class="file-tab-close" data-close-idx="${i}">✕</span>
      </div>
    `).join('');
  }

  _bindEvents() {
    const dropZone = this.container.querySelector('#in-drop-zone');
    const fileInput = this.container.querySelector('#in-file-input');

    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop', e => {
      e.preventDefault(); dropZone.classList.remove('drag-over');
      this._handleFiles(Array.from(e.dataTransfer.files));
    });
    fileInput.addEventListener('change', e => { this._handleFiles(Array.from(e.target.files)); });

    this.container.querySelector('#btn-new-in-file')?.addEventListener('click', () => {
      this._addFile(this._uniqueName('untitled.in'), '&CONTROL\n  calculation = \'scf\'\n/\n');
    });
    this.container.querySelector('#btn-add-tab')?.addEventListener('click', () => {
      this._addFile(this._uniqueName('untitled.in'), '&CONTROL\n  calculation = \'scf\'\n/\n');
    });

    const ta = this.container.querySelector('#editor-textarea');
    if (ta) {
      ta.addEventListener('input', () => {
        if (this.files[this.activeIdx]) {
          this.files[this.activeIdx].content = ta.value;
        }
        this._refreshLineNumbers();
        this.undo.recordSoon(800);
      });
      ta.addEventListener('scroll', () => {
        const ln = this.container.querySelector('#line-numbers');
        if (ln) ln.scrollTop = ta.scrollTop;
      });
      ta.addEventListener('keydown', e => {
        if (e.ctrlKey && e.key === 's') { e.preventDefault(); this._downloadActive(); }
      });
    }

    this.container.querySelector('#btn-download-in')?.addEventListener('click', () => this._downloadActive());

    // Tab clicks — use event delegation
    this.container.querySelector('#file-tabs-bar').addEventListener('click', e => {
      const closeIdx = e.target.closest('[data-close-idx]');
      if (closeIdx) { this._closeFile(parseInt(closeIdx.dataset.closeIdx)); return; }
      const tab = e.target.closest('[data-file-idx]');
      if (tab) { this._switchTab(parseInt(tab.dataset.fileIdx)); }
    });
    this.container.querySelector('#input-active-file')?.addEventListener('change',e=>this._switchTab(Number(e.target.value)));
  }

  _setupEditorSplitter() {
    const splitter = this.container.querySelector('#editor-splitter');
    if (!splitter) return;
    splitter.addEventListener('mousedown', event => {
      event.preventDefault();
      this._splitterDrag = true;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', this._onSplitterMove);
      window.addEventListener('mouseup', this._onSplitterUp);
    });
    splitter.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const step = event.shiftKey ? 50 : 20;
      this._applySidebarWidth(this._sidebarWidth + (event.key === 'ArrowLeft' ? step : -step));
    });
    splitter.addEventListener('dblclick', () => this._applySidebarWidth(300));
    this._applySidebarWidth(this._sidebarWidth);
  }

  _resizeSidebarFromPointer(clientX) {
    if (!this._splitterDrag) return;
    const layout = this.container.querySelector('.editor-main-container');
    if (!layout) return;
    const rect = layout.getBoundingClientRect();
    this._applySidebarWidth(rect.right - clientX);
  }

  _applySidebarWidth(requestedWidth) {
    const layout = this.container.querySelector('.editor-main-container');
    const sidebar = this.container.querySelector('.editor-sidebar');
    const splitter = this.container.querySelector('#editor-splitter');
    if (!layout || !sidebar || !splitter) return;
    const minSidebar = 220;
    const minEditor = 320;
    const maxSidebar = Math.max(minSidebar, layout.getBoundingClientRect().width - minEditor - 7);
    this._sidebarWidth = Math.round(Math.max(minSidebar, Math.min(maxSidebar, requestedWidth)));
    sidebar.style.width = `${this._sidebarWidth}px`;
    splitter.setAttribute('aria-valuenow', String(this._sidebarWidth));
  }

  _stopSidebarResize() {
    this._splitterDrag = false;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('mousemove', this._onSplitterMove);
    window.removeEventListener('mouseup', this._onSplitterUp);
  }

  _bindSidebarEvents() {
    const sidebar = this.container.querySelector('.editor-sidebar');
    if (!sidebar) return;

    const inputs = sidebar.querySelectorAll('input[data-param], select[data-param], input[data-species], select[data-species]');
    inputs.forEach(inp => {
      inp.addEventListener('change', () => {
        const file = this.files[this.activeIdx];
        if (!file) return;
        const before = { cellChoice: file.params.cellChoice, ibrav: file.params.ibrav };

        if (inp.dataset.param) {
          const key = inp.dataset.param;
          before[key] = file.params[key];
          file.params[key] = inp.value;
          if (key === 'cellChoice') file.params.ibrav = undefined;   // the last choice made decides the cell
        } else if (inp.dataset.species) {
          const sym = inp.dataset.species;
          const field = inp.dataset.field;
          if (!file.params.speciesParams) file.params.speciesParams = {};
          if (!file.params.speciesParams[sym]) file.params.speciesParams[sym] = {};
          
          if (field === 'pseudo') {
            file.params.speciesParams[sym].pseudo = inp.value;
          } else {
            file.params.speciesParams[sym][field] = inp.value;
          }
        }

        // Re-generate the active file, or all files in a coordinated workflow.
        try {
          if (file.workflowId) this._regenerateWorkflow(file);
          else file.content = generateQEInput(file.protocolId, file.cifData, file.params);
        } catch (error) {
          // Keep the last valid input and settings
          Object.assign(file.params, before);
          showMessage(error.message, 'error');
          this.render();
          return;
        }
        
        // Update editor
        const ta = this.container.querySelector('#editor-textarea');
        if (ta) ta.value = file.content;
        this._refreshLineNumbers();
        this.undo.record();

        // If nspin or something that affects species UI changed, re-render sidebar partially?
        // For simplicity, re-render the whole thing if it's a major change, but let's just re-render sidebar for now.
        if (inp.dataset.param === 'cellChoice' || inp.dataset.param === 'ibrav' || inp.dataset.param === 'nspin' || inp.dataset.param === 'calculation' || inp.dataset.param === 'vdw_corr' || inp.dataset.param === 'occupations' || inp.dataset.field === 'pseudo') {
          this.render();
        }
      });
    });

    const changePath = edit => {
      const file = this.files[this.activeIdx], path = file?.params?.kPath;
      if (!path) return;
      // the end of the path has weight 1 but is not a break; if it gets a successor it must not become one
      const end = path.at(-1); if (end && Number(end.points) === 1 && end.breakAfter !== true) end.points = 20;
      edit(path, file.params);
      this._regenerateWorkflow(file);
      this.render();
    };
    sidebar.querySelectorAll('[data-k-field]').forEach(input => input.addEventListener('change', () => changePath((path, params) => {
      const index = parseInt(input.dataset.kIndex), point = path[index], field = input.dataset.kField; if (!point) return;
      if (field === 'special') {
        const q = (params.bandPoints || []).find(option => option.label === input.value);
        if (q) Object.assign(point, { label: q.label, x: q.x, y: q.y, z: q.z });
      } else if (field === 'label') point.label = input.value.trim();
      else if (field === 'break') { point.breakAfter = input.checked; point.points = input.checked ? 1 : 20; }
      else if (field === 'points') { point.points = input.value.trim() === '' ? '' : Number(input.value); delete point.breakAfter; }
      else {
        const wasSpecial = this._specialPoint(params, point);
        point[field] = readCoordinate(input.value);
        if (wasSpecial && !this._specialPoint(params, point)) point.label = `K${index + 1}`;   // X with other coordinates is not X any more
      }
    })));

    sidebar.querySelector('[data-band-reset]')?.addEventListener('click', () => {
      const file = this.files[this.activeIdx];
      if (!file) return;
      file.params.kPath = getSuggestedBandPath(file.cifData, file.params).kPath;
      this._regenerateWorkflow(file);
      this.render();
    });

    sidebar.querySelectorAll('[data-k-action]').forEach(button => button.addEventListener('click', () => changePath(path => {
      const i = parseInt(button.dataset.kIndex), action = button.dataset.kAction;
      if (action === 'add') path.push({ label: `K${path.length + 1}`, x: '', y: '', z: '', points: 20 });
      else if (action === 'remove') path.splice(i, 1);
      else { const j = action === 'up' ? i - 1 : i + 1; if (path[j]) [path[i], path[j]] = [path[j], path[i]]; }
    })));
    this._showBandSymmetry(this.files[this.activeIdx]);
  }

  _handleFiles(files) {
    files.forEach(f => {
      const reader = new FileReader();
      reader.onload = ev => this._addFile(f.name, ev.target.result);
      reader.readAsText(f);
    });
  }

  _regenerateWorkflow(file) {
    const workflow = file.workflowId.startsWith('bands-')
      ? generateBandsWorkflow(file.cifData, file.params)
      : file.workflowId.startsWith('charge-')
        ? generateChargeWorkflow(file.cifData, file.params)
        : file.workflowId.startsWith('bader-')
          ? generateBaderWorkflow(file.cifData, file.params)
          : file.workflowId.startsWith('phonon-')
            ? generateVibrationalWorkflow(file.cifData, file.params)
            : file.workflowId.startsWith('pw-')
              ? generatePWWorkflow(file.protocolId, file.cifData, file.params)
              : generateDOSWorkflow(file.cifData, file.params);
    Object.assign(file.params, workflow.params);
    workflow.files.forEach(generated => {
      const existing = this.files.find(f => f.workflowId === file.workflowId && f.name === generated.filename);
      if (existing) {
        existing.content = generated.text;
        existing.protocolId = generated.protocolId;
        existing.params = file.params;
      }
    });
  }

  _addFile(name, content, meta = {}) {
    // Avoid duplicates by name
    const existing = this.files.findIndex(f => f.name === name);
    if (existing >= 0) { this._switchTab(existing); return; }
    this.files.push({ 
      name, 
      content, 
      ...meta,
      params: meta.params || {}
    });
    this.activeIdx = this.files.length - 1;
    this.render();
  }

  _uniqueName(base) {
    const ext  = base.lastIndexOf('.') >= 0 ? base.slice(base.lastIndexOf('.')) : '';
    const stem = base.lastIndexOf('.') >= 0 ? base.slice(0, base.lastIndexOf('.')) : base;
    if (!this.files.find(f => f.name === base)) return base;
    let n = 1;
    while (this.files.find(f => f.name === `${stem}_${n}${ext}`)) n++;
    return `${stem}_${n}${ext}`;
  }

  _switchTab(idx) {
    // Save current textarea content
    const ta = this.container.querySelector('#editor-textarea');
    if (ta && this.files[this.activeIdx]) {
      this.files[this.activeIdx].content = ta.value;
    }
    this.activeIdx = idx;
    this.render();
  }

  _closeFile(idx) {
    this.files.splice(idx, 1);
    this.activeIdx = Math.min(this.activeIdx, this.files.length - 1);
    if (this.activeIdx < 0) this.activeIdx = 0;
    this.render();
  }

  _refreshLineNumbers() {
    const ta = this.container.querySelector('#editor-textarea');
    const ln = this.container.querySelector('#line-numbers');
    const lc = this.container.querySelector('#line-count-info');
    if (!ta || !ln) return;
    const lines = ta.value.split('\n').length;
    ln.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
    if (lc) lc.textContent = lines + ' lines';
  }

  _downloadActive() {
    const file = this.files[this.activeIdx];
    if (!file) return;
    const ta = this.container.querySelector('#editor-textarea');
    const content = ta ? ta.value : file.content;
    const blob = new Blob([content], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
  }

  destroy() { this._stopSidebarResize(); this._unbindKeys?.(); }
}
