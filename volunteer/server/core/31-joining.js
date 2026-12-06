/* الجزء الثاني: الانضمام والاعتماد وبوابة المتطوع.
 * - رابط دعوة لكل مشروع: يرى المتطوع الدور ومهامه وساعاته وتكاليفه قبل الالتزام، وتنتقل كلها إلى ميثاقه.
 * - ربط المتطوع بكوده في ورقة Data (استيراد الورقة كما هي): تظهر بياناته عند إدخال هويته.
 * - من عمره أقل من ١٨ يوقّع ولي أمره الميثاق بنفس آلية صاحب العمل (10-phase1.js: SIGNERS).
 * - لا تسكين في دور فيه تعامل مباشر مع الأطفال قبل استيفاء متطلبات الحماية المعتمدة.
 * - مدير المشروع يوافق ويسكّن ثم يرسل، والإدارة تعمّد (apiApprove في 10-phase1.js)، مع تنبيهات الواتساب.
 * - المهام الطارئة: تضاف قبل موعدها ولو في نفس اليوم، بمبرر واعتماد الإدارة.
 * - بوابة المتطوع: دوره ومواعيده وساعاته المعتمدة ومتطلبات الحماية وشهادة الخبرة. */

const PROT = { OK: 'مستوفى', PENDING: 'بانتظار التحقق', REJECTED: 'مرفوض', EXPIRED: 'منتهي', MISSING: 'غير مستوفى' };
const TASK = { PENDING: 'بانتظار الاعتماد', APPROVED: 'معتمدة', REJECTED: 'مرفوضة' };
const LIVE_REG = [STATUS.GUARDIAN, STATUS.EMPLOYER, STATUS.PM, STATUS.ASSIGNED, STATUS.PENDING, STATUS.CHANGES, STATUS.APPROVED];

// ===================== رابط الدعوة =====================
function* projectByInvite(code) {
  code = str(code, 40);
  if (!/^[a-f0-9]{8,}$/.test(code)) fail('رابط الدعوة غير صحيح');
  const row = yield DB.one('programs', { inviteCode: code });
  if (!row || row.kind !== 'project') fail('رابط الدعوة غير صحيح');
  return programFromRow(row);
}
function* apiJoinInfo(p) {
  const prog = yield* projectByInvite(p.code);
  if (prog.projStatus === PROJECT.CLOSED) fail('انتهى هذا المشروع');
  if (prog.projStatus !== PROJECT.APPROVED) fail('المشروع لم يُعمّد بعد');
  const regs = yield DB.all('regs');
  const o = publicProgram(prog, regs); delete o.platform;
  if (!o.charterText) o.charterText = yield* defaultText();
  const roles = (yield* projectRoles(prog.id)).map(function (r) {
    const x = publicRole(r);
    x.taken = regs.filter(function (g) { return g.roleId === r.id && LIVE_REG.indexOf(g.status) >= 0; }).length;
    x.left = Math.max(0, x.count - x.taken);
    return x;
  });
  const s = yield* settings();
  return { program: o, roles: roles, scheduleText: scheduleText(prog.schedule), totals: scheduleTotals(prog), open: prog.state === 'مفتوح', minorAge: s.minorAge };
}

