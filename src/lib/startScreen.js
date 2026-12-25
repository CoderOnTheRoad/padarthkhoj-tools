// ─────────────────────────────────────────────────────────────────────────────
// Starting screens (UI step 2): while a tool has nothing loaded, its empty view
// also shows what the tool makes (a small line drawing), how it works in three
// steps, a "Try with example data" button and a privacy note.
// The block is added beside each tool's own empty screen and hides with it, so
// the tools' code is untouched. To revert: drop this module, its call in main.js
// and the "Starting screens" section of calmUI.css.
// ─────────────────────────────────────────────────────────────────────────────

const A = 'stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
const AXES = '<path d="M14 8v66h136" stroke="var(--border-hi, #3b4353)" fill="none" stroke-width="1.2"/>';

/** Small drawings of what each tool produces (160 × 84, accent colour). */
export const PREVIEWS = {
  pdos: `${AXES}<path d="M14 41h136" stroke="var(--border-hi, #3b4353)" stroke-dasharray="2 3" fill="none"/><path ${A} d="M16 40c14 0 18-6 26-6s10-22 18-22 8 26 16 26 10-8 18-8 12 6 20 6 14-4 34-4"/><path ${A} opacity=".55" d="M16 42c14 0 18 5 26 5s10 18 18 18 8-22 16-22 10 7 18 7 12-5 20-5 14 3 34 3"/><path d="M96 8v66" stroke="var(--warn, #f59e0b)" stroke-width="1.2" stroke-dasharray="3 3"/>`,
  dos: `${AXES}<path d="M16 72c10 0 14-30 22-30s8 18 14 18 8-44 16-44 8 40 14 40 10-14 16-14" fill="currentColor" opacity=".16"/><path ${A} d="M16 72c10 0 14-30 22-30s8 18 14 18 8-44 16-44 8 40 14 40 10-14 16-14 10 14 30 14"/><path d="M98 8v66" stroke="var(--warn, #f59e0b)" stroke-width="1.2" stroke-dasharray="3 3"/>`,
  xrd: `${AXES}<path ${A} d="M30 74V58M46 74V20M58 74V50M78 74V36M92 74V62M108 74V44M126 74V66M138 74V54"/><path d="M16 74h134" stroke="currentColor" opacity=".35"/>`,
  energy: `${AXES}<path ${A} stroke-width="2.4" d="M22 30h18M58 46h18M94 22h18M130 58h18"/><path ${A} stroke-dasharray="3 3" opacity=".6" d="M40 30l18 16M76 46l18-24M112 22l18 36"/>`,
  zpe: `<path ${A} d="M30 10c8 50 24 66 50 66s42-16 50-66"/><path d="M45 62h70M41 50h78M37 38h86M34 26h92" stroke="currentColor" opacity=".55" stroke-width="1.2"/><circle cx="80" cy="62" r="2.6" fill="currentColor"/>`,
  metrics: `${AXES}<rect x="44" y="8" width="56" height="66" fill="currentColor" opacity=".08"/><path ${A} d="M16 72c12 0 16-16 26-16s10-40 22-40 12 34 20 34 12-14 18-14 12 18 48 18"/><path d="M68 8v66" stroke="currentColor" stroke-width="1.4"/><circle cx="68" cy="16" r="3" fill="currentColor"/>`,
  bader: [0, 1, 2, 3, 4].flatMap(i => [0, 1, 2].map(j => `<circle cx="${28 + i * 26 + (j % 2) * 13}" cy="${22 + j * 20}" r="8" fill="${(i + j) % 3 ? 'var(--accent2, #7d91b2)' : 'var(--danger, #ef4444)'}" opacity="${0.35 + ((i * 3 + j) % 4) * 0.15}"/>`)).join(''),
  structure: `<path ${A} opacity=".6" d="M56 22l24-12 24 12v28l-24 12-24-12z M80 10v26 M56 22l24 14 24-14"/>${[[56, 22], [80, 10], [104, 22], [104, 50], [80, 62], [56, 50], [80, 36]].map(([x, y], k) => `<circle cx="${x}" cy="${y}" r="${k === 6 ? 6 : 5}" fill="currentColor" opacity="${k === 6 ? 1 : 0.75}"/>`).join('')}`,
  variants: [0, 1, 2].map(n => `<g transform="translate(${10 + n * 50} 18)">${[0, 1, 2].flatMap(i => [0, 1].map(j => `<circle cx="${8 + i * 14}" cy="${8 + j * 16}" r="5" fill="${i === n && j === 0 ? 'var(--warn, #f59e0b)' : 'currentColor'}" opacity="${i === n && j === 0 ? 1 : 0.55}"/>`)).join('')}<rect x="0" y="0" width="44" height="40" rx="5" fill="none" stroke="var(--border-hi, #3b4353)"/></g>`).join(''),
  gallery: [0, 1, 2, 3].map(k => `<g transform="translate(${22 + (k % 2) * 62} ${6 + Math.floor(k / 2) * 38})"><rect width="54" height="32" rx="5" fill="none" stroke="var(--border-hi, #3b4353)"/><circle cx="18" cy="16" r="5" fill="currentColor" opacity=".7"/><circle cx="32" cy="12" r="4" fill="currentColor" opacity=".45"/><circle cx="34" cy="22" r="3.5" fill="currentColor" opacity=".35"/></g>`).join(''),
  image: `<rect x="30" y="6" width="100" height="72" rx="6" fill="none" stroke="var(--border-hi, #3b4353)"/>${[[60, 30], [80, 22], [100, 30], [100, 50], [80, 58], [60, 50]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="currentColor" opacity=".7"/>`).join('')}<path ${A} opacity=".5" d="M60 30l20-8 20 8v20l-20 8-20-8z"/>`,
  adsorbate: `${[0, 1, 2, 3, 4, 5].map(i => `<circle cx="${20 + i * 24}" cy="66" r="9" fill="currentColor" opacity=".45"/>`).join('')}<path ${A} d="M80 57V40"/><circle cx="80" cy="34" r="6" fill="var(--danger, #ef4444)" opacity=".8"/><circle cx="92" cy="26" r="4" fill="currentColor"/><circle cx="68" cy="26" r="4" fill="currentColor"/><path ${A} d="M80 34l12-8M80 34l-12-8"/>`,
  pathway: [0, 1, 2].map(n => `<g transform="translate(${18 + n * 50} 30)"><circle cx="12" cy="12" r="7" fill="currentColor" opacity=".8"/><circle cx="24" cy="6" r="4" fill="currentColor" opacity=".5"/>${n > 0 ? '<circle cx="2" cy="22" r="4" fill="currentColor" opacity=".5"/>' : ''}</g>`).join('') + `<path ${A} d="M50 42h14m-4-4 4 4-4 4M100 42h14m-4-4 4 4-4 4"/>`,
  input: `<rect x="40" y="4" width="80" height="76" rx="5" fill="none" stroke="var(--border-hi, #3b4353)"/><path d="M50 18h20M50 28h34M50 38h28M50 48h40M50 58h24M50 68h32" stroke="currentColor" stroke-width="2" opacity=".55" stroke-linecap="round"/><path d="M78 18h24M90 28h16M84 38h22" stroke="var(--accent3, #3f8a78)" stroke-width="2" stroke-linecap="round"/>`,
  output: `${AXES}<path ${A} d="M18 14c8 30 16 40 26 46s20 6 30 8 30 2 72 2"/>${[18, 30, 44, 60, 78, 100, 124, 146].map((x, i) => `<circle cx="${x}" cy="${[14, 40, 56, 62, 66, 68, 69, 70][i]}" r="2.6" fill="currentColor"/>`).join('')}`,
};

/**
 * Each tool's empty view. `at` = the tool's own empty element; `place` = 'inside' (add at its end)
 * or 'after' (add right after it and show only while it shows).
 */
export const START_SCREENS = Object.freeze({
  'vis-multi-cif-generator': { at: '.vg-upload-overlay', place: 'inside', preview: 'variants', steps: ['Drop a structure', 'Click atoms to choose the sites to change', 'Generate the variants and download them'] },
  'structure-gallery': { at: '.sg-empty', place: 'inside', preview: 'gallery', steps: ['Drop many structures at once', 'Compare them side by side', 'Export a table or images'] },
  'image-studio': { at: '.ist-empty', place: 'inside', preview: 'image', steps: ['Open one or more structures', 'Set the style, view and labels', 'Export a publication image'] },
  'xrd-simulator': { at: '.xrd-workspace .pk-empty', place: 'inside', preview: 'xrd', steps: ['Add a structure or pick an example', 'Set radiation, range and peak shape', 'Compare with a measured pattern and export'] },
  'intermediate-maker': { at: '.im-drop', place: 'after', preview: 'adsorbate', steps: ['Upload the catalyst surface', 'Pick the active site and the anchor', 'Place the intermediates and export'] },
  'custom-pathway-builder': { at: '.cpb-empty-card', place: 'after', preview: 'pathway', steps: ['Upload the intermediate molecules', 'Put them in pathway order', 'Use the pathway with a catalyst'] },
  'bader-charge-analysis': { at: '.bca-workspace > .bca-upload-card', place: 'after', preview: 'bader', steps: ['Upload ACF.dat or a Bader Excel file', 'Add the structure to see charges in 3D', 'Download the Excel summary'] },
  'pdos-analysis': { at: '.pdos-message', place: 'inside', preview: 'pdos', steps: ['Drop projwfc.x files or a VASP DOSCAR', 'Choose atoms and orbitals', 'Export the plot, CSV or integrals'] },
  'scientific-dos-plotter': { at: '.sdp-empty', place: 'inside', preview: 'dos', steps: ['Upload CSV files from the PDOS Analyzer', 'Style the curves, labels and windows', 'Export a publication figure'] },
  'orbital-metrics-calculator': { at: '.omc-empty', place: 'inside', preview: 'metrics', steps: ['Upload PDOS CSV files', 'Choose orbitals and the energy window', 'Calculate ∫DOS (occupancy) and DOS centres'] },
  'zpe-ts-calculator': { at: '.zts-empty', place: 'inside', preview: 'zpe', steps: ['Enter the frequencies (THz or cm⁻¹)', 'Set the temperature', 'Calculate ZPE and TS'] },
  'free-energy-plotter': { at: '.fep-plot-hint', place: 'inside', preview: 'energy', steps: ['Upload a CSV or DFT outputs, or type energies', 'Choose the reaction and limiting step', 'Style the diagram and export it'] },
  'cif-editor': { at: '.cif-upload-overlay', place: 'inside', preview: 'structure', steps: ['Drop a structure', 'Check the atoms and settings', 'Create the QE input file'] },
  'input-editor': { at: '.editor-area .pk-empty', place: 'inside', preview: 'input', steps: ['Upload .in or .pwi files, or create one', 'Edit with checks and hints', 'Download the file'] },
  'output-processor': { at: '.qp-drop-screen', place: 'inside', preview: 'output', steps: ['Drop .out files from relax or vc-relax runs', 'Check energies and the final structure', 'Save as CIF or coordinates'] },
});

const PRIVACY = 'Files stay in this browser. Nothing is uploaded.';
const visible = el => Boolean(el && el.offsetParent) && !el.closest('[hidden]');

/** Build the block for one tool. Exported for tests. */
export function buildStartBlock(doc, spec, { exampleButton = false } = {}) {
  const block = doc.createElement('div');
  block.className = 'pk-start';
  block.innerHTML = `
    <div class="pk-start-row">
      <figure class="pk-start-preview" aria-hidden="true"><svg viewBox="0 0 160 84">${PREVIEWS[spec.preview] || ''}</svg></figure>
      <ol class="pk-start-steps">${spec.steps.map(s => `<li>${s}</li>`).join('')}</ol>
    </div>
    ${exampleButton ? '<button type="button" class="pk-start-example">Try with example data</button>' : ''}
    <p class="pk-start-privacy">${PRIVACY}</p>`;
  return block;
}

function apply(content, pageId) {
  const spec = START_SCREENS[pageId];
  if (!spec) return;
  const anchor = content.querySelector(spec.at);
  let block = content.querySelector('.pk-start');
  if (!anchor) { block?.remove(); return; }
  if (!block) {
    // The card always carries the one "Try with example data" button. The tool's own example link in this
    // empty view (if any) is hidden and the card's button presses it; otherwise the panel's one is pressed.
    const own = anchor.querySelector(':scope > .pk-test-btn')
      || (spec.place === 'after' ? [...(anchor.parentElement?.children || [])].find(c => c.matches('.pk-test-btn')) : null);
    const target = () => own || content.querySelector('.pk-test-btn')
      || [...content.querySelectorAll('button')].find(b => !b.closest('.pk-start') && /^\W*load test data|^\W*load example/i.test(b.textContent.trim()));
    block = buildStartBlock(content.ownerDocument, spec, { exampleButton: Boolean(target()) });
    block.querySelector('.pk-start-example')?.addEventListener('click', () => target()?.click());
    own?.classList.add('pk-start-replaced');
    if (spec.place === 'after') anchor.after(block); else anchor.append(block);
    anchor.classList.add('pk-start-host');
  }
  if (spec.place === 'after') { const show = visible(anchor); if (block.hidden === show) block.hidden = !show; }
}

/** Keep the starting screen of the open tool in place. Returns { dispose }. */
export function watchStartScreen(content, pageId) {
  if (!content || !START_SCREENS[pageId]) return { dispose() {} };
  let queued = false, disposed = false;
  const run = () => { queued = false; if (!disposed) apply(content, pageId); };
  const schedule = () => { if (!queued) { queued = true; setTimeout(run, 40); } };
  const mo = new MutationObserver(schedule);
  mo.observe(content, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
  schedule();
  return { dispose() { disposed = true; mo.disconnect(); } };
}
