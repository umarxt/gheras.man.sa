/* ===================== محوّل Google Apps Script =====================
 * ينفّذ التأثيرات على: Google Sheets (الجداول) وDrive (الملفات) وخصائص السكربت (الإعدادات)
 * وMailApp (البريد) وUrlFetchApp (الواتساب) وGoogle Docs (الميثاق) ومشغلات الوقت (المهام المجدولة).
 *
 * الدوال التي تشغّلها يدويا من محرر Apps Script:
 *   setup()            التركيب لأول مرة (أو بعد التحديث): الأوراق والمجلدات والقالب الافتراضي والمشغل
 *   setTestEnv()       تجعل هذا المشروع «بيئة اختبار» (شغّلها في نسخة الاختبار فقط) ثم seedTest()
 *   seedTest()         بيانات تجريبية (بيئة الاختبار فقط)
 *   backupNow()        نسخة احتياطية من الشيت مع أعداد السجلات
 *   installTriggers()  مشغل كل ٥ دقائق للتنبيهات (يشغله setup تلقائيا)
 *   exportForCloudflare()  النقل: يرسل الجداول والملفات إلى Cloudflare (انظر docs/MIGRATION.md)
 */

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, name: 'تطوع غراس', env: gasEnv() })).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  let out;
  try {
    const p = JSON.parse(e.postData.contents);
    out = runSync(handle(p), GAS_EXEC);
  } catch (err) {
    if (!(err && err.user)) console.error(err && err.stack ? err.stack : err);
    out = errorReply(err);
  } finally { gasUnlockAll(); }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function setup() {
  runSync(setupData(), GAS_EXEC);
  Object.keys(FOLDERS).forEach(function (k) { gasFolder(k); });
  let tpl = '';
  try { tpl = gasDefaultTemplate(); } catch (e) { Logger.log('تعذر إنشاء القالب الافتراضي: ' + e); }
  const ss = SpreadsheetApp.getActive();
  const sheet = ss.getSheetByName('Sheet1') || ss.getSheetByName('ورقة1');
  if (sheet && ss.getSheets().length > 1 && sheet.getLastRow() === 0) ss.deleteSheet(sheet);
  installTriggers();
  Logger.log('تم التركيب (' + gasEnv() + '). المجلد الرئيسي: ' + gasRoot().getUrl());
  if (tpl) Logger.log('القالب الافتراضي: ' + DriveApp.getFileById(tpl).getUrl());
  Logger.log('رمز دخول اللوحة المبدئي: ' + CONFIG.ADMIN_CODE + ' (غيّره من الإعدادات بعد الدخول)');
}
function setTestEnv() {
  PropertiesService.getScriptProperties().setProperty('ENV', 'test');
  Logger.log('هذا المشروع الآن بيئة اختبار: المحاكاة مفعلة، والرسائل لا ترسل فعليا. شغّل seedTest للبيانات التجريبية.');
}
function seedTest() { Logger.log(JSON.stringify(runSync((function* () { yield* beginRequest(); return yield* seedTestData(false); })(), GAS_EXEC))); }
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cronTickGas') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('cronTickGas').timeBased().everyMinutes(5).create();
}
function cronTickGas() {
  try { const r = runSync(cronTick(''), GAS_EXEC); if (r.length) console.log(JSON.stringify(r)); }
  finally { gasUnlockAll(); }
}
function backupNow() { Logger.log(GAS_EXEC(fx('sys.backup', 'يدوي'))); }

// ===================== التنفيذ =====================
function gasEnv() { return PropertiesService.getScriptProperties().getProperty('ENV') === 'test' ? 'test' : 'prod'; }
function gasProps() { return PropertiesService.getScriptProperties(); }
let GAS_LOCK = 0;
function gasUnlockAll() { if (GAS_LOCK > 0) { GAS_LOCK = 0; try { LockService.getScriptLock().releaseLock(); } catch (e) {} } }

