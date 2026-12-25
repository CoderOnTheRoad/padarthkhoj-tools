// ✦ Assistant — short notes on every tool (shown by "What does this page do?" and given to the model, so it
// answers from these words instead of guessing), plus extra words that help find a tool from a request.

export const PAGE_NOTES = {
  'home': {
    keywords: ['home', 'start', 'overview'],
    notes: 'The opening page: four common tasks, all tools with one line each, the article to cite and links. Click a tool to open it.',
  },
  'cif-editor': {
    keywords: ['cif', 'structure', 'qe', 'pw', 'input', 'atoms', 'edit', 'pseudopotential', 'kpoints'],
    notes: 'Load a CIF (or other structure file), look at it in 3D, change atoms and cell, and write a Quantum ESPRESSO pw.x input with a chosen protocol. Start by dropping a CIF on the page.',
  },
  'input-editor': {
    keywords: ['input', 'pw.x', 'pw', 'namelist', 'check', 'qe', 'editor'],
    notes: 'Edit a pw.x input file with checks for common mistakes. Files made in the Structure-to-QE Studio open here. Start by opening or pasting an input file.',
  },
  'output-processor': {
    keywords: ['output', 'relax', 'scf', 'convergence', 'final', 'coordinates', 'qe', 'out'],
    notes: 'Read a QE output file: final structure as CIF and coordinates, energies and steps. Start by dropping a pw.x output file.',
  },
  'vis-multi-cif-generator': {
    keywords: ['variant', 'substitution', 'doping', 'dopant', 'replace', 'multiple', 'cif'],
    notes: 'Make substitution variants of a crystal (replace atoms by other elements) and download them as CIFs.',
  },
  'structure-gallery': {
    keywords: ['gallery', 'compare', 'many', 'structures', 'grid'],
    notes: 'View and compare many structure files side by side.',
  },
  'image-studio': {
    keywords: ['image', 'render', 'picture', 'png', 'tiff', 'publication', 'structure image', 'element key', 'balls'],
    notes: 'Publication-quality pictures of crystal structures: atom and bond style, lighting, labels, notes, an element key (balls with symbols), and export as PNG, TIFF or JPG.',
  },
  'xrd-simulator': {
    keywords: ['xrd', 'diffraction', 'powder', 'pattern', 'bragg', 'peaks', 'x-ray'],
    notes: 'Theoretical powder X-ray diffraction pattern from a CIF, POSCAR or QE file: peaks, intensities and export.',
  },
  'structure-builder': {
    keywords: ['slab', 'surface', 'molecule', 'cluster', 'heterostructure', 'build', 'supercell', 'vacuum', 'adsorbate'],
    notes: 'Build slabs (surfaces), molecules, clusters and heterostructures, with supercells and vacuum, and export them.',
  },
  'intermediate-maker': {
    keywords: ['intermediate', 'pathway', 'catalysis', 'adsorbate', 'her', 'oer', 'orr', 'co2rr', 'nrr', 'anchor'],
    notes: 'Place the intermediates of built-in catalytic pathways (e.g. OER, ORR, HER) on a surface at a chosen anchor atom and export the structures.',
  },
  'custom-pathway-builder': {
    keywords: ['custom', 'pathway', 'mechanism', 'intermediates', 'reusable'],
    notes: 'Design your own reaction pathways (lists of intermediates) to reuse in the pathway tools.',
  },
  'bader-charge-analysis': {
    keywords: ['bader', 'charge', 'acf', 'acf.dat', 'excel', 'charge transfer'],
    notes: 'Read Bader ACF.dat files, compute charges and charge transfer per atom, show them on the structure and export to Excel.',
  },
  'free-energy-plotter': {
    keywords: ['free energy', 'diagram', 'gibbs', 'overpotential', 'step', 'reaction', 'energy diagram'],
    notes: 'Plot reaction free-energy step diagrams for one or more pathways, with labels and export.',
  },
  'pdos-analysis': {
    keywords: ['pdos', 'projected', 'dos', 'orbital', 'atom', 'species', 'projwfc', 'vasp', 'doscar', 'band centre', 'd-band'],
    notes: 'Load QE projwfc.x PDOS files or a VASP DOSCAR (with the structure), pick atoms on the structure, by element, by distance or by number, choose orbitals and spin view, smooth, integrate a window and compute band centres. Send the result to the DOS Plotter.',
  },
  'scientific-dos-plotter': {
    keywords: ['dos', 'plot', 'figure', 'overlay', 'stacked', 'multipanel', 'fermi', 'occupation', 'centre', 'pdos plot'],
    notes: 'Make journal DOS/PDOS figures from DOS tables: layouts individual, overlay, multipanel and stacked; curve colours and styles; axes, Fermi line, reference lines, text, regions; smoothing, integration window, occupation and band centre marks; export PNG, TIFF, SVG, PDF and plotted data.',
  },
  'data-plotter': {
    keywords: ['plot', 'graph', 'csv', 'excel', 'worksheet', 'columns', 'origin', 'scatter', 'line'],
    notes: 'A worksheet and graph tool like Origin: import CSV, text or Excel, paste columns, make line and scatter graphs and export journal figures.',
  },
  'figure-maker': {
    keywords: ['figure', 'panel', 'layout', 'arrows', 'shapes', 'text', 'compose', 'page', 'combine'],
    notes: 'Put whole figures together on a page: graphs sent from other tools, lines, arrows, shapes and LaTeX text, with rulers, guides, snapping and layers.',
  },
  'orbital-metrics-calculator': {
    keywords: ['occupancy', 'occ', 'isw', 'integrated weight', 'integrated spectral weight', 'spectral weight', 'centre', 'band centre', 'metrics', 'formula', 'orbital'],
    notes: 'Compute ∫DOS dE (occupancy, occ, integrated weight and ISW are names for the same number; the user picks one), DOS centre and custom formulas from orbital DOS data. It is not automatically an electron count.',
  },
  'zpe-ts-calculator': {
    keywords: ['zpe', 'ts', 'entropy', 'vibration', 'frequencies', 'thermochemistry', 'zero point'],
    notes: 'Zero-point energy and TS (vibrational entropy) from frequencies, in the harmonic approximation.',
  },
};
