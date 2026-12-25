// Puts the public website together from the built versions:
//   node site/build-site.mjs <v1 folder> <v2 folder> <output folder>
// /            opens the default version (site/index.html)
// /v1/ /v2/    the two apps, each its own build
// /versions/   what each version is, with downloads
// /downloads/  the ready-to-use zips, and the files that were always there
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [v1, v2, out] = process.argv.slice(2).map(p => path.resolve(p));
if (!out) { console.error('Usage: node site/build-site.mjs <v1 folder> <v2 folder> <output folder>'); process.exit(1); }

const html = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
function version(folder, id) {
  if (!fs.existsSync(path.join(folder, 'dist/index.html'))) throw new Error(`${folder} has no dist/index.html: run "npm run build" there first`);
  const number = JSON.parse(read(folder, 'package.json')).version, date = /^date-released: *"?(\d{4}-\d\d-\d\d)/m.exec(read(folder, 'CITATION.cff'))?.[1];
  if (!number.startsWith(`${id.slice(1)}.`)) throw new Error(`${folder} is version ${number}, expected ${id}`);
  return { folder, id, number, date: date ? new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '' };
}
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
  // Ready-to-use zip: the built app, start files and the licence.
  const name = `padarthkhoj-tools-v${v.number}`, work = fs.mkdtempSync(path.join(out, '.zip-')), root = path.join(work, name);
  fs.cpSync(path.join(v.folder, 'dist'), path.join(root, 'app'), { recursive: true });
  for (const file of fs.readdirSync(path.join(here, 'offline'))) {
    fs.writeFileSync(path.join(root, file), read(here, 'offline', file).replaceAll('{{version}}', v.number).replaceAll('{{port}}', `810${v.id.slice(1)}`));
    if (/\.(command|sh)$/.test(file)) fs.chmodSync(path.join(root, file), 0o755);
  }
  fs.copyFileSync(path.join(here, '..', 'LICENSE'), path.join(root, 'LICENSE'));
  const zip = path.join(out, 'downloads', `${name}.zip`);
  execFileSync('zip', ['-qr', zip, name], { cwd: work });
  fs.rmSync(work, { recursive: true, force: true });
  v.size = `${(fs.statSync(zip).size / 1048576).toFixed(1)} MB`;
}

const { PAPER, citationText, paperStatus } = await import(pathToFileURL(path.join(v1, 'src/lib/paper.js')));
const values = { paperStatus: html(paperStatus()), citation: html(citationText()).replace(html(PAPER.doi), PAPER.online ? `<a href="https://doi.org/${html(PAPER.doi)}">${html(PAPER.doi)}</a>` : html(PAPER.doi)) };
for (const v of versions) Object.assign(values, { [`${v.id}.number`]: v.number, [`${v.id}.date`]: v.date ? `Released ${v.date}` : '', [`${v.id}.size`]: v.size });
const page = read(here, 'versions/index.html').replace(/\{\{([\w.]+)\}\}/g, (_, key) => { if (!(key in values)) throw new Error(`site/versions/index.html: unknown {{${key}}}`); return values[key]; });
fs.mkdirSync(path.join(out, 'versions')); fs.writeFileSync(path.join(out, 'versions/index.html'), page);
console.log(`Website ready in ${out}: ${versions.map(v => `v${v.number} (zip ${v.size})`).join(', ')}`);
