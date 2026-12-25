// ─────────────────────────────────────────────────────────────────────────────
// ΔG builder window for the Free Energy Diagram Studio: QE outputs or typed
// energies → free energies of every state (computational hydrogen electrode).
// The inputs are kept on the diagram (state.builder), so the window reopens as it was left.
// ─────────────────────────────────────────────────────────────────────────────
import { adsorbateFromFiles, buildFreeEnergies, formatComp, parseStateLabel, qeOutputSummary } from '../lib/freeEnergyBuilder.js';
import { parseQEOutput } from '../lib/qeParser.js';
import { correctionFromFrequencies } from '../lib/zpeTs.js';
import { downloadBlob } from '../lib/freeEnergyExport.js';

const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const fmt = (v, d = 4) => (v === null || v === undefined || !Number.isFinite(v) ? '' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(d));
const QE_ACCEPT = '.out,.pwo,.log,.txt';

export function defaultBuilder() { return { slab: {}, gases: {}, systems: {}, refKey: null }; }

/**
 * @param host     element to put the window in (the page container)
 * @param opts     { state, states:[{key,label,path,step}], mainPath, onApply(result) }
 */
export function openFreeEnergyBuilder(host, { state, states, mainPath, onApply }) {
  state.builder ||= defaultBuilder();
  const B = state.builder;
  B.slab ||= {}; B.gases ||= {}; B.systems ||= {};
  const firstMain = states.filter(s => s.path === mainPath).sort((a, b) => a.step - b.step)[0] || states[0];
  if (!B.refKey || !states.some(s => s.key === B.refKey)) B.refKey = firstMain?.key || null;

  const wrap = document.createElement('div');
  wrap.className = 'fep-bld';
  wrap.innerHTML = `<div class="fep-bld-win" role="dialog" aria-label="ΔG builder">
    <header><div><b>ΔG builder</b><span>Free energies from DFT total energies (computational hydrogen electrode, 0 V vs RHE)</span></div><button type="button" class="fep-bld-x" title="Close">×</button></header>
    <div class="fep-bld-body"></div>
    <footer>
      <label class="fep-bld-force" hidden><input type="checkbox" data-force> Apply even though the atoms do not balance</label>
      <span class="fep-bld-status"></span>
      <button type="button" class="fep-btn fep-btn-s" data-csv title="Every term of every state, for the supporting information">Download table (CSV)</button>
      <button type="button" class="fep-btn fep-btn-p" data-apply>Use these ΔG values</button>
    </footer></div>`;
  host.appendChild(wrap);
  const body = wrap.querySelector('.fep-bld-body');
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.querySelector('.fep-bld-x').addEventListener('click', close);
  wrap.addEventListener('pointerdown', e => { if (e.target === wrap) close(); });

  const compute = () => buildFreeEnergies(states, { slab: B.slab, gases: B.gases, systems: B.systems, refKey: B.refKey });

  const fileCell = (where, key) => `<label class="fep-bld-file" title="Read the final total energy from a QE output (pw.x)">QE output…<input type="file" accept="${QE_ACCEPT}" data-file="${where}" data-key="${esc(key)}" hidden></label>`;
  const fileNote = rec => (rec?.file ? `<small class="fep-bld-src ${rec.converged === false ? 'warn' : ''}" title="${esc(rec.file)}">${esc(rec.file)}${rec.converged === false ? ' · not converged?' : ''}</small>` : '');
  const freqBtn = (where, key) => `<button type="button" class="fep-bld-nu" data-freq="${where}" data-key="${esc(key)}" title="Work out ZPE + ∫Cp − TS from vibrational frequencies (harmonic, 298.15 K)">ν</button>`;

  function render() {
    const out = compute();
    const byKey = new Map(out.results.map(r => [r.key, r]));
    const infos = new Map(states.map(s => { try { return [s.key, parseStateLabel(s.label)]; } catch { return [s.key, null]; } }));
    const gasRows = out.gasesNeeded.sort((a, b) => (a === 'H2' ? -1 : b === 'H2' ? 1 : a.localeCompare(b)));
    body.innerHTML = `
      <section>
        <h4>Clean surface</h4>
        <div class="fep-bld-line">
          <label>E <input class="fep-inp" type="number" step="any" data-slab="E" value="${B.slab.E ?? ''}" placeholder="eV"></label> eV
          ${fileCell('slab', 'slab')} ${fileNote(B.slab)}
          ${B.slab.comp ? `<small>${esc(formatComp(B.slab.comp))}</small>` : ''}
        </div>
      </section>
      <section>
        <h4>Gas references <small>G = E + correction (ZPE + ∫Cp − TS, or your own)</small></h4>
        <table class="fep-bld-t"><thead><tr><th>Gas</th><th>E (eV)</th><th>Correction (eV)</th><th>G (eV)</th><th></th></tr></thead><tbody>
        ${gasRows.map(g => { const r = B.gases[g] || {}; const G = num(r.E) !== null ? num(r.E) + (num(r.corr) || 0) : null; return `<tr>
          <td><b>${esc(g)}</b></td>
          <td><input class="fep-inp" type="number" step="any" data-gas="${esc(g)}" data-f="E" value="${r.E ?? ''}"></td>
          <td><input class="fep-inp" type="number" step="any" data-gas="${esc(g)}" data-f="corr" value="${r.corr ?? ''}" placeholder="0">${freqBtn('gas', g)}</td>
          <td class="num">${fmt(G)}</td>
          <td>${fileCell('gas', g)} ${fileNote(r)}</td></tr>`; }).join('')}
        </tbody></table>
      </section>
      <section>
        <h4>States <small>ΔG relative to <select class="fep-sel fep-sel-xs" data-ref>${states.map(s => `<option value="${esc(s.key)}" ${s.key === B.refKey ? 'selected' : ''}>${esc(s.label)} (${esc(s.path)}, ${s.step})</option>`).join('')}</select></small></h4>
        <table class="fep-bld-t"><thead><tr><th>Path</th><th>Step</th><th>State</th><th>Adsorbed</th><th>E (eV)</th><th>Correction (eV)</th><th>H⁺/e⁻ left</th><th>ΔG (eV)</th><th></th></tr></thead><tbody>
        ${states.map(s => {
          const info = infos.get(s.key), r = byKey.get(s.key), sys = B.systems[s.key] || {};
          const needsE = info?.adsorbates.length;
          let check = '';
          if (needsE && sys.comp && B.slab.comp) {
            const ads = adsorbateFromFiles(sys.comp, B.slab.comp);
            const want = formatComp(info.adsorbed), got = ads ? formatComp(ads) : 'fewer atoms than the clean surface';
            check = `<small class="${got === want ? 'ok' : 'warn'}" title="Atoms in the file minus the clean surface">${got === want ? '✓ file matches' : `file has ${esc(got)}`}</small>`;
          }
          return `<tr class="${s.key === B.refKey ? 'ref' : ''}">
            <td>${esc(s.path)}</td><td class="num">${s.step}</td><td>${esc(s.label)}</td>
            <td>${info ? (needsE ? esc(formatComp(info.adsorbed)) : '<small>clean surface</small>') : '<small class="warn">label?</small>'}</td>
            <td>${needsE ? `<input class="fep-inp" type="number" step="any" data-sys="${esc(s.key)}" data-f="E" value="${sys.E ?? ''}">` : '<small>—</small>'}</td>
            <td>${needsE ? `<input class="fep-inp" type="number" step="any" data-sys="${esc(s.key)}" data-f="corr" value="${sys.corr ?? ''}" placeholder="0">${freqBtn('sys', s.key)}` : '<small>—</small>'}</td>
            <td class="num">${r ? r.pairs : ''}</td>
            <td class="num"><b>${r ? fmt(r.dG, 3) : ''}</b></td>
            <td>${needsE ? `${fileCell('sys', s.key)} ${fileNote(sys)} ${check}` : ''}</td></tr>`;
        }).join('')}
        </tbody></table>
      </section>
      ${out.missing.length || out.balance.issues.length ? `<section class="fep-bld-msgs">
        ${out.missing.length ? `<p><b>Still needed:</b> ${out.missing.map(esc).join(' · ')}</p>` : ''}
        ${out.balance.issues.map(t => `<p class="warn">${esc(t)}</p>`).join('')}
      </section>` : ''}
      <p class="fep-note">G(state) = E(surface + adsorbates) + correction + Σ G(gas) + (H⁺/e⁻ left) × ½G(H₂). Labels set the chemistry: <code>*COOH</code> is adsorbed, <code>CO2 + *</code> is a gas over the clean surface, <code>*O + C2H4</code> mixes both. Write every state so that its atoms (other than H) add up the same.</p>`;
    const ready = !out.missing.length && out.results.length && out.results.every(r => r.dG !== null);
    const forceBox = wrap.querySelector('.fep-bld-force');
    forceBox.hidden = !(ready && !out.balance.ok);
    const force = forceBox.querySelector('input').checked;
    wrap.querySelector('[data-apply]').disabled = !ready || (!out.balance.ok && !force);
    wrap.querySelector('.fep-bld-status').textContent = ready ? `${out.results.length} states · ${out.direction === 'none' ? 'no H⁺/e⁻ transfer' : out.direction}` : `${out.missing.length} input${out.missing.length === 1 ? '' : 's'} missing`;
  }

  // Typing a number recomputes without rebuilding the table (focus stays where it is)
  const updateResults = () => {
    const keep = document.activeElement, sel = keep?.matches?.('input') ? { key: keep.dataset.sys || keep.dataset.gas || keep.dataset.slab, f: keep.dataset.f, pos: keep.selectionStart } : null;
    render();
    if (sel) {
      const again = [...body.querySelectorAll('input')].find(i => (i.dataset.sys || i.dataset.gas || i.dataset.slab) === sel.key && i.dataset.f === sel.f);
      if (again) { again.focus(); try { again.setSelectionRange(sel.pos, sel.pos); } catch { /* number inputs */ } }
    }
  };
  body.addEventListener('change', async e => {
    const t = e.target;
    if (t.dataset.file && t.files?.[0]) {
      const file = t.files[0];
      try {
        const sum = qeOutputSummary(parseQEOutput(await file.text()));
        const rec = { E: +sum.E.toFixed(6), file: file.name, comp: sum.comp, converged: sum.converged };
        if (t.dataset.file === 'slab') Object.assign(B.slab, rec);
        else if (t.dataset.file === 'gas') B.gases[t.dataset.key] = { ...(B.gases[t.dataset.key] || {}), ...rec };
        else B.systems[t.dataset.key] = { ...(B.systems[t.dataset.key] || {}), ...rec };
      } catch (err) { alertIn(`${file.name}: ${err.message}`); }
      render(); return;
    }
    if (t.matches('[data-ref]')) { B.refKey = t.value; render(); }
  });
  body.addEventListener('input', e => {
    const t = e.target, v = t.value === '' ? '' : Number(t.value);
    if (t.dataset.slab) { B.slab.E = v; B.slab.file = ''; }
    else if (t.dataset.gas) { const r = (B.gases[t.dataset.gas] ||= {}); r[t.dataset.f] = v; if (t.dataset.f === 'E') r.file = ''; }
    else if (t.dataset.sys) { const r = (B.systems[t.dataset.sys] ||= {}); r[t.dataset.f] = v; if (t.dataset.f === 'E') { r.file = ''; r.comp = null; } }
    else return;
    updateResults();
  });
  body.addEventListener('click', e => {
    const b = e.target.closest('[data-freq]'); if (!b) return;
    freqDialog(b.dataset.freq, b.dataset.key);
  });
  wrap.querySelector('[data-force]').addEventListener('change', render);
  wrap.querySelector('[data-apply]').addEventListener('click', () => { const out = compute(); onApply(out); close(); });
  wrap.querySelector('[data-csv]').addEventListener('click', () => {
    const out = compute(), q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['path', 'step', 'state', 'E_surface_or_system_eV', 'correction_eV', 'gas_terms', 'H+/e- pairs left', 'pair_term_eV', 'G_eV', 'dG_eV'].join(',')];
    out.results.forEach(r => {
      const sys = B.systems[r.key] || {}, gasParts = r.parts.filter(p => /\(g\)/.test(p[0])).map(p => `${p[0]} ${p[1].toFixed(6)}`).join('; ');
      const pair = r.parts.find(p => /½H2/.test(p[0]));
      lines.push([r.path, r.step, q(r.label), r.parts[0] ? (num(sys.E) ?? num(B.slab.E) ?? '') : '', num(sys.corr) ?? '', q(gasParts), r.pairs, pair ? pair[1].toFixed(6) : 0, r.G === null ? '' : r.G.toFixed(6), r.dG === null ? '' : r.dG.toFixed(6)].join(','));
    });
    lines.push('', 'gas,E_eV,correction_eV,G_eV,source');
    out.gasesNeeded.forEach(g => { const r = B.gases[g] || {}; lines.push([g, r.E ?? '', r.corr ?? '', num(r.E) !== null ? (num(r.E) + (num(r.corr) || 0)).toFixed(6) : '', q(r.file || 'typed')].join(',')); });
    lines.push('', `clean surface,${B.slab.E ?? ''},,,${q(B.slab.file || 'typed')}`);
    downloadBlob(new Blob([lines.join('\n')], { type: 'text/csv' }), 'free_energy_builder.csv');
  });

  function alertIn(text) {
    const p = document.createElement('p'); p.className = 'warn fep-bld-alert'; p.textContent = text;
    body.prepend(p); setTimeout(() => p.remove(), 6000);
  }

  /** Paste frequencies (THz or cm⁻¹): the correction becomes ZPE + ∫Cp − TS at 298.15 K (harmonic). */
  function freqDialog(where, key) {
    const box = document.createElement('div');
    box.className = 'fep-bld-freq';
    box.innerHTML = `<b>Frequencies for ${esc(where === 'gas' ? `${key}(g)` : states.find(s => s.key === key)?.label || key)}</b>
      <textarea rows="5" placeholder="One or more numbers, separated by spaces, commas or new lines"></textarea>
      <div class="fep-bld-line"><label><input type="radio" name="fu" value="cm" checked> cm⁻¹</label><label><input type="radio" name="fu" value="thz"> THz</label>
        <label>T <input class="fep-inp fep-inp-sm" type="number" value="298.15" step="any" data-t> K</label>
        <span class="fep-bld-freq-out"></span></div>
      <div class="fep-bld-freq-warn" role="status"></div>
      <div class="fep-bld-line"><button type="button" class="fep-btn fep-btn-s" data-cancel>Cancel</button><button type="button" class="fep-btn fep-btn-p" data-use disabled>Use</button></div>
      <p class="fep-note">Harmonic approximation (as in the ZPE &amp; TS Calculator): fine for adsorbates. For gases, ideal-gas corrections (rotations, translations, pressure) are usually taken from tables instead.</p>`;
    wrap.querySelector('.fep-bld-win').appendChild(box);
    const ta = box.querySelector('textarea'), outEl = box.querySelector('.fep-bld-freq-out'), warn = box.querySelector('.fep-bld-freq-warn'), use = box.querySelector('[data-use]');
    let value = null;
    const calc = () => {
      outEl.textContent = ''; warn.textContent = ''; use.disabled = true;
      if (!ta.value.trim()) return;
      try {
        const r = correctionFromFrequencies(ta.value, box.querySelector('[data-t]').value, box.querySelector('[name="fu"]:checked').value);
        value = r.value; outEl.textContent = r.text; warn.textContent = r.warning; use.disabled = false;
      } catch (err) { outEl.textContent = err.message; }
    };
    box.addEventListener('input', calc); box.addEventListener('change', calc);
    box.querySelector('[data-cancel]').addEventListener('click', () => box.remove());
    use.addEventListener('click', () => {
      const rec = where === 'gas' ? (B.gases[key] ||= {}) : (B.systems[key] ||= {});
      rec.corr = +value.toFixed(4); box.remove(); render();
    });
    ta.focus();
  }

  render();
  return { close };
}

