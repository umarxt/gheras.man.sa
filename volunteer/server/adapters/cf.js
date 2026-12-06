/* محوّل Cloudflare: النواة نفسها على Workers + D1. يُدمج بعد النواة في server/dist/worker.js (وحدة ES).
 * - كل جدول في TABLES جدول D1 بالاسم نفسه وأعمدة نصية، والمفتاح الأساسي pk.
 * - kv وcache جدولان صغيران. الملفات في D1 مقسّمة إلى قطع (لا يحتاج R2 ولا بطاقة دفع).
 * - المهام المجدولة: scheduled() كل ٥ دقائق ← cronTick().
 * - البيئة من متغير ENV في wrangler (test | prod). الميثاق والبريد: بدائل مؤقتة حتى يُربط Google API في النقل الكامل.
 * لا يتغير عند النقل إلا هذا الملف. */

const CF_CHUNK = 900000; // حجم قطعة الملف (أقل من حد صف D1)
let CF_ENV = null, CF_DB = null, CF_READY = false, CF_QUEUE = Promise.resolve();

function cfQ(name) { return '"' + String(name).replace(/"/g, '') + '"'; }
function cfCols(t) { if (!TABLES[t]) throw new Error('جدول غير معروف: ' + t); return TABLES[t].cols.map(function (c) { return c[0]; }); }
function cfNorm(t, row) { const o = {}; cfCols(t).forEach(function (c) { o[c] = row[c] == null ? '' : String(row[c]); }); return o; }
function cfWhere(t, where) {
  const cols = cfCols(t), keys = Object.keys(where || {}), vals = [];
  const parts = keys.map(function (k) { if (cols.indexOf(k) < 0) throw new Error('عمود غير معروف: ' + t + '.' + k); vals.push(String(where[k])); return cfQ(k) + ' = ?'; });
  return { sql: parts.length ? ' WHERE ' + parts.join(' AND ') : '', vals: vals };
}
function cfUpsert(t, row) {
  const cols = cfCols(t), k = TABLES[t].pk, r = cfNorm(t, row);
  return CF_DB.prepare('INSERT INTO ' + cfQ(t) + ' (' + cols.map(cfQ).join(',') + ') VALUES (' + cols.map(function () { return '?'; }).join(',') +
    ') ON CONFLICT(' + cfQ(k) + ') DO UPDATE SET ' + cols.filter(function (c) { return c !== k; }).map(function (c) { return cfQ(c) + '=excluded.' + cfQ(c); }).join(','))
    .bind(...cols.map(function (c) { return r[c]; }));
}

// ينشئ الجداول الناقصة ويضيف الأعمدة الجديدة (لا يحذف شيئا)
// بصمة المخطط: إن طابقت المحفوظة في kv فالجداول جاهزة (استعلام واحد بدل فحص كل الجداول في كل عامل جديد)
function cfSchemaSig() { let x = 0; const s = JSON.stringify(Object.keys(TABLES).map(function (t) { return [t, cfCols(t)]; })); for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return 'v1:' + x; }
async function cfSchema() {
  if (CF_READY) return false;
  const sig = cfSchemaSig();
  try { const r = await CF_DB.prepare('SELECT v FROM kv WHERE k = ?').bind('CF_SCHEMA').first(); if (r && r.v === sig) { CF_READY = true; return false; } } catch (e) {}
  const have = {};
  (await CF_DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.forEach(function (r) { have[r.name] = 1; });
  const st = [];
  if (!have.kv) st.push('CREATE TABLE kv (k TEXT PRIMARY KEY, v TEXT)');
  if (!have.cache) st.push('CREATE TABLE cache (k TEXT PRIMARY KEY, v TEXT, exp INTEGER)');
  if (!have.files) st.push('CREATE TABLE files (id TEXT PRIMARY KEY, folder TEXT, name TEXT, mime TEXT, sub TEXT, parts INTEGER, at TEXT)');
  if (!have.file_parts) st.push('CREATE TABLE file_parts (id TEXT, idx INTEGER, data TEXT, PRIMARY KEY (id, idx))');
  for (const t in TABLES) {
    const cols = cfCols(t), k = TABLES[t].pk;
    if (!have[t]) { st.push('CREATE TABLE ' + cfQ(t) + ' (' + cols.map(function (c) { return cfQ(c) + " TEXT NOT NULL DEFAULT ''" + (c === k ? ' PRIMARY KEY' : ''); }).join(', ') + ')'); continue; }
    const got = (await CF_DB.prepare('PRAGMA table_info(' + cfQ(t) + ')').all()).results.map(function (r) { return r.name; });
    cols.forEach(function (c) { if (got.indexOf(c) < 0) st.push('ALTER TABLE ' + cfQ(t) + ' ADD COLUMN ' + cfQ(c) + " TEXT NOT NULL DEFAULT ''"); });
  }
  if (st.length) await CF_DB.batch(st.map(function (s) { return CF_DB.prepare(s); }));
  CF_READY = true;
  return sig; // يُحفظ بعد setupData
}

function cfB64(buf) { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }

async function cfRaw(e) {
  const a = e.a;
  CF_RC.q++;
  switch (e.fx) {
    case 'db.all': return (await CF_DB.prepare('SELECT * FROM ' + cfQ(a[0]) + ' ORDER BY rowid').all()).results;
    case 'db.count': return (await CF_DB.prepare('SELECT COUNT(*) AS n FROM ' + cfQ(a[0])).first()).n;
    case 'db.get': cfCols(a[0]); return (await CF_DB.prepare('SELECT * FROM ' + cfQ(a[0]) + ' WHERE ' + cfQ(TABLES[a[0]].pk) + ' = ?').bind(a[1]).first()) || null;
    case 'db.find': { const w = cfWhere(a[0], a[1]); return (await CF_DB.prepare('SELECT * FROM ' + cfQ(a[0]) + w.sql + ' ORDER BY rowid').bind(...w.vals).all()).results; }
    case 'db.one': { const w = cfWhere(a[0], a[1]); return (await CF_DB.prepare('SELECT * FROM ' + cfQ(a[0]) + w.sql + ' ORDER BY rowid LIMIT 1').bind(...w.vals).first()) || null; }
    case 'db.insert': {
      const cols = cfCols(a[0]), k = TABLES[a[0]].pk, r = cfNorm(a[0], a[1]);
      if (!r[k]) throw new Error('مفتاح فارغ في ' + a[0]);
      try {
        await CF_DB.prepare('INSERT INTO ' + cfQ(a[0]) + ' (' + cols.map(cfQ).join(',') + ') VALUES (' + cols.map(function () { return '?'; }).join(',') + ')')
          .bind(...cols.map(function (c) { return r[c]; })).run();
      } catch (err) { if (/UNIQUE/i.test(String(err))) throw new Error('مكرر في ' + a[0] + ': ' + r[k]); throw err; }
      return true;
    }
    case 'db.update': {
      const cols = cfCols(a[0]), k = TABLES[a[0]].pk, r = cfNorm(a[0], a[1]), set = cols.filter(function (c) { return c !== k; });
      const res = await CF_DB.prepare('UPDATE ' + cfQ(a[0]) + ' SET ' + set.map(function (c) { return cfQ(c) + ' = ?'; }).join(',') + ' WHERE ' + cfQ(k) + ' = ?')
        .bind(...set.map(function (c) { return r[c]; }).concat([r[k]])).run();
      if (!res.meta.changes) throw new Error('غير موجود في ' + a[0] + ': ' + r[k]);
      return true;
    }
    case 'db.save': {
      const rows = a[1] || [];
      for (let i = 0; i < rows.length; i += 50) await CF_DB.batch(rows.slice(i, i + 50).map(function (o) { return cfUpsert(a[0], o); }));
      return true;
    }
    case 'db.remove': cfCols(a[0]); await CF_DB.prepare('DELETE FROM ' + cfQ(a[0]) + ' WHERE ' + cfQ(TABLES[a[0]].pk) + ' = ?').bind(a[1]).run(); return true;
    case 'file.put': {
      const id = 'f' + crypto.randomUUID().replace(/-/g, '').slice(0, 16), b64 = String(a[3] || ''), parts = [];
      for (let i = 0; i * CF_CHUNK < b64.length || i === 0; i++) parts.push(CF_DB.prepare('INSERT INTO file_parts (id, idx, data) VALUES (?,?,?)').bind(id, i, b64.slice(i * CF_CHUNK, (i + 1) * CF_CHUNK)));
      parts.push(CF_DB.prepare('INSERT INTO files (id, folder, name, mime, sub, parts, at) VALUES (?,?,?,?,?,?,?)').bind(id, String(a[0] || ''), String(a[1] || ''), String(a[2] || ''), String(a[4] || ''), parts.length, new Date().toISOString()));
      await CF_DB.batch(parts);
      return id;
    }
    case 'file.get': {
      const f = await CF_DB.prepare('SELECT * FROM files WHERE id = ?').bind(a[0]).first();
      if (!f) return null;
      const p = (await CF_DB.prepare('SELECT data FROM file_parts WHERE id = ? ORDER BY idx').bind(a[0]).all()).results;
      return { b64: p.map(function (x) { return x.data; }).join(''), mime: f.mime, name: f.name };
    }
    case 'file.del': await CF_DB.batch([CF_DB.prepare('DELETE FROM file_parts WHERE id = ?').bind(a[0]), CF_DB.prepare('DELETE FROM files WHERE id = ?').bind(a[0])]); return true;
    case 'file.url': return '';
    case 'kv.get': { const r = await CF_DB.prepare('SELECT v FROM kv WHERE k = ?').bind(a[0]).first(); return r ? r.v : null; }
    case 'kv.set': await CF_DB.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(a[0], String(a[1])).run(); return true;
    case 'kv.all': { const o = {}; (await CF_DB.prepare('SELECT k, v FROM kv').all()).results.forEach(function (r) { o[r.k] = r.v; }); return o; }
    case 'cache.get': { const r = await CF_DB.prepare('SELECT v, exp FROM cache WHERE k = ?').bind(a[0]).first(); if (!r) return null; if (r.exp < Date.now()) { await CF_DB.prepare('DELETE FROM cache WHERE k = ?').bind(a[0]).run(); return null; } return r.v; }
    case 'cache.put': await CF_DB.prepare('INSERT INTO cache (k, v, exp) VALUES (?,?,?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp').bind(a[0], String(a[1]), Date.now() + a[2] * 1000).run(); return true;
    case 'cache.del': await CF_DB.prepare('DELETE FROM cache WHERE k = ?').bind(a[0]).run(); return true;
    case 'lock.on': case 'lock.off': return true; // الطلبات متسلسلة في cfRun
    case 'net.fetch': {
      const o = a[1] || {}, headers = Object.assign({}, o.headers || {});
      if (o.contentType) headers['content-type'] = o.contentType;
      const r = await fetch(a[0], { method: String(o.method || 'get').toUpperCase(), headers: headers, body: o.payload == null ? undefined : o.payload });
      return { status: r.status, text: await r.text() };
    }
    case 'mail.send': throw new Error('البريد غير مربوط في نسخة Cloudflare التجريبية');
    case 'docs.render': return { b64: cfTinyPdf(a[0]), mime: 'application/pdf' };
    case 'docs.import': return 'doc_' + crypto.randomUUID().slice(0, 8);
    case 'docs.check': return { name: 'قالب ' + String(a[0]).slice(0, 6) };
    case 'docs.text': { const r = await CF_DB.prepare('SELECT v FROM kv WHERE k = ?').bind('DOC_TEXT_' + a[0]).first(); return r ? r.v : CF_CHARTER; }
    case 'docs.default': return 'default';
    case 'mirror.program': return true;
    case 'sys.log': console.log('[log]', a[0]); return true;
    case 'sys.env': return (CF_ENV && CF_ENV.ENV) || 'prod';
    case 'sys.now': return Date.now();
    case 'sys.backup': {
      const counts = {};
      for (const t in TABLES) counts[t] = (await CF_DB.prepare('SELECT COUNT(*) AS n FROM ' + cfQ(t)).first()).n;
      await CF_DB.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind('LAST_BACKUP', JSON.stringify({ at: new Date().toISOString(), label: a[0], counts: counts })).run();
      return 'd1-time-travel'; // D1 يحفظ نسخا تلقائية (Time Travel) لثلاثين يوما
    }
    case 'sys.uuid': return crypto.randomUUID();
    case 'sys.sha256': return cfB64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(a[0]))));
  }
  throw new Error('تأثير غير معروف: ' + e.fx);
}

