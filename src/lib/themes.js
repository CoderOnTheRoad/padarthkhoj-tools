// ─────────────────────────────────────────────────────────────────────────────
// Themes: complete colour sets, each with a dark and a light version (the light/dark
// switch keeps working inside every theme). Graphite is today's look and the default.
// Graphite Tinted adds a colour per tool group; Aurora, Periodic and Lab Notebook bring
// their own palettes. Plots, atom colours and Bader colours are never changed.
// Colours live in calmUI.css ("Themes" section); this module only picks and remembers.
// ─────────────────────────────────────────────────────────────────────────────

export const THEMES = Object.freeze([
  { id: 'graphite', name: 'Graphite', note: 'Today’s calm look', grouped: false, swatch: ['#13161c', '#63a1c6', '#eef3f6', '#315b7d'] },
  { id: 'graphite-tinted', name: 'Graphite Tinted', note: 'Graphite with a colour per tool group', grouped: true, swatch: ['#13161c', '#63a1c6', '#9a90d3', '#62b5a8', '#c9a464', '#82b77d'] },
  { id: 'aurora', name: 'Aurora', note: 'Vivid night sky', grouped: true, swatch: ['#0f1630', '#38bdf8', '#a78bfa', '#2dd4bf', '#f472b6', '#a3e635'] },
  { id: 'periodic', name: 'Periodic', note: 'Element colours', grouped: true, swatch: ['#171717', '#60a5fa', '#f87171', '#facc15', '#4ade80', '#c084fc'] },
  { id: 'notebook', name: 'Lab Notebook', note: 'Paper and ink · chalkboard', grouped: true, swatch: ['#f5efe3', '#1e40af', '#b91c1c', '#166534', '#92400e', '#6b21a8'] },
]);
export const THEME_KEY = 'pk-theme';
/** Tool → group (drives the group colour). */
export const TOOL_GROUP = Object.freeze({
  'structure-builder': 'build', 'vis-multi-cif-generator': 'build', 'structure-gallery': 'build', 'image-studio': 'build', 'xrd-simulator': 'build',
  'intermediate-maker': 'path', 'custom-pathway-builder': 'path',
  'bader-charge-analysis': 'elec', 'pdos-analysis': 'elec', 'scientific-dos-plotter': 'elec', 'orbital-metrics-calculator': 'elec',
  'zpe-ts-calculator': 'energy', 'free-energy-plotter': 'energy',
  'data-plotter': 'plot', 'figure-maker': 'plot',
  'cif-editor': 'qe', 'input-editor': 'qe', 'output-processor': 'qe',
});

export function themeById(id) { return THEMES.find(t => t.id === id) || THEMES[0]; }

export function loadTheme(storage = globalThis.localStorage) {
  try { return themeById(storage?.getItem(THEME_KEY)).id; } catch { return 'graphite'; }
}

/** Put the theme's classes on the root. Exported for tests (root needs classList only). */
export function applyTheme(id, root = document.documentElement) {
  const theme = themeById(id);
  THEMES.forEach(t => root.classList.toggle(`theme-${t.id}`, t.id === theme.id));
  root.classList.toggle('pk-themed', theme.id !== 'graphite' && theme.id !== 'graphite-tinted');   // palette replaces the accent setting
  root.classList.toggle('pk-grouped', theme.grouped);
  return theme.id;
}

export function setTheme(id) {
  const applied = applyTheme(id);
  try { localStorage.setItem(THEME_KEY, applied); } catch { /* storage optional */ }
  document.querySelectorAll('.sf-theme-opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.theme === applied)));
  window.dispatchEvent(new CustomEvent('theme-changed', { detail: { theme: applied, isLight: document.documentElement.classList.contains('light-mode') } }));
  return applied;
}

/** Mark the current tool's group on <body> (CSS turns it into --grp). */
export function markGroup(pageId) {
  document.body.dataset.group = TOOL_GROUP[pageId] || '';
}

/** Start-up: apply the saved theme, tag the sidebar groups, add the picker to Settings. */
export function setupThemes() {
  applyTheme(loadTheme());
  document.querySelectorAll('#sidebar .nav-group').forEach(g => { g.dataset.grp = TOOL_GROUP[g.querySelector('.nav-item')?.dataset.page] || 'build'; });
  const pop = document.getElementById('sf-pop');
  const menuSec = pop?.querySelector('.sf-pop-sec');
  if (!pop || !menuSec || pop.querySelector('.sf-themes')) return;
  const current = loadTheme();
  const sec = document.createElement('div');
  sec.className = 'sf-pop-sec sf-themes';
  sec.innerHTML = `<div class="sf-pop-title">Theme</div><div class="sf-theme-list" role="group" aria-label="Theme">${THEMES.map(t => `
    <button type="button" class="sf-theme-opt" data-theme="${t.id}" aria-pressed="${t.id === current}" title="${t.note}">
      <span class="sf-theme-sw" aria-hidden="true">${t.swatch.map(c => `<i style="background:${c}"></i>`).join('')}</span><span class="sf-theme-name">${t.name}</span>
    </button>`).join('')}</div>`;
  menuSec.after(sec);
  sec.querySelectorAll('.sf-theme-opt').forEach(b => b.addEventListener('click', () => setTheme(b.dataset.theme)));
}
