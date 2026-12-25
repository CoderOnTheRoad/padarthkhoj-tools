// ─────────────────────────────────────────────────────────────────────────────
// "Save as" window shared by the structure tools: pick a format, see exactly
// what that format cannot keep, give a vacuum box when a molecule needs a cell,
// then download one file (or a ZIP for several structures).
// ─────────────────────────────────────────────────────────────────────────────
import { SAVE_FORMATS, lossesFor, needsBox, writeStructure, FORMAT_LABELS } from './structureFormats.js';

const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LEVEL = { lost: 'Lost', changed: 'Changed', note: 'Note' };
let lastFormat = 'cif', lastVacuum = 7.5;

function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const baseName = name => String(name || 'structure').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'structure';

/** What saving every item as `target` loses, merged: [{ level, text, count }]. */
export function mergedLosses(items, target) {
  const map = new Map();
  for (const it of items) for (const l of lossesFor(it.model, target)) {
    // Same kind of loss in several files: group by the text before any number
    const key = `${l.level}|${items.length > 1 ? l.text.replace(/\d+(\.\d+)?/g, '#').replace(/\(.*?\)/g, '') : l.text}`;
    if (!map.has(key)) map.set(key, { ...l, count: 0 }); map.get(key).count++;
  }
  return [...map.values()];
}

/**
 * Open the window.
 * @param items  [{ name, model }]  structures in the common model (structureFormats.js)
 * @param opts   { title, zipName }
 */
export function openSaveAs(items, { title = 'Save as', zipName = 'structures' } = {}) {
  if (!items?.length) return null;
  const many = items.length > 1;
  const wrap = document.createElement('div');
  wrap.className = 'pk-saveas';
  wrap.innerHTML = `<div class="pk-saveas-win" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header><b>${esc(title)}</b><span>${many ? `${items.length} structures` : esc(items[0].name)}${!many && items[0].model.source ? ` · read as ${esc(FORMAT_LABELS[items[0].model.source] || items[0].model.source)}` : ''}</span><button type="button" class="pk-saveas-x" title="Close (Esc)">×</button></header>
    <div class="pk-saveas-body">
      <fieldset class="pk-saveas-formats"><legend>Format</legend>${SAVE_FORMATS.map(f => `<label data-format="${f.key}"><input type="radio" name="pk-saveas-fmt" value="${f.key}"><span>${esc(f.label)}</span><small>${f.ext}</small><em data-count></em></label>`).join('')}</fieldset>
      <div class="pk-saveas-side">
        <div class="pk-saveas-box" hidden><label>Vacuum around the molecule <input type="number" min="0" max="50" step="0.5" data-vacuum> Å on each side</label><small>This format needs a unit cell; the box is the molecule's size plus this vacuum on both sides.</small></div>
        <h4>What this format keeps</h4>
        <ul class="pk-saveas-loss" aria-live="polite"></ul>
        ${many ? '' : '<label class="pk-saveas-name">File name <input type="text" data-name spellcheck="false"></label>'}
      </div>
    </div>
    <footer><span class="pk-saveas-err" role="alert"></span><button type="button" class="pk-saveas-btn" data-cancel>Cancel</button><button type="button" class="pk-saveas-btn pk-saveas-go" data-save>${many ? 'Save ZIP' : 'Save'}</button></footer>
  </div>`;
  document.body.appendChild(wrap);
  const $ = s => wrap.querySelector(s);
  const vac = $('[data-vacuum]'); vac.value = lastVacuum;
  const nameBox = $('[data-name]');
  let fmt = SAVE_FORMATS.some(f => f.key === lastFormat) ? lastFormat : 'cif';
  let nameEdited = false;

  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  $('.pk-saveas-x').addEventListener('click', close);
  $('[data-cancel]').addEventListener('click', close);
  wrap.addEventListener('pointerdown', e => { if (e.target === wrap) close(); });

  // Counts of what is lost, per format
  for (const f of SAVE_FORMATS) {
    const lost = mergedLosses(items, f.key).filter(l => l.level === 'lost').length;
    const em = wrap.querySelector(`[data-format="${f.key}"] [data-count]`);
    em.textContent = lost ? `${lost} lost` : 'keeps all';
    em.className = lost ? 'lost' : 'ok';
  }

  function render() {
    wrap.querySelectorAll('[data-format]').forEach(l => { const on = l.dataset.format === fmt; l.classList.toggle('on', on); l.querySelector('input').checked = on; });
    const f = SAVE_FORMATS.find(x => x.key === fmt);
    const boxes = items.filter(it => needsBox(it.model, fmt)).length;
    $('.pk-saveas-box').hidden = !boxes;
    if (boxes && many) $('.pk-saveas-box small').textContent = `${boxes} of the ${items.length} structures are molecules without a cell; each gets a box of its size plus this vacuum on both sides.`;
    const list = mergedLosses(items, fmt);
    $('.pk-saveas-loss').innerHTML = list.length
      ? list.map(l => `<li class="${l.level}"><b>${LEVEL[l.level]}</b><span>${esc(l.text)}${many && l.count < items.length ? ` <i>(${l.count} of ${items.length} files)</i>` : ''}</span></li>`).join('')
      : '<li class="ok"><b>Kept</b><span>Everything in the structure is kept.</span></li>';
    if (nameBox && !nameEdited) nameBox.value = baseName(items[0].name) + f.ext;
    else if (nameBox) nameBox.value = nameBox.value.replace(/\.(cif|vasp|in|xsf|xyz|mol)$/i, '') + f.ext;
    $('.pk-saveas-err').textContent = '';
  }
  wrap.querySelectorAll('[data-format] input').forEach(r => r.addEventListener('change', () => { fmt = r.value; render(); }));
  nameBox?.addEventListener('input', () => { nameEdited = true; });

  $('[data-save]').addEventListener('click', async () => {
    const vacuum = Number(vac.value);
    if (!$('.pk-saveas-box').hidden && !(vacuum >= 0)) { $('.pk-saveas-err').textContent = 'Give the vacuum in Å (0 or more).'; vac.focus(); return; }
    try {
      if (!many) {
        const { text } = writeStructure(items[0].model, fmt, { vacuum });
        download(new Blob([text], { type: 'text/plain' }), (nameBox.value.trim() || baseName(items[0].name) + SAVE_FORMATS.find(x => x.key === fmt).ext));
      } else {
        const { default: JSZip } = await import('jszip');
        const zip = new JSZip(), used = new Set();
        for (const it of items) {
          const { text, ext } = writeStructure(it.model, fmt, { vacuum });
          let n = baseName(it.name) + ext, k = 2;
          while (used.has(n)) n = `${baseName(it.name)}_${k++}${ext}`;
          used.add(n); zip.file(n, text);
        }
        download(await zip.generateAsync({ type: 'blob' }), `${zipName}_${fmt}.zip`);
      }
      lastFormat = fmt; lastVacuum = vacuum >= 0 ? vacuum : lastVacuum;
      close();
    } catch (err) { $('.pk-saveas-err').textContent = err.message; }
  });
  render();
  wrap.querySelector(`[data-format="${fmt}"] input`).focus();
  return wrap;
}
