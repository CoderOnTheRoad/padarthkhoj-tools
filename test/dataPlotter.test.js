import { test } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { colLetter, columnsToCsv, detectDelimiter, letterIndex, parseDelimited, parsePaste, readXlsx, toNumber, writeXlsx } from '../src/lib/dataImport.js';
import { axisLayout, clipSegment, compileFormula, drawFigure, figureSizePt, hitTest, newFigure, newSeries, richRuns, tickLabel } from '../src/lib/plotCore.js';

test('import: separators, header and units, comments, decimal comma', () => {
  const csv = parseDelimited('x,y\n1,2.5\n2,3.5\n');
  assert.equal(csv.delimiter, ','); assert.deepEqual(csv.columns.map(c => c.name), ['x', 'y']); assert.deepEqual(csv.columns[1].values, [2.5, 3.5]);
  const qe = parseDelimited('# E (eV)  dos\n -1.0  0.20\n  0.0  0.50\n');
  assert.equal(qe.delimiter, 'ws'); assert.deepEqual(qe.columns[0].values, [-1, 0]);
  const named = parseDelimited('Energy (eV)\tDOS\n-1\t0.2\n0\t0.5');
  assert.equal(named.columns[0].name, 'Energy'); assert.equal(named.columns[0].units, 'eV');
  const units = parseDelimited('E DOS\neV states/eV\n1 2\n3 4');
  assert.deepEqual(units.columns.map(c => c.units), ['eV', 'states/eV']);
  const eu = parseDelimited('1;2,5\n2;3,5');
  assert.equal(eu.delimiter, ';'); assert.equal(eu.decimalComma, true); assert.deepEqual(eu.columns[1].values, [2.5, 3.5]);
  const euWs = parseDelimited('1,5 2,7\n3,0 4,25\n');
  assert.equal(euWs.delimiter, 'ws'); assert.deepEqual(euWs.columns[1].values, [2.7, 4.25]);
  const custom = parseDelimited('1:2\n3:4', { delimiter: ':' });
  assert.deepEqual(custom.columns[1].values, [2, 4]);
  const skip = parseDelimited('title line\nanother\n1 2\n3 4', { skip: 2 });
  assert.deepEqual(skip.columns[0].values, [1, 3]);
  assert.equal(detectDelimiter(['a\tb\tc', '1\t2\t3']), '\t');
  assert.equal(toNumber('1.5D-03'), 0.0015); assert.equal(toNumber('abc'), null); assert.equal(toNumber('1,5', true), 1.5);
});

test('paste from Excel (tabs) and text columns', () => {
  const r = parsePaste('Sample\tE\nPt\t1.2\nAu\t0.8');
  assert.equal(r.delimiter, '\t'); assert.equal(r.columns[0].text, true); assert.deepEqual(r.columns[1].values, [1.2, 0.8]);
});

test('column letters and CSV out', () => {
  assert.equal(colLetter(0), 'A'); assert.equal(colLetter(27), 'AB'); assert.equal(letterIndex('AB'), 27); assert.equal(letterIndex('x1'), -1);
  assert.equal(columnsToCsv([{ name: 'E', units: 'eV', values: [1, 2] }, { name: 'n', values: ['a,b', 3] }]), 'E (eV),n\n1,"a,b"\n2,3\n');
});

test('xlsx: written and read back with names, numbers and text', async () => {
  const cols = [{ name: 'T', units: 'K', values: [300, 350] }, { name: 'k', values: [1.5e3, 2e4] }, { name: 'note', values: ['a & b', ''] }];
  const blob = await writeXlsx(cols, JSZip, 'Rates');
  const sheets = await readXlsx(await blob.arrayBuffer(), JSZip);
  assert.equal(sheets[0].name, 'Rates');
  assert.deepEqual(sheets[0].rows[0], ['T (K)', 'k', 'note']);
  assert.deepEqual(sheets[0].rows[1], [300, 1500, 'a & b']);
  await assert.rejects(readXlsx(new Uint8Array([1, 2, 3]), JSZip), /xlsx/);
});

test('formulas: col(), i, constants; other names are refused', () => {
  const cols = { A: [1, 2], B: [4, 9], Energy: [0.5, 1] };
  const f = compileFormula('col(A)*Ha + sqrt(col(B)) + i');
  assert.ok(Math.abs(f(n => cols[n], 0) - (27.211386245988 + 2 + 1)) < 1e-9);
  assert.equal(compileFormula('col("Energy")^2')(n => cols[n], 1), 1);
  assert.equal(compileFormula('ln(col(A)-1)')(n => cols[n], 0), null);   // −∞ is not a value
  assert.throws(() => compileFormula('fetch(1)'), /Unknown name/);
  assert.throws(() => compileFormula('col(A);x'), /Unexpected/);
});

test('axes: nice ticks that waste little room; log decades; labels', () => {
  assert.deepEqual(axisLayout({ dataMin: -6, dataMax: 6 }).ticks, [-6, -4, -2, 0, 2, 4, 6]);
  assert.deepEqual(axisLayout({ dataMin: 0, dataMax: 2.9 }).ticks, [0, 0.5, 1, 1.5, 2, 2.5, 3]);
  const log = axisLayout({ dataMin: 3, dataMax: 870, scale: 'log' });
  assert.deepEqual(log.ticks, [1, 10, 100, 1000]);
  assert.equal(axisLayout({ dataMin: 0, dataMax: 10, min: 2, max: 7 }).lo, 2);
  assert.equal(tickLabel(0.2, 0.2), '0.2'); assert.equal(tickLabel(-1.5, 0.5), '−1.5'); assert.equal(tickLabel(1e4, null, { scale: 'log' }), '10^{4}');
  assert.deepEqual(richRuns('E_{F} cm^{-1} \\Delta').map(r => [r.text, r.sub, r.sup]), [['E', false, false], ['F', true, false], [' cm', false, false], ['−1', false, true], [' Δ', false, false]]);
});

test('figure: drawn in points, hit regions for click-to-edit, clipped lines', () => {
  const calls = [];
  const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 4 }) }, { get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])), set: () => true });
  const fig = newFigure();
  fig.x.max = 2;   // the curve runs on to x = 3: it must stop at the axis
  const sheet = { id: 's', columns: [{ values: [0, 1, 2, 3] }, { values: [1, 4, 9, 16] }] };
  fig.series.push({ ...newSeries('s', 'A', 'B'), label: 'y' });
  const { W, H } = figureSizePt(fig);
  assert.ok(Math.abs(W - 8.25 / 2.54 * 72) < 1e-9);
  const L = drawFigure(ctx, fig, () => sheet, W, H);
  const xs = calls.filter(c => c[0] === 'lineTo').map(c => c[1]);
  assert.ok(Math.max(...xs) <= L.plot.x + L.plot.w + 1e-6);
  assert.deepEqual(hitTest(L, L.points[0][1].x, L.points[0][1].y), { kind: 'series', index: 0 });
  assert.equal(hitTest(L, 2, L.plot.y + L.plot.h / 2).kind, 'y');
  assert.ok(L.regions.some(r => r.kind === 'legend'));
  assert.deepEqual(clipSegment(-5, 5, 15, 5, { x: 0, y: 0, w: 10, h: 10 }), [0, 5, 10, 5]);
  assert.equal(clipSegment(-5, 20, 15, 20, { x: 0, y: 0, w: 10, h: 10 }), null);
});

