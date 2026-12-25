// Builds public/docs/k-paths.html — the "How the band path is chosen" page that the
// Input Editor links to. Everything on the page about special points comes from
// src/lib/bandPathDocs.js, which test/bandPathDocs.test.js checks against the generator.
//
//   node scripts/build-kpath-docs.mjs          (writes the page)
//   test/bandPathDocs.test.js                  (fails when the page is out of date)

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BAND_PATH_DOCS, QE_IBRAV_DOCS } from '../src/lib/bandPathDocs.js';
import { parseCIF } from '../src/lib/cifParser.js';
import { generateBandsWorkflow, getSuggestedBandPath } from '../src/lib/qeGenerator.js';

const root = new URL('../', import.meta.url);

const REFS = [
  { id: 'sc2010', text: 'W. Setyawan and S. Curtarolo, “High-throughput electronic band structure calculations: Challenges and tools”, <i>Comput. Mater. Sci.</i> <b>49</b>, 299–312 (2010).',
    doi: '10.1016/j.commatsci.2010.05.010', extra: '<a href="https://arxiv.org/abs/1004.2974">arXiv:1004.2974</a>', note: 'The convention used on this site: lattice types, variants, standard primitive cells, special points and paths (Tables 2–24 and Figures 1–23).' },
  { id: 'hinuma2017', text: 'Y. Hinuma, G. Pizzi, Y. Kumagai, F. Oba and I. Tanaka, “Band structure diagram paths based on crystallography”, <i>Comput. Mater. Sci.</i> <b>128</b>, 140–184 (2017).',
    doi: '10.1016/j.commatsci.2016.10.015', extra: '<a href="https://arxiv.org/abs/1602.06402">arXiv:1602.06402</a>', note: 'An alternative convention built on the space group (implemented in SeeK-path); handles crystals without inversion symmetry and the cases the 2010 convention does not.' },
  { id: 'qe2009', text: 'P. Giannozzi <i>et al.</i>, “QUANTUM ESPRESSO: a modular and open-source software project for quantum simulations of materials”, <i>J. Phys.: Condens. Matter</i> <b>21</b>, 395502 (2009).',
    doi: '10.1088/0953-8984/21/39/395502', note: 'Quantum ESPRESSO.' },
  { id: 'qe2017', text: 'P. Giannozzi <i>et al.</i>, “Advanced capabilities for materials modelling with Quantum ESPRESSO”, <i>J. Phys.: Condens. Matter</i> <b>29</b>, 465901 (2017).',
    doi: '10.1088/1361-648X/aa8f79', note: 'Quantum ESPRESSO.' },
  { id: 'inputpw', text: 'Quantum ESPRESSO, <i>Input File Description: pw.x</i> (INPUT_PW).', url: 'https://www.quantum-espresso.org/Doc/INPUT_PW.html',
    note: 'Definitions of ibrav, celldm, the primitive vectors pw.x builds, and K_POINTS crystal_b.' },
  { id: 'ase2017', text: 'A. H. Larsen <i>et al.</i>, “The atomic simulation environment — a Python library for working with atoms”, <i>J. Phys.: Condens. Matter</i> <b>29</b>, 273002 (2017).',
    doi: '10.1088/1361-648X/aa680e', note: 'ASE implements the same 2010 convention; its results (ASE 3.29) are the reference in this site’s band-path benchmark.' },
];
const cite = id => { const n = REFS.findIndex(r => r.id === id) + 1; return `<a class="cite" href="#ref-${id}">[${n}]</a>`; };

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function workedExample() {
  const cif = parseCIF(fs.readFileSync(new URL('benchmarks/fixtures/xrd/CeO2.cif', root), 'utf8'));
  const s = getSuggestedBandPath(cif);
  const text = generateBandsWorkflow(cif, { baseName: 'ceo2' }).files[1].text;
  const block = text.slice(text.indexOf('K_POINTS')).split(/\n\s*\n/)[0].trim();
  return { s, block };
}

