// بيئة Apps Script مزيفة لتشغيل Code.gs داخل Node (اختبارات فقط): Sheets وDrive والخصائص والبريد…
'use strict';
const vm = require('node:vm');
const crypto = require('node:crypto');

function toSigned(buf) { return Array.from(buf, (b) => (b > 127 ? b - 256 : b)); }
function toBuf(bytes) { return Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b))); }

function makeGas(opts) {
  opts = opts || {};
  const state = opts.state || { sheets: [], props: {}, files: {}, folders: {}, seq: 0 };
  const mails = [], fetches = [], logs = [];
  const nowFn = opts.now || (() => Date.now());

  function Blob(bytes, mime, name) {
    this._b = bytes; this._m = mime || 'application/octet-stream'; this._n = name || '';
  }
  Blob.prototype.getBytes = function () { return this._b.slice(); };
  Blob.prototype.getContentType = function () { return this._m; };
  Blob.prototype.getName = function () { return this._n; };
  Blob.prototype.setName = function (n) { this._n = n; return this; };
  Blob.prototype.getDataAsString = function () { return toBuf(this._b).toString('utf8'); };
  Blob.prototype.getAs = function () { return new Blob(this._b, 'application/pdf', this._n); };

  // ——— Sheets ———
  function Sheet(name) { this.name = name; this.data = []; this.id = ++state.seq; this.rtl = false; }
  Sheet.prototype.getName = function () { return this.name; };
  Sheet.prototype.getSheetId = function () { return this.id; };
  Sheet.prototype.getLastRow = function () { let n = this.data.length; while (n > 0 && this.data[n - 1].every((v) => v === '' || v == null)) n--; return n; };
  Sheet.prototype.getLastColumn = function () { let m = 0; this.data.forEach((r) => { for (let j = r.length; j > 0; j--) if (r[j - 1] !== '' && r[j - 1] != null) { m = Math.max(m, j); break; } }); return m; };
  Sheet.prototype.getMaxRows = function () { return Math.max(1000, this.data.length); };
  Sheet.prototype.setRightToLeft = function () { return this; };
  Sheet.prototype.setFrozenRows = function () { return this; };
  Sheet.prototype.deleteRow = function (r) { this.data.splice(r - 1, 1); return this; };
  Sheet.prototype.getRange = function (r, c, nr, nc) {
    if (typeof r === 'string') return new Range(this, 1, 1, 1000, 26);
    return new Range(this, r, c, nr || 1, nc || 1);
  };
  function Range(sh, r, c, nr, nc) { this.sh = sh; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
  Range.prototype.getValues = function () {
    const out = [];
    for (let i = 0; i < this.nr; i++) { const row = this.sh.data[this.r - 1 + i] || []; const o = []; for (let j = 0; j < this.nc; j++) { const v = row[this.c - 1 + j]; o.push(v == null ? '' : v); } out.push(o); }
    return out;
  };
  Range.prototype.getValue = function () { return this.getValues()[0][0]; };
  Range.prototype.setValues = function (vals) {
    if (vals.length !== this.nr || vals[0].length !== this.nc) throw new Error('setValues: الأبعاد لا تطابق النطاق ' + vals.length + 'x' + vals[0].length + ' ≠ ' + this.nr + 'x' + this.nc);
    for (let i = 0; i < this.nr; i++) { const ri = this.r - 1 + i; while (this.sh.data.length <= ri) this.sh.data.push([]); const row = this.sh.data[ri]; for (let j = 0; j < this.nc; j++) { while (row.length < this.c - 1 + j) row.push(''); row[this.c - 1 + j] = vals[i][j] == null ? '' : String(vals[i][j]); } }
    return this;
  };
  Range.prototype.setValue = function (v) { return this.setValues([[v]]); };
  ['setNumberFormat', 'setBackground', 'setFontColor', 'setFontWeight'].forEach((k) => { Range.prototype[k] = function () { return this; }; });
  const ss = {
    getId: () => 'SS1',
    getSheetByName: (n) => state.sheets.find((s) => s.name === n) || null,
    getSheets: () => state.sheets.slice(),
    insertSheet: (n) => { if (state.sheets.some((s) => s.name === n)) throw new Error('ورقة مكررة ' + n); const s = new Sheet(n); state.sheets.push(s); return s; },
    deleteSheet: (s) => { state.sheets = state.sheets.filter((x) => x !== s); }
  };
  if (!state.sheets.length) state.sheets.push(new Sheet('Sheet1'));

  // ——— Drive ———
  function File(id) { this.id = id; }
  const F = (id) => state.files[id];
  File.prototype.getId = function () { return this.id; };
  File.prototype.getName = function () { return F(this.id).name; };
  File.prototype.getUrl = function () { return 'https://drive.fake/' + this.id; };
  File.prototype.getBlob = function () { const f = F(this.id); return new Blob(f.bytes.slice(), f.mime, f.name); };
  File.prototype.setTrashed = function (t) { F(this.id).trashed = !!t; return this; };
  File.prototype.isTrashed = function () { return !!F(this.id).trashed; };
  File.prototype.makeCopy = function (name, folder) { const f = F(this.id); const id = 'file' + (++state.seq); state.files[id] = Object.assign({}, f, { name: name, parent: folder ? folder.id : f.parent, trashed: false }); return new File(id); };
  File.prototype.moveTo = function (folder) { F(this.id).parent = folder.id; return this; };
  File.prototype.getAs = function () { return new Blob(toSigned(Buffer.from('%PDF-1.4 fake')), 'application/pdf', F(this.id).name); };
  function Folder(id) { this.id = id; }
  Folder.prototype.getId = function () { return this.id; };
  Folder.prototype.getUrl = function () { return 'https://drive.fake/folder/' + this.id; };
  Folder.prototype.isTrashed = function () { return !!state.folders[this.id].trashed; };
  Folder.prototype.createFolder = function (n) { const id = 'dir' + (++state.seq); state.folders[id] = { name: n, parent: this.id }; return new Folder(id); };
  Folder.prototype.createFile = function (blob) { const id = 'file' + (++state.seq); state.files[id] = { name: blob.getName(), mime: blob.getContentType(), bytes: blob.getBytes(), parent: this.id }; return new File(id); };
  Folder.prototype.getFoldersByName = function (n) { const ids = Object.keys(state.folders).filter((k) => state.folders[k].parent === this.id && state.folders[k].name === n); let i = 0; return { hasNext: () => i < ids.length, next: () => new Folder(ids[i++]) }; };
  const DriveApp = {
    createFolder: (n) => { const id = 'dir' + (++state.seq); state.folders[id] = { name: n, parent: 'root' }; return new Folder(id); },
    getFolderById: (id) => { if (!state.folders[id]) throw new Error('no folder'); return new Folder(id); },
    getFileById: (id) => { if (id === 'SS1') { state.files.SS1 = state.files.SS1 || { name: 'sheet', mime: 'sheet', bytes: [] }; } if (!state.files[id]) throw new Error('no file ' + id); return new File(id); }
  };

  // ——— Docs (حد أدنى) ———
  function Para() { this.t = ''; }
  ['setLeftToRight', 'setAlignment', 'setSpacingAfter', 'setLineSpacing', 'setFontFamily', 'setFontSize', 'setForegroundColor', 'setBold', 'setText', 'setPaddingTop', 'setPaddingBottom', 'setBorderColor', 'setMarginTop', 'setMarginBottom', 'setMarginLeft', 'setMarginRight'].forEach((k) => { Para.prototype[k] = function () { return this; }; });
  Para.prototype.editAsText = function () { return this; };
  const body = () => {
    const b = new Para();
    b.findText = () => null; b.replaceText = () => b; b.appendParagraph = () => new Para(); b.getParagraphs = () => [new Para()];
    b.appendTable = () => ({ setBorderColor() {}, getNumRows: () => 0, getRow: () => ({ getNumCells: () => 0 }) });
    b.getText = () => 'نص الميثاق {الاسم}';
    return b;
  };
  const DocumentApp = {
    create: (n) => { const id = 'file' + (++state.seq); state.files[id] = { name: n, mime: 'doc', bytes: [] }; return { getId: () => id, getBody: body, saveAndClose() {} }; },
    openById: (id) => { if (!state.files[id]) throw new Error('no doc'); return { getBody: body, getHeader: () => null, getFooter: () => null, saveAndClose() {} }; },
    HorizontalAlignment: { RIGHT: 'R', CENTER: 'C' }, ElementType: { PARAGRAPH: 'P', LIST_ITEM: 'L' }
  };

  const props = {
    getProperty: (k) => (k in state.props ? state.props[k] : null),
    setProperty: (k, v) => { state.props[k] = String(v); return props; },
    getProperties: () => Object.assign({}, state.props),
    deleteProperty: (k) => { delete state.props[k]; return props; }
  };
  const cache = {};
  const C = {
    get: (k) => { const c = cache[k]; return c && c.e > nowFn() ? c.v : null; },
    put: (k, v, t) => { if (String(v).length > 100000) throw new Error('cache: القيمة أكبر من ١٠٠ ك.ب'); cache[k] = { v: String(v), e: nowFn() + (t || 600) * 1000 }; },
    remove: (k) => { delete cache[k]; },
    putAll: (o, t) => { Object.keys(o).forEach((k) => C.put(k, o[k], t)); },
    getAll: (ks) => { const o = {}; ks.forEach((k) => { const v = C.get(k); if (v != null) o[k] = v; }); return o; }
  };
  const Utilities = {
    getUuid: () => crypto.randomUUID(),
    base64Encode: (b) => toBuf(Array.isArray(b) ? b : toSigned(Buffer.from(String(b), 'utf8'))).toString('base64'),
    base64Decode: (s) => toSigned(Buffer.from(s, 'base64')),
    newBlob: (d, m, n) => new Blob(typeof d === 'string' ? toSigned(Buffer.from(d, 'utf8')) : d, m, n),
    computeDigest: (alg, s) => toSigned(crypto.createHash('sha256').update(String(s), 'utf8').digest()),
    formatDate: (d, tz, f) => {
      const p = new Date(d.getTime() + 3 * 3600000); const z = (n) => String(n).padStart(2, '0');
      return f.replace('yyyy', p.getUTCFullYear()).replace('MM', z(p.getUTCMonth() + 1)).replace('dd', z(p.getUTCDate())).replace('HH', z(p.getUTCHours())).replace('mm', z(p.getUTCMinutes()));
    },
    sleep: () => {}, DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }
  };
  const triggers = [];
  const ctx = {
    SpreadsheetApp: { getActive: () => ss }, DriveApp, DocumentApp,
    PropertiesService: { getScriptProperties: () => props },
    CacheService: { getScriptCache: () => C },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities, MailApp: { sendEmail: (o) => { mails.push(o); } },
    UrlFetchApp: { fetch: (u, o) => { fetches.push({ u, o }); const r = opts.fetch ? opts.fetch(u, o) : { code: 200, text: '{}' }; return { getResponseCode: () => r.code, getContentText: () => r.text }; } },
    ContentService: { createTextOutput: (s) => ({ s, setMimeType() { return this; }, getContent() { return this.s; } }), MimeType: { JSON: 'json' } },
    Logger: { log: (m) => logs.push(String(m)) }, console: { log: (m) => logs.push(String(m)), error: (m) => logs.push('ERR ' + m) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'prog@gheras.sa' }) },
    ScriptApp: { getOAuthToken: () => 'tok', getProjectTriggers: () => triggers.slice(), deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => { triggers.push({ getHandlerFunction: () => fn }); } }) }) }) },
    MimeType: { PDF: 'application/pdf', GOOGLE_DOCS: 'application/vnd.google-apps.document' },
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(nowFn()); } static now() { return nowFn(); } }
  };
  vm.createContext(ctx);
  return {
    ctx, state, mails, fetches, logs, triggers,
    load(code) { vm.runInContext(code, ctx, { filename: 'Code.gs' }); return this; },
    call(fn) { return vm.runInContext(fn + '()', ctx); },
    post(body) { const out = ctx.doPost({ postData: { contents: JSON.stringify(body) } }); return JSON.parse(out.getContent()); },
    sheet(name) { const s = state.sheets.find((x) => x.name === name); return s ? s.data : null; }
  };
}
module.exports = { makeGas };