test('step 1: top/right axis modes, category x axis, formula column check, points a log axis cannot show', async () => {
  const { mirrorMode, compileFormula: cf } = await import('../src/lib/plotCore.js');
  assert.equal(mirrorMode({ mirror: true }), 'ticks'); assert.equal(mirrorMode({ mirror: 'line' }), 'line'); assert.equal(mirrorMode({ mirror: false }), 'off');
  assert.deepEqual(cf('col(A)+col("Energy")*2').refs, ['A', 'Energy']);
  const calls = [];
  const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 4 }) }, { get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])), set: () => true });
  const fig = newFigure();
  const sheet = { id: 's', columns: [{ values: ['Pt', 'Pd', 'Au'], text: true }, { values: [1.2, -0.4, 0.8] }] };
  fig.series.push({ ...newSeries('s', 'A', 'B'), type: 'column' });
  const { W, H } = figureSizePt(fig);
  let L = drawFigure(ctx, fig, () => sheet, W, H);
  assert.deepEqual(L.axes.x.ticks, [1, 2, 3]); assert.deepEqual(L.axes.x.cats, ['Pt', 'Pd', 'Au']);
  assert.ok(calls.some(c => c[0] === 'fillText' && c[1] === 'Pd'));
  fig.series[0].type = 'line'; fig.y.scale = 'log';
  L = drawFigure(ctx, fig, () => sheet, W, H);
  assert.equal(L.dropped, 1);
});

test('step 2: reversed axes, breaks, own tick labels, shapes, legend columns, layouts', async () => {
  const P = await import('../src/lib/plotCore.js');
  const rev = P.makeMap({ scale: 'linear', reverse: true }, 0, 10, 100, 200);
  assert.equal(rev(0), 200); assert.equal(rev(10), 100);
  const br = P.makeMap({ scale: 'linear', break: { from: 2, to: 8 } }, 0, 10, 0, 100);
  assert.ok(Number.isNaN(br(5))); assert.ok(br(2) < br(8)); assert.ok(Math.abs(br(10) - 100) < 1e-9);
  assert.deepEqual([...P.customTicks('1=Pt; 2=Pd').entries()], [[1, 'Pt'], [2, 'Pd']]);
  assert.equal(P.tickLabel(0.5, 0.5, { format: 'fixed', digits: 2 }), '0.50');
  assert.equal(P.tickLabel(1500, 500, { format: 'sci', digits: 1 }), '1.5×10^{3}');
  assert.equal(P.panelLetter(1, '(a)'), '(b)'); assert.equal(P.panelLetter(2, 'A'), 'C');
  const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 4 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const sheet = { id: 's', columns: [{ values: [0, 1, 2, 3, 4] }, { values: [1, 2, 3, 2, 1] }, { values: [2, 3, 4, 3, 2] }] };
  const fig = P.newFigure();
  fig.series = [{ ...P.newSeries('s', 'A', 'B'), label: 'one' }, { ...P.newSeries('s', 'A', 'C'), label: 'two' }];
  fig.shapes = [{ kind: 'vline', x1: 2 }, { kind: 'vband', x1: 1, x2: 1.5 }, { kind: 'arrow', x1: 3, y1: 3, x2: 2, y2: 2 }];
  fig.legend.cols = 2;
  const { W, H } = P.figureSizePt(fig);
  const L = P.drawFigure(ctx, fig, () => sheet, W, H);
  assert.equal(L.regions.filter(r => r.kind === 'shape').length, 3);
  const leg = L.regions.find(r => r.kind === 'legend');
  assert.ok(leg.w > leg.h);   // two columns side by side
  const v = L.regions.find(r => r.kind === 'shape' && r.index === 0);
  assert.deepEqual(P.hitTest(L, v.x + 3, v.y + 10), { kind: 'shape', index: 0 });
  const m = P.drawFigure(ctx, fig, () => sheet, W, H, { measureOnly: true });
  assert.ok(m.margins.l > 0 && m.margins.b > 0);
  for (const type of ['stack', 'grid', 'row', 'inset']) {
    const out = P.drawLayout(ctx, { layout: { ...P.newLayout(), type, cells: ['a', 'b'] }, fontSize: 8 }, () => fig, () => sheet, W, H * 1.5);
    assert.equal(out.regions.length, 2, type);
  }
  const st = P.drawLayout(ctx, { layout: { ...P.newLayout(), type: 'stack', cells: ['a', 'b'] }, fontSize: 8 }, () => fig, () => sheet, W, H * 1.5).regions;
  assert.ok(Math.abs(st[0].plot.x - st[1].plot.x) < 1e-9 && Math.abs(st[0].plot.w - st[1].plot.w) < 1e-9);   // lined up
  assert.ok(Math.abs(st[0].plot.h - st[1].plot.h) < 1e-6);   // equal plot heights
});

test('step 3: fitting matches NIST StRD (Misra1a); processing tools', async () => {
  const A = await import('../src/lib/plotAnalysis.js');
  const x = [77.6, 114.9, 141.1, 190.8, 239.9, 289.0, 332.8, 378.4, 434.8, 477.3, 536.8, 593.1, 689.1, 760.0];
  const y = [10.07, 14.73, 17.94, 23.93, 29.61, 35.18, 40.02, 44.82, 50.76, 55.05, 61.01, 66.40, 75.47, 81.78];
  const r = A.fitModel('custom', x, y, { expr: 'b1*(1-exp(-b2*x))', p0: [500, 1e-4] });
  assert.ok(Math.abs(r.params[0] / 238.94212918 - 1) < 1e-8 && Math.abs(r.params[1] / 5.5015643181e-4 - 1) < 1e-8);
  assert.ok(Math.abs(r.err[0] / 2.7070075241 - 1) < 1e-6 && Math.abs(r.chi2 / 0.12455138894 - 1) < 1e-9);
  assert.throws(() => A.compileModel('a*foo$'), /Unexpected/);
  const xs = Array.from({ length: 41 }, (_, i) => i * 0.1), cub = xs.map(v => v ** 3);
  assert.ok(Math.max(...A.savitzkyGolay(cub, 7, 3).map((v, i) => Math.abs(v - cub[i]))) < 1e-9);
  assert.ok(Math.abs(A.trapz(xs, xs.map(() => 1)) - 4) < 1e-12);
  assert.deepEqual(A.normalise([0, 1, 2], [1, 2, 4], 'max'), [0.25, 0.5, 1]);
  assert.equal(A.findPeaks(xs, xs.map(v => Math.exp(-((v - 2) ** 2) * 20)))[0].x, 2);
});

test('step 4: histogram, box statistics, grids and contours, new plot types draw', async () => {
  const P = await import('../src/lib/plotCore.js');
  const h = P.histogram([1, 2, 2, 3, 3, 3, 4], 3);
  assert.deepEqual(h.counts, [1, 2, 4]); assert.equal(h.edges.length, 4);
  const b = P.boxStats([1, 2, 3, 4, 5, 6, 7, 8, 100]);
  assert.equal(b.med, 5); assert.equal(b.q1, 3); assert.equal(b.q3, 7); assert.deepEqual(b.outliers, [100]); assert.equal(b.hi, 8);
  const xs = [], ys = [], zs = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) { xs.push(i); ys.push(j); zs.push(i + j); }
  const g = P.gridXYZ(xs, ys, zs);
  assert.deepEqual(g.xs, [0, 1, 2, 3, 4]); assert.equal(g.Z[2][3], 5);
  const seg = P.contourSegments(g, 3.5);
  assert.ok(seg.length > 0 && seg.every(q => Math.abs(q[0] + q[1] - 3.5) < 1e-9 && Math.abs(q[2] + q[3] - 3.5) < 1e-9));   // the line x + y = 3.5
  assert.equal(P.mapColour(0, 'grey'), 'rgb(0,0,0)'); assert.equal(P.mapColour(1, 'grey'), 'rgb(255,255,255)');
  const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 4 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const sheet = { id: 's', columns: [{ values: xs }, { values: ys }, { values: zs }] };
  const { W, H } = P.figureSizePt(P.newFigure());
  for (const type of ['hist', 'box', 'violin', 'heatmap', 'contour']) {
    const f = P.newFigure(); f.series = [{ ...P.newSeries('s', 'A', 'B'), z: 'C', type }];
    const L = P.drawFigure(ctx, f, () => sheet, W, H);
    assert.ok(L.plot.w > 0, type);
    if (type === 'heatmap') { assert.equal(L.axes.x.lo, -0.5); assert.equal(L.axes.x.hi, 4.5); assert.ok(L.regions.some(r => r.kind === 'colorbar')); }
  }
  const pf = P.newFigure(); pf.polar = true; pf.series = [{ ...P.newSeries('s', 'A', 'B') }];
  assert.equal(P.drawFigure(ctx, pf, () => sheet, W, H).polar, true);
  const wf = P.newFigure(); wf.waterfall = { on: true, dy: 10 }; wf.series = [P.newSeries('s', 'A', 'B'), P.newSeries('s', 'A', 'B')];
  const d = P.seriesData(wf, () => sheet);
  assert.equal(d[1].y[0] - d[0].y[0], 10);
});

