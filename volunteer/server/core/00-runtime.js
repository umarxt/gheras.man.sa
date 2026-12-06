/* تطوع غراس — النواة المشتركة بين الاستضافات (Apps Script الآن، وCloudflare بعد النقل).
 *
 * كل منطق الخادم مكتوب هنا مرة واحدة. الوصول إلى قاعدة البيانات والملفات والبريد والواتساب والذاكرة المؤقتة
 * والقفل وتوليد الميثاق يتم عبر «تأثيرات» (effects): الدالة المولِّدة تكتب  const r = yield DB.get('regs', id)
 * والمحوّل (adapter) الخاص بكل استضافة ينفّذ التأثير:
 *   - Apps Script: تنفيذ متزامن على Sheets وDrive وMailApp      (server/adapters/gas.js)
 *   - Cloudflare:  تنفيذ غير متزامن على D1 وR2 وGmail API        (server/adapters/cf.js)
 *   - الذاكرة:     للتجربة المحلية والاختبارات                   (server/adapters/memory.js)
 * فلا يتغير عند النقل إلا ملف المحوّل.
 *
 * الملفات تُدمج بترتيب أسمائها في ملف واحد (server/build.mjs)، فلا توجد import/export هنا.
 * القيود: لا تستخدم ?. ولا ?? (توافق Apps Script)، ولا تستدعِ واجهات المنصة مباشرة.
 */

// ===================== مشغّل التأثيرات =====================
function fx(op) { return { fx: op, a: Array.prototype.slice.call(arguments, 1) }; }
function isGen(v) { return v && typeof v.next === 'function' && typeof v.throw === 'function'; }

// تنفيذ متزامن (Apps Script والاختبارات)
function runSync(it, exec) {
  let input, err, threw = false;
  for (;;) {
    const step = threw ? it.throw(err) : it.next(input);
    threw = false;
    if (step.done) return step.value;
    try { input = exec(step.value); } catch (e) { err = e; threw = true; }
  }
}
// تنفيذ غير متزامن (Cloudflare)
async function runAsync(it, exec) {
  let input, err, threw = false;
  for (;;) {
    const step = threw ? it.throw(err) : it.next(input);
    threw = false;
    if (step.done) return step.value;
    try { input = await exec(step.value); } catch (e) { err = e; threw = true; }
  }
}

// ===================== التأثيرات =====================
const DB = {
  all: function (t) { return fx('db.all', t); },
  get: function (t, id) { return fx('db.get', t, String(id == null ? '' : id)); },
  // مطابقة تامة لكل الحقول المعطاة: DB.find('regs', { programId: 'p1' })
  find: function (t, where) { return fx('db.find', t, where || {}); },
  one: function (t, where) { return fx('db.one', t, where || {}); },
  insert: function (t, row) { return fx('db.insert', t, row); },
  update: function (t, row) { return fx('db.update', t, row); },
  // حفظ عدة صفوف دفعة واحدة: الموجود يُحدَّث والجديد يُضاف
  save: function (t, rows) { return fx('db.save', t, rows || []); },
  remove: function (t, id) { return fx('db.remove', t, String(id)); },
  count: function (t) { return fx('db.count', t); }
};
// الملفات: المعرف الذي يرجع يُحفظ في الصفوف. المحتوى دائما base64
const Files = {
  put: function (folder, name, mime, b64, sub) { return fx('file.put', folder, name, mime, b64, sub || ''); },
  get: function (id) { return fx('file.get', id); },          // { b64, mime, name } أو null
  del: function (id) { return fx('file.del', id); },
  url: function (id) { return fx('file.url', id); }           // رابط للإدارة (Drive) أو ''
};
// إعدادات وقيم صغيرة (خصائص السكربت الآن، وجدول kv في D1)
const KV = {
  get: function (k) { return fx('kv.get', k); },
  set: function (k, v) { return fx('kv.set', k, v == null ? '' : String(v)); },
  all: function () { return fx('kv.all'); }
};
const Cache = {
  get: function (k) { return fx('cache.get', k); },
  put: function (k, v, ttl) { return fx('cache.put', k, String(v), ttl || 600); },
  del: function (k) { return fx('cache.del', k); }
};
const Lock = {
  on: function () { return fx('lock.on'); },
  off: function () { return fx('lock.off'); }
};
const Net = {
  // { status, text }
  fetch: function (url, opt) { return fx('net.fetch', url, opt || {}); }
};
const Mail = {
  // { to, subject, html, name, attachments: [{ b64, mime, name }] }
  send: function (m) { return fx('mail.send', m); }
};
// الميثاق والقوالب (Google Docs الآن وبعد النقل عبر Google API)
const Docs = {
  render: function (job) { return fx('docs.render', job); },        // → { b64, mime }
  importWord: function (file, name) { return fx('docs.import', file, name); }, // → templateId
  check: function (id) { return fx('docs.check', id); },            // → { name } أو خطأ
  text: function (id) { return fx('docs.text', id); },
  defaultTemplate: function () { return fx('docs.default'); }
};
// نسخة ورقة البرنامج في الشيت (Apps Script فقط، وفي Cloudflare لا تفعل شيئا)
const Mirror = { program: function (r, prog) { return fx('mirror.program', r, prog); } };
const Sys = {
  log: function (m) { return fx('sys.log', m); },
  env: function () { return fx('sys.env'); },               // 'prod' | 'test' | 'dev'
  realNow: function () { return fx('sys.now'); },           // الوقت الفعلي (ms)
  backup: function (label) { return fx('sys.backup', label); },
  uuid: function () { return fx('sys.uuid'); },
  sha256: function (s) { return fx('sys.sha256', s); }       // base64
};

