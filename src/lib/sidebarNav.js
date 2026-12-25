// ─────────────────────────────────────────────────────────────────────────────
// Sidebar behaviour for the calmer menu: tool search (Ctrl/⌘+K), the Settings
// popover in the footer, and the icons-only switch in the header.
// ─────────────────────────────────────────────────────────────────────────────

/** Words a tool can also be found by (besides its name). */
const ALIASES = {
  'home': 'start overview all tools cite',
  'structure-builder': 'slab surface molecule cluster heterostructure build passivate',
  'vis-multi-cif-generator': 'cif substitution doping variant multi',
  'structure-gallery': 'gallery compare multi structures',
  'image-studio': 'image picture png figure render',
  'xrd-simulator': 'xrd diffraction powder pattern',
  'intermediate-maker': 'intermediate adsorbate pathway reaction preset her oer orr co2rr',
  'custom-pathway-builder': 'pathway custom mechanism intermediate',
  'bader-charge-analysis': 'bader acf charge',
  'pdos-analysis': 'pdos projwfc doscar vasp orbital projected',
  'figure-maker': 'figure maker canvas draw schematic panel layout arrow shape text latex illustration photoshop powerpoint multi-panel',
  'data-plotter': 'data plotter origin graph chart xy csv excel txt columns scatter line bar figure journal',
  'scientific-dos-plotter': 'dos plot figure density of states',
  'orbital-metrics-calculator': 'd-band centre center orbital metrics',
  'zpe-ts-calculator': 'zpe ts vibration frequency entropy',
  'free-energy-plotter': 'free energy diagram delta g overpotential',
  'cif-editor': 'cif qe pw.x input convert structure',
  'input-editor': 'qe input .in editor',
  'output-processor': 'qe output .out relax scf energy',
};

/** Score how well `query` matches a tool; 0 = no match. Exported for tests. */
export function matchTool(query, name, alias = '') {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const n = name.toLowerCase(), a = alias.toLowerCase();
  if (n.startsWith(q)) return 4;
  if (n.split(/[\s&-]+/).some(w => w.startsWith(q))) return 3;
  if (n.includes(q)) return 2;
  const words = q.split(/\s+/).filter(Boolean);
  if (words.every(w => n.includes(w) || a.split(/\s+/).some(x => x.startsWith(w)))) return 1;
  return 0;
}