test('round 2 / R1: gaps at missing values, dates, x-aware smoothing, fit limits and warnings', async () => {
  const P = await import('../src/lib/plotCore.js'), A = await import('../src/lib/plotAnalysis.js'), D = await import('../src/lib/dataImport.js');
  const d = P.seriesData({ series: [P.newSeries('s', 'A', 'B')] }, () => ({ id: 's', columns: [{ values: [1, 2, 3, 4, 5] }, { values: [1, 2, null, 4, 5], mask: [false, false, false, false, true] }] }))[0];
  assert.deepEqual(d.x, [1, 2, 4]); assert.deepEqual(d.breaks, [2]);   // the blank breaks the line; the masked point is just left out
  assert.equal(D.parseDate('2024-01-31 12:30'), Date.UTC(2024, 0, 31, 12, 30)); assert.equal(D.parseDate('31.01.2024'), Date.UTC(2024, 0, 31)); assert.equal(D.parseDate('2024-13-01'), null);
  const t = D.parseDelimited('time,v\n2024-01-01,1\n2024-01-02,2'); assert.equal(t.columns[0].date, true);
  const ax = P.dateAxis(Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 8)); assert.equal(ax.dateFmt(ax.ticks[0]).length, 10);
  const x = [0, 0.1, 0.2, 1, 1.1, 1.2, 3, 3.1, 3.2, 6, 6.1, 6.2, 10], y = x.map(v => v * v);
  assert.ok(Math.max(...A.savitzkyGolay(y, 5, 2, x).map((v, i) => Math.abs(v - y[i]))) < 1e-9);
  const xs = Array.from({ length: 200 }, (_, i) => i * 0.05), ys = xs.map(v => 3 * Math.exp(-4 * Math.LN2 * (v - 7) ** 2 / 0.25));
  const bad = A.fitModel('gauss', xs, ys, { p0: [1, 2, 1, 0] });
  assert.ok(bad.warnings.some(w => /R²/.test(w)));   // a wrong local minimum is flagged
  const good = A.fitModel('gauss', xs, ys);
  assert.deepEqual(good.warnings, []); assert.ok(good.params[2] > 0);
  const lim = A.fitModel('gauss', xs, ys, { upper: [Infinity, Infinity, 0.3, Infinity] });
  assert.ok(Math.abs(lim.params[2] - 0.3) < 1e-9 && lim.atBound[2] && lim.warnings.some(w => /limit/.test(w)));
  const fix = A.fitModel('gauss', xs, ys, { p0: [3, 7, 0.5, 0.2], fixed: [false, false, false, true] });
  assert.equal(fix.params[3], 0.2); assert.equal(fix.err[3], 0);
  assert.ok(Number.isFinite(good.redChi2) && good.corr[0][0] === 1);
});

test('fitting round 2: several peaks, confidence and prediction bands, global fit with shared parameters', async () => {
  const A = await import('../src/lib/plotAnalysis.js');
  // Student-t critical values from the tables
  assert.ok(Math.abs(A.tCrit(0.95, 10) - 2.2281) < 1e-4 && Math.abs(A.tCrit(0.95, 1) - 12.706) < 1e-3 && Math.abs(A.tCrit(0.99, 5) - 4.0321) < 1e-4);
  // two overlapping Gaussians are separated exactly
  const x = [...Array(301)].map((_, i) => i * 0.1), g = (a, c, w, v) => a * Math.exp(-4 * Math.LN2 * (v - c) ** 2 / w ** 2);
  const pk = A.fitModel('peaks', x, x.map(v => 2 + g(10, 12, 3, v) + g(6, 17, 4, v)), { shape: 'gauss', npeaks: 2 });
  [10, 12, 3, 6, 17, 4, 2].forEach((v, k) => assert.ok(Math.abs(pk.params[k] - v) < 1e-6, pk.names[k]));
  assert.equal(pk.components.length, 2);
  assert.deepEqual(A.peakSumModel('voigt', 2).names, ['A1', 'xc1', 'w1', 'η1', 'A2', 'xc2', 'w2', 'η2', 'y0']);
  // straight-line bands equal the textbook formulas t·s·√(1/n + (x0 − x̄)²/Sxx) and t·s·√(1 + 1/n + …)
  const xs = [1, 2, 3, 4, 5, 6, 7, 8], ys = [3.1, 4.9, 7.2, 8.8, 11.1, 13.2, 14.8, 17.1], L = A.fitModel('linear', xs, ys), b = A.fitBands(L, [4.5, 1]);
  const s = Math.sqrt(L.chi2 / 6), t = A.tCrit(0.95, 6), Sxx = 42;
  [4.5, 1].forEach((x0, i) => {
    assert.ok(Math.abs(b.conf[i] - t * s * Math.sqrt(1 / 8 + (x0 - 4.5) ** 2 / Sxx)) < 1e-6);
    assert.ok(Math.abs(b.pred[i] - t * s * Math.sqrt(1 + 1 / 8 + (x0 - 4.5) ** 2 / Sxx)) < 1e-6);
  });
  // two decays sharing τ
  const m = { names: ['A', 'τ', 'y0'], f: (p, v) => p[2] + p[0] * Math.exp(-v / p[1]) }, X = [...Array(40)].map((_, i) => i * 0.25);
  const G = A.globalFit(m, [{ x: X, y: X.map(v => 1 + 5 * Math.exp(-v / 2)) }, { x: X, y: X.map(v => 0.5 + 3 * Math.exp(-v / 2)) }], { shared: [false, true, false], p0: [[4, 1, 1], [4, 1, 1]], lower: [undefined, 1e-9] });
  assert.equal(G.names[0], 'τ'); assert.ok(Math.abs(G.params[0] - 2) < 1e-8);
  assert.ok(Math.abs(G.per[0].params[0] - 5) < 1e-8 && Math.abs(G.per[1].params[0] - 3) < 1e-8 && G.per[1].params[1] === G.params[0]);
  assert.equal(G.dof, 80 - 5);
});

