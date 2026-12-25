// Data Plotter: analyze (methods of DataPlotterPage, mixed into its prototype).
import { colLetter } from '../../lib/dataImport.js';
import { richHtml, findColumn, newSeries } from '../../lib/plotCore.js';
import { showMessage } from '../../lib/notify.js';
import { evalGrid, regressionMetrics, spline } from '../../lib/plotStats.js';
import { levels } from '../../lib/dataTransform.js';
import { MODELS, PEAK_SHAPE_LABELS, baseline, compileModel, fitBands, globalFit, guess, guessPeaks, peakSumModel, cumulativeIntegral, derivative, findPeaks, fitModel, interpolate, movingAverage, normalise, savitzkyGolay, trapz } from '../../lib/plotAnalysis.js';
import { esc, num, fmt, uid, opts, newGraph, newSheet, newColumn } from './shared.js';

export const analyzeMethods = {

  // ═══ analysis ════════════════════════════════════════════════════════════
  /** Rows of a plot within the chosen x range, sorted by x: { s (series), sheet, rows, x, y, w }. */
  _seriesRows(k = this.an.ser) {
    const se = this.fig.series[k]; if (!se) return null;
    const sheet = this._sheetById(se.sheet), X = findColumn(sheet, se.x), Y = findColumn(sheet, se.y), E = findColumn(sheet, se.yerr);
    if (!Y) return null;
    const lo = Number.isFinite(this.an.from) ? this.an.from : -Infinity, hi = Number.isFinite(this.an.to) ? this.an.to : Infinity;
    const rows = [];
    for (let i = 0; i < Y.values.length; i++) {
      const x = X ? X.values[i] : i + 1, y = Y.values[i];
      if (typeof x !== 'number' || typeof y !== 'number' || Y.mask?.[i] || X?.mask?.[i] || x < lo || x > hi) continue;
      rows.push({ i, x, y, e: E && typeof E.values[i] === 'number' && E.values[i] > 0 ? E.values[i] : null });
    }
    rows.sort((a, b) => a.x - b.x);
    return { s: se, sheet, X, Y, rows: rows.map(r => r.i), x: rows.map(r => r.x), y: rows.map(r => r.y), w: rows.every(r => r.e) ? rows.map(r => 1 / (r.e * r.e)) : null };
  },


  /** Add a column to a sheet (values aligned with its rows) and return its letter. */
  _addColumn(sheet, col) { sheet.columns.push({ ...newColumn('Y'), ...col }); return colLetter(sheet.columns.length - 1); },


  /** Long names of the fitted plot's sheet: in your own model they are input variables, not parameters. */
  _fitColumns() { const se = this.fig.series[this.an.ser], sh = se && this._sheetById(se.sheet); return sh ? this._colNames(sh) : []; },


  /** Parameter names of the chosen model (your own formula: from the formula). */
  _modelNames() {
    const a = this.an;
    if (a.model === 'custom') { try { return compileModel(a.expr, { columns: this._fitColumns() }).names; } catch { return []; } }
    if (a.model === 'peaks') return peakSumModel(a.pshape, a.npeaks).names;
    return MODELS[a.model]?.names || [];
  },

  /** Settings per parameter: { p0, fixed, lo, hi } (empty = automatic / free / no limit). */
  _parKey() { const a = this.an; return a.model === 'custom' ? `custom:${a.expr}` : a.model === 'peaks' ? `peaks:${a.pshape}:${a.npeaks}` : a.model; },

  _parSettings() { this.an.pars = this.an.pars || {}; const k = this._parKey(); this.an.pars[k] = this.an.pars[k] || {}; return this.an.pars[k]; },

  /** Start values from the data for the chosen model. */
  _autoGuess(x, y) { const a = this.an, names = this._modelNames(); return a.model === 'custom' ? names.map(() => 1) : a.model === 'peaks' ? guessPeaks(a.pshape, a.npeaks, x, y) : guess(a.model, x, y); },

  _guessStarts() {
    const d = this._seriesRows(); if (!d) return;
    const names = this._modelNames(), ps = this._parSettings();
    let g = []; try { g = this._autoGuess(d.x, d.y); } catch { /* no guess */ }
    if (['linear', 'poly2', 'poly3'].includes(this.an.model)) { try { g = fitModel(this.an.model, d.x, d.y).params; } catch { /* no guess */ } }
    names.forEach((nm, k) => { ps[nm] = { ...(ps[nm] || {}), p0: Number.isFinite(g[k]) ? +g[k].toPrecision(6) : '' }; });
    this._panel();
  },


  _fit() {
    if (this.an.global) return this._globalFit();
    const d = this._seriesRows(); if (!d || d.x.length < 2) return showMessage('Choose a plot with data in the x range first.', 'info');
    const a = this.an, names = this._modelNames(), ps = this._parSettings();
    const vals = key => names.map(nm => num(ps[nm]?.[key]));
    const p0 = vals('p0'), fixed = names.map(nm => Boolean(ps[nm]?.fixed));
    if (fixed.some(Boolean) && fixed.some((f, k) => f && !Number.isFinite(p0[k]))) return showMessage('A fixed parameter needs a value in Start.', 'info');
    let r;
    const columns = a.model === 'custom' ? Object.fromEntries(d.sheet.columns.filter(c => c.name).map(c => [c.name, d.rows.map(i => (typeof c.values[i] === 'number' ? c.values[i] : NaN))])) : undefined;
    try { r = fitModel(a.model, d.x, d.y, { columns, expr: a.expr, shape: a.pshape, npeaks: a.npeaks, p0: p0.every(Number.isFinite) ? p0 : (p0.some(Number.isFinite) ? (() => { const g = this._autoGuess(d.x, d.y); return names.map((_, k) => (Number.isFinite(p0[k]) ? p0[k] : g[k])); })() : null), fixed, lower: vals('lo'), upper: vals('hi'), weights: a.weights === 'err' ? d.w : null }); }
    catch (err) { return showMessage(err.message); }
    if (r.params.some(v => !Number.isFinite(v))) return showMessage('The fit did not converge: try other start values or a narrower x range.');
    this._snap();
    const name = d.Y.name || d.s.y, label = a.model === 'custom' ? 'fit' : a.model === 'peaks' ? `${a.npeaks}-peak fit` : `${MODELS[a.model].label} fit`;
    if (r.rowWise) return this._fitRowWise(d, r, fixed, name);
    // a smooth fitted curve on its own x grid (400 points over the range), as Origin does
    const lo = d.x[0], hi = d.x[d.x.length - 1], n = 400, fx = Array.from({ length: n }, (_, i) => +(lo + (hi - lo) * i / (n - 1)).toPrecision(12));
    const xl = this._addColumn(d.sheet, { role: 'X', name: `${name} fit x`, units: d.X?.units || '', values: fx });
    const yl = this._addColumn(d.sheet, { role: 'Y', name: `${name} ${label}`, units: d.Y.units || '', values: fx.map(v => { const y = r.f(v); return Number.isFinite(y) ? y : null; }), comment: r.text });
    if (a.residuals) { const res = Array(d.Y.values.length).fill(null); d.rows.forEach((row, k) => { res[row] = d.y[k] - r.f(d.x[k]); }); this._addColumn(d.sheet, { role: 'Y', name: `${name} residual`, units: d.Y.units || '', values: res }); }
    const ser = { ...newSeries(d.sheet.id, xl, yl, this.fig.series.length, this._colours()), type: 'line', color: '#000000', dash: 'dash', label: `${d.s.label || name} — fit`, width: null, gen: 'fit' };
    this.fig.series.push(ser);
    this._fitExtras(d, r, fx, xl, name);
    // the report is kept in the project (and in the analysis log), so it survives a reload and goes into project files
    const rep = { id: uid(), kind: 'fit', time: new Date().toISOString(), graph: this.graph.name, sheet: d.sheet.name, series: d.s.label || name, model: a.model === 'custom' ? 'custom' : a.model === 'peaks' ? `${a.npeaks} ${PEAK_SHAPE_LABELS[a.pshape].toLowerCase()} peaks` : MODELS[a.model].label, text: r.text, names: r.names, params: r.params, err: r.err, fixed, r2: r.r2, chi2: r.chi2, dof: r.dof, redChi2: r.redChi2, corr: r.corr, points: d.x.length, range: [lo, hi], weighted: a.weights === 'err' && Boolean(d.w), warnings: r.warnings, converged: r.converged, columns: { x: xl, y: yl } };
    (this.project.reports = this.project.reports || []).push(rep);
    this.lastFit = rep;
    this._changed({ sheet: true });
    this._log('Fit', `${rep.series}: ${rep.model}, ${d.x.length} points, x ${fmt(+lo.toPrecision(6))}–${fmt(+hi.toPrecision(6))}, R² ${Number.isFinite(r.r2) ? r.r2.toFixed(6) : '—'}${rep.weighted ? ', weighted' : ''}${a.bands !== 'none' ? `, ${a.bands} bands ${a.level}%` : ''} — ${r.names.map((nm, k) => `${nm} = ${fmt(+r.params[k].toPrecision(6))}`).join(', ')}`);
    if (r.warnings.length) showMessage(`Fitted ${d.x.length} points, but check: ${r.warnings[0]}`, 'warning');
    else showMessage(`Fitted ${d.x.length} points: R² = ${r.r2.toFixed(6)}.`, 'info');
  },


  /**
   * A model of several columns (e.g. b·exp(a·dz2_occ·dyz_down_occ²)): the fitted value of every row goes into a
   * column, drawn as × symbols against the plot's x, with the residuals; no smooth curve exists for such a model.
   */
  _fitRowWise(d, r, fixed, name) {
    const fit = Array(d.Y.values.length).fill(null), res = Array(d.Y.values.length).fill(null);
    d.rows.forEach((row, k) => { const v = r.f(k); if (Number.isFinite(v)) { fit[row] = v; res[row] = d.y[k] - v; } });
    const yl = this._addColumn(d.sheet, { role: 'Y', name: `${name} fit`, units: d.Y.units || '', values: fit, comment: r.text });
    if (this.an.residuals) this._addColumn(d.sheet, { role: 'Y', name: `${name} residual`, units: d.Y.units || '', values: res });
    this.fig.series.push({ ...newSeries(d.sheet.id, d.s.x, yl, this.fig.series.length, this._colours()), type: 'scatter', symbol: 'cross', color: '#000000', label: `${d.s.label || name} — fit`, gen: 'fit' });
    const rep = { id: uid(), kind: 'fit', time: new Date().toISOString(), graph: this.graph.name, sheet: d.sheet.name, series: d.s.label || name, model: 'custom', text: `${r.text} (inputs: ${r.rowWise.join(', ')})`, names: r.names, params: r.params, err: r.err, fixed, r2: r.r2, chi2: r.chi2, dof: r.dof, redChi2: r.redChi2, corr: r.corr, points: d.x.length, range: [d.x[0], d.x[d.x.length - 1]], weighted: this.an.weights === 'err' && Boolean(d.w), warnings: r.warnings, converged: r.converged, columns: { y: yl }, inputs: r.rowWise };
    (this.project.reports = this.project.reports || []).push(rep);
    this.lastFit = rep;
    this._changed({ sheet: true });
    this._log('Fit', `${rep.series}: ${rep.text}, ${d.x.length} rows, R² ${Number.isFinite(r.r2) ? r.r2.toFixed(6) : '—'} — ${r.names.map((nm, k) => `${nm} = ${fmt(+r.params[k].toPrecision(6))} ± ${fmt(+r.err[k].toPrecision(3))}`).join(', ')}`);
    showMessage(r.warnings.length ? `Fitted ${d.x.length} rows, but check: ${r.warnings[0]}` : `Fitted ${d.x.length} rows with ${r.rowWise.length} input columns: R² = ${r.r2.toFixed(6)}.`, r.warnings.length ? 'warning' : 'info');
  },


  /**
   * Model metrics (F-DATA-13): for each selected prediction column against the actual column, optionally per subset
   * (train / test …): N, R², MAE, RMSE, Pearson r, Spearman ρ, residual mean and SD, largest |error|, and within ±tol.
   */
  _metrics() {
    const s = this.sheet, t = this.tf, A = findColumn(s, t.mAct), G = t.mBy ? findColumn(s, t.mBy) : null, tol = Number(t.mTol) > 0 ? Number(t.mTol) : 0.2;
    if (!A) return showMessage('Choose the column with the actual (reference) values.', 'info');
    const P = [...this.selCols].sort((a, b) => a - b).map(j => s.columns[j]).filter(c => c && c !== A && c !== G && c.values.some(v => typeof v === 'number'));
    if (!P.length) return showMessage('Select the prediction columns (e.g. pred_MLR … pred_Symbolic) in the sheet.', 'info');
    const mask = i => s.columns.some(c => c.mask?.[i]);
    const subsets = G ? levels(G.values, G.order).map(v => ({ label: v, keep: i => String(G.values[i] ?? '') === v && !mask(i) })) : [{ label: 'all', keep: i => !mask(i) }];
    const rows = [];
    P.forEach(c => subsets.forEach(sub => { const idx = A.values.map((_, i) => i).filter(sub.keep); const m = regressionMetrics(idx.map(i => A.values[i]), idx.map(i => c.values[i]), { tol }); if (m.n) rows.push({ pred: c.name || colLetter(s.columns.indexOf(c)), set: sub.label, ...m }); }));
    if (!rows.length) return showMessage('No rows where both columns hold numbers.', 'info');
    const keys = [['n', 'N'], ['R2', 'R²'], ['MAE', 'MAE'], ['RMSE', 'RMSE'], ['pearson', 'Pearson r'], ['spearman', 'Spearman ρ'], ['meanRes', 'Residual mean'], ['sdRes', 'Residual SD'], ['maxAbs', 'Max |error|'], ['within', `Within ±${tol}`]];
    const g = v => (Number.isFinite(v) ? +v.toPrecision(6) : null);
    this._snap();
    const ns = newSheet(`Metrics ${s.name}`.slice(0, 40), [{ ...newColumn('X', rows.map(r => r.pred)), name: 'Prediction', text: true }, ...(G ? [{ ...newColumn('L', rows.map(r => r.set)), name: G.name || t.mBy, text: true }] : []),
      ...keys.map(([k, l]) => ({ ...newColumn('Y', rows.map(r => g(r[k]))), name: l })), { ...newColumn('L', rows.map(r => r.withinText)), name: `Within ±${tol} (n)`, text: true }]);
    this.project.sheets.push(ns);
    const html = `<table><tr><th></th>${G ? '<th>Set</th>' : ''}${keys.slice(1).map(k => `<th>${k[1]}</th>`).join('')}</tr>${rows.map(r => `<tr><th>${esc(r.pred)}</th>${G ? `<td>${esc(r.set)}</td>` : ''}${keys.slice(1).map(([k]) => `<td>${k === 'within' ? r.withinText : g(r[k]) === null ? '—' : (+r[k].toFixed(k === 'n' ? 0 : 3)).toString()}</td>`).join('')}</tr>`).join('')}</table>`;
    (this.project.reports = this.project.reports || []).push({ id: uid(), kind: 'stats', test: 'metrics', time: new Date().toISOString(), sheet: s.name, columns: P.map(c => c.name), html });
    this.lastStats = { title: 'Model metrics', html, from: s.name };
    this._log('Model metrics', `${s.name}: ${P.map(c => c.name).join(', ')} vs ${A.name || t.mAct}${G ? ` by ${G.name}` : ''}, tolerance ±${tol}`);
    this._changed({ sheet: true });
    showMessage(`Metrics of ${P.length} prediction column${P.length === 1 ? '' : 's'}: results in the sheet “${ns.name}”.`, 'info');
  },


  /** A formula of x and y evaluated on a grid, as a new sheet (X, Y, Z) drawn as a filled contour map (F-DATA-15). */
  _gridFormula() {
    const t = this.tf, rng = [num(t.gx0), num(t.gx1), num(t.gy0), num(t.gy1)];
    if (rng.some(v => !Number.isFinite(v)) || rng[1] <= rng[0] || rng[3] <= rng[2]) return showMessage('Give x and y ranges with the end after the start.', 'info');
    let g; try { g = evalGrid(t.gexpr, [rng[0], rng[1]], [rng[2], rng[3]], Number(t.gnx) || 100, Number(t.gny) || 100); } catch (err) { return showMessage(err.message); }
    this._snap();
    const ns = newSheet(`Grid ${t.gexpr}`.slice(0, 40), [{ ...newColumn('X', g.x), name: 'x' }, { ...newColumn('Y', g.y), name: 'y' }, { ...newColumn('Z', g.z), name: 'z', comment: t.gexpr }]);
    ns.gridSpec = { formula: t.gexpr, xr: [rng[0], rng[1]], yr: [rng[2], rng[3]], nx: g.nx, ny: g.ny };
    this.project.sheets.push(ns); this.project.active = ns.id;
    const gr = newGraph(`Map ${t.gexpr}`.slice(0, 30)); this.project.graphs.push(gr); this.project.graph = gr.id;
    gr.figure.series.push({ ...newSeries(ns.id, 'A', 'B', 0, this._colours()), type: t.gtype || 'contour', z: 'C', levels: 12, label: t.gexpr });
    this._log('Formula on a grid', `${t.gexpr}: x ${rng[0]}–${rng[1]} (${g.nx}), y ${rng[2]}–${rng[3]} (${g.ny}) → sheet ${ns.name}`);
    this._changed({ sheet: true });
  },


  /** Peak components and confidence / prediction bands of a fit, as extra columns and plots on the fit x grid. */
  _fitExtras(d, r, fx, xl, name) {
    const a = this.an, units = d.Y.units || '', pal = this._colours();
    if (a.model === 'peaks' && a.components && r.components) r.components.forEach((c, j) => {
      const y0 = r.params[r.params.length - 1];
      const yl = this._addColumn(d.sheet, { role: 'Y', name: `${name} peak ${j + 1}`, units, values: fx.map(v => { const y = y0 + c(v); return Number.isFinite(y) ? y : null; }) });
      this.fig.series.push({ ...newSeries(d.sheet.id, xl, yl, this.fig.series.length, pal), type: 'line', color: pal[(j + 1) % pal.length], width: 0.8, label: `peak ${j + 1}`, gen: 'fit' });
    });
    if (a.bands === 'none' || !r.model) return;
    const level = Math.min(99.9, Math.max(50, Number(a.level) || 95)) / 100, b = fitBands(r, fx, { level }), pct = `${+(level * 100).toFixed(1)}%`;
    const add = (half, what) => ['upper', 'lower'].forEach((side, s) => {
      const yl = this._addColumn(d.sheet, { role: 'Y', name: `${name} ${pct} ${what} ${side}`, units, values: fx.map((_, i) => { const y = b.fit[i] + (s ? -1 : 1) * half[i]; return Number.isFinite(y) ? y : null; }) });
      this.fig.series.push({ ...newSeries(d.sheet.id, xl, yl, this.fig.series.length, pal), type: 'line', color: what === 'confidence' ? '#d62728' : '#7f7f7f', dash: 'dot', width: 0.8, label: s ? '' : `${pct} ${what} band`, nolegend: Boolean(s), gen: 'fit' });
    });
    if (a.bands === 'conf' || a.bands === 'both') add(b.conf, 'confidence');
    if (a.bands === 'pred' || a.bands === 'both') add(b.pred, 'prediction');
  },


  /** Physical limits of the built-in models, merged with your own (for a global fit). */
  _limits(names, lo, hi) {
    const a = this.an, lower = [...lo], upper = [...hi];
    const setLo = (k, v) => { if (!Number.isFinite(lower[k]) || lower[k] < v) lower[k] = v; }, setUp = (k, v) => { if (!Number.isFinite(upper[k]) || upper[k] > v) upper[k] = v; };
    if (['gauss', 'lorentz', 'voigt'].includes(a.model)) setLo(2, 1e-12);
    if (a.model === 'voigt') { setLo(3, 0); setUp(3, 1); }
    if (a.model === 'expdecay' || a.model === 'expgrow') setLo(1, 1e-300);
    if (a.model === 'peaks') peakSumModel(a.pshape, a.npeaks).limits.forEach(([k, l, u]) => { if (Number.isFinite(l)) setLo(k, l); if (Number.isFinite(u)) setUp(k, u); });
    return { lower, upper };
  },


  /** Fit every data plot of the graph together; parameters ticked “Share” take one common value. */
  _globalFit() {
    const a = this.an, names = this._modelNames(), ps = this._parSettings();
    if (!names.length) return showMessage('Choose a model with parameters first.', 'info');
    let model;
    if (a.model === 'custom') { try { model = compileModel(a.expr); } catch (err) { return showMessage(err.message); } }
    else if (a.model === 'peaks') model = peakSumModel(a.pshape, a.npeaks);
    else if (['linear', 'poly2', 'poly3'].includes(a.model)) model = { names, f: (p, v) => p.reduce((t, c, k) => t + c * v ** k, 0) };
    else model = { names, f: MODELS[a.model].f };
    const ks = this.fig.series.map((se, k) => k).filter(k => !this.fig.series[k].gen && ['line', 'scatter', 'linesym', 'step'].includes(this.fig.series[k].type || 'line'));
    const sets = ks.map(k => this._seriesRows(k)).filter(d => d && d.x.length >= 2);
    if (sets.length < 2) return showMessage('A global fit needs at least two xy plots in this graph.', 'info');
    const shared = names.map(nm => Boolean(ps[nm]?.shared));
    if (!shared.some(Boolean)) return showMessage('Tick “Share” for at least one parameter (otherwise fit the plots one by one).', 'info');
    const val = key => names.map(nm => num(ps[nm]?.[key])), user = val('p0'), fixed = names.map(nm => Boolean(ps[nm]?.fixed));
    if (fixed.some((f, k) => f && !Number.isFinite(user[k]))) return showMessage('A fixed parameter needs a value in Start.', 'info');
    const p0 = sets.map(d => { let g = []; try { g = ['linear', 'poly2', 'poly3'].includes(a.model) ? fitModel(a.model, d.x, d.y).params : this._autoGuess(d.x, d.y); } catch { /* no guess */ } return names.map((_, k) => (Number.isFinite(user[k]) ? user[k] : Number.isFinite(g[k]) ? g[k] : 1)); });
    const { lower, upper } = this._limits(names, val('lo'), val('hi'));
    const labels = sets.map(d => d.s.label || d.Y.name || d.s.y);
    let r;
    try { r = globalFit(model, sets.map(d => ({ x: d.x, y: d.y, w: a.weights === 'err' ? d.w : null })), { shared, p0, fixed, lower, upper, labels }); }
    catch (err) { return showMessage(err.message); }
    if (r.params.some(v => !Number.isFinite(v))) return showMessage('The global fit did not converge: try other start values.');
    this._snap();
    sets.forEach((d, s) => {
      const lo = d.x[0], hi = d.x[d.x.length - 1], n = 400, fx = Array.from({ length: n }, (_, i) => +(lo + (hi - lo) * i / (n - 1)).toPrecision(12)), name = d.Y.name || d.s.y;
      const xl = this._addColumn(d.sheet, { role: 'X', name: `${name} global fit x`, units: d.X?.units || '', values: fx });
      const yl = this._addColumn(d.sheet, { role: 'Y', name: `${name} global fit`, units: d.Y.units || '', values: fx.map(v => { const y = r.per[s].f(v); return Number.isFinite(y) ? y : null; }) });
      this.fig.series.push({ ...newSeries(d.sheet.id, xl, yl, this.fig.series.length, this._colours()), type: 'line', color: d.s.color || '#000000', dash: 'dash', label: `${labels[s]} — global fit`, width: null, gen: 'fit' });
    });
    const xs = sets.flatMap(d => d.x);
    const rep = { id: uid(), kind: 'fit', global: true, time: new Date().toISOString(), graph: this.graph.name, sheet: sets[0].sheet.name, series: `${sets.length} plots (global)`, model: a.model === 'custom' ? 'custom' : a.model === 'peaks' ? `${a.npeaks} peaks` : MODELS[a.model].label, text: `${a.model === 'custom' ? `y = ${a.expr}` : a.model === 'peaks' ? model.text : MODELS[a.model].text}; shared: ${r.sharedNames.join(', ')}`, names: r.names, params: r.params, err: r.err, fixed: r.names.map((_, g) => r.index.some(row => row.some((gg, k) => gg === g && fixed[k]))), r2: r.r2, chi2: r.chi2, dof: r.dof, redChi2: r.redChi2, corr: r.corr, points: xs.length, range: [Math.min(...xs), Math.max(...xs)], weighted: a.weights === 'err' && sets.every(d => d.w), warnings: r.warnings, converged: r.converged };
    (this.project.reports = this.project.reports || []).push(rep);
    this.lastFit = rep;
    this._changed({ sheet: true });
    this._log('Global fit', `${labels.join(', ')}: ${rep.model}, shared ${r.sharedNames.join(', ')}, R² ${r.r2.toFixed(6)}`);
    showMessage(r.warnings.length ? `Global fit of ${sets.length} plots, but check: ${r.warnings[0]}` : `Global fit of ${sets.length} plots: R² = ${r.r2.toFixed(6)}.`, r.warnings.length ? 'warning' : 'info');
  },


  /** A fit report as a sheet: parameter, value, standard error, fixed — then R², χ², reduced χ², dof. */
  _reportSheet(f) {
    if (!f) return;
    this._snap();
    const rows = [...f.names.map((nm, k) => [nm, f.params[k], f.fixed?.[k] ? null : f.err[k], f.fixed?.[k] ? 'fixed' : '']), ['R²', f.r2, null, ''], ['χ²', f.chi2, null, ''], ['reduced χ²', f.redChi2, null, ''], ['degrees of freedom', f.dof, null, ''], ['points', f.points, null, ''], ['x from', f.range[0], null, ''], ['x to', f.range[1], null, '']];
    const sh = newSheet(`Fit ${f.series}`.slice(0, 40), [{ ...newColumn('L', rows.map(r => r[0])), name: 'Parameter', text: true }, { ...newColumn('Y', rows.map(r => r[1])), name: 'Value' }, { ...newColumn('yEr', rows.map(r => r[2])), name: 'Standard error' }, { ...newColumn('N', rows.map(r => r[3])), name: 'Note', text: true }]);
    this.project.sheets.push(sh); this.project.active = sh.id;
    this._changed({ sheet: true });
  },


  _fitText() {
    const f = this.lastFit; if (!f) return '';
    return [`${f.series}: ${f.text}`, `points ${f.points}, x from ${f.range[0]} to ${f.range[1]}${f.weighted ? ', weighted by 1/σ²' : ''}`, ...f.names.map((nm, k) => `${nm}\t${f.params[k]}\t± ${f.err[k]}`), `R²\t${f.r2}`, `χ² (residual sum of squares)\t${f.chi2}`, `degrees of freedom\t${f.dof}`].join('\n');
  },


  /** Smooth, baseline, normalise, derivative, running integral or interpolate the chosen plot into new columns. */
  _process(op) {
    const d = this._seriesRows(); if (!d || d.x.length < 3) return showMessage('Choose a plot with data in the x range first.', 'info');
    const a = this.an, name = d.Y.name || d.s.y;
    let out, label, extra = null, newGraphFor = false;
    try {
      if (op === 'smooth') { out = a.smooth === 'avg' ? movingAverage(d.y, Number(a.window)) : savitzkyGolay(d.y, Number(a.window), Number(a.order), d.x); label = a.smooth === 'avg' ? `smoothed (avg ${a.window})` : `smoothed (SG ${a.window}/${a.order})`; }
      else if (op === 'baseline') { const b = baseline(d.x, d.y, { method: a.base, order: Number(a.border) }); out = d.y.map((v, k) => v - b[k]); label = 'baseline-corrected'; extra = { name: `${name} baseline`, values: b }; }
      else if (op === 'normalise') { out = normalise(d.x, d.y, a.norm); label = `normalised (${{ max: 'max = 1', minmax: '0–1', area: 'area = 1' }[a.norm]})`; }
      else if (op === 'derivative') { out = derivative(d.x, d.y); label = 'dy/dx'; newGraphFor = true; }
      else if (op === 'cumulative') { out = cumulativeIntegral(d.x, d.y); label = '∫ y dx'; newGraphFor = true; }
      else if (op === 'interp') {
        const st = num(a.istart) ?? d.x[0], sp = num(a.istep), en = num(a.iend) ?? d.x[d.x.length - 1];
        if (!(sp > 0) || en <= st) return showMessage('Give a positive step and an end after the start.', 'info');
        const xs = []; for (let v = st; v <= en + sp * 1e-9; v += sp) xs.push(+v.toPrecision(12));
        if (xs.length > 200000) return showMessage('That makes more than 200 000 points: use a larger step.', 'info');
        this._snap();
        const ns = newSheet(`${name} interpolated`, [{ ...newColumn('X', xs), name: d.X?.name || 'x', units: d.X?.units || '' }, { ...newColumn('Y', a.imethod === 'linear' ? interpolate(d.x, d.y, xs) : spline(d.x, d.y, xs, { method: a.imethod })), name, units: d.Y.units || '' }]);
        this.project.sheets.push(ns); this.project.active = ns.id;
        this._log('Interpolate', `${name}: ${a.imethod}, ${fmt(st)} to ${fmt(en)} step ${fmt(sp)} → sheet ${ns.name}`);
        return this._changed({ sheet: true });
      }
    } catch (err) { return showMessage(err.message); }
    this._log({ smooth: 'Smooth', baseline: 'Baseline', normalise: 'Normalise', derivative: 'Derivative', cumulative: 'Running integral' }[op] || op, `${d.s.label || name}: ${label}, x ${fmt(d.x[0])}–${fmt(d.x[d.x.length - 1])}, ${d.x.length} points`);
    this._snap();
    const col = Array(d.Y.values.length).fill(null); d.rows.forEach((row, k) => { col[row] = out[k]; });
    const yl = this._addColumn(d.sheet, { name: `${name} ${label}`, units: op === 'derivative' || op === 'cumulative' || op === 'normalise' ? '' : d.Y.units || '', values: col });
    if (extra) { const b = Array(d.Y.values.length).fill(null); d.rows.forEach((row, k) => { b[row] = extra.values[k]; }); const bl = this._addColumn(d.sheet, { name: extra.name, units: d.Y.units || '', values: b }); this.fig.series.push({ ...newSeries(d.sheet.id, d.s.x, bl, 0, this._colours()), color: '#888888', dash: 'dot', label: `${d.s.label || name} baseline` }); }
    if (newGraphFor) { const g = newGraph(`${name} ${label}`); this.project.graphs.push(g); this.project.graph = g.id; }
    this.fig.series.push({ ...newSeries(d.sheet.id, d.s.x, yl, this.fig.series.length, this._colours()), label: `${d.s.label || name} ${label}` });
    if (newGraphFor) { this.fig.x.label = d.s.x && d.X ? (d.X.units ? `${d.X.name} (${d.X.units})` : d.X.name) : 'x'; this.fig.y.label = label; }
    this._changed({ sheet: true });
  },


  _peaks(mark) {
    const d = this._seriesRows(); if (!d || d.x.length < 3) return showMessage('Choose a plot with data in the x range first.', 'info');
    const pk = findPeaks(d.x, d.y, { prominence: Number(this.an.prominence) || 0.05 });
    this.lastPeaks = { series: d.s.label || d.Y.name, peaks: pk };
    this._log('Find peaks', `${this.lastPeaks.series}: ${pk.length} peaks (prominence ${Number(this.an.prominence) || 0.05}) at ${pk.slice(0, 12).map(q => fmt(+q.x.toPrecision(5))).join(', ')}`); this._save();
    if (mark && pk.length) {
      this._snap(); this.fig.shapes = this.fig.shapes || [];
      pk.forEach(q => this.fig.shapes.push({ kind: 'vline', x1: +q.x.toPrecision(6), color: '#666666', dash: 'dot', width: null, opacity: 0.2, label: fmt(+q.x.toPrecision(4)), axis: 'y' }));
      this._changed();
    } else this._panel();
  },


  _integrate() {
    const d = this._seriesRows(); if (!d || d.x.length < 2) return showMessage('Choose a plot with data in the x range first.', 'info');
    this.lastArea = { series: d.s.label || d.Y.name, area: trapz(d.x, d.y), from: d.x[0], to: d.x[d.x.length - 1], points: d.x.length };
    this._log('Integrate', `${this.lastArea.series}: area ${fmt(+this.lastArea.area.toPrecision(7))} from ${fmt(this.lastArea.from)} to ${fmt(this.lastArea.to)} (trapezoid, ${d.x.length} points)`); this._save();
    this._panel();
  },


  _fitResultHtml(f, g) {
    const n = f.names.length, corr = f.corr && n > 1 ? `<details class="dp-corr"><summary>Correlations</summary><table><tr><th></th>${f.names.map(x => `<th>${esc(x)}</th>`).join('')}</tr>${f.names.map((a, i) => `<tr><th>${esc(a)}</th>${f.names.map((_, j) => `<td class="${i !== j && Math.abs(f.corr[i][j]) > 0.95 ? 'hi' : ''}">${Number.isFinite(f.corr[i][j]) ? f.corr[i][j].toFixed(3) : '—'}</td>`).join('')}</tr>`).join('')}</table></details>` : '';
    const reps = (this.project.reports || []).filter(r => r.kind === 'fit');
    return `<div class="dp-fitres"><div class="dp-sub">${esc(f.series)} · ${esc(f.model)} · ${f.points} points${f.weighted ? ' · weighted' : ''}</div>
      <table>${f.names.map((nm, k) => `<tr><th>${esc(nm)}</th><td>${g(f.params[k])}</td><td>${f.fixed?.[k] ? 'fixed' : `± ${g(f.err[k])}`}</td></tr>`).join('')}
      <tr><th>R²</th><td colspan="2">${Number.isFinite(f.r2) ? f.r2.toFixed(6) : '—'}</td></tr><tr><th>χ²</th><td colspan="2">${g(f.chi2)}</td></tr><tr><th>Reduced χ²</th><td colspan="2">${g(f.redChi2)} (dof ${f.dof})</td></tr></table>
      ${corr}
      ${(f.warnings || []).length ? `<ul class="dp-warn">${f.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '<p class="dp-ok">No warnings.</p>'}
      <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="copy-fit">Copy</button><button type="button" class="btn btn-ghost" data-act="fit-sheet">Save as sheet</button></div>
      ${reps.length > 1 ? `<details class="dp-corr"><summary>All fits in this project (${reps.length})</summary><ul class="dp-reports">${reps.slice().reverse().map(r => `<li><button type="button" class="dp-link" data-act="report-show" data-id="${r.id}">${esc(r.series)} — ${esc(r.model)}</button><small>R² ${Number.isFinite(r.r2) ? r.r2.toFixed(4) : '—'}${r.warnings?.length ? ' · ⚠' : ''}</small></li>`).join('')}</ul></details>` : ''}</div>`;
  },


  _pAnalyze() {
    if (this.fig.layout) return this._sec('Analyze', '<p class="dp-hint">Open a graph (not a layout) to fit or process its data.</p>');
    const S = this.fig.series, a = this.an;
    if (!S.length) return this._sec('Analyze', '<p class="dp-hint">Plot some data first.</p>');
    if (!S[a.ser]) a.ser = 0;
    if (!this.lastFit && this.project.reports?.length) this.lastFit = [...this.project.reports].reverse().find(r => r.kind === 'fit') || null;
    const d = this._seriesRows(), M = MODELS[a.model], f = this.lastFit, pk = this.lastPeaks, ar = this.lastArea;
    const g = v => (Number.isFinite(v) ? fmt(+v.toPrecision(6)) : '—');
    return this._sec('Data', `<label class="dp-f"><span>Plot</span><select data-k="an.ser">${S.map((x, i) => `<option value="${i}" ${i === a.ser ? 'selected' : ''}>${esc(richHtml(x.label || x.y, { plain: true }))}</option>`).join('')}</select></label>
        <div class="dp-row2"><label class="dp-f"><span>x from</span><input type="number" step="any" data-k="an.from" value="${a.from ?? ''}" placeholder="start"></label><label class="dp-f"><span>to</span><input type="number" step="any" data-k="an.to" value="${a.to ?? ''}" placeholder="end"></label></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="an-visible" title="Use the x range shown on the graph (zoom first)">Use the visible range</button></div>
        <p class="dp-hint">${d ? `${d.x.length} points${d.w ? ', with y errors' : ''}.` : ''} Masked points are left out. Results go into new columns of “${esc(d?.sheet?.name || '')}”.</p>`)
      + this._sec('Fit', `<label class="dp-f"><span>Model</span><select data-k="an.model">${opts(Object.fromEntries(Object.entries(MODELS).map(([k, m]) => [k, m.label])), a.model)}</select></label>
        ${a.model === 'peaks' ? `<div class="dp-row3"><label class="dp-f"><span>Shape</span><select data-k="an.pshape">${opts(PEAK_SHAPE_LABELS, a.pshape)}</select></label><label class="dp-f"><span>Peaks</span><input type="number" min="1" max="20" step="1" data-k="an.npeaks" value="${a.npeaks}"></label><label class="dp-check" style="align-self:end"><input type="checkbox" data-k="an.components" ${a.components ? 'checked' : ''}> Show each</label></div>` : ''}
        ${a.model === 'custom' ? `<label class="dp-f dp-col"><span>y =</span><input data-k="an.expr" value="${esc(a.expr)}" placeholder="a*exp(-x/b) + c"></label><p class="dp-hint">x is the variable; other names are parameters. Functions: exp, ln, log, sqrt, sin, cos, …; constants pi, kB (eV/K).</p>` : `<p class="dp-hint dp-mono">${esc(a.model === 'peaks' ? peakSumModel(a.pshape, a.npeaks).text : M.text)}</p>`}
        ${(() => { const names = this._modelNames(), ps = this._parSettings(); if (!names.length) return ''; return `<table class="dp-partable"><thead><tr><th>Parameter</th><th>Start</th><th title="Keep this value">Fix</th><th>Min</th><th>Max</th>${a.global ? '<th title="One common value for all plots">Share</th>' : ''}</tr></thead><tbody>${names.map(nm => { const q = ps[nm] || {}; return `<tr><th>${esc(nm)}</th><td><input data-par="${esc(nm)}" data-pk="p0" value="${esc(q.p0 ?? '')}" placeholder="auto"></td><td><input type="checkbox" data-par="${esc(nm)}" data-pk="fixed" ${q.fixed ? 'checked' : ''}></td><td><input data-par="${esc(nm)}" data-pk="lo" value="${esc(q.lo ?? '')}" placeholder="−∞"></td><td><input data-par="${esc(nm)}" data-pk="hi" value="${esc(q.hi ?? '')}" placeholder="∞"></td>${a.global ? `<td><input type="checkbox" data-par="${esc(nm)}" data-pk="shared" ${q.shared ? 'checked' : ''}></td>` : ''}</tr>`; }).join('')}</tbody></table>
          <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="fit-guess" title="Fill the start values from the data">Guess starts</button><button type="button" class="btn btn-ghost" data-act="fit-clear">Clear</button></div>`; })()}
        <div class="dp-row2"><label class="dp-f"><span>Weights</span><select data-k="an.weights">${opts({ none: 'None', err: '1/σ² (Y error column)' }, a.weights)}</select></label><label class="dp-check" style="align-self:end"><input type="checkbox" data-k="an.residuals" ${a.residuals ? 'checked' : ''}> Residuals column</label></div>
        <div class="dp-row2"><label class="dp-f"><span>Bands</span><select data-k="an.bands" ${a.global ? 'disabled' : ''}>${opts({ none: 'None', conf: 'Confidence', pred: 'Prediction', both: 'Both' }, a.bands)}</select></label><label class="dp-f"><span>Level %</span><input type="number" min="50" max="99.9" step="any" data-k="an.level" value="${a.level}" ${a.bands === 'none' || a.global ? 'disabled' : ''}></label></div>
        <label class="dp-check"><input type="checkbox" data-k="an.global" ${a.global ? 'checked' : ''}> Global fit: all plots of this graph together, sharing the ticked parameters</label>
        <div class="dp-btns"><button type="button" class="btn btn-primary" data-act="fit">${a.global ? 'Global fit' : 'Fit'}</button></div>
        ${f ? this._fitResultHtml(f, g) : ''}
        <p class="dp-hint">Levenberg–Marquardt with standard errors from the covariance matrix (as Origin and SciPy); checked against NIST certified reference fits.</p>`)
      + this._fold('spectra', 'Spectra tools <small>interpolate · baseline · peaks · smooth</small>', ''
      + this._sub('Smooth', `<div class="dp-row3"><label class="dp-f"><span>Method</span><select data-k="an.smooth">${opts({ sg: 'Savitzky–Golay', avg: 'Moving average' }, a.smooth)}</select></label><label class="dp-f"><span>Window</span><input type="number" min="3" step="2" data-k="an.window" value="${a.window}"></label><label class="dp-f"><span>Order</span><input type="number" min="1" max="6" data-k="an.order" value="${a.order}" ${a.smooth === 'avg' ? 'disabled' : ''}></label></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="an-smooth">Smooth</button></div>`)
      + this._sub('Baseline & normalise', `<div class="dp-row2"><label class="dp-f"><span>Baseline</span><select data-k="an.base">${opts({ poly: 'Polynomial (peaks clipped)', linear: 'Straight line (end points)' }, a.base)}</select></label><label class="dp-f"><span>Order</span><input type="number" min="0" max="8" data-k="an.border" value="${a.border}" ${a.base === 'linear' ? 'disabled' : ''}></label></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="an-baseline">Subtract baseline</button></div>
        <div class="dp-row2"><label class="dp-f"><span>Normalise</span><select data-k="an.norm">${opts({ max: 'Max = 1', minmax: 'Min 0, max 1', area: 'Area = 1' }, a.norm)}</select></label><div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="an-normalise">Normalise</button></div></div>`)
      + this._sub('Peaks & area', `<div class="dp-row2"><label class="dp-f"><span>Min. prominence</span><input type="number" step="0.01" min="0" max="1" data-k="an.prominence" value="${a.prominence}" title="Fraction of the data range"></label><div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="an-peaks">Find peaks</button></div></div>
        ${pk ? (pk.peaks.length ? `<div class="dp-fitres"><table><tr><th>x</th><th>y</th><th>FWHM</th></tr>${pk.peaks.map(q => `<tr><td>${g(q.x)}</td><td>${g(q.y)}</td><td>${g(q.fwhm)}</td></tr>`).join('')}</table><div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="an-peaks-mark">Mark them on the graph</button></div></div>` : '<p class="dp-hint">No peaks above that prominence.</p>') : ''}
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="an-integrate">Area (∫ y dx)</button><button type="button" class="btn btn-ghost" data-act="an-cumulative">Running integral</button><button type="button" class="btn btn-ghost" data-act="an-derivative">Derivative</button></div>
        ${ar ? `<p class="dp-hint"><b>Area</b> of ${esc(ar.series)} from ${g(ar.from)} to ${g(ar.to)} = <b>${g(ar.area)}</b> (trapezoids, ${ar.points} points)</p>` : ''}`)
      + this._sub('Interpolate', `<div class="dp-row3"><label class="dp-f"><span>Start</span><input data-k="an.istart" value="${esc(a.istart)}" placeholder="${d ? g(d.x[0]) : ''}"></label><label class="dp-f"><span>Step</span><input data-k="an.istep" value="${esc(a.istep)}" placeholder="e.g. 0.01"></label><label class="dp-f"><span>End</span><input data-k="an.iend" value="${esc(a.iend)}" placeholder="${d ? g(d.x[d.x.length - 1]) : ''}"></label></div>
        <label class="dp-f"><span>Method</span><select data-k="an.imethod">${opts({ linear: 'Linear', natural: 'Cubic spline (natural)', pchip: 'Shape-preserving (PCHIP, no overshoot)' }, a.imethod)}</select></label>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="an-interp">Interpolate to a new sheet</button></div>`)
      , false)
      + this._logSection();
  },


  /** The analysis log, newest first (it is saved with the project and in project files). */
  _logSection() {
    const L = this.project.log || [], show = L.slice(-40).reverse();
    return this._fold('log', `Analysis log (${L.length})`, L.length ? `<ol class="dp-log">${show.map(e => `<li><time>${esc(e.t.slice(11, 16))}</time><b>${esc(e.a)}</b> <span>${esc(e.d)}</span></li>`).join('')}</ol>${L.length > 40 ? `<p class="dp-hint">Showing the latest 40 of ${L.length}. Save the log for all of them.</p>` : ''}
      <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="log-copy">Copy</button><button type="button" class="btn btn-ghost" data-act="log-save">Save as text</button><button type="button" class="btn btn-ghost" data-act="log-clear">Clear</button></div>` : '<p class="dp-hint">Imports, formulas, fits, processing and statistics are recorded here and saved with the project, so you can retrace how a figure was made.</p>', false).replace('dp-fold"', 'dp-fold dp-fold-small"');
  },
};