// ===================== ورقة Data (الأكواد وبيانات الصرف) =====================
// الصفوف تأتي من الواجهة بعد قراءة ملف Excel: { code, name, nationalId, phone, email, birthDate, nationality, programs, bankName, iban, holder, qualification, major, district }
function* apiImportData(p) {
  const rows = Array.isArray(p.rows) ? p.rows.slice(0, 5000) : [];
  if (!rows.length) fail('لا توجد صفوف');
  const pays = {}, vols = {};
  (yield DB.all('payees')).forEach(function (x) { pays[x.nationalId] = x; });
  (yield DB.all('volunteers')).forEach(function (x) { vols[x.nationalId] = x; });
  const outP = [], outV = [], errors = [];
  let added = 0, updated = 0;
  rows.forEach(function (x, i) {
    const id = digits(x.nationalId), code = str(x.code, 30);
    if (!okId(id)) { errors.push({ row: x.row || i + 1, error: 'رقم هوية غير صحيح', name: str(x.name, 80) }); return; }
    if (!code) { errors.push({ row: x.row || i + 1, error: 'بلا كود', name: str(x.name, 80) }); return; }
    const iban = String(x.iban || '').replace(/\s+/g, '').toUpperCase();
    const old = pays[id];
    const pr = Object.assign(old || blankRow('payees'), { nationalId: id, code: code, name: str(x.name, 120) || (old && old.name) || '',
      bankName: str(x.bankName, 60) || (old && old.bankName) || '', iban: /^SA\d{22}$/.test(iban) ? iban : (old && old.iban) || '',
      extra: JSON.stringify({ programs: str(x.programs, 300), holder: str(x.holder, 60), phone: digits(x.phone) }), source: 'ورقة Data', updated: now() });
    pays[id] = pr; outP.push(pr);
    if (old) updated++; else added++;
    // سجل المتطوعين: نكمل الفارغ فقط، ونربط الكود
    const v = vols[id] || Object.assign(blankRow('volunteers'), { nationalId: id, created: now(), source: 'ورقة Data' });
    const set = function (k, val) { if (val && !v[k]) v[k] = val; };
    set('name', str(x.name, 120)); const ph = digits(x.phone); set('phone', ph.length === 9 && ph[0] === '5' ? '0' + ph : ph);
    set('email', str(x.email, 120).toLowerCase()); set('birthDate', /^\d{4}-\d{2}-\d{2}$/.test(x.birthDate || '') ? x.birthDate : '');
    set('qualification', str(x.qualification, 60)); set('major', str(x.major, 60)); set('district', str(x.district, 60));
    const nat = str(x.nationality, 40);
    if (nat && !v.nationality) { if (/سعود/.test(nat)) v.nationality = 'سعودي'; else { v.nationality = 'غير سعودي'; v.nationalityName = nat; } }
    v.code = code; v.updated = now();
    vols[id] = v; outV.push(v);
  });
  if (outP.length) yield DB.save('payees', outP);
  if (outV.length) yield DB.save('volunteers', outV);
  // التسجيلات القائمة تأخذ الكود
  const regs = (yield DB.all('regs')).filter(function (r) { return !r.code && pays[r.nationalId]; });
  regs.forEach(function (r) { r.code = pays[r.nationalId].code; });
  if (regs.length) yield DB.save('regs', regs);
  yield* audit(p.who.name, 'استيراد ورقة Data', '', added + ' جديد، ' + updated + ' محدث');
  return { added: added, updated: updated, errors: errors.slice(0, 200), linkedRegs: regs.length };
}
function* apiDataSummary(p) {
  const pays = yield DB.all('payees');
  const vols = yield DB.all('volunteers');
  const regs = (yield DB.all('regs')).filter(function (r) { return r.status === STATUS.APPROVED && r.roleId; });
  const noCode = regs.filter(function (r) { return !r.code; }).map(function (r) { return { regId: r.regId, name: r.name, nationalId: r.nationalId, programName: r.programName }; });
  const q = str(p.q, 60), dq = digits(q);
  const found = q.length >= 2 ? pays.filter(function (x) { return String(x.name).indexOf(q) >= 0 || x.code === q || (dq.length >= 4 && x.nationalId.indexOf(dq) >= 0); }).slice(0, 30)
    .map(function (x) { return { nationalId: x.nationalId, code: x.code, name: x.name, bankName: x.bankName, iban: maskIban(x.iban) }; }) : [];
  return { payees: pays.length, withIban: pays.filter(function (x) { return x.iban; }).length, coded: vols.filter(function (v) { return v.code; }).length,
    noCode: noCode, found: found, lastImport: pays.reduce(function (a, x) { return x.updated > a ? x.updated : a; }, '') };
}
// ربط يدوي لكود متطوع (لمن ليس في ورقة Data بعد)
function* apiSetCode(p) {
  const id = digits(p.nationalId), code = str(p.code, 30);
  if (!okId(id) || !code) fail('رقم الهوية والكود مطلوبان');
  const v = yield DB.get('volunteers', id); if (!v) fail('المتطوع غير موجود في السجل');
  v.code = code; v.updated = now(); yield DB.update('volunteers', v);
  const regs = (yield DB.find('regs', { nationalId: id })); regs.forEach(function (r) { r.code = code; });
  if (regs.length) yield DB.save('regs', regs);
  yield* audit(p.who.name, 'ربط كود', id, code);
  return {};
}