function GAS_EXEC(e) {
  const a = e.a;
  switch (e.fx) {
    case 'db.all': return gasT(a[0]).rows.map(gasPlain);
    case 'db.count': return gasT(a[0]).rows.length;
    case 'db.get': { const t = gasT(a[0]); return gasPlain(t.byPk[a[1]] || null); }
    case 'db.find': return gasT(a[0]).rows.filter(function (r) { return gasMatch(r, a[1]); }).map(gasPlain);
    case 'db.one': return gasPlain(gasT(a[0]).rows.filter(function (r) { return gasMatch(r, a[1]); })[0] || null);
    case 'db.insert': gasWrite(a[0], [a[1]], true); return true;
    case 'db.update': gasWrite(a[0], [a[1]], false); return true;
    case 'db.save': gasWrite(a[0], a[1], null); return true;
    case 'db.remove': {
      const t = gasT(a[0]), r = t.byPk[a[1]];
      if (r) { t.sh.deleteRow(r._r); delete GAS_SNAP[a[0]]; }
      return true;
    }
    case 'file.put': {
      const parent = a[4] ? gasSub(gasFolder(a[0]), a[4]) : gasFolder(a[0]);
      return parent.createFile(Utilities.newBlob(Utilities.base64Decode(a[3]), a[2], a[1])).getId();
    }
    case 'file.get': {
      try { const f = DriveApp.getFileById(a[0]); if (f.isTrashed()) return null; const b = f.getBlob(); return { b64: Utilities.base64Encode(b.getBytes()), mime: b.getContentType(), name: f.getName() }; }
      catch (x) { return null; }
    }
    case 'file.del': try { DriveApp.getFileById(a[0]).setTrashed(true); } catch (x) {} return true;
    case 'file.url': try { return DriveApp.getFileById(a[0]).getUrl(); } catch (x) { return ''; }
    case 'kv.get': return gasProps().getProperty(a[0]);
    case 'kv.set': gasProps().setProperty(a[0], a[1]); return true;
    case 'kv.all': return gasProps().getProperties();
    case 'cache.get': return gasCacheGet(a[0]);
    case 'cache.put': gasCachePut(a[0], a[1], a[2]); return true;
    case 'cache.del': try { const c = CacheService.getScriptCache(); c.remove(a[0]); c.remove(a[0] + '_n'); } catch (x) {} return true;
    case 'lock.on': if (GAS_LOCK++ === 0) LockService.getScriptLock().waitLock(30000); return true;
    case 'lock.off': if (GAS_LOCK > 0 && --GAS_LOCK === 0) LockService.getScriptLock().releaseLock(); return true;
    case 'net.fetch': {
      const o = a[1] || {};
      const res = UrlFetchApp.fetch(a[0], { method: o.method || 'get', contentType: o.contentType, headers: o.headers || {}, payload: o.payload, muteHttpExceptions: true });
      return { status: res.getResponseCode(), text: res.getContentText() };
    }
    case 'mail.send': {
      const m = a[0];
      const opt = { to: m.to, subject: m.subject, htmlBody: m.html, name: m.name || CONFIG.SENDER_NAME };
      if (m.attachments && m.attachments.length) opt.attachments = m.attachments.map(function (x) { return Utilities.newBlob(Utilities.base64Decode(x.b64), x.mime, x.name); });
      MailApp.sendEmail(opt);
      return true;
    }
    case 'docs.render': return gasRender(a[0]);
    case 'docs.import': return gasImportWord(a[0], a[1]);
    case 'docs.check': {
      try { DocumentApp.openById(a[0]); } catch (x) { fail('ما قدرنا نفتح ملف Google Docs. تأكد أنه مشارك مع حساب ' + Session.getEffectiveUser().getEmail()); }
      return { name: DriveApp.getFileById(a[0]).getName() };
    }
    case 'docs.text': return DocumentApp.openById(a[0]).getBody().getText().slice(0, 45000);
    case 'docs.default': return gasDefaultTemplate();
    case 'mirror.program': gasMirror(a[0], a[1]); return true;
    case 'sys.log': console.log(a[0]); return true;
    case 'sys.env': return gasEnv();
    case 'sys.now': return Date.now();
    case 'sys.backup': return gasBackup(a[0]);
    case 'sys.uuid': return Utilities.getUuid();
    case 'sys.sha256': return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, a[0], Utilities.Charset.UTF_8));
  }
  throw new Error('تأثير غير معروف: ' + e.fx);
}

