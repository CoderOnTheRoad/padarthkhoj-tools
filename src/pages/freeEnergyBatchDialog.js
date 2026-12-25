// ─────────────────────────────────────────────────────────────────────────────
// "Reaction → ΔG" window of the Free Energy Diagram Studio.
// Type the reaction once, give the free-molecule energies, drop the output files of
// one catalyst or of hundreds (named catalyst_state), and get one master file,
// a table of limiting potentials and the diagrams.
// ─────────────────────────────────────────────────────────────────────────────
import {
  VASP_ENERGIES, addFiles, applyVaspEnergy, batchFromCsv, batchFromWorkbook, batchToCsv, batchToWorkbook, checkBatch, compareRows, computeCatalyst,
  diagramFor, makeBatch, matchFiles, pathThermo, readEnergy, resultsTable, tableToCsv,
} from '../lib/freeEnergyBatch.js';
import { correctionFromFrequencies } from '../lib/zpeTs.js';
import { downloadBlob } from '../lib/freeEnergyExport.js';
import { showMessage } from '../lib/notify.js';

const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const fmt = (v, d = 3) => (v === null || v === undefined || !Number.isFinite(v) ? '' : `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`);
const chem = t => esc(t).replace(/([A-Za-z)])(\d+)/g, '$1<sub>$2</sub>').replace(/H\+/g, 'H<sup>+</sup>').replace(/e-/g, 'e<sup>−</sup>').replace(/-&gt;/g, '→');
const SHOW = 150;                 // rows drawn at once; the rest on request
const BIG = 8 * 1024 * 1024;      // larger outputs are read from both ends only

const EXAMPLES = [
  { name: 'CO2 reduction to CO or HCOOH (two branches)', text: '* + CO2 + H+ + e-  ->  *COOH\n* + CO2 + H+ + e-  ->  *OCHO\n*COOH + H+ + e-    ->  *CO + H2O\n*OCHO + H+ + e-    ->  * + HCOOH\n*CO                ->  * + CO' },
  { name: 'Hydrogen evolution (HER)', text: '* + H+ + e-   ->  *H\n*H + H+ + e-  ->  * + H2' },
  { name: 'Oxygen evolution (OER)', text: '* + H2O   ->  *OH + H+ + e-\n*OH       ->  *O + H+ + e-\n*O + H2O  ->  *OOH + H+ + e-\n*OOH      ->  * + O2 + H+ + e-' },
  { name: 'Oxygen reduction (ORR, 4 e⁻)', text: '* + O2 + H+ + e-  ->  *OOH\n*OOH + H+ + e-    ->  *O + H2O\n*O + H+ + e-      ->  *OH\n*OH + H+ + e-     ->  * + H2O' },
  { name: 'Nitrogen reduction (distal or alternating)', text: '* + N2            ->  *N2\n*N2 + H+ + e-     ->  *NNH\n*NNH + H+ + e-    ->  *NNH2\n*NNH + H+ + e-    ->  *NHNH\n*NNH2 + H+ + e-   ->  *N + NH3\n*NHNH + H+ + e-   ->  *NHNH2\n*N + H+ + e-      ->  *NH\n*NHNH2 + H+ + e-  ->  *NH2NH2\n*NH + H+ + e-     ->  *NH2\n*NH2NH2 + H+ + e- ->  *NH2 + NH3\n*NH2 + H+ + e-    ->  *NH3\n*NH3              ->  * + NH3' },
];

/** Text of a file; of a very large one, only the start (atoms) and the end (final energy). */
async function fileText(file) {
  if (file.size <= BIG) return file.text();
  const head = await file.slice(0, 1024 * 1024).text(), tail = await file.slice(file.size - 4 * 1024 * 1024).text();
  return `${head}\n${tail.slice(tail.indexOf('\n') + 1)}`;
}

/** Files of a drop, with folders opened; each file gets a path such as "run/Cu111/COOH.out". */
async function droppedFiles(dataTransfer) {
  const entries = [...(dataTransfer.items || [])].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...dataTransfer.files].map(f => ({ file: f, path: f.webkitRelativePath || f.name }));
  const out = [];
  const walk = async (entry, prefix) => {
    if (entry.isFile) { const file = await new Promise((res, rej) => entry.file(res, rej)); out.push({ file, path: prefix + entry.name }); return; }
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const e of batch) await walk(e, `${prefix}${entry.name}/`);
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

/**
 * @param host  element to put the window in
 * @param opts  { store: object that keeps the batch between openings, onDiagrams([{name, spec}]), onCompare({name, spec}) }
 */
