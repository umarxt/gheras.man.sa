// خادم التجربة المحلية: يقدّم volunteer/public ويشغّل النواة على محوّل الذاكرة (بيئة اختبار بمحاكاة).
//   node volunteer/server/dev.mjs [--port 8787] [--fresh] [--seed]
// البيانات تحفظ في volunteer/.data/dev.json
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const pub = path.join(root, 'public');
const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1]) || 8787;
const dataDir = path.join(root, '.data');
fs.mkdirSync(dataDir, { recursive: true });
const file = path.join(dataDir, 'dev.json');
if (args.includes('--fresh') && fs.existsSync(file)) fs.unlinkSync(file);

const require = createRequire(import.meta.url);
const core = require('./dist/node.cjs');
const host = core.createMemoryHost({ fs, file, crypto, env: 'test', log: false });
host.run((function* () { yield* core.beginRequest(); yield* core.setupData(); })());
if (args.includes('--seed')) console.log('seed:', JSON.stringify(host.request({ action: 'simSeed', wipe: true })).slice(0, 300));

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
let ticking = false;
setInterval(() => { if (ticking) return; ticking = true; try { host.tick(); } catch (e) { console.error(e); } ticking = false; }, 60000);

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/api' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 40e6) req.destroy(); });
    req.on('end', () => {
      let out;
      try { out = host.request(JSON.parse(body || '{}')); } catch (e) { out = { ok: false, error: 'طلب غير صالح' }; }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(out));
    });
    return;
  }
  let p = decodeURIComponent(u.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(pub, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
  if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
}).listen(port, () => console.log(`تطوع غراس (تجربة محلية): http://localhost:${port}/  — رمز الإدارة: gheras-2026`));