test('data round 3: column functions, other sheets, if(), statistics, splines, groups and new plot options', async () => {
  const S = await import('../src/lib/plotStats.js');
  const cols = { A: [1, 2, 3, 4], B: [10, 20, null, 40], 'Other!A': [5, 6, 7, 8] }, f = (e, r) => compileFormula(e)(n => cols[n], r);
  assert.equal(f('col(A) - mean(col(A))', 0), -1.5);
  assert.equal(f('cumsum(col(B))', 3), 70); assert.equal(f('diff(col(A))', 0), null); assert.equal(f('norm(col(B))', 0), 0.25);
  assert.equal(f('min(col(A))', 3), 1); assert.equal(f('min(col(A), 2)', 3), 2); assert.equal(f('count(col(B))', 0), 3);
  assert.equal(f('if(col(A) > 2, col(Other!A), -1)', 3), 8); assert.equal(f('col(A) > 1 and col(A) < 4', 3), 0);
  assert.deepEqual(compileFormula('col("My sheet"!"E") + col(B)').refs, ['My sheet!E', 'B']);
  assert.throws(() => compileFormula('mean(3)'), /one column/); assert.throws(() => compileFormula('col(A);x'), /Unexpected/);
  // statistics (values cross-checked with SciPy in the benchmark)
  const d = S.describe([1, 2, 3, 4, null]); assert.equal(d.n, 4); assert.equal(d.missing, 1); assert.equal(d.median, 2.5); assert.equal(d.q1, 1.75);
  const t = S.tTest([1, 2, 3, 4, 5], [2, 4, 6, 8, 10], { kind: 'pooled' }); assert.equal(t.dof, 8); assert.ok(t.p > 0 && t.p < 0.1);
  assert.ok(Math.abs(S.anova([[1, 2, 3], [7, 8, 9]]).p - 0.0018262606682599863) < 1e-12); assert.ok(Math.abs(S.pearson([1, 2, 3, 4], [2, 4, 6, 8]).r - 1) < 1e-12);
  // splines pass through the points; PCHIP does not overshoot a step
  const sx = [0, 1, 2, 3], sy = [0, 0, 1, 1], nat = S.spline(sx, sy, [1, 2, 1.5]), pc = S.spline(sx, sy, [0.5, 2.5], { method: 'pchip' });
  assert.ok(Math.abs(nat[0]) < 1e-12 && Math.abs(nat[1] - 1) < 1e-12 && Math.abs(nat[2] - 0.5) < 1e-12);
  assert.ok(pc.every(v => v >= 0 && v <= 1)); assert.equal(S.spline(sx, sy, [5])[0], null);
  // group filter, asymmetric errors, colour and size by a column
  const sheet = { id: 's', columns: [{ name: 'x', values: [1, 2, 3, 4] }, { name: 'y', values: [1, 2, 3, 4] }, { name: 'g', values: ['a', 'b', 'a', 'b'], text: true }, { name: 'e+', values: [0.5, 0.5, 0.5, 0.5] }, { name: 'e-', values: [0.1, 0.1, 0.1, 0.1] }] };
  const { seriesData } = await import('../src/lib/plotCore.js');
  const fig = newFigure(); fig.series = [{ ...newSeries('s', 'A', 'B', 0, ['#000']), group: { col: 'C', value: 'b' }, yerr: 'D', yerrLo: 'E', colorBy: 'A', sizeBy: 'B' }];
  const [sd] = seriesData(fig, () => sheet);
  assert.deepEqual(sd.x, [2, 4]); assert.deepEqual(sd.yerrLo, [0.1, 0.1]); assert.deepEqual(sd.cz, [2, 4]); assert.deepEqual(sd.sz, [2, 4]);
});

test('output round 5: large-data decimation keeps the drawn shape, journal styles', async () => {
  const { decimatePath, thinPoints, applyJournalStyle, JOURNAL_STYLES } = await import('../src/lib/plotCore.js');
  // 200 000 points over 200 pt: every 0.25 pt column keeps its first, lowest, highest and last point
  const n = 200000, pts = Array.from({ length: n }, (_, i) => ({ x: i / 1000, y: Math.sin(i / 50) + (i === 123457 ? -9 : 0) }));
  pts.splice(100000, 0, { x: NaN, y: NaN });
  const d = decimatePath(pts);
  assert.ok(d.length < 4000 && d.length > 1000);
  const dip = pts.reduce((m, q) => (Number.isFinite(q.y) && q.y < m ? q.y : m), Infinity); assert.ok(dip < -8 && d.some(q => q.y === dip), 'a one-point dip survives');
  assert.ok(d.some(q => Number.isNaN(q.x)), 'line breaks survive');
  const col = q => Math.floor(q.x / 0.25), lo = new Map(), hi = new Map();
  pts.forEach(q => { if (!Number.isFinite(q.x)) return; const k = col(q); lo.set(k, Math.min(lo.get(k) ?? Infinity, q.y)); hi.set(k, Math.max(hi.get(k) ?? -Infinity, q.y)); });
  const dlo = new Map(), dhi = new Map(); d.forEach(q => { if (!Number.isFinite(q.x)) return; const k = col(q); dlo.set(k, Math.min(dlo.get(k) ?? Infinity, q.y)); dhi.set(k, Math.max(dhi.get(k) ?? -Infinity, q.y)); });
  assert.ok([...lo.keys()].every(k => lo.get(k) === dlo.get(k) && hi.get(k) === dhi.get(k)), 'per-column extremes identical');
  assert.equal(decimatePath(pts.slice(0, 100)).length, 100, 'small curves untouched');
  assert.equal(thinPoints([{ x: 1, y: 1 }]), null);
  const many = Array.from({ length: 10000 }, (_, i) => ({ x: (i % 10) * 0.01, y: 0 }));
  assert.equal(thinPoints(many).length, 1, 'symbols on the same spot drawn once');
  // journal style: look changes, data and titles stay
  const fig = newFigure(); fig.x.label = 'E (eV)'; fig.x.min = 1; fig.series = [{ ...newSeries('s', 'A', 'B', 0), width: 3 }];
  applyJournalStyle(fig, 'nature');
  assert.equal(fig.page, 'acs-1', 'size is not touched'); assert.equal(fig.widthCm, 8.25); assert.equal(fig.fontSize, 7); assert.equal(fig.x.ticks, 'out'); assert.equal(fig.x.mirror, 'off');
  assert.equal(fig.x.label, 'E (eV)'); assert.equal(fig.x.min, 1); assert.equal(fig.series[0].width, null); assert.equal(fig.series[0].y, 'B');
  assert.ok(Object.keys(JOURNAL_STYLES).length >= 6);
});

