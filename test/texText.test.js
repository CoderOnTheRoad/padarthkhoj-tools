// The shared LaTeX-style text engine (texText.js) used by every plotter.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEX_SYMBOLS, TEX_COMMANDS, TEX_PALETTE, drawTex, fillTex, texCheck, texComplete, texHtml, texLayout, texLines, texLiteral, texPlain, texRuns, texSvg } from '../src/lib/texText.js';
import { VectorContext, pdfPrintable, pdfRuns } from '../src/lib/vectorCanvas.js';

const measure = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: [...String(t)].length * (m ? +m[1] : 10) * 0.55 }; } };
const ctx = () => new VectorContext(400, 200, measure);
const texts = (label, o = {}) => texLayout(ctx(), label, { size: 10, ...o }).lines.flatMap(l => l.box.items.filter(i => i.kind === 'text'));
const by = (items, t) => items.find(i => i.text === t);

test('symbols: Greek, operators, arrows, units; unknown commands kept as typed and reported', () => {
  assert.equal(texPlain('\\Delta G \\pm{} 0.1 \\rightarrow{} \\infty \\hbar{} \\AA \\degree'), 'ΔG ± 0.1 → ∞ℏ Å°', 'as in LaTeX, a space after a command word is not printed');
  assert.equal(texPlain('\\alpha\\beta\\gamma\\Omega\\partial\\nabla\\leq\\approx\\propto\\times\\cdot'), 'αβγΩ∂∇≤≈∝×·');
  assert.ok(Object.keys(TEX_SYMBOLS).length >= 300, `${Object.keys(TEX_SYMBOLS).length} symbols`);
  assert.equal(texPlain('\\foo x'), '\\foo x');
  assert.deepEqual(texCheck('\\foo {a'), [{ at: 0, msg: 'Unknown command \\foo.', name: 'foo' }, { at: 7, msg: 'A { is not closed.' }]);
  assert.match(texCheck('$x').map(p => p.msg).join(), /\$ is not closed/);
  assert.deepEqual(texCheck('\\Delta G_{N_2}^{\\ddagger} \\ce{H2O} \\SI{1}{eV}'), []);
});

test('scripts nest and stack like LaTeX', () => {
  const nest = texts('e^{-E_{a}/k_{B}T}');
  const e = by(nest, 'e'), sup = nest.find(i => i.text.startsWith('−E')), a = by(nest, 'a');
  assert.ok(sup.size < e.size && a.size < sup.size, 'scripts in scripts get smaller');
  assert.ok(sup.y < e.y && a.y > sup.y, 'the subscript inside the superscript sits below it');
  const st = texts('x_{i}^{2}'), i = by(st, 'i'), two = by(st, '2');
  assert.equal(i.x, two.x, 'sub and super on one letter are stacked'); assert.ok(two.y < 0 && i.y > 0);
  const g = texts('\\Delta G_{N_2}^{\\ddagger}'); assert.ok(by(g, '‡') && by(g, 'N') && by(g, '2').size < by(g, 'N').size);
  assert.deepEqual(texRuns('E_{F} cm^{-1}').map(r => [r.text, r.sub, r.sup]), [['E', false, false], ['F', true, false], [' cm', false, false], ['−1', false, true]]);
  assert.equal(texPlain('CO_{2}^{2-} x^{n}'), 'CO₂²⁻ xⁿ');
});

test('math mode: italic letters, upright digits, functions and \\mathrm; LaTeX spacing', () => {
  const m = texts('$E = mc^2 + \\sin x \\mathrm{d}t$');
  assert.equal(by(m, 'E').st.it, true);
  assert.equal(m.find(i => i.text === '2').st.it, false, 'digits upright');
  assert.equal(by(m, 'sin').st.it, false); assert.equal(by(m, 'd').st.it, false, '\\mathrm upright');
  assert.ok(by(m, '=').x - (by(m, 'E').x + by(m, 'E').w) > 1, 'space before =');
  assert.equal(texts('E mc')[0].st.it, false, 'text mode stays upright');
  assert.equal(by(texts('$\\alpha + \\Delta$'), 'α').st.it, true); assert.equal(by(texts('$\\alpha + \\Delta$'), 'Δ').st.it, false);
});

test('fonts, colour, sizes, accents, fractions, roots, over/under', () => {
  const f = texts('\\mathbf{F} \\mathit{x} \\mathsf{A} \\mathtt{t} \\textcolor{red}{R} {\\large L} \\small{s} \\mathcal{L} \\mathbb{R}');
  assert.equal(by(f, 'F').st.bf, true); assert.equal(by(f, 'x').st.it, true); assert.match(by(f, 'A').font, /Arial/); assert.match(by(f, 't').font, /Courier/);
  assert.equal(by(f, 'R').color, 'red'); assert.ok(by(f, 'L').size > 10 && by(f, 's').size < 10); assert.ok(f.some(i => i.text.includes('ℒ')) && f.some(i => i.text.includes('ℝ')));
  const items = k => texLayout(ctx(), k, { size: 10 }).lines[0].box.items;
  assert.ok(items('\\frac{a}{b}').some(i => i.kind === 'line'), 'fraction bar');
  const fr = items('\\frac{a}{b}'); assert.ok(by(fr, 'a').y < 0 && by(fr, 'b').y > 0 && by(fr, 'a').x === by(fr, 'b').x);
  assert.ok(items('\\sqrt{x}').some(i => i.kind === 'poly') && items('\\sqrt[3]{x}').some(i => i.text === '3'));
  for (const [cmd, kind] of [['hat', 'poly'], ['bar', 'line'], ['overline', 'line'], ['tilde', 'curve'], ['vec', 'poly'], ['dot', 'dot'], ['ddot', 'dot'], ['underline', 'line'], ['sout', 'line']]) assert.ok(items(`\\${cmd}{x}`).some(i => i.kind === kind), cmd);
  assert.ok(by(items('\\overset{!}{=}'), '!').y < 0);
});