function variantSection(d) {
  const anchors = d.lattice === 'TRI' ? `<span id="${d.variant.replace('1', '2')}"></span>` : '';
  const params = d.params.length
    ? `<h4>Parameters</h4><ul class="params">${d.params.map(p => `<li>${p.html}</li>`).join('')}</ul>`
    : '';
  const rowsHtml = d.points.map(p => `<tr><th>${p.name}</th>${p.html.map(x => `<td>${x}</td>`).join('')}</tr>`).join('');
  return `
<section class="variant" id="${d.variant}">${anchors}
  <h3><span class="tag">${d.variant}</span> ${d.name}</h3>
  <dl class="facts">
    <dt>Conventional cell</dt><dd>${d.conventional}</dd>
    ${d.condition ? `<dt>This variant when</dt><dd>${d.condition}</dd>` : ''}
    <dt>Standard primitive vectors</dt><dd>${d.primitive.map(v => `<code>${v}</code>`).join(' ')}</dd>
  </dl>
  ${params}
  <h4>Special points <small>(fractions of the standard cell’s reciprocal vectors b₁, b₂, b₃)</small></h4>
  <div class="table-wrap"><table class="pts"><thead><tr><th>Point</th><th>× b₁</th><th>× b₂</th><th>× b₃</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
  <p class="path"><span>Path</span> ${d.path}</p>
</section>`;
}

