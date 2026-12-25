// "Send to Figure Maker": any tool hands the Figure Maker a graph (SVG — stays vector, at its true size) or a picture
// (PNG). Items wait in memory (main.js keeps an inbox) until the Figure Maker opens, so the sending tool stays open
// and several graphs can be collected. source.key names the graph: sending it again updates the copy on the page.

/**
 * item: { name, svg? (text), png? (data URL), sizeCm? { w, h } (true size of a PNG),
 *         data?: [{ name, text }] (the numbers behind it: "source data" for journals),
 *         source: { tool, key, label, page? (page id of the tool), project? (project text: "Edit in <tool>") } }.
 */
export function sendToFigureMaker(item) {
  if (!item || !(item.svg || item.png || item.structure?.atoms?.length)) return;
  window.dispatchEvent(new CustomEvent('pk-send-figure', { detail: { ...item, at: Date.now() } }));
}

/** Add an item to the inbox; a newer send of the same graph replaces the waiting one. Returns the inbox. */
export function addToInbox(inbox, item) {
  const list = (inbox || []).filter(i => !(item.source?.key && i.source?.key === item.source.key));
  list.push(item); return list;
}

export const blobToText = blob => blob.text();
export const blobToDataUrl = blob => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('Could not read the picture.')); r.readAsDataURL(blob); });

/** Figure Maker → a tool: "Edit in <tool>" opens the tool with the graph's project (main.js navigates). */
export function editInTool(link) {
  if (!link?.page || !link.project) return false;
  window.dispatchEvent(new CustomEvent('pk-edit-in-tool', { detail: { page: link.page, project: link.project, key: link.key, name: link.name, label: link.label } }));
  return true;
}

/** A bar at the top of a tool opened from the Figure Maker: "Send back" updates the graph on the figure. */
export function figureEditBar(container, { name = 'the graph', onSend }) {
  container.querySelector('.pk-figedit')?.remove();
  const bar = document.createElement('div'); bar.className = 'pk-figedit'; bar.setAttribute('role', 'status');
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  bar.innerHTML = `<span>✎ Editing <b>${esc(name)}</b> from the Figure Maker. Change it here, then</span><button type="button" class="btn btn-primary btn-sm" data-figsend>Send back to Figure Maker</button><button type="button" class="pk-figedit-x" aria-label="Close this bar">×</button>`;
  bar.querySelector('[data-figsend]').addEventListener('click', () => onSend?.());
  bar.querySelector('.pk-figedit-x').addEventListener('click', () => bar.remove());
  container.prepend(bar);
  return bar;
}