// ——— الجداول على Sheets: نسخة في الذاكرة لكل تنفيذ، والكتابة صف بصف ———
let GAS_SNAP = {};
function gasT(key) {
  if (GAS_SNAP[key]) return GAS_SNAP[key];
  const def = TABLES[key];
  if (!def) throw new Error('جدول غير معروف: ' + key);
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.setRightToLeft(true);
    sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols.map(function (c) { return c[1]; })]);
    gasStyleHeader(sh, def.cols.length);
    sh.getRange(1, 1, sh.getMaxRows(), def.cols.length).setNumberFormat('@');
  }
  // ربط الأعمدة بعناوينها؛ العمود الناقص يضاف في آخر الورقة
  const lastCol = Math.max(1, sh.getLastColumn());
  const head = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (x) { return String(x).trim(); });
  const idx = {};
  def.cols.forEach(function (c, i) {
    let j = head.indexOf(c[1]);
    if (j < 0 && i < head.length && head[i] === '') j = i;
    if (j < 0) {
      j = head.length; head.push(c[1]);
      sh.getRange(1, j + 1).setValue(c[1]);
      gasStyleHeader(sh, j + 1);
      sh.getRange(1, j + 1, sh.getMaxRows(), 1).setNumberFormat('@');
    }
    idx[c[0]] = j;
  });
  const width = head.length, last = sh.getLastRow();
  const raw = last >= 2 ? sh.getRange(2, 1, last - 1, width).getValues() : [];
  const pkCol = idx[def.pk];
  const rows = [], byPk = {};
  raw.forEach(function (r, i) {
    const o = { _r: i + 2, _raw: r };
    def.cols.forEach(function (c) { o[c[0]] = gasCell(r[idx[c[0]]]); });
    if (o[def.pk] === '' && r[pkCol] === '') return;
    rows.push(o); if (o[def.pk]) byPk[o[def.pk]] = o;
  });
  GAS_SNAP[key] = { sh: sh, idx: idx, width: width, rows: rows, byPk: byPk, def: def };
  return GAS_SNAP[key];
}
function gasPlain(o) { if (!o) return null; const x = {}; for (const k in o) if (k !== '_r' && k !== '_raw') x[k] = o[k]; return x; }
function gasMatch(r, w) { for (const k in w) if (String(r[k]) !== String(w[k])) return false; return true; }
function gasCell(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, v.getFullYear() < 1901 ? 'HH:mm' : 'yyyy-MM-dd');
  return v == null ? '' : String(v);
}
function gasClip(v) { return v == null ? '' : String(v).slice(0, 49500); }
// insert: true جديد فقط | false موجود فقط | null حسب الوجود
function gasWrite(key, list, insert) {
  if (!list.length) return;
  const adds = [];
  list.forEach(function (o) { gasWriteOne(key, o, insert, adds, 0); });
  if (adds.length) {
    const t = gasT(key);
    const start = Math.max(2, t.sh.getLastRow() + 1);
    t.sh.getRange(start, 1, adds.length, t.width).setNumberFormat('@').setValues(adds.map(function (r) { return r._raw; }));
    adds.forEach(function (r, i) { r._r = start + i; });
  }
}
function gasWriteOne(key, o, insert, adds, depth) {
  const t = gasT(key), pk = t.def.pk;
  const id = String(o[pk] == null ? '' : o[pk]);
  if (!id) throw new Error('مفتاح فارغ في ' + key);
  const cur = t.byPk[id];
  if (insert === true && cur) throw new Error('مكرر في ' + key + ': ' + id);
  if (insert === false && !cur) throw new Error('غير موجود في ' + key + ': ' + id);
  if (cur && cur._r && gasCell(t.sh.getRange(cur._r, t.idx[pk] + 1).getValue()) !== id) {
    // تحرك الصف (حذف صفوف من تنفيذ آخر): أعد القراءة وحاول مرة
    if (depth) throw new Error('تغيرت البيانات أثناء الحفظ، حاول مرة أخرى');
    delete GAS_SNAP[key];
    return gasWriteOne(key, o, insert, adds, 1);
  }
  const raw = cur ? cur._raw.slice() : new Array(t.width).fill('');
  while (raw.length < t.width) raw.push('');
  t.def.cols.forEach(function (c) { if (c[0] in o) raw[t.idx[c[0]]] = gasClip(o[c[0]]); });
  const row = { _raw: raw };
  t.def.cols.forEach(function (c) { row[c[0]] = String(raw[t.idx[c[0]]] == null ? '' : raw[t.idx[c[0]]]); });
  if (cur && cur._r) {
    row._r = cur._r;
    t.sh.getRange(cur._r, 1, 1, t.width).setNumberFormat('@').setValues([raw]);
    t.rows[t.rows.indexOf(cur)] = row;
  } else if (cur) { // أضيف في نفس الدفعة ولم يكتب بعد
    cur._raw = raw; t.def.cols.forEach(function (c) { cur[c[0]] = row[c[0]]; }); return;
  } else { adds.push(row); t.rows.push(row); }
  t.byPk[id] = row;
}
function gasStyleHeader(sh, n) {
  sh.getRange(1, 1, 1, n).setBackground('#1C437D').setFontColor('#FFFFFF').setFontWeight('bold');
  sh.setFrozenRows(1);
}

