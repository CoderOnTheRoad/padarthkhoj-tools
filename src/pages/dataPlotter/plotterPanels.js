// Data Plotter: panels (methods of DataPlotterPage, mixed into its prototype).
import { colLetter } from '../../lib/dataImport.js';
import { BAND_PRESETS } from '../../lib/plotBands.js';
import { EMPTY_CELL, JOURNAL_STYLES, LAYOUT_TYPES, PAGE_PRESETS, SERIES_TYPES, SYMBOLS, categoryShapes, pointStyleAt, textName, panelLetter, mirrorMode, richHtml, findColumn } from '../../lib/plotCore.js';
import { FIGURE_FONTS } from '../../lib/figureStyle.js';
import { paletteOptions } from '../../lib/figurePalettes.js';
import { recipeById } from '../../lib/plotRecipes.js';
import { AGGREGATES, CODE_PRESETS, ORDER_PRESETS } from '../../lib/dataTransform.js';
import { PALETTE_PRESETS, ROLES, esc, fmt, fmtCell, opts } from './shared.js';

export const panelsMethods = {

  _pData() {
    const s = this.sheet, c = s.columns[this.activeCol];
    const vals = c ? c.values.filter(v => typeof v === 'number') : [];
    const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    const sd = vals.length > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1)) : null;
    return this._sec('Sheet', `<label class="dp-f"><span>Name</span><input data-k="sheet.name" value="${esc(s.name)}"></label>
        <p class="dp-hint">${s.columns.length} columns × ${this._rows(s)} rows. Click column headers to select them (Shift/Ctrl for more), then press a plot button above.</p>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="add-col">+ Column</button><button type="button" class="btn btn-ghost" data-act="del-cols" ${this.selCols.size ? '' : 'disabled'}>Delete selected</button></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="export-csv">Data as CSV</button><button type="button" class="btn btn-ghost" data-act="export-xlsx">Data as Excel</button></div>`)
      + this._rowsSection()
      + this._fold('stats', 'Statistics', `<p class="dp-hint">Uses the selected columns (${this.selCols.size || 'none'} selected). Results go into a new sheet.</p>
        <div class="dp-sub">Model metrics (selected columns = predictions)</div>
        <div class="dp-row3"><label class="dp-f"><span>Actual</span><select data-k="tf.mAct">${this._colOptions(this.sheet, this.tf.mAct, 'choose…')}</select></label><label class="dp-f"><span>Per subset</span><select data-k="tf.mBy">${this._colOptions(this.sheet, this.tf.mBy, 'all rows')}</select></label><label class="dp-f"><span>Within ±</span><input type="number" step="any" min="0" data-k="tf.mTol" value="${this.tf.mTol}"></label></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="metrics" title="R², MAE, RMSE, Pearson, Spearman, residual mean and SD, max error, count within ±tolerance">Metrics</button></div>
        <div class="dp-sub">Tests</div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="st-summary">Summary</button><button type="button" class="btn btn-ghost" data-act="st-corr">Correlation</button><button type="button" class="btn btn-ghost" data-act="st-anova" title="One-way ANOVA: one column per group">ANOVA</button></div>
        <div class="dp-row2"><label class="dp-f"><span>t-test</span><select data-k="an.tkind">${opts({ welch: 'Two samples (Welch)', pooled: 'Two samples (equal var.)', paired: 'Paired', one: 'One sample' }, this.an.tkind)}</select></label>${this.an.tkind === 'one' ? `<label class="dp-f"><span>μ</span><input type="number" step="any" data-k="an.mu" value="${this.an.mu ?? 0}"></label>` : '<div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="st-ttest">Run</button></div>'}</div>
        ${this.an.tkind === 'one' ? '<div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="st-ttest">Run t-test</button></div>' : ''}
        ${this.lastStats ? `<div class="dp-fitres dp-stats"><div class="dp-sub">${esc(this.lastStats.title)} · ${esc(this.lastStats.from)}</div>${this.lastStats.html}</div>` : ''}`)
      + (this.cellSel ? (() => { const b = this._block(); return this._sec(`Cells ${colLetter(b.c)}${b.r + 1}${b.h * b.w > 1 ? `:${colLetter(b.c + b.w - 1)}${b.r + b.h}` : ''}`, `
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="cells-copy" title="Ctrl/⌘+C">Copy</button><button type="button" class="btn btn-ghost" data-act="cells-clear" title="Delete">Clear</button></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="rows-insert">Insert ${b.h} row${b.h === 1 ? '' : 's'} above</button><button type="button" class="btn btn-ghost" data-act="rows-delete">Delete ${b.h === 1 ? 'row' : `${b.h} rows`}</button></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="cells-mask" title="Leave these points out of the plots (they stay in the sheet)">Mask</button><button type="button" class="btn btn-ghost" data-act="cells-unmask">Unmask</button></div>
        <p class="dp-hint">Drag over cells to select a block (Shift-click or Shift+arrows extend it). Ctrl/⌘+V pastes from this cell on; Enter or F2 edits a cell.</p>`); })() : '')
      + (c ? this._sec(`Column ${colLetter(this.activeCol)}`, `
        <label class="dp-f"><span>Long name</span><input data-k="col.name" value="${esc(c.name)}" placeholder="e.g. E − E_{F}"></label>
        <label class="dp-f"><span>Units</span><input data-k="col.units" value="${esc(c.units)}" placeholder="e.g. eV"></label>
        <label class="dp-f"><span>Comment</span><input data-k="col.comment" value="${esc(c.comment)}"></label>
        <label class="dp-f"><span>Role</span><select data-k="col.role">${opts(ROLES, c.role)}</select></label>
        <label class="dp-f dp-col"><span>Set values</span><input data-col-formula value="${esc(c.formula)}" placeholder="col(B)*27.2114 · col(A) − mean(col(A)) · if(col(B)>0, col(B), 0)"></label>
        <p class="dp-hint">Columns by name (dz2_occ*dyz_down_occ^2) or in \`backticks\` (\`delG*N2H\`); col(Sheet2!B) from another sheet · mean, std, sum, median, count, min, max, robust_z, robust_z0 of a column · cumsum, diff, norm · residual(pred, actual), abs_error(pred, actual) · if, and, or, isin.</p>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="set-values">Calculate column</button></div>
        <p class="dp-hint">Use col(A) or col("name"), i for the row number, + − * / ^, sin, cos, exp, ln, log, sqrt, abs, and pi, kB (eV/K), Ha and Ry (eV).</p>
        <div class="dp-sub">Fill with a series</div>
        <div class="dp-row3"><label class="dp-f"><span>Start</span><input data-fill-start value="0"></label><label class="dp-f"><span>Step</span><input data-fill-step value="1"></label><label class="dp-f"><span>Rows</span><input data-fill-n placeholder="${this._rows(s) || 10}"></label></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="fill">Fill column</button></div>
        <div class="dp-sub">Order</div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="sort-asc" title="Sort every row by this column, smallest first">Sort ↑</button><button type="button" class="btn btn-ghost" data-act="sort-desc">Sort ↓</button><button type="button" class="btn btn-ghost" data-act="col-left" ${this.activeCol > 0 ? '' : 'disabled'} title="Move this column left (plots follow)">◀ Move</button><button type="button" class="btn btn-ghost" data-act="col-right" ${this.activeCol < s.columns.length - 1 ? '' : 'disabled'}>Move ▶</button></div>
        <div class="dp-sub">Categories</div>
        <label class="dp-f dp-col"><span title="Used by Sort (custom order), Group by, Pivot and Split by">Category order</span><input data-k="col.orderText" value="${esc((c.order || []).join(', '))}" placeholder="e.g. V, Cr, Mn, Fe, Co, Ni, Cu"></label>
        <div class="dp-row2"><label class="dp-f"><span>Preset</span><select data-k="col.orderPreset"><option value="">choose…</option>${Object.entries(ORDER_PRESETS).map(([k2, o]) => `<option value="${k2}">${esc(o.label)}</option>`).join('')}</select></label><div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="col-order-data" title="The distinct values of this column, sorted">From data</button></div></div>
        <div class="dp-row2"><label class="dp-f"><span>Codes → labels</span><select data-k="tf.codePreset">${opts({ ...Object.fromEntries(Object.entries(CODE_PRESETS).map(([k2, o]) => [k2, o.label])), custom: 'Your own' }, this.tf.codePreset)}</select></label><div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="code-labels" title="Adds a text column with the labels to the right">Add label column</button></div></div>
        <label class="dp-f dp-col"><span>Map</span><input data-k="tf.codeText" value="${esc(this.tf.codeText)}" placeholder="1=Co; 2=Cr; 3=Cu"></label>
        <div class="dp-sub">Display</div>
        <div class="dp-row2"><label class="dp-f"><span>Numbers</span><select data-k="col.format">${opts({ auto: 'As entered', fixed: 'Fixed decimals', sci: 'Scientific' }, c.format || 'auto')}</select></label><label class="dp-f"><span>Digits</span><input type="number" min="0" max="12" data-k="col.digits" value="${c.digits ?? 3}" ${!c.format || c.format === 'auto' ? 'disabled' : ''}></label></div>
        ${vals.length ? `<dl class="dp-stats"><dt>N</dt><dd>${vals.length}</dd><dt>Missing</dt><dd>${c.values.length - c.values.filter(v => v !== null && v !== '' && v !== undefined).length}</dd><dt>Mean</dt><dd>${fmt(+mean.toPrecision(6))}</dd><dt>SD</dt><dd>${sd === null ? '—' : fmt(+sd.toPrecision(5))}</dd><dt>Min</dt><dd>${fmt(Math.min(...vals))}</dd><dt>Max</dt><dd>${fmt(Math.max(...vals))}</dd></dl>` : ''}`)
        : this._sec('Column', '<p class="dp-hint">Click a column header to rename it, set its units and role, or calculate it from a formula.</p>'))
      + this._sec('Project', `<div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="new-project">New project</button></div><p class="dp-hint">Your work is kept in this browser automatically. Save a project file to keep it or move it to another computer.</p>`);
  },


  _rowsSection() {
    const s = this.sheet, t = this.tf, co = (cur, b = '—') => this._colOptions(s, cur, b), dirs = { asc: '↑', desc: '↓', custom: 'custom order' };
    const masked = s.columns.some(c => c.mask?.some(Boolean)), aggOn = new Set(String(t.agg).split(','));
    return this._fold('rows', 'Filter and sort rows', `<label class="dp-f dp-col"><span>Keep rows where</span><input data-k="tf.cond" value="${esc(t.cond)}" placeholder='HER <= 2 and isin(metal_name, "Fe", "Co")'></label>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="rows-filter-mask" title="Rows that fail the condition are masked: left out of plots, fits and statistics, but kept in the sheet">Mask the others</button><button type="button" class="btn btn-ghost" data-act="rows-filter-copy">Copy to a new sheet</button>${masked ? '<button type="button" class="btn btn-ghost" data-act="rows-unmask-all">Unmask all</button>' : ''}</div>
        <p class="dp-hint">Column names work as they are (put names with * or spaces in \`backticks\`); text in quotes; ==, !=, &lt;, &lt;=, and, or, isin(col, "a", "b").</p>
        <div class="dp-sub">Sort by</div>
        ${[0, 1, 2].map(k => `<div class="dp-row2"><label class="dp-f"><span>${k ? 'then' : 'Column'}</span><select data-k="tf.s${k}">${co(t[`s${k}`], k ? 'none' : 'choose…')}</select></label><label class="dp-f"><span>Order</span><select data-k="tf.d${k}">${opts(dirs, t[`d${k}`])}</select></label></div>`).join('')}
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="rows-sort">Sort rows</button></div>`)
      + this._fold('group', 'Group, pivot, melt', `<div class="dp-sub">Group by (aggregates the selected columns)</div>
        <div class="dp-row2"><label class="dp-f"><span>Group by</span><select data-k="tf.g0">${co(t.g0, 'choose…')}</select></label><label class="dp-f"><span>and</span><select data-k="tf.g1">${co(t.g1, 'none')}</select></label></div>
        <div class="dp-checks">${[...Object.keys(AGGREGATES), 'share'].map(a => `<label class="dp-check"><input type="checkbox" data-k="tf.agg:${a}" ${aggOn.has(a) ? 'checked' : ''}> ${a === 'share' ? 'share' : esc(AGGREGATES[a].label)}</label>`).join('')}</div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="group-by">Group to a new sheet</button></div>
        <div class="dp-sub">Pivot (rows × columns → matrix)</div>
        <div class="dp-row3"><label class="dp-f"><span>Rows</span><select data-k="tf.pr">${co(t.pr, 'choose…')}</select></label><label class="dp-f"><span>Columns</span><select data-k="tf.pc">${co(t.pc, 'choose…')}</select></label><label class="dp-f"><span>Values</span><select data-k="tf.pv">${co(t.pv, 'choose…')}</select></label></div>
        <div class="dp-row2"><label class="dp-f"><span>Aggregate</span><select data-k="tf.pagg">${opts(Object.fromEntries(Object.entries(AGGREGATES).map(([k2, a]) => [k2, a.label])), t.pagg)}</select></label><div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="pivot">Pivot</button></div></div>
        <div class="dp-sub">Melt (wide → long: the selected columns become rows)</div>
        <div class="dp-row2"><label class="dp-f"><span>Name column</span><input data-k="tf.mvar" value="${esc(t.mvar)}"></label><label class="dp-f"><span>Value column</span><input data-k="tf.mval" value="${esc(t.mval)}"></label></div>
        <label class="dp-check"><input type="checkbox" data-k="tf.mkeep" ${t.mkeep ? 'checked' : ''}> Keep the other columns (system, metal …)</label>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="melt">Melt to a new sheet</button></div>
        <p class="dp-hint">Masked rows are left out of groups and pivots. Categories follow each column's category order (Column settings), then the natural order.</p>`)
      + this._fold('formula', 'New sheet from formula', `<label class="dp-f dp-col"><span>z = f(x, y)</span><input data-k="tf.gexpr" value="${esc(this.tf.gexpr)}" placeholder="0.74*exp(0.58*x*y^2)"></label>
        <div class="dp-row3"><label class="dp-f"><span>x from</span><input type="number" step="any" data-k="tf.gx0" value="${this.tf.gx0}"></label><label class="dp-f"><span>to</span><input type="number" step="any" data-k="tf.gx1" value="${this.tf.gx1}"></label><label class="dp-f"><span>points</span><input type="number" min="2" max="1000" data-k="tf.gnx" value="${this.tf.gnx}"></label></div>
        <div class="dp-row3"><label class="dp-f"><span>y from</span><input type="number" step="any" data-k="tf.gy0" value="${this.tf.gy0}"></label><label class="dp-f"><span>to</span><input type="number" step="any" data-k="tf.gy1" value="${this.tf.gy1}"></label><label class="dp-f"><span>points</span><input type="number" min="2" max="1000" data-k="tf.gny" value="${this.tf.gny}"></label></div>
        <div class="dp-row2"><label class="dp-f"><span>Draw as</span><select data-k="tf.gtype">${opts({ contour: 'Contour map', heatmap: 'Heat map' }, this.tf.gtype)}</select></label><div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="grid-formula">Make the map</button></div></div>
        <p class="dp-hint">Makes a sheet of x, y, z and a new graph; add your data points to it as a scatter plot.</p>`, false);
  },


  _colOptions(sheet, cur, blank = '') { return `${blank !== null ? `<option value="" ${!cur ? 'selected' : ''}>${blank || '—'}</option>` : ''}${(sheet?.columns || []).map((c, j) => `<option value="${colLetter(j)}" ${colLetter(j) === cur ? 'selected' : ''}>${colLetter(j)}${c.name ? ` · ${richHtml(c.name, { plain: true })}` : ''}</option>`).join('')}`; },


  _pLayout() {
    const L = this.fig.layout, graphs = this.project.graphs.filter(g => !g.figure.layout);
    const order = [...L.cells, ...graphs.map(g => g.id).filter(id => !L.cells.includes(id))];
    return this._sec('Layout', `<label class="dp-f"><span>Arrange</span><select data-k="lay.type">${opts(LAYOUT_TYPES, L.type)}</select></label>
        ${L.type === 'grid' ? `<label class="dp-f"><span>Rows</span><input type="number" min="1" max="6" data-k="lay.rows" value="${L.rows}"></label>` : ''}
        <div class="dp-sub">Graphs in this layout${L.type === 'inset' ? ' (the first is the main plot, the second the inset)' : ''}</div>
        <ul class="dp-serlist">${order.map(id => { if (String(id).startsWith(EMPTY_CELL)) { const k = L.cells.indexOf(id); return `<li class="on"><span style="grid-column:1/3">${L.labels && L.type !== 'inset' ? `<b>${esc(panelLetter(k, L.labelStyle))}</b> ` : ''}<i>Empty cell</i></span><button type="button" class="dp-x" data-act="lay-empty-del" data-k="${esc(id)}" aria-label="Remove">×</button>${k > 0 ? `<button type="button" class="dp-x" data-lay-up="${esc(id)}" title="Move up" aria-label="Move up">↑</button>` : '<span></span>'}</li>`; } const g = graphs.find(x => x.id === id); if (!g) return ''; const on = L.cells.includes(id), k = L.cells.indexOf(id); return `<li class="${on ? 'on' : ''}"><label class="dp-check" style="grid-column:1/3"><input type="checkbox" data-lay-cell="${id}" ${on ? 'checked' : ''}> ${on && L.labels && L.type !== 'inset' ? `<b>${esc(panelLetter(k, L.labelStyle))}</b> ` : ''}${esc(g.name)}</label><small>${g.figure.series.length} plot${g.figure.series.length === 1 ? '' : 's'}</small>${on && k > 0 ? `<button type="button" class="dp-x" data-lay-up="${id}" title="Move up" aria-label="Move up">↑</button>` : '<span></span>'}</li>`; }).join('')}</ul>
        ${L.type !== 'inset' ? `<div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="lay-empty" title="Leave a cell of the grid blank">+ Empty cell</button></div>` : ''}
        ${L.type === 'grid' || L.type === 'row' ? `<div class="dp-sub">Grid</div>
        <div class="dp-row2"><label class="dp-f"><span title="Relative column widths, e.g. 1, 2, 1.3">Width ratios</span><input data-k="lay.wr" value="${esc(L.wr || '')}" placeholder="1, 1, 1"></label>${L.type === 'grid' ? `<label class="dp-f"><span>Height ratios</span><input data-k="lay.hr" value="${esc(L.hr || '')}" placeholder="1, 1"></label>` : '<span></span>'}</div>
        <div class="dp-row2"><label class="dp-f"><span title="Extra gap between columns, as a fraction of a cell">Column gap</span><input type="number" step="0.02" min="0" max="1" data-k="lay.wspace" value="${L.wspace ?? 0}"></label>${L.type === 'grid' ? `<label class="dp-f"><span>Row gap</span><input type="number" step="0.02" min="0" max="1" data-k="lay.hspace" value="${L.hspace ?? 0}"></label>` : '<span></span>'}</div>
        <div class="dp-row2"><label class="dp-f"><span title="Same x range; inner x labels hidden">Share x</span><select data-k="lay.shareX">${opts({ none: 'No', col: 'Per column', all: 'All panels' }, L.shareX || 'none')}</select></label><label class="dp-f"><span title="Same y range; inner y labels hidden">Share y</span><select data-k="lay.shareY">${opts({ none: 'No', row: 'Per row', all: 'All panels' }, L.shareY || 'none')}</select></label></div>` : ''}
        ${L.type !== 'inset' ? `<div class="dp-sub">Whole figure</div>
        <label class="dp-f dp-col"><span>Figure title</span><input data-k="lay.suptitle" data-live value="${esc(L.suptitle || '')}" placeholder="(D1) Descriptor map\nη = 0.74·exp(0.58·n(dz²)·n(dyz↓)²)"></label>
        <div class="dp-row2"><label class="dp-f"><span>Title align</span><select data-k="lay.supAlign">${opts({ center: 'Centred', left: 'Left' }, L.supAlign || 'center')}</select></label><label class="dp-f"><span>Title size</span><input type="number" step="0.5" min="4" data-k="lay.supSize" value="${L.supSize ?? ''}" placeholder="auto"></label></div>
        <div class="dp-row2"><label class="dp-f"><span title="One legend for all panels; the panels' own legends are hidden">Shared legend</span><select data-k="lay.legend">${opts({ off: 'Off (each panel)', below: 'Below the panels', right: 'Right of the panels' }, L.legend || 'off')}</select></label><label class="dp-f"><span>Columns</span><input type="number" min="1" max="12" data-k="lay.legendCols" value="${L.legendCols ?? 4}"></label></div>
        <label class="dp-check"><input type="checkbox" data-k="lay.colorbar" ${L.colorbar ? 'checked' : ''}> One colour bar for all maps (the same z range in every panel)</label>
        <p class="dp-hint">Use \\n in the title for a second line.</p>` : ''}
        ${L.type !== 'inset' ? `<div class="dp-row2"><label class="dp-check"><input type="checkbox" data-k="lay.labels" ${L.labels ? 'checked' : ''}> Panel letters</label><label class="dp-f"><span>Style</span><select data-k="lay.labelStyle">${opts({ '(a)': '(a)', 'a)': 'a)', a: 'a', '(A)': '(A)', A: 'A' }, L.labelStyle)}</select></label></div>` : `
        <div class="dp-row2"><label class="dp-f"><span>Inset left</span><input type="number" step="0.02" min="0" max="1" data-k="lay.insetX" value="${L.inset.x}"></label><label class="dp-f"><span>Inset top</span><input type="number" step="0.02" min="0" max="1" data-k="lay.insetY" value="${L.inset.y}"></label></div>
        <div class="dp-row2"><label class="dp-f"><span>Width</span><input type="number" step="0.02" min="0.1" max="1" data-k="lay.insetW" value="${L.inset.w}"></label><label class="dp-f"><span>Height</span><input type="number" step="0.02" min="0.1" max="1" data-k="lay.insetH" value="${L.inset.h}"></label></div>
        <label class="dp-check"><input type="checkbox" data-k="lay.insetLegend" ${L.insetLegend ? 'checked' : ''}> Legend in the inset</label>`}
        <p class="dp-hint">Each panel is a normal graph: edit it in its own tab (or double-click it here). Stacked panels share one x axis; plot areas are lined up automatically. Set the page size under Page.</p>`);
  },


  /** "Shape by category": a text column, then the shape of each of its categories. */
  _shapeByHtml(s, sheet) {
    const col = findColumn(sheet, s.shapeBy), sh = col ? categoryShapes(s, col) : [];
    const sym = v => opts(Object.fromEntries(Object.entries(SYMBOLS).filter(([k]) => k !== 'none')), v);
    return `<label class="dp-f"><span title="Each category of a text column gets its own symbol, with one legend entry per category">Shape by category</span><select data-k="ser.shapeBy">${this._colOptions(sheet, s.shapeBy, 'none')}</select></label>
      ${sh.length ? `<div class="dp-shapes">${sh.slice(0, 40).map((q, i) => `<label class="dp-f"><span>${esc(q.value || '(empty)')}</span><select data-shp="${i}">${sym(q.symbol)}</select></label>`).join('')}</div>${sh.length > 40 ? `<p class="dp-hint">First 40 of ${sh.length} categories; the others take shapes in order.</p>` : ''}` : ''}`;
  },


  /** The point clicked on the graph: its own colour, size and shape (saved with the plot, by row). */
  _pointHtml(s) {
    const r = this.sel.row, p = pointStyleAt(s, r) || {}, n = Object.keys(s.pointStyle || {}).filter(k => pointStyleAt(s, k)).length;
    const sheet = this._sheetById(s.sheet), X = findColumn(sheet, s.x), Y = findColumn(sheet, s.y), v = c => (c ? fmtCell(c.values[r], c) : '');
    return this._sec(`Point: row ${r + 1}`, `<p class="dp-hint">${esc(X ? `${X.name || s.x} = ${v(X)}, ` : '')}${esc(Y ? `${Y.name || s.y} = ${v(Y)}` : '')}. Empty = as the plot.</p>
      <div class="dp-row3"><label class="dp-f"><span>Fill colour</span><input type="color" data-pt="color" value="${esc(p.color || s.fillColor || s.color || '#1f77b4')}"></label>
      <label class="dp-f"><span>Size</span><input type="number" min="0.5" max="40" step="0.5" data-pt="size" value="${p.size ?? ''}" placeholder="${s.size || 4}"></label>
      <label class="dp-f"><span>Shape</span><select data-pt="symbol"><option value="">As the plot</option>${opts(SYMBOLS, p.symbol || '')}</select></label></div>
      <div class="dp-row2"><label class="dp-f"><span>Edge colour</span><input type="color" data-pt="edge" value="${esc(p.edge || s.edge || s.color || '#1f77b4')}"></label>
      <label class="dp-f"><span title="0 = no outline; empty = as the plot">Edge width (pt)</span><input type="number" min="0" max="10" step="0.1" data-pt="edgeWidth" value="${p.edgeWidth ?? ''}" placeholder="${s.edgeWidth ?? 'auto'}"></label></div>
      <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="pt-reset" ${pointStyleAt(s, r) ? '' : 'disabled'}>Reset this point</button><button type="button" class="btn btn-ghost" data-act="pt-clear" ${n ? '' : 'disabled'}>Reset all ${n || ''} styled points</button></div>`);
  },


  _pPlot() { return this._recipeSec() + this._pPlotBody(); },

  /** For graphs a recipe made: rebuild them from the (changed) data, or reopen the recipe with its settings. */
  _recipeSec() {
    const sp = this.graph.recipeSpec, r = sp && recipeById(sp.id);
    if (!r || !r.roles.length) return '';
    const n = this.project.graphs.filter(g => g.recipeSpec?.group === sp.group).length;
    return this._sec('Recipe', `<p class="dp-hint">Made by ${esc(r.id)} · ${esc(r.name)} (${n} graph${n === 1 ? '' : 's'}) from ${sp.sheets.filter(Boolean).map(x => `“${esc(this._sheetById(x.id)?.name || x.name)}”`).join(' and ')}.</p>
      <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="recipe-rebuild" title="Make the graphs again from the current data (your later changes to them are replaced)">Rebuild from the data</button><button type="button" class="btn btn-ghost" data-act="recipe-save" title="Keep this recipe with your changes to its graphs, to make again from other columns">Save as recipe…</button><button type="button" class="btn btn-ghost" data-act="recipe-open" title="Open the Recipes window with this recipe's columns and options (to change them, save a preset, or make a new copy)">Open in Recipes…</button></div>`);
  },

  _pPlotBody() {
    if (this.fig.layout) return this._pLayout();
    if (this.fig.canvas) return this._pSchematic();
    const S = this.fig.series, k = this.sel.kind === 'series' ? this.sel.index : null, s = S[k];
    const list = S.length ? `<ul class="dp-serlist">${S.map((x, i) => `<li class="${i === k ? 'on' : ''}" data-ser="${i}"><i style="background:${esc(x.color)}"></i><span>${richHtml(x.label || `${x.y}`)}</span><small>${esc(SERIES_TYPES[x.type])}</small><button type="button" class="dp-x" data-act="ser-del" data-k="${i}" title="Remove this plot" aria-label="Remove">×</button></li>`).join('')}</ul>` : '<p class="dp-hint">Nothing plotted yet. Select Y columns in the sheet and press Line, Scatter, Column … in the toolbar.</p>';
    const sheet = s ? this._sheetById(s.sheet) : null;
    return this._sec('Plots', `${list}${S.length ? `<div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="ser-up" ${k ? '' : 'disabled'}>Up</button><button type="button" class="btn btn-ghost" data-act="ser-down" ${k !== null && k < S.length - 1 ? '' : 'disabled'}>Down</button><button type="button" class="btn btn-ghost" data-act="ser-clear">Remove all</button></div>` : ''}`)
      + (S.some(x => x.type === 'column' || x.type === 'barh') ? this._sec('Bars', `<div class="dp-row2"><label class="dp-f"><span>Several bars</span><select data-k="fig.barMode">${opts({ group: 'Side by side', stack: 'Stacked', stack100: 'Stacked to 100 %' }, this.fig.barMode || 'group')}</select></label><label class="dp-f"><span title="Fraction of the category spacing">Bar width</span><input type="number" step="0.05" min="0.1" max="1" data-k="fig.barWidth" value="${this.fig.barWidth ?? 0.8}"></label></div>
        ${this.fig.barMode === 'stack100' ? `<label class="dp-f"><span title="Inside labels only for shares above this">Smallest labelled share</span><input type="number" step="0.01" min="0" max="1" data-k="fig.labelMinShare" value="${this.fig.labelMinShare ?? 0.12}"></label>` : ''}`) : '')
      + (s && this.sel.row !== undefined ? this._pointHtml(s) : '')
      + (s ? this._sec(`Plot ${k + 1}`, `
        <label class="dp-f"><span>Legend</span><input data-k="ser.label" value="${esc(s.label)}" placeholder="e.g. Pt(111) d"></label>
        <label class="dp-f"><span>Type</span><select data-k="ser.type">${opts(SERIES_TYPES, s.type)}</select></label>
        <div class="dp-row2"><label class="dp-f"><span>Colour</span><input type="color" data-k="ser.color" value="${esc(s.color)}"></label><label class="dp-f"><span>Width</span><input type="number" step="0.1" min="0.1" data-k="ser.width" value="${s.width ?? ''}" placeholder="${(this.fig.lineWidth * 1.2).toFixed(1)}"></label></div>
        ${s.type !== 'scatter' && s.type !== 'column' ? `<label class="dp-f"><span>Line</span><select data-k="ser.dash">${opts({ solid: 'Solid', dash: 'Dash', dot: 'Dot', dashdot: 'Dash-dot' }, s.dash)}</select></label>` : ''}
        ${['scatter', 'linesym', 'stem', 'dotrow', 'strip'].includes(s.type) ? `<div class="dp-row2"><label class="dp-f"><span>Symbol</span><select data-k="ser.symbol">${opts(SYMBOLS, s.symbol)}</select></label><label class="dp-f"><span>Size</span><input type="number" step="0.5" min="1" data-k="ser.size" value="${s.size}"></label></div><label class="dp-check"><input type="checkbox" data-k="ser.fill" ${s.fill ? 'checked' : ''}> Filled symbols</label>
        <div class="dp-row2"><label class="dp-f"><span>Symbol fill</span><input type="color" data-k="ser.fillColor" value="${esc(s.fillColor || s.color)}"></label><label class="dp-f"><span>Symbol edge</span><input type="color" data-k="ser.edge" value="${esc(s.edge || s.color)}"></label></div>
        <label class="dp-f"><span title="Thickness of the symbol outline in points; 0 = no outline, empty = automatic (0.8 × line width)">Symbol edge width (pt)</span><input type="number" step="0.1" min="0" max="10" data-k="ser.edgeWidth" value="${s.edgeWidth ?? ''}" placeholder="auto"></label>
        ${s.fillColor || s.edge ? '<div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="sym-reset">Symbol colours = line colour</button></div>' : ''}` : ''}
        <div class="dp-sub">Data</div>
        <label class="dp-f"><span>Sheet</span><select data-k="ser.sheet">${this.project.sheets.map(x => `<option value="${x.id}" ${x.id === s.sheet ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <div class="dp-row2"><label class="dp-f"><span>X</span><select data-k="ser.x">${this._colOptions(sheet, s.x, 'row number')}</select></label><label class="dp-f"><span>Y</span><select data-k="ser.y">${this._colOptions(sheet, s.y, null)}</select></label></div>
        ${s.type === 'hist' ? `<div class="dp-row2"><label class="dp-f"><span>Bins</span><input type="number" min="1" max="200" data-k="ser.bins" value="${s.bins ?? ''}" placeholder="auto"></label><label class="dp-check" style="align-self:end"><input type="checkbox" data-k="ser.density" ${s.density ? 'checked' : ''}> Density (area = 1)</label></div>` : ''}
        ${s.type === 'box' ? `<label class="dp-check"><input type="checkbox" data-k="ser.showMean" ${s.showMean !== false ? 'checked' : ''}> Show the mean (□)</label>` : ''}
        ${s.type === 'strip' ? `<div class="dp-row3"><label class="dp-f"><span title="Spread of the points, in category widths">Jitter</span><input type="number" step="0.05" min="0" max="1" data-k="ser.jitter" value="${s.jitter ?? 0.5}"></label><label class="dp-f"><span title="Fixed random seed: the same picture every time">Seed</span><input type="number" step="1" data-k="ser.seed" value="${s.seed ?? 42}"></label><label class="dp-check" style="align-self:end"><input type="checkbox" data-k="ser.showMean" ${s.showMean ? 'checked' : ''}> Mean bar</label></div><p class="dp-hint">Put a box plot of the same column under it for box + strip.</p>` : ''}
        ${s.type === 'stem' ? `<label class="dp-f"><span>Base</span><input type="number" step="any" data-k="ser.base" value="${s.base ?? 0}"></label>` : ''}
        ${s.type === 'dotrow' ? `<label class="dp-f"><span title="Shift within the row; empty = automatic (−0.24 … +0.24 for several plots)">Offset in row</span><input type="number" step="0.02" data-k="ser.rowOffset" value="${s.rowOffset ?? ''}" placeholder="auto"></label>` : ''}
        ${s.type === 'column' || s.type === 'barh' ? `<div class="dp-row2"><label class="dp-f"><span>Value labels</span><select data-k="ser.valueLabels">${opts({ off: 'None', top: s.type === 'barh' ? 'At the end' : 'On top', inside: 'Inside' }, s.valueLabels || 'off')}</select></label><label class="dp-f"><span>Decimals</span><input type="number" min="0" max="8" data-k="ser.labelDigits" value="${s.labelDigits ?? 2}"></label></div>
          <label class="dp-f"><span title="Use the text of a column as labels (e.g. 11/16)">Labels from</span><select data-k="ser.labelCol">${this._colOptions(sheet, s.labelCol, 'the values')}</select></label>` : ''}
        ${s.type === 'area' ? `<label class="dp-f"><span title="Fill between this curve and another column">Fill to</span><select data-k="ser.fillTo">${this._colOptions(sheet, s.fillTo, 'zero')}</select></label>` : ''}
        ${['scatter', 'linesym', 'column', 'barh', 'dotrow', 'stem'].includes(s.type) ? `<div class="dp-row2"><label class="dp-f"><span title="Each point or bar takes the colour of its category (Page → Category colours)">Colour by category</span><select data-k="ser.colorByCat">${this._colOptions(sheet, s.colorByCat, 'none')}</select></label><label class="dp-f"><span title="Text next to points; only rows with text (e.g. outlier names)">Point labels</span><select data-k="ser.pointLabels">${this._colOptions(sheet, s.pointLabels, 'none')}</select></label></div>${s.pointLabels ? `<label class="dp-check"><input type="checkbox" data-k="fig.labelRepel" ${this.fig.labelRepel !== false ? 'checked' : ''}> Keep point labels apart (moves a label to a free side of its point)</label>` : ''}` : ''}
        ${['scatter', 'linesym', 'dotrow', 'stem'].includes(s.type) ? this._shapeByHtml(s, sheet) : ''}
        <label class="dp-f"><span title="Shown with the x, y values under the mouse (not exported)">Hover label</span><select data-k="ser.tipCol">${this._colOptions(sheet, s.tipCol, 'none')}</select></label>
        <div class="dp-row2"><label class="dp-f"><span title="Alternating shaded spans per group along x, with the names above the plot">Shade groups by</span><select data-k="ser.spansBy">${this._colOptions(sheet, s.spansBy, 'none')}</select></label><label class="dp-f"><span title="A star at the mean of each group, with its name">Group means by</span><select data-k="ser.meansBy">${this._colOptions(sheet, s.meansBy, 'none')}</select></label></div>
        ${s.spansBy ? this._spanControls(s) : ''}
        ${['heatmap', 'contour', 'contourf'].includes(s.type) ? `<label class="dp-f"><span>Z</span><select data-k="ser.z">${this._colOptions(sheet, s.z, null)}</select></label>
          ${s.type !== 'heatmap' ? `<div class="dp-row2"><label class="dp-f"><span title="0.8, 1, 1.25 or 0.7:2.6:20 (20 bands)">Levels</span><input data-k="ser.levelList" value="${esc(s.levelList || '')}" placeholder="auto"></label><label class="dp-f"><span>or count</span><input type="number" min="2" max="40" data-k="ser.levels" value="${s.levels ?? (s.type === 'contourf' ? 10 : 8)}"></label></div>` : `<div class="dp-row3"><label class="dp-check"><input type="checkbox" data-k="ser.cellLabels" ${s.cellLabels ? 'checked' : ''}> Cell values</label><label class="dp-f"><span>Format</span><select data-k="ser.cellFormat">${opts({ fixed: '0.00', signed: '+0.00', pct100: '0 %' }, s.cellFormat || 'fixed')}</select></label><label class="dp-f"><span>Decimals</span><input type="number" min="0" max="6" data-k="ser.cellDigits" value="${s.cellDigits ?? 2}"></label></div><label class="dp-check"><input type="checkbox" data-k="ser.cellGrid" ${s.cellGrid ? 'checked' : ''}> White lines between cells</label>`}
          <div class="dp-sub">Contour lines</div>
          <div class="dp-row2"><label class="dp-f"><span title="Lines at these values, e.g. 0.8, 1.0, 1.25">Line levels</span><input data-k="ser.lineLevels" value="${esc(s.lineLevels || '')}" placeholder="${s.type === 'contour' ? 'auto' : 'none'}"></label><label class="dp-f"><span>Colour</span><input type="color" data-k="ser.lineColor" value="${esc(s.lineColor || '#000000')}"></label></div>
          <div class="dp-row2"><label class="dp-check"><input type="checkbox" data-k="ser.lineLabels" ${s.lineLabels ? 'checked' : ''}> Labels on the lines</label><label class="dp-f"><span>Label text</span><input data-k="ser.lineFmt" value="${esc(s.lineFmt || '{v}')}" placeholder="{v} eV"></label></div>` : ''}
        <div class="dp-row2"><label class="dp-f"><span>${s.yerrLo ? 'Y error +' : 'Y error'}</span><select data-k="ser.yerr">${this._colOptions(sheet, s.yerr)}</select></label><label class="dp-f"><span title="Leave empty for symmetric errors">Y error −</span><select data-k="ser.yerrLo">${this._colOptions(sheet, s.yerrLo, 'same as +')}</select></label></div>
        <div class="dp-row2"><label class="dp-f"><span>X error</span><select data-k="ser.xerr">${this._colOptions(sheet, s.xerr)}</select></label><label class="dp-f"><span>Y errors as</span><select data-k="ser.errStyle">${opts({ bars: 'Bars', band: 'Shaded band' }, s.errStyle || 'bars')}</select></label></div>
        ${s.type === 'scatter' || s.type === 'linesym' ? `<div class="dp-row2"><label class="dp-f"><span title="Colour each point by a column (colour map)">Colour by</span><select data-k="ser.colorBy">${this._colOptions(sheet, s.colorBy)}</select></label><label class="dp-f"><span title="Bubble plot: point area grows with the value">Size by</span><select data-k="ser.sizeBy">${this._colOptions(sheet, s.sizeBy)}</select></label></div>` : ''}
        ${s.group ? `<p class="dp-hint">Rows where ${esc(this._colName(sheet, s.group.col))} = “${esc(s.group.value)}”.</p>` : `<div class="dp-row2"><label class="dp-f"><span title="Long-format data: one plot per distinct value of a column">Split by</span><select data-groupcol>${this._colOptions(sheet, '', 'choose a column')}</select></label><div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="ser-group">Split</button></div></div>`}
        <div class="dp-row2"><label class="dp-f"><span>Y axis</span><select data-k="ser.axis">${opts({ y: 'Left', y2: 'Right (Y2)' }, s.axis)}</select></label><label class="dp-f"><span>Offset</span><input type="number" step="any" data-k="ser.offset" value="${s.offset || 0}" title="Shift this curve up (stacked spectra)"></label></div>
        <label class="dp-check"><input type="checkbox" data-k="ser.visible" ${s.visible !== false ? 'checked' : ''}> Show</label>`) : '')
      + this._sec('Graph', `<label class="dp-check"><input type="checkbox" data-k="fig.polar" ${this.fig.polar ? 'checked' : ''}> Polar (x = angle in degrees, y = radius)</label>
        <label class="dp-check"><input type="checkbox" data-k="wf.on" ${this.fig.waterfall?.on ? 'checked' : ''}> Waterfall: stack the curves</label>
        ${this.fig.waterfall?.on ? `<div class="dp-row2"><label class="dp-f"><span>Step up</span><input type="number" step="any" data-k="wf.dy" value="${this.fig.waterfall.dy ?? ''}" placeholder="auto"></label><label class="dp-f"><span>Step right</span><input type="number" step="any" data-k="wf.dx" value="${this.fig.waterfall.dx ?? ''}" placeholder="0"></label></div>` : ''}
        ${S.some(x => ['heatmap', 'contour', 'contourf'].includes(x.type) || x.colorBy) ? `<div class="dp-row2"><label class="dp-f"><span>Colour map</span><select data-k="fig.colormap">${opts({ viridis: 'Viridis', magma: 'Magma', Blues: 'Blues', RdBu_r: 'Red–blue (diverging)', coolwarm: 'Cool–warm', grey: 'Grey' }, this.fig.colormap || 'viridis')}</select></label><label class="dp-f"><span>Colour bar title</span><input data-k="fig.zLabel" data-live value="${esc(this.fig.zLabel || '')}"></label></div>
        <div class="dp-row3"><label class="dp-f"><span title="Lowest colour (vmin)">Colour from</span><input type="number" step="any" data-k="fig.zMin" value="${this.fig.zMin ?? ''}" placeholder="auto"></label><label class="dp-f"><span title="Highest colour (vmax, a cap)">to</span><input type="number" step="any" data-k="fig.zMax" value="${this.fig.zMax ?? ''}" placeholder="auto"></label><label class="dp-check" style="align-self:end" title="±max: zero in the middle (signed errors, correlations)"><input type="checkbox" data-k="fig.zSym" ${this.fig.zSym ? 'checked' : ''}> Symmetric</label></div>` : ''}`);
  },


  /** Group shading: the same band styles as the Free Energy plotter (plotBands). */
  _spanControls(s) {
    const pct = v => Math.round((v ?? 1) * 100);
    return `<div class="dp-sub">Group shading</div>
        <div class="dp-row2"><label class="dp-f"><span>Preset</span><select data-k="ser.spanPreset"><option value="">choose…</option>${Object.entries(BAND_PRESETS).map(([k, b]) => `<option value="${k}">${esc(b.label)}</option>`).join('')}</select></label><label class="dp-f"><span title="Alternate: A, B, A …; All: every group A; Category: each group its category colour (Page → Colours)">Colours</span><select data-k="ser.spanMode">${opts({ alternate: 'Alternate A / B', all: 'All A', category: 'By category' }, s.spanMode || 'alternate')}</select></label></div>
        <div class="dp-row3"><label class="dp-f"><span>A</span><input type="color" data-k="ser.spanColor" value="${esc(s.spanColor || '#eeeeec')}"></label><label class="dp-f"><span title="Empty = no band on every second group">B</span><input data-k="ser.spanColor2" value="${esc(s.spanColor2 || '')}" placeholder="none"></label><label class="dp-f"><span>Opacity</span><input type="number" step="0.05" min="0" max="1" data-k="ser.spanAlpha" value="${s.spanAlpha ?? 1}"></label></div>
        <div class="dp-row3"><label class="dp-f"><span>Fill</span><select data-k="ser.spanFill">${opts({ solid: 'Solid', gradient: 'Gradient' }, s.spanFill || 'solid')}</select></label><label class="dp-f"><span title="Where the gradient is strong">Strong at</span><select data-k="ser.spanDir">${opts({ up: 'Bottom / left', down: 'Top / right' }, s.spanDir || 'up')}</select></label><label class="dp-f"><span title="How far the gradient reaches before it is gone">Reach %</span><input type="number" step="5" min="5" max="100" data-k="ser.spanReach" value="${s.spanReach ?? 100}"></label></div>
        <div class="dp-row3"><label class="dp-f"><span title="Share of each group's span that is shaded">Width %</span><input type="number" step="5" min="10" max="100" data-k="ser.spanWidthPct" value="${pct(s.spanWidth)}"></label><label class="dp-f"><span>Bands</span><select data-k="ser.spanAxis">${opts({ x: 'Vertical (along x)', y: 'Horizontal (along y)' }, s.spanAxis || 'x')}</select></label><label class="dp-check" style="align-self:end"><input type="checkbox" data-k="ser.spanLabels" ${s.spanLabels !== false ? 'checked' : ''}> Names</label></div>
        <label class="dp-f dp-col"><span title="Per group: a colour, or hide">Per group</span><input data-k="ser.spanBands" value="${esc(s.spanBands || '')}" placeholder="Fe=#eda100; Cu=hide"></label>`;
  },


  _pAxes() {
    if (this.fig.canvas) return this._sec('Axes', '<p class="dp-hint">A schematic has no axes: use the Plot tab to edit its shapes.</p>');
    if (this.fig.layout) return this._sec('Axes', '<p class="dp-hint">This is a layout: edit the axes of each panel in its own graph tab (double-click a panel to open it).</p>');
    const a = this.fig[this.axisTab], isY2 = this.axisTab === 'y2';
    return `<div class="dp-seg" role="tablist">${[['x', 'X axis'], ['y', 'Y axis'], ['y2', 'Y2 (right)']].map(([k, l]) => `<button type="button" data-axis-tab="${k}" class="${k === this.axisTab ? 'on' : ''}">${l}</button>`).join('')}</div>`
      + this._sec('Title & scale', `${isY2 ? `<label class="dp-check"><input type="checkbox" data-k="ax.enabled" ${a.enabled ? 'checked' : ''}> Show a right Y axis (plots set to “Right” always use it)</label>` : ''}
        <label class="dp-f"><span>Title</span><input data-k="ax.label" data-live value="${esc(a.label)}" placeholder="e.g. E − E_{F} (eV)"></label>
        <p class="dp-hint">E_{F} subscript · cm^{-1} superscript · \\Delta \\alpha \\AA Greek and Å · **bold** · *italic*</p>
        <label class="dp-f"><span>Scale</span><select data-k="ax.scale">${opts({ linear: 'Linear', log: 'Log₁₀' }, a.scale)}</select></label>
        <div class="dp-row3"><label class="dp-f"><span>From</span><input type="number" step="any" data-k="ax.min" value="${a.min ?? ''}" placeholder="auto"></label><label class="dp-f"><span>To</span><input type="number" step="any" data-k="ax.max" value="${a.max ?? ''}" placeholder="auto"></label><label class="dp-f"><span>Step</span><input type="number" step="any" min="0" data-k="ax.step" value="${a.step ?? ''}" placeholder="auto"></label></div>
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="axis-auto">Rescale to the data</button></div>`)
      + this._sec('Ticks', `<div class="dp-row2"><label class="dp-f"><span>Ticks</span><select data-k="ax.ticks">${opts({ in: 'Inside', out: 'Outside', both: 'Both' }, a.ticks)}</select></label><label class="dp-f"><span>Minor</span><select data-k="ax.minor">${opts({ 0: 'None', 1: '1', 3: '3', 4: '4', 9: '9' }, a.minor)}</select></label></div>
        <div class="dp-row2"><label class="dp-f"><span>Label size</span><input type="number" step="0.5" min="4" data-k="ax.labelSize" value="${a.labelSize ?? ''}" placeholder="${(this.fig.fontSize * 1.1).toFixed(1)} pt"></label><label class="dp-f"><span>Tick size</span><input type="number" step="0.5" min="4" data-k="ax.tickSize" value="${a.tickSize ?? ''}" placeholder="${this.fig.fontSize} pt"></label></div>
        ${isY2 ? '' : `<label class="dp-f"><span>${this.axisTab === 'x' ? 'Top' : 'Right'} axis</span><select data-k="ax.mirror">${opts({ ticks: 'Line with ticks', line: 'Line only (no ticks)', off: 'None (open frame)' }, mirrorMode(a))}</select></label>`}
        <label class="dp-check"><input type="checkbox" data-k="ax.grid" ${a.grid ? 'checked' : ''}> Grid lines</label>`)
      + this._sec('Tick labels', `<label class="dp-f dp-col"><span title="Colour some labels by their text, e.g. dropped features in red">Label colours</span><input data-k="ax.labelColors" value="${esc(a.labelColors || '')}" placeholder="dz2_occ=#e34948; dyz_up_occ=#e34948"></label>
        <div class="dp-row2"><label class="dp-f"><span>Numbers</span><select data-k="ax.format">${opts({ auto: 'Automatic', fixed: 'Fixed decimals', signed: 'Signed (+0.00)', pct: 'Percent (value %)', pct100: 'Percent (fraction × 100)', sci: 'Scientific (×10ⁿ)', pow: 'Powers of ten' }, a.format || 'auto')}</select></label><label class="dp-f"><span>Decimals</span><input type="number" min="0" max="10" data-k="ax.digits" value="${a.digits ?? 2}" ${!a.format || a.format === 'auto' || a.format === 'pow' ? 'disabled' : ''}></label></div>
        ${this.axisTab === 'x' ? `<label class="dp-f"><span>Rotate</span><select data-k="ax.rotate">${opts({ 0: 'Horizontal', 30: '30°', 45: '45°', 90: '90° (vertical)' }, a.rotate || 0)}</select></label>` : ''}
        <label class="dp-f dp-col"><span>Own tick labels</span><input data-k="ax.custom" value="${esc(a.custom || '')}" placeholder="e.g. 1=Pt; 2=Pd; 3=Au   or   0=E_{F}"></label>`)
      + this._sec('Direction & break', `<label class="dp-check"><input type="checkbox" data-k="ax.reverse" ${a.reverse ? 'checked' : ''}> Reverse (${this.axisTab === 'x' ? 'high values on the left, e.g. XPS binding energy' : 'high values at the bottom'})</label>
        ${a.scale === 'log' ? '' : `<div class="dp-row2"><label class="dp-f"><span>Break from</span><input type="number" step="any" data-k="ax.breakFrom" value="${a.break?.from ?? ''}" placeholder="none"></label><label class="dp-f"><span>to</span><input type="number" step="any" data-k="ax.breakTo" value="${a.break?.to ?? ''}" placeholder="none"></label></div><p class="dp-hint">Leaves out the range between the two values and marks the axis with //.</p>`}`);
  },


  _pText() {
    if (this.fig.canvas) return this._sec('Text', '<p class="dp-hint">On a schematic, texts are shapes: add or edit them in the Plot tab.</p>');
    if (this.fig.layout) return this._sec('Annotate', '<p class="dp-hint">This is a layout: add labels, lines and legends in each panel’s own graph tab. Panel letters are set in Plot → Layout.</p>');
    const L = this.fig.legend, k = this.sel.kind === 'text' ? this.sel.index : null, t = this.fig.texts[k];
    const ts = this.tsel, tsec = ts ? this._sec(ts.refs.length > 1 ? `${ts.refs.length} texts selected` : 'Selected text', `<p class="dp-hint">${ts.refs.map(r => esc(textName(this.fig, r))).join(', ')}</p>
        <p class="dp-hint">${ts.mode === 'rotate' ? 'Drag the round handle to turn it (Shift: 15° steps). Click the text again to stop rotating.' : 'Drag to move · arrow keys nudge 1 pt (Shift 10) · click again after a pause to rotate · double-click to edit the words · Ctrl/⌘-click one data label or legend entry · Shift-click or drag a box to select several · Esc clears.'}</p>
        ${this._tsFields()}
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="txt-reset-pos">Reset position</button><button type="button" class="btn btn-ghost" data-act="txt-reset-rot">Reset rotation</button><button type="button" class="btn btn-ghost" data-act="txt-reset-style" title="Font, size, colour, box … back to automatic">Reset style</button></div>`) : '';
    return tsec + this._sec('Title', `<label class="dp-f"><span>Title</span><input data-k="fig.title" data-live value="${esc(this.fig.title)}" placeholder="none (usual for journals)"></label>
        <div class="dp-row2"><label class="dp-f"><span title="Bold, at the left end of the plot (e.g. (a) MLR)">Left title</span><input data-k="fig.titleLeft" data-live value="${esc(this.fig.titleLeft || '')}" placeholder="(a) MLR"></label><label class="dp-f"><span title="Small and grey, at the right end (e.g. metrics)">Right title</span><input data-k="fig.titleRight" data-live value="${esc(this.fig.titleRight || '')}" placeholder="R² 0.88 · MAE 0.12"></label></div>
        <label class="dp-f"><span>Title gap (pt)</span><input type="number" step="0.5" min="0" data-k="fig.titlePad" value="${this.fig.titlePad ?? 0}"></label>`)
      + this._sec('Legend', `<label class="dp-check"><input type="checkbox" data-k="leg.show" ${L.show ? 'checked' : ''}> Show legend</label>
        <div class="dp-row2"><label class="dp-f"><span>Position</span><select data-k="leg.pos">${opts({ tr: 'Top right', tl: 'Top left', br: 'Bottom right', bl: 'Bottom left', outside: 'Outside, right', below: 'Below the plot', custom: 'Where I dragged it' }, L.pos)}</select></label><label class="dp-f"><span>Size</span><input type="number" step="0.5" min="4" data-k="leg.size" value="${L.size ?? ''}" placeholder="${this.fig.fontSize} pt"></label></div>
        <div class="dp-row2"><label class="dp-f"><span>Columns</span><select data-k="leg.cols">${opts({ 1: '1', 2: '2', 3: '3', 4: '4' }, L.cols || 1)}</select></label><label class="dp-check" style="align-self:end"><input type="checkbox" data-k="leg.reverse" ${L.reverse ? 'checked' : ''}> Reverse order</label></div>
        <label class="dp-check"><input type="checkbox" data-k="leg.frame" ${L.frame ? 'checked' : ''}> Frame</label>
        <label class="dp-f"><span>Title</span><input data-k="leg.title" data-live value="${esc(L.title || '')}" placeholder="none"></label>
        <div class="dp-sub">Extra entries (not plots)</div>
        ${(L.extra || []).map((e, i) => `<div class="dp-row3"><label class="dp-f"><span>Text</span><input data-legx="${i}" data-f="label" value="${esc(e.label)}"></label><label class="dp-f"><span>Symbol</span><select data-legx="${i}" data-f="symbol">${opts(SYMBOLS, e.symbol || 'circle')}</select></label><label class="dp-f"><span>Colour</span><input type="color" data-legx="${i}" data-f="color" value="${esc(e.color || '#000000')}"></label></div><div class="dp-row2"><label class="dp-check"><input type="checkbox" data-legx="${i}" data-f="fill" ${e.fill !== false ? 'checked' : ''}> Filled</label><button type="button" class="btn btn-ghost" data-act="legx-del" data-k="${i}">Remove</button></div>`).join('')}
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="legx-add" title="e.g. “Actual (DFT)” as a hollow diamond">+ Entry</button></div>
        <p class="dp-hint">Drag the legend on the figure to place it anywhere. Legend text comes from each plot (Plot tab).</p>`)
      + this._sec('Text labels', `${this.fig.texts.length ? `<ul class="dp-serlist">${this.fig.texts.map((x, i) => `<li class="${i === k ? 'on' : ''}" data-ser-text="${i}"><span>${esc(x.text)}</span><button type="button" class="dp-x" data-act="del-text" data-k="${i}" aria-label="Remove">×</button></li>`).join('')}</ul>` : ''}
        ${t ? `${t.metrics ? `<label class="dp-f dp-col"><span>Template</span><input data-k="txt.template" data-live value="${esc(t.template || '')}" placeholder="[train] Train R²={R2:.3f} MAE={MAE:.3f}\\n[test] Test R²={R2:.3f}"></label>
          <div class="dp-row3"><label class="dp-f"><span>Actual</span><select data-txm="act">${this._colOptions(this._sheetById(t.metrics.sheet), t.metrics.act, 'choose…')}</select></label><label class="dp-f"><span>Predicted</span><select data-txm="pred">${this._colOptions(this._sheetById(t.metrics.sheet), t.metrics.pred, 'choose…')}</select></label><label class="dp-f"><span>Subsets</span><select data-txm="by">${this._colOptions(this._sheetById(t.metrics.sheet), t.metrics.by, 'none')}</select></label></div>
          <p class="dp-hint">{R2:.3f} {MAE:.3f} {RMSE:.3f} {n} {within} {spearman:.2f} {pearson:.2f}; start a line with [train] to use only those rows; \\n for a new line.</p>` : `<label class="dp-f"><span>Text</span><input data-k="txt.text" data-live value="${esc(t.text)}"></label>`}
          <div class="dp-row3"><label class="dp-check"><input type="checkbox" data-k="txt.mono" ${t.mono ? 'checked' : ''}> Monospace</label><label class="dp-check"><input type="checkbox" data-k="txt.box" ${t.box ? 'checked' : ''}> White box</label><label class="dp-check"><input type="checkbox" data-k="txt.bold" ${t.bold ? 'checked' : ''}> Bold</label></div><div class="dp-row2"><label class="dp-f"><span>Size</span><input type="number" step="0.5" min="4" data-k="txt.size" value="${t.size ?? ''}" placeholder="${this.fig.fontSize} pt"></label><label class="dp-f"><span>Colour</span><input type="color" data-k="txt.color" value="${esc(t.color || '#000000')}"></label></div>` : ''}
        <div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="add-text">+ Text</button><button type="button" class="btn btn-ghost" data-act="add-metrics-text" title="A monospace box with R², MAE … computed from the first plot's x (actual) and y (predicted)">+ Metrics box</button></div><p class="dp-hint">Panel letters such as (a), or notes on the plot. Click one on the figure to edit it; drag to move.</p>`)
      + this._shapesSection();
  },


  _shapesSection() {
    const SH = this.fig.shapes || [], k = this.sel.kind === 'shape' ? this.sel.index : null, h = SH[k];
    const names = { vline: 'Vertical line', hline: 'Horizontal line', vband: 'Shaded x range', hband: 'Shaded y range', arrow: 'Arrow', line: 'Line', rect: 'Box', diag: 'y = x line', tolband: '± band around y = x' };
    const num2 = (key, label, v) => `<label class="dp-f"><span>${label}</span><input type="number" step="any" data-k="shp.${key}" value="${v ?? ''}"></label>`;
    let editor = '';
    if (h) {
      const xy = { vline: [['x1', 'x']], hline: [['y1', 'y']], vband: [['x1', 'From x'], ['x2', 'To x']], hband: [['y1', 'From y'], ['y2', 'To y']], diag: [['c', 'Offset (y = x + c)']], tolband: [['t', 'Half width t'], ['c', 'Offset c']] }[h.kind] || [['x1', 'x start'], ['y1', 'y start'], ['x2', 'x end'], ['y2', 'y end']];
      editor = `<div class="dp-sub">${names[h.kind]}</div><div class="dp-row2">${xy.map(([key, l]) => num2(key, l, h[key])).join('')}</div>
        ${h.kind === 'arrow' || h.kind === 'line' ? `<label class="dp-f"><span title="0 = straight; ±0.2 … ±0.5 curves it (matplotlib arc3,rad)">Curve</span><input type="number" step="0.05" min="-1" max="1" data-k="shp.curve" value="${h.curve ?? 0}"></label>` : ''}
        <label class="dp-f"><span>Label</span><input data-k="shp.label" data-live value="${esc(h.label || '')}" placeholder="e.g. E_{F}"></label>
        <div class="dp-row2"><label class="dp-f"><span>Colour</span><input type="color" data-k="shp.color" value="${esc(h.color || '#000000')}"></label>${h.kind.endsWith('band') ? `<label class="dp-f"><span>Opacity</span><input type="number" step="0.05" min="0.02" max="1" data-k="shp.opacity" value="${h.opacity ?? 0.2}"></label>` : `<label class="dp-f"><span>Width</span><input type="number" step="0.1" min="0.1" data-k="shp.width" value="${h.width ?? ''}" placeholder="${this.fig.lineWidth}"></label>`}</div>
        ${h.kind.endsWith('band') ? '' : `<label class="dp-f"><span>Line</span><select data-k="shp.dash">${opts({ solid: 'Solid', dash: 'Dash', dot: 'Dot', dashdot: 'Dash-dot' }, h.dash || 'solid')}</select></label>`}
        ${(this.fig.y2?.enabled || this.fig.series.some(x => x.axis === 'y2')) && h.kind !== 'vline' && h.kind !== 'vband' ? `<label class="dp-f"><span>y values on</span><select data-k="shp.axis">${opts({ y: 'Left axis', y2: 'Right axis' }, h.axis || 'y')}</select></label>` : ''}`;
    }
    return this._sec('Lines & regions', `${SH.length ? `<ul class="dp-serlist">${SH.map((x, i) => `<li class="${i === k ? 'on' : ''}" data-shape="${i}"><i style="background:${esc(x.color)}"></i><span>${esc(x.label || names[x.kind])}</span><small>${names[x.kind]}</small><button type="button" class="dp-x" data-act="del-shape" data-k="${i}" aria-label="Remove">×</button></li>`).join('')}</ul>` : ''}
      ${editor}
      <div class="dp-btns dp-addshapes">${Object.entries(names).map(([kk, l]) => `<button type="button" class="btn btn-ghost" data-act="add-shape" data-kind="${kk}">+ ${l}</button>`).join('')}</div>
      <p class="dp-hint">Positions are in data units, so lines and regions stay put when you rescale. E.g. a dashed vertical line at x = 0 for E<sub>F</sub>, a shaded d-band window, an arrow to a peak.</p>`);
  },


  _pPage() {
    const f = this.fig, tpl = Object.keys(this._templates());
    const P = this.project.palettes || {}, U = this.project.palUse || {};
    const palSec = this._sec('Colours', `<div class="dp-row2"><label class="dp-f"><span title="Colours given to new plots">Palette</span><select data-k="fig.palette">${paletteOptions(this.fig.palette)}</select></label><div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="recolour">Recolour all plots</button></div></div>
        <div class="dp-sub">Category colours</div>
        ${[...Object.entries(PALETTE_PRESETS), ['custom', { label: 'Your own' }]].map(([k, pp]) => `<label class="dp-check"><input type="checkbox" data-pal="${k}" ${U[k] !== false ? 'checked' : ''}> ${esc(pp.label)}</label>
        <div class="dp-row2"><label class="dp-f dp-col" style="grid-column:1/2"><input data-pal="${k}" value="${esc(P[k] ?? pp.text ?? '')}" placeholder="value=#colour; …"></label>${pp.text ? `<div class="dp-btns" style="align-self:end"><button type="button" class="btn btn-ghost" data-act="pal-reset" data-k="${k}">Reset</button></div>` : '<span></span>'}</div>`).join('')}
        <p class="dp-hint">Plots coloured by category, Split by and group colours use these by value, so a colour never changes when a filter removes a category. Saved with the project.</p>`);
    return this._sec('Size', `<label class="dp-f"><span>Journal</span><select data-k="fig.page">${opts({ ...Object.fromEntries(Object.entries(PAGE_PRESETS).map(([k, v]) => [k, v.label])), custom: 'Custom' }, f.page)}</select></label>
        ${(() => { const u = f.sizeUnit === 'in' ? 'in' : 'cm', k = u === 'in' ? 2.54 : 1, v = x => +(x / k).toFixed(u === 'in' ? 3 : 2); return `<div class="dp-row3"><label class="dp-f"><span>Width (${u})</span><input type="number" step="${u === 'in' ? 0.05 : 0.05}" min="0.5" data-k="fig.widthU" value="${v(f.widthCm)}"></label><label class="dp-f"><span>Height (${u})</span><input type="number" step="0.05" min="0.5" data-k="fig.heightU" value="${v(f.heightCm)}"></label><label class="dp-f"><span>Unit</span><select data-k="fig.sizeUnit">${opts({ cm: 'cm', in: 'inch' }, u)}</select></label></div>`; })()}
        ${f.layout ? '' : `<div class="dp-row2"><label class="dp-f"><span title="Equal: one unit is as long on x as on y (parity plots)">Aspect</span><select data-k="fig.aspect">${opts({ auto: 'Fill the page', equal: 'Equal (1 : 1 units)' }, f.aspect || 'auto')}</select></label><label class="dp-check" style="align-self:end"><input type="checkbox" data-k="fig.sameRange" ${f.sameRange ? 'checked' : ''}> Same range on x and y</label></div>`}`)
      + this._sec('Fonts & lines', `<label class="dp-f"><span>Style</span><select data-style>${opts(Object.fromEntries(Object.entries(JOURNAL_STYLES).map(([k, v]) => [k, v.label])), f.style || 'acs')}</select></label>
        <label class="dp-check"><input type="checkbox" data-style-all> All graphs of this project</label>
        <div class="dp-btns"><button type="button" class="btn btn-primary" data-act="apply-style">Apply style</button></div>
        <p class="dp-hint">Sets the font, line widths, ticks and frame for that journal; the size (above), data, colours, titles and ranges stay.</p>
        <div class="dp-sub">This graph</div>
        <label class="dp-f"><span>Font</span><select data-k="fig.font">${FIGURE_FONTS.map(x => `<option value="${esc(x.name)}" ${x.name === f.font ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></label>
        <div class="dp-row2"><label class="dp-f"><span>Font size (pt)</span><input type="number" step="0.5" min="4" data-k="fig.fontSize" value="${f.fontSize}"></label><label class="dp-f"><span>Line width (pt)</span><input type="number" step="0.1" min="0.2" data-k="fig.lineWidth" value="${f.lineWidth}"></label></div>
        <div class="dp-row2"><label class="dp-f"><span>Frame (pt)</span><input type="number" step="0.1" min="0.2" data-k="fig.frameWidth" value="${f.frameWidth}"></label><label class="dp-f"><span title="Axis lines and ticks, e.g. #52514e">Axis colour</span><input type="color" data-k="fig.spineColor" value="${esc(f.spineColor || '#000000')}"></label><label class="dp-f"><span>Background</span><input type="color" data-k="fig.background" value="${esc(f.background)}"></label></div>
        <label class="dp-check"><input type="checkbox" data-k="fig.transparent" ${f.transparent ? 'checked' : ''}> Transparent background</label>`)
      + palSec
      + this._sec('Export', `<div class="dp-row2"><label class="dp-f"><span>Format</span><select data-k="fig.exportFormat">${opts({ png: 'PNG', tiff: 'TIFF', svg: 'SVG (vector)', pdf: 'PDF (vector)' }, f.exportFormat || 'png')}</select></label><label class="dp-f"><span>DPI</span><select data-k="fig.dpi" ${['svg', 'pdf'].includes(f.exportFormat) ? 'disabled' : ''}>${opts({ 300: '300', 600: '600', 1200: '1200' }, f.dpi || 600)}</select></label></div>
        <div class="dp-btns"><button type="button" class="btn btn-primary" data-act="export">Export figure…</button><button type="button" class="btn btn-ghost" data-act="gallery" title="Pick graphs in the gallery: one file each, in a .zip">Several graphs…</button></div>
        <p class="dp-hint">Exported at ${f.widthCm} × ${f.heightCm} cm${['svg', 'pdf'].includes(f.exportFormat) ? '' : ` = ${Math.round(f.widthCm / 2.54 * (f.dpi || 600))} × ${Math.round(f.heightCm / 2.54 * (f.dpi || 600))} px`}. Fonts are set in real points, so 8 pt in the figure is 8 pt in print.</p>`)
      + this._sec('Text markup', `<label class="dp-check"><input type="checkbox" data-act-check="markup" ${this.project.shortMarkup ? 'checked' : ''}> Short sub/superscripts: a bare _x or ^x (old rule)</label><p class="dp-hint">Off: underscores show as typed (pred_MLR); write _{…} and ^{…} for sub- and superscripts, e.g. ΔG_{N2}, cm^{−1}. Applies to the whole project.</p>`)
      + this._sec('Templates', `<div class="dp-btns"><button type="button" class="btn btn-ghost" data-act="tpl-save" title="Choose what to keep: page, fonts, axes, plot styles, legend, titles, texts, shapes, colours, layout …">Save template…</button><button type="button" class="btn btn-ghost" data-act="tpl-apply" ${tpl.length ? '' : 'disabled'} title="Choose what to use, and on which graphs">Apply template…</button></div>
        <div class="dp-btns"><label class="btn btn-ghost" title="A template saved with “Download .json” (from another browser or computer)">Import template (.json)<input type="file" accept=".json,application/json" data-tpl-import hidden></label></div>
        <p class="dp-hint">${tpl.length ? `${tpl.length} saved: ${tpl.map(esc).join(', ')}. ` : ''}You choose what a template keeps when you save it, and what to use when you apply it — to this graph, every graph, or the graphs you pick.</p>`);
  },
};