test('sheet transforms (S1): names in formulas, booleans, filter, custom-order sort, group-by, pivot, melt, code labels', async () => {
  const T = await import('../src/lib/dataTransform.js');
  const { parseDelimited } = await import('../src/lib/dataImport.js');
  const cols = { dz2_occ: [1.2, 2], dyz_down_occ: [0.5, 1], 'delG*N2H': [3, 4], metal_name: ['Fe', 'Co'], HER: [1.5, 3] }, names = Object.keys(cols), g = n => cols[n];
  const ev = (e, r) => compileFormula(e, { names })(g, r);
  assert.ok(Math.abs(ev('dz2_occ*dyz_down_occ^2', 0) - 0.3) < 1e-15);
  assert.equal(ev('`delG*N2H` + 1', 1), 5); assert.equal(ev('metal_name == "Co"', 1), 1); assert.equal(ev('isin(metal_name, "Ni", "Fe") and HER <= 2', 0), 1);
  assert.equal(ev('metal_name + 1', 0), 'Fe1', 'text results are kept'); assert.throws(() => compileFormula('dz2 + 1', { names }), /Unknown name/);
  // True / False columns
  const imp = parseDelimited('a,flag\n1,True\n2,False\n3,\n', {}).columns;
  assert.equal(imp[1].bool, true); assert.deepEqual(imp[1].values, [1, 0, null]);
  // custom order then numbers descending, stable
  assert.deepEqual(T.sortIndex(5, [{ values: ['Fe', 'V', 'Fe', 'Cu', 'V'], dir: 1, order: ['V', 'Fe', 'Cu'] }, { values: [1, 2, 3, 4, 5], dir: -1 }]), [4, 1, 2, 0, 3]);
  assert.deepEqual(T.levels(['b', 'a10', 'a2', null, 'b']), ['a2', 'a10', 'b']);
  // group-by with std (n − 1) and share; pivot; melt
  const gb = T.groupBy([{ name: 'm', values: ['Fe', 'V', 'Fe', 'V', 'V'], order: ['V', 'Fe'] }], [{ name: 'y', values: [1, 2, 3, 4, null] }], ['mean', 'std', 'count', 'share']);
  assert.deepEqual(gb.map(c => c.name), ['m', 'y mean', 'y std', 'y count', 'share']);
  assert.deepEqual(gb[0].values, ['V', 'Fe']); assert.deepEqual(gb[1].values, [3, 2]); assert.ok(Math.abs(gb[2].values[0] - Math.SQRT2) < 1e-15); assert.deepEqual(gb[3].values, [2, 2]); assert.deepEqual(gb[4].values, [0.6, 0.4]);
  const pv = T.pivot({ name: 'm', values: ['a', 'a', 'b'] }, { name: 't', values: ['x', 'y', 'x'] }, { values: [1, 2, 3] });
  assert.deepEqual(pv.map(c => c.values), [['a', 'b'], [1, 3], [2, null]]);
  const ml = T.melt([{ name: 'id', values: ['s1', 's2'] }], [{ name: 'pred_A', values: [1, 2] }, { name: 'pred_B', values: [3, 4] }], { stripPrefix: T.commonPrefix(['pred_A', 'pred_B']) });
  assert.deepEqual(ml.map(c => c.values), [['s1', 's2', 's1', 's2'], ['A', 'A', 'B', 'B'], [1, 2, 3, 4]]);
  // codes → labels, robust z
  assert.deepEqual(T.applyCodes([1, 10, 99, null], T.CODE_PRESETS.metal.map), ['Co', 'V', '99', '']);
  assert.deepEqual(T.parseCodeMap('1=Co; 2 Cr, 3:Cu'), { 1: 'Co', 2: 'Cr', 3: 'Cu' });
  const rz = T.robustZ([1, 2, 3, 4, 100]); assert.ok(Math.abs(rz[4] - 97 / 1.4826) < 1e-12); assert.equal(T.robustZ([1, 2, 3], { center: false })[2], 3 / 1.4826);
});

test('metrics and fits (S2): regression metrics, Spearman, two-input models, grids, seeded jitter', async () => {
  const S = await import('../src/lib/plotStats.js'), { fitModel } = await import('../src/lib/plotAnalysis.js');
  const a = [1, 2, 3, 4, 5], p = [1.1, 1.8, 3.2, 4.2, 4.9], m = S.regressionMetrics(a, p, { tol: 0.15 });
  assert.equal(m.n, 5); assert.ok(Math.abs(m.R2 - (1 - 0.14 / 10)) < 1e-12); assert.ok(Math.abs(m.MAE - 0.16) < 1e-12); assert.ok(Math.abs(m.RMSE - Math.sqrt(0.028)) < 1e-12);
  assert.equal(m.withinText, '2/5'); assert.equal(S.regressionMetrics([0.4], [0.6], { tol: 0.2 }).within, 1, 'exactly at the tolerance counts');
  assert.deepEqual(S.rankAverage([10, 20, 20, 5]), [2, 3.5, 3.5, 1]); assert.equal(S.spearman([1, 2, 3, 4], [10, 20, 30, 35]).rho, 1);
  // b·exp(a·u·v²) with u, v sheet columns (exact data → exact parameters)
  const u = [0.8, 1, 1.2, 1.5, 1.8, 2], v = [0.1, 0.5, 0.7, 0.3, 0.9, 0.6], y = u.map((q, i) => 0.74 * Math.exp(0.58 * q * v[i] ** 2));
  const r = fitModel('custom', u, y, { expr: 'b*exp(a*u*v^2)', columns: { u, v }, p0: [0.5, 0.5] });
  assert.deepEqual(r.rowWise, ['u', 'v']); assert.ok(Math.abs(r.params[r.names.indexOf('a')] - 0.58) < 1e-8 && Math.abs(r.params[r.names.indexOf('b')] - 0.74) < 1e-8);
  const g = S.evalGrid('x + 10*y', [0, 1], [0, 2], 3, 2); assert.deepEqual(g.z, [0, 0.5, 1, 20, 20.5, 21]);
  assert.equal(S.mulberry32(42)(), 0.6011037519201636);
  assert.deepEqual(S.jitter(3, 1, 5), S.jitter(3, 1, 5)); assert.ok(S.jitter(100, 0.4, 1).every(t => Math.abs(t) <= 0.2));
  assert.equal(compileFormula('jitter(1, 42)')(() => [], 0), 0.6011037519201636 - 0.5);
});

test('layout (S3): equal aspect, same x/y range, panel titles, grid ratios, shared axes, empty cells, shared legend and colour bar', async () => {
  const { drawFigure, drawLayout, newLayout, EMPTY_CELL } = await import('../src/lib/plotCore.js');
  const { VectorContext } = await import('../src/lib/vectorCanvas.js');
  const measure = { font: '10px Arial', measureText(t) { const m = /([\d.]+)px/.exec(this.font); return { width: String(t).length * (m ? +m[1] : 10) * 0.55 }; } };
  const sheet = { id: 's', columns: [{ name: 'x', values: [0, 1, 2, 3] }, { name: 'y', values: [0, 2, 4, 6] }, { name: 'z', values: [1, 2, 3, 4] }] };
  const f = newFigure(); f.series = [{ ...newSeries('s', 'A', 'B', 0), label: 'data' }]; f.aspect = 'equal'; f.sameRange = true; f.titleLeft = '(a) MLR'; f.titleRight = 'R² 0.9';
  const lay = drawFigure(new VectorContext(400, 300, measure), f, () => sheet, 400, 300, {});
  const ux = lay.plot.w / (lay.axes.x.hi - lay.axes.x.lo), uy = lay.plot.h / (lay.axes.y.hi - lay.axes.y.lo);
  assert.ok(Math.abs(ux - uy) < 1e-9, 'one unit as long on x as on y');
  assert.equal(lay.axes.x.lo, lay.axes.y.lo); assert.equal(lay.axes.x.hi, lay.axes.y.hi);
  assert.ok(lay.regions.some(r => r.kind === 'title'));
  // 1 × 3 row with ratios 1 : 2 : 1, shared y (inner y labels hidden), a shared legend below, a figure title
  const g = k => { const q = newFigure(); q.series = [{ ...newSeries('s', 'A', k === 1 ? 'C' : 'B', 0), label: `s${k}` }]; return q; };
  const figs = { a: g(0), b: g(1), c: g(2) };
  const page = { ...newFigure(), layout: { ...newLayout(), type: 'row', cells: ['a', 'b', 'c'], wr: '1, 2, 1', shareY: 'all', legend: 'below', suptitle: 'Title\\nsecond line' } };
  const L = drawLayout(new VectorContext(600, 300, measure), page, id => figs[id], () => sheet, 600, 300, {});
  const P = L.regions.filter(r => r.kind === 'panel');
  assert.equal(P.length, 3); assert.ok(Math.abs(P[1].w - 2 * P[0].w) < 1e-9 && Math.abs(P[0].w - P[2].w) < 1e-9, 'cell widths follow the ratios');
  assert.ok(P[1].plot.y === P[0].plot.y && P[1].plot.h === P[0].plot.h, 'plot areas line up');
  assert.ok(L.regions.some(r => r.kind === 'legend') && L.regions.some(r => r.kind === 'suptitle'));
  // shared y: every panel ends up with the joint range (0 … 6 from panel b's own y)
  const lays = ['a', 'b', 'c'].map((id, k) => drawFigure(new VectorContext(200, 300, measure), figs[id], () => sheet, 200, 300, { shareY: { lo: 0, hi: 6 }, hideY: k > 0 }));
  assert.ok(lays.every(q => q.axes.y.lo === 0 && q.axes.y.hi === 6)); assert.ok(lays[1].plot.x < lays[0].plot.x, 'hidden y labels leave a narrow margin');
  // empty cell keeps its place in a 2 × 2 grid
  const page2 = { ...newFigure(), layout: { ...newLayout(), type: 'grid', rows: 2, cells: ['a', `${EMPTY_CELL}x`, 'b', 'c'] } };
  const L2 = drawLayout(new VectorContext(400, 400, measure), page2, id => figs[id], () => sheet, 400, 400, {}).regions.filter(r => r.kind === 'panel');
  assert.deepEqual(L2.map(r => [r.index, r.x > 100 ? 1 : 0, r.y > 100 ? 1 : 0]), [[0, 0, 0], [2, 0, 1], [3, 1, 1]]);
});

