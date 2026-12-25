// Data Plotter: templates (methods of DataPlotterPage, mixed into its prototype).
import { drawLayout, drawFigure, figureSizePt } from '../../lib/plotCore.js';
import { showMessage } from '../../lib/notify.js';
import { TEMPLATE_PARTS, applyTemplate, makeTemplate, partsFor, readTemplateFile, templateFile, templateParts, upgradeTemplate } from '../../lib/plotTemplates.js';
import { esc, opts, download, TEMPLATES } from './shared.js';

export const templatesMethods = {

  // ── templates: choose what to keep and what to use ──
  _graphKind(fig) { return fig.layout ? 'layout' : fig.canvas ? 'schematic' : 'plot'; },

  _templateKind(t) { const P = upgradeTemplate(t)?.parts || {}; return P.layout ? 'layout' : P.schematic ? 'schematic' : 'plot'; },

  _storeTemplate(name, t) {
    const all = this._templates(); all[name] = t;
    try { localStorage.setItem(TEMPLATES, JSON.stringify(all)); return true; } catch { showMessage('Could not save the template (browser storage is full): use “Download .json” instead.'); return false; }
  },

  _templateSaveDialog() {
    const parts = partsFor(this.fig), wrap = document.createElement('div'), names = Object.keys(this._templates());
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Save template');
    wrap.innerHTML = `<div class="dp-dialog dp-tpl">
      <header><b>Save “${esc(this.graph.name)}” as a template</b><button type="button" class="dp-x" data-close aria-label="Close">×</button></header>
      <div class="dp-tpl-body">
        <label class="dp-rc-role">Name<input data-tn value="${esc(this.graph.name)}" list="dp-tpl-names"></label><datalist id="dp-tpl-names">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
        <label class="dp-rc-role">Note (optional)<input data-tnote placeholder="e.g. ACS single column, parity plots"></label>
        <div class="dp-sub">Keep</div>
        <div class="dp-tpl-parts">${TEMPLATE_PARTS.filter(p => parts.includes(p.key)).map(p => `<label class="dp-check"><input type="checkbox" data-tp="${p.key}" checked> ${esc(p.label)}</label>`).join('')}</div>
        <p class="dp-hint">Data are never kept: which columns are plotted stays with each graph. When applying you can still choose parts.</p>
      </div>
      <footer><span></span><button type="button" class="btn btn-ghost" data-tall>All</button><button type="button" class="btn btn-ghost" data-tnone>None</button><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-ghost" data-tsave="file">Save + download .json</button><button type="button" class="btn btn-primary" data-tsave="1">Save</button></footer></div>`;
    document.body.appendChild(wrap);
    const q = sel => wrap.querySelector(sel), close = () => { wrap.remove(); document.removeEventListener('keydown', esck); }, esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    wrap.addEventListener('click', e => {
      if (e.target === wrap || e.target.closest('[data-close]')) return close();
      if (e.target.closest('[data-tall], [data-tnone]')) { const on = Boolean(e.target.closest('[data-tall]')); wrap.querySelectorAll('[data-tp]').forEach(c => { c.checked = on; }); return; }
      const b = e.target.closest('[data-tsave]'); if (!b) return;
      const name = q('[data-tn]').value.trim(), chosen = [...wrap.querySelectorAll('[data-tp]:checked')].map(c => c.dataset.tp);
      if (!name) return showMessage('Type a template name first.', 'info');
      if (!chosen.length) return showMessage('Tick at least one part to keep.', 'info');
      if (names.includes(name) && !confirm(`Replace the template “${name}”?`)) return;
      const t = makeTemplate(this.fig, { parts: chosen, name, note: q('[data-tnote]').value.trim(), project: this.project, getFigure: id => this.project.graphs.find(g => g.id === id)?.figure });
      t.kind = this._graphKind(this.fig);
      if (!this._storeTemplate(name, t)) return;
      if (b.dataset.tsave === 'file') download(new Blob([`${JSON.stringify(templateFile(name, t), null, 2)}\n`], { type: 'application/json' }), `${name.replace(/[^\w.-]+/g, '_')}.template.json`);
      close(); this._panel(); showMessage(`Template “${name}” saved (${chosen.length} part${chosen.length === 1 ? '' : 's'}).`, 'info');
    });
  },

  _templateApplyDialog(first = null) {
    const all = this._templates(), names = Object.keys(all);
    if (!names.length) return showMessage('No templates yet: save one first, or import a .json template in Page.', 'info');
    const st = { name: names.includes(first) ? first : (this._tplLast && names.includes(this._tplLast) ? this._tplLast : names[0]), parts: null, target: 'this', match: 'order', pick: new Set([this.graph.id]) };
    const wrap = document.createElement('div');
    wrap.className = 'dp-modal'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-label', 'Apply template');
    wrap.innerHTML = `<div class="dp-dialog dp-tpl dp-tpl-apply">
      <header><b>Apply a template</b><button type="button" class="dp-x" data-close aria-label="Close">×</button></header>
      <div class="dp-tpl-body dp-tpl-2"><div data-tleft></div><div class="dp-rc-prev"><div class="dp-rc-canvas"><canvas data-tprev></canvas></div><p class="dp-hint" data-tmsg></p></div></div>
      <footer><span></span><button type="button" class="btn btn-ghost" data-tdl>Download .json</button><button type="button" class="btn btn-ghost" data-tdel>Delete template</button><button type="button" class="btn btn-ghost" data-close>Cancel</button><button type="button" class="btn btn-primary" data-tgo>Apply</button></footer></div>`;
    document.body.appendChild(wrap);
    const q = sel => wrap.querySelector(sel), tpl = () => upgradeTemplate(this._templates()[st.name]);
    const fits = g => this._graphKind(g.figure) === this._templateKind(tpl());
    const targets = () => (st.target === 'this' ? [this.graph] : st.target === 'all' ? this.project.graphs.filter(fits) : this.project.graphs.filter(g => st.pick.has(g.id)));
    const left = () => {
      const t = tpl(), held = templateParts(t);
      if (!st.parts) st.parts = new Set(held);
      q('[data-tleft]').innerHTML = `<label class="dp-rc-role">Template<select data-tsel>${Object.keys(this._templates()).map(n => `<option ${n === st.name ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        ${t.note ? `<p class="dp-hint">${esc(t.note)}</p>` : ''}
        <div class="dp-sub">Use</div><div class="dp-tpl-parts">${TEMPLATE_PARTS.filter(p => held.includes(p.key)).map(p => `<label class="dp-check"><input type="checkbox" data-tp="${p.key}" ${st.parts.has(p.key) ? 'checked' : ''}> ${esc(p.label)}</label>`).join('')}</div>
        ${held.includes('plots') ? `<label class="dp-rc-role">Plot styles go to<select data-tmatch>${opts({ order: 'plots in order (1st style → 1st plot …, repeating)', name: 'plots of the same name (e.g. “MLR” → “MLR”)' }, st.match)}</select></label>` : ''}
        <div class="dp-sub">Apply to</div>
        <label class="dp-check"><input type="radio" name="tt" value="this" ${st.target === 'this' ? 'checked' : ''}> This graph (“${esc(this.graph.name)}”)</label>
        <label class="dp-check"><input type="radio" name="tt" value="all" ${st.target === 'all' ? 'checked' : ''}> Every ${this._templateKind(t) === 'layout' ? 'layout page' : this._templateKind(t) === 'schematic' ? 'schematic' : 'graph'} (${this.project.graphs.filter(fits).length})</label>
        <label class="dp-check"><input type="radio" name="tt" value="pick" ${st.target === 'pick' ? 'checked' : ''}> The graphs I pick</label>
        ${st.target === 'pick' ? `<div class="dp-rc-checks dp-tpl-pick">${this.project.graphs.map(g => `<label><input type="checkbox" data-tg="${g.id}" ${st.pick.has(g.id) ? 'checked' : ''}>${g.figure.layout ? '⊞ ' : g.figure.canvas ? '✎ ' : ''}${esc(g.name)}</label>`).join('')}</div>` : ''}`;
    };
    const preview = () => {
      const t = tpl(), cv = q('[data-tprev]'), msg = q('[data-tmsg]'), n = targets().length;
      const clones = new Map(), getF = id => { if (!clones.has(id)) { const g = this.project.graphs.find(x => x.id === id); clones.set(id, g ? JSON.parse(JSON.stringify(g.figure)) : undefined); } return clones.get(id); };
      const g0 = targets()[0] || this.graph, fig = JSON.parse(JSON.stringify(g0.figure));
      applyTemplate(fig, t, { parts: [...st.parts].filter(p => p !== 'catColours'), match: st.match, getFigure: getF });
      const prep = f => this._figForDraw(f), P = prep(fig), { W, H } = figureSizePt(P), k = Math.min(380 / W, 300 / H) * 1.3, dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(W * k * dpr); cv.height = Math.round(H * k * dpr); cv.style.width = `${Math.round(W * k)}px`; cv.style.height = `${Math.round(H * k)}px`;
      const ctx = cv.getContext('2d');
      if (ctx) { ctx.setTransform(k * dpr, 0, 0, k * dpr, 0, 0); ctx.clearRect(0, 0, W, H); try { if (P.layout) drawLayout(ctx, P, id => { const f = getF(id); return f ? prep(f) : undefined; }, id => this._sheetById(id), W, H, { colours: this._colours() }); else drawFigure(ctx, P, id => this._sheetById(id), W, H, { colours: this._colours() }); } catch (err) { msg.textContent = `Preview failed: ${err.message}`; return; } }
      const wrong = targets().filter(g => !fits(g)).length;
      msg.textContent = `Preview of “${g0.name}” after applying. ${n} graph${n === 1 ? '' : 's'} will change${wrong ? ` (${wrong} of another kind: only the parts that fit are used)` : ''}; one Undo takes it back.`;
      q('[data-tgo]').disabled = !n || !st.parts.size;
    };
    const refresh = () => { left(); preview(); };
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esck); }, esck = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esck);
    wrap.addEventListener('change', e => {
      const t = e.target;
      if (t.dataset.tsel !== undefined) { st.name = t.value; st.parts = null; refresh(); return; }
      if (t.dataset.tp) { if (t.checked) st.parts.add(t.dataset.tp); else st.parts.delete(t.dataset.tp); preview(); return; }
      if (t.dataset.tmatch !== undefined) { st.match = t.value; preview(); return; }
      if (t.name === 'tt') { st.target = t.value; refresh(); return; }
      if (t.dataset.tg) { if (t.checked) st.pick.add(t.dataset.tg); else st.pick.delete(t.dataset.tg); preview(); }
    });
    wrap.addEventListener('click', e => {
      if (e.target === wrap || e.target.closest('[data-close]')) return close();
      if (e.target.closest('[data-tdl]')) { download(new Blob([`${JSON.stringify(templateFile(st.name, tpl()), null, 2)}\n`], { type: 'application/json' }), `${st.name.replace(/[^\w.-]+/g, '_')}.template.json`); return; }
      if (e.target.closest('[data-tdel]')) {
        if (!confirm(`Delete the template “${st.name}”?`)) return;
        const a = this._templates(); delete a[st.name]; try { localStorage.setItem(TEMPLATES, JSON.stringify(a)); } catch { /* storage */ }
        const rest = Object.keys(a); this._panel(); if (!rest.length) { close(); return; } st.name = rest[0]; st.parts = null; refresh(); return;
      }
      if (e.target.closest('[data-tgo]')) {
        const list = targets(); if (!list.length) return;
        this._snap();
        list.forEach(g => applyTemplate(g.figure, tpl(), { parts: [...st.parts], match: st.match, project: this.project, getFigure: id => this.project.graphs.find(x => x.id === id)?.figure }));
        this._tplLast = st.name; close(); this._changed();
        showMessage(`Template “${st.name}” applied to ${list.length} graph${list.length === 1 ? '' : 's'} (${st.parts.size} part${st.parts.size === 1 ? '' : 's'}).`, 'info');
      }
    });
    refresh();
  },

  async _importTemplate(file) {
    try {
      const { name, template } = readTemplateFile(JSON.parse(await file.text()));
      const all = this._templates(); let n = name, k = 2; while (all[n]) n = `${name} (${k++})`;
      if (this._storeTemplate(n, template)) { this._panel(); showMessage(`Template “${n}” imported (${templateParts(template).length} parts). Apply it from Page → Templates.`, 'info'); }
    } catch (err) { showMessage(err instanceof SyntaxError ? `${file.name} is not a JSON file.` : err.message); }
  },


  // ── templates: the figure's look without its data ──
  _templates() { try { return JSON.parse(localStorage.getItem(TEMPLATES) || '{}'); } catch { return {}; } },
};
