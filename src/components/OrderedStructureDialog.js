// "Make ordered structure" window: turns a CIF with partial occupancy or disorder into whole-atom structures.
// The user picks the disorder group, the supercell and the structure (science in lib/orderedStructure.js).
import { arrangements, averageStructure, compositionFor, defaultGroups, formulaOf, orderedCIF, orderedModel, readDisordered, suggestSupercell } from '../lib/orderedStructure.js';
import { analyzeCrystal } from '../lib/builder/symmetry.js';
import { loadMoyo } from '../lib/builder/loaders.js';
import { exportZIP, parseCIF } from '../lib/cifGenerator.js';
import { escapeHTML } from '../lib/html.js';
import { showMessage } from '../lib/notify.js';
import { VisSelectViewer } from './VisSelectViewer.js';

const base = name => String(name || 'structure').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'structure';
const nice = v => String(+Number(v).toFixed(3));

/**
 * Message for a refused file. When whole atoms can be worked out from it, a button opens the window.
 * onUse(name, cifText) receives the chosen structure.
 */
export function refuseUnordered(error, { name, text, onUse }) {
  let reason = '';
  try { averageStructure(readDisordered(text)); } catch (e) { reason = e.message; }
  if (!reason) return showMessage(`${name}: ${error.message}`, 'error', { lifetime: 30000, action: { label: 'Make ordered structure…', run: () => openOrderedStructure({ name, text, onUse }) } });
  return showMessage(`${name}: ${error.message}${error.message.includes(reason) ? '' : ` It cannot be made ordered here: ${reason}`}`);
}

