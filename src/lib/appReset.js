// ─────────────────────────────────────────────────────────────────────────────
// "Reset app": delete what this app keeps in the browser and reload with the defaults.
// Two levels:
//   look — layout & look only (theme, text size, comfort, panel widths, toolbar
//          positions, viewer style). Your work, undo history and saved templates stay.
//   all  — everything this version stored: localStorage, sessionStorage, IndexedDB
//          and the assistant's downloaded model.
// Data of version 1.0.0 (same web address, see ownStorage.js) is never touched.
// Files on the computer and downloaded project files are never touched.
// ─────────────────────────────────────────────────────────────────────────────

import { ADOPTED, isOwnCache, isOwnName, OWN_DATABASES } from './ownStorage.js';

/** Saved content that "layout & look only" keeps: open work and what the user built. */
export const KEEP_ON_LOOK_RESET = Object.freeze([
  'pk-dos-templates-v1', 'pk-orbital-metrics-templates-v1', 'pk-descriptor-templates', 'pk-atom-colour-templates', 'pk-studio-templates-v1', 'padarthkhoj-pdos-group-library',
  'pk-dataplotter-v1', 'pk-dataplotter-templates-v1', 'pk-dataplotter-recipes-v1',
  'pk-figmaker-doc-v1', 'pk-figmaker-fav-v1', 'pk-figmaker-myshapes-v1', 'pk-figmaker-templates-v1',
]);

/** Keys to delete from localStorage for a reset of the given mode ('look' | 'all'). */
export function planReset(keys, mode) {
  const list = [...keys].filter(k => isOwnName(k) && k !== ADOPTED);   // ADOPTED stays: a reset must not copy the 1.0.0 look again
  if (mode === 'all') return list;
  if (mode !== 'look') throw new Error(`unknown reset mode: ${mode}`);
  return list.filter(k => !KEEP_ON_LOOK_RESET.includes(k));
}

function storageKeys(storage) {
  const out = [];
  try { for (let i = 0; i < storage.length; i++) out.push(storage.key(i)); } catch { /* storage blocked */ }
  return out;
}

/** Remove the planned localStorage keys (and, for 'all', all sessionStorage). Synchronous. */
export function clearStorage(mode, env = globalThis) {
  const summary = { localStorage: 0, sessionStorage: 0 };
  const local = env.localStorage;
  if (local) for (const k of planReset(storageKeys(local), mode)) { try { local.removeItem(k); summary.localStorage++; } catch { /* ignore */ } }
  if (mode === 'all' && env.sessionStorage) {
    for (const k of storageKeys(env.sessionStorage).filter(isOwnName)) { try { env.sessionStorage.removeItem(k); summary.sessionStorage++; } catch { /* ignore */ } }
  }
  return summary;
}

/** For 'all': delete this version's databases and the assistant's downloaded model. Never throws. */
export async function clearAsyncStores(env = globalThis) {
  const summary = { indexedDB: 0, caches: 0 };
  try {
    const dbs = (await env.indexedDB?.databases?.()) || [];
    await Promise.all(dbs.filter(d => OWN_DATABASES.includes(d.name)).map(d => new Promise(res => {
      const req = env.indexedDB.deleteDatabase(d.name);
      req.onsuccess = req.onerror = req.onblocked = () => { summary.indexedDB++; res(); };
    })));
  } catch { /* not supported */ }
  try {
    const names = ((await env.caches?.keys?.()) || []).filter(isOwnCache);
    await Promise.all(names.map(n => env.caches.delete(n)));
    summary.caches = names.length;
  } catch { /* not supported */ }
  return summary;
}

const RESET_PARAM = 'pk-reset';

/**
 * Call first thing on start-up. Pages may save state while unloading, so the storage
 * clear runs (again) on the fresh load, before anything reads it. Returns the mode or null.
 */
export function applyPendingReset(env = globalThis) {
  let url;
  try { url = new URL(env.location.href); } catch { return null; }
  const mode = url.searchParams.get(RESET_PARAM);
  if (mode !== 'look' && mode !== 'all') return null;
  clearStorage(mode, env);
  url.searchParams.delete(RESET_PARAM); url.hash = '';
  try { env.history.replaceState(null, '', url.pathname + url.search); } catch { /* ignore */ }
  return mode;
}

/** Open the confirm dialog. Resolves after the user cancels (the page reloads on reset). */
export function openResetDialog() {
  document.querySelector('.pk-reset-backdrop')?.remove();
  const wrap = document.createElement('div');
  wrap.className = 'pk-reset-backdrop';
  wrap.innerHTML = `
    <div class="pk-reset-dialog" role="alertdialog" aria-modal="true" aria-labelledby="pk-reset-title" aria-describedby="pk-reset-desc">
      <header>
        <span class="pk-reset-ico" aria-hidden="true">⟲</span>
        <div><h2 id="pk-reset-title">Reset the app</h2>
        <p id="pk-reset-desc">Clears what this app saved in this browser, then reloads it with the default look. This can't be undone.</p></div>
      </header>
      <div class="pk-reset-options">
        <section>
          <h3>Layout &amp; look only</h3>
          <p>Theme, text size, comfort settings, panel widths, toolbar positions and 3D view style.</p>
          <p class="pk-reset-keep">Keeps your open work, undo history and saved templates.</p>
          <button type="button" class="pk-reset-btn" data-mode="look">Reset layout &amp; look</button>
        </section>
        <section class="danger">
          <h3>Delete all data</h3>
          <p>Everything above, plus open work and autosaves, undo history, drawn axes, saved plot and colour templates.</p>
          <p class="pk-reset-keep">Files on your computer, downloaded project files and version 1.0.0 are not touched.</p>
          <button type="button" class="pk-reset-btn danger" data-mode="all">Delete everything</button>
        </section>
      </div>
      <footer><button type="button" class="pk-reset-cancel">Cancel</button></footer>
    </div>`;
  document.body.append(wrap);
  const prevFocus = document.activeElement;
  const close = () => { wrap.remove(); window.removeEventListener('keydown', onKey, true); prevFocus?.focus?.(); };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
  wrap.querySelector('.pk-reset-cancel').addEventListener('click', close);
  wrap.querySelectorAll('[data-mode]').forEach(btn => btn.addEventListener('click', async () => {
    wrap.querySelectorAll('button').forEach(b => { b.disabled = true; });
    btn.textContent = 'Resetting…';
    const mode = btn.dataset.mode;
    clearStorage(mode);
    if (mode === 'all') await clearAsyncStores();
    const url = new URL(location.href);
    url.searchParams.set(RESET_PARAM, mode); url.hash = '';
    location.replace(url.toString());
  }));
  wrap.querySelector('.pk-reset-cancel').focus();
}
