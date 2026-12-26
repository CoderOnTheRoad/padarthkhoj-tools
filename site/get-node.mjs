// Fetches Node.js for the Windows zip:  node site/get-node.mjs <folder>
// The file comes from nodejs.org and must have the checksum below.
// To update: take the version and the "win-x64/node.exe" line from https://nodejs.org/dist/v<version>/SHASUMS256.txt
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const NODE = { version: '24.24.0', sha256: '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e' };
export function checkNode(folder) {
  const sum = crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, 'node.exe'))).digest('hex');
  if (sum !== NODE.sha256) throw new Error(`node.exe has checksum ${sum}, expected ${NODE.sha256} (Node.js ${NODE.version})`);
  if (!fs.existsSync(path.join(folder, 'LICENSE'))) throw new Error('The licence of Node.js is missing beside node.exe');
}

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} for ${url}`); return Buffer.from(await r.arrayBuffer()); }
    catch (error) { if (attempt === 4) throw error; await new Promise(done => setTimeout(done, 3000 * attempt)); }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = path.resolve(process.argv[2] || 'node-windows'); fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'node.exe'), await get(`https://nodejs.org/dist/v${NODE.version}/win-x64/node.exe`));
  fs.writeFileSync(path.join(folder, 'LICENSE'), await get(`https://raw.githubusercontent.com/nodejs/node/v${NODE.version}/LICENSE`));
  checkNode(folder); console.log(`Node.js ${NODE.version} for Windows is in ${folder}, checksum correct`);
}