export function openOrderedStructure({ name, text, onUse }) {
  let dis; try { dis = readDisordered(text); } catch (e) { showMessage(e.message); return null; }
  const wrap = document.createElement('div');
  wrap.className = 'pk-saveas pk-ordered';
  wrap.innerHTML = `<div class="pk-saveas-win" role="dialog" aria-modal="true" aria-label="Make ordered structure">
    <header><b>Make ordered structure</b><span>${escapeHTML(name)}</span><button type="button" class="pk-saveas-x" aria-label="Close">×</button></header>
    <div class="pk-ordered-body">
      <div class="pk-ordered-set">
        <div data-groups></div>
        <h4>Supercell</h4>
        <div class="pk-ordered-cell">${['a', 'b', 'c'].map((k, i) => `${i ? '<span>×</span>' : ''}<input type="number" min="1" max="12" step="1" data-n="${i}" aria-label="Repeats along ${k}">`).join('')}<button type="button" class="pk-saveas-btn" data-suggest title="Smallest supercell with the ratio of the CIF">Suggest</button></div>
        <h4>Composition</h4>
        <table class="pk-ordered-comp"><thead><tr><th>Site</th><th>Atom</th><th>CIF</th><th>Here</th></tr></thead><tbody></tbody></table>
        <p class="pk-ordered-note" data-exact></p>
        <div class="pk-ordered-sample" hidden><label>Structures <input type="number" min="1" max="200" value="20" data-wanted></label><label>Seed <input type="number" min="0" step="1" value="1" data-seed></label></div>
      </div>
      <div class="pk-ordered-res">
        <p class="pk-ordered-note" data-found aria-live="polite">Working…</p>
        <div class="pk-ordered-view"><canvas></canvas></div>
        <div class="pk-ordered-list" role="listbox" aria-label="Structures"></div>
      </div>
    </div>
    <footer><span class="pk-saveas-err" role="alert"></span><button type="button" class="pk-saveas-btn" data-cancel>Cancel</button><button type="button" class="pk-saveas-btn" data-zip disabled>Save ticked (ZIP)</button><button type="button" class="pk-saveas-btn pk-saveas-go" data-use disabled>Open this structure</button></footer>
  </div>`;
  document.body.appendChild(wrap);
  const $ = s => wrap.querySelector(s), cells = [...wrap.querySelectorAll('[data-n]')];
  const state = { groups: defaultGroups(dis), avg: null, result: null, index: 0, ticked: new Set(), n: [1, 1, 1] };
  let viewer = null, timer = null, closed = false;

  const close = () => { closed = true; clearTimeout(timer); viewer?.dispose(); wrap.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  $('.pk-saveas-x').addEventListener('click', close); $('[data-cancel]').addEventListener('click', close);
  wrap.addEventListener('pointerdown', e => { if (e.target === wrap) close(); });

  $('[data-groups]').innerHTML = dis.assemblies.map((a, i) => `<h4>Disorder${dis.assemblies.length > 1 || a.key ? ` ${escapeHTML(a.key || String(i + 1))}` : ''}: keep</h4><select data-group="${i}" aria-label="Disorder group to keep">${a.groups.map(g => `<option value="${escapeHTML(g.group)}">Group ${escapeHTML(g.group)} (occupancy ${nice(g.occ)}): ${escapeHTML(g.labels.slice(0, 6).join(', '))}${g.labels.length > 6 ? '…' : ''}</option>`).join('')}</select>`).join('');

  const title = i => `${base(name)}_ordered_${state.n.join('x')}_${String(i + 1).padStart(3, '0')}.cif`;
  const cif = i => orderedCIF(state.avg, state.result, i, name);
  const buttons = () => { $('[data-use]').disabled = !state.result; $('[data-zip]').disabled = !state.result || !state.ticked.size; $('[data-zip]').textContent = state.ticked.size ? `Save ticked (${state.ticked.size}, ZIP)` : 'Save ticked (ZIP)'; };

  function show(i) {
    state.index = i;
    wrap.querySelectorAll('.pk-ordered-list [data-i]').forEach(r => { const on = Number(r.dataset.i) === i; r.classList.toggle('on', on); r.setAttribute('aria-selected', String(on)); });
    try { viewer ||= new VisSelectViewer($('canvas')); viewer.buildStructure(parseCIF(cif(i))); } catch (e) { $('.pk-saveas-err').textContent = e.message; }
  }

  function average() {
    state.avg = averageStructure(dis, { groups: state.groups, analyze: m => analyzeCrystal(m) });
  }
  function clear() { state.result = null; state.ticked.clear(); $('.pk-ordered-list').innerHTML = ''; buttons(); }

  function run() {
    clear(); $('.pk-saveas-err').textContent = '';
    state.n = cells.map(c => Math.max(1, Math.min(12, Math.round(Number(c.value)) || 1)));
    const comp = compositionFor(state.avg, state.n);
    $('.pk-ordered-comp tbody').innerHTML = comp.classes.flatMap(c => c.parts.map((p, i) => `<tr${i ? '' : ' class="first"'}><td>${i ? '' : `${escapeHTML(c.label)} <small>${c.sites} site${c.sites > 1 ? 's' : ''}</small>`}</td><td>${p.el || 'empty'}</td><td>${nice(p.occ)}</td><td>${nice(p.got)} <small>${p.count}</small></td></tr>`)).join('') || '<tr><td colspan="4">No partial sites are left.</td></tr>';
    const note = $('[data-exact]');
    note.className = `pk-ordered-note ${comp.exact ? 'ok' : 'warn'}`;
    note.textContent = comp.exact ? '✓ Same ratio as the CIF.' : `Not exact: off by up to ${nice(comp.worst)}. A larger supercell may match better.`;
    try {
      const r = state.result = arrangements(state.avg, state.n, { seed: Math.max(0, Math.round(Number($('[data-seed]').value)) || 0), wanted: Math.max(1, Math.min(200, Math.round(Number($('[data-wanted]').value)) || 20)) });
      $('.pk-ordered-sample').hidden = r.mode !== 'sample';
      const ways = r.ways < 1e6 ? Math.round(r.ways).toLocaleString('en-US') : `about ${r.ways.toExponential(1)}`;
      $('[data-found]').textContent = (r.mode === 'all'
        ? `${ways} way${r.ways > 1.5 ? 's' : ''} to place the atoms, ${r.distinct} different structure${r.distinct > 1 ? 's' : ''}.${r.distinct > r.structures.length ? ` The first ${r.structures.length} are listed.` : ''}`
        : `${ways} ways to place the atoms: too many to list. A random sample of ${r.structures.length} different ones (seed ${r.seed}).`)
        + (state.avg.symmetry === 'cif' ? ' Only the symmetry written in the CIF was used, so some may be the same.' : '') + ' Not ranked by energy.';
      $('.pk-ordered-list').innerHTML = r.structures.map((s, i) => `<div data-i="${i}" role="option"><input type="checkbox" data-tick="${i}" aria-label="Tick structure ${i + 1}"><span>Structure ${i + 1}</span><small>${s.ways ? `${s.ways} equal way${s.ways > 1 ? 's' : ''}` : 'sampled'}</small></div>`).join('');
      $('.pk-ordered-list').scrollTop = 0;
      const atoms = orderedModel(state.avg, r, 0).atoms;
      $('[data-found]').textContent += ` Each has ${atoms.length} atoms: ${formulaOf(atoms)}.`;
      show(0);
    } catch (e) { state.result = null; $('[data-found]').textContent = 'No structure for these settings.'; $('.pk-saveas-err').textContent = e.message; }
    buttons();
  }
  const later = () => { clearTimeout(timer); clear(); $('[data-found]').textContent = 'Working…'; timer = setTimeout(run, 250); };
  const suggest = () => { suggestSupercell(state.avg).forEach((v, i) => { cells[i].value = v; }); };

  cells.forEach(c => c.addEventListener('input', later));
  wrap.querySelectorAll('[data-seed], [data-wanted]').forEach(c => c.addEventListener('input', later));
  $('[data-suggest]').addEventListener('click', () => { if (!state.avg) return; suggest(); later(); });
  wrap.querySelectorAll('[data-group]').forEach(s => s.addEventListener('change', () => {
    state.groups[dis.assemblies[Number(s.dataset.group)].key] = s.value;
    try { average(); suggest(); later(); } catch (e) { state.avg = null; clear(); $('[data-found]').textContent = 'No structure for these settings.'; $('.pk-saveas-err').textContent = e.message; }
  }));
  $('.pk-ordered-list').addEventListener('click', e => {
    const tick = e.target.closest('[data-tick]');
    if (tick) { const i = Number(tick.dataset.tick); if (tick.checked) state.ticked.add(i); else state.ticked.delete(i); buttons(); return; }
    const row = e.target.closest('[data-i]'); if (row) show(Number(row.dataset.i));
  });
  $('[data-zip]').addEventListener('click', async () => {
    try { await exportZIP([...state.ticked].sort((a, b) => a - b).map(i => ({ name: title(i), content: cif(i) })), `${base(name)}_ordered.zip`); } catch (e) { $('.pk-saveas-err').textContent = e.message; }
  });
  $('[data-use]').addEventListener('click', () => {
    try { const file = title(state.index), content = cif(state.index); close(); onUse?.(file, content); } catch (e) { $('.pk-saveas-err').textContent = e.message; }
  });

  loadMoyo().catch(() => { /* averageStructure then uses the CIF's own operations and the text says so */ }).then(() => {
    if (closed) return;
    try { average(); suggest(); run(); } catch (e) { $('[data-found]').textContent = 'No structure for these settings.'; $('.pk-saveas-err').textContent = e.message; }
  });
  $('[data-cancel]').focus();
  return wrap;
}