// ذاكرة الطلب الواحد: يُقرأ الجدول أو جدول kv مرة واحدة في الطلب، ثم تُخدم القراءات التالية منها
// والكتابة تذهب إلى D1 فورا وتُطبَّق على النسخة نفسها. تُفرَّغ مع كل طلب (عدة عوامل قد تعمل معا).
let CF_RC = { all: {}, kv: null, q: 0 };
function cfCopy(o) { return o ? Object.assign({}, o) : null; }
function cfMatch(row, where) { for (const k in where) if (String(row[k]) !== String(where[k])) return false; return true; }
async function cfTable(t) { if (!CF_RC.all[t]) CF_RC.all[t] = await cfRaw({ fx: 'db.all', a: [t] }); return CF_RC.all[t]; }
async function cfKv() { if (!CF_RC.kv) CF_RC.kv = await cfRaw({ fx: 'kv.all', a: [] }); return CF_RC.kv; }
async function cfExec(e) {
  const a = e.a, t = a[0];
  switch (e.fx) {
    case 'db.all': return (await cfTable(t)).map(cfCopy);
    case 'db.count': return (await cfTable(t)).length;
    case 'db.get': { cfCols(t); const k = TABLES[t].pk; return cfCopy((await cfTable(t)).filter(function (r) { return r[k] === a[1]; })[0] || null); }
    case 'db.find': cfWhere(t, a[1]); return (await cfTable(t)).filter(function (r) { return cfMatch(r, a[1]); }).map(cfCopy);
    case 'db.one': cfWhere(t, a[1]); return cfCopy((await cfTable(t)).filter(function (r) { return cfMatch(r, a[1]); })[0] || null);
    case 'db.insert': { await cfRaw(e); if (CF_RC.all[t]) CF_RC.all[t].push(cfNorm(t, a[1])); return true; }
    case 'db.update': {
      await cfRaw(e);
      const rows = CF_RC.all[t], k = TABLES[t].pk;
      if (rows) { const r = cfNorm(t, a[1]), i = rows.findIndex(function (x) { return x[k] === r[k]; }); if (i >= 0) rows[i] = r; }
      return true;
    }
    case 'db.save': {
      await cfRaw(e);
      const rows = CF_RC.all[t], k = TABLES[t].pk;
      if (rows) (a[1] || []).forEach(function (o) { const r = cfNorm(t, o), i = rows.findIndex(function (x) { return x[k] === r[k]; }); if (i >= 0) rows[i] = r; else rows.push(r); });
      return true;
    }
    case 'db.remove': { await cfRaw(e); if (CF_RC.all[t]) { const k = TABLES[t].pk; CF_RC.all[t] = CF_RC.all[t].filter(function (r) { return r[k] !== a[1]; }); } return true; }
    case 'kv.get': { const kv = await cfKv(); return kv[t] == null ? null : kv[t]; }
    case 'kv.set': await cfRaw(e); (await cfKv())[t] = String(a[1]); return true;
    case 'kv.all': return Object.assign({}, await cfKv());
  }
  return cfRaw(e);
}

