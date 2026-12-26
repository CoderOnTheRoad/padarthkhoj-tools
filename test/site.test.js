import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { guide, manualHTML, webPart } from '../site/install/guide.mjs';

const read = file => fs.readFileSync(new URL(`../site/${file}`, import.meta.url), 'utf8');
const v = { number: '2.0.0', port: 8102, zip: 'ZIP', size: '8 MB', winZip: 'WINZIP', winSize: '41 MB', online: 'https://online/', source: 'SOURCE', sourceFolder: 'FOLDER' }, g = guide(v);

test('the installation guide: each system has its own steps, and the PDF has both', () => {
  const mac = webPart(g, 'mac'), windows = webPart(g, 'windows'), pdf = manualHTML(g, v, { date: '', citation: 'CITATION', status: '', logo: '', css: '', font: '', site: 'https://site/' });
  assert.match(mac, /start-mac\.command/); assert.doesNotMatch(mac, /start-windows|WINZIP/); assert.match(windows, /href="WINZIP"/); assert.doesNotMatch(windows, /start-mac|href="ZIP"/);
  for (const text of [mac, windows]) for (const word of ['npm ci', 'npm run dev', 'node -v', 'npm -v', 'nodejs.org/en/download', 'http://localhost:8102']) assert.ok(text.includes(word), word);
  for (const step of [...Object.values(g.steps), ...Object.values(g.source)].flat()) assert.ok(pdf.includes(step.text), step.title);
  for (const [, see] of g.fixes) assert.ok(pdf.includes(see), see); assert.ok(pdf.includes('CITATION'));
  for (const text of [mac, windows, pdf]) assert.doesNotMatch(text, /undefined|NaN|\{\{/);
});
test('the start files name the server files that are in the zip, and the Windows one looks for its own Node.js first', () => {
  const bat = read('offline/start-windows.bat'), mac = read('offline/start-mac.command');
  assert.ok(bat.indexOf('node\\node.exe') > 0 && bat.indexOf('node\\node.exe') < bat.indexOf('node -v')); assert.ok(bat.includes('\r\n')); assert.ok(mac.indexOf('server.mjs') < mac.indexOf('server.py'));
  for (const text of [bat, mac, read('offline/start-linux.sh')]) for (const [file] of text.matchAll(/server\.(mjs|py)/g)) assert.ok(fs.existsSync(new URL(`../site/offline/${file}`, import.meta.url)));
});
