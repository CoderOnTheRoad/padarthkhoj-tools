import { paperCardHTML, bindPaperButtons } from '../lib/paper.js';
import { escapeHTML } from '../lib/html.js';
import '../styles/home.css';

export const TOOL_GUIDES = [
  {id:'vis-multi-cif-generator',title:'Crystal Variant Generator',group:'Structure and pathways',purpose:'Creates substituted crystal variants with visual atom selection.',workflow:'Upload a CIF, select sites and replacement elements, then export the generated CIF structures. Review their composition and geometry.'},
  {id:'intermediate-maker',title:'Preset Reaction Pathways',group:'Structure and pathways',purpose:'Places predefined reaction intermediates at a user-selected site.',workflow:'Upload a catalyst CIF, choose a pathway, site and placement settings, then export starting structures for external relaxation.'},
  {id:'custom-pathway-builder',title:'Custom Pathway Designer',group:'Structure and pathways',purpose:'Builds user-defined intermediate sequences and branching pathways.',workflow:'Supply the catalyst structure and intermediate templates, define attachment and pathway settings, then export placed structures and a reusable pathway JSON.'},
  {id:'cif-editor',title:'Structure-to-QE Studio',group:'Quantum ESPRESSO workflows',purpose:'Prepares editable Quantum ESPRESSO inputs and coordinated workflow scripts.',workflow:'Upload a CIF, inspect or edit the structure, choose a calculation and review its settings, then export files for external QE execution.'},
  {id:'input-editor',title:'QE Input Studio',group:'Quantum ESPRESSO workflows',purpose:'Edits QE input text and settings for generated workflow files.',workflow:'Open generated inputs or upload .in/.pwi files, review and edit the text, then download the files for execution outside the application.'},
  {id:'output-processor',title:'QE Output Studio',group:'Quantum ESPRESSO workflows',purpose:'Extracts structural information from supported QE output files.',workflow:'Upload QE outputs, inspect the available structures and calculation information, then export CIF files. Check convergence and completion in the original logs.'},
  {id:'bader-charge-analysis',title:'Bader Charge Studio',group:'Analysis and figures',purpose:'Maps imported Bader populations to atoms and derives net charges.',workflow:'Upload ACF.dat and matching QE or VASP structure/reference data, verify atom order and valence references, then inspect charges and export tables. Density partitioning is performed externally.'},
  {id:'pdos-analysis',title:'QE & VASP PDOS Analyzer',group:'Analysis and figures',purpose:'Selects and sums supported atom, orbital and spin contributions.',workflow:'Upload QE PDOS files or a VASP DOSCAR with its matching POSCAR/CONTCAR for species mapping, choose contributions and energy alignment, then export processed CSV data or plots.'},
  {id:'scientific-dos-plotter',title:'DOS Plotter',group:'Analysis and figures',purpose:'Styles DOS curves and prepares individual, overlay or multipanel figures.',workflow:'Upload compatible DOS CSV files, select channels and figure settings, then export PNG/SVG figures or batch ZIP files. Save styles as reusable templates.'},
  {id:'orbital-metrics-calculator',title:'Orbital Metrics Calculator',group:'Analysis and figures',purpose:'Calculates integrated spectral weights, DOS centres and user-defined descriptors.',workflow:'Upload compatible PDOS CSV files, select channels, energy windows and metrics, then calculate and export CSV/Excel tables. Check normalization before interpreting spectral weights as electron counts.'},
  {id:'zpe-ts-calculator',title:'ZPE & TS Calculator',group:'Analysis and figures',purpose:'Calculates harmonic vibrational thermochemical contributions.',workflow:'Enter or upload frequencies in THz and set the temperature, review excluded-mode warnings and the selected approximation, then export ZPE, thermal energy, entropy and free-energy corrections as CSV/Excel.'},
  {id:'free-energy-plotter',title:'Free Energy Diagram Studio',group:'Analysis and figures',purpose:'Plots supplied state energies as reaction-coordinate diagrams.',workflow:'Upload a three-column CSV of step index, path label and energy, or enter the data directly. Edit labels and connections, then export figures. Apply required energy corrections before plotting.'},
];

export class HomePage {
  constructor(container, appState, navigate) {
    this.container=container;
    this.navigate=navigate;
  }

  render() {
    const groups=[...new Set(TOOL_GUIDES.map(tool=>tool.group))];
    this.container.innerHTML=`<div class="home-overview">
      <header class="home-intro"><p class="home-eyebrow">Padarthkhoj Tools</p>
        <h1>Choose a tool for your next step</h1>
        <p>Prepare structures and calculation files, analyse supported outputs, and create figures. Each guide shows what to supply and what you can export.</p>
        <p class="home-scope">Files are processed in your browser. Run DFT and density partitioning externally, verify scientific settings, and download your work before refreshing or closing the page.</p>
      </header>
      ${paperCardHTML()}
      ${groups.map(group=>`<section class="home-group" aria-label="${escapeHTML(group)}"><h2>${escapeHTML(group)}</h2><div class="home-tool-grid">
        ${TOOL_GUIDES.filter(tool=>tool.group===group).map(tool=>`<article class="home-tool-card">
          <h3>${escapeHTML(tool.title)}</h3>
          <p><strong>What it does</strong> ${escapeHTML(tool.purpose)}</p>
          <p><strong>How to use it</strong> ${escapeHTML(tool.workflow)}</p>
          <button type="button" class="btn btn-primary" data-open-tool="${tool.id}" aria-label="Open ${escapeHTML(tool.title)}">Open tool <span aria-hidden="true">→</span></button>
        </article>`).join('')}
      </div></section>`).join('')}
    </div>`;
    bindPaperButtons(this.container);
    this.container.querySelectorAll('[data-open-tool]').forEach(button=>{
      button.addEventListener('click',()=>this.navigate(button.dataset.openTool));
    });
  }
}
