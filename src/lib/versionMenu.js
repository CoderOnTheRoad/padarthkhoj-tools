// Links to the website around the app, and the Version menu in the bottom bar: the other version, the download page and the installation guide.
const SITE = 'https://coderontheroad.github.io/padarthkhoj-tools/';

/** Address of the folder that holds all versions: the live site, or wherever this copy is served as …/v2/. */
export function siteRoot(href) {
  const match = /^(https?:\/\/[^?#]*\/)v2\/(?:index\.html)?(?:[?#].*)?$/.exec(href);
  return match ? match[1] : SITE;
}

/** The pages of the website that help to get the app, for Home and the menu. */
export const siteLinks = (href = globalThis.location?.href || '') => { const root = siteRoot(href); return { download: `${root}versions/`, install: `${root}install/`, manual: `${root}downloads/padarthkhoj-tools-installation-manual.pdf` }; };

export function versionMenu(version, href = globalThis.location?.href || '') {
  const root = siteRoot(href), link = (path, name, note) => `<a href="${root}${path}" target="_blank" rel="noopener">${name}<small>${note}</small></a>`;
  return `<details class="pk-versions"><summary title="Switch version or download">v${version}</summary><div class="pk-versions-list">
    <span aria-current="true">v${version}<small>This version</small></span>
    ${link('v1/', 'v1.0.0', 'Opens in a new tab')}
    ${link('versions/', 'All versions and downloads', 'Opens in a new tab')}
    ${link('install/', 'Installation guide', 'Mac and Windows, opens in a new tab')}
    <p>Open files are not carried over. Each version keeps its own settings.</p></div></details>`;
}

/** Close on a choice, a click elsewhere, or Esc. */
export function bindVersionMenu(root) {
  const menu = root.querySelector('.pk-versions'); if (!menu) return;
  menu.addEventListener('click', e => { if (e.target.closest('a')) menu.open = false; });
  document.addEventListener('pointerdown', e => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  menu.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.open) { e.stopPropagation(); menu.open = false; menu.querySelector('summary').focus(); } });
}