// ——— الذاكرة المؤقتة (تقسيم القيم الكبيرة) ———
function gasCachePut(key, s, ttl) {
  try {
    const c = CacheService.getScriptCache(), size = 90000, n = Math.ceil(s.length / size);
    if (n <= 1) { c.put(key, s, Math.min(ttl, 21600)); c.remove(key + '_n'); return; }
    if (n > 20) return;
    const parts = {};
    for (let i = 0; i < n; i++) parts[key + '_' + i] = s.slice(i * size, (i + 1) * size);
    parts[key + '_n'] = String(n);
    c.putAll(parts, Math.min(ttl, 21600)); c.remove(key);
  } catch (e) { console.error(e); }
}
function gasCacheGet(key) {
  try {
    const c = CacheService.getScriptCache(), v = c.get(key);
    if (v != null) return v;
    const n = Number(c.get(key + '_n') || 0);
    if (!n) return null;
    const keys = []; for (let i = 0; i < n; i++) keys.push(key + '_' + i);
    const got = c.getAll(keys); let s = '';
    for (let i = 0; i < n; i++) { if (got[keys[i]] == null) return null; s += got[keys[i]]; }
    return s;
  } catch (e) { return null; }
}

// ——— المجلدات ———
function gasRoot() {
  const P = gasProps(), id = P.getProperty('ROOT_FOLDER');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = DriveApp.createFolder(CONFIG.ROOT_FOLDER + (gasEnv() === 'test' ? ' (اختبار)' : ''));
  P.setProperty('ROOT_FOLDER', f.getId());
  return f;
}
function gasFolder(key) {
  const P = gasProps(), pk = 'FOLDER_' + key, id = P.getProperty(pk);
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = gasRoot().createFolder(FOLDERS[key] || key);
  P.setProperty(pk, f.getId());
  return f;
}
function gasSub(parent, name) {
  name = String(name || 'عام').replace(/[\/\\]/g, ' ').slice(0, 100);
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

// ——— النسخ الاحتياطي: نسخة كاملة من ملف الشيت في مجلد «نسخ احتياطية» مع أعداد السجلات ———
function gasBackup(label) {
  const ss = SpreadsheetApp.getActive();
  const counts = {};
  Object.keys(TABLES).forEach(function (k) { const sh = ss.getSheetByName(TABLES[k].name); if (sh) counts[k] = Math.max(0, sh.getLastRow() - 1); });
  const name = 'نسخة احتياطية - ' + Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH-mm') + ' - ' + label;
  const copy = DriveApp.getFileById(ss.getId()).makeCopy(name, gasSub(gasRoot(), 'نسخ احتياطية'));
  const rec = { at: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), label: label, id: copy.getId(), url: copy.getUrl(), counts: counts };
  gasProps().setProperty('LAST_BACKUP', JSON.stringify(rec));
  return JSON.stringify(rec);
}