test('plot types (S4): stacked and 100 % bars, horizontal bars, dot rows, box + strip, stems, literal data labels', async () => {
  const { seriesData, drawFigure, plainLabel, richRuns } = await import('../src/lib/plotCore.js');
  const { VectorContext } = await import('../src/lib/vectorCanvas.js');
  const sheet = { id: 's', columns: [{ name: 'cat', values: ['V', 'Cr', 'Mn'], text: true }, { name: 'a', values: [1, 2, 3] }, { name: 'b', values: [3, 2, 1] }, { name: 'g', values: ['x', 'x', 'y'], text: true }] };
  const get = () => sheet, two = type => [{ ...newSeries('s', 'A', 'B', 0), type }, { ...newSeries('s', 'A', 'C', 1), type }];
  const f = newFigure(); f.series = two('column'); f.barMode = 'stack';
  let d = seriesData(f, get);
  assert.deepEqual(d[1].base, [1, 2, 3]); assert.deepEqual(d[1].y, [4, 4, 4]);
  f.barMode = 'stack100'; d = seriesData(f, get);
  assert.deepEqual(d[0].y.map(v => +v.toFixed(9)), [25, 50, 75]); assert.deepEqual(d[1].y, [100, 100, 100]); assert.deepEqual(d[0].share, [0.25, 0.5, 0.75]);
  // horizontal bars: categories on y (first row at the top), values on x
  const h = newFigure(); h.series = two('barh'); const lay = drawFigure(new VectorContext(300, 200), h, get, 300, 200, {});
  assert.deepEqual(lay.axes.y.cats, ['V', 'Cr', 'Mn']); assert.ok(lay.axes.x.lo <= 0 && lay.axes.x.hi >= 3); assert.ok(lay.map.Y(1) < lay.map.Y(3), 'V at the top');
  // dot rows: automatic offsets −0.24 … +0.24, an own offset wins
  const r = newFigure(); r.series = [...two('dotrow'), { ...newSeries('s', 'A', 'B', 2), type: 'dotrow', rowOffset: 0 }];
  d = seriesData(r, get); assert.deepEqual(d[0].y, [0.76, 1.76, 2.76]); assert.deepEqual(d[1].y, [1.24, 2.24, 3.24]); assert.deepEqual(d[2].y, [1, 2, 3]);
  // a box and a strip of the same group share one position
  const b = newFigure(); b.series = [{ ...newSeries('s', '', 'B', 0), type: 'box', label: 'G1' }, { ...newSeries('s', '', 'B', 1), type: 'strip', label: 'G1' }, { ...newSeries('s', '', 'C', 2), type: 'box', label: 'G2' }];
  d = seriesData(b, get); assert.deepEqual(d.map(q => q.pos), [1, 1, 2]); assert.deepEqual(d[1].y, [1, 2, 3]);
  // stems, spans, group means and fill-to data columns are collected per point
  const st = newFigure(); st.series = [{ ...newSeries('s', '', 'B', 0), type: 'stem', spansBy: 'D', meansBy: 'D', fillTo: 'C', labelCol: 'A' }];
  d = seriesData(st, get); assert.deepEqual(d[0].gval, ['x', 'x', 'y']); assert.deepEqual(d[0].fill2, [3, 2, 1]); assert.deepEqual(d[0].vlab, ['V', 'Cr', 'Mn']);
  // data text is shown literally
  assert.equal(richRuns(plainLabel('2_s_doped_Fe')).map(q => q.text).join(''), '2_s_doped_Fe'); assert.ok(richRuns(plainLabel('a_b')).every(q => !q.sub));
});

test('maps, colour and labels (S5): category heat maps, levels, colour ranges, palettes, formats, metrics text, legend extras', async () => {
  const P = await import('../src/lib/plotCore.js'), { metricsText } = await import('../src/lib/plotStats.js'), { VectorContext } = await import('../src/lib/vectorCanvas.js');
  // tick formats
  assert.equal(P.tickLabel(0.25, null, { format: 'signed', digits: 2 }), '+0.25'); assert.equal(P.tickLabel(-0.1, null, { format: 'signed', digits: 2 }), '−0.10'); assert.equal(P.tickLabel(0, null, { format: 'signed', digits: 2 }), '0.00');
  assert.equal(P.tickLabel(0.4, null, { format: 'pct100' }), '40%'); assert.equal(P.tickLabel(40, null, { format: 'pct' }), '40%');
  // colour maps: ColorBrewer end points; text colour by luminance
  assert.equal(P.mapColour(0, 'Blues'), 'rgb(247,251,255)'); assert.equal(P.mapColour(1, 'RdBu_r'), 'rgb(103,0,31)'); assert.equal(P.mapColour(0.5, 'RdBu_r'), 'rgb(247,246,246)'); // matplotlib's 256-entry table: entry 128 sits just past the centre
  assert.ok(P.luminance('rgb(8,48,107)') < 0.1 && P.luminance('#ffffff') === 1);
  // levels: "a:b:n" gives n bands (n + 1 levels); lists are sorted
  assert.deepEqual(P.contourLevels({ levelList: '0.7:2.6:19' }, 0, 1).length, 20); assert.deepEqual(P.contourLevels({ levelList: '1.25, 0.8, 1' }, 0, 1), [0.8, 1, 1.25]);
  // heat map of categories in their order; colour range capped and symmetric
  const sheet = { id: 's', columns: [{ name: 'm', values: ['Fe', 'V', 'Fe', 'V'], text: true, order: ['V', 'Fe'] }, { name: 't', values: ['N4', 'N4', 'C4', 'C4'], text: true }, { name: 'z', values: [0.1, -0.5, 0.2, 0.3] }] };
  const f = newFigure(); f.series = [{ ...newSeries('s', 'B', 'A', 0), type: 'heatmap', z: 'C', cellLabels: true }];
  const [d] = P.seriesData(f, () => sheet); assert.deepEqual(d.categories, ['C4', 'N4']); assert.deepEqual(d.ycats, ['V', 'Fe']);
  const meas = { font: '10px Arial', measureText(t) { return { width: String(t).length * 5 }; } };
  f.zSym = true; let lay = drawFigure(new VectorContext(300, 200, meas), f, () => sheet, 300, 200, {}); assert.deepEqual(lay.zRange, [-0.5, 0.5]);
  f.zSym = false; f.zMax = 0.6; f.zMin = 0; lay = drawFigure(new VectorContext(300, 200, meas), f, () => sheet, 300, 200, {}); assert.deepEqual(lay.zRange, [0, 0.6]);
  // category colours: by value from the palette, else fixed by the value's place in the category order (not by plot position)
  const fp = { catPalette: { Fe: '#eda100' } }, col = { values: ['V', 'Fe', 'Cr'], order: ['V', 'Cr', 'Fe'] };
  assert.equal(P.catColour(fp, 'Fe', col), '#eda100'); assert.equal(P.catColour(fp, 'Cr', col), P.catColour(fp, 'Cr', { values: ['Cr'], order: ['V', 'Cr', 'Fe'] }));
  // metrics text per subset
  const act = [1, 2, 3, 4], pred = [1.1, 2.1, 2.5, 4.5], set = ['train', 'train', 'test', 'test'];
  assert.equal(metricsText('[train] MAE={MAE:.2f} n={n}\\n[test] {within}', act, pred, { subset: set }), 'MAE=0.10 n=2\n0/2');
  // legend extra entries count as legend items
  const g = newFigure(); g.series = [{ ...newSeries('s', 'C', 'C', 0), label: 'model' }]; g.legend.extra = [{ label: 'Actual (DFT)', symbol: 'diamond', fill: false }];
  lay = drawFigure(new VectorContext(300, 200, meas), g, () => sheet, 300, 200, {}); assert.deepEqual(lay.legendItems.map(i => i.name), ['model', 'Actual (DFT)']);
  // formulas may return text (labels only for outliers)
  assert.equal(compileFormula('if(o, name, "")', { names: ['o', 'name'] })(n => ({ o: [1, 0], name: ['sys1', 'sys2'] })[n], 0), 'sys1');
  assert.equal(compileFormula('if(o, name, "")', { names: ['o', 'name'] })(n => ({ o: [1, 0], name: ['sys1', 'sys2'] })[n], 1), null);
});

