// يبني صفحة المراجعة: قائمة المراجعة بجانب النظام كاملا يعمل في المتصفح (بيئة اختبار ببيانات وهمية، بلا خادم)
//   node server/build-review.mjs      ← volunteer/.review/
// النواة نفسها (server/dist/node.cjs) تعمل في الصفحة على محوّل الذاكرة، والواجهة نسخة من public/ كما هي.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(root, '.review');
execFileSync(process.execPath, [path.join(here, 'build.mjs')], { stdio: 'inherit' });
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'app'), { recursive: true });

// الواجهة كما هي، مع شيم المراجعة قبل أي سكربت، وعنوان خادم المراجعة
fs.cpSync(path.join(root, 'public'), path.join(out, 'app'), { recursive: true });
fs.rmSync(path.join(out, 'app', '_headers'), { force: true });
fs.copyFileSync(path.join(root, 'review', 'shim.js'), path.join(out, 'app', 'review-shim.js'));
const FONT_LINK = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@300;400;500;600;700&display=swap">';
for (const f of fs.readdirSync(path.join(out, 'app')).filter((f) => f.endsWith('.html'))) {
  const p = path.join(out, 'app', f);
  let html = fs.readFileSync(p, 'utf8');
  if (!/<script/.test(html)) continue;
  html = html.replace(/<script/, '<script src="review-shim.js"></script>\n<script')
    .replace(/[ \t]*<link rel="preload" href="assets\/fonts\/[^>]*>\n?/g, '')
    .replace(/@font-face\s*\{[^}]*din-next[^}]*\}/g, '').replace(/"Gheras"/g, '"IBM Plex Sans Arabic"')
    .replace('</head>', FONT_LINK + '\n</head>');
  if (/din-next/.test(html)) throw new Error(f + ': بقي الخط');
  fs.writeFileSync(p, html);
}
const cfg = path.join(out, 'app', 'config.js');
let c = fs.readFileSync(cfg, 'utf8');
c = c.replace(/APPS_SCRIPT_URL:\s*"[^"]*"/, 'APPS_SCRIPT_URL: ""').replace(/(\n\s*)API_URL:\s*""/, '$1API_URL: "/sandbox-api"');
if (!/API_URL: "\/sandbox-api"/.test(c)) throw new Error('config.js: تعذر ضبط عنوان المراجعة');
fs.writeFileSync(cfg, c);

// ما لم نكتبه لا يُنشر: المكتبتان من cdnjs بنفس الإصدار، والخط التجاري يُستبدل بخط Google مجاني في صفحة المراجعة فقط
fs.rmSync(path.join(out, 'app', 'vendor'), { recursive: true, force: true });
fs.rmSync(path.join(out, 'app', 'assets', 'fonts'), { recursive: true, force: true });
const apiJs = path.join(out, 'app', 'api.js');
let a = fs.readFileSync(apiJs, 'utf8');
a = a.replace('"vendor/xlsx.mini.min.js"', '"https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.mini.min.js"')
  .replace('"vendor/pdf-lib.min.js"', '"https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js"');
if (/vendor\//.test(a)) throw new Error('api.js: بقي مسار vendor');
fs.writeFileSync(apiJs, a);
const kit = path.join(out, 'app', 'kit.css');
let k = fs.readFileSync(kit, 'utf8').replace(/@font-face\s*\{[^}]*din-next-arabic[^}]*\}/, '').replace(/"Gheras"/g, '"IBM Plex Sans Arabic"');
if (/din-next/.test(k)) throw new Error('kit.css: بقي الخط');
fs.writeFileSync(kit, k);

// النواة للمتصفح
const core = fs.readFileSync(path.join(here, 'dist', 'node.cjs'), 'utf8');
fs.writeFileSync(path.join(out, 'core.js'), '/* نواة تطوع غراس (مولّدة) — محوّل الذاكرة في المتصفح */\n(function () {\nvar module = { exports: {} };\n' + core + '\nwindow.GherasCore = module.exports;\n})();\n');
for (const f of ['host.js', 'ui.js']) fs.copyFileSync(path.join(root, 'review', f), path.join(out, f));
let idx = fs.readFileSync(path.join(root, 'review', 'index.html'), 'utf8')
  .replace(/@font-face\{[^}]*\}/, '').replace('</head>', FONT_LINK + '\n</head>').replace(/"Gheras"/g, '"IBM Plex Sans Arabic"');
if (/din-next|vendor\//.test(idx)) throw new Error('index.html: بقي خط أو مكتبة محلية');
fs.writeFileSync(path.join(out, 'index.html'), idx);
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push(path.relative(out, p)); } })(out);
console.log('review:', out, files.length, 'files');