// ——— الميثاق من قالب Google Docs ———
function gasPh(k) {
  return '\\{\\s*' + k.split('_').map(function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('[ _]') + '\\s*\\}';
}
function gasSafe(v) { return String(v == null ? '' : v).replace(/\$/g, '＄').replace(/\\/g, '／'); }
function gasRender(job) {
  const tplId = job.templateId || gasDefaultTemplate();
  const tmp = DriveApp.getFileById(tplId).makeCopy('مؤقت - ' + (job.name || ''), gasFolder('tmp'));
  try {
    const doc = DocumentApp.openById(tmp.getId());
    const parts = [doc.getBody(), doc.getHeader(), doc.getFooter()].filter(function (x) { return x; });
    (job.append || []).forEach(function (ap) {
      if (!parts.some(function (sec) { return sec.findText(gasPh(ap.key)); })) {
        doc.getBody().appendParagraph(ap.text).setLeftToRight(false).setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
      }
    });
    parts.forEach(function (sec) {
      Object.keys(job.images).forEach(function (k) {
        const im = job.images[k];
        let blob = null;
        if (im[0]) { try { blob = DriveApp.getFileById(im[0]).getBlob(); } catch (x) {} }
        gasPutImage(sec, k, blob, im[1], im[2]);
      });
      Object.keys(job.map).forEach(function (k) { sec.replaceText(gasPh(k), gasSafe(job.map[k])); });
      sec.replaceText('\\{[^{}\\n]{1,40}\\}', '');
    });
    doc.saveAndClose();
    return { b64: Utilities.base64Encode(tmp.getAs(MimeType.PDF).getBytes()), mime: 'application/pdf' };
  } finally { tmp.setTrashed(true); }
}
function gasPutImage(sec, key, blob, maxW, maxH) {
  const pat = gasPh(key);
  let found = sec.findText(pat), guard = 0;
  while (found && guard++ < 30) {
    const t = found.getElement().asText();
    const s = found.getStartOffset(), e = found.getEndOffsetInclusive();
    const par = t.getParent(), ptype = par.getType();
    const full = t.getText(), tail = full.substring(e + 1);
    let attrs = null;
    try { attrs = t.getAttributes(Math.max(0, s - 1)); } catch (x) {}
    t.deleteText(s, full.length - 1);
    if (blob && (ptype === DocumentApp.ElementType.PARAGRAPH || ptype === DocumentApp.ElementType.LIST_ITEM)) {
      const i = par.getChildIndex(t);
      const img = par.insertInlineImage(i + 1, blob);
      const w = img.getWidth(), hh = img.getHeight(), k = Math.min(maxW / w, maxH / hh, 1.5);
      img.setWidth(Math.round(w * k)).setHeight(Math.round(hh * k));
      if (tail) { const nt = par.insertText(i + 2, tail); if (attrs) { try { nt.setAttributes(attrs); } catch (x) {} } }
    } else if (tail) t.appendText(tail);
    found = sec.findText(pat);
  }
}
function gasImportWord(file, name) {
  const bytes = Utilities.base64Decode(String(file.b64).split(',').pop());
  const boundary = 'gheras' + Date.now();
  const meta = JSON.stringify({ name: name, mimeType: MimeType.GOOGLE_DOCS, parents: [gasFolder('templates').getId()] });
  const head = Utilities.newBlob('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta +
    '\r\n--' + boundary + '\r\nContent-Type: ' + (file.mime || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') + '\r\n\r\n').getBytes();
  const tail = Utilities.newBlob('\r\n--' + boundary + '--').getBytes();
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true', {
    method: 'post', contentType: 'multipart/related; boundary=' + boundary, payload: head.concat(bytes).concat(tail),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 300) { console.error(res.getContentText()); fail('تعذر تحويل القالب. تأكد أنه ملف Word صالح (.docx)'); }
  return JSON.parse(res.getContentText()).id;
}
function gasDefaultTemplate() {
  const P = gasProps(), id = P.getProperty('DEFAULT_TPL');
  if (id) { try { if (!DriveApp.getFileById(id).isTrashed()) return id; } catch (e) {} }
  const doc = DocumentApp.create('قالب ميثاق التطوع (الافتراضي)');
  const b = doc.getBody();
  b.setMarginTop(50).setMarginBottom(50).setMarginLeft(60).setMarginRight(60);
  const para = function (text, opt) {
    opt = opt || {};
    const p = b.appendParagraph(text);
    p.setLeftToRight(false).setAlignment(opt.center ? DocumentApp.HorizontalAlignment.CENTER : DocumentApp.HorizontalAlignment.RIGHT)
      .setSpacingAfter(opt.after == null ? 6 : opt.after).setLineSpacing(1.4);
    p.editAsText().setFontFamily('Arial').setFontSize(opt.size || 12).setForegroundColor(opt.color || '#14213A').setBold(!!opt.bold);
    return p;
  };
  const first = b.getParagraphs()[0];
  first.setText(CONFIG.ORG_NAME);
  first.setLeftToRight(false);
  first.setAlignment(DocumentApp.HorizontalAlignment.RIGHT);
  first.editAsText().setFontFamily('Arial').setFontSize(11).setForegroundColor('#27B5C1');
  para('ميثاق التطوع — {البرنامج}', { size: 20, color: '#1C437D', after: 14 });
  para('أنا المتطوع/ـة: {الاسم}، الجنسية: {الجنسية}، رقم الهوية أو الإقامة: {رقم_الهوية}، الجوال: {الجوال}، البريد: {البريد}.');
  para('أرغب في التطوع لدى ' + CONFIG.ORG_NAME + ' في {البرنامج}، وأقر بأني قرأت هذا الميثاق، وألتزم بما يلي:', { after: 10 });
  [
    'الحضور في الأيام والأوقات المحددة: {الأيام} {الوقت}، بمجموع {الساعات} ساعة تطوعية.',
    'المحافظة على سلامة الأطفال وخصوصيتهم، وعدم تصويرهم أو نشر صورهم أو بياناتهم.',
    'الالتزام بتوجيهات مشرف البرنامج وأنظمة الجمعية وقيمها، وحسن التعامل مع الجميع.',
    'المحافظة على سرية المعلومات التي أطّلع عليها أثناء التطوع.',
    'إبلاغ المشرف قبل وقت كاف عند تعذر الحضور أو الرغبة في الانسحاب.'
  ].forEach(function (t, i) { para(toAr(i + 1) + '. ' + t); });
  para('مكان التنفيذ: {المكان} — المدة: من {تاريخ_البداية} إلى {تاريخ_النهاية}', { after: 4 });
  para('رقم التسجيل: {رقم_التسجيل} — تاريخ التسجيل: {تاريخ_التسجيل}', { after: 18, color: '#6F6F6E', size: 10 });
  const tbl = b.appendTable([
    ['اعتماد الجمعية', 'صاحب العمل (لغير السعوديين عند الطلب)', 'المتطوع'],
    ['{الختم} {توقيع_المشرف}', '{توقيع_صاحب_العمل}', '{توقيع_المتطوع}'],
    ['{اسم_المشرف}\n{صفة_المشرف}\n{تاريخ_الاعتماد}', 'توقيع إلكتروني', '{الاسم}\n{التاريخ}']
  ]);
  tbl.setBorderColor('#D5DCE7');
  for (let i = 0; i < tbl.getNumRows(); i++) {
    for (let j = 0; j < tbl.getRow(i).getNumCells(); j++) {
      const c = tbl.getCell(i, j);
      c.setPaddingTop(6).setPaddingBottom(6);
      for (let k = 0; k < c.getNumChildren(); k++) {
        const ch = c.getChild(k);
        if (ch.getType() === DocumentApp.ElementType.PARAGRAPH) {
          ch.asParagraph().setLeftToRight(false).setAlignment(DocumentApp.HorizontalAlignment.CENTER)
            .editAsText().setFontFamily('Arial').setFontSize(i === 0 ? 11 : 10).setForegroundColor(i === 0 ? '#1C437D' : '#14213A');
        }
      }
    }
  }
  doc.saveAndClose();
  const f = DriveApp.getFileById(doc.getId());
  f.moveTo(gasFolder('templates'));
  P.setProperty('DEFAULT_TPL', f.getId());
  return f.getId();
}

// ——— ورقة لكل برنامج في الشيت (للاطلاع فقط) ———
function gasMirror(r, prog) {
  if (!prog || !prog.id) return;
  try {
    const ss = SpreadsheetApp.getActive(), P = gasProps();
    let sh = null;
    const sid = P.getProperty('PSHEET_' + prog.id);
    if (sid) sh = ss.getSheets().filter(function (s) { return String(s.getSheetId()) === sid; })[0] || null;
    if (!sh) {
      let name = ('برنامج - ' + prog.name).replace(/[\[\]*?\/\\:]/g, ' ').slice(0, 90);
      if (ss.getSheetByName(name)) name = (name + ' ' + prog.id).slice(0, 99);
      sh = ss.insertSheet(name);
      sh.setRightToLeft(true);
      sh.getRange(1, 1, 1, 8).setValues([['رقم التسجيل', 'تاريخ التسجيل', 'الحالة', 'الاسم', 'رقم الهوية', 'الجوال', 'البريد', 'الجنسية']]);
      gasStyleHeader(sh, 8);
      sh.getRange('A:Z').setNumberFormat('@');
      P.setProperty('PSHEET_' + prog.id, String(sh.getSheetId()));
    }
    const answers = J(r.answers, {});
    const headers = sh.getRange(1, 1, 1, Math.max(8, sh.getLastColumn())).getValues()[0].map(String);
    (prog.questions || []).forEach(function (q) {
      if (headers.indexOf(q.label) < 0) {
        headers.push(q.label);
        sh.getRange(1, headers.length).setValue(q.label);
        gasStyleHeader(sh, headers.length);
        sh.getRange(1, headers.length, sh.getMaxRows(), 1).setNumberFormat('@');
      }
    });
    const row = headers.map(function () { return ''; });
    [r.regId, r.created, r.status, r.name, r.nationalId, r.phone, r.email, r.nationality].forEach(function (v, i) { row[i] = String(v || ''); });
    (prog.questions || []).forEach(function (q) {
      const v = answers[q.id];
      row[headers.indexOf(q.label)] = Array.isArray(v) ? v.join('، ') : String(v == null ? '' : v);
    });
    const ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(function (x) { return String(x[0]); }) : [];
    const at = ids.indexOf(r.regId);
    sh.getRange(at >= 0 ? at + 2 : sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  } catch (e) { console.error(e); }
}
