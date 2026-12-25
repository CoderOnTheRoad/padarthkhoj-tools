// Data Plotter: recipes (methods of DataPlotterPage, mixed into its prototype).
import { parseDelimited } from '../../lib/dataImport.js';
import { JOURNAL_STYLES, applyJournalStyle, drawLayout, drawFigure, figureSizePt } from '../../lib/plotCore.js';
import { applyTemplate } from '../../lib/plotTemplates.js';
import { analyseForRecipe, checkUserRecipe, makeUserRecipe, toRecipe } from '../../lib/plotUserRecipes.js';
import { figureFontStack } from '../../lib/figureStyle.js';
import { showMessage } from '../../lib/notify.js';
import { RECIPE_GROUPS, RECIPE_STYLES, allRecipes, setUserRecipes, dataSignature, paramDefault, recipeFit, buildRecipe, checkPreset, checkRoles, findPresetFile, findPresetSheet, guessRoles, makePreset, presetSheetName, recipeById, resolveSource } from '../../lib/plotRecipes.js';
import { esc, num, opts, download, loadJSZip, newSheet, newColumn, assignRoles } from './shared.js';

const STYLE_KEY = 'pk-dataplotter-recipe-style', USER_KEY = 'pk-dataplotter-recipes-v1';

export const recipesMethods = {

  // ── the user's own recipes (G5): kept in this browser and in saved project files ──
  _userRecipeStore() { try { return JSON.parse(localStorage.getItem(USER_KEY) || '{}') || {}; } catch { return {}; } },
  _setUserRecipeStore(all) { try { localStorage.setItem(USER_KEY, JSON.stringify(all)); } catch { showMessage('The browser storage is full: download the recipe as a file instead.'); } this._syncUserRecipes(); },
  _syncUserRecipes() { setUserRecipes(Object.values(this._userRecipeStore()).filter(o => !checkUserRecipe(o).length).map(toRecipe)); },
  /** Add saved recipes (from a project file or a .json); returns the names added. Existing names are kept unless replace. */
  _addUserRecipes(list, { replace = false } = {}) {
    const all = this._userRecipeStore(), added = [];
    list.forEach(o => { if (checkUserRecipe(o).length || (all[o.name] && !replace)) return; all[o.name] = o; added.push(o.name); });
    if (added.length) this._setUserRecipeStore(all);
    return added;
  },

  /** Save the current graph (a layout page with its panels, or a recipe's result) as a recipe of your own. */
  _saveRecipeDialog() {
    const a = analyseForRecipe(this.project.graphs, this.graph.id, id => this._sheetById(id));
    if (a.problems.length) return showMessage(a.problems.join(' '), 'info');
    const sp = this.graph.recipeSpec, base = a.mode === 'recipe' ? recipeById(sp.id) : null;
    const wrap = document.createElement('div');
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Save as recipe');
    const nameDefault = base ? `My ${base.type || base.name}` : this.graph.name;
    wrap.innerHTML = `<div class="dp-dialog dp-urecipe">
      <header><b>Save as recipe</b><button type="button" class="dp-x" data-close aria-label="Close">×</button></header>
      <div class="dp-urecipe-body">
        <p class="dp-hint">${a.mode === 'recipe' ? `Keeps <b>${esc(base.type || base.name)}</b> with its options and style, and your changes to its ${this.project.graphs.filter(g => g.recipeSpec?.group === sp.group).length} graphs. Next time, choose columns and the graphs are made again.` : `Keeps ${this.graph.figure.layout ? 'this layout page and its panels' : 'this graph'}: every column it uses becomes a role. Next time, choose other columns (or another file) and the same figure is made from them.`}</p>
        <label class="dp-rc-role">Name<input data-uname value="${esc(nameDefault)}"></label>
        <label class="dp-rc-role">Note (optional)<input data-unote placeholder="what it is for"></label>
        <div class="dp-sub">Columns become roles${a.sheets === 2 ? ' (two sheets)' : ''}</div>
        <table class="dp-urecipe-roles"><thead><tr><th>Now</th><th>Role name (shown when choosing columns)</th><th>Kind</th><th title="Optional: may be left empty; the parts that use it are left out">Optional</th></tr></thead><tbody>
        ${a.roles.map(r => `<tr><td><code>${esc(r.from || '—')}</code>${a.sheets === 2 ? ` <small>sheet ${r.sheet + 1}</small>` : ''}</td><td><input data-ulabel="${r.key}" value="${esc(r.label)}"></td><td>${{ num: 'number', nums: 'numbers', text: 'category', any: 'any' }[r.kind] || r.kind}</td><td><input type="checkbox" data-uopt="${r.key}" ${r.optional ? 'checked' : ''}></td></tr>`).join('')}
        </tbody></table>
        <p class="dp-hint" data-umsg></p>
      </div>
      <footer><span>Kept in this browser and in project files you save; “Download” makes a .json to share.</span><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-ghost" data-usave="dl">Save and download</button><button type="button" class="btn btn-primary" data-usave="1">Save</button></footer></div>`;
    document.body.appendChild(wrap);
    const q = sel => wrap.querySelector(sel);
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esck); };
    const esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    wrap.addEventListener('click', e => {
      if (e.target === wrap || e.target.closest('[data-close]')) return close();
      const b = e.target.closest('[data-usave]'); if (!b) return;
      const name = q('[data-uname]').value.trim();
      if (!name) { q('[data-umsg]').textContent = 'Give it a name.'; return; }
      const all = this._userRecipeStore();
      if (all[name] && !confirm(`Replace your recipe “${name}”?`)) return;
      const labels = {}, optional = {};
      wrap.querySelectorAll('[data-ulabel]').forEach(i => { labels[i.dataset.ulabel] = i.value; });
      wrap.querySelectorAll('[data-uopt]').forEach(i => { optional[i.dataset.uopt] = i.checked; });
      let o; try { o = makeUserRecipe(this.project.graphs, this.graph.id, id => this._sheetById(id), { name, note: q('[data-unote]').value.trim(), labels, optional }); } catch (err) { q('[data-umsg]').textContent = err.message; return; }
      all[name] = o; this._setUserRecipeStore(all);
      if (b.dataset.usave === 'dl') this._downloadUserRecipe(o);
      close();
      showMessage(`Saved “${name}”: Recipes → My recipes.`, 'info');
    });
  },
  _downloadUserRecipe(o) { download(new Blob([`${JSON.stringify(o, null, 1)}\n`], { type: 'application/json' }), `recipe_${o.name.replace(/[^\w.-]+/g, '_')}.json`); },

  /** The style new recipes are made in (remembered in this browser): 'neutral', 'sac', 'j:<journal>' or 't:<template>'. */
  _recipeStyleDefault() { try { return localStorage.getItem(STYLE_KEY) || 'neutral'; } catch { return 'neutral'; } },
  _recipeStyleOptions(cur) {
    const T = Object.keys(this._templates());
    return `<optgroup label="Looks">${Object.entries(RECIPE_STYLES).map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>
      <optgroup label="Neutral + journal fonts and lines">${Object.entries(JOURNAL_STYLES).map(([k, j]) => `<option value="j:${k}" ${`j:${k}` === cur ? 'selected' : ''}>${esc(j.label)}</option>`).join('')}</optgroup>
      ${T.length ? `<optgroup label="Neutral + a saved template (fonts, legend)">${T.map(k => `<option value="t:${esc(k)}" ${`t:${k}` === cur ? 'selected' : ''}>${esc(k)}</option>`).join('')}</optgroup>` : ''}`;
  },
  /** Build a recipe in a style: the base look ('sac' or 'neutral'), then a journal style or a template's fonts on top. */
  _buildRecipe(r, sheets, map, params, style = 'neutral') {
    const res = buildRecipe(r, sheets, map, params, { style: style === 'sac' ? 'sac' : 'neutral' });
    if (r.user) { res.spec.style = 'own'; return res; }   // a saved recipe has its own look
    if (style.startsWith('j:') && JOURNAL_STYLES[style.slice(2)]) res.graphs.forEach(g => { if (!g.figure.canvas) applyJournalStyle(g.figure, style.slice(2)); });
    else if (style.startsWith('t:')) { const t = this._templates()[style.slice(2)]; if (t) res.graphs.forEach(g => { if (!g.figure.canvas) applyTemplate(g.figure, t, { parts: ['fonts', 'legend'] }); }); }
    res.spec.style = style;
    return res;
  },
  /** Draw a built recipe's main graph into a canvas, fitted in box × boxH (CSS px). */
  _drawRecipeInto(cv, built, look, box, boxH) {
    const prep = f => {
      const out = { ...f, fontStack: figureFontStack(f.font), catPalette: this._catPalette() };
      if ((f.texts || []).some(t => t.metrics)) out.texts = f.texts.map(t => (t.metrics ? { ...t, text: this._metricsFor(t, look) } : t));
      if (f.titleRightMetrics?.metrics && f.titleRight === f.titleRightMetrics.text) out.titleRight = this._metricsFor(f.titleRightMetrics, look);
      return out;
    };
    const main = built.graphs.find(g => g.id === built.main), fig = prep(main.figure), { W, H } = figureSizePt(fig), k = Math.min(box / W, boxH / H), dpr = window.devicePixelRatio || 1;
    cv.hidden = false; cv.width = Math.round(W * k * dpr); cv.height = Math.round(H * k * dpr); cv.style.width = `${Math.round(W * k)}px`; cv.style.height = `${Math.round(H * k)}px`;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (fig.layout) drawLayout(ctx, fig, id => { const g = built.graphs.find(x => x.id === id); return g ? prep(g.figure) : undefined; }, look, W, H, { colours: this._colours() });
    else drawFigure(ctx, fig, look, W, H, { colours: this._colours() });
  },
  /** Small previews of suggested recipes (the “What next?” card), drawn from the sheet's own data. */
  _drawThumbs(root, sheet) {
    root.querySelectorAll('canvas[data-thumb]').forEach(cv => {
      const r = recipeById(cv.dataset.thumb); if (!r) return;
      try {
        const built = this._buildRecipe(r, [sheet], guessRoles(r, [sheet]), {}, this._recipeStyleDefault());
        this._drawRecipeInto(cv, built, id => built.sheets.find(x => x.id === id) || this._sheetById(id), 150, 105);
      } catch { cv.hidden = true; }
    });
  },

  /**
   * Figure recipes (S6): pick one of the study's figure types, check the columns it guessed from the names, see a
   * preview, and create its graphs (and a layout page) in one undo step. The data sheets are not changed.
   */
  _recipesDialog(open = null) {
    this._syncUserRecipes();
    const st = this._recipe || (this._recipe = { id: 'T01', sheet: this.sheet.id, sheet2: '', maps: {}, params: {} });
    st.style = st.style || this._recipeStyleDefault();
    if (!recipeById(st.id)) st.id = 'T01';
    st.pending = st.pending || []; st.psrc = st.psrc || {}; st.pexp = st.pexp ?? '';
    if (!this.project.sheets.some(s => s.id === st.sheet) && !st.pending.some(s => s.id === st.sheet)) st.sheet = this.sheet.id;
    if (open?.id && recipeById(open.id)) { st.id = open.id; st.sheet = this.sheet.id; st.preset = null; }
    const wrap = document.createElement('div');
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Figure recipes');
    // the list: plot types by group (variants of a type under one entry); types the data cannot make are greyed, with why
    const families = g => { const m = new Map(); allRecipes().filter(r => r.group === g && !r.hidden).forEach(r => { const k = r.type || r.name; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return [...m.entries()]; };
    const listHtml = () => Object.entries(RECIPE_GROUPS).filter(([g]) => g === 'mine' || families(g).length).map(([g, label]) => `<div class="dp-rc-group">${esc(label)}</div>${families(g).map(([type, rs]) => {
      const cur = rs.find(r => r.id === st.id) || rs[0], fits = rs.map(r => recipeFit(r, [sheetOf(st.sheet), r.sheets === 2 ? sheetOf(st.sheet2) || sheetOf(st.sheet) : null])), ok = fits.some(f => f.ok);
      return `<button type="button" class="dp-rc-item ${ok ? '' : 'no'} ${rs.includes(recipeById(st.id)) ? 'on' : ''}" data-rid="${cur.id}" ${ok ? '' : `title="This data: ${esc(fits[0].reason)}"`}><span>${esc(type)}${rs.length > 1 ? ` <small>· ${rs.length} variants</small>` : ''}</span><small class="dp-rc-tags">${rs.map(r => (r.user ? (r.saved.mode === 'recipe' ? `from ${r.saved.base.id}` : 'mine') : r.id)).join(' · ')}</small>${ok ? '' : `<em>${esc(fits[0].reason)}</em>`}</button>`;
    }).join('')}`).join('');
    const groups = '';
    wrap.innerHTML = `<div class="dp-dialog dp-recipes">
      <header><b>Figure recipes</b><button type="button" class="dp-x" data-close aria-label="Close">×</button></header>
      <div class="dp-rc-body"><nav class="dp-rc-list" aria-label="Recipes">${groups}</nav><div class="dp-rc-main" data-main></div>
        <div class="dp-rc-prev"><div class="dp-rc-canvas"><canvas data-prev></canvas></div><p class="dp-hint" data-msg></p></div></div>
      <footer><span>Your sheets stay as they are: computed tables go into new sheets. Everything made is ordinary, editable graphs.</span><button type="button" class="btn btn-ghost" data-usavecur title="Save the graph you are on (made by hand or by a recipe) as a recipe of your own">Save current graph as recipe…</button><label class="btn btn-ghost" title="Add a saved recipe (.json) to My recipes">Import recipe…<input type="file" accept=".json,application/json" data-uopen hidden></label><label class="btn btn-ghost" title="Open a recipe preset (.json): the recipe, its columns, options and data files">Open preset…<input type="file" accept=".json,application/json" data-preset-open hidden></label>${Object.keys(this.project.presets || {}).length ? `<select data-preset-proj title="Presets saved in this project"><option value="">Project presets…</option>${Object.keys(this.project.presets).map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select>` : ''}<button type="button" class="btn btn-ghost" data-preset-save title="Download this recipe with its columns, options and data file names as a preset (.json)">Save preset</button><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-go>Create</button></footer></div>`;
    document.body.appendChild(wrap);
    const q = sel => wrap.querySelector(sel), sheetOf = id => this.project.sheets.find(s => s.id === id) || st.pending.find(s => s.id === id) || null;
    const sheets = r => [sheetOf(st.sheet), r.sheets === 2 ? sheetOf(st.sheet2) : null];
    const mapOf = r => {
      const key = `${st.sheet}|${st.sheet2}`;
      if (!st.maps[r.id] || st.maps[r.id].key !== key) { const why = {}; st.maps[r.id] = { key, map: guessRoles(r, sheets(r), { why }), why }; }
      return st.maps[r.id].map;
    };
    let built = null;
    const preview = () => {
      const r = recipeById(st.id), msg = q('[data-msg]'), cv = q('[data-prev]'), go = q('[data-go]');
      built = null;
      try {
        const PM = st.preset && st.preset.obj.recipe === r.id && st.preset.missing?.length ? st.preset.missing : null;
        if (PM) throw new Error(`The preset needs ${PM.join(', ')}: choose the data folder that holds it, or another experiment.`);
        const sh = sheets(r), problems = checkRoles(r, sh, mapOf(r));
        if (problems.length) throw new Error(problems.join(' '));
        built = this._buildRecipe(r, sh, mapOf(r), st.params[r.id] || {}, st.style);
      } catch (err) { msg.textContent = err.message; go.disabled = true; cv.hidden = true; q('[data-preset-save]').disabled = true; return; }
      const look = id => built.sheets.find(s => s.id === id) || sheetOf(id);
      q('[data-preset-save]').disabled = !r.roles.length;
      try { this._drawRecipeInto(cv, built, look, 494, 390); } catch (err) { msg.textContent = `Preview failed: ${err.message}`; }
      const n = built.graphs.length;
      msg.textContent = `Creates ${n} graph${n === 1 ? '' : 's'}${built.graphs.some(g => g.figure.layout) ? ' (the last one is the layout page)' : ''}${built.sheets.length ? ` and ${built.sheets.length} new sheet${built.sheets.length === 1 ? '' : 's'} with the computed data` : ''}.${built.note ? ` Fit: ${built.note}.` : ''}`;
      go.disabled = false;
    };
    const main = () => {
      const r = recipeById(st.id), map = mapOf(r), sh = sheets(r), P = st.params[r.id] || (st.params[r.id] = {});
      q('.dp-rc-list').innerHTML = listHtml();
      const sheetSel = (k, cur, blank) => `<select data-rsheet="${k}">${blank ? '<option value="">choose…</option>' : ''}${[...this.project.sheets, ...st.pending].map(x => `<option value="${x.id}" ${x.id === cur ? 'selected' : ''}>${esc(x.name)}${st.pending.includes(x) ? ' (from the data folder)' : ''}</option>`).join('')}</select>`;
      const isTxt = c => c.text || c.values.some(v => typeof v === 'string' && v !== '');
      const why = st.maps[r.id]?.why || {};
      const mark = role => { const v = map[role.key], empty = Array.isArray(v) ? !v.length : !v; return empty && !role.optional ? ' dp-rc-missing' : why[role.key] === 'kind' && !empty ? ' dp-rc-guess' : ''; };
      const note = role => (mark(role) === ' dp-rc-guess' ? '<small class="dp-rc-why">picked by column type — check</small>' : mark(role) === ' dp-rc-missing' ? '<small class="dp-rc-why">choose a column</small>' : '');
      const roleCtl = role => {
        const s = sh[role.sheet || 0]; if (!s) return '';
        if (role.kind === 'nums') {
          const cur = new Set(map[role.key] || []), cols = s.columns.filter(c => !isTxt(c) && c.values.some(v => typeof v === 'number'));
          return `<fieldset class="dp-rc-role${mark(role)}"><legend>${esc(role.label)} ${note(role)}</legend><div class="dp-rc-checks">${cols.map(c => `<label><input type="checkbox" data-roles="${role.key}" value="${esc(c.name)}" ${cur.has(c.name) ? 'checked' : ''}>${esc(c.name)}</label>`).join('') || '<i>No numeric columns</i>'}</div></fieldset>`;
        }
        const cols = s.columns.filter(c => (role.kind === 'text' ? isTxt(c) : role.kind === 'num' ? !isTxt(c) : true));
        return `<label class="dp-rc-role${mark(role)}"><span>${esc(role.label)} ${note(role)}</span><select data-role="${role.key}"><option value="">${role.optional ? '— none —' : 'choose…'}</option>${cols.map(c => `<option value="${esc(c.name)}" ${c.name === map[role.key] ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`;
      };
      const paramCtl = p => {
        const v = P[p.key] ?? paramDefault(p, st.style === 'sac' ? 'sac' : 'neutral');
        if (p.type === 'check') return `<label class="dp-check"><input type="checkbox" data-param="${p.key}" ${v ? 'checked' : ''}> ${esc(p.label)}</label>`;
        if (p.type === 'select') return `<label class="dp-rc-role">${esc(p.label)}<select data-param="${p.key}">${opts(p.options, v)}</select></label>`;
        return `<label class="dp-rc-role">${esc(p.label)}<input data-param="${p.key}" ${p.type === 'number' ? 'type="number" step="any"' : ''} value="${esc(v)}"></label>`;
      };
      const PR = st.preset && st.preset.obj.recipe === r.id ? st.preset : null;
      const presetBar = PR ? `<div class="dp-rc-preset"><b>Preset “${esc(PR.obj.title || r.id)}”</b>${PR.obj.variables && 'experiment' in PR.obj.variables ? `<label class="dp-rc-role">Experiment (the {experiment} folder)<input data-pvar="experiment" value="${esc(PR.vars.experiment || '')}" list="dp-rc-exps"></label><datalist id="dp-rc-exps">${(PR.exps || []).map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}
          ${PR.missing?.length ? `<p class="dp-hint">Needs ${PR.missing.map(m => `<code>${esc(m)}</code>`).join(', ')}: choose the data folder that holds it.</p>` : '<p class="dp-hint">All data found.</p>'}
          <div class="dp-btns"><label class="btn btn-ghost">Choose data folder…<input type="file" webkitdirectory directory multiple data-pfolder hidden></label>${this._presetFiles ? `<span class="dp-hint">${this._presetFiles.length} files in the chosen folder</span>` : ''}</div></div>` : '';
      const srcs = (r.sheets === 2 ? [0, 1] : [0]).map(k => { const shk = sh[k]; return shk ? (st.psrc[`${r.id}:${k}`] ?? '') : null; });
      const presetSave = r.roles.length ? `<details class="dp-rc-psave"><summary>Preset file settings</summary><label class="dp-rc-role">Experiment (optional: file paths become {experiment}/…)<input data-pexp value="${esc(st.pexp)}" placeholder="e.g. 1_overpotential_7feat"></label>${srcs.map((v, k) => (v === null ? '' : `<label class="dp-rc-role">Data file ${r.sheets === 2 ? k + 1 : ''}<input data-psrc="${r.id}:${k}" value="${esc(v)}" placeholder="automatic"></label>`)).join('')}</details>` : '';
      const fam = r.user ? [r] : allRecipes().filter(x => (x.type || x.name) === (r.type || r.name));
      q('[data-main]').innerHTML = `${presetBar}<h3>${esc(r.type || r.name)} <span class="dp-rc-tag" title="${r.user ? 'Your recipe' : 'Id in the SAC plotter brief'}">${r.user ? 'mine' : r.id}</span></h3>
        ${fam.length > 1 ? `<label class="dp-rc-role">Variant<select data-variant>${fam.map(x => `<option value="${x.id}" ${x.id === r.id ? 'selected' : ''}>${esc(x.variant)}</option>`).join('')}</select></label>` : ''}
        <p class="dp-hint">${esc(r.text)}${st.style === 'sac' && r.figures ? `<br><span>Study figures: ${esc(r.figures)}</span>` : ''}</p>
        ${r.user ? `<div class="dp-btns"><button type="button" class="btn btn-ghost" data-uact="dl">Download .json</button><button type="button" class="btn btn-ghost" data-uact="del">Delete</button></div>` : r.id !== 'T24' ? `<label class="dp-rc-role">Style<select data-rstyle>${this._recipeStyleOptions(st.style)}</select></label>` : ''}
        ${r.roles.length ? `<label class="dp-rc-role">${r.sheets === 2 ? 'Sheet 1' : 'Sheet'}${sheetSel(1, st.sheet)}</label>` : ''}${r.sheets === 2 ? `<label class="dp-rc-role">Sheet 2${sheetSel(2, st.sheet2, true)}</label>` : ''}
        ${r.roles.map(roleCtl).join('')}${(r.params || []).length ? `<div class="dp-sub">Options</div>${r.params.map(paramCtl).join('')}` : ''}${presetSave}`;
      preview();
    };
    // presets: find the data of a preset among the sheets, or in the chosen data folder (imported when Create is pressed)
    const resolvePreset = async () => {
      const P = st.preset; if (!P) return;
      const r = recipeById(P.obj.recipe), saved = P.obj.variables || {}, found = [];
      for (const d of P.obj.data || []) {
        let s = findPresetSheet([...this.project.sheets, ...st.pending], d, P.vars, saved);
        if (!s && this._presetFiles) {
          const f = findPresetFile(this._presetFiles, resolveSource(d.source || `${d.sheet}.csv`, P.vars));
          if (f) {
            try {
              const parsed = parseDelimited(await f.text()), name = presetSheetName(d.source || d.sheet, P.vars);
              s = newSheet(name, assignRoles(parsed.columns.map(c => ({ ...newColumn(), ...c })))); st.pending.push(s);
            } catch (err) { showMessage(`Could not read ${f.name}: ${err.message}`); }
          }
        }
        found.push(s);
      }
      P.missing = (P.obj.data || []).map((d, k) => (found[k] ? null : resolveSource(d.source || `${d.sheet}.csv`, P.vars))).filter(Boolean);
      if (this._presetFiles) P.exps = [...new Set([...this._presetFiles].map(f => String(f.webkitRelativePath || '').split('/').slice(-2, -1)[0]).filter(Boolean))].sort();
      st.id = r.id;
      if (!P.missing.length && found[0]) { st.sheet = found[0].id; st.sheet2 = found[1]?.id || ''; st.maps[r.id] = { key: `${st.sheet}|${st.sheet2}`, map: JSON.parse(JSON.stringify(P.obj.map || {})) }; }
      st.params[r.id] = { ...(P.obj.params || {}) };
      if (P.obj.style) st.style = P.obj.style;
      main();
    };
    wrap.addEventListener('click', e => {
      const b = e.target.closest('[data-rid]'); if (b) { st.id = b.dataset.rid; main(); return; }
      const u = e.target.closest('[data-uact]');
      if (u) {
        const r = recipeById(st.id); if (!r?.user) return;
        if (u.dataset.uact === 'dl') return this._downloadUserRecipe(r.saved);
        if (!confirm(`Delete your recipe “${r.name}”? Graphs made with it stay; they just cannot be rebuilt.`)) return;
        const all = this._userRecipeStore(); delete all[r.name]; this._setUserRecipeStore(all); st.id = 'T01'; main(); return;
      }
      if (e.target.closest('[data-usavecur]')) { close(); this._saveRecipeDialog(); return; }
      if (e.target === wrap || e.target.closest('[data-close]')) close();
    });
    wrap.addEventListener('change', e => {
      const t = e.target, r = recipeById(st.id), map = mapOf(r);
      if (t.dataset.uopen !== undefined) {
        const f = t.files?.[0]; t.value = ''; if (!f) return;
        f.text().then(text => {
          let o; try { o = JSON.parse(text); } catch { q('[data-msg]').textContent = `${f.name} is not a JSON file.`; return; }
          const P = checkUserRecipe(o); if (P.length) { q('[data-msg]').textContent = `${f.name}: ${P.join(' ')}`; return; }
          const all = this._userRecipeStore();
          if (all[o.name] && !confirm(`Replace your recipe “${o.name}”?`)) return;
          this._addUserRecipes([o], { replace: true }); st.id = `U:${o.name}`; main();
        });
        return;
      }
      if (t.dataset.presetProj !== undefined) {
        const obj = this.project.presets?.[t.value]; t.value = ''; if (!obj) return;
        const problems = checkPreset(obj);
        if (problems.length) { q('[data-msg]').textContent = `Preset: ${problems.join(' ')}`; return; }
        st.preset = { obj: JSON.parse(JSON.stringify(obj)), vars: { ...(obj.variables || {}) } }; resolvePreset();
        return;
      }
      if (t.dataset.presetOpen !== undefined) {
        const f = t.files?.[0]; t.value = ''; if (!f) return;
        f.text().then(text => {
          let obj; try { obj = JSON.parse(text); } catch { q('[data-msg]').textContent = `${f.name} is not a JSON file.`; return; }
          const problems = checkPreset(obj);
          if (problems.length) { q('[data-msg]').textContent = `Preset ${f.name}: ${problems.join(' ')}`; q('[data-go]').disabled = true; return; }
          st.preset = { obj, vars: { ...(obj.variables || {}) } }; resolvePreset();
        });
        return;
      }
      if (t.dataset.pfolder !== undefined) { this._presetFiles = t.files?.length ? [...t.files].filter(f => /\.(csv|tsv|txt|dat)$/i.test(f.name)) : this._presetFiles; resolvePreset(); return; }
      if (t.dataset.pvar) { if (st.preset) { st.preset.vars[t.dataset.pvar] = t.value.trim(); resolvePreset(); } return; }
      if (t.dataset.pexp !== undefined) { st.pexp = t.value.trim(); return; }
      if (t.dataset.psrc) { st.psrc[t.dataset.psrc] = t.value.trim(); return; }
      if (t.dataset.variant !== undefined) { st.id = t.value; main(); return; }
      if (t.dataset.rstyle !== undefined) { st.style = t.value; try { localStorage.setItem(STYLE_KEY, t.value); } catch { /* fine */ } main(); return; }
      if (t.dataset.rsheet) { if (t.dataset.rsheet === '1') st.sheet = t.value; else st.sheet2 = t.value; main(); return; }
      if (t.dataset.role !== undefined) map[t.dataset.role] = t.value;
      else if (t.dataset.roles) map[t.dataset.roles] = [...wrap.querySelectorAll(`[data-roles="${t.dataset.roles}"]:checked`)].map(x => x.value);
      if (t.dataset.role !== undefined || t.dataset.roles) { const w = st.maps[r.id]?.why; if (w) delete w[t.dataset.role ?? t.dataset.roles]; main(); return; }
      else if (t.dataset.param) (st.params[r.id] = st.params[r.id] || {})[t.dataset.param] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? num(t.value) : t.value;
      preview();
    });
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esck); };
    const esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    q('[data-preset-save]').addEventListener('click', () => {
      if (!built?.spec) return;
      const r = recipeById(st.id), srcs = built.spec.sheets.map((_, k) => st.psrc[`${r.id}:${k}`] || '');
      const preset = makePreset(built.spec, { experiment: st.pexp, sources: srcs });
      // kept in the project too (it travels with the project file)
      this.project.presets = { ...(this.project.presets || {}), [`${r.id} · ${st.pexp || built.spec.sheets[0]?.name || 'preset'}`]: preset }; this._save();
      download(new Blob([`${JSON.stringify(preset, null, 2)}\n`], { type: 'application/json' }), `${r.id}_${(st.pexp || built.spec.sheets[0]?.name || 'preset').replace(/[^\w.-]+/g, '_')}.json`);
      showMessage(`Preset saved: ${preset.data.map(d => d.source).join(', ')}.`, 'info');
    });
    q('[data-go]').addEventListener('click', () => {
      if (!built) return;
      this._snap();
      // data a preset brought from the chosen folder becomes ordinary sheets now
      const used = new Set(built.spec?.sheets.filter(Boolean).map(x => x.id));
      st.pending.filter(s => used.has(s.id)).forEach(s => this.project.sheets.push(s)); st.pending = st.pending.filter(s => !used.has(s.id));
      built.sheets.forEach(s => { s.fromSheet = built.spec?.sheets?.[0]?.id || ''; this.project.sheets.push(s); });
      built.graphs.forEach(g => this.project.graphs.push(g));
      this.project.graph = built.main; this.sel = { kind: 'page', index: null }; this.tab = 'plot';
      const n = built.graphs.length, ns = built.sheets.length, id = recipeById(st.id)?.type || st.id;
      close(); this._changed({ sheet: true });
      showMessage(`${id}: ${n} graph${n === 1 ? '' : 's'} added${ns ? `, and ${ns} sheet${ns === 1 ? '' : 's'} with the computed data` : ''}. Click any part to edit it.`, 'info');
    });
    if (st.preset && !st.preset.done) { st.preset.done = true; resolvePreset(); } else main();
  },


  /** Reopen the Recipes window with the recipe, columns and options a graph was made with. */
  _openRecipeOf(g) {
    const sp = g?.recipeSpec; if (!sp) return;
    const st = this._recipe || (this._recipe = { id: sp.id, sheet: this.sheet.id, sheet2: '', maps: {}, params: {} });
    st.id = sp.id; st.preset = null; st.style = sp.style || 'sac';
    if (sp.sheets[0] && this._sheetById(sp.sheets[0].id)) st.sheet = sp.sheets[0].id;
    st.sheet2 = sp.sheets[1] && this._sheetById(sp.sheets[1].id) ? sp.sheets[1].id : '';
    st.maps[sp.id] = { key: `${st.sheet}|${st.sheet2}`, map: JSON.parse(JSON.stringify(sp.map)) }; st.params[sp.id] = JSON.parse(JSON.stringify(sp.params || {}));
    this._recipesDialog();
  },


  /** Make a recipe's graphs again from the current data; ids and places stay, so layouts and tabs keep working. */
  /** True when the data a recipe graph was made from has changed since (older graphs without a fingerprint: never). */
  _recipeStale(g) { const sp = g?.recipeSpec; if (!sp?.sig) return false; const sh = sp.sheets.map(x => (x ? this._sheetById(x.id) : null)); return !sh.some((x, k) => sp.sheets[k] && !x) && dataSignature(sh) !== sp.sig; },

  _rebuildRecipe() {
    const sp = this.graph.recipeSpec, r = sp && recipeById(sp.id); if (!r) return;
    const sheets = sp.sheets.map(x => (x ? this._sheetById(x.id) : null));
    if (sp.sheets.some((x, k) => x && !sheets[k])) return showMessage('The data sheet this recipe was made from has been deleted: use “Open in Recipes…” to choose another.', 'info');
    let res; try { res = this._buildRecipe(r, sheets, sp.map, sp.params, sp.style || 'sac'); } catch (err) { return showMessage(`Cannot rebuild: ${err.message}`); }
    const old = this.project.graphs.filter(g => g.recipeSpec?.group === sp.group);
    if (!confirm(`Rebuild the ${old.length} graph${old.length === 1 ? '' : 's'} made by ${r.type || r.id} from the current data? Changes you made to them since are replaced (Undo brings them back).`)) return;
    this._snap();
    const idMap = new Map(res.graphs.map((g, k) => [g.id, old[k]?.id || g.id]));
    res.graphs.forEach(g => { g.id = idMap.get(g.id); g.recipeSpec = { ...res.spec, group: sp.group }; if (g.figure.layout) g.figure.layout.cells = g.figure.layout.cells.map(c => idMap.get(c) || c); });
    res.sheets.forEach(s => { s.fromRecipe = sp.group; s.fromSheet = sp.sheets?.[0]?.id || ''; });
    // graphs in place (extra old ones go, extra new ones follow the last old one)
    const gs = this.project.graphs, firstOld = gs.findIndex(g => g.recipeSpec?.group === sp.group);
    const kept = gs.filter(g => g.recipeSpec?.group !== sp.group), at = gs.slice(0, firstOld).filter(g => g.recipeSpec?.group !== sp.group).length;
    kept.splice(at, 0, ...res.graphs);
    const gone = new Set(old.map(g => g.id).filter(id => !res.graphs.some(g => g.id === id)));
    kept.forEach(g => { if (g.figure.layout) g.figure.layout.cells = g.figure.layout.cells.filter(c => !gone.has(c)); });
    this.project.graphs = kept;
    // computed sheets replaced in place
    const ss = this.project.sheets, firstS = ss.findIndex(s => s.fromRecipe === sp.group), keepS = ss.filter(s => s.fromRecipe !== sp.group);
    keepS.splice(firstS < 0 ? keepS.length : ss.slice(0, firstS).filter(s => s.fromRecipe !== sp.group).length, 0, ...res.sheets);
    this.project.sheets = keepS;
    if (!this.project.sheets.some(s => s.id === this.project.active)) this.project.active = this.project.sheets[0].id;
    if (!this.project.graphs.some(g => g.id === this.project.graph)) this.project.graph = res.main;
    this.sel = { kind: 'page', index: null };
    this._changed({ sheet: true });
    showMessage(`${r.type || r.id} rebuilt from the current data (${res.graphs.length} graph${res.graphs.length === 1 ? '' : 's'}).`, 'info');
  },


  /** Every graph as a thumbnail: filter, open one, or export the ones you pick (one file each, in a .zip). */
  _galleryDialog() {
    const graphs = this.project.graphs.filter(g => (g.figure.layout ? g.figure.layout.cells.length : g.figure.series.length || g.figure.canvas));
    if (!graphs.length) return showMessage('Nothing to show yet: plot something or use Recipes.', 'info');
    const st = this._gal || (this._gal = { recipe: '', text: '', pick: new Set(), fmt: this.fig.exportFormat || 'png', dpi: Number(this.fig.dpi) || 600 });
    const src = g => [...new Set([...(g.recipeSpec?.sheets || []).filter(Boolean).map(x => this._sheetById(x.id)?.name || x.name), ...(g.figure.series || []).map(s => this._sheetById(s.sheet)?.name).filter(Boolean)])].join(', ');
    const recipes = [...new Set(graphs.map(g => g.recipe).filter(Boolean))].sort();
    const wrap = document.createElement('div');
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Gallery');
    wrap.innerHTML = `<div class="dp-dialog dp-gallery">
      <header><b>Gallery · ${graphs.length} graph${graphs.length === 1 ? '' : 's'}</b><span class="dp-gal-filters"><select data-gf="recipe"><option value="">All graphs</option>${recipes.map(id => `<option value="${id}" ${st.recipe === id ? 'selected' : ''}>${id} · ${esc(recipeById(id)?.name || '')}</option>`).join('')}<option value="__none" ${st.recipe === '__none' ? 'selected' : ''}>Not from a recipe</option></select><input type="search" data-gf="text" placeholder="Filter by name or data (e.g. 2_HER)" value="${esc(st.text)}"></span><button type="button" class="dp-x" data-close aria-label="Close">×</button></header>
      <div class="dp-gal-grid" data-grid-g></div>
      <footer><span data-gcount></span><button type="button" class="btn btn-ghost" data-gall>Select shown</button><button type="button" class="btn btn-ghost" data-gnone>Clear</button>
        <select data-gf="fmt">${opts({ png: 'PNG', tiff: 'TIFF', svg: 'SVG (vector)', pdf: 'PDF (vector)' }, st.fmt)}</select><select data-gf="dpi">${opts({ 300: '300 DPI', 600: '600 DPI', 1200: '1200 DPI' }, st.dpi)}</select>
        <button type="button" class="btn btn-primary" data-gexp>Export selected (.zip)</button></footer></div>`;
    document.body.appendChild(wrap);
    const q = sel => wrap.querySelector(sel);
    const shown = () => graphs.filter(g => (!st.recipe || (st.recipe === '__none' ? !g.recipe : g.recipe === st.recipe)) && (!st.text || `${g.name} ${src(g)}`.toLowerCase().includes(st.text.toLowerCase())));
    let job = 0;
    const render = () => {
      const list = shown(), my = ++job;
      q('[data-grid-g]').innerHTML = list.map(g => `<figure class="dp-gal-card ${g.id === this.graph.id ? 'on' : ''}" data-gid="${g.id}"><label class="dp-gal-pick"><input type="checkbox" data-gpick="${g.id}" ${st.pick.has(g.id) ? 'checked' : ''} aria-label="Select ${esc(g.name)}"></label><div class="dp-gal-thumb" title="Open “${esc(g.name)}”"><canvas></canvas></div><figcaption><b>${g.figure.layout ? '⊞ ' : g.figure.canvas ? '✎ ' : ''}${esc(g.name)}</b><small>${esc([g.recipe, src(g)].filter(Boolean).join(' · '))}</small></figcaption></figure>`).join('') || '<p class="dp-hint">No graph matches the filter.</p>';
      q('[data-gcount]').textContent = `${st.pick.size} selected · ${list.length} shown`;
      // thumbnails a few at a time, so the window opens at once
      const cards = [...wrap.querySelectorAll('.dp-gal-card')];
      const step = i => {
        if (my !== job || i >= cards.length || !document.body.contains(wrap)) return;
        const g = graphs.find(x => x.id === cards[i].dataset.gid), cv = cards[i].querySelector('canvas'), { W, H } = figureSizePt(this._figForDraw(g.figure)), k = Math.min(220 / W, 150 / H), dpr = window.devicePixelRatio || 1;
        cv.width = Math.round(W * k * dpr); cv.height = Math.round(H * k * dpr); cv.style.width = `${Math.round(W * k)}px`; cv.style.height = `${Math.round(H * k)}px`;
        const ctx = cv.getContext('2d'); if (ctx) { ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0); try { this._paint(ctx, W, H, {}, g.figure); } catch { /* a broken graph stays blank */ } }
        requestAnimationFrame(() => step(i + 1));
      };
      step(0);
    };
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esck); };
    const esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    wrap.addEventListener('input', e => { if (e.target.dataset.gf === 'text') { st.text = e.target.value; render(); } });
    wrap.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.gpick) { if (t.checked) st.pick.add(t.dataset.gpick); else st.pick.delete(t.dataset.gpick); q('[data-gcount]').textContent = `${st.pick.size} selected · ${shown().length} shown`; return; }
      if (t.dataset.gf === 'recipe') { st.recipe = t.value; render(); }
      if (t.dataset.gf === 'fmt') st.fmt = t.value;
      if (t.dataset.gf === 'dpi') st.dpi = Number(t.value);
    });
    wrap.addEventListener('click', async e => {
      if (e.target === wrap || e.target.closest('[data-close]')) { close(); return; }
      if (e.target.closest('[data-gall]')) { shown().forEach(g => st.pick.add(g.id)); render(); return; }
      if (e.target.closest('[data-gnone]')) { st.pick.clear(); render(); return; }
      const th = e.target.closest('.dp-gal-thumb, figcaption');
      if (th) { this.project.graph = th.closest('[data-gid]').dataset.gid; this.sel = { kind: 'page', index: null }; close(); this._graphTabs(); this._panel(); this._draw(); this._save(); return; }
      if (e.target.closest('[data-gexp]')) {
        const pick = graphs.filter(g => st.pick.has(g.id));
        if (!pick.length) { showMessage('Tick the graphs to export first.', 'info'); return; }
        const b = e.target.closest('[data-gexp]'); b.disabled = true; b.textContent = 'Exporting…';
        try {
          const Z = await loadJSZip(), zip = new Z(), used = new Set();
          for (const g of pick) {
            const safe = (g.name || 'graph').replace(/[^\w.-]+/g, '_'); let name = safe, n = 2; while (used.has(name)) name = `${safe}_${n++}`; used.add(name);
            const r = await this._renderGraph(g.figure, st.fmt, st.dpi, g.name); zip.file(`${name}.${r.ext}`, r.blob);
          }
          download(await zip.generateAsync({ type: 'blob' }), `${(this.project.sheets[0]?.name || 'figures').replace(/[^\w.-]+/g, '_')}_selected.zip`);
          this._log('Export', `${pick.length} graphs as ${st.fmt.toUpperCase()} (.zip, from the gallery)`);
          showMessage(`${pick.length} graph${pick.length === 1 ? '' : 's'} exported.`, 'info');
        } catch (err) { showMessage(err.message); }
        b.disabled = false; b.textContent = 'Export selected (.zip)';
      }
    });
    render();
  },
};
