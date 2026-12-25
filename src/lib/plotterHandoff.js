// "Open in Data Plotter": any tool hands a table (CSV text) to the Data Plotter, which opens it as a new
// sheet and plots it. The data goes through memory only (main.js keeps it until the plotter takes it).

/** Send one or more tables: [{ name, text, xLabel?, yLabel?, type? }]. */
export function openInPlotter(items) {
  const list = (Array.isArray(items) ? items : [items]).filter(i => i && i.text);
  if (!list.length) return;
  window.dispatchEvent(new CustomEvent('pk-open-plotter', { detail: list }));
}

/** Energy + named channels → CSV text (DOS curves). */
export function channelsToCsv(energy, channels, energyName = 'E − E_{F} (eV)') {
  const names = Object.keys(channels);
  const q = s => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [[energyName, ...names].map(q).join(','), ...energy.map((e, i) => [e, ...names.map(n => channels[n][i] ?? '')].join(','))].join('\n');
}

/**
 * "Send to DOS Plotter": DOS tables ([{ name, text }], CSV with the optional # header) wait in main.js until the
 * DOS Plotter opens; the sending tool stays open (a message offers to open the DOS Plotter).
 */
export function sendToDosPlotter(items) {
  const list = (Array.isArray(items) ? items : [items]).filter(i => i && i.text);
  if (!list.length) return;
  window.dispatchEvent(new CustomEvent('pk-send-dos', { detail: list }));
}
