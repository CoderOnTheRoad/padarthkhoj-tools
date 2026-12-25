import test from 'node:test';
import assert from 'node:assert/strict';
import { clipPolygon, clipPolyline, findPeaks, renderDosPanel } from '../src/lib/dosPlotRender.js';
import { defaultDosStyle, panelLetter, plottedCurvesCsv } from '../src/lib/scientificDosPlot.js';
import { VectorContext } from '../src/lib/vectorCanvas.js';

const box = { e0: 0, e1: 10, d0: 0, d1: 5 };

test('polylines and polygons are clipped to the plot box in data space', () => {
  const runs = clipPolyline([[-2, 1], [2, 1], [4, 9], [6, 1], [12, 1]], box);
  assert.equal(runs.length, 2);
  assert.deepEqual(runs[0][0], [0, 1]);
  assert.ok(runs.flat().every(([e, d]) => e >= 0 && e <= 10 && d >= 0 && d <= 5));
  assert.deepEqual(runs[1].at(-1), [10, 1]);
  const poly = clipPolygon([[-5, 0], [5, 8], [15, 0]], box);
  assert.ok(poly.length >= 4 && poly.every(([e, d]) => e >= 0 && e <= 10 && d >= 0 && d <= 5));
});

test('peak labels: highest local maxima in the window, at least minGap apart', () => {
  const e = Array.from({ length: 101 }, (_, i) => i / 10), v = e.map(x => Math.exp(-((x - 2) ** 2) * 20) * 3 + Math.exp(-((x - 2.2) ** 2) * 20) + Math.exp(-((x - 7) ** 2) * 20) * 2);
  const p = findPeaks(e, v, { count: 2, minGap: 0.5 });
  assert.deepEqual(p.map(x => +x.e.toFixed(1)), [2, 7]);
  assert.deepEqual(findPeaks(e, v, { from: 5, count: 3 }).map(x => +x.e.toFixed(1)), [7]);
});

const prep = () => {
  const energy = Array.from({ length: 41 }, (_, i) => -4 + i * 0.2), values = energy.map(x => 3 * Math.exp(-x * x));
  const c = { key: 'a|total', name: 'total', energy, values, raw: values, color: '#0072b2', lineStyle: 'solid', width: null, opacity: 1, inLegend: true, z: 0, fill: { enabled: true, color: '#0072b2', opacity: 0.3 }, baseline: 0, legend: 'total', legendPlain: 'total', base: 'total', isTotal: true };
  return { curves: [c], baselines: [], entries: [{ curve: c, text: 'total' }] };
};
const draw = style => { const vc = new VectorContext(600, 400); const g = renderDosPanel(vc, 600, 400, { style: { ...defaultDosStyle(), ...style }, prep: prep(), title: 'T' }); return { vc, g, svg: vc.toSVG() }; };
const pathPoints = vc => vc.items.filter(i => i.kind === 'path').flatMap(i => i.d.filter(c => c[0] !== 'Z').flatMap(c => { const out = []; for (let k = 1; k < c.length; k += 2) out.push([c[k], c[k + 1]]); return out; }));

test('vector output (SVG/PDF) keeps every curve and fill inside the plot box when zoomed', () => {
  const { vc, g } = draw({ xMin: -1, xMax: 1, yMin: 0, yMax: 2 });
  const coloured = vc.items.filter(i => i.kind === 'path' && i.color?.hex?.toLowerCase() === '#0072b2');
  assert.ok(coloured.length >= 2);
  const pts = coloured.flatMap(i => i.d.filter(c => c[0] !== 'Z').flatMap(c => { const o = []; for (let k = 1; k < c.length; k += 2) o.push([c[k], c[k + 1]]); return o; }));
  assert.ok(pts.every(([x, y]) => x >= g.left * 0.75 - 0.01 && x <= g.right * 0.75 + 0.01 && y >= g.top * 0.75 - 0.01 && y <= g.bottom * 0.75 + 0.01) || pts.every(([x, y]) => x >= g.left - 0.01 && x <= g.right + 0.01 && y >= g.top - 0.01 && y <= g.bottom + 0.01));
  void pathPoints;
});

