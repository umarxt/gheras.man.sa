/* محوّل الذاكرة: للتجربة المحلية (server/dev.mjs) والاختبارات. يحفظ في ملف JSON اختياريا.
 * يُدمج بعد النواة، ويصدّر createMemoryHost(). */

function createMemoryHost(opts) {
  opts = opts || {};
  const fs = opts.fs, file = opts.file;
  let S = { tables: {}, kv: {}, files: {}, cache: {}, seq: 0 };
  if (fs && file && fs.existsSync(file)) { try { S = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {} }
  const env = opts.env || 'dev';
  const sent = [];      // البريد المرسل (للاختبارات)
  const fetched = [];   // طلبات الشبكة (للاختبارات)
  let dirty = false;
  const crypto = opts.crypto;
  const save = function () { if (dirty && fs && file) { fs.writeFileSync(file, JSON.stringify(S)); dirty = false; } };
  const T = function (t) { if (!TABLES[t]) throw new Error('جدول غير معروف: ' + t); return S.tables[t] || (S.tables[t] = []); };
  const pk = function (t) { return TABLES[t].pk; };
  const norm = function (t, row) { const o = {}; TABLES[t].cols.forEach(function (c) { o[c[0]] = row[c[0]] == null ? '' : String(row[c[0]]); }); return o; };
  const copy = function (o) { return o ? Object.assign({}, o) : null; };
  const match = function (row, where) { for (const k in where) if (String(row[k]) !== String(where[k])) return false; return true; };

  function exec(e) {
    const a = e.a;
    switch (e.fx) {
      case 'db.all': return T(a[0]).map(copy);
      case 'db.count': return T(a[0]).length;
      case 'db.get': return copy(T(a[0]).filter(function (r) { return r[pk(a[0])] === a[1]; })[0] || null);
      case 'db.find': return T(a[0]).filter(function (r) { return match(r, a[1]); }).map(copy);
      case 'db.one': return copy(T(a[0]).filter(function (r) { return match(r, a[1]); })[0] || null);
      case 'db.insert': {
        const k = pk(a[0]), row = norm(a[0], a[1]);
        if (!row[k]) throw new Error('مفتاح فارغ في ' + a[0]);
        if (T(a[0]).some(function (r) { return r[k] === row[k]; })) throw new Error('مكرر في ' + a[0] + ': ' + row[k]);
        T(a[0]).push(row); dirty = true; return true;
      }
      case 'db.update': {
        const k = pk(a[0]), rows = T(a[0]), i = rows.findIndex(function (r) { return r[k] === String(a[1][k]); });
        if (i < 0) throw new Error('غير موجود في ' + a[0] + ': ' + a[1][k]);
        rows[i] = norm(a[0], a[1]); dirty = true; return true;
      }
      case 'db.save': {
        const k = pk(a[0]), rows = T(a[0]);
        a[1].forEach(function (o) { const row = norm(a[0], o), i = rows.findIndex(function (r) { return r[k] === row[k]; }); if (i >= 0) rows[i] = row; else rows.push(row); });
        dirty = true; return true;
      }
      case 'db.remove': { const k = pk(a[0]); S.tables[a[0]] = T(a[0]).filter(function (r) { return r[k] !== a[1]; }); dirty = true; return true; }
      case 'file.put': { const id = 'f' + (++S.seq) + '_' + Math.random().toString(36).slice(2, 8); S.files[id] = { folder: a[0], name: a[1], mime: a[2], b64: a[3], sub: a[4] }; dirty = true; return id; }
      case 'file.get': { const f = S.files[a[0]]; return f ? { b64: f.b64, mime: f.mime, name: f.name } : null; }
      case 'file.del': delete S.files[a[0]]; dirty = true; return true;
      case 'file.url': return S.files[a[0]] ? 'memory://' + a[0] : '';
      case 'kv.get': return S.kv[a[0]] == null ? null : S.kv[a[0]];
      case 'kv.set': S.kv[a[0]] = a[1]; dirty = true; return true;
      case 'kv.all': return Object.assign({}, S.kv);
      case 'cache.get': { const c = S.cache[a[0]]; if (!c) return null; if (c.exp < Date.now()) { delete S.cache[a[0]]; return null; } return c.v; }
      case 'cache.put': S.cache[a[0]] = { v: a[1], exp: Date.now() + a[2] * 1000 }; return true;
      case 'cache.del': delete S.cache[a[0]]; return true;
      case 'lock.on': case 'lock.off': return true;
      case 'net.fetch': fetched.push({ url: a[0], opt: a[1] }); return opts.fetch ? opts.fetch(a[0], a[1]) : { status: 200, text: '{}' };
      case 'mail.send': sent.push(a[0]); return true;
      case 'docs.render': return { b64: tinyPdf(a[0]), mime: 'application/pdf' };
      case 'docs.import': return 'doc_' + Math.random().toString(36).slice(2, 10);
      case 'docs.check': return { name: 'قالب ' + a[0].slice(0, 6) };
      case 'docs.text': return S.kv['DOC_TEXT_' + a[0]] || DEV_CHARTER;
      case 'docs.default': return 'default';
      case 'mirror.program': return true;
      case 'sys.log': if (opts.log !== false) console.log('[log]', a[0]); return true;
      case 'sys.env': return env;
      case 'sys.now': return opts.now ? opts.now() : Date.now();
      case 'sys.backup': S.kv['LAST_BACKUP'] = JSON.stringify({ at: new Date().toISOString(), label: a[0], counts: counts() }); dirty = true; return 'memory-backup';
      case 'sys.uuid': return crypto.randomUUID();
      case 'sys.sha256': return crypto.createHash('sha256').update(a[0], 'utf8').digest('base64');
    }
    throw new Error('تأثير غير معروف: ' + e.fx);
  }
  function counts() { const o = {}; Object.keys(S.tables).forEach(function (t) { o[t] = S.tables[t].length; }); o.files = Object.keys(S.files).length; return o; }
  function request(p) {
    let out;
    try { out = runSync(handle(p), exec); } catch (err) { if (!(err && err.user)) console.error(err); out = errorReply(err); }
    save();
    return out;
  }
  function tick(only) { const r = runSync(cronTick(only || ''), exec); save(); return r; }
  function run(gen) { const r = runSync(gen, exec); save(); return r; }
  return { request: request, tick: tick, run: run, exec: exec, state: function () { return S; }, sent: sent, fetched: fetched, counts: counts, save: save };
}

const DEV_CHARTER = 'ميثاق التطوع — {البرنامج}\n\nأنا المتطوع/ـة: {الاسم}، {الجنسية}، رقم الهوية أو الإقامة: {رقم_الهوية}، جوال: {الجوال}، أتطوع في {البرنامج} لدى جمعية غراس لتنمية الطفل بدور {الدور}، وألتزم بما يلي:\n١. الحضور في الأيام المحددة بمجموع {ساعات_الدور}.\n٢. المحافظة على سلامة الأطفال وخصوصيتهم.\n\nالمهام: {مهام_الدور}\nالنقل: {تكلفة_النقل} — الإعاشة: {تكلفة_الإعاشة}\n\nتوقيع المتطوع: {توقيع_المتطوع}\nاعتماد الجمعية: {اسم_المشرف} {الختم} {توقيع_المشرف}';

// PDF صغير صالح (للتجربة المحلية فقط؛ الميثاق الحقيقي يولد من قالب Google Docs)
function tinyPdf(job) {
  const lines = ['Gheras charter (dev preview)', 'Reg: ' + String((job.map || {})['رقم_التسجيل'] || ''), 'Generated: ' + new Date().toISOString()];
  const content = 'BT /F1 14 Tf 60 780 Td ' + lines.map(function (l, i) { return (i ? '0 -22 Td ' : '') + '(' + l.replace(/[()\\]/g, '') + ') Tj'; }).join(' ') + ' ET';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let pdf = '%PDF-1.4\n', offs = [];
  objs.forEach(function (o, i) { offs.push(pdf.length); pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const x = pdf.length;
  pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(function (o) { return ('000000000' + o).slice(-10) + ' 00000 n \n'; }).join('') +
    'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
  return (typeof Buffer !== 'undefined' ? Buffer.from(pdf, 'latin1').toString('base64') : btoa(pdf));
}