export function renderKPathDocs() {
  const { s, block } = workedExample();
  const groups = [];
  for (const d of BAND_PATH_DOCS) {
    const g = groups.find(x => x.lattice === d.lattice);
    if (g) g.items.push(d); else groups.push({ lattice: d.lattice, items: [d] });
  }
  const NAMES = { CUB: 'Cubic', FCC: 'Face-centred cubic', BCC: 'Body-centred cubic', TET: 'Tetragonal', BCT: 'Body-centred tetragonal', ORC: 'Orthorhombic', ORCF: 'Face-centred orthorhombic',
    ORCI: 'Body-centred orthorhombic', ORCC: 'C-centred orthorhombic', HEX: 'Hexagonal', RHL: 'Rhombohedral', MCL: 'Monoclinic', MCLC: 'C-centred monoclinic', TRI: 'Triclinic' };
  const toc = groups.map(g => `<li><span>${NAMES[g.lattice]}</span>${g.items.map(d => `<a href="#${d.variant}">${d.variant}</a>`).join('')}</li>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>How the band path is chosen · PadarthKhoj</title>
<meta name="description" content="How PadarthKhoj chooses the k-point path for a Quantum ESPRESSO band structure: Setyawan–Curtarolo lattice types, special points, and how they are written for pw.x.">
<link rel="icon" href="../favicon.svg">
<style>
:root { --bg:#fbfaf7; --panel:#ffffff; --ink:#1d2129; --muted:#5d6472; --line:#e3e1db; --accent:#2f5fa8; --accent-soft:#e8eef8; --warn:#8a5a00; --warn-soft:#fbf1dc; --code:#f3f2ee; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#14161b; --panel:#1b1e24; --ink:#e6e8ec; --muted:#9aa2b1; --line:#2c313a; --accent:#8ab0ee; --accent-soft:#1e2a3d; --warn:#e8bd6a; --warn-soft:#2e2615; --code:#22262e; } }
:root[data-theme="dark"] { --bg:#14161b; --panel:#1b1e24; --ink:#e6e8ec; --muted:#9aa2b1; --line:#2c313a; --accent:#8ab0ee; --accent-soft:#1e2a3d; --warn:#e8bd6a; --warn-soft:#2e2615; --code:#22262e; }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font: 16px/1.6 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; }
main { max-width: 860px; margin: 0 auto; padding: 32px 16px 80px; }
h1, h2, h3, h4, .tag, .facts dt, .path span, nav, table th, .toc span { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
h1 { font-size: 1.9rem; line-height: 1.25; margin: 0 0 8px; letter-spacing: -0.01em; }
.lede { color: var(--muted); font-size: 1.08rem; margin: 0 0 28px; }
h2 { font-size: 1.3rem; margin: 48px 0 12px; padding-top: 8px; border-top: 1px solid var(--line); }
h3 { font-size: 1.08rem; margin: 0 0 10px; }
h4 { font-size: .92rem; margin: 16px 0 6px; color: var(--muted); font-weight: 600; }
h4 small { font-weight: 400; }
a { color: var(--accent); }
code, pre { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; font-size: .86em; }
code { background: var(--code); padding: 1px 5px; border-radius: 4px; white-space: nowrap; }
pre { background: var(--code); padding: 14px 16px; border-radius: 8px; overflow-x: auto; line-height: 1.45; border: 1px solid var(--line); }
.back { display:inline-block; margin-bottom: 20px; font: 14px system-ui, sans-serif; text-decoration: none; }
ol.steps { padding-left: 1.3em; } ol.steps > li { margin-bottom: 14px; } ol.steps b { font-family: system-ui, sans-serif; }
.formula { display:block; margin: 8px 0; padding: 8px 12px; background: var(--accent-soft); border-radius: 6px; font-family: ui-monospace, Menlo, monospace; font-size: .9em; overflow-x:auto; }
.note { background: var(--warn-soft); border-left: 3px solid var(--warn); padding: 10px 14px; border-radius: 0 6px 6px 0; margin: 14px 0; }
.toc { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 6px 18px; }
.toc li { display:flex; flex-wrap: wrap; align-items: baseline; gap: 6px; padding: 4px 0; border-bottom: 1px dotted var(--line); }
.toc span { font-size: .88rem; color: var(--muted); margin-right: auto; }
.toc a { font: 600 .8rem system-ui, sans-serif; text-decoration: none; background: var(--accent-soft); padding: 1px 7px; border-radius: 10px; }
.variant { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 18px 20px; margin: 16px 0; scroll-margin-top: 16px; }
.variant:target, .variant:has(> span:target) { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
.tag { display:inline-block; font-size: .78rem; font-weight: 700; color: var(--accent); background: var(--accent-soft); padding: 1px 8px; border-radius: 10px; margin-right: 6px; vertical-align: 2px; }
.facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 14px; margin: 0; font-size: .95rem; }
.facts dt { color: var(--muted); font-size: .84rem; padding-top: 2px; }
.facts dd { margin: 0; min-width: 0; } .facts dd code { margin: 0 4px 4px 0; display:inline-block; white-space: normal; max-width: 100%; }
.params { margin: 0; padding-left: 1.1em; font-family: ui-monospace, Menlo, monospace; font-size: .88rem; }
.table-wrap { overflow-x: auto; }
table { border-collapse: collapse; font-size: .92rem; }
.pts th, .pts td { padding: 3px 14px 3px 0; text-align: left; border-bottom: 1px solid var(--line); white-space: nowrap; }
.pts td { font-family: ui-monospace, Menlo, monospace; font-size: .88rem; }
.pts thead th { color: var(--muted); font-weight: 500; font-size: .8rem; }
.path { margin: 12px 0 0; font-size: 1rem; }
.path span { font-size: .8rem; color: var(--muted); margin-right: 8px; text-transform: uppercase; letter-spacing: .05em; }
.ibrav td, .ibrav th { padding: 4px 12px 4px 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
.ibrav td:last-child { font-family: ui-monospace, Menlo, monospace; font-size: .82rem; }
.refs li { margin-bottom: 10px; } .refs .why { display:block; color: var(--muted); font-size: .92rem; }
.cite { text-decoration: none; font-size: .85em; }
@media (max-width: 560px) { .facts { grid-template-columns: 1fr; } .facts dt { padding-top: 6px; } h1 { font-size: 1.5rem; } .variant { padding: 14px; } }
</style>
</head>
<body>
<main>
<a class="back" href="../">← PadarthKhoj</a>
<h1>How the band path is chosen</h1>
<p class="lede">A band structure plots the electron energies along lines through the Brillouin zone that join its high-symmetry (“special”) points. Which points, and in what order, depends on the crystal lattice. This page explains how the Input Editor picks the path for a Quantum ESPRESSO <code>bands</code> calculation, and lists every case it can produce, so you can check the path before you run it.</p>

<h2 id="summary">In short</h2>
<p>The site follows the convention of Setyawan and Curtarolo ${cite('sc2010')}, the one used by AFLOW, the Materials Project and ASE ${cite('ase2017')}. It finds the Bravais lattice from the cell that pw.x will actually use, takes that lattice’s standard path from the paper, and rewrites the points in the reciprocal vectors of your input so they can go straight into <code>K_POINTS crystal_b</code> ${cite('inputpw')}. You can still edit, add or remove points by hand; “↺ Use the standard path” brings the standard one back.</p>

<h2 id="steps">Step by step</h2>
<ol class="steps">
<li><b>Start from the cell pw.x builds.</b> For <code>ibrav = 0</code> this is <code>CELL_PARAMETERS</code>. For any other ibrav it is the primitive cell that pw.x generates from <code>celldm</code> or <code>A, B, C, cosAB…</code> ${cite('inputpw')} (table <a href="#ibrav">below</a>). For centred lattices (fcc, bcc, C-centred …) that cell is the primitive one, so the site also places the atoms in it and drops the copies that a conventional cell would repeat.</li>
<li><b>Find the Bravais lattice from the cell’s shape alone.</b> The cell is first reduced (shortest vectors, Gauss reduction plus face and body diagonals), then tested for the metric of each of the 14 lattices: rhombohedral, the cubic, tetragonal and orthorhombic families (P, I, F, C), hexagonal, monoclinic (P and C) and, if none fits, triclinic. Only lengths and angles are used, so a rotated cell or an unusual choice of vectors gives the same answer.</li>
<li><b>Pick the variant.</b> Several lattices have Brillouin zones whose shape changes with the axis ratios, so the paper splits them into variants (for example BCT1 when c &lt; a and BCT2 when c &gt; a). The conditions are given with each variant below; for monoclinic and triclinic they use the angles k<sub>α</sub>, k<sub>β</sub>, k<sub>γ</sub> between the reciprocal vectors.</li>
<li><b>Take the standard points and path.</b> Each variant comes with a standard primitive cell, a list of special points given as fractions of that cell’s reciprocal vectors (some depend on the lattice parameters through η, ζ, ν …), and a path. A “|” in a path is a jump: the line stops at one point and starts again at the next.</li>
<li><b>Rewrite the points for your input.</b> Your cell and the standard cell describe the same lattice, so their vectors are related by a whole-number matrix M with |det M| = 1:
<span class="formula">a<sub>i</sub>(yours) = Σ<sub>j</sub> M<sub>ij</sub> a<sub>j</sub>(standard)</span>
A k-point with fractional coordinates f (k = Σ f<sub>j</sub> b<sub>j</sub>) has f<sub>j</sub> = k·a<sub>j</sub>/2π, so the coordinates of a special point in your basis are
<span class="formula">f(yours) = M · f(standard)</span>
These are the numbers written in <code>K_POINTS crystal_b</code>. The site searches for M among small integer matrices and, when there are several, keeps the one that does not rotate the crystal.</li>
<li><b>Spread the points.</b> The number of k-points on each line is proportional to its length in reciprocal space (about 20 on an average line, at least 4), so the plot has an even density. A jump gets weight 1, which in pw.x’s <code>crystal_b</code> format means no points are generated between the two ends ${cite('inputpw')}.</li>
</ol>

<h2 id="example">Worked example: CeO₂ (fluorite)</h2>
<p>The CIF gives the conventional cubic cell (a = 5.41 Å, 12 atoms). The scf input uses <code>ibrav = 2</code>, so pw.x builds the fcc primitive cell with 3 atoms. Its metric is face-centred cubic, so the site picks <b>${esc(s.variant)}</b> and the path <b>${esc(s.pathText)}</b>. pw.x’s ibrav = 2 vectors are a different (but equivalent) choice from the paper’s, so the coordinates differ from the table in the <a href="#FCC">FCC section</a> but describe the same points. The generated <code>bands</code> input contains:</p>
<pre>${esc(block)}</pre>

<h2 id="checks">How it is checked</h2>
<p>The site’s band-path benchmark compares the lattice, variant, path and every special point against ASE 3.29 ${cite('ase2017')} for 299 cells covering all variants, including rotated cells, non-reduced bases and every pw.x ibrav, and checks that each point lies at the right distance from Γ. The tables on this page are produced from the same definitions the code uses, and a test fails if the page and the code ever disagree.</p>

<h2 id="limits">Limits — when to choose the path yourself</h2>
<div class="note"><b>Folded bands.</b> If the cell holds more than one primitive cell (a conventional cell of a centred lattice, a supercell, or a rhombohedral crystal written in hexagonal axes with ibrav = 4 or 0), the bands are folded and will not look like the textbook ones. The Input Editor warns when this happens. Use the primitive cell, or treat the path as a guide only.</div>
<ul>
<li><b>Lattice symmetry only.</b> The convention uses the symmetry of the Bravais lattice, not of the full space group. When the atoms lower the symmetry, some lines that are equivalent for the lattice are no longer equivalent for the crystal and may be worth adding. Hinuma <i>et al.</i> ${cite('hinuma2017')} (SeeK-path) build the path from the space group. QE Input Studio finds the space group of the atoms and names the segments that are missing, for example X–M in pyrite (P a −3); it does not change the path.</li>
<li><b>Your own path.</b> In the band-path panel you can type the label and coordinates of any point (numbers or fractions such as 1/3), change the order and set breaks. An incomplete path gives a draft, and the submit script stops before pw.x. The file <code>…_path.json</code> lists the rows of each segment in the band output.</li>
<li><b>No inversion or time-reversal symmetry.</b> The paths assume E(k) = E(−k). For magnetic systems with spin–orbit coupling, or non-centrosymmetric crystals with spin–orbit coupling, add the −k segments yourself or use the approach of ${cite('hinuma2017')}.</li>
<li><b>Slabs and 2D materials.</b> A slab with vacuum is classified as a 3D lattice, so the path includes lines along the vacuum direction (for a hexagonal slab, Γ–A, L–H …) that carry no physics. Keep only the in-plane points (for a hexagonal surface Γ–M–K–Γ).</li>
<li><b>Triclinic cells.</b> The variant is taken from the reduced reciprocal cell; the paper allows other equally valid choices, so another code may label the axes differently.</li>
<li><b>Near a variant boundary</b> (for example c ≈ a in BCT) the choice can switch with a small change of the cell, and the path changes with it.</li>
</ul>

<h2 id="lattices">All lattices and variants</h2>
<p>Coordinates are fractions of the reciprocal vectors of the paper’s standard primitive cell (listed with each variant) ${cite('sc2010')}. The Input Editor converts them to your cell as in step 5. The conventional-cell settings (for example a &lt; b &lt; c for orthorhombic, the unique axis a for monoclinic) are the paper’s; the site reorders your axes to match before choosing the variant.</p>
<ul class="toc">${toc}</ul>
${BAND_PATH_DOCS.map(variantSection).join('\n')}

<h2 id="ibrav">The cells pw.x builds</h2>
<p>From the pw.x input description ${cite('inputpw')}; a, b, c are the lattice lengths. For ibrav 5: tx = √((1−cos α)/2), ty = √((1−cos α)/6), tz = √((1+2 cos α)/3); for −5: a′ = a/√3, u = tz − 2√2·ty, v = tz + √2·ty.</p>
<div class="table-wrap"><table class="ibrav"><thead><tr><th>ibrav</th><th>Lattice</th><th>Primitive vectors</th></tr></thead><tbody>
${QE_IBRAV_DOCS.map(([n, name, v]) => `<tr><td>${n}</td><td>${name}</td><td>${v}</td></tr>`).join('\n')}
</tbody></table></div>

<h2 id="references">References</h2>
<ol class="refs">
${REFS.map(r => `<li id="ref-${r.id}">${r.text} ${r.doi ? `<a href="https://doi.org/${r.doi}">doi:${r.doi}</a>` : `<a href="${r.url}">${r.url}</a>`}${r.extra ? ` · ${r.extra}` : ''}<span class="why">${r.note}</span></li>`).join('\n')}
</ol>
<p>If you publish band structures made with these inputs, please cite Setyawan &amp; Curtarolo ${cite('sc2010')} for the path and Quantum ESPRESSO ${cite('qe2009')} ${cite('qe2017')}.</p>
</main>
</body>
</html>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(new URL('public/docs/', root), { recursive: true });
  fs.writeFileSync(new URL('public/docs/k-paths.html', root), renderKPathDocs());
  console.log('Wrote public/docs/k-paths.html');
}