// متغيرات النواة العامة (الوقت والبيئة) مشتركة داخل العامل، فننفذ الطلبات واحدا بعد الآخر
function cfRun(env, gen) {
  const job = CF_QUEUE.then(async function () {
    CF_ENV = env; CF_DB = env.DB; CF_RC = { all: {}, kv: null, q: 0 };
    const sig = await cfSchema();
    if (sig) {
      await runAsync((function* () { yield* beginRequest(); yield* setupData(); })(), cfExec);
      await CF_DB.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind('CF_SCHEMA', sig).run();
    }
    const t0 = Date.now(), out = await runAsync(gen(), cfExec);
    CF_RC.ms = Date.now() - t0;
    return out;
  });
  CF_QUEUE = job.catch(function () {});
  return job;
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    if (u.pathname === '/api') {
      if (req.method !== 'POST') return new Response('POST only', { status: 405 });
      let out;
      try {
        const p = await req.json();
        out = await cfRun(env, function* () { return yield* handle(p); });
      } catch (err) { if (!(err && err.user)) console.error(err && err.stack ? err.stack : err); out = errorReply(err); }
      return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-db': CF_RC.q + 'q ' + CF_RC.ms + 'ms' } });
    }
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response('not found', { status: 404 });
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cfRun(env, function* () { return yield* cronTick(''); }).catch(function (e) { console.error(e && e.stack ? e.stack : e); }));
  }
};