test('shape by category and styles of single clicked points (colour, size, shape), kept through a sort', async () => {
  const P = await import('../src/lib/plotCore.js');
  const sheet = { id: 'S', name: 'S', columns: [{ name: 'x', values: [1, 2, 3, 4] }, { name: 'y', values: [1, 4, 9, 16] }, { name: 'metal', text: true, values: ['Pt', 'Pd', 'Pt', 'Au'], order: ['Pd', 'Pt', 'Au'] }] };
  const fig = newFigure(), s = { ...newSeries('S', 'A', 'B', 0), type: 'scatter', fill: true, shapeBy: 'C', label: 'E' };
  fig.series = [s];
  let [d] = P.seriesData(fig, () => sheet);
  // shapes follow the category order (Pd, Pt, Au → circle, square, triangle); legend: one entry per category in that order
  assert.deepEqual(d.catsym, ['square', 'circle', 'square', 'triangle']); assert.deepEqual(d.row, [0, 1, 2, 3]);
  assert.deepEqual(d.shapeLegend.map(q => [q.name, q.symbol]), [['Pd', 'circle'], ['Pt', 'square'], ['Au', 'triangle']]);
  s.shapeMap = { Au: 'star' }; [d] = P.seriesData(fig, () => sheet); assert.equal(d.catsym[3], 'star');
  const ctx0 = new Proxy({ measureText: t => ({ width: String(t).length * 4 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const m = drawFigure(ctx0, fig, () => sheet, 300, 200, { measureOnly: true });
  assert.deepEqual(m.legendItems.map(q => [q.name, q.s.symbol]), [['Pd', 'circle'], ['Pt', 'square'], ['Au', 'star']]);
  // a clicked point: own colour, size and shape; the others are unchanged
  fig.legend = { ...fig.legend, show: false }; delete s.shapeBy; delete s.shapeMap; s.color = '#1f77b4'; s.pointStyle = { 2: { color: '#ff0000', size: 9, symbol: 'diamond' }, 3: {} };
  assert.equal(P.pointStyleAt(s, 3), null); assert.equal(P.pointStyleAt(s, 2).symbol, 'diamond');
  const fills = [], arcs = []; let fs = null;
  const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 4 }), arc: (...a) => arcs.push(a), fill: () => fills.push(fs) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { if (k === 'fillStyle') fs = v; return true; } });
  const L = drawFigure(ctx, fig, () => sheet, 300, 200);
  assert.equal(fills.filter(f => f === '#ff0000').length, 1); assert.equal(arcs.length, 3); // 3 circles + 1 diamond (drawn with lines)
  // selecting the point draws a ring around it; hit point is at row 2
  const arcs2 = []; const ctx2 = new Proxy({ measureText: t => ({ width: String(t).length * 4 }), arc: (...a) => arcs2.push(a) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  drawFigure(ctx2, fig, () => sheet, 300, 200, { selected: { kind: 'series', index: 0, row: 2 } });
  const ring = arcs2[arcs2.length - 1]; assert.ok(Math.abs(ring[0] - L.points[0][2].x) < 1e-9 && Math.abs(ring[1] - L.points[0][2].y) < 1e-9 && ring[2] >= 12);
});

test('symbol edge width for a whole plot (0 = no outline) and edge colour / width of single points', () => {
  const sheet = { id: 'S', columns: [{ name: 'x', values: [1, 2, 3] }, { name: 'y', values: [1, 2, 3] }] };
  const fig = newFigure(); fig.legend = { ...fig.legend, show: false };
  const s = { ...newSeries('S', 'A', 'B', 0), type: 'scatter', fill: true, color: '#1f77b4', edgeWidth: 0, pointStyle: { 1: { edge: '#00ff00', edgeWidth: 2.5 } } };
  fig.series = [s];
  const strokes = []; let ss = null, lw = 1;
  const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 4 }), stroke: () => strokes.push([ss, lw]) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { if (k === 'strokeStyle') ss = v; if (k === 'lineWidth' && v > 0) lw = v; return true; } });
  drawFigure(ctx, fig, () => sheet, 300, 200);
  const sym = strokes.filter(([c]) => c === '#00ff00');
  assert.equal(sym.length, 1); assert.equal(sym[0][1], 2.5);           // only the styled point has an outline
  assert.equal(strokes.filter(([c]) => c === '#1f77b4').length, 0);   // edge width 0: no outline on the others
  s.edgeWidth = 1.5; delete s.pointStyle; strokes.length = 0;
  drawFigure(ctx, fig, () => sheet, 300, 200);
  assert.deepEqual(strokes.filter(([c]) => c === '#1f77b4').map(q => q[1]), [1.5, 1.5, 1.5]);
});

