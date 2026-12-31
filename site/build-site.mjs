// Puts the public website together from the built versions:
//   node site/build-site.mjs <v1 folder> <v2 folder> <output folder> <folder made by get-node.mjs>
// /            opens the default version (site/index.html)
// /v1/ /v2/    the two apps, each its own build
// /versions/   download page
// /install/    installation guide for Mac and Windows; the same text makes the PDF manual (printed by Chrome)
// /downloads/  the ready-to-use zips (the Windows one has Node.js inside), the manual, and the files that were always there
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkNode } from './get-node.mjs';
import { guide, manualHTML, webPart } from './install/guide.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = 'https://coderontheroad.github.io/padarthkhoj-tools/', REPO = 'https://github.com/CoderOnTheRoad/padarthkhoj-tools';
const [v1, v2, out, nodeWindows] = process.argv.slice(2).map(p => path.resolve(p));
if (!nodeWindows) { console.error('Usage: node site/build-site.mjs <v1 folder> <v2 folder> <output folder> <folder made by get-node.mjs>'); process.exit(1); }
checkNode(nodeWindows);

const html = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
function version(folder, id) {
  if (!fs.existsSync(path.join(folder, 'dist/index.html'))) throw new Error(`${folder} has no dist/index.html: run "npm run build" there first`);
  const number = JSON.parse(read(folder, 'package.json')).version, date = /^date-released: *"?(\d{4}-\d\d-\d\d)/m.exec(read(folder, 'CITATION.cff'))?.[1];
  if (!number.startsWith(`${id.slice(1)}.`)) throw new Error(`${folder} is version ${number}, expected ${id}`);
  return { folder, id, number, date: date ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '' };
}
const port = id => `810${id.slice(1)}`, size = file => `${(fs.statSync(file).size / 1048576).toFixed(1)} MB`;
const versions = [version(v1, 'v1'), version(v2, 'v2')];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'downloads'), { recursive: true });
fs.copyFileSync(path.join(here, 'index.html'), path.join(out, 'index.html'));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
// Links that worked while version 1.0.0 was at the main address: its downloads and the link-preview picture.
if (fs.existsSync(path.join(v1, 'dist/downloads'))) fs.cpSync(path.join(v1, 'dist/downloads'), path.join(out, 'downloads'), { recursive: true });
for (const file of ['og-card.png']) if (fs.existsSync(path.join(v2, 'dist', file))) fs.copyFileSync(path.join(v2, 'dist', file), path.join(out, file));

for (const v of versions) {
  fs.cpSync(path.join(v.folder, 'dist'), path.join(out, v.id), { recursive: true });
  // Ready-to-use zips: the built app, start files and the licence; for Windows also Node.js.
  for (const windows of [false, true]) {
    const name = `padarthkhoj-tools-v${v.number}${windows ? '-windows' : ''}`, work = fs.mkdtempSync(path.join(out, '.zip-')), root = path.join(work, name);
    fs.cpSync(path.join(v.folder, 'dist'), path.join(root, 'app'), { recursive: true });
    for (const file of fs.readdirSync(path.join(here, 'offline'))) {
      if (windows && /^start-(mac|linux)|\.py$/.test(file)) continue;
      const text = read(here, 'offline', file).replaceAll('{{version}}', v.number).replaceAll('{{port}}', port(v.id));
      fs.writeFileSync(path.join(root, file), /\.(bat|txt)$/.test(file) ? text.replace(/\r?\n/g, '\r\n') : text);
      if (/\.(command|sh)$/.test(file)) fs.chmodSync(path.join(root, file), 0o755);
    }
    fs.copyFileSync(path.join(here, '..', 'LICENSE'), path.join(root, windows ? 'LICENSE.txt' : 'LICENSE'));
    if (windows) { fs.mkdirSync(path.join(root, 'node')); for (const [from, to] of [['node.exe', 'node.exe'], ['LICENSE', 'LICENSE.txt']]) fs.copyFileSync(path.join(nodeWindows, from), path.join(root, 'node', to)); }
    const zip = path.join(out, 'downloads', `${name}.zip`);
    execFileSync('zip', ['-qr', zip, name], { cwd: work });
    fs.rmSync(work, { recursive: true, force: true });
    v[windows ? 'winZip' : 'zip'] = `${name}.zip`; v[windows ? 'winSize' : 'size'] = size(zip);
  }
  // The newest code of the branch. GitHub drops the "v" of "v2" in the name of the folder.
  v.source = `${REPO}/archive/refs/heads/${v.id === 'v1' ? 'main' : v.id}.zip`; v.sourceFolder = `padarthkhoj-tools-${v.id === 'v1' ? 'main' : v.id.slice(1)}`;
}