// ===================== أخطاء ونتائج =====================
function fail(msg, code) { const e = new Error(msg); e.user = true; if (code) e.code = code; throw e; }

// ===================== أدوات عامة (بلا تأثيرات) =====================
const YES = 'نعم', NO = 'لا';
const TZ = 'Asia/Riyadh';
function J(s, d) { if (s && typeof s === 'object') return s; try { const v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } }
function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n || 500); }
function digits(v) {
  return String(v == null ? '' : v).replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
    .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/\D/g, '');
}
function num(v, d) { const n = Number(String(v == null ? '' : v).replace(/[٠-٩]/g, function (x) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(x); }).replace(/[^\d.\-]/g, '')); return isFinite(n) && String(v).trim() !== '' ? n : (d == null ? 0 : d); }
function h(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function toAr(v) { return String(v == null ? '' : v).replace(/\d/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[d]; }); }
function pad2(n) { return ('0' + n).slice(-2); }
function firstName(n) { return String(n || '').split(/\s+/)[0] || ''; }
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function round2(n) { return Math.round(Number(n || 0) * 100) / 100; }
function okPhone(p) { return /^05\d{8}$/.test(p); }
function okEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); }
function okId(id) { return /^[12]\d{9}$/.test(id); }
function maskEmail(e) { const a = String(e).split('@'); if (a.length < 2) return ''; const d = a[1].split('.'); return a[0].slice(0, 2) + '•••@' + d[0].slice(0, 1) + '•••.' + d.slice(1).join('.'); }
function maskPhone(p) { p = String(p || ''); return p ? p.slice(0, 3) + '•••' + p.slice(-4) : ''; }
function maskIban(v) { v = String(v || '').replace(/\s/g, ''); return v ? v.slice(0, 4) + '••••' + v.slice(-4) : ''; }

// معرفات عشوائية: من uuid يولده المحوّل
function* newToken() { return ((yield Sys.uuid()) + (yield Sys.uuid())).replace(/-/g, ''); }
function* newId(prefix) { return (prefix || '') + (yield Sys.uuid()).replace(/-/g, '').slice(0, 10); }
function* hash(s) { const salt = (yield KV.get('SALT')) || ''; return yield Sys.sha256(salt + '|' + s); }

// تسجيل العمليات والمهام المجدولة من ملفات الأجزاء (يقرؤها الموجّه 90-router.js)
const EXTRA_ROUTES = [];
function route(name, fn, auth) { EXTRA_ROUTES.push([name, fn, auth]); }
// كل مهمة: { name, label, due(ctx) → مفتاح التشغيل أو '' , run(ctx) }
const JOBS = [];
function job(def) { JOBS.push(def); }