const CF_CHARTER = 'ميثاق التطوع — {البرنامج}\n\nأنا المتطوع/ـة: {الاسم}، {الجنسية}، رقم الهوية أو الإقامة: {رقم_الهوية}، جوال: {الجوال}، أتطوع في {البرنامج} لدى جمعية غراس لتنمية الطفل بدور {الدور}، وألتزم بما يلي:\n١. الحضور في الأيام المحددة بمجموع {ساعات_الدور}.\n٢. المحافظة على سلامة الأطفال وخصوصيتهم.\n\nالمهام: {مهام_الدور}\nالنقل: {تكلفة_النقل} — الإعاشة: {تكلفة_الإعاشة}\n\nتوقيع المتطوع: {توقيع_المتطوع}\nاعتماد الجمعية: {اسم_المشرف} {الختم} {توقيع_المشرف}';

// PDF مؤقت (النسخة التجريبية فقط؛ الميثاق الحقيقي يولّد من قالب Google Docs)
function cfTinyPdf(job) {
  const lines = ['Gheras charter (Cloudflare test preview)', 'Reg: ' + String((job.map || {})['رقم_التسجيل'] || ''), 'Generated: ' + new Date().toISOString()];
  const content = 'BT /F1 14 Tf 60 780 Td ' + lines.map(function (l, i) { return (i ? '0 -22 Td ' : '') + '(' + l.replace(/[^\x20-\x7e]/g, '').replace(/[()\\]/g, '') + ') Tj'; }).join(' ') + ' ET';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n';
  const offs = [];
  objs.forEach(function (o, i) { offs.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const x = pdf.length;
  pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(function (o) { return ('000000000' + o).slice(-10) + ' 00000 n \n'; }).join('') +
    'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
  return btoa(pdf);
}