test('chemistry and units', () => {
  assert.equal(texPlain('\\ce{H2O} \\ce{Fe^{3+}} \\ce{SO4^{2-}} \\ce{A <=> B}'), 'H₂O Fe³⁺ SO₄²⁻ A ⇌ B');
  assert.equal(texPlain('\\ce{CO2 + H+ + e-}'), 'CO₂ + H⁺ + e⁻');
  assert.equal(texPlain('\\SI{1.25}{eV}'), '1.25 eV'.replace(' ', ''), 'thin space is not a plain space');
  assert.equal(texPlain('\\si{kJ.mol^{-1}}'), 'kJmol⁻¹');
  assert.equal(texPlain('\\si{\\kilo\\joule\\per\\mole}'), 'kJmol⁻¹');
  assert.equal(texPlain('\\si{\\milli\\ampere\\per\\centi\\metre\\squared}'), 'mAcm⁻²');
  assert.equal(texPlain('\\num{1.2e-3}'), '1.2×10⁻³'); assert.equal(texPlain('\\ang{45}'), '45°');
  const u = texLayout(ctx(), '\\si{kJ.mol^{-1}}', { size: 10 }).lines[0].box.items;
  assert.ok(by(u, 'mol').x > by(u, 'kJ').x + by(u, 'kJ').w + 1, 'a thin space between units');
});

test('lines, spaces, escapes, literal data names', () => {
  assert.deepEqual(texLines('a\\\\b\nc\\nd'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(texLines('\\nu = \\nabla \\neq'), ['\\nu = \\nabla \\neq'], 'commands starting with n are not line breaks');
  assert.deepEqual(texLines('{a\\\\b}'), ['{a\\\\b}'], 'only at the top level');
  assert.equal(texPlain('a\\,b\\quad c~d'), 'ab c d');
  assert.equal(texPlain('\\_ \\^ \\{ \\} \\$ \\% \\& \\#'), '_ ^ { } $ % & #');
  for (const name of ['pred_MLR', 'a_{b}', '50% $5 #1 a\\b x^2 ~', '**x**']) assert.equal(texPlain(texLiteral(name)), name, name);
  assert.equal(texPlain('**bold** *it*'), 'bold it');
});

test('HTML, autocomplete and palette', () => {
  assert.equal(texHtml('E_{F}'), 'E<sub>F</sub>');
  assert.match(texHtml('x_{i}^{2}'), /tx-ss/); assert.match(texHtml('\\frac{a}{b}'), /tx-frac/); assert.match(texHtml('$x$'), /<i>x<\/i>/);
  assert.equal(texHtml('<b>'), '&lt;b&gt;');
  assert.equal(texHtml('a\\\\b'), 'a<br>b');
  assert.deepEqual(texComplete('alp').map(c => [c.name, c.char])[0], ['alpha', 'α']);
  assert.ok(texComplete('right').some(c => c.name === 'rightarrow') && texComplete('ma').some(c => c.name === 'mathrm'));
  assert.ok(TEX_COMMANDS.includes('ce') && TEX_COMMANDS.includes('SI'));
  for (const [tab, items] of Object.entries(TEX_PALETTE)) for (const [cmd] of items) assert.deepEqual(texCheck(`\\${cmd}`), [], `${tab}: \\${cmd}`);
});

test('every symbol prints in PNG/SVG (the character) and in PDF (its font, a near character or a drawn shape)', async () => {
  const missing = Object.entries(TEX_SYMBOLS).filter(([, ch]) => ![...ch].every(c => pdfPrintable(c) || ['ℏ', '∓', '⇌'].includes(c)));
  assert.deepEqual(missing, []);
  const v = ctx(); drawTex(v, Object.keys(TEX_SYMBOLS).slice(0, 120).map(k => `\\${k}`).join(' '), 10, 20, { size: 8 });
  const all = v.items.filter(i => i.kind === 'text').map(i => i.text).join('');
  assert.ok(pdfRuns(all).every(r => !r.bytes.includes('?')), 'no unknown characters in the PDF');
  assert.ok((await v.toPDF()).length > 500);
  const svg = v.toSVG(); assert.match(svg, /Δ/); assert.match(svg, /⇌|polyline|path/);
});

test('drop-in helpers: fillTex follows the context; texSvg writes SVG; old one-line labels are unchanged', () => {
  const v = ctx(); v.font = 'italic 600 12px Arial'; v.textAlign = 'center'; v.textBaseline = 'middle'; v.fillStyle = '#ff0000';
  const w = fillTex(v, 'E_{F}', 100, 50); assert.ok(w > 0);
  const svg = v.toSVG(); assert.match(svg, /font-style="italic"/); assert.match(svg, /#ff0000/i);
  assert.equal(v.textAlign, 'center'); assert.equal(v.font, 'italic 600 12px Arial', 'context left as it was');
  const s = texSvg('\\Delta G_{N2}', { x: 10, y: 20, size: 12, anchor: 'middle', measure });
  assert.match(s, /^<g transform="translate\(10.00 20.00\)">/); assert.match(s, />Δ/); assert.match(s, /font-size="8.40"/);
});