export function setupSidebarNav() {
  const root = document.documentElement;
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return;
  const input = sidebar.querySelector('#nav-search');
  const items = [...sidebar.querySelectorAll('.sidebar-nav .nav-item')];
  const groups = [...sidebar.querySelectorAll('.sidebar-nav .nav-group')];
  const empty = sidebar.querySelector('#nav-empty');
  const labelOf = el => el.querySelector('span:nth-child(2)');
  items.forEach(el => { el.dataset.label = labelOf(el).textContent; });

  const escapeHtml = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const highlight = (label, q) => {
    const i = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1;
    return i < 0 ? escapeHtml(label) : `${escapeHtml(label.slice(0, i))}<mark>${escapeHtml(label.slice(i, i + q.length))}</mark>${escapeHtml(label.slice(i + q.length))}`;
  };
  const filter = () => {
    const q = input.value.trim();
    let shown = 0;
    items.forEach(el => {
      const ok = matchTool(q, el.dataset.label, ALIASES[el.dataset.page]) > 0;
      el.hidden = !ok; if (ok) shown++;
      labelOf(el).innerHTML = highlight(el.dataset.label, q);
    });
    groups.forEach(g => { g.hidden = !g.querySelector('.nav-item:not([hidden])'); });
    empty.hidden = shown > 0;
  };
  const visible = () => items.filter(el => !el.hidden);
  const best = () => {
    const q = input.value.trim();
    return visible().sort((a, b) => matchTool(q, b.dataset.label, ALIASES[b.dataset.page]) - matchTool(q, a.dataset.label, ALIASES[a.dataset.page]))[0];
  };
  const clear = () => { input.value = ''; filter(); };
  input.addEventListener('input', filter);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); const el = best(); if (el) { el.click(); clear(); input.blur(); } }
    else if (e.key === 'ArrowDown') { e.preventDefault(); visible()[0]?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (input.value) clear(); else input.blur(); }
  });
  // arrow keys move through the (filtered) list
  sidebar.querySelector('.sidebar-nav').addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const list = visible(), i = list.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) input.focus();
    else list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  });
  items.forEach(el => el.addEventListener('click', () => { if (input.value) clear(); }));

  // Icons-only rail: the search box is a button that opens the full menu
  const openSearch = () => {
    if (root.classList.contains('sidebar-hidden') || root.classList.contains('sidebar-compact')) {
      window.dispatchEvent(new CustomEvent('pk-sidebar', { detail: 'full' }));
    }
    requestAnimationFrame(() => { input.focus(); input.select(); });
  };
  sidebar.querySelector('.nav-search-box').addEventListener('pointerdown', e => {
    if (root.classList.contains('sidebar-compact')) { e.preventDefault(); openSearch(); }
  });
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
  });
  const kbd = sidebar.querySelector('.nav-search-kbd');
  if (kbd && !/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) kbd.textContent = 'Ctrl K';

  // Header switch: full menu ↔ icons only
  const collapse = sidebar.querySelector('#sb-collapse');
  const syncCollapse = () => {
    const compact = root.classList.contains('sidebar-compact');
    collapse.setAttribute('aria-label', compact ? 'Show the full menu' : 'Show icons only');
    collapse.setAttribute('aria-pressed', String(compact));
  };
  collapse.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('pk-sidebar', { detail: root.classList.contains('sidebar-compact') ? 'full' : 'compact' }));
    syncCollapse();
  });
  new MutationObserver(syncCollapse).observe(root, { attributes: true, attributeFilter: ['class'] });
  syncCollapse();

  // Settings popover
  const btn = sidebar.querySelector('#sf-settings'), pop = sidebar.querySelector('#sf-pop');
  // Fixed position, measured from the sidebar: beside the rail when icons-only, above the footer otherwise
  const place = () => {
    const sb = sidebar.getBoundingClientRect(), b = btn.getBoundingClientRect();
    const footer = sidebar.querySelector('.sidebar-footer').getBoundingClientRect();
    if (root.classList.contains('sidebar-compact')) {
      pop.style.left = `${Math.round(sb.right + 8)}px`; pop.style.width = '240px';
      pop.style.bottom = `${Math.max(8, Math.round(innerHeight - b.bottom))}px`;
    } else {
      pop.style.left = `${Math.round(sb.left + 10)}px`; pop.style.width = `${Math.round(Math.max(220, sb.width - 20))}px`;
      pop.style.bottom = `${Math.round(innerHeight - footer.top + 4)}px`;
    }
    pop.style.maxHeight = `${Math.round(innerHeight - 16)}px`; pop.style.overflowY = 'auto';
  };
  const setOpen = open => {
    if (open) place();
    pop.hidden = !open; btn.setAttribute('aria-expanded', String(open));
    if (open) pop.querySelector('button')?.focus();
  };
  window.addEventListener('resize', () => { if (!pop.hidden) place(); });
  // a change of menu size (Full / Icons / Hidden, Ctrl+B) closes the popover
  const modeOf = () => ['sidebar-compact', 'sidebar-hidden'].find(c => root.classList.contains(c)) || 'full';
  let lastMode = modeOf();
  new MutationObserver(() => { const m = modeOf(); if (m !== lastMode) { lastMode = m; if (!pop.hidden) setOpen(false); } })
    .observe(root, { attributes: true, attributeFilter: ['class'] });
  btn.addEventListener('click', () => setOpen(pop.hidden));
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) setOpen(false); });
  pop.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.focus(); } });
  // buttons that open a dialog or change the menu close the popover
  pop.querySelectorAll('#comfort-toggle, #app-reset, [data-sidebar-mode]').forEach(b => b.addEventListener('click', () => setOpen(false)));
}