// ===================== متطلبات حماية الطفل =====================
// مستمدة من نظام حماية الطفل (المرسوم الملكي م/١٤ وتعديلاته)، وتعدّل من الإدارة
function* seedProtReqs() {
  const list = [
    ['إقرار الالتزام بنظام حماية الطفل',
      'أقرّ بأني اطلعت على نظام حماية الطفل، وألتزم بحماية الأطفال من كل أشكال الإيذاء والإهمال: الإساءة الجسدية أو النفسية أو الجنسية، والكلمات المسيئة التي تحط من كرامة الطفل، والتمييز ضده، وتعريضه لمشاهد غير مناسبة لسنه، وكل ما يهدد سلامته أو صحته الجسدية أو النفسية. وأتعهد بإبلاغ الجهات المختصة والجمعية فورا عند اطلاعي على أي حالة إيذاء أو إهمال (المادة الحادية والعشرون)، وأعلم أن مخالفة ذلك تعرضني للعقوبات المقررة نظاما.',
      NO, ''],
    ['شهادة خلو سوابق', 'ارفع صورة شهادة خلو السوابق سارية (من أبشر أو الجهة المختصة).', YES, '12'],
    ['دورة في حماية الطفل', 'ارفع شهادة حضور دورة أو ورشة في حماية الطفل أو التعامل الآمن مع الأطفال.', YES, '24']
  ];
  for (let i = 0; i < list.length; i++) {
    yield DB.insert('protReqs', Object.assign(blankRow('protReqs'), { id: yield* newId('pr'), order: String(i), title: list[i][0], desc: list[i][1],
      needsFile: list[i][2], validMonths: list[i][3], active: YES, updated: now() }));
  }
}
function* activeProtReqs() { return (yield DB.all('protReqs')).filter(function (x) { return x.active !== NO; }).sort(function (a, b) { return num(a.order) - num(b.order); }); }
function* protectionStatus(nid) {
  const reqs = yield* activeProtReqs();
  const mine = yield DB.find('protection', { nationalId: String(nid) });
  const items = reqs.map(function (q) {
    // الأحدث (وعند تساوي الوقت: الأخير إدخالا)
    let last = null;
    mine.forEach(function (x) { if (x.reqId === q.id && (!last || String(x.submittedAt) >= String(last.submittedAt))) last = x; });
    let st = last ? last.status : PROT.MISSING;
    if (st === PROT.OK && last.expiresAt && last.expiresAt < today()) st = PROT.EXPIRED;
    return { reqId: q.id, title: q.title, desc: q.desc, needsFile: q.needsFile === YES, status: st, note: last ? last.note : '', expiresAt: last ? last.expiresAt : '',
      submittedAt: last ? last.submittedAt : '', id: last ? last.id : '' };
  });
  return { ok: items.every(function (x) { return x.status === PROT.OK; }), items: items };
}
function* assertProtection(r, role) {
  role = role || (r.roleId ? yield DB.get('roles', r.roleId) : null);
  if (!role || role.childContact !== YES) return;
  const st = yield* protectionStatus(r.nationalId);
  if (!st.ok) {
    const miss = st.items.filter(function (x) { return x.status !== PROT.OK; }).map(function (x) { return x.title + ' (' + x.status + ')'; });
    fail('دور «' + role.title + '» فيه تعامل مباشر مع الأطفال، ولم يستوف المتطوع متطلبات الحماية: ' + miss.join('، '));
  }
}
// المتطوع يستوفي من رابط متابعته: إقرار أو مرفق
function* apiProtSubmit(p) {
  const r = yield* regByToken(p.token);
  const q = yield DB.get('protReqs', p.reqId);
  if (!q || q.active === NO) fail('المتطلب غير موجود');
  const st = yield* protectionStatus(r.nationalId);
  const cur = st.items.filter(function (x) { return x.reqId === q.id; })[0];
  if (cur && (cur.status === PROT.OK || cur.status === PROT.PENDING)) fail(cur.status === PROT.OK ? 'هذا المتطلب مستوفى' : 'المرفق بانتظار التحقق');
  const row = Object.assign(blankRow('protection'), { id: yield* newId('pv'), nationalId: r.nationalId, reqId: q.id, submittedAt: now() });
  if (q.needsFile === YES) {
    const f = p.file || {};
    const b64 = String(f.b64 || '').split(',').pop();
    if (!b64) fail('ارفع الملف');
    if (b64.length * 3 / 4 > CONFIG.MAX_FILE_MB * 1048576) fail('الملف كبير');
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mime || '')) fail('الملف صورة أو PDF');
    row.fileId = yield Files.put('protection', q.title + ' - ' + r.name + ' - ' + r.nationalId + (f.mime === 'application/pdf' ? '.pdf' : '.jpg'), f.mime, b64, r.nationalId);
    row.status = PROT.PENDING;
  } else {
    if (!p.ack) fail('وافق على الإقرار');
    row.status = PROT.OK; row.verifiedBy = 'إقرار إلكتروني من ' + r.name; row.verifiedAt = now();
    if (num(q.validMonths)) row.expiresAt = addDays(today(), Math.round(num(q.validMonths) * 30.4));
  }
  yield DB.insert('protection', row);
  if (row.status === PROT.PENDING) yield* mailAdmin('مرفق حماية بانتظار التحقق: ' + r.name, 'تحقق من مرفق حماية', '<p>رفع <strong>' + h(r.name) + '</strong> «' + h(q.title) + '». راجعه من تبويب «الحماية».</p>');
  return { status: row.status };
}
function* apiProtQueue(p) {
  const reqs = {}; (yield DB.all('protReqs')).forEach(function (q) { reqs[q.id] = q; });
  const vols = {}; (yield DB.all('volunteers')).forEach(function (v) { vols[v.nationalId] = v; });
  const rows = (yield DB.all('protection')).filter(function (x) { return p.all ? true : x.status === PROT.PENDING; })
    .sort(function (a, b) { return String(b.submittedAt).localeCompare(String(a.submittedAt)); }).slice(0, 300);
  return { items: rows.map(function (x) { return { id: x.id, nationalId: x.nationalId, name: (vols[x.nationalId] || {}).name || '', req: (reqs[x.reqId] || {}).title || '', status: x.status,
    submittedAt: x.submittedAt, hasFile: !!x.fileId, note: x.note, expiresAt: x.expiresAt, verifiedBy: x.verifiedBy }; }), reqs: (yield* activeProtReqs()).concat([]).map(function (q) {
    return { id: q.id, title: q.title, desc: q.desc, needsFile: q.needsFile === YES, validMonths: q.validMonths, order: num(q.order) }; }) };
}
function* apiProtFile(p) {
  const x = yield DB.get('protection', p.id); if (!x || !x.fileId) fail('لا يوجد مرفق');
  return yield* fileOut(x.fileId);
}
function* apiProtReview(p) {
  const x = yield DB.get('protection', p.id); if (!x) fail('غير موجود');
  if (x.status !== PROT.PENDING) fail('ليس بانتظار التحقق');
  const q = yield DB.get('protReqs', x.reqId);
  if (p.decision === 'approve') {
    x.status = PROT.OK;
    const exp = str(p.expiresAt, 10);
    x.expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(exp) ? exp : q && num(q.validMonths) ? addDays(today(), Math.round(num(q.validMonths) * 30.4)) : '';
  } else if (p.decision === 'reject') {
    const note = str(p.note, 500); if (!note) fail('اكتب السبب');
    x.status = PROT.REJECTED; x.note = note;
  } else fail('قرار غير معروف');
  x.verifiedBy = p.who.name; x.verifiedAt = now();
  yield DB.update('protection', x);
  yield* audit(p.who.name, p.decision === 'approve' ? 'قبول متطلب حماية' : 'رفض متطلب حماية', x.nationalId, q ? q.title : '');
  const r = (yield DB.find('regs', { nationalId: x.nationalId })).filter(function (g) { return LIVE_REG.indexOf(g.status) >= 0; }).pop();
  if (r) yield* notify({ phone: r.phone, email: r.email, name: r.name }, 'volunteer_update', [firstName(r.name), r.programName,
    (q ? q.title : 'متطلب الحماية') + ': ' + (x.status === PROT.OK ? 'قُبل' : 'لم يُقبل — ' + x.note), yield* trackLink(r)], { ref: r.regId, link: yield* trackLink(r), linkText: 'متابعة' });
  return { status: x.status };
}
function* apiProtReqsSave(p) {
  const list = Array.isArray(p.reqs) ? p.reqs.slice(0, 30) : [];
  const old = yield DB.all('protReqs'), keep = {};
  for (let i = 0; i < list.length; i++) {
    const x = list[i] || {};
    const title = str(x.title, 150); if (!title) fail('اكتب عنوان المتطلب رقم ' + toAr(i + 1));
    let o = x.id ? old.filter(function (q) { return q.id === x.id; })[0] : null;
    const isNew = !o;
    o = o || Object.assign(blankRow('protReqs'), { id: yield* newId('pr') });
    Object.assign(o, { order: String(i), title: title, desc: str(x.desc, 3000), needsFile: x.needsFile ? YES : NO,
      validMonths: String(Math.max(0, Math.round(num(x.validMonths))) || ''), active: YES, updated: now() });
    if (isNew) yield DB.insert('protReqs', o); else yield DB.update('protReqs', o);
    keep[o.id] = 1;
  }
  // المتطلب المحذوف يوقف ولا يمسح (لحفظ سجل الاستيفاء)
  const off = old.filter(function (q) { return !keep[q.id] && q.active !== NO; });
  off.forEach(function (q) { q.active = NO; q.updated = now(); });
  if (off.length) yield DB.save('protReqs', off);
  yield* audit(p.who.name, 'تعديل متطلبات الحماية', '', list.map(function (x) { return x.title; }).join('، '));
  return {};
}

