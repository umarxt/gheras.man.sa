// يجهّز نسخة Cloudflare في volunteer/.cf/ (مولّدة، لا ترفع):
//   .cf/worker.js        ← النواة + adapters/cf.js
//   .cf/public/          ← نسخة من public مع config.js يوجّه الطلبات إلى /api فقط (لا يلمس رابط Apps Script)
//   .cf/wrangler.toml    ← من cloudflare/wrangler.<env>.toml مع معرف قاعدة D1
// node server/build-cf.mjs --env test --db <D1 database id>
// ثم:  cd volunteer/.cf && npx wrangler deploy
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const env = arg('--env', 'test');
const db = arg('--db', '');
if (env !== 'test') { console.error('هذه الأداة للنسخة التجريبية فقط الآن (--env test). نسخة الإنتاج في جزء النقل.'); process.exit(1); }
if (!/^[0-9a-f-]{36}$/.test(db)) { console.error('أعطني معرف قاعدة D1:  --db <id>'); process.exit(1); }

execFileSync(process.execPath, [path.join(here, 'build.mjs')], { stdio: 'inherit' });
const out = path.join(root, '.cf');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(here, 'dist/worker.js'), path.join(out, 'worker.js'));
fs.cpSync(path.join(root, 'public'), path.join(out, 'public'), { recursive: true });

const cfgPath = path.join(out, 'public/config.js');
let cfg = fs.readFileSync(cfgPath, 'utf8');
const set = (key, val) => {
  const re = new RegExp('(\\n\\s*)' + key + ':\\s*"[^"]*"');
  if (!re.test(cfg)) { console.error('لم أجد ' + key + ' في config.js'); process.exit(1); }
  cfg = cfg.replace(re, '$1' + key + ': ' + JSON.stringify(val));
};
set('APPS_SCRIPT_URL', '');
set('TEST_API_URL', '/api');
set('API_URL', '/api');
fs.writeFileSync(cfgPath, cfg);
if (/script\.google\.com\/macros\/s\/AK/.test(cfg)) { console.error('config.js ما زال فيه رابط Apps Script'); process.exit(1); }

// الملفات الثابتة داخل العامل نفسه (رفع الأصول المنفصل يحتاج مفتاحا مؤقتا لا يمر عبر الوكيل)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8' };
const assets = {};
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const full = path.join(dir, f);
    if (fs.statSync(full).isDirectory()) { walk(full); continue; }
    const rel = '/' + path.relative(path.join(out, 'public'), full).split(path.sep).join('/');
    if (rel === '/_headers' || rel === '/_redirects') continue;
    assets[rel] = [types[path.extname(f).toLowerCase()] || 'application/octet-stream', fs.readFileSync(full).toString('base64')];
  }
})(path.join(out, 'public'));
fs.writeFileSync(path.join(out, 'assets.js'), 'export default ' + JSON.stringify(assets) + ';\n');
fs.writeFileSync(path.join(out, 'index.js'), `import worker from './worker.js';
import A from './assets.js';
const BIN = {};
const bytes = (p) => BIN[p] || (BIN[p] = Uint8Array.from(atob(A[p][1]), (c) => c.charCodeAt(0)));
const SEC = { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' };
export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    if (u.pathname === '/api') return worker.fetch(req, env, ctx);
    let p = decodeURIComponent(u.pathname);
    if (p.endsWith('/')) p += 'index.html';
    if (!A[p]) return new Response('not found', { status: 404, headers: SEC });
    const h = Object.assign({ 'content-type': A[p][0], 'cache-control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' }, SEC);
    return new Response(req.method === 'HEAD' ? null : bytes(p), { headers: h });
  },
  scheduled: worker.scheduled
};
`);

const toml = fs.readFileSync(path.join(root, 'cloudflare', 'wrangler.' + env + '.toml'), 'utf8').replace('__D1_ID__', db);
fs.writeFileSync(path.join(out, 'wrangler.toml'), toml);
console.log('جاهز:', path.relative(process.cwd(), out));
