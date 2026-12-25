// The Version menu in the status bar: the other version and the download page, each in a new tab.
const SITE = 'https://coderontheroad.github.io/padarthkhoj-tools/';

/** Address of the folder that holds all versions: the live site, or wherever this copy is served as …/v1/. */
export function siteRoot(href) {
  const match = /^(https?:\/\/[^?#]*\/)v1\/(?:index\.html)?(?:[?#].*)?$/.exec(href);
  return match ? match[1] : SITE;
}

export function versionMenuHTML(href = globalThis.location?.href || '') {
  const root = siteRoot(href);
  const link = (path, name) => `<a href="${root}${path}" target="_blank" rel="noopener">${name}<small>Opens in a new tab</small></a>`;
  return `<details class="version-menu"><summary title="Switch version or download">Version 1.0.0</summary><div class="version-menu-list">
    <span aria-current="true">v1.0.0<small>This version</small></span>
    ${link('v2/', 'v2.0.0')}
    ${link('versions/', 'All versions and downloads')}
    <p>Open files are not carried over. Each version keeps its own settings.</p></div></details>`;
}

/** Close on a choice, a click elsewhere, or Esc. */
export function bindVersionMenu(root) {
  const menu = root.querySelector('.version-menu');
  if (!menu) return;
  menu.addEventListener('click', event => { if (event.target.closest('a')) menu.open = false; });
  document.addEventListener('pointerdown', event => { if (menu.open && !menu.contains(event.target)) menu.open = false; });
  menu.addEventListener('keydown', event => { if (event.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
}