// ===================== مدير المشروع: الموافقة والتسكين والإرسال =====================
// صلاحية الوصول لتسجيل: الإدارة، أو فريق مشروعه
function* assertRegAccess(who, r) {
  if (has(who, 'admin')) return;
  const prog = yield* getProgram(r.programId);
  if (!prog || prog.kind !== 'project' || !isProjectStaff(who, prog)) fail('ليس لديك صلاحية على هذا التسجيل', 'perm');
}
function* apiPmAssign(p) {
  const r = yield* regById(p.regId);
  yield* assertRegAccess(p.who, r);
  const prog = yield* getProgram(r.programId);
  if (!prog || prog.kind !== 'project') fail('التسجيل ليس في مشروع');
  if ([STATUS.PM, STATUS.ASSIGNED].indexOf(r.status) < 0) fail('التسجيل ' + r.status);
  const role = (yield* projectRoles(prog.id)).filter(function (x) { return x.id === (p.roleId || r.roleId); })[0];
  if (!role) fail('اختر الدور');
  if (role.id !== r.roleId) {
    const taken = (yield DB.find('regs', { roleId: role.id })).filter(function (g) { return LIVE_REG.indexOf(g.status) >= 0 && g.regId !== r.regId; }).length;
    if (num(role.count) && taken >= num(role.count)) fail('اكتمل العدد في دور «' + role.title + '»');
  }
  yield* assertProtection(r, role);
  const changed = r.roleId && role.id !== r.roleId;
  r.roleId = role.id; r.roleTitle = role.title; r.status = STATUS.ASSIGNED; r.pmBy = p.who.name; r.pmAt = now(); r.updated = now();
  if (changed && r.draftId) { yield Files.del(r.draftId); r.draftId = ''; } // الميثاق يتجدد بالدور الجديد
  yield DB.update('regs', r);
  yield Mirror.program(r, prog);
  yield* audit(p.who.name, 'موافقة وتسكين', r.regId, role.title);
  return { status: r.status, roleTitle: r.roleTitle };
}
function* apiPmSend(p) {
  const prog = yield* projectFor(p.who, p.projectId, 'staff');
  let regs = (yield DB.find('regs', { programId: prog.id })).filter(function (r) { return r.status === STATUS.ASSIGNED; });
  if (Array.isArray(p.regIds) && p.regIds.length) regs = regs.filter(function (r) { return p.regIds.indexOf(r.regId) >= 0; });
  if (!regs.length) fail('لا يوجد مسكّنون بانتظار الإرسال');
  for (let i = 0; i < regs.length; i++) yield* assertProtection(regs[i]);
  regs.forEach(function (r) { r.status = STATUS.PENDING; r.sentAt = now(); r.updated = now(); });
  yield DB.save('regs', regs);
  for (let i = 0; i < regs.length; i++) {
    const r = regs[i], link = yield* trackLink(r);
    yield Mirror.program(r, prog);
    yield* notify({ phone: r.phone, email: r.email, name: r.name }, 'volunteer_update', [firstName(r.name), prog.name, 'وافق مدير المشروع وسكّنك في دور ' + r.roleTitle + '، وتسكينك الآن عند الإدارة للتعميد', link], { ref: r.regId, link: link, linkText: 'متابعة' });
  }
  yield* audit(p.who.name, 'إرسال تسكين للإدارة', prog.id, regs.length + ' متطوع');
  yield* mailAdmin('تسكين بانتظار التعميد: ' + prog.name + ' (' + regs.length + ')', 'تسكين بانتظار التعميد',
    '<p>أرسل <strong>' + h(p.who.name) + '</strong> تسكين ' + toAr(regs.length) + ' متطوع في <strong>' + h(prog.name) + '</strong>:</p><ul>' +
    regs.map(function (r) { return '<li>' + h(r.name) + ' — ' + h(r.roleTitle) + '</li>'; }).join('') + '</ul>');
  yield* alertStaffRole('admin', 'تسكين ' + regs.length + ' متطوع بانتظار التعميد', { id: prog.id, name: prog.name });
  return { sent: regs.length };
}
// بعد تعميد الإدارة للتسكين
function* afterAssignmentApproved(r, prog) {
  const link = yield* trackLink(r);
  yield* notify({ phone: r.phone, name: r.name }, 'volunteer_update', [firstName(r.name), prog.name, 'اعتُمد تسكينك في دور ' + r.roleTitle + '، ومن الرابط تحضّر في مواعيدك وتتابع ساعاتك', link], { ref: r.regId, waOnly: true });
  yield* alertProjectManagers(prog, 'عُمّد تسكين ' + r.name + ' (' + r.roleTitle + ')');
}
// قائمة المشروع لفريقه: التسجيلات بتفاصيل التسكين
function* apiProjectRegs(p) {
  const prog = yield* projectFor(p.who, p.projectId, 'staff');
  const regs = yield DB.find('regs', { programId: prog.id });
  const roles = {}; (yield* projectRoles(prog.id)).forEach(function (r) { roles[r.id] = r; });
  const out = [];
  for (let i = 0; i < regs.length; i++) {
    const r = regs[i], role = roles[r.roleId];
    const o = lightReg(r);
    o.roleId = r.roleId; o.pmBy = r.pmBy; o.pmAt = r.pmAt; o.sentAt = r.sentAt; o.code = r.code; o.age = ageOn(J(r.person, {}).birthDate, today());
    o.guardianSignedAt = r.guardianSignedAt; o.employerSignedAt = r.employerSignedAt;
    if (role && role.childContact === YES) o.protection = (yield* protectionStatus(r.nationalId)).ok;
    out.push(o);
  }
  return { regs: out.reverse() };
}

