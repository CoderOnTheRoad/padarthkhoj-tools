// Unzips the downloads and opens the app with the start file of this computer:  node site/check-start-files.mjs <folder with the zips>
// On Windows only system folders are in PATH, so the Node.js inside the zip is what starts the app.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const windows = process.platform === 'win32', folder = path.resolve(process.argv[2]);
const zips = fs.readdirSync(folder).filter(f => /^padarthkhoj-tools-v.*\.zip$/.test(f) && f.endsWith('-windows.zip') === windows);
if (zips.length !== 2) throw new Error(`Expected two zip files for this system, found ${zips.length}`);
for (const zip of zips) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'pk start ')), root = path.join(work, path.basename(zip, '.zip'));   // the space in the name is on purpose
  if (windows) execFileSync(`${process.env.SystemRoot}\\System32\\tar.exe`, ['-xf', path.join(folder, zip), '-C', work]); else execFileSync('unzip', ['-q', path.join(folder, zip), '-d', work]);
  if (!fs.existsSync(path.join(root, 'app/index.html'))) throw new Error(`${zip} was not unpacked`);
  const file = windows ? 'start-windows.bat' : process.platform === 'darwin' ? 'start-mac.command' : 'start-linux.sh';
  if (!windows) fs.accessSync(path.join(root, file), fs.constants.X_OK);
  const env = windows ? { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'path')), Path: `${process.env.SystemRoot}\\System32;${process.env.SystemRoot}` } : process.env;
  const app = windows ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', file, '--no-browser'], { cwd: root, env }) : spawn(path.join(root, file), ['--no-browser'], { cwd: work, env });
  let text = ''; app.stdout.on('data', d => { text += d; }); app.stderr.on('data', d => { text += d; });
  let address; for (let i = 0; i < 120 && !(address = /http:\/\/localhost:\d+\//.exec(text)?.[0]); i++) await new Promise(done => setTimeout(done, 250));
  try {
    if (!address) throw new Error(`${zip}: ${file} did not start the app. It said:\n${text}`);
    const page = await (await fetch(address)).text(), script = /<script[^>]+src="([^"]+\.js)"/.exec(page)?.[1];
    if (!page.includes('Padarthkhoj') || !script) throw new Error(`${zip}: ${address} does not show the app`);
    const js = await fetch(new URL(script, address)); if (!js.ok || !/javascript/.test(js.headers.get('content-type'))) throw new Error(`${zip}: ${script} is not served`);
    console.log(`${zip}: ${file} opens the app at ${address}`);
  } finally { if (windows) spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']); else app.kill(); }
}
process.exit(0);
