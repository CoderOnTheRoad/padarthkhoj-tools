// Padarthkhoj Tools {{version}}: serves the app folder to this computer only (used when Python is not installed).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), 'app');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.zip': 'application/zip' };
const server = http.createServer((request, response) => {
  let file;
  try { file = path.join(app, decodeURIComponent(new URL(request.url, 'http://localhost').pathname)); } catch { response.writeHead(400).end(); return; }
  if (file !== app && !file.startsWith(app + path.sep)) { response.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { response.writeHead(404).end('Not found'); return; }
  response.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(response);
});
const FIRST_PORT = Number('{{port}}');
let port = FIRST_PORT;
server.on('error', error => { if (error.code === 'EADDRINUSE' && (port += 10) < FIRST_PORT + 60) server.listen(port, '127.0.0.1'); else { console.error(error.message); process.exit(1); } });
server.on('listening', () => {
  const address = `http://localhost:${port}/`;
  console.log(`Padarthkhoj Tools {{version}} is running at ${address}\nKeep this window open while you work. Press Ctrl+C to stop.`);
  if (process.argv.includes('--no-browser')) return;
  const [command, args] = process.platform === 'darwin' ? ['open', [address]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', address]] : ['xdg-open', [address]];
  spawn(command, args, { stdio: 'ignore' }).on('error', () => {});
});
server.listen(port, '127.0.0.1');