// ===================== المهام الطارئة =====================
function* apiTaskRequest(p) {
  const prog = yield* projectFor(p.who, p.projectId, 'staff');
  if (prog.projStatus !== PROJECT.APPROVED) fail('المشروع غير معمّد');
  const x = p.task || {};
  const title = str(x.title, 200); if (!title) fail('اكتب المهمة');
  const reason = str(x.reason, 1000); if (!reason) fail('اكتب المبرر');
  const date = str(x.date, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('حدد التاريخ');
  const from = timeToMin(x.timeFrom); if (from == null) fail('حدد وقت البداية');
  const hours = round2(num(x.hours)); if (!(hours > 0 && hours <= 16)) fail('ساعات المهمة غير صحيحة');
  if (from + hours * 60 > 1440) fail('المهمة تتجاوز منتصف الليل');
  if (toMs(date, minToTime(from)) <= nowMs()) fail('المهمة الطارئة تضاف قبل موعدها');
  const ids = Array.isArray(x.regIds) ? x.regIds : [];
  const regs = (yield DB.find('regs', { programId: prog.id })).filter(function (r) { return ids.indexOf(r.regId) >= 0 && r.status === STATUS.APPROVED; });
  if (!regs.length) fail('اختر المتطوعين (المعتمدين في المشروع)');
  const t = Object.assign(blankRow('tasks'), { id: yield* newId('t'), projectId: prog.id, title: title, date: date, timeFrom: minToTime(from),
    timeTo: minToTime(from + Math.round(hours * 60)), hours: String(hours), reason: reason, regs: JSON.stringify(regs.map(function (r) { return r.regId; })),
    status: TASK.PENDING, requestedBy: p.who.name, requestedAt: now() });
  yield DB.insert('tasks', t);
  yield* audit(p.who.name, 'طلب مهمة طارئة', prog.id, title);
  yield* mailAdmin('مهمة طارئة بانتظار الاعتماد: ' + prog.name, 'مهمة طارئة',
    '<p>طلب <strong>' + h(p.who.name) + '</strong> مهمة «' + h(title) + '» في ' + h(prog.name) + ' يوم ' + fmtDate(date) + ' من ' + fmtTime(t.timeFrom) + ' (' + toAr(hours) + ' ساعات) لـ ' + toAr(regs.length) + ' متطوع.</p><p>المبرر: ' + h(reason) + '</p>');
  yield* alertStaffRole('admin', 'مهمة طارئة بانتظار الاعتماد: ' + title, { id: prog.id, name: prog.name });
  return { id: t.id };
}
function* apiTaskDecide(p) {
  need(p.who, ['admin']);
  const t = yield DB.get('tasks', p.id); if (!t) fail('المهمة غير موجودة');
  if (t.status !== TASK.PENDING) fail('المهمة ' + t.status);
  const prog = yield* getProgram(t.projectId);
  if (p.decision === 'approve') {
    if (toMs(t.date, t.timeFrom) <= nowMs()) fail('فات موعد المهمة');
    t.status = TASK.APPROVED;
  } else if (p.decision === 'reject') { t.status = TASK.REJECTED; t.note = str(p.note, 500); }
  else fail('قرار غير معروف');
  t.decidedBy = p.who.name; t.decidedAt = now();
  yield DB.update('tasks', t);
  yield* audit(p.who.name, t.status === TASK.APPROVED ? 'اعتماد مهمة طارئة' : 'رفض مهمة طارئة', t.id, t.title);
  if (t.status === TASK.APPROVED) {
    const ids = J(t.regs, []);
    for (let i = 0; i < ids.length; i++) {
      const r = yield DB.get('regs', ids[i]); if (!r) continue;
      const link = yield* trackLink(r);
      yield* notify({ phone: r.phone, email: r.email, name: r.name }, 'task_assigned', [firstName(r.name), prog.name, t.title, fmtDate(t.date) + ' ' + fmtTime(t.timeFrom), link], { ref: r.regId, link: link, linkText: 'التفاصيل' });
    }
  }
  yield* alertProjectManagers(prog, 'المهمة «' + t.title + '» ' + t.status + (t.note ? ': ' + t.note : ''));
  return { status: t.status };
}
function publicTask(t) {
  return { id: t.id, projectId: t.projectId, title: t.title, date: t.date, timeFrom: t.timeFrom, timeTo: t.timeTo, hours: num(t.hours), reason: t.reason,
    regs: J(t.regs, []), status: t.status, requestedBy: t.requestedBy, requestedAt: t.requestedAt, decidedBy: t.decidedBy, decidedAt: t.decidedAt, note: t.note };
}
function* apiTasks(p) {
  if (p.projectId) { yield* projectFor(p.who, p.projectId, 'staff'); return { tasks: (yield DB.find('tasks', { projectId: p.projectId })).map(publicTask).reverse() }; }
  need(p.who, ['admin']);
  return { tasks: (yield DB.all('tasks')).filter(function (t) { return t.status === TASK.PENDING; }).map(publicTask) };
}
function* approvedTasksFor(regId, projectId) {
  return (yield DB.find('tasks', { projectId: projectId })).filter(function (t) { return t.status === TASK.APPROVED && J(t.regs, []).indexOf(regId) >= 0; });
}

// ===================== بوابة المتطوع =====================
// مواعيد المتطوع: أيام المشروع + المهام الطارئة المعتمدة له
function* volunteerSessions(r, prog, from, to) {
  const list = projectSessions(prog, from, to).map(function (s) { return { date: s.date, from: s.from, to: s.to, hours: s.hours, kind: 'day' }; });
  (yield* approvedTasksFor(r.regId, prog.id)).forEach(function (t) {
    if ((!from || t.date >= from) && (!to || t.date <= to)) list.push({ date: t.date, from: t.timeFrom, to: t.timeTo, hours: num(t.hours), kind: 'task', taskId: t.id, title: t.title });
  });
  return list.sort(function (a, b) { return (a.date + a.from).localeCompare(b.date + b.from); });
}
// الساعات المحتسبة للمتطوع في تسجيل (من الحضور المثبت)
function* creditedHours(regId) {
  const rows = (yield DB.find('attendance', { regId: regId })).filter(function (a) { return num(a.hours) > 0; });
  const total = round2(rows.reduce(function (s, a) { return s + num(a.hours); }, 0));
  return { total: total, days: rows.length, rows: rows };
}
function* volunteerProjectView(r, prog) {
  const role = r.roleId ? yield DB.get('roles', r.roleId) : null;
  const out = { role: publicRole(role), scheduleText: scheduleText(prog.schedule), totals: scheduleTotals(prog), geo: prog.geo ? { label: prog.geo.label, radius: prog.geo.radius } : null };
  if (r.status === STATUS.APPROVED && prog.projStatus !== PROJECT.CLOSED) {
    out.today = yield* dayState(r, prog, today()); out.nowMs = nowMs();
    if (prog.geo) { out.geo.lat = prog.geo.lat; out.geo.lng = prog.geo.lng; }
    if (isTest() && SIM && SIM.lat != null) out.simGeo = true;
  }
  if (role && role.childContact === YES || [STATUS.PM, STATUS.ASSIGNED, STATUS.PENDING, STATUS.APPROVED].indexOf(r.status) >= 0) out.protection = yield* protectionStatus(r.nationalId);
  out.protectionRequired = !!(role && role.childContact === YES);
  if (r.status === STATUS.APPROVED || r.status === STATUS.ENDED) {
    const all = yield* volunteerSessions(r, prog);
    const t = today();
    out.upcoming = all.filter(function (s) { return s.date >= t; }).slice(0, 8);
    out.sessionsTotal = all.length;
    const ch = yield* creditedHours(r.regId);
    out.hours = { credited: ch.total, days: ch.days, planned: round2(all.reduce(function (s, x) { return s + x.hours; }, 0)) };
    out.history = ch.rows.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 60).map(function (a) {
      return { date: a.date, schedFrom: a.schedFrom, schedTo: a.schedTo, status: a.status, hours: num(a.hours), kind: a.kind, method: a.method };
    });
    out.tasks = (yield* approvedTasksFor(r.regId, prog.id)).map(publicTask).map(function (x) { delete x.regs; delete x.reason; return x; });
    out.certificate = ch.total > 0;
  }
  return out;
}