test('text objects: one style model for titles, axis titles, legend, text boxes and data labels (rotation, offset, font, colour)', async () => {
  const P = await import('../src/lib/plotCore.js');
  const rec = () => { const calls = []; let font = '', fill = ''; const o = { measureText: t => ({ width: String(t).length * 5 }), fillText: t => calls.push({ t, font, fill }), stroke: () => calls.push({ stroke: true }) }; return { calls, ctx: new Proxy(o, { get: (q, k) => (k in q ? q[k] : () => {}), set: (q, k, v) => { if (k === 'font') font = v; if (k === 'fillStyle') fill = v; return true; } }) }; };
  // drawText: the outline of a rotated text is the exact rotation of its box about the moved anchor
  const { ctx } = rec();
  const r = P.drawText(ctx, 'abcd', 100, 50, { size: 10, align: 'center' }, { rotate: 30, dx: 4, dy: -2 });
  const a = -Math.PI / 6, at = (u, v) => [104 + u * Math.cos(a) - v * Math.sin(a), 48 + u * Math.sin(a) + v * Math.cos(a)];
  const w = r.w, h = r.h, pad = 1.5, exp = [[-w / 2 - pad, -h / 2 - pad], [w / 2 + pad, -h / 2 - pad], [w / 2 + pad, h / 2 + pad], [-w / 2 - pad, h / 2 + pad]].map(([u, v]) => at(u, v));
  r.poly.forEach((q, i) => { assert.ok(Math.abs(q[0] - exp[i][0]) < 1e-9 && Math.abs(q[1] - exp[i][1]) < 1e-9); });
  // slots and merged styles
  const sheet = { id: 'S', columns: [{ name: 'x', values: [1, 2, 3] }, { name: 'y', values: [1, 4, 9] }, { name: 'n', text: true, values: ['a', 'b', 'c'] }] };
  const fig = newFigure(); fig.title = 'T'; fig.x.label = 'X'; fig.y.label = 'Y';
  fig.series = [{ ...newSeries('S', 'A', 'B', 0), type: 'scatter', pointLabels: 'C', label: 'E', labelStyle: { color: '#00aa00' }, labelOverrides: { 2: { dx: -10, rotate: 45 } } }];
  fig.texts = [{ text: 'note\\nline 2', x: 0.1, y: 0.1, rotate: 90, color: '#123456' }];
  fig.x.labelStyle = { color: '#ff0000', bold: true, italic: true, underline: true, dx: 5, rotate: 10 };
  assert.deepEqual(P.textSlot(fig, 'xlabel'), { obj: fig.x, key: 'labelStyle' });
  assert.equal(P.textSlot(fig, 'item:0').obj, fig.texts[0]);
  assert.deepEqual(P.textStyleOf(fig, 'dlab:0:2'), { color: '#00aa00', dx: -10, rotate: 45 });
  const base = P.drawFigure(rec().ctx, { ...fig, x: { ...fig.x, labelStyle: undefined } }, () => sheet, 300, 200);
  const R = rec(), L = P.drawFigure(R.ctx, fig, () => sheet, 300, 200);
  const xl = L.texts.find(t => t.ref === 'xlabel'), xl0 = base.texts.find(t => t.ref === 'xlabel');
  assert.ok(Math.abs(xl.x - xl0.x - 5) < 1e-9); assert.ok(Math.abs(xl.angle + 10 * Math.PI / 180) < 1e-12);
  const xc = R.calls.find(c => c.t === 'X'); assert.equal(xc.fill, '#ff0000'); assert.match(xc.font, /^italic bold /);
  // the y title keeps its automatic −90° until rotated; text boxes rotate; data labels take the plot's style, one label its own offset
  assert.ok(Math.abs(L.texts.find(t => t.ref === 'ylabel').angle + Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(L.texts.find(t => t.ref === 'item:0').angle + Math.PI / 2) < 1e-12);
  const d1 = L.texts.find(t => t.ref === 'dlab:0:1'), d2 = L.texts.find(t => t.ref === 'dlab:0:2'), pts = L.points[0];
  assert.ok(Math.abs(d2.x - (pts[2].x + 3 - 10)) < 1e-9 && Math.abs(d1.x - (pts[1].x + 3)) < 1e-9);
  // texts never leave the page: a label dragged far past the edge is drawn against it
  const far = P.drawFigure(rec().ctx, { ...fig, series: [{ ...fig.series[0], labelOverrides: { 2: { dx: 500, dy: -500 } } }] }, () => sheet, 300, 200).texts.find(t => t.ref === 'dlab:0:2');
  assert.ok(far.bbox.x + far.bbox.w <= 300 + 1e-9 && far.bbox.y >= -1e-9);
  assert.equal(R.calls.find(c => c.t === 'b').fill, '#00aa00');
  assert.ok(['title', 'ylabel', 'item:0', 'dlab:0:0', 'legend:e:E'].every(ref => L.texts.some(t => t.ref === ref)));
  // a bigger legend entry makes the legend box taller
  const lg0 = L.regions.find(g => g.kind === 'legend').h; fig.legend.entryStyles = { E: { size: 20 } };
  assert.ok(P.drawFigure(rec().ctx, fig, () => sheet, 300, 200).regions.find(g => g.kind === 'legend').h > lg0 + 5);
});

test('text objects: clicking finds the (rotated) text, groups of data labels, where the words come from', async () => {
  const P = await import('../src/lib/plotCore.js');
  const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 5 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const sheet = { id: 'S', columns: [{ name: 'x', values: [1, 5, 9] }, { name: 'y', values: [1, 5, 9] }, { name: 'n', text: true, values: ['a', '', 'c'] }] };
  const fig = newFigure(); fig.title = 'Title'; fig.x.label = 'X'; fig.y.label = 'Long Y title';
  fig.series = [{ ...newSeries('S', 'A', 'B', 0), type: 'scatter', pointLabels: 'C', label: 'E' }];
  fig.y.labelStyle = { rotate: 0 };   // upright: a click to the side of the old (vertical) place now finds it
  const L = P.drawFigure(ctx, fig, () => sheet, 300, 200), yl = P.textsOf(L, 'ylabel')[0];
  assert.equal(P.textAt(L, yl.x + yl.w / 2 - 2, yl.y).ref, 'ylabel');
  assert.equal(P.textAt(L, yl.x, yl.y - yl.w / 2 + 2), null);
  assert.deepEqual(P.textsOf(L, 'dlab:0').map(t => t.ref), ['dlab:0:0', 'dlab:0:2']);   // rows without text have no label
  // words: titles, axis titles, a legend entry (= the plot's label), one data label's own words
  const src = P.textSource(fig, 'legend:e:E'); src.set('Model'); assert.equal(fig.series[0].label, 'Model');
  P.textSource(fig, 'dlab:0:2').set('peak');
  assert.equal(P.textsOf(P.drawFigure(ctx, fig, () => sheet, 300, 200), 'dlab:0:2')[0].text, 'peak');
  assert.equal(P.textSource(fig, 'dlab:0'), null);
  P.textSource(fig, 'xlabel').set('E − E_{F} (eV)'); assert.equal(fig.x.label, 'E − E_{F} (eV)');
  assert.equal(P.textName(fig, 'dlab:0'), 'Data labels of plot 1'); assert.equal(P.textName(fig, 'y2label'), 'Right Y axis title');
});

test('text objects report the settings they are drawn with (the toolbar shows what you see)', async () => {
  const P = await import('../src/lib/plotCore.js');
  const ctx = new Proxy({ measureText: t => ({ width: String(t).length * 5 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  const sheet = { id: 'S', columns: [{ name: 'x', values: [1, 2] }, { name: 'y', values: [1, 2] }] };
  const fig = newFigure(); fig.title = 'T'; fig.x.label = 'X'; fig.series = [{ ...newSeries('S', 'A', 'B', 0), type: 'scatter' }];
  fig.texts = [{ text: 'box', x: 0.2, y: 0.2, box: true }];
  let L = P.drawFigure(ctx, fig, () => sheet, 300, 200);
  const t = P.textsOf(L, 'title')[0], x = P.textsOf(L, 'xlabel')[0], b = P.textsOf(L, 'item:0')[0];
  assert.equal(t.bold, true); assert.equal(x.bold, false); assert.equal(b.bg, 'white');
  fig.titleStyle = { bold: false, color: '#336699', font: 'Georgia', border: '#ff0000', lineSpacing: 1.5 };
  L = P.drawFigure(ctx, fig, () => sheet, 300, 200);
  const t2 = P.textsOf(L, 'title')[0];
  assert.deepEqual([t2.bold, t2.color, t2.font, t2.border, t2.lineSpacing], [false, '#336699', 'Georgia', '#ff0000', 1.5]);
});