export function openFreeEnergyBatch(host, { store, onDiagrams, onCompare }) {
  let { parsed, batch } = makeBatch(store.batch?.reaction ?? '', store.batch || null);
  let results = [], thermo = [], check = { messages: [], cells: {} };
  let lastReport = store.report || null, showAllGrid = false, showAllRes = false, sort = { col: 'name', dir: 1 };
  const picked = new Set();

  const wrap = document.createElement('div');
  wrap.className = 'fep-bld fep-bat';
  wrap.innerHTML = `<div class="fep-bld-win fep-bat-win" role="dialog" aria-label="Reaction to free energies">
    <header><div><b>Reaction → ΔG</b><span>Free energies from a typed reaction and your output files, for one catalyst or for hundreds. Everything is read in your browser; no file leaves your computer.</span></div>
      <label class="fep-btn fep-btn-s fep-bat-open" title="Open a master file saved here (CSV or Excel), also after editing it in a spreadsheet">Open master file…<input type="file" accept=".csv,.xlsx,.txt" data-master hidden></label>
      <button type="button" class="fep-bld-x" title="Close">×</button></header>
    <div class="fep-bld-body">
      <section data-s="reaction"></section>
      <section data-s="molecules"></section>
      <section data-s="states"></section>
      <section data-s="files"></section>
      <section data-s="results"></section>
    </div>
    <footer>
      <span class="fep-bld-status"></span>
      <button type="button" class="fep-btn fep-btn-s" data-save="csv" title="One CSV with the reaction, the molecules, the corrections and the energy of every catalyst and state. It opens here again and in any spreadsheet.">Save master file (CSV)</button>
      <button type="button" class="fep-btn fep-btn-s" data-save="xlsx" title="The same as an Excel workbook with one sheet each for energies, reaction, states, molecules, settings and results">Save master file (Excel)</button>
      <button type="button" class="fep-btn fep-btn-s" data-save="results" title="ΔG of every step, the limiting potential and the limiting step of every catalyst">Save results (CSV)</button>
      <button type="button" class="fep-btn fep-btn-s" data-compare title="One diagram with one line per ticked catalyst, along the path chosen above the results">Compare ticked</button>
      <button type="button" class="fep-btn fep-btn-p" data-diagrams title="One diagram per ticked catalyst, with all its paths">Open diagrams</button>
    </footer></div>`;
  host.appendChild(wrap);
  const $ = name => wrap.querySelector(`[data-s="${name}"]`);
  const status = wrap.querySelector('.fep-bld-status');
  const close = () => { store.batch = batch; store.report = lastReport; wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape' && !wrap.querySelector('.fep-bld-freq')) close(); };
  document.addEventListener('keydown', onKey);
  wrap.querySelector('.fep-bld-x').addEventListener('click', close);

  const tagOf = s => batch.states[s.key]?.tag || s.tag;
  const say = (text, kind = 'success') => showMessage(text, kind);

  // ── 1. Reaction ───────────────────────────────────────────────────────────
  function drawReaction() {
    $('reaction').innerHTML = `
      <h4><i>1</i> Reaction <small>one step per line; adsorbed species carry *, a lone * is the free site. Two steps that start from the same state make a branch.</small></h4>
      <div class="fep-bat-rx">
        <div>
          <textarea class="fep-bat-ta" data-rxtext rows="7" spellcheck="false" placeholder="* + CO2 + H+ + e-  ->  *COOH&#10;*COOH + H+ + e-    ->  *CO + H2O&#10;*CO                ->  * + CO">${esc(batch.reaction)}</textarea>
          <div class="fep-bld-line"><select class="fep-sel fep-sel-xs" data-example><option value="">Examples…</option>${EXAMPLES.map((e, i) => `<option value="${i}">${esc(e.name)}</option>`).join('')}</select>
            <button type="button" class="fep-btn fep-btn-s" data-demo title="Opens a small master file (CO₂ reduction on six surfaces) so that you can see every step filled in. Its energies are invented.">Load an example table</button>
            <small>Write H⁺ + e⁻ as <code>H+ + e-</code>. Arrows: <code>-&gt;</code>, <code>→</code> or <code>=</code>.</small></div>
        </div>
        <div class="fep-bat-net" data-net></div>
      </div>`;
    drawNetwork();
  }
  function drawNetwork() {
    const el = wrap.querySelector('[data-net]'); if (!el) return;
    if (!parsed.steps.length && !parsed.issues.length) { el.innerHTML = '<p class="fep-note">The routes found in your reaction appear here.</p>'; return; }
    const dir = { reduction: 'reduction (H⁺ + e⁻ are used)', oxidation: 'oxidation (H⁺ + e⁻ are released)', none: 'no H⁺/e⁻ transfer', mixed: 'H⁺/e⁻ are used in some steps and released in others' }[parsed.direction];
    el.innerHTML = `${parsed.issues.map(i => `<p class="${i.soft ? 'warn' : 'err'}">${esc(i.text)}</p>`).join('')}
      ${parsed.paths.map(p => `<div class="fep-bat-path"><b>${chem(p.name)}</b>${p.nodes.map((n, k) => `${k ? `<i title="${esc(parsed.steps[n.step].text)}">${parsed.steps[n.step].n ? `${Math.abs(parsed.steps[n.step].n) === 1 ? '' : Math.abs(parsed.steps[n.step].n)}e⁻` : ''}→</i>` : ''}<span>${chem(n.label)}</span>`).join('')}</div>`).join('')}
      ${parsed.steps.length ? `<p class="fep-note">${parsed.paths.length} route${parsed.paths.length === 1 ? '' : 's'} · ${parsed.states.length} surface states · ${dir}</p>` : ''}`;
  }

  // ── 2. Free molecules ─────────────────────────────────────────────────────
  function drawMolecules() {
    const el = $('molecules');
    if (!parsed.steps.length) { el.innerHTML = ''; return; }
    el.innerHTML = `
      <h4><i>2</i> Free molecules <small>one energy each, used for every catalyst. G = E + correction (ZPE + ∫C<sub>p</sub>dT − TS). Type them, or drop their outputs with the others (<code>H2O.out</code>, <code>H2O_OUTCAR</code>, <code>gas_H2O.out</code>).</small></h4>
      <table class="fep-bld-t fep-bat-mol"><thead><tr><th>Molecule</th><th>E (eV)</th><th>Correction (eV)</th><th>G (eV)</th><th>From</th></tr></thead><tbody>
      ${parsed.molecules.map(m => { const r = batch.molecules[m] || {}; return `<tr data-m="${esc(m)}">
        <td><b>${chem(m)}</b>${m === 'H2' ? ' <small>for H⁺ + e⁻</small>' : ''}</td>
        <td><input class="fep-inp" type="number" step="any" data-mol="${esc(m)}" data-f="E" value="${r.E ?? ''}"></td>
        <td><input class="fep-inp" type="number" step="any" data-mol="${esc(m)}" data-f="corr" value="${r.corr ?? ''}" placeholder="0"><button type="button" class="fep-bld-nu" data-freq="mol" data-key="${esc(m)}" title="Work out the correction from vibrational frequencies (harmonic)">ν</button></td>
        <td class="num" data-g></td><td data-src></td></tr>`; }).join('')}
      </tbody></table>
      <div class="fep-bld-line fep-bat-ueq">
        <span>Equilibrium potential U<sub>eq</sub>:</span>
        <label><input type="radio" name="fep-bat-ueq" value="auto" ${batch.ueq === 'auto' || num(batch.ueq) === null ? 'checked' : ''}> from these molecule energies</label>
        <label><input type="radio" name="fep-bat-ueq" value="typed" ${batch.ueq !== 'auto' && num(batch.ueq) !== null ? 'checked' : ''}> my own <input class="fep-inp fep-inp-sm" type="number" step="any" data-ueq value="${num(batch.ueq) ?? ''}" placeholder="V"> V vs RHE</label>
        <span class="fep-bat-thermo" data-thermo></span>
      </div>`;
    fillMolecules();
  }
  function fillMolecules() {
    parsed.molecules.forEach(m => {
      const tr = [...wrap.querySelectorAll('tr[data-m]')].find(x => x.dataset.m === m); if (!tr) return;
      const r = batch.molecules[m] || {}, E = num(r.E);
      tr.querySelector('[data-g]').textContent = E === null ? '' : fmt(E + (num(r.corr) || 0), 4);
      tr.querySelector('[data-src]').innerHTML = r.src?.file ? `<small class="fep-bld-src ${r.src.converged === false ? 'warn' : ''}" title="${esc(r.src.file)}${r.src.why ? ` · ${esc(r.src.why)}` : ''}">${esc(r.src.file.split('/').pop())}${r.src.converged === false ? ' · not converged' : ''}</small>` : E === null ? '<small class="warn">needed</small>' : '<small>typed</small>';
    });
    const th = wrap.querySelector('[data-thermo]');
    if (th) th.innerHTML = thermo.filter(t => t.dG !== null).map(t => `<span title="The surface cancels over a path that ends where it started, so this follows from the molecules alone. Compare it with the experimental value to judge your molecule energies.">${chem(t.name)}: ΔG = ${fmt(t.dG)} eV${t.electrons ? `, ${Math.abs(t.electrons)} e⁻, U<sub>eq</sub> = ${fmt(t.ueq)} V` : ''}</span>`).join('');
  }

  // ── 3. States and file names ──────────────────────────────────────────────
  function drawStates() {
    const el = $('states');
    if (!parsed.steps.length) { el.innerHTML = ''; return; }
    const sample = store.sample || 'Cu111';
    el.innerHTML = `
      <h4><i>3</i> Surface states and file names <small>every state is one calculation per catalyst. The correction (ZPE + ∫C<sub>p</sub>dT − TS of the adsorbate) is the same for all catalysts.</small></h4>
      <div class="fep-bat-rx">
        <table class="fep-bld-t fep-bat-st"><thead><tr><th>State</th><th>Name in the file name</th><th>Correction (eV)</th></tr></thead><tbody>
        ${parsed.states.map(s => `<tr>
          <td><b>${chem(s.label)}</b>${s.clean ? ' <small>clean surface</small>' : ''}</td>
          <td><input class="fep-inp" data-tag="${esc(s.key)}" value="${esc(tagOf(s))}" spellcheck="false"></td>
          <td>${s.clean ? '<small>—</small>' : `<input class="fep-inp" type="number" step="any" data-corr="${esc(s.key)}" value="${batch.states[s.key]?.corr ?? ''}" placeholder="0"><button type="button" class="fep-bld-nu" data-freq="state" data-key="${esc(s.key)}" title="Work out the correction from vibrational frequencies (harmonic)">ν</button>`}</td></tr>`).join('')}
        </tbody></table>
        <div class="fep-bat-names">
          <p><b>Name every output file <code>catalyst_state</code></b>. The catalyst name is yours (it may contain _); the last part is the state name from the table.</p>
          <div class="fep-bld-line"><label>Example for <input class="fep-inp fep-inp-sm fep-bat-sample" data-sample value="${esc(sample)}" spellcheck="false"></label><button type="button" class="fep-btn fep-btn-s" data-copy>Copy the list</button></div>
          <div class="fep-bat-namegrid" data-names></div>
          <p class="fep-note">Also understood: one folder per catalyst (<code>Cu111/COOH.out</code>, <code>Cu111/COOH/OUTCAR</code>) or per calculation (<code>Cu111_COOH/OUTCAR</code>). VASP files may be the OUTCAR, the OSZICAR or screen output saved as .txt, or vasprun.xml.</p>
        </div>
      </div>`;
    fillNames();
  }
  function fillNames() {
    const el = wrap.querySelector('[data-names]'); if (!el) return;
    const c = store.sample || 'Cu111';
    el.innerHTML = `<div><b>Quantum ESPRESSO</b>${parsed.states.map(s => `<code>${esc(c)}_${esc(tagOf(s))}.out</code>`).join('')}</div>
      <div><b>VASP</b>${parsed.states.map(s => `<code>${esc(c)}_${esc(tagOf(s))}_OUTCAR</code>`).join('')}<small>or <code>${esc(c)}_${esc(tagOf(parsed.states[0]))}.txt</code></small></div>`;
  }

  // ── 4. Files and the energy table ─────────────────────────────────────────
  function drawFiles() {
    const el = $('files');
    if (!parsed.steps.length) { el.innerHTML = ''; return; }
    const hasVasp = batch.catalysts.some(c => Object.values(c.src || {}).some(s => s?.code === 'vasp')) || Object.values(batch.molecules).some(m => m.src?.code === 'vasp');
    el.innerHTML = `
      <h4><i>4</i> Output files and energies <small>drop all files, or a folder, at once. You can also type energies in the table.</small></h4>
      <div class="fep-bat-drop" data-drop>
        <div><span class="fep-dz-ico">⇪</span> <b>Drop output files or a folder here</b><br><small>pw.x outputs, OUTCAR, OSZICAR, vasprun.xml · surfaces and free molecules together</small></div>
        <div class="fep-bat-dropbtns">
          <label class="fep-btn fep-btn-s">Choose files…<input type="file" multiple data-pick hidden></label>
          <label class="fep-btn fep-btn-s">Choose a folder…<input type="file" webkitdirectory data-pickdir hidden></label>
        </div>
      </div>
      <div class="fep-bld-line fep-bat-opts">
        <label ${hasVasp ? '' : 'class="dim"'} title="${esc(VASP_ENERGIES.map(v => `${v.name}: ${v.note}`).join('\n'))}">VASP energy <select class="fep-sel fep-sel-xs" data-vasp>${VASP_ENERGIES.map(v => `<option value="${v.id}" ${batch.vaspEnergy === v.id ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        <span class="fep-bat-add"><input class="fep-inp fep-inp-sm" data-newcat placeholder="catalyst name" spellcheck="false"><button type="button" class="fep-btn fep-btn-s" data-addcat>+ Add a catalyst by hand</button></span>
        ${batch.catalysts.length ? '<button type="button" class="fep-btn fep-btn-s" data-clear title="Remove every catalyst from the table (the reaction, molecules and corrections stay)">Empty the table</button>' : ''}
      </div>
      <div data-report></div>
      <div data-grid></div>`;
    drawReport(); drawGrid();
  }
  function drawReport() {
    const el = wrap.querySelector('[data-report]'); if (!el) return;
    const r = lastReport, parts = [];
    check.messages.forEach(m => parts.push(`<p class="${m.level === 'error' ? 'err' : 'warn'}">${esc(m.text)}</p>`));
    if (r) {
      parts.push(`<p>${r.total} file${r.total === 1 ? '' : 's'} looked at: ${r.added + r.replaced} surface energ${r.added + r.replaced === 1 ? 'y' : 'ies'} read${r.replaced ? ` (${r.replaced} replaced)` : ''}, ${r.molecules} molecule${r.molecules === 1 ? '' : 's'}.</p>`);
      const list = (title, items, cls) => (items.length ? `<details class="${cls}"><summary>${items.length} ${title}</summary><ul>${items.slice(0, 300).map(x => `<li><code>${esc(x.path)}</code> ${esc(x.why || x.text)}</li>`).join('')}${items.length > 300 ? `<li>… and ${items.length - 300} more</li>` : ''}</ul></details>` : '');
      parts.push(list(`file${r.problems.length === 1 ? '' : 's'} could not be used`, r.problems, 'err'));
      parts.push(list(`file${r.unmatched.length === 1 ? ' was' : 's were'} not recognised by name (not read)`, r.unmatched, 'warn'));
    }
    el.className = parts.join('') ? 'fep-bld-msgs fep-bat-report' : '';
    el.innerHTML = parts.join('');
  }
  function drawGrid() {
    const el = wrap.querySelector('[data-grid]'); if (!el) return;
    const cats = batch.catalysts;
    if (!cats.length) { el.innerHTML = '<p class="fep-note">No catalyst yet. Drop your files above, or add a catalyst by hand.</p>'; return; }
    const shown = showAllGrid ? cats : cats.slice(0, SHOW);
    const need = parsed.states.length, filled = c => parsed.states.filter(s => num(c.E?.[s.key]) !== null).length;
    const complete = cats.filter(c => filled(c) === need).length;
    el.innerHTML = `<div class="fep-bat-scroll"><table class="fep-bld-t fep-bat-grid"><thead><tr><th>Catalyst <small>${cats.length}, ${complete} complete</small></th>${parsed.states.map(s => `<th title="${esc(s.label)}">${esc(tagOf(s))} <small>eV</small></th>`).join('')}<th></th></tr></thead><tbody>
      ${shown.map((c, i) => `<tr data-ci="${i}"><td class="fep-bat-cat" title="${esc(c.name)}">${esc(c.name)}</td>${parsed.states.map(s => {
        const flag = check.cells[`${c.name}|${s.key}`], src = c.src?.[s.key], v = num(c.E?.[s.key]);
        const tip = [src?.file, src?.kind, flag?.text].filter(Boolean).join(' · ');
        return `<td class="${flag ? (flag.level === 'error' ? 'bad' : 'flag') : ''} ${v === null ? 'empty' : ''}" title="${esc(tip)}"><input class="fep-inp" type="number" step="any" data-cell="${esc(s.key)}" value="${v ?? ''}" placeholder="missing"></td>`; }).join('')}
        <td><button type="button" class="fep-bat-del" data-del title="Remove this catalyst">×</button></td></tr>`).join('')}
      </tbody></table></div>
      ${cats.length > shown.length ? `<button type="button" class="fep-btn fep-btn-s" data-allgrid>Show all ${cats.length} catalysts</button>` : ''}`;
  }

  // ── 5. Results ────────────────────────────────────────────────────────────
  function sorted() {
    const val = r => {
      if (sort.col === 'name') return r.name;
      if (sort.col === 'best') return r.best === null ? null : r.paths[r.best].UL;
      if (sort.col.startsWith('ul')) return r.paths[Number(sort.col.slice(2))]?.UL ?? null;
      if (sort.col.startsWith('dg')) return r.stepDG[Number(sort.col.slice(2))];
      return null;
    };
    return [...results].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === null || y === null) return (x === null) - (y === null);
      return (typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true }) : x - y) * sort.dir;
    });
  }
  function drawResults() {
    const el = $('results');
    if (!parsed.steps.length || !batch.catalysts.length) { el.innerHTML = ''; return; }
    const list = sorted(), shown = showAllRes ? list : list.slice(0, SHOW);
    const done = results.filter(r => !r.missing.length).length;
    const arrow = col => (sort.col === col ? (sort.dir > 0 ? ' ▲' : ' ▼') : '');
    const cmpPath = Math.min(store.comparePath ?? 0, parsed.paths.length - 1);
    const noUL = parsed.direction === 'none' || parsed.direction === 'mixed';
    el.innerHTML = `
      <h4><i>5</i> Results <small>at 0 V vs RHE. U<sub>L</sub> is the limiting potential; the step that sets it is named beside it. Click a column to sort.</small></h4>
      ${noUL ? `<p class="fep-note warn">${parsed.direction === 'none' ? 'No step transfers H⁺ + e⁻, so there is no limiting potential: the table shows ΔG of every step.' : 'Some steps use H⁺ + e⁻ and others release them: a limiting potential is only given for paths that go one way.'}</p>` : ''}
      <div class="fep-bld-line fep-bat-opts">
        <label><input type="checkbox" data-all ${picked.size && picked.size === results.length ? 'checked' : ''}> tick all</label>
        <span>${picked.size} ticked · ${done} of ${results.length} complete</span>
        ${parsed.paths.length > 1 ? `<label>Compare along <select class="fep-sel fep-sel-xs" data-cmp>${parsed.paths.map((p, i) => `<option value="${i}" ${i === cmpPath ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
      </div>
      <div class="fep-bat-scroll"><table class="fep-bld-t fep-bat-res"><thead><tr><th></th><th data-sort="name">Catalyst${arrow('name')}</th>
        ${parsed.paths.map((p, i) => `<th data-sort="ul${i}" title="Limiting potential along ${esc(p.name)}">U<sub>L</sub> ${parsed.paths.length > 1 ? chem(p.name) : ''} (V)${arrow(`ul${i}`)}</th><th>Limiting step</th>`).join('')}
        ${parsed.paths.length > 1 ? `<th data-sort="best">Best path${arrow('best')}</th>` : ''}
        ${parsed.steps.map((s, i) => `<th data-sort="dg${i}" title="${esc(s.text)}">ΔG<sub>${i + 1}</sub>${arrow(`dg${i}`)}</th>`).join('')}
        <th>Missing</th></tr></thead><tbody>
      ${shown.map(r => `<tr data-r="${esc(r.name)}" class="${r.missing.length ? 'part' : ''}"><td><input type="checkbox" data-pickrow ${picked.has(r.name) ? 'checked' : ''}></td><td class="fep-bat-cat" title="${esc(r.name)}">${esc(r.name)}</td>
        ${r.paths.map((p, i) => `<td class="num ${r.best === i && parsed.paths.length > 1 ? 'best' : ''}">${fmt(p.UL, 2)}</td><td>${p.pds === null ? '' : `<small>${chem(parsed.paths[i].nodes[p.pds].label)} → ${chem(parsed.paths[i].nodes[p.pds + 1].label)}</small>`}</td>`).join('')}
        ${parsed.paths.length > 1 ? `<td>${r.best === null ? '' : `<small>${chem(parsed.paths[r.best].name)}</small>`}</td>` : ''}
        ${r.stepDG.map(v => `<td class="num">${fmt(v, 2)}</td>`).join('')}
        <td><small class="warn">${esc(r.missing.join(' '))}</small></td></tr>`).join('')}
      </tbody></table></div>
      ${list.length > shown.length ? `<button type="button" class="fep-btn fep-btn-s" data-allres>Show all ${list.length} catalysts</button>` : ''}
      <p class="fep-note">ΔG(step) = G(surface after) − G(surface before) + ΣG(molecules made) − ΣG(molecules used) − n·½G(H<sub>2</sub>), with n the (H⁺ + e⁻) pairs the step uses (computational hydrogen electrode, Nørskov et al., <i>J. Phys. Chem. B</i> <b>108</b>, 17886 (2004)). Reduction: U<sub>L</sub> = −max(ΔG/n); oxidation: U<sub>L</sub> = max(ΔG/n). Steps without H⁺ + e⁻ do not change with potential and do not enter U<sub>L</sub>.</p>`;
  }

  // ── Recompute and redraw ──────────────────────────────────────────────────
  function compute() {
    thermo = pathThermo(parsed, batch);
    results = batch.catalysts.map(c => computeCatalyst(parsed, batch, c, thermo));
    check = checkBatch(parsed, batch);
    [...picked].forEach(n => { if (!batch.catalysts.some(c => c.name === n)) picked.delete(n); });
    const missingMol = parsed.molecules.filter(m => num(batch.molecules[m]?.E) === null);
    const done = results.filter(r => !r.missing.length).length;
    status.textContent = !parsed.steps.length ? 'Type the reaction to begin.' : !parsed.ok ? 'The reaction has a problem: see the messages beside it.'
      : missingMol.length ? `Still needed: energy of ${missingMol.join(', ')}.` : !batch.catalysts.length ? 'Now drop the output files.' : `${done} of ${results.length} catalysts complete.`;
    const any = results.some(r => r.paths.some(p => p.complete));
    wrap.querySelectorAll('[data-save]').forEach(b => { b.disabled = !parsed.steps.length || (b.dataset.save === 'results' && !any); });
    wrap.querySelector('[data-diagrams]').disabled = !any; wrap.querySelector('[data-compare]').disabled = !any;
  }
  function all() { compute(); drawNetwork(); drawMolecules(); drawStates(); drawFiles(); drawResults(); }
  function numbers() { compute(); fillMolecules(); drawReport(); drawResults(); }

  let rxTimer = null;
  function setReaction(text, keep = true) {
    ({ parsed, batch } = makeBatch(text, keep ? batch : null));
    all();
  }

  // ── Events ────────────────────────────────────────────────────────────────
  wrap.addEventListener('input', e => {
    const t = e.target;
    if (t.matches('[data-rxtext]')) { clearTimeout(rxTimer); rxTimer = setTimeout(() => setReaction(t.value), 350); return; }
    if (t.dataset.mol) { const r = (batch.molecules[t.dataset.mol] ||= {}); r[t.dataset.f] = t.value === '' ? '' : Number(t.value); if (t.dataset.f === 'E') delete r.src; numbers(); return; }
    if (t.dataset.corr !== undefined && t.matches('[data-corr]')) { batch.states[t.dataset.corr].corr = t.value === '' ? '' : Number(t.value); numbers(); return; }
    if (t.matches('[data-ueq]')) { batch.ueq = num(t.value) ?? 'auto'; wrap.querySelector(`[name="fep-bat-ueq"][value="${num(t.value) === null ? 'auto' : 'typed'}"]`).checked = true; numbers(); return; }
    if (t.matches('[data-sample]')) { store.sample = t.value.trim() || 'Cu111'; fillNames(); return; }
    if (t.matches('[data-cell]')) {
      const c = batch.catalysts[Number(t.closest('tr').dataset.ci)]; if (!c) return;
      c.E[t.dataset.cell] = num(t.value); if (c.src) delete c.src[t.dataset.cell];
      t.closest('td').className = num(t.value) === null ? 'empty' : '';
      compute(); drawReport(); drawResults();
    }
  });
  wrap.addEventListener('change', async e => {
    const t = e.target;
    if (t.matches('[data-example]') && t.value !== '') { const text = EXAMPLES[Number(t.value)].text; batch.reaction = text; drawReaction(); setReaction(text); return; }
    if (t.matches('[data-tag]')) {
      const clean = t.value.trim().replace(/[^A-Za-z0-9.-]/g, ''), key = t.dataset.tag;
      const clash = parsed.states.some(s => s.key !== key && tagOf(s).toLowerCase() === clean.toLowerCase());
      if (!clean || clash) { say(clash ? `Another state is already called “${clean}”.` : 'A state needs a name of letters, digits or hyphens (no underscore: the underscore separates it from the catalyst).', 'warning'); t.value = batch.states[key].tag; return; }
      batch.states[key].tag = clean; t.value = clean; fillNames(); drawGrid(); return;
    }
    if (t.name === 'fep-bat-ueq') { batch.ueq = t.value === 'auto' ? 'auto' : num(wrap.querySelector('[data-ueq]').value) ?? 'auto'; numbers(); return; }
    if (t.matches('[data-vasp]')) { applyVaspEnergy(batch, t.value); all(); return; }
    if (t.matches('[data-pick], [data-pickdir]')) { const files = [...t.files].map(f => ({ file: f, path: f.webkitRelativePath || f.name })); t.value = ''; await takeFiles(files); return; }
    if (t.matches('[data-master]') && t.files[0]) { const f = t.files[0]; t.value = ''; await openMaster(f); return; }
    if (t.matches('[data-all]')) { picked.clear(); if (t.checked) results.forEach(r => picked.add(r.name)); drawResults(); return; }
    if (t.matches('[data-pickrow]')) { const n = t.closest('tr').dataset.r; if (t.checked) picked.add(n); else picked.delete(n); drawResults(); return; }
    if (t.matches('[data-cmp]')) store.comparePath = Number(t.value);
  });
  wrap.addEventListener('click', async e => {
    const b = e.target.closest('button, th[data-sort]'); if (!b) return;
    if (b.matches('th[data-sort]')) { const col = b.dataset.sort; sort = { col, dir: sort.col === col ? -sort.dir : 1 }; drawResults(); return; }
    if (b.dataset.freq) { freqDialog(b.dataset.freq, b.dataset.key); return; }
    if (b.matches('[data-demo]')) {
      try {
        const res = await fetch(new URL('examples/free_energy_batch_example.csv', document.baseURI));
        if (!res.ok) throw new Error('the example file is missing');
        ({ parsed, batch } = batchFromCsv(await res.text()));
        lastReport = null; picked.clear(); drawReaction(); all();
        say('Example loaded. Its energies are invented: they only show how the table works.', 'warning');
      } catch (err) { say(`Could not load the example: ${err.message}`, 'error'); }
      return;
    }
    if (b.matches('[data-copy]')) {
      const c = store.sample || 'Cu111';
      const text = [...parsed.states.map(s => `${c}_${tagOf(s)}.out`), '', ...parsed.states.map(s => `${c}_${tagOf(s)}_OUTCAR`), '', ...parsed.molecules.map(m => `${m}.out   or   ${m}_OUTCAR`)].join('\n');
      try { await navigator.clipboard.writeText(text); say('File names copied.'); } catch { say('Copying is not allowed here: select the names and copy them by hand.', 'warning'); }
      return;
    }
    if (b.matches('[data-addcat]')) {
      const inp = wrap.querySelector('[data-newcat]'), name = inp.value.trim();
      if (!name) { inp.focus(); return; }
      if (batch.catalysts.some(c => c.name === name)) { say(`“${name}” is already in the table.`, 'warning'); return; }
      batch.catalysts.push({ name, E: Object.fromEntries(parsed.states.map(s => [s.key, null])), src: {} });
      showAllGrid = true; compute(); drawFiles(); drawResults();
      wrap.querySelector(`tr[data-ci="${batch.catalysts.length - 1}"] input`)?.focus();
      return;
    }
    if (b.matches('[data-clear]')) { batch.catalysts = []; lastReport = null; picked.clear(); compute(); drawFiles(); drawResults(); return; }
    if (b.matches('[data-del]')) { batch.catalysts.splice(Number(b.closest('tr').dataset.ci), 1); compute(); drawFiles(); drawResults(); return; }
    if (b.matches('[data-allgrid]')) { showAllGrid = true; drawGrid(); return; }
    if (b.matches('[data-allres]')) { showAllRes = true; drawResults(); return; }
    if (b.dataset.save) { await save(b.dataset.save); return; }
    if (b.matches('[data-diagrams]')) { openDiagrams(); return; }
    if (b.matches('[data-compare]')) openCompare();
  });
  // Drop anywhere in the window
  wrap.addEventListener('dragover', e => { if (!parsed.steps.length) return; e.preventDefault(); wrap.querySelector('[data-drop]')?.classList.add('over'); });
  wrap.addEventListener('dragleave', e => { if (e.target === wrap || !wrap.contains(e.relatedTarget)) wrap.querySelector('[data-drop]')?.classList.remove('over'); });
  wrap.addEventListener('drop', async e => {
    e.preventDefault(); wrap.querySelector('[data-drop]')?.classList.remove('over');
    let files;
    try { files = await droppedFiles(e.dataTransfer); } catch { files = [...e.dataTransfer.files].map(f => ({ file: f, path: f.name })); }
    const master = files.length === 1 && /\.(csv|xlsx)$/i.test(files[0].path) ? files[0].file : null;
    if (master) { await openMaster(master); return; }
    if (!parsed.steps.length) { say('Type the reaction first: the file names are read against its states.', 'warning'); return; }
    await takeFiles(files);
  });

  async function takeFiles(files) {
    if (!files.length) return;
    if (!parsed.ok) { say('Fix the reaction first: the file names are read against its states.', 'warning'); return; }
    const tags = parsed.states.map(s => ({ key: s.key, tag: tagOf(s) }));
    const matched = matchFiles(files.map(f => f.path), tags, parsed.molecules);
    const items = [];
    for (let i = 0; i < files.length; i++) {
      const item = { path: files[i].path };
      if (matched[i].kind !== 'unmatched') {
        try { item.read = readEnergy(await fileText(files[i].file), { vaspEnergy: batch.vaspEnergy }); } catch (err) { item.error = err.message; }
        if (i % 15 === 0) { status.textContent = `Reading file ${i + 1} of ${files.length}…`; await new Promise(r => setTimeout(r)); }
      }
      items.push(item);
    }
    const rep = addFiles(parsed, batch, items);
    lastReport = { ...rep, total: files.length };
    batch.catalysts.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    all();
    const n = rep.added + rep.replaced;
    say(n || rep.molecules ? `${n} surface energ${n === 1 ? 'y' : 'ies'} and ${rep.molecules} molecule${rep.molecules === 1 ? '' : 's'} read for ${batch.catalysts.length} catalyst${batch.catalysts.length === 1 ? '' : 's'}.${rep.unmatched.length + rep.problems.length ? ` ${rep.unmatched.length + rep.problems.length} file(s) were left out: see the list.` : ''}` : 'None of these files matched a state or molecule of the reaction: check the names against the list in step 3.', n || rep.molecules ? 'success' : 'warning');
  }

  async function openMaster(file) {
    try {
      let got;
      if (/\.xlsx$/i.test(file.name)) { const { default: JSZip } = await import('jszip'); got = await batchFromWorkbook(JSZip, await file.arrayBuffer()); }
      else got = batchFromCsv(await file.text());
      ({ parsed, batch } = got);
      lastReport = null; picked.clear(); showAllGrid = false; showAllRes = false;
      drawReaction(); all();
      say(`Opened ${file.name}: ${parsed.steps.length} steps, ${batch.catalysts.length} catalyst${batch.catalysts.length === 1 ? '' : 's'}.`);
    } catch (err) { say(`${file.name}: ${err.message}`, 'error'); }
  }

  async function save(kind) {
    const stamp = 'free_energy_batch';
    if (kind === 'csv') { downloadBlob(new Blob([`\uFEFF${batchToCsv(parsed, batch)}`], { type: 'text/csv' }), `${stamp}.csv`); say(`Master file saved: ${batch.catalysts.length} catalysts, ${parsed.states.length} states.`); return; }
    if (kind === 'results') { downloadBlob(new Blob([`\uFEFF${tableToCsv(resultsTable(parsed, results))}`], { type: 'text/csv' }), `${stamp}_results.csv`); say('Results saved.'); return; }
    try {
      const { default: JSZip } = await import('jszip');
      const blob = await batchToWorkbook(JSZip, parsed, batch, results).generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      downloadBlob(blob, `${stamp}.xlsx`); say('Master workbook saved.');
    } catch (err) { say(`Could not write the workbook: ${err.message}`, 'error'); }
  }

  const chosen = () => { const list = results.filter(r => picked.has(r.name)); return list.length ? list : results; };
  function openDiagrams() {
    const list = chosen().filter(r => r.paths.some(p => p.complete));
    if (!list.length) { say('No catalyst has all energies of a path yet.', 'warning'); return; }
    if (list.length > 12) { say(`${list.length} diagrams at once is too many: tick up to 12 catalysts, or use “Compare ticked” for one diagram with a line per catalyst.`, 'warning'); return; }
    const specs = list.map(r => ({ name: r.name, spec: diagramFor(parsed, r) })).filter(x => x.spec);
    close(); onDiagrams(specs);
  }
  function openCompare() {
    const pi = Math.min(store.comparePath ?? 0, parsed.paths.length - 1);
    const list = chosen().filter(r => r.paths[pi]?.complete);
    if (list.length < 2) { say('Compare needs at least two catalysts with all energies of this path.', 'warning'); return; }
    if (list.length > 30) { say(`${list.length} lines in one diagram cannot be read: tick up to 30 catalysts (sort by U_L to find the best ones).`, 'warning'); return; }
    const spec = compareRows(parsed, list, pi);
    close(); onCompare({ name: `compare ${parsed.paths[pi].name === 'main' ? '' : parsed.paths[pi].name} (${list.length})`.replace(/\s+/g, ' '), spec });
  }

  /** Paste frequencies (cm⁻¹ or THz): the correction becomes ZPE + ∫Cp dT − TS (harmonic), as in the ZPE & TS Calculator. */
  function freqDialog(where, key) {
    wrap.querySelector('.fep-bld-freq')?.remove();
    const name = where === 'mol' ? key : parsed.states.find(s => s.key === key)?.label || key;
    const box = document.createElement('div');
    box.className = 'fep-bld-freq';
    box.innerHTML = `<b>Frequencies of ${chem(name)}</b>
      <textarea rows="5" placeholder="Numbers separated by spaces, commas or new lines"></textarea>
      <div class="fep-bld-line"><label><input type="radio" name="fu" value="cm" checked> cm⁻¹</label><label><input type="radio" name="fu" value="thz"> THz</label>
        <label>T <input class="fep-inp fep-inp-sm" type="number" value="298.15" step="any" data-t> K</label></div>
      <div class="fep-bld-freq-out"></div>
      <div class="fep-bld-freq-warn" role="status"></div>
      <div class="fep-bld-line"><button type="button" class="fep-btn fep-btn-s" data-cancel>Cancel</button><button type="button" class="fep-btn fep-btn-p" data-use disabled>Use</button></div>
      <p class="fep-note">Harmonic approximation: suitable for adsorbates. For free molecules it leaves out rotation, translation and pressure, so take their corrections from tables or an ideal-gas calculation.</p>`;
    wrap.querySelector('.fep-bld-win').appendChild(box);
    const ta = box.querySelector('textarea'), out = box.querySelector('.fep-bld-freq-out'), warn = box.querySelector('.fep-bld-freq-warn'), use = box.querySelector('[data-use]');
    let value = null;
    const calc = () => {
      out.textContent = ''; warn.textContent = ''; use.disabled = true;
      if (!ta.value.trim()) return;
      try {
        const r = correctionFromFrequencies(ta.value, box.querySelector('[data-t]').value, box.querySelector('[name="fu"]:checked').value);
        value = r.value; out.textContent = r.text; warn.textContent = r.warning; use.disabled = false;
      } catch (err) { out.textContent = err.message; }
    };
    box.addEventListener('input', e => { e.stopPropagation(); calc(); }); box.addEventListener('change', e => { e.stopPropagation(); calc(); });
    box.addEventListener('click', e => e.stopPropagation());
    box.querySelector('[data-cancel]').addEventListener('click', () => box.remove());
    use.addEventListener('click', () => {
      const v = +value.toFixed(4);
      if (where === 'mol') (batch.molecules[key] ||= {}).corr = v; else batch.states[key].corr = v;
      box.remove(); compute(); drawMolecules(); drawStates(); drawResults();
    });
    ta.focus();
  }

  drawReaction(); all();
  if (!batch.reaction) wrap.querySelector('[data-rxtext]')?.focus();
  return { close, takeFiles, get batch() { return batch; }, get results() { return results; } };
}
