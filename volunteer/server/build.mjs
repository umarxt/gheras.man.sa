// يدمج النواة مع محوّل كل استضافة في ملف واحد:
//   apps-script/Code.gs        ← النواة + adapters/gas.js     (يلصق في محرر Apps Script)
//   server/dist/node.cjs       ← النواة + adapters/memory.js  (التجربة المحلية والاختبارات)
//   server/dist/worker.js      ← النواة + adapters/cf.js      (Cloudflare Workers)
// node server/build.mjs [--templates]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const coreDir = path.join(here, 'core');
const coreFiles = fs.readdirSync(coreDir).filter((f) => f.endsWith('.js')).sort();
const core = coreFiles.map((f) => `// ———— core/${f} ————\n` + fs.readFileSync(path.join(coreDir, f), 'utf8')).join('\n');

// لا تكرار لأسماء الدوال العليا (في Apps Script تطغى الأخيرة بصمت)
function checkDupes(src, label) {
  const names = {};
  const re = /^(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/gm;
  let m, dupes = [];
  while ((m = re.exec(src))) { if (names[m[1]]) dupes.push(m[1]); names[m[1]] = 1; }
  const re2 = /^(?:const|let)\s+([A-Za-z_$][\w$]*)/gm;
  while ((m = re2.exec(src))) { if (names[m[1]]) dupes.push(m[1]); names[m[1]] = 1; }
  if (dupes.length) { console.error(`أسماء مكررة في ${label}: ${[...new Set(dupes)].join(', ')}`); process.exit(1); }
}

const banner = (what) => `/**
 * تطوع غراس — جمعية غراس لتنمية الطفل
 * ملف مولّد آليا (${what}). لا تعدّله هنا: عدّل server/core أو server/adapters ثم شغّل  node volunteer/server/build.mjs
 * طريقة التركيب في volunteer/README.md
 */
`;
const gas = banner('Google Apps Script') + core + '\n// ———— adapters/gas.js ————\n' + fs.readFileSync(path.join(here, 'adapters/gas.js'), 'utf8');
checkDupes(gas, 'Code.gs');
fs.mkdirSync(path.join(root, 'apps-script'), { recursive: true });
fs.writeFileSync(path.join(root, 'apps-script/Code.gs'), gas);

const node = '"use strict";\n' + core + '\n' + fs.readFileSync(path.join(here, 'adapters/memory.js'), 'utf8') +
  '\nmodule.exports = { createMemoryHost, runSync, handle, cronTick, TABLES, STATUS, MSG, JOBS, ROUTES, DEFAULT_SETTINGS, toMs, today, now, beginRequest, setupData };\n';
checkDupes(node, 'node.cjs');
fs.mkdirSync(path.join(here, 'dist'), { recursive: true });
fs.writeFileSync(path.join(here, 'dist/node.cjs'), node);

const cfPath = path.join(here, 'adapters/cf.js');
if (fs.existsSync(cfPath)) {
  const w = core + '\n' + fs.readFileSync(cfPath, 'utf8');
  checkDupes(w, 'worker.js');
  fs.writeFileSync(path.join(here, 'dist/worker.js'), w);
}

if (process.argv.includes('--templates')) {
  const { MSG } = (await import(path.join(here, 'dist/node.cjs'))).default;
  const out = ['# نماذج رسائل الواتساب (Kapso / Meta)', '',
    'ارفع كل نموذج في Kapso باسمه ولغة العربية `ar`. بعد أن تعتمده Meta، فعّله من **الإعدادات ← نماذج الواتساب المعتمدة** في اللوحة؛ وإلى ذلك الحين تصل الرسالة نفسها بالبريد.', '',
    '| الاسم | الفئة | المتغيرات |', '|---|---|---|'];
  Object.keys(MSG).forEach((k) => out.push(`| \`${k}\` | ${MSG[k].cat} | ${MSG[k].vars.map((v, i) => `{{${i + 1}}} ${v}`).join('، ')} |`));
  out.push('');
  Object.keys(MSG).forEach((k) => {
    out.push(`## \`${k}\``, '', `- الفئة: **${MSG[k].cat}**`, `- اللغة: \`ar\``, '- النص:', '', '```', MSG[k].text, '```', '');
    if (MSG[k].otp) out.push('> نموذج رمز تحقق (Authentication): أضف زر «نسخ الرمز» كما تطلبه Meta. الرمز يُرسل في {{1}} وفي معامل الزر.', '');
    if (k === 'employer_signature') out.push('> هذا النموذج من المرحلة الأولى. اسمه قابل للتغيير من الإعدادات (اسم النموذج).', '');
  });
  fs.mkdirSync(path.join(root, '..', 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, '..', 'docs/WHATSAPP_TEMPLATES.md'), out.join('\n'));
  console.log('docs/WHATSAPP_TEMPLATES.md');
}
console.log('built:', coreFiles.length, 'core files →', 'apps-script/Code.gs', 'server/dist/node.cjs', fs.existsSync(cfPath) ? 'server/dist/worker.js' : '');
