// Data Plotter: sheet (methods of DataPlotterPage, mixed into its prototype).
import { colLetter, letterIndex, parseDate } from '../../lib/dataImport.js';
import { plainLabel, groupKey, compileFormula, richHtml, findColumn } from '../../lib/plotCore.js';
import { showMessage } from '../../lib/notify.js';
import { anova, correlationMatrix, describe, tTest } from '../../lib/plotStats.js';
import { AGGREGATES, ORDER_PRESETS, applyCodes, commonPrefix, groupBy, keepRows, melt, parseCodeMap, pivot, sortIndex } from '../../lib/dataTransform.js';
import { ROLES, esc, num, fmt, fmtCell, uid, opts, MAX_ROWS_SHOWN, newSheet, newColumn } from './shared.js';

export const sheetMethods = {
  _renderSheet() {
    this._mk();
    const tabs = this.$('[data-sheettabs]'), grid = this.$('[data-grid]');
    if (!tabs) return;
    const S = this.project.sheets, ks = S.findIndex(x => x.id === this.sheet.id), nComp = S.filter(x => x.fromRecipe).length;
    tabs.innerHTML = `<button type="button" class="dp-pick" data-pick="sheet" title="${esc(this.sheet.name)} — choose a sheet (Ctrl+Shift+PgUp / PgDn: previous / next; double-click: rename)" aria-haspopup="listbox"><span class="dp-pick-ico">${this.sheet.fromRecipe ? '↳' : '▤'}</span><span class="dp-pick-name">${esc(this.sheet.name)}</span><small>${ks + 1} / ${S.length}${nComp && !this.project.showComputed ? ` · ${nComp} computed hidden` : ''}</small><span aria-hidden="true">▾</span></button><button type="button" class="dp-pick-btn" data-act="sheet-menu" title="Rename, duplicate or delete this sheet" aria-label="Sheet actions">⋯</button>`;
    tabs.querySelector('[data-pick="sheet"]').addEventListener('dblclick', () => this._act('sheet-rename', {}));
    const s = this.sheet, n = this._rows(s), shown = Math.min(n, MAX_ROWS_SHOWN);
    const rows = Math.max(shown, 20);
    const tags = this._tagMaker(s);
    const head = s.columns.map((c, j) => `<th data-col-head="${j}" class="${this.selCols.has(j) ? 'sel' : ''} role-${c.role}" title="Click to select · Shift/Ctrl-click for more" ${c.width ? `style="width:${c.width}px;min-width:${c.width}px;max-width:${c.width}px"` : ''}><i class="dp-colgrip" data-colgrip="${j}" title="Drag to resize"></i>
        ${tags(j)}<div class="dp-h1"><b>${colLetter(j)}</b><select data-role="${j}" aria-label="Role of column ${colLetter(j)}">${opts(ROLES, c.role)}</select></div>
        <div class="dp-h2">${richHtml(c.name) || '<i>name</i>'}</div><div class="dp-h3">${richHtml(c.units) || '&nbsp;'}</div>${c.formula ? `<div class="dp-h4" title="${esc(c.formula)}">= ${esc(c.formula)}</div>` : ''}</th>`).join('');
    const body = Array.from({ length: rows }, (_, i) => `<tr><th>${i + 1}</th>${s.columns.map((c, j) => { const v = c.values[i]; return `<td data-r="${i}" data-c="${j}" title="${c.mask?.[i] ? 'Masked: left out of plots' : ''}" class="${this.selCols.has(j) ? 'sel' : ''}${c.mask?.[i] ? ' mask' : ''}${typeof v === 'string' && v ? ' txt' : ''}">${esc(fmtCell(v, c))}</td>`; }).join('')}</tr>`).join('');
    grid.innerHTML = `<table class="dp-table"><thead><tr><th class="dp-corner"></th>${head}</tr></thead><tbody>${body}</tbody></table>${n > shown ? `<p class="dp-more">Showing the first ${shown} of ${n} rows (all rows are plotted).</p>` : ''}`;
    this._paintCells();
    grid.querySelectorAll('[data-role]').forEach(sel => sel.addEventListener('change', e => { e.stopPropagation(); this._snap(); s.columns[Number(sel.dataset.role)].role = sel.value; this._changed({ sheet: true }); }));
  },


  _clickHeader(j, e) {
    if (e.shiftKey && this.activeCol >= 0) { const [a, b] = [Math.min(this.activeCol, j), Math.max(this.activeCol, j)]; for (let k = a; k <= b; k++) this.selCols.add(k); }
    else if (e.ctrlKey || e.metaKey) { if (this.selCols.has(j)) this.selCols.delete(j); else this.selCols.add(j); }
    else { this.selCols = new Set([j]); }
    this.activeCol = j; this.tab = 'data'; this.cellSel = null;
    this._renderSheet(); this._panel();
  },


  _editCell(td) {
    if (td.querySelector('input')) return;
    const i = Number(td.dataset.r), j = Number(td.dataset.c), v = this.sheet.columns[j]?.values[i];
    td.innerHTML = `<input data-cell-input value="${esc(fmt(v))}" aria-label="Cell ${colLetter(j)}${i + 1}">`;
    const inp = td.firstChild; inp.focus(); inp.select();
  },


  _commitCell(inp) {
    const td = inp.closest('td'); if (!td) return;
    const i = Number(td.dataset.r), j = Number(td.dataset.c), col = this.sheet.columns[j];
    if (inp.dataset.cancel) { td.textContent = fmt(col.values[i]); return; }
    const t = inp.value.trim(), v = t === '' ? null : col.bool && /^(true|false|1|0)$/i.test(t) ? Number(/^(true|1)$/i.test(t)) : col.date ? parseDate(t) ?? t : num(t.replace(',', '.')) ?? t;
    if (v === (col.values[i] ?? null)) { td.textContent = fmt(v); return; }
    this._snap();
    while (col.values.length < i) col.values.push(null);
    col.values[i] = v;
    td.textContent = fmt(v); td.classList.toggle('txt', typeof v === 'string');
    this._changed({ panel: false });
  },


  _deleteColumns() {
    if (!this.selCols.size) return;
    this._snap();
    const s = this.sheet, order = s.columns.map((_, j) => j).filter(j => !this.selCols.has(j));
    this._log('Delete columns', `${s.name}: ${[...this.selCols].sort((a, b) => a - b).map(j => `${colLetter(j)}${s.columns[j]?.name ? ` (${s.columns[j].name})` : ''}`).join(', ')}`);
    this._reorderColumns(s, order);
    if (!s.columns.length) s.columns = [newColumn('X', [])];
    this.selCols.clear(); this.activeCol = -1;
    this._changed({ sheet: true });
  },


  /** The selected block as { r, c, h, w } (top-left, height, width). */
  _block() { const cs = this.cellSel; return { r: Math.min(cs.r0, cs.r1), c: Math.min(cs.c0, cs.c1), h: Math.abs(cs.r1 - cs.r0) + 1, w: Math.abs(cs.c1 - cs.c0) + 1 }; },

  _paintCells() {
    const grid = this.$('[data-grid]'); if (!grid) return;
    grid.querySelectorAll('td.csel').forEach(td => td.classList.remove('csel', 'cur'));
    if (!this.cellSel) return;
    const b = this._block();
    for (let i = b.r; i < b.r + b.h && i < MAX_ROWS_SHOWN; i++) for (let j = b.c; j < b.c + b.w; j++) grid.querySelector(`td[data-r="${i}"][data-c="${j}"]`)?.classList.add('csel');
    grid.querySelector(`td[data-r="${this.cellSel.r1}"][data-c="${this.cellSel.c1}"]`)?.classList.add('cur');
  },

  /** Tab-separated text of the selected block, or of the selected columns (with their names). */
  _copyText() {
    const s = this.sheet;
    if (this.cellSel) { const b = this._block(); return Array.from({ length: b.h }, (_, i) => Array.from({ length: b.w }, (_, j) => fmt(s.columns[b.c + j]?.values[b.r + i] ?? '')).join('\t')).join('\n'); }
    if (!this.selCols.size) return '';
    const cols = [...this.selCols].sort((a, b) => a - b).map(j => s.columns[j]);
    const n = Math.max(...cols.map(c => c.values.length));
    return [cols.map(c => (c.units ? `${c.name} (${c.units})` : c.name)).join('\t'), ...Array.from({ length: n }, (_, i) => cols.map(c => fmt(c.values[i] ?? '')).join('\t'))].join('\n');
  },

  /** Operations on the selected block of cells. */
  _cells(op) {
    if (!this.cellSel) return;
    const s = this.sheet, b = this._block();
    this._snap();
    const cols = s.columns.slice(b.c, b.c + b.w);
    if (op === 'clear') cols.forEach(c => { for (let i = b.r; i < b.r + b.h && i < c.values.length; i++) c.values[i] = null; });
    else if (op === 'mask' || op === 'unmask') cols.forEach(c => { c.mask = c.mask || []; for (let i = b.r; i < b.r + b.h; i++) c.mask[i] = op === 'mask'; if (!c.mask.some(Boolean)) delete c.mask; });
    else if (op === 'insert') s.columns.forEach(c => { if (c.values.length >= b.r) c.values.splice(b.r, 0, ...Array(b.h).fill(null)); if (c.mask) c.mask.splice(b.r, 0, ...Array(b.h).fill(false)); });
    else if (op === 'delete-rows') { s.columns.forEach(c => { c.values.splice(b.r, b.h); c.mask?.splice(b.r, b.h); }); this.cellSel = null; }
    if (op !== 'clear' || b.h * b.w > 1) this._log({ clear: 'Clear cells', mask: 'Mask', unmask: 'Unmask', insert: 'Insert rows', 'delete-rows': 'Delete rows' }[op], `${s.name}: rows ${b.r + 1}–${b.r + b.h}${op === 'insert' || op === 'delete-rows' ? '' : `, columns ${colLetter(b.c)}–${colLetter(b.c + b.w - 1)}`}`);
    this._changed({ sheet: true });
  },

  /** Fill the active column with start, start + step, … (as many rows as the sheet, or `count`). */
  _fillSeries() {
    const c = this.sheet.columns[this.activeCol]; if (!c) return;
    const start = num(this.$('[data-fill-start]')?.value) ?? 0, step = num(this.$('[data-fill-step]')?.value) ?? 1, count = num(this.$('[data-fill-n]')?.value) || this._rows(this.sheet) || 10;
    this._snap();
    c.values = Array.from({ length: count }, (_, i) => +(start + i * step).toPrecision(12));
    c.formula = '';
    this._changed({ sheet: true });
  },

  /** Sort every row of the sheet by the active column (text after numbers, blanks last). */
  _sortBy(dir) {
    const s = this.sheet, key = s.columns[this.activeCol]; if (!key) return;
    this._snap();
    const n = this._rows(s), idx = Array.from({ length: n }, (_, i) => i);
    const v = i => key.values[i];
    idx.sort((a, b) => {
      const x = v(a), y = v(b), bx = x === null || x === undefined || x === '', by = y === null || y === undefined || y === '';
      if (bx || by) return bx - by;
      if (typeof x === 'number' && typeof y === 'number') return dir * (x - y);
      if (typeof x === 'number') return -1; if (typeof y === 'number') return 1;
      return dir * String(x).localeCompare(String(y), undefined, { numeric: true });
    });
    s.columns.forEach(c => { const old = c.values, om = c.mask; c.values = idx.map(i => (old[i] === undefined ? null : old[i])); if (om) c.mask = idx.map(i => Boolean(om[i])); });
    this._log('Sort', `${s.name} by ${colLetter(this.activeCol)}${key.name ? ` (${key.name})` : ''}, ${dir > 0 ? 'ascending' : 'descending'}`);
    this._changed({ sheet: true });
  },

  _moveColumn(d) {
    const s = this.sheet, j = this.activeCol, k = j + d;
    if (!s.columns[j] || k < 0 || k >= s.columns.length) return;
    this._snap();
    const order = s.columns.map((_, i) => i); [order[j], order[k]] = [order[k], order[j]];
    this._reorderColumns(s, order);
    this.activeCol = k; this.selCols = new Set([k]);
    this._changed({ sheet: true });
  },

  /**
   * Put the sheet's columns in a new order (old indices; missing ones are deleted) and keep every plot pointing at
   * the same data: plots refer to columns by letter, and letters move with the columns.
   */
  _reorderColumns(s, order) {
    const map = new Map(order.map((old, i) => [colLetter(old), colLetter(i)]));
    s.columns = order.map(j => s.columns[j]);
    this.project.graphs.forEach(g => {
      g.figure.series = g.figure.series.filter(se => {
        if (se.sheet !== s.id) return true;
        const re = ref => (ref && letterIndex(ref) >= 0 ? map.get(ref.toUpperCase()) ?? null : ref);
        const y = re(se.y); if (y === null) return false;
        se.y = y; se.x = re(se.x) ?? ''; se.yerr = re(se.yerr) ?? ''; se.xerr = re(se.xerr) ?? ''; if (se.z) se.z = re(se.z) ?? '';
        ['yerrLo', 'colorBy', 'sizeBy'].forEach(k => { if (se[k]) se[k] = re(se[k]) ?? ''; });
        if (se.group) { const gc = re(se.group.col); if (!gc) return false; se.group = { ...se.group, col: gc }; }
        return true;
      });
    });
  },


  _deleteSheet(id) {
    if (this.project.sheets.length < 2) return;
    const s = this._sheetById(id);
    if (!confirm(`Delete the sheet “${s?.name}” and its plots?`)) return;
    this._snap();
    this.project.sheets = this.project.sheets.filter(x => x.id !== id);
    this.project.graphs.forEach(g => { g.figure.series = g.figure.series.filter(x => x.sheet !== id); });
    if (this.project.active === id) this.project.active = this.project.sheets[0].id;
    this._changed({ sheet: true });
  },


  _colName(sheet, ref) { const c = findColumn(sheet, ref); return c ? (c.name || ref) : ref; },


  /** Long-format data: replace the chosen plot by one plot per distinct value of a group column. */
  _splitByGroup(col) {
    const k = this.sel.kind === 'series' ? this.sel.index : null, se = this.fig.series[k];
    if (!se || !col) return showMessage('Choose the column that holds the groups.', 'info');
    if (se.group) return showMessage('This plot is already one group of a split.', 'info');
    const sheet = this._sheetById(se.sheet), G = findColumn(sheet, col); if (!G) return;
    const keys = [...new Set(G.values.map(groupKey).filter(v => v !== ''))];
    if (keys.length < 2) return showMessage('That column has fewer than two distinct values.', 'info');
    if (keys.length > 40) return showMessage(`That column has ${keys.length} distinct values: choose a column with at most 40 groups.`, 'info');
    this._snap();
    const pal = this._colours(), cp = this._catPalette(), made = keys.map((v, j) => ({ ...se, group: { col, value: v }, label: plainLabel(v), color: cp[v] || pal[(k + j) % pal.length], fillColor: '', edge: '' }));
    this.fig.series.splice(k, 1, ...made);
    this.sel = { kind: 'series', index: k };
    this._changed();
    this._log('Split by group', `${se.label || se.y} by ${G.name || col}: ${keys.join(', ')}`);
    showMessage(`Split into ${keys.length} plots by ${G.name || col}.`, 'info');
  },


  /** Statistics of the selected sheet columns; results go into a new sheet and the panel. */
  _stats(kind) {
    const s = this.sheet, cols = [...this.selCols].sort((a, b) => a - b).map(j => s.columns[j]).filter(c => c && !c.text && c.values.some(v => typeof v === 'number'));
    const name = (c, j) => c.name || colLetter(s.columns.indexOf(c)) || `${j + 1}`, need = (n, what) => { if (cols.length < n) { showMessage(`Select ${what} in the sheet (click the headers, Ctrl/Shift for more).`, 'info'); return true; } return false; };
    const g = v => (Number.isFinite(v) ? +v.toPrecision(6) : null);
    let sheetCols, html;
    try {
      if (kind === 'summary') {
        if (need(1, 'one or more numeric columns')) return;
        const keys = [['n', 'N'], ['missing', 'Missing'], ['mean', 'Mean'], ['sd', 'SD'], ['sem', 'SE of mean'], ['min', 'Min'], ['q1', 'Q1'], ['median', 'Median'], ['q3', 'Q3'], ['max', 'Max'], ['sum', 'Sum']], D = cols.map(c => describe(c.values));
        sheetCols = [{ ...newColumn('L', keys.map(k => k[1])), name: 'Statistic', text: true }, ...cols.map((c, j) => ({ ...newColumn('Y', D[j] && keys.map(k => g(D[j][k[0]]))), name: name(c, j), units: c.units || '' }))];
        html = `<table><tr><th></th>${cols.map((c, j) => `<th>${esc(name(c, j))}</th>`).join('')}</tr>${keys.map(k => `<tr><th>${k[1]}</th>${D.map(d => `<td>${g(d[k[0]]) ?? '—'}</td>`).join('')}</tr>`).join('')}</table>`;
      } else if (kind === 'ttest') {
        const one = this.an.tkind === 'one';
        if (need(one ? 1 : 2, one ? 'one numeric column' : 'two numeric columns')) return;
        const r = tTest(cols[0].values, one ? null : cols[1].values, { kind: this.an.tkind, mu: Number(this.an.mu) || 0 });
        const what = one ? `${name(cols[0], 0)} vs μ = ${Number(this.an.mu) || 0}` : `${name(cols[0], 0)} − ${name(cols[1], 1)}`;
        const rows = [['Test', { welch: 'Welch (unequal variances)', pooled: 'Student (equal variances)', paired: 'Paired', one: 'One sample' }[r.kind]], ['Compared', what], ['Difference', g(r.diff)], ['t', g(r.t)], ['Degrees of freedom', g(r.dof)], ['p (two-sided)', g(r.p)], ['95% CI low', g(r.ci[0])], ['95% CI high', g(r.ci[1])]];
        sheetCols = [{ ...newColumn('L', rows.map(q => q[0])), name: 'Quantity', text: true }, { ...newColumn('N', rows.map(q => q[1])), name: 'Value', text: true }];
        html = `<table>${rows.map(q => `<tr><th>${q[0]}</th><td>${esc(String(q[1] ?? '—'))}</td></tr>`).join('')}</table><p class="${r.p < 0.05 ? 'dp-warn' : 'dp-ok'}" style="padding:4px 6px">${r.p < 0.05 ? 'The difference is significant at the 5% level.' : 'No significant difference at the 5% level.'}</p>`;
      } else if (kind === 'anova') {
        if (need(2, 'two or more numeric columns (one per group)')) return;
        const r = anova(cols.map(c => c.values)), rows = [['Groups', cols.length], ['F', g(r.F)], ['df between', r.df1], ['df within', r.df2], ['p', g(r.p)], ['SS between', g(r.ssBetween)], ['SS within', g(r.ssWithin)]];
        sheetCols = [{ ...newColumn('L', rows.map(q => q[0])), name: 'Quantity', text: true }, { ...newColumn('Y', rows.map(q => q[1])), name: 'Value' }];
        html = `<table>${rows.map(q => `<tr><th>${q[0]}</th><td>${q[1] ?? '—'}</td></tr>`).join('')}</table><p class="${r.p < 0.05 ? 'dp-warn' : 'dp-ok'}" style="padding:4px 6px">${r.p < 0.05 ? 'At least one group mean differs (5% level).' : 'No significant difference between the group means (5% level).'}</p>`;
      } else {
        if (need(2, 'two or more numeric columns')) return;
        const m = correlationMatrix(cols.map(c => c.values)), nm = cols.map(name);
        sheetCols = [{ ...newColumn('L', [...nm, ...nm.map(x => `p: ${x}`)]), name: 'Pearson r', text: true }, ...cols.map((c, j) => ({ ...newColumn('Y', [...m.r.map(row => g(row[j])), ...m.p.map(row => g(row[j]))]), name: nm[j] }))];
        html = `<table><tr><th>r (p)</th>${nm.map(x => `<th>${esc(x)}</th>`).join('')}</tr>${nm.map((x, i) => `<tr><th>${esc(x)}</th>${nm.map((_, j) => `<td class="${i !== j && m.p[i][j] < 0.05 ? 'hi' : ''}">${i === j ? '1' : `${m.r[i][j].toFixed(3)}<small> (${g(m.p[i][j])})</small>`}</td>`).join('')}</tr>`).join('')}</table>`;
      }
    } catch (err) { return showMessage(err.message); }
    this._snap();
    const title = { summary: 'Statistics', ttest: 't-test', anova: 'ANOVA', corr: 'Correlation' }[kind];
    const ns = newSheet(`${title} ${s.name}`.slice(0, 40), sheetCols);
    this.project.sheets.push(ns);
    (this.project.reports = this.project.reports || []).push({ id: uid(), kind: 'stats', test: kind, time: new Date().toISOString(), sheet: s.name, columns: cols.map(name), html });
    this.lastStats = { title, html, from: s.name };
    this._changed({ sheet: true });
    this._log(title, `${cols.map(name).join(', ')} (sheet ${s.name})${kind === 'ttest' ? `, ${this.an.tkind}` : ''}`);
    showMessage(`${title}: results in the sheet “${ns.name}” (the data sheet stays open).`, 'info');
  },


  /** Long names of a sheet's columns, usable bare in formulas (dz2_occ) or quoted (`delG*N2H`). */
  _colNames(s) { return s.columns.map(c => c.name).filter(Boolean); },


  // ═══ rows and reshaping (filter, sort, group-by, pivot, melt, code labels) ═══
  /** Keep the rows that meet a condition (e.g. HER <= 2 and isin(metal_name, "Fe", "Co")): mask the others, or copy the kept rows to a new sheet. */
  _filterRows(mode) {
    const s = this.sheet, n = this._rows(s), cond = (this.tf.cond || '').trim();
    if (mode === 'unmask') { this._snap(); s.columns.forEach(c => { delete c.mask; }); this._log('Unmask all', s.name); return this._changed({ sheet: true }); }
    if (!cond) return showMessage('Type a condition, e.g. HER <= 2 or isin(metal_name, "Fe", "Co").', 'info');
    let f; try { f = compileFormula(cond, { names: this._colNames(s) }); } catch (err) { return showMessage(err.message); }
    const missing = f.refs.filter(r => !this._resolveRef(s, r)); if (missing.length) return showMessage(`No column ${missing.map(m => `“${m}”`).join(', ')} in this sheet.`);
    const get = name => this._resolveRef(s, name)?.values, keep = keepRows(n, i => f(get, i)), kept = keep.filter(Boolean).length;
    if (!kept) return showMessage(`No row meets “${cond}”.`, 'info');
    this._snap();
    if (mode === 'mask') {
      s.columns.forEach(c => { c.mask = Array.from({ length: n }, (_, i) => Boolean(c.mask?.[i]) || !keep[i]); if (!c.mask.some(Boolean)) delete c.mask; });
      this._log('Filter (mask)', `${s.name}: kept ${kept}/${n} rows where ${cond}`);
      showMessage(`${n - kept} rows masked (left out of plots and fits); ${kept} kept.`, 'info');
      return this._changed({ sheet: true });
    }
    const rows = keep.map((k, i) => (k ? i : -1)).filter(i => i >= 0);
    const ns = newSheet(`${s.name} (${cond})`.slice(0, 40), s.columns.map(c => ({ ...structuredClone({ ...c, values: [], mask: undefined }), values: rows.map(i => c.values[i] ?? null), formula: '' })));
    this.project.sheets.push(ns); this.project.active = ns.id;
    this._log('Filter (new sheet)', `${s.name} → ${ns.name}: ${kept}/${n} rows where ${cond}`);
    this._changed({ sheet: true });
  },


  /** Sort all rows by up to three columns; "custom" uses the column's category order (metals V Cr Mn …). */
  _sortRows() {
    const s = this.sheet, t = this.tf, keys = [[t.s0, t.d0], [t.s1, t.d1], [t.s2, t.d2]].filter(([c]) => c).map(([c, d]) => { const col = findColumn(s, c); return col && { col, letter: c, values: col.values, dir: d === 'desc' ? -1 : 1, order: d === 'custom' ? col.order || [] : null }; }).filter(Boolean);
    if (!keys.length) return showMessage('Choose at least one column to sort by.', 'info');
    if (keys.some(k => k.order && !k.order.length)) return showMessage('A “custom order” key needs a category order: set it in the column settings.', 'info');
    this._snap();
    const idx = sortIndex(this._rows(s), keys);
    s.columns.forEach(c => { const old = c.values, om = c.mask; c.values = idx.map(i => (old[i] === undefined ? null : old[i])); if (om) c.mask = idx.map(i => Boolean(om[i])); });
    // styles set on single points follow their rows
    const newPos = new Map(idx.map((i, pos) => [i, pos]));
    this.project.graphs.forEach(g => (g.figure?.series || []).forEach(se => { if (se.sheet !== s.id || !se.pointStyle) return; const out = {}; Object.entries(se.pointStyle).forEach(([r, st]) => { const np = newPos.get(Number(r)); if (np !== undefined) out[np] = st; }); se.pointStyle = out; }));
    this._log('Sort', `${s.name} by ${keys.map(k => `${k.col.name || k.letter} ${k.order ? 'custom order' : k.dir > 0 ? '↑' : '↓'}`).join(', ')}`);
    this._changed({ sheet: true });
  },


  /** Group by one or two columns and aggregate the selected columns into a new sheet. */
  _groupBy() {
    const s = this.sheet, t = this.tf, K = [t.g0, t.g1].filter(Boolean).map(c => ({ c, col: findColumn(s, c) })).filter(k => k.col);
    if (!K.length) return showMessage('Choose the column to group by.', 'info');
    const aggs = String(t.agg).split(',').map(x => x.trim()).filter(x => AGGREGATES[x] || x === 'share');
    if (!aggs.length) return showMessage('Tick at least one statistic.', 'info');
    const V = [...this.selCols].sort((a, b) => a - b).map(j => s.columns[j]).filter(c => c && !K.some(k => k.col === c) && c.values.some(v => typeof v === 'number'));
    const mask = s.columns.find(c => c.mask)?.mask || null;
    const cols = groupBy(K.map(k => ({ name: k.col.name || k.c, values: k.col.values, order: k.col.order })), V.map(c => ({ name: c.name || colLetter(s.columns.indexOf(c)), values: c.values })), aggs, { mask });
    this._snap();
    const ns = newSheet(`${s.name} by ${K.map(k => k.col.name || k.c).join(' × ')}`.slice(0, 40), cols.map((c, j) => ({ ...newColumn(j === 0 ? 'X' : j < K.length ? 'L' : / std$/.test(c.name) ? 'yEr' : 'Y', c.values), name: c.name, text: Boolean(c.text), order: j < K.length ? K[j].col.order : undefined, units: j >= K.length && !/ (count|share)$|^(n|share)$/.test(c.name) ? V.find(v => c.name.startsWith(`${v.name} `))?.units || '' : '' })));
    this.project.sheets.push(ns); this.project.active = ns.id;
    this._log('Group by', `${s.name}: ${K.map(k => k.col.name || k.c).join(', ')} → ${aggs.join(', ')} of ${V.map(c => c.name).join(', ') || 'rows'}${mask ? ' (masked rows left out)' : ''}`);
    this._changed({ sheet: true });
  },


  /** Pivot: rows × columns → matrix of an aggregate (for heat maps and grouped bars). */
  _pivot() {
    const s = this.sheet, t = this.tf, R = findColumn(s, t.pr), C = findColumn(s, t.pc), V = findColumn(s, t.pv);
    if (!R || !C || !V) return showMessage('Choose the row, column and value columns.', 'info');
    const mask = s.columns.find(c => c.mask)?.mask || null;
    const cols = pivot({ name: R.name || t.pr, values: R.values, order: R.order }, { name: C.name || t.pc, values: C.values, order: C.order }, { values: V.values }, t.pagg, { mask });
    this._snap();
    const ns = newSheet(`${V.name || t.pv} ${t.pagg}: ${R.name || t.pr} × ${C.name || t.pc}`.slice(0, 40), cols.map((c, j) => ({ ...newColumn(j === 0 ? 'X' : 'Y', c.values), name: c.name, text: Boolean(c.text), order: j === 0 ? R.order : undefined, units: j ? V.units || '' : '' })));
    this.project.sheets.push(ns); this.project.active = ns.id;
    this._log('Pivot', `${s.name}: ${t.pagg} of ${V.name || t.pv}, rows ${R.name || t.pr}, columns ${C.name || t.pc} → ${cols.length - 1} columns`);
    this._changed({ sheet: true });
  },


  /** Melt (wide → long): the selected columns become rows of variable / value; the others are kept as ids. */
  _melt() {
    const s = this.sheet, t = this.tf, sel = [...this.selCols].sort((a, b) => a - b);
    if (sel.length < 2) return showMessage('Select the columns to melt (e.g. pred_MLR … pred_Symbolic).', 'info');
    const vals = sel.map(j => ({ name: s.columns[j].name || colLetter(j), values: s.columns[j].values }));
    const ids = t.mkeep ? s.columns.map((c, j) => ({ c, j })).filter(x => !this.selCols.has(x.j)).map(x => ({ name: x.c.name || colLetter(x.j), values: x.c.values, text: x.c.text, role: x.c.role, order: x.c.order })) : [];
    const pre = commonPrefix(vals.map(v => v.name));
    const cols = melt(ids, vals, { varName: t.mvar || 'variable', valueName: t.mval || 'value', stripPrefix: pre });
    this._snap();
    const ns = newSheet(`${s.name} (long)`.slice(0, 40), cols.map((c, j) => ({ ...newColumn(j < ids.length ? (ids[j].role === 'X' ? 'X' : ids[j].role === 'L' ? 'L' : 'N') : j === ids.length ? 'L' : 'Y', c.values), name: c.name, text: Boolean(c.text), order: j < ids.length ? ids[j].order : undefined, units: j === cols.length - 1 ? s.columns[sel[0]].units || '' : '' })));
    this.project.sheets.push(ns); this.project.active = ns.id;
    this._log('Melt', `${s.name}: ${vals.map(v => v.name).join(', ')} → ${t.mvar} / ${t.mval}${pre ? ` (prefix “${pre}” removed)` : ''}, ${cols[0].values.length} rows`);
    this._changed({ sheet: true });
  },


  /** A text column of labels from a column of codes (1 → Co …), inserted to its right; plots keep their columns. */
  _codeLabels() {
    const s = this.sheet, j = this.activeCol, c = s.columns[j];
    if (!c) return showMessage('Click the column with the codes first.', 'info');
    const map = parseCodeMap(this.tf.codeText); if (!Object.keys(map).length) return showMessage('Write the map as 1=Co; 2=Cr …', 'info');
    this._snap();
    const order = ({ metal: ORDER_PRESETS.metals, type: ORDER_PRESETS.sites, doping: ORDER_PRESETS.doping, dimension: ORDER_PRESETS.dimension })[this.tf.codePreset]?.order;
    const col = { ...newColumn('L', applyCodes(c.values, map)), name: `${c.name || colLetter(j)} name`, text: true, order: order ? [...order] : Object.values(map) };
    const ord = s.columns.map((_, k) => k); s.columns.push(col); ord.splice(j + 1, 0, s.columns.length - 1);
    this._reorderColumns(s, ord);
    this.activeCol = j + 1; this.selCols = new Set([j + 1]);
    this._log('Code labels', `${s.name}: ${c.name || colLetter(j)} → ${col.name} (${Object.keys(map).length} codes)`);
    this._changed({ sheet: true });
  },


  /** A formula reference: A / "Energy" in this sheet, or Sheet2!B / "My sheet"!"Energy" in another one. */
  _resolveRef(sheet, ref) {
    const k = ref.lastIndexOf('!');
    if (k < 0) return findColumn(sheet, ref);
    const name = ref.slice(0, k).trim().toLowerCase(), other = this.project.sheets.find(x => x.name.trim().toLowerCase() === name);
    return other ? findColumn(other, ref.slice(k + 1)) : null;
  },


  /** Set column values from the formula of the active column. */
  _setValues() {
    const j = this.activeCol, s = this.sheet, col = s.columns[j];
    if (!col) return showMessage('Click a column header first.', 'info');
    const expr = this.$('[data-col-formula]')?.value || col.formula;
    let f; try { f = compileFormula(expr, { names: this._colNames(s) }); } catch (err) { return showMessage(err.message); }
    const missing = f.refs.filter(r => !this._resolveRef(s, r));
    if (missing.length) return showMessage(`No column ${missing.map(m => `“${m}”`).join(', ')}. Use a column letter (A, B …), a long name, or Sheet!A for another sheet.`);
    this._snap();
    const n = Math.max(this._rows(s), 1), get = name => this._resolveRef(s, name)?.values;
    col.values = Array.from({ length: n }, (_, i) => f(get, i));
    // a formula of texts (if(outlier, system, "")) makes a text column
    col.text = col.values.some(v => typeof v === 'string') && !col.values.some(v => typeof v === 'number');
    col.formula = expr;
    this._changed({ sheet: true });
    this._log('Set values', `${s.name}!${colLetter(j)} = ${expr}`);
    showMessage(`Column ${colLetter(j)} = ${expr}`, 'info');
  },
};
