// Figure Maker autosave. The whole figure (with its pictures) goes to IndexedDB, which can hold many MB; a copy
// without picture data also goes to localStorage, so a figure opens at once and still opens where IndexedDB is off.

const DB = 'padarthkhoj-figure-maker', STORE = 'docs', KEY = 'current';

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('no IndexedDB')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB failed'));
  });
}
async function run(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
/** Save the figure text (JSON). Resolves false when IndexedDB is not available. */
export async function storeFigure(text) { try { await run('readwrite', s => s.put(text, KEY)); return true; } catch { return false; } }
/** The saved figure text, or null. */
export async function loadFigure() { try { return (await run('readonly', s => s.get(KEY))) ?? null; } catch { return null; } }
/** The figure set (Figure 1…n, S1…Sn): [{ id, name, supp, doc (text), savedAt }]. */
export async function storeSet(list) { try { await run('readwrite', s => s.put(JSON.stringify(list), 'set')); return true; } catch { return false; } }
export async function loadSet() { try { const t = await run('readonly', s => s.get('set')); return t ? JSON.parse(t) : []; } catch { return []; } }
