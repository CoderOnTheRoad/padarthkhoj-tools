// ─────────────────────────────────────────────────────────────────────────────
// Texts of the Home page. Tool names, icons and groups come from the sidebar (index.html);
// test/home.test.js fails when a sidebar tool has no line here, or a line has no tool.
// ─────────────────────────────────────────────────────────────────────────────

/** One line per tool: what it does. */
export const TOOL_LINES = Object.freeze({
  'structure-builder': 'Make slabs, molecules, clusters and heterostructures.',
  'vis-multi-cif-generator': 'Replace chosen atoms and download every variant.',
  'structure-gallery': 'View and compare many structures side by side.',
  'image-studio': 'Make publication images of a structure.',
  'xrd-simulator': 'Calculate a powder pattern and compare it with your data.',
  'intermediate-maker': 'Place intermediates of known reactions on a surface.',
  'custom-pathway-builder': 'Define your own reaction pathway and reuse it.',
  'bader-charge-analysis': 'Turn ACF.dat into charges, tables and a 3D view.',
  'pdos-analysis': 'Sum DOS by atom, element and orbital.',
  'scientific-dos-plotter': 'Style and export DOS and PDOS figures.',
  'orbital-metrics-calculator': 'Get occupancy and DOS centres, such as the d-band centre.',
  'zpe-ts-calculator': 'Get ZPE and TS from vibrational frequencies.',
  'free-energy-plotter': 'Draw reaction free-energy diagrams.',
  'data-plotter': 'Plot CSV, text or Excel data.',
  'figure-maker': 'Join graphs, structures and labels into one figure.',
  'cif-editor': 'Load a structure, edit atoms and write the QE input.',
  'input-editor': 'Edit and check pw.x input files.',
  'output-processor': 'Read energies and the final structure from QE outputs.',
});

/** What people come to do, and the tools for it (the first is the usual start). */
export const TASKS = Object.freeze([
  { title: 'Build a structure', text: 'Slabs, molecules, variants', tools: ['structure-builder', 'vis-multi-cif-generator', 'intermediate-maker'] },
  { title: 'Make a QE input', text: 'From a CIF, POSCAR or other file', tools: ['cif-editor', 'input-editor'] },
  { title: 'Analyse results', text: 'Outputs, DOS, charges, ZPE', tools: ['output-processor', 'pdos-analysis', 'bader-charge-analysis', 'zpe-ts-calculator'] },
  { title: 'Plot figures', text: 'Data, energy diagrams, full figures', tools: ['data-plotter', 'free-energy-plotter', 'figure-maker'] },
]);

/** Same numbers as the newest entry in CHANGELOG.md (checked by the test). */
export const BENCHMARK = Object.freeze({ checks: '3,232', suites: 26 });