test('rotated: energy runs up the left axis, DOS along the bottom', () => {
  const normal = draw({ xTickCount: 4 }).vc.items.filter(i => i.kind === 'text'), rot = draw({ xTickCount: 4, rotate: true }).vc.items.filter(i => i.kind === 'text');
  const eNormal = normal.find(t => t.text === '-4.00'), eRot = rot.find(t => t.text === '-4.00');
  assert.ok(eNormal && eRot);
  assert.ok(eNormal.y > 300, 'energy numbers at the bottom normally');
  assert.ok(eRot.x < 80 && eRot.y > 300, 'rotated: the lowest energy at the bottom of the left axis');
});

test('hide DOS numbers, mirrored ticks, axes-only frame, Fermi label, regions, lines, text and arrow', () => {
  const plain = draw({}).vc.items, styled = draw({ hideYValues: true, mirrorTicks: true, frame: 'axes', fermiLabel: 'E_F', fermiColor: '#ff0000', regions: [{ from: -1, to: 1, color: '#00ff00', opacity: 0.2, label: 'gap' }], refLines: [{ axis: 'E', value: 2, color: '#123456', width: 2, dash: 'solid', label: 'CBM' }], annotations: [{ text: 'peak', e: 0, d: 2.5, arrow: true, ae: 1, ad: 1 }] }).vc.items;
  const texts = items => items.filter(i => i.kind === 'text').map(i => i.text).join(' ');
  assert.ok(texts(plain).includes('3.') && !/\b3\.\d\d\b/.test(texts(styled).replace(/-4\.00|-2\.00|0\.00|2\.00|4\.00/g, '')));
  assert.ok(texts(styled).includes('CBM') && texts(styled).includes('peak') && texts(styled).includes('gap'));
  const colours = items => new Set(items.filter(i => i.kind === 'path').map(i => i.color?.hex?.toLowerCase()));
  ['#ff0000', '#00ff00', '#123456'].forEach(c => assert.ok(colours(styled).has(c), c));
  assert.ok(styled.filter(i => i.kind === 'path').length > plain.filter(i => i.kind === 'path').length);
});

test('panel letters and the plotted-data CSV', () => {
  assert.deepEqual([0, 1, 2].map(k => panelLetter(k)), ['(a)', '(b)', '(c)']);
  assert.equal(panelLetter(1, 'A'), 'B');
  const csv = plottedCurvesCsv([{ name: 'a', legendPlain: 'N p', energy: [0, 1], values: [2, 3] }, { name: 'b', energy: [0], values: [5] }]);
  assert.match(csv, /^# padarthkhoj: dos-plotted v1/);
  assert.ok(csv.includes('E (N p),N p,E (b),b\n0,2,0,5\n1,3,,\n'));
});

test('legend: long names shortened in the middle, automatic columns fit the space', async () => {
  const { clipName } = await import('../src/lib/scientificDosPlot.js');
  const { legendLayout } = await import('../src/lib/dosPlotRender.js');
  assert.equal(clipName('2NCB_Fe_atom29_d_pdos_long_name', 16), '2NCB_Fe…ong_name');
  assert.equal(clipName('2NCB_Fe_atom29_d_pdos_long_name', 16).length, 16);
  assert.equal(clipName('short', 24), 'short');
  assert.equal(clipName('abcdefgh', 0), 'abcdefgh');
  const entries = Array.from({ length: 12 }, (_, i) => ({ text: `curve ${i}` }));
  const base = { legendTextSize: 11, legendPosition: 'outside-bottom' };
  const one = legendLayout(entries, { ...base, legendColumns: 1 });
  assert.equal(one.cols, 1);
  const auto = legendLayout(entries, { ...base, legendColumns: 0 }, { maxW: 3.5 * one.colW, maxH: 400 });
  assert.equal(auto.cols, 3);
  const tall = legendLayout(entries, { ...base, legendPosition: 'top-right', legendColumns: 0 }, { maxW: 1000, maxH: 100 });
  assert.ok(tall.cols > 1 && tall.height <= 100 + tall.lineH, `cols ${tall.cols}`);
  const fits = legendLayout(entries.slice(0, 3), { ...base, legendPosition: 'top-right', legendColumns: 0 }, { maxW: 1000, maxH: 400 });
  assert.equal(fits.cols, 1);
});