const { PAPER, citationHTML, paperBibTeX, paperStatus } = await import(pathToFileURL(path.join(v1, 'src/lib/paper.js')));
const { CITATION_FILES, citationFile, citationFileName } = await import(pathToFileURL(path.join(v1, 'src/lib/paperFiles.js')));
for (const ending of new Set(CITATION_FILES.map(([, e]) => e))) fs.writeFileSync(path.join(out, 'downloads', citationFileName(ending)), citationFile(ending, PAPER, paperBibTeX()));
const citationFiles = CITATION_FILES.map(([name, ending]) => `<li><a href="../downloads/${citationFileName(ending)}" download>${name}</a> (.${ending})</li>`).join('');
const values = { paperStatus: html(paperStatus()), citation: citationHTML(), citationFiles };
for (const v of versions) Object.assign(values, { [`${v.id}.date`]: v.date ? `Released ${v.date}` : '' }, Object.fromEntries(['number', 'zip', 'size', 'winZip', 'winSize', 'source'].map(key => [`${v.id}.${key}`, v[key]])));
for (const file of ['site.css', 'count.js']) fs.copyFileSync(path.join(here, file), path.join(out, file)); fs.cpSync(path.join(here, 'fonts'), path.join(out, 'fonts'), { recursive: true });

// The installation guide: one text, once with links inside the website and once for the PDF.
const guideFor = root => { const v = versions.at(-1); return { ...v, port: port(v.id), online: `${root}${v.id}/`, zip: `${root}downloads/${v.zip}`, winZip: `${root}downloads/${v.winZip}` }; };
const manual = 'padarthkhoj-tools-installation-manual.pdf', manualPath = path.join(out, 'downloads', manual), print = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-'));
fs.writeFileSync(path.join(print, 'manual.html'), manualHTML(guide(guideFor(SITE)), guideFor(SITE), {
  date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }), citation: values.citation, status: values.paperStatus,
  css: read(here, 'install/manual.css'), font: pathToFileURL(path.join(here, 'fonts/inter.woff2')), logo: pathToFileURL(path.join(v2, 'dist/padarthkhoj-logo.webp')), site: SITE }));
execFileSync(process.env.CHROME || 'google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--allow-file-access-from-files', '--no-pdf-header-footer', '--generate-pdf-document-outline', `--user-data-dir=${path.join(print, 'profile')}`, `--print-to-pdf=${manualPath}`, pathToFileURL(path.join(print, 'manual.html')).href], { stdio: 'pipe', timeout: 120000 });
if (fs.readFileSync(manualPath).subarray(0, 5).toString() !== '%PDF-' || fs.statSync(manualPath).size < 100000) throw new Error('The PDF manual was not printed correctly');
fs.rmSync(print, { recursive: true, force: true });
Object.assign(values, { 'manual.file': manual, 'manual.size': size(manualPath) });
const web = guide(guideFor('../')); Object.assign(values, { 'guide.mac': webPart(web, 'mac'), 'guide.windows': webPart(web, 'windows'), 'guide.help': web.help });

for (const page of ['versions', 'install']) {
  const text = read(here, page, 'index.html').replace(/\{\{([\w.]+)\}\}/g, (_, key) => { if (!(key in values)) throw new Error(`site/${page}/index.html: unknown {{${key}}}`); return values[key]; });
  fs.mkdirSync(path.join(out, page)); fs.writeFileSync(path.join(out, page, 'index.html'), text);
}
console.log(`Website ready in ${out}: ${versions.map(v => `v${v.number} (zip ${v.size}, Windows ${v.winSize})`).join(', ')}, manual ${values['manual.size']}`);