// ===================== شهادة الخبرة =====================
function* certSerial(r) { return 'GH-' + String(r.regId).replace(/\D/g, '') + '-' + (yield* hash('cert|' + r.regId)).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase(); }
function* apiCertificate(p) {
  const r = yield* regByToken(p.token);
  if ([STATUS.APPROVED, STATUS.ENDED].indexOf(r.status) < 0) fail('الشهادة بعد اعتماد التسكين');
  const prog = yield* getProgram(r.programId);
  const ch = yield* creditedHours(r.regId);
  if (!(ch.total > 0)) fail('لا توجد ساعات معتمدة بعد');
  const dates = ch.rows.map(function (a) { return a.date; }).sort();
  const pay = yield DB.get('payees', r.nationalId);
  return { cert: { name: r.name, nationalId: maskId(r.nationalId), program: prog ? prog.name : r.programName, gherasProgram: prog ? prog.gherasProgram : '', role: r.roleTitle,
    hours: ch.total, days: ch.days, from: dates[0], to: dates[dates.length - 1], issued: today(), serial: yield* certSerial(r), code: r.code || (pay && pay.code) || '',
    org: CONFIG.ORG_NAME } };
}
function* apiCertVerify(p) {
  const s = str(p.serial, 40).toUpperCase();
  const m = s.match(/^GH-(\d+)-([A-Z0-9]{6})$/); if (!m) fail('رقم الشهادة غير صحيح');
  const r = (yield DB.all('regs')).filter(function (g) { return String(g.regId).replace(/\D/g, '') === m[1]; })[0];
  if (!r || (yield* certSerial(r)) !== s) fail('لا توجد شهادة بهذا الرقم');
  const ch = yield* creditedHours(r.regId);
  return { valid: true, name: r.name, program: r.programName, role: r.roleTitle, hours: ch.total };
}
function maskId(id) { id = String(id || ''); return id.length > 4 ? id.slice(0, 2) + '••••' + id.slice(-3) : id; }

route('joinInfo', apiJoinInfo, 'public');
route('importData', apiImportData, ['admin']);
route('dataSummary', apiDataSummary, ['admin', 'finance']);
route('setCode', apiSetCode, ['admin']);
route('protSubmit', apiProtSubmit, 'public');
route('protQueue', apiProtQueue, ['admin']);
route('protFile', apiProtFile, ['admin']);
route('protReview', apiProtReview, ['admin']);
route('protReqsSave', apiProtReqsSave, ['admin']);
route('pmAssign', apiPmAssign, ['pm', 'deputy']);
route('pmSend', apiPmSend, ['pm', 'deputy']);
route('projectRegs', apiProjectRegs, ['pm', 'deputy']);
route('taskRequest', apiTaskRequest, ['pm', 'deputy']);
route('taskDecide', apiTaskDecide, ['admin']);
route('tasks', apiTasks, ['pm', 'deputy']);
route('certificate', apiCertificate, 'public');
route('certVerify', apiCertVerify, 'public');
