/* المرحلة الأولى منقولة إلى النواة بنفس واجهتها (نفس العمليات ونفس الردود). */

const GENERAL_QUESTIONS = [
  { id: 'q_interests', label: 'مجالات الاهتمام', type: 'multi', required: true, options: ['تعليمي', 'تربوي', 'إعلامي وتصميم', 'تقني', 'تنظيم فعاليات', 'إداري', 'ميداني'] },
  { id: 'q_skills', label: 'المهارات', type: 'long', required: false, options: [] },
  { id: 'q_prev', label: 'هل لديك خبرات تطوعية سابقة؟', type: 'yesno', required: true, options: [] },
  { id: 'q_prevd', label: 'تفاصيل الخبرات السابقة', type: 'long', required: false, options: [] },
  { id: 'q_days', label: 'الأيام المتاحة', type: 'multi', required: true, options: DAYS.slice() },
  { id: 'q_period', label: 'الفترة المتاحة', type: 'multi', required: true, options: ['صباحية', 'مسائية'] },
  { id: 'q_hours', label: 'عدد الساعات المتاحة في يوم التطوع', type: 'number', required: true, options: [] },
  { id: 'q_mode', label: 'نوع التطوع المفضل', type: 'multi', required: true, options: ['حضوري', 'عن بعد'] },
  { id: 'q_add', label: 'ماذا تستطيع أن تضيف للجمعية؟', type: 'long', required: false, options: [] }
];

// ===================== التركيب =====================
function* setupData() {
  if (!(yield KV.get('SALT'))) yield KV.set('SALT', yield Sys.uuid());
  if (!(yield KV.get('ADMIN_HASH'))) yield KV.set('ADMIN_HASH', yield* hash(CONFIG.ADMIN_CODE));
  if (!(yield KV.get('ALERT_EMAIL'))) yield KV.set('ALERT_EMAIL', CONFIG.ALERT_EMAIL);
  for (const k in TABLES) if (FUTURE_TABLES.indexOf(k) < 0) yield DB.count(k);
  if (!(yield DB.get('programs', 'general'))) {
    yield DB.insert('programs', { id: 'general', order: '0', state: 'مفتوح', kind: 'general', name: 'التطوع العام',
      desc: 'انضم إلى فريق متطوعي غراس، ونرشحك للفرص المناسبة لاهتماماتك ووقتك.', location: 'الرياض', gender: 'الكل',
      employerSig: YES, extras: '[]', questions: JSON.stringify(GENERAL_QUESTIONS), updated: now() });
  }
  yield* migrate();
}

// ترحيلات البيانات: كل ترحيل يعمل مرة واحدة، وتسبقه نسخة احتياطية، ويتحقق من الأعداد بعده
const MIGRATIONS = [
  ['v2-employer-whatsapp', function* () {
    const regs = (yield DB.all('regs')).filter(function (r) { return r.status === OLD_EMPLOYER; });
    regs.forEach(function (r) { r.status = STATUS.EMPLOYER; });
    if (regs.length) yield DB.save('regs', regs);
    const g = yield DB.get('programs', 'general');
    if (g) {
      const qs = J(g.questions, []), byId = {};
      GENERAL_QUESTIONS.forEach(function (q) { byId[q.id] = q; });
      ['q_period', 'q_hours', 'q_mode'].forEach(function (id) {
        const i = qs.map(function (q) { return q.id; }).indexOf(id);
        if (i >= 0) qs[i] = clone(byId[id]);
      });
      g.questions = JSON.stringify(qs); g.updated = now();
      yield DB.update('programs', g);
    }
  }],
  ['v3-phase2', function* () {
    // أعمدة المرحلة الثانية تضاف تلقائيا في آخر الأوراق. هنا القيم الابتدائية فقط.
    const progs = yield DB.all('programs');
    const dirty = progs.filter(function (p) { return !p.created; });
    dirty.forEach(function (p) { p.created = p.updated || now(); });
    if (dirty.length) yield DB.save('programs', dirty);
    if (!(yield DB.all('protReqs')).length) yield* seedProtReqs();
    yield* seedApprovers();
  }]
];
const COUNTED = ['regs', 'programs', 'volunteers', 'supervisors'];
function* migrate() {
  const done = String((yield KV.get('MIGRATION')) || '');
  const last = MIGRATIONS[MIGRATIONS.length - 1][0];
  if (done === last) return;
  yield Lock.on();
  try {
    const cur = String((yield KV.get('MIGRATION')) || '');
    let start = 0;
    MIGRATIONS.forEach(function (m, i) { if (m[0] === cur) start = i + 1; });
    if (start >= MIGRATIONS.length) return;
    const before = {};
    for (let i = 0; i < COUNTED.length; i++) before[COUNTED[i]] = yield DB.count(COUNTED[i]);
    const anyData = before.regs + before.volunteers > 0;
    if (anyData) yield Sys.backup('قبل الترحيل ' + MIGRATIONS[MIGRATIONS.length - 1][0]);
    for (let i = start; i < MIGRATIONS.length; i++) {
      yield* MIGRATIONS[i][1]();
      yield KV.set('MIGRATION', MIGRATIONS[i][0]);
    }
    const after = {};
    for (let i = 0; i < COUNTED.length; i++) after[COUNTED[i]] = yield DB.count(COUNTED[i]);
    const bad = COUNTED.filter(function (k) { return after[k] < before[k]; });
    yield KV.set('MIGRATION_CHECK', JSON.stringify({ at: now(), before: before, after: after, ok: !bad.length }));
    if (bad.length) yield* notifyAdminError('اختلاف الأعداد بعد الترحيل', JSON.stringify({ before: before, after: after }));
    yield Cache.del('config');
  } finally { yield Lock.off(); }
}

// ===================== واجهة المتطوع =====================
function* apiConfig() {
  const cached = J(yield Cache.get('config'), null);
  if (cached) return cached;
  const regs = yield DB.all('regs');
  const progs = (yield* allPrograms()).filter(function (p) { return p.state === 'مفتوح' && (p.kind !== 'project' || p.projStatus === PROJECT.APPROVED); })
    .sort(function (a, b) { return a.order - b.order; });
  const dt = yield* defaultText();
  const list = [];
  for (let i = 0; i < progs.length; i++) {
    const o = publicProgram(progs[i], regs); delete o.platform;
    if (o.kind === 'project') continue; // المشاريع تظهر من رابط الدعوة فقط
    if (!o.charterText) o.charterText = dt;
    list.push(o);
  }
  const out = { programs: list };
  yield Cache.put('config', JSON.stringify(out), 120);
  return out;
}

function* apiLookupStart(p) {
  const id = digits(p.nationalId);
  if (!okId(id)) return { found: false };
  const n = Number((yield Cache.get('lookup_n')) || 0);
  if (n >= CONFIG.LOOKUP_LIMIT) fail('ضغط على البحث الحين، أكمل بياناتك يدويا');
  yield Cache.put('lookup_n', String(n + 1), 600);
  const v = yield DB.get('volunteers', id);
  if (!v) return { found: false };
  const vt = yield* newToken();
  yield Cache.put('vt_' + vt, id, 21600);
  const person = {};
  PERSON_FIELDS.forEach(function (f) { person[f[0]] = v[f[0]] || ''; });
  person.nationalityName = v.nationalityName || '';
  const out = { found: true, person: person, vtoken: vt };
  // كود المتطوع من ورقة Data (بلا بيانات بنكية)
  const pay = yield DB.get('payees', id);
  if (v.code || (pay && pay.code)) out.code = v.code || pay.code;
  return out;
}
function* apiLookupVerify() { fail('حدّث الصفحة'); }
function* verifiedFor(vtoken, id) { return !!vtoken && (yield Cache.get('vt_' + vtoken)) === id; }

function* apiSubmit(p) {
  yield* rememberSite(p.siteUrl);
  const person = cleanPerson(p.person);
  const sigB64 = String(p.signature || '').split(',').pop();
  if (!sigB64) fail('التوقيع مطلوب');
  const s = yield* settings();
  let reg, prog, role = null;
  yield Lock.on();
  try {
    prog = yield* getProgram(p.programId);
    if (!prog || prog.state !== 'مفتوح') fail('التسجيل في هذا البرنامج مغلق');
    if (prog.kind === 'project') {
      if (prog.projStatus !== PROJECT.APPROVED) fail('المشروع لم يُعمّد بعد');
      if (!p.inviteCode || p.inviteCode !== prog.inviteCode) fail('رابط الدعوة غير صحيح');
    }
    const regs = yield DB.all('regs');
    const pub = publicProgram(prog, regs);
    if (pub.seatsLeft === 0) fail('اكتملت المقاعد في هذا البرنامج');
    if (prog.gender === 'رجال' && person.gender === 'أنثى') fail('هذا البرنامج للرجال');
    if (prog.gender === 'نساء' && person.gender === 'ذكر') fail('هذا البرنامج للنساء');
    if (regs.some(function (r) { return r.programId === prog.id && r.nationalId === person.nationalId && r.status !== STATUS.REJECTED; }))
      fail('سبق لك التسجيل في هذا البرنامج. افتح رابط المتابعة الذي وصلك بالبريد، أو استعده من الصفحة الرئيسية');
    if (prog.kind === 'project') {
      role = (yield DB.find('roles', { projectId: prog.id })).filter(function (x) { return x.id === p.roleId; })[0];
      if (!role) fail('اختر الدور');
      const taken = regs.filter(function (r) { return r.roleId === role.id && [STATUS.REJECTED, STATUS.ENDED].indexOf(r.status) < 0; }).length;
      if (num(role.count) && taken >= num(role.count)) fail('اكتمل العدد في هذا الدور، اختر دورا آخر');
    }
    const age = ageOn(person.birthDate, today());
    const minor = prog.kind === 'project' && age != null && age < s.minorAge;
    const guardianPhone = digits(p.guardianPhone);
    if (minor) {
      if (!okPhone(guardianPhone)) fail('اكتب جوال ولي الأمر، فعمرك أقل من ' + toAr(s.minorAge) + ' سنة');
      if (guardianPhone === person.phone) fail('جوال ولي الأمر لازم يختلف عن جوالك');
      if (!str(p.guardianName, 120)) fail('اكتب اسم ولي الأمر');
    }
    const emp = prog.employerSig && person.nationality !== 'سعودي' && !minor;
    const empPhone = digits(p.employerPhone);
    if (emp && !okPhone(empPhone)) fail('اكتب جوال صاحب العمل، فهذا البرنامج يحتاج توقيعه');
    if (emp && empPhone === person.phone) fail('جوال صاحب العمل لازم يختلف عن جوالك');
    const regId = yield* nextRegId();
    const answers = cleanAnswers(prog, p.answers);
    const vol = yield DB.get('volunteers', person.nationalId);
    reg = Object.assign(blankRow('regs'), {
      regId: regId, created: now(), updated: now(),
      status: minor ? STATUS.GUARDIAN : emp ? STATUS.EMPLOYER : (prog.kind === 'project' ? STATUS.PM : STATUS.PENDING),
      programId: prog.id, programName: prog.name, name: person.name, nationalId: person.nationalId, phone: person.phone,
      email: person.email, nationality: nationalityText(person), employerRequired: emp ? YES : NO,
      answersText: answersText(prog, answers), person: JSON.stringify(person), answers: JSON.stringify(answers),
      files: '{}', token: yield* newToken(), employerPhone: emp ? empPhone : '', employerToken: emp ? yield* newToken() : '',
      roleId: role ? role.id : '', roleTitle: role ? role.title : '',
      guardianRequired: minor ? YES : NO, guardianName: minor ? str(p.guardianName, 120) : '', guardianPhone: minor ? guardianPhone : '',
      guardianToken: minor ? yield* newToken() : '', code: vol && vol.code ? vol.code : ''
    });
    yield DB.insert('regs', reg);
  } finally { yield Lock.off(); }

  reg.signatureId = yield Files.put('signatures', 'توقيع المتطوع - ' + reg.regId + '.png', 'image/png', sigB64);
  reg.files = JSON.stringify(yield* saveQuestionFiles(prog, reg, p.files, {}));
  yield DB.update('regs', reg);
  let waSent = null;
  if (reg.status === STATUS.GUARDIAN) waSent = yield* sendSignerLink(reg, prog, 'guardian');
  else if (reg.status === STATUS.EMPLOYER) waSent = yield* sendSignerLink(reg, prog, 'employer');
  yield Cache.del('config');
  yield* upsertVolunteer(J(reg.person, {}), yield* verifiedFor(p.vtoken, person.nationalId));
  yield Mirror.program(reg, prog);
  yield* mailVolunteerReceived(reg, prog);
  const waits = { };
  waits[STATUS.EMPLOYER] = '<p>بانتظار توقيع صاحب العمل إلكترونيا' + (waSent ? '' : ' (<strong>تعذر إرسال الواتساب</strong>، افتح التسجيل في اللوحة وأرسل الرابط يدويا)') + '.</p>';
  waits[STATUS.GUARDIAN] = '<p>بانتظار توقيع ولي الأمر إلكترونيا' + (waSent ? '' : ' (<strong>تعذر إرسال الواتساب</strong>)') + '.</p>';
  waits[STATUS.PM] = '<p>التسجيل بانتظار موافقة مدير المشروع وتسكينه.</p>';
  waits[STATUS.PENDING] = '<p>التسجيل بانتظار الاعتماد.</p>';
  yield* mailAdmin('تسجيل جديد: ' + reg.name + ' — ' + prog.name, 'تسجيل جديد', regSummaryHtml(reg) + (waits[reg.status] || ''));
  if (reg.status === STATUS.PM) yield* alertProjectManagers(prog, 'تسجيل جديد بانتظار موافقتك: ' + reg.name);
  return { regId: reg.regId, token: reg.token, status: reg.status, waSent: waSent };
}

function* apiStatus(p) {
  const r = yield* regByToken(p.token);
  const prog = (yield* getProgram(r.programId)) || { name: r.programName, questions: [] };
  const o = publicProgram(prog, yield DB.all('regs'));
  if (!o.charterText) o.charterText = yield* defaultText();
  const reg = { regId: r.regId, created: r.created, status: r.status, programName: r.programName, programId: r.programId,
    employerRequired: r.employerRequired === YES, hasEmployer: !!(r.employerId || r.employerSigId), note: r.note, reason: r.reason,
    employerPhone: maskPhone(r.employerPhone), employerPhoneFull: r.status === STATUS.CHANGES ? r.employerPhone : '', employerSignedAt: r.employerSignedAt,
    approvedAt: r.approvedAt, person: J(r.person, {}), answers: J(r.answers, {}),
    roleId: r.roleId, roleTitle: r.roleTitle, guardianRequired: r.guardianRequired === YES, guardianName: r.guardianName,
    guardianPhone: maskPhone(r.guardianPhone), guardianPhoneFull: r.status === STATUS.CHANGES ? r.guardianPhone : '', guardianSignedAt: r.guardianSignedAt };
  const out = { reg: reg, program: o };
  if (prog.kind === 'project') Object.assign(out, yield* volunteerProjectView(r, prog));
  return out;
}

function* apiDoc(p) {
  const r = yield* regByToken(p.token);
  if (p.which === 'final') {
    if (!r.finalId || r.status !== STATUS.APPROVED && r.status !== STATUS.ENDED) fail('الوثيقة غير جاهزة بعد');
    return yield* fileOut(r.finalId, 'ميثاق التطوع - ' + r.regId + '.pdf');
  }
  yield* ensureDraft(r, yield* getProgram(r.programId));
  return yield* fileOut(r.draftId, 'ميثاق التطوع - ' + r.regId + ' - للتوقيع.pdf');
}

// ——— توقيع صاحب العمل أو ولي الأمر (من رابط الواتساب) ———
const SIGNERS = {
  employer: { phone: 'employerPhone', token: 'employerToken', sig: 'employerSigId', at: 'employerSignedAt', wa: 'waStatus', status: STATUS.EMPLOYER,
    msg: 'employer_signature', label: 'صاحب العمل', folder: 'employer' },
  guardian: { phone: 'guardianPhone', token: 'guardianToken', sig: 'guardianSigId', at: 'guardianSignedAt', wa: 'guardianWaStatus', status: STATUS.GUARDIAN,
    msg: 'guardian_signature', label: 'ولي الأمر', folder: 'employer' }
};
function* regBySignerToken(t) {
  t = String(t || '');
  if (!/^[a-f0-9]{32,}$/.test(t)) fail('الرابط غير صحيح');
  let r = yield DB.one('regs', { employerToken: t }), kind = 'employer';
  if (!r) { r = yield DB.one('regs', { guardianToken: t }); kind = 'guardian'; }
  if (!r) fail('الرابط غير صحيح أو منتهي');
  return { r: r, kind: kind };
}
function* apiEmployerView(p) {
  const x = yield* regBySignerToken(p.etoken), r = x.r, S = SIGNERS[x.kind];
  if ([STATUS.EMPLOYER, STATUS.GUARDIAN, STATUS.PM, STATUS.ASSIGNED, STATUS.PENDING, STATUS.APPROVED, STATUS.CHANGES].indexOf(r.status) < 0) fail('هذا الطلب لم يعد متاحا');
  const prog = (yield* getProgram(r.programId)) || { name: r.programName, questions: [] };
  const o = publicProgram(prog, []); delete o.platform; delete o.questions;
  if (!o.charterText) o.charterText = yield* defaultText();
  const per = J(r.person, {});
  const out = { signed: !!r[S.sig], volunteer: r.name, regId: r.regId, program: o, signer: x.kind, signerLabel: S.label,
    person: { name: per.name, nationalId: per.nationalId, nationality: per.nationality, nationalityName: per.nationalityName, gender: per.gender, birthDate: per.birthDate,
      phone: per.phone, email: per.email, city: per.city, district: per.district, qualification: per.qualification, major: per.major, employer: per.employer, jobTitle: per.jobTitle } };
  if (prog.kind === 'project' && r.roleId) { out.role = publicRole(yield DB.get('roles', r.roleId)); out.scheduleText = scheduleText(prog.schedule); }
  if (x.kind === 'guardian') out.guardianName = r.guardianName;
  return out;
}
function* apiEmployerSign(p) {
  const sigB64 = String(p.signature || '').split(',').pop();
  if (!sigB64) fail('التوقيع مطلوب');
  let r, S, kind;
  yield Lock.on();
  try {
    const x = yield* regBySignerToken(p.etoken); r = x.r; kind = x.kind; S = SIGNERS[kind];
    if (r[S.sig]) fail('سبق التوقيع على هذا الميثاق');
    if (r.status !== S.status) fail('هذا الطلب لم يعد بانتظار توقيعك');
    r[S.sig] = yield Files.put(S.folder, 'توقيع ' + S.label + ' - ' + r.name + ' - ' + r.regId + '.png', 'image/png', sigB64);
    r[S.at] = now(); r.updated = now();
    r.status = yield* nextStatusAfterSign(r);
    if (r.draftId) { yield Files.del(r.draftId); r.draftId = ''; }
    yield DB.update('regs', r);
  } finally { yield Lock.off(); }
  const prog = yield* getProgram(r.programId);
  yield Mirror.program(r, prog);
  if (r.status === STATUS.EMPLOYER) yield* sendSignerLink(r, prog, 'employer');
  const nextTxt = r.status === STATUS.PM ? 'وانتقل طلبك لمدير المشروع' : r.status === STATUS.EMPLOYER ? 'وباقي توقيع صاحب العمل' : 'وانتقل طلبك للمشرف للاعتماد';
  yield* mail(r.email, 'وقّع ' + S.label + ' على ميثاقك — ' + r.programName, 'وقّع ' + S.label,
    '<p>أهلا ' + h(firstName(r.name)) + '،</p><p>وقّع ' + S.label + ' على ميثاق تطوعك في <strong>' + h(r.programName) + '</strong>، ' + nextTxt + '.</p>',
    { text: 'متابعة التسجيل', url: yield* trackLink(r) });
  yield* mailAdmin('وقّع ' + S.label + ': ' + r.name + ' — ' + r.programName, 'وقّع ' + S.label + ' إلكترونيا', regSummaryHtml(r) + '<p>الحالة الآن: ' + h(r.status) + '.</p>');
  if (r.status === STATUS.PM && prog) yield* alertProjectManagers(prog, 'تسجيل جديد بانتظار موافقتك: ' + r.name);
  return {};
}
// الحالة بعد اكتمال توقيع طرف: ولي الأمر ← صاحب العمل ← مدير المشروع أو الاعتماد
function* nextStatusAfterSign(r) {
  if (r.guardianRequired === YES && !r.guardianSigId) return STATUS.GUARDIAN;
  if (r.employerRequired === YES && !r.employerSigId && !r.employerId) return STATUS.EMPLOYER;
  const prog = yield* getProgram(r.programId);
  return prog && prog.kind === 'project' ? STATUS.PM : STATUS.PENDING;
}
function* apiResendEmployer(p) {
  const r = yield* regByToken(p.token);
  const kind = r.status === STATUS.GUARDIAN ? 'guardian' : r.status === STATUS.EMPLOYER ? 'employer' : '';
  if (!kind) fail('لا يمكن الإرسال في هذه المرحلة');
  const S = SIGNERS[kind], k = 'wa_' + r.regId;
  if (yield Cache.get(k)) fail('انتظر دقيقة قبل إعادة الإرسال');
  const ph = digits(p.phone);
  if (ph) {
    if (!okPhone(ph)) fail('رقم الجوال غير صحيح');
    if (ph === r.phone) fail('جوال ' + S.label + ' لازم يختلف عن جوالك');
    r[S.phone] = ph; r[S.token] = yield* newToken();
  }
  if (!r[S.phone]) fail('اكتب جوال ' + S.label);
  if (!r[S.token]) r[S.token] = yield* newToken();
  r.updated = now();
  yield DB.update('regs', r);
  yield Cache.put(k, '1', 60);
  const ok = yield* sendSignerLink(r, (yield* getProgram(r.programId)) || { name: r.programName }, kind);
  const out = { waSent: ok };
  out[kind === 'guardian' ? 'guardianPhone' : 'employerPhone'] = maskPhone(r[S.phone]);
  return out;
}
function* signerLink(r, kind) { return ((yield* siteBase()) || '') + 'index.html#e=' + r[SIGNERS[kind].token]; }
function* employerLink(r) { return yield* signerLink(r, 'employer'); }
function* sendSignerLink(r, prog, kind) {
  const S = SIGNERS[kind];
  let ok = false;
  try {
    const res = yield* notify({ phone: r[S.phone] }, S.msg, [r.name, prog.name || r.programName, yield* signerLink(r, kind)], { noFallback: true, waOnly: true, forceWa: kind === 'guardian', ref: r.regId });
    ok = !!res.ok;
    if (!ok) throw new Error('الواتساب غير مفعّل أو النموذج غير معتمد');
  } catch (err) { yield Sys.log(String(err)); yield* notifyAdminError('تعذر إرسال واتساب ' + S.label + ' للتسجيل ' + r.regId, err); }
  r[S.wa] = (ok ? 'أُرسل ' : 'تعذر ') + now();
  if (yield DB.get('regs', r.regId)) yield DB.update('regs', r);
  return ok;
}
function* apiTestWhatsapp(p) {
  const to = digits(p.to);
  if (!okPhone(to)) fail('رقم الجوال غير صحيح');
  try { yield* sendWhatsapp(to, ['متطوع تجريبي', 'برنامج تجريبي', ((yield* siteBase()) || 'https://www.Gheras.sa/')]); }
  catch (err) { fail('تعذر الإرسال: ' + err.message); }
  return {};
}

function* apiResubmit(p) {
  yield* rememberSite(p.siteUrl);
  const r = yield* regByToken(p.token);
  if (r.status !== STATUS.CHANGES) fail('لا يمكن التعديل في هذه المرحلة');
  const prog = yield* getProgram(r.programId);
  if (!prog) fail('البرنامج غير موجود');
  const person = cleanPerson(p.person);
  if (person.nationalId !== r.nationalId) fail('لا يمكن تغيير رقم الهوية في التعديل');
  const minor = r.guardianRequired === YES;
  const emp = prog.employerSig && person.nationality !== 'سعودي' && !minor;
  const empPhone = digits(p.employerPhone) || r.employerPhone;
  if (emp && !r.employerSigId && !r.employerId && !okPhone(empPhone)) fail('اكتب جوال صاحب العمل');
  if (emp && !r.employerSigId && empPhone === person.phone) fail('جوال صاحب العمل لازم يختلف عن جوالك');
  const answers = Object.assign(J(r.answers, {}), cleanAnswers(prog, p.answers));
  r.person = JSON.stringify(person); r.answers = JSON.stringify(answers); r.answersText = answersText(prog, answers);
  r.name = person.name; r.phone = person.phone; r.email = person.email; r.nationality = nationalityText(person);
  r.files = JSON.stringify(yield* saveQuestionFiles(prog, r, p.files, J(r.files, {})));
  const sigB64 = String(p.signature || '').split(',').pop();
  if (sigB64) {
    if (r.signatureId) yield Files.del(r.signatureId);
    r.signatureId = yield Files.put('signatures', 'توقيع المتطوع - ' + r.regId + '.png', 'image/png', sigB64);
  }
  if (minor && p.guardianPhone) {
    const gp = digits(p.guardianPhone);
    if (!okPhone(gp)) fail('جوال ولي الأمر غير صحيح');
    if (!r.guardianSigId && gp !== r.guardianPhone) { r.guardianPhone = gp; r.guardianToken = yield* newToken(); }
  }
  r.employerRequired = emp ? YES : NO;
  const needSig = emp && !r.employerSigId && !r.employerId;
  if (needSig && (empPhone !== r.employerPhone || !r.employerToken)) { r.employerPhone = empPhone; r.employerToken = yield* newToken(); }
  r.status = yield* nextStatusAfterSign(r);
  r.note = ''; r.updated = now();
  if (r.draftId) { yield Files.del(r.draftId); r.draftId = ''; }
  yield DB.update('regs', r);
  if (r.status === STATUS.GUARDIAN) yield* sendSignerLink(r, prog, 'guardian');
  else if (r.status === STATUS.EMPLOYER) yield* sendSignerLink(r, prog, 'employer');
  yield* upsertVolunteer(person, true);
  yield Mirror.program(r, prog);
  yield* mailAdmin('أعاد الإرسال بعد التعديل: ' + r.name + ' — ' + r.programName, 'أعاد المتطوع الإرسال', regSummaryHtml(r));
  if (r.status === STATUS.PM) yield* alertProjectManagers(prog, 'أعاد المتطوع الإرسال بعد التعديل: ' + r.name);
  return { status: r.status };
}

function* apiResendLinks(p) {
  yield* rememberSite(p.siteUrl);
  const id = digits(p.nationalId), ph = digits(p.phone);
  const list = (yield DB.find('regs', { nationalId: id })).filter(function (r) { return r.phone === ph; });
  if (list.length) {
    let rows = '';
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      rows += '<tr><td style="padding:8px 0">' + h(r.programName) + '<br><small style="color:#6F6F6E">' + h(r.regId) + ' — ' + h(r.status) + '</small></td><td style="padding:8px 0;text-align:left"><a href="' + h(yield* trackLink(r)) + '" style="color:#1C437D">فتح</a></td></tr>';
    }
    yield* mail(list[0].email, 'روابط متابعة تسجيلاتك — تطوع غراس', 'روابط المتابعة',
      '<p>هذه روابط تسجيلاتك في تطوع غراس:</p><table style="width:100%;border-collapse:collapse">' + rows + '</table>');
  }
  return {};
}

// ===================== لوحة الإدارة (المرحلة الأولى) =====================
function* apiAdminLoad(p) {
  const regs = yield DB.all('regs');
  const stampId = yield KV.get('STAMP_ID');
  const w = yield* waConfig();
  const progs = yield* allPrograms();
  const sups = yield* activeSupervisors();
  return {
    programs: progs.map(function (x) { const o = publicProgram(x, regs); delete o.charterText; return o; }),
    supervisors: sups.map(function (s) { return { id: s.id, name: s.name, title: s.title, hasSignature: !!s.signatureId }; }),
    settings: { alertEmail: yield* alertEmail(), hasStamp: !!stampId, stamp: stampId ? yield* dataUrl(stampId) : '', hasUploader: !!(yield KV.get('UPLOADER_HASH')),
      wa: { phoneNumberId: w.phoneNumberId, template: w.template, lang: w.lang, url: w.url, hasKey: !!w.apiKey, ready: !!(w.apiKey && w.phoneNumberId) },
      phase2: yield* settings(), templates: Object.keys(MSG).map(function (k) { return { key: k, cat: MSG[k].cat, text: MSG[k].text.slice(0, 90) }; }), env: ENV },
    regs: regs.reverse().map(lightReg)
  };
}

function* apiRegDetail(p) {
  const r = yield* regById(p.regId);
  yield* assertRegAccess(p.who, r);
  const prog = (yield* getProgram(r.programId)) || { name: r.programName, questions: [] };
  const files = J(r.files, {});
  const o = lightReg(r);
  Object.assign(o, { person: J(r.person, {}), answers: J(r.answers, {}), note: r.note, reason: r.reason,
    approvedBy: r.approvedBy, approvedAt: r.approvedAt, hasFinal: !!r.finalId, finalUrl: r.finalUrl,
    files: Object.keys(files).map(function (k) { return { key: k }; }), signature: r.signatureId ? yield* dataUrl(r.signatureId) : '',
    hasEmployerFile: !!r.employerId, employerPhone: r.employerPhone, employerSignedAt: r.employerSignedAt, waStatus: r.waStatus,
    employerLink: r.status === STATUS.EMPLOYER && r.employerToken ? yield* employerLink(r) : '',
    guardianName: r.guardianName, guardianPhone: r.guardianPhone, guardianSignedAt: r.guardianSignedAt, guardianWaStatus: r.guardianWaStatus,
    guardianLink: r.status === STATUS.GUARDIAN && r.guardianToken ? yield* signerLink(r, 'guardian') : '',
    pmBy: r.pmBy, pmAt: r.pmAt, sentAt: r.sentAt, platformStatus: r.platformStatus, code: r.code, roleId: r.roleId,
    age: ageOn(J(r.person, {}).birthDate, today()) });
  const out = { reg: o, program: publicProgram(prog, []) };
  if (r.roleId) { out.role = publicRole(yield DB.get('roles', r.roleId)); out.protection = yield* protectionStatus(r.nationalId); }
  return out;
}

function* apiAdminFile(p) {
  const r = yield* regById(p.regId);
  yield* assertRegAccess(p.who, r);
  if (p.kind === 'final') { if (!r.finalId) fail('لا توجد وثيقة معتمدة'); return yield* fileOut(r.finalId); }
  if (p.kind === 'draft') { yield* ensureDraft(r, yield* getProgram(r.programId)); return yield* fileOut(r.draftId); }
  if (p.kind === 'employer') { if (!r.employerId) fail('لم تُرفع وثيقة صاحب العمل'); return yield* fileOut(r.employerId); }
  const files = J(r.files, {});
  if (!files[p.kind]) fail('الملف غير موجود');
  return yield* fileOut(files[p.kind]);
}

function* apiCheckSupervisor(p) {
  const s = yield* checkSupervisor(p.supervisorId, p.code);
  const stampId = yield KV.get('STAMP_ID');
  if (!stampId) fail('لم يُرفع ختم الجمعية بعد، ارفعه من الإعدادات');
  return { name: s.name, title: s.title, signature: yield* dataUrl(s.signatureId), stamp: yield* dataUrl(stampId) };
}

function* apiApprove(p) {
  const s = yield* checkSupervisor(p.supervisorId, p.code);
  const r = yield* regById(p.regId);
  if (r.status !== STATUS.PENDING) fail('هذا التسجيل ليس بانتظار الاعتماد');
  if (r.employerRequired === YES && !r.employerSigId && !r.employerId) fail('لم يوقّع صاحب العمل بعد');
  if (r.guardianRequired === YES && !r.guardianSigId) fail('لم يوقّع ولي الأمر بعد');
  const prog = (yield* getProgram(r.programId)) || { name: r.programName, questions: [] };
  if (r.roleId) yield* assertProtection(r);
  const appr = { name: s.name, title: s.title, signatureId: s.signatureId, date: now() };
  if (r.employerId && !p.merged) {
    const charter = yield* buildPdf(r, prog, appr);
    const emp = yield Files.get(r.employerId);
    return { needMerge: true, charter: charter.b64, employer: { b64: emp.b64, mime: emp.mime, name: emp.name } };
  }
  const pdf = p.merged ? String(p.merged).split(',').pop() : (yield* buildPdf(r, prog, appr)).b64;
  let fresh;
  yield Lock.on();
  try {
    fresh = yield* regById(p.regId);
    if (fresh.status !== STATUS.PENDING) fail('اعتُمد هذا التسجيل أو تغيرت حالته قبل قليل');
    const name = 'ميثاق التطوع - ' + fresh.name + ' - ' + fresh.regId + '.pdf';
    fresh.finalId = yield Files.put('approved', name, 'application/pdf', pdf, prog.name || fresh.programName);
    fresh.finalUrl = yield Files.url(fresh.finalId);
    fresh.status = STATUS.APPROVED; fresh.approvedBy = s.name + ' — ' + s.title; fresh.approvedAt = now(); fresh.updated = now();
    yield DB.update('regs', fresh);
  } finally { yield Lock.off(); }
  yield Mirror.program(fresh, prog);
  yield* mailVolunteerApproved(fresh, prog, { b64: pdf, mime: 'application/pdf', name: 'ميثاق التطوع - ' + fresh.regId + '.pdf' });
  if (prog.kind === 'project') yield* afterAssignmentApproved(fresh, prog);
  yield* audit(s.name, 'تعميد التسكين', fresh.regId, prog.name);
  return { status: STATUS.APPROVED };
}

function* apiRequestChanges(p) {
  const r = yield* regById(p.regId);
  yield* assertRegAccess(p.who, r);
  if ([STATUS.PENDING, STATUS.EMPLOYER, STATUS.GUARDIAN, STATUS.PM, STATUS.ASSIGNED].indexOf(r.status) < 0) fail('لا يمكن طلب تعديل في هذه المرحلة');
  const note = String(p.note || '').trim(); if (!note) fail('اكتب الملاحظة');
  r.status = STATUS.CHANGES; r.note = note.slice(0, 2000); r.updated = now();
  yield DB.update('regs', r);
  yield Mirror.program(r, yield* getProgram(r.programId));
  const link = yield* trackLink(r);
  yield* mail(r.email, 'مطلوب تعديل على تسجيلك — ' + r.programName, 'مطلوب تعديل',
    '<p>أهلا ' + h(firstName(r.name)) + '،</p><p>راجع فريق الجمعية تسجيلك في <strong>' + h(r.programName) + '</strong>، ويحتاج تعديلا بسيطا:</p>' +
    '<p style="background:#F4F6FA;border-right:4px solid #A9CF45;padding:12px 16px;border-radius:10px">' + h(r.note) + '</p>' +
    '<p>افتح الرابط، وعدّل المطلوب، ثم أعد الإرسال.</p>', { text: 'عدّل تسجيلك', url: link });
  yield* notify({ phone: r.phone }, 'volunteer_update', [firstName(r.name), r.programName, 'مطلوب تعديل: ' + r.note.slice(0, 200), link], { waOnly: true, ref: r.regId });
  return {};
}

function* apiReject(p) {
  const r = yield* regById(p.regId);
  yield* assertRegAccess(p.who, r);
  if (r.status === STATUS.APPROVED) fail('لا يمكن رفض تسجيل معتمد');
  const reason = String(p.reason || '').trim(); if (!reason) fail('اكتب السبب');
  r.status = STATUS.REJECTED; r.reason = reason.slice(0, 2000); r.updated = now();
  yield DB.update('regs', r);
  yield Cache.del('config');
  yield Mirror.program(r, yield* getProgram(r.programId));
  yield* mail(r.email, 'بخصوص تسجيلك في ' + r.programName, 'شكرا لاهتمامك',
    '<p>أهلا ' + h(firstName(r.name)) + '،</p><p>نشكرك على رغبتك في التطوع معنا في <strong>' + h(r.programName) + '</strong>. نعتذر عن عدم قبول التسجيل هذه المرة، للسبب التالي:</p>' +
    '<p style="background:#F4F6FA;border-right:4px solid #C4332B;padding:12px 16px;border-radius:10px">' + h(r.reason) + '</p><p>يسعدنا تسجيلك في فرص قادمة.</p>');
  return {};
}

// حفظ برنامج (المرحلة الأولى) أو مشروع (المرحلة الثانية، تكمله projects)
function* apiSaveProgram(p) {
  const x = p.program || {};
  let row = x.id ? yield DB.get('programs', x.id) : null;
  if (x.id && !row) fail('البرنامج غير موجود');
  const isGeneral = row && row.kind === 'general';
  const name = String(x.name || '').trim(); if (!name) fail('اكتب اسم البرنامج');
  const states = isGeneral ? ['مفتوح', 'مغلق'] : ['مفتوح', 'مغلق', 'مؤرشف'];
  const o = row || Object.assign(blankRow('programs'), { id: yield* newId('p'), kind: 'program', order: String(yield DB.count('programs')), created: now() });
  Object.assign(o, {
    name: name.slice(0, 120), desc: str(x.desc, 1500), state: states.indexOf(x.state) >= 0 ? x.state : 'مغلق',
    location: str(x.location, 300), startDate: str(x.startDate, 10), endDate: str(x.endDate, 10),
    days: (x.days || []).filter(function (d) { return DAYS.indexOf(d) >= 0; }).join('، '),
    timeFrom: str(x.timeFrom, 5), timeTo: str(x.timeTo, 5), hours: digits(x.hours).slice(0, 5), seats: digits(x.seats).slice(0, 5),
    gender: ['الكل', 'رجال', 'نساء'].indexOf(x.gender) >= 0 ? x.gender : 'الكل', employerSig: x.employerSig ? YES : NO,
    extras: JSON.stringify((x.extras || []).filter(function (e) { return e && e.k; }).slice(0, 30).map(function (e) { return { k: str(e.k, 60), v: str(e.v, 1000) }; })),
    questions: JSON.stringify(yield* cleanQuestions(x.questions)),
    image: /^data:image\/(jpeg|png|webp);base64,/.test(x.image || '') && x.image.length < 49000 ? x.image : '',
    platform: JSON.stringify(cleanPlatform(x.platform)),
    updated: now()
  });
  yield* applyTemplate(o, p, name);
  if (row) yield DB.update('programs', o); else yield DB.insert('programs', o);
  yield Cache.del('config');
  return { id: o.id };
}
function* applyTemplate(o, p, name) {
  if (p.template && p.template.b64) {
    const bytes = Math.floor(String(p.template.b64).split(',').pop().length * 3 / 4);
    if (bytes > CONFIG.MAX_FILE_MB * 1048576) fail('ملف القالب كبير');
    o.templateId = yield Docs.importWord(p.template, 'قالب ميثاق - ' + name); o.templateName = p.template.name;
  } else if (p.templateLink) {
    const m = String(p.templateLink).match(/\/d\/([\w-]{20,})/) || String(p.templateLink).match(/^([\w-]{25,})$/);
    if (!m) fail('رابط Google Docs غير صحيح');
    const info = yield Docs.check(m[1]);
    o.templateId = m[1]; o.templateName = info.name;
  }
  if (o.templateId) {
    try { o.charterText = yield Docs.text(o.templateId); } catch (err) { fail('تعذر قراءة القالب: تأكد أن الملف موجود ولديك صلاحية عليه'); }
  } else o.charterText = '';
}

function cleanPlatform(x) {
  x = x || {};
  const t = ['mainField', 'subField', 'coordinator', 'coordinatorPhone', 'level', 'participation', 'publishDate', 'volunteerType', 'disability', 'disabilityTypes', 'languages', 'interview', 'supervisor', 'videoUrl'];
  const long = ['orgBenefits', 'tasks', 'extraReqs', 'volBenefits', 'support'];
  const n = ['hourValue', 'ageFrom', 'ageTo', 'waitlist'];
  const b = ['urgent', 'publishNow', 'remote', 'govPartner'];
  const o = {};
  t.forEach(function (k) { o[k] = str(x[k], 300); });
  long.forEach(function (k) { o[k] = str(x[k], 3000); });
  n.forEach(function (k) { o[k] = String(x[k] == null ? '' : x[k]).replace(/[^\d.]/g, '').slice(0, 8); });
  b.forEach(function (k) { o[k] = !!x[k]; });
  return o;
}
function* apiPlatformLoad() {
  const vols = {};
  (yield DB.all('volunteers')).forEach(function (v) { vols[v.nationalId] = v; });
  const all = yield DB.all('regs');
  const regs = all.filter(function (r) { return r.status === STATUS.APPROVED || r.status === STATUS.ENDED; }).map(function (r) {
    const per = Object.assign({}, vols[r.nationalId] || {}, J(r.person, {}));
    return { regId: r.regId, programId: r.programId, approvedAt: r.approvedAt, person: per, roleTitle: r.roleTitle, platformStatus: r.platformStatus || '', platformUpdated: r.platformUpdated || '' };
  });
  const programs = (yield* allPrograms()).filter(function (p) { return p.kind !== 'general'; }).map(function (p) {
    const o = publicProgram(p, all); delete o.charterText; delete o.questions; return o;
  });
  return { programs: programs, regs: regs };
}

function* apiPreviewTemplate(p) {
  const prog = yield* getProgram(p.programId); if (!prog) fail('البرنامج غير موجود');
  const s = (yield* activeSupervisors()).filter(function (x) { return x.signatureId; })[0];
  const fake = { regId: 'GV-0000', created: now(), employerRequired: prog.employerSig ? YES : NO,
    person: JSON.stringify({ name: 'اسم المتطوع التجريبي', nationalId: '2000000000', nationality: 'غير سعودي', nationalityName: 'مصري',
      gender: 'ذكر', birthDate: '1995-01-01', phone: '0500000000', email: 'test@example.com', city: 'الرياض', district: 'السويدي',
      qualification: 'بكالوريوس', major: 'تربية', employer: 'جهة العمل', jobTitle: 'معلم' }) };
  if (prog.kind === 'project') { const roles = yield DB.find('roles', { projectId: prog.id }); if (roles[0]) { fake.roleId = roles[0].id; fake.roleTitle = roles[0].title; } }
  const pdf = yield* buildPdf(fake, prog, { name: s ? s.name : 'اسم المشرف', title: s ? s.title : 'صفة المشرف', signatureId: s ? s.signatureId : '', date: now() });
  return { b64: pdf.b64, mime: 'application/pdf', name: 'معاينة الميثاق - ' + prog.name + '.pdf' };
}

function* apiSaveSupervisor(p) {
  const x = p.supervisor || {};
  let o = x.id ? yield DB.get('supervisors', x.id) : null;
  const isNew = !o;
  const name = str(x.name, 80), title = str(x.title, 80);
  if (!name || !title) fail('اكتب الاسم والصفة');
  if (!o) {
    if (!x.code || String(x.code).length < 4) fail('رمز الاعتماد ٤ خانات على الأقل');
    if (!x.signature) fail('ارفع صورة التوقيع');
    o = Object.assign(blankRow('supervisors'), { id: yield* newId('s'), active: YES });
  }
  o.name = name; o.title = title; o.updated = now();
  if (x.code) { if (String(x.code).length < 4) fail('رمز الاعتماد ٤ خانات على الأقل'); o.codeHash = yield* hash('sup|' + o.id + '|' + x.code); }
  if (x.signature) {
    if (o.signatureId) yield Files.del(o.signatureId);
    o.signatureId = yield Files.put('signatures', 'توقيع المشرف - ' + name + '.png', 'image/png', String(x.signature).split(',').pop());
  }
  if (isNew) yield DB.insert('supervisors', o); else yield DB.update('supervisors', o);
  return {};
}
function* apiRemoveSupervisor(p) {
  const o = yield DB.get('supervisors', p.id);
  if (!o) fail('المشرف غير موجود');
  o.active = NO; o.updated = now(); yield DB.update('supervisors', o);
  return {};
}

function* apiSaveSettings(p) {
  if (p.alertEmail != null) {
    const em = String(p.alertEmail).trim();
    if (em && !okEmail(em)) fail('البريد غير صحيح');
    yield KV.set('ALERT_EMAIL', em || CONFIG.ALERT_EMAIL);
  }
  if (p.stamp) {
    const old = yield KV.get('STAMP_ID');
    yield KV.set('STAMP_ID', yield Files.put('signatures', 'ختم الجمعية.png', 'image/png', String(p.stamp).split(',').pop()));
    if (old) yield Files.del(old);
  }
  if (p.uploaderCode) {
    if (String(p.uploaderCode).length < 6) fail('رمز موظف المنصة ٦ خانات على الأقل');
    const hc = yield* hash(String(p.uploaderCode));
    if (hc === (yield KV.get('ADMIN_HASH'))) fail('رمز موظف المنصة لازم يختلف عن رمز الإدارة');
    yield KV.set('UPLOADER_HASH', hc);
  }
  if (p.wa) {
    const w = p.wa;
    yield KV.set('WA_PHONE_ID', str(w.phoneNumberId, 60).replace(/\s/g, ''));
    yield KV.set('WA_TEMPLATE', str(w.template, 120) || CONFIG.WA_TEMPLATE);
    yield KV.set('WA_LANG', str(w.lang, 12) || CONFIG.WA_LANG);
    const u = str(w.url, 300);
    if (u && !/^https:\/\/[^\s"'<>]+$/.test(u)) fail('عنوان الإرسال غير صحيح');
    yield KV.set('WA_URL', u);
    if (w.apiKey) yield KV.set('WA_KEY', str(w.apiKey, 400));
  }
  if (p.newAdminCode) {
    if (String(p.newAdminCode).length < 6) fail('رمز الدخول ٦ خانات على الأقل');
    yield KV.set('ADMIN_HASH', yield* hash(String(p.newAdminCode)));
  }
  if (p.phase2) yield KV.set('SETTINGS', JSON.stringify(cleanSettings(p.phase2, yield* settings())));
  return {};
}

function* apiAdminVolunteers() {
  const progs = {};
  (yield* allPrograms()).forEach(function (p) { progs[p.id] = p; });
  const vols = yield DB.all('volunteers');
  const regs = (yield DB.all('regs')).map(function (r) {
    const p = progs[r.programId] || {};
    return { regId: r.regId, nationalId: r.nationalId, programName: r.programName, status: r.status, hours: p.hours || '',
      startDate: p.startDate || '', endDate: p.endDate || '', created: r.created, approvedAt: r.approvedAt, person: J(r.person, {}), roleTitle: r.roleTitle };
  });
  const credited = yield* creditedHoursByVolunteer();
  return { volunteers: vols, regs: regs, credited: credited };
}
function* apiDeleteVolunteer(p) {
  const id = digits(p.nationalId);
  yield Lock.on();
  try {
    const o = yield DB.get('volunteers', id);
    if (!o) fail('المتطوع غير موجود');
    yield DB.remove('volunteers', id);
    yield* audit('الإدارة', 'حذف متطوع من السجل', id, o.name);
  } finally { yield Lock.off(); }
  return {};
}
function* apiImportVolunteers(p) {
  const rows = (p.rows || []).slice(0, 5000);
  yield Lock.on();
  try {
    const all = yield DB.all('volunteers'), idx = {};
    all.forEach(function (o) { idx[o.nationalId] = o; });
    let added = 0, updated = 0;
    const dirty = [];
    rows.forEach(function (x) {
      const q = cleanImported(x); if (!q) return;
      const o = idx[q.nationalId];
      if (o) {
        Object.keys(q).forEach(function (k) { if (q[k]) o[k] = q[k]; });
        o.updated = now(); if (dirty.indexOf(o) < 0) dirty.push(o); updated++;
      } else {
        const n = Object.assign(blankRow('volunteers'), q, { source: 'ملف', created: now(), updated: now() });
        idx[q.nationalId] = n; dirty.push(n); added++;
      }
    });
    yield DB.save('volunteers', dirty);
    return { added: added, updated: updated };
  } finally { yield Lock.off(); }
}
function cleanImported(x) {
  x = x || {};
  const q = {};
  PERSON_FIELDS.forEach(function (f) { q[f[0]] = str(x[f[0]], 150); });
  q.nationalityName = str(x.nationalityName, 60);
  q.nationalId = digits(q.nationalId);
  if (!okId(q.nationalId) || !q.name) return null;
  if (['سعودي', 'غير سعودي'].indexOf(q.nationality) < 0) q.nationality = q.nationalId[0] === '1' ? 'سعودي' : 'غير سعودي';
  if (['ذكر', 'أنثى'].indexOf(q.gender) < 0) q.gender = '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.birthDate)) q.birthDate = '';
  q.phone = digits(q.phone); if (!okPhone(q.phone)) q.phone = '';
  q.email = q.email.toLowerCase(); if (!okEmail(q.email)) q.email = '';
  if (x.code) q.code = str(x.code, 40);
  return q;
}

// ===================== الميثاق والوثائق =====================
function* ensureDraft(r, prog) {
  if (r.draftId && (yield Files.get(r.draftId))) return;
  r.draftId = '';
  prog = prog || { name: r.programName, questions: [] };
  const pdf = yield* buildPdf(r, prog, null);
  r.draftId = yield Files.put('drafts', 'الميثاق بتوقيع المتطوع - ' + r.name + ' - ' + r.regId + '.pdf', 'application/pdf', pdf.b64);
  if (yield DB.get('regs', r.regId)) yield DB.update('regs', r);
}
// يولّد PDF من القالب: البيانات مكان {الأماكن} والصور مكان {توقيع_المتطوع} {توقيع_صاحب_العمل} {توقيع_ولي_الأمر} {الختم} {توقيع_المشرف}
function* buildPdf(r, prog, appr) {
  const person = J(r.person, {});
  const role = r.roleId ? yield DB.get('roles', r.roleId) : null;
  const stampId = yield KV.get('STAMP_ID');
  const job = {
    templateId: prog.templateId || '',
    name: 'ميثاق التطوع - ' + (r.regId || ''),
    map: placeholderMap(person, prog, r, appr, role),
    images: {
      'توقيع_المتطوع': [r.signatureId || '', 150, 70],
      'توقيع_صاحب_العمل': [r.employerSigId || '', 150, 70],
      'توقيع_ولي_الأمر': [r.guardianSigId || '', 150, 70],
      'الختم': [appr && stampId ? stampId : '', 105, 105],
      'توقيع_المشرف': [appr && appr.signatureId ? appr.signatureId : '', 150, 70]
    },
    // قالب قديم بلا مكان للتوقيع: يضاف في آخر الميثاق
    append: []
  };
  if (r.employerSigId) job.append.push({ key: 'توقيع_صاحب_العمل', text: 'توقيع صاحب العمل (إلكترونيا ' + fmtDate(String(r.employerSignedAt || '').slice(0, 10)) + '): {توقيع_صاحب_العمل}' });
  if (r.guardianSigId) job.append.push({ key: 'توقيع_ولي_الأمر', text: 'موافقة ولي الأمر ' + (r.guardianName || '') + ' (إلكترونيا ' + fmtDate(String(r.guardianSignedAt || '').slice(0, 10)) + '): {توقيع_ولي_الأمر}' });
  if (role) job.append.push({ key: 'الدور', text: 'الدور: {الدور} — المهام: {مهام_الدور} — الساعات: {ساعات_الدور} — النقل: {تكلفة_النقل} — الإعاشة: {تكلفة_الإعاشة} — التعامل المباشر مع الأطفال: {التعامل_مع_الأطفال}' });
  return yield Docs.render(job);
}
function placeholderMap(person, prog, r, appr, role) {
  const m = {};
  PERSON_FIELDS.forEach(function (f) {
    m[f[2]] = f[0] === 'nationality' ? nationalityText(person) : f[0] === 'birthDate' ? fmtDate(person.birthDate) : (person[f[0]] || '');
  });
  m['البرنامج'] = prog.name || '';
  m['المكان'] = prog.location || '';
  m['تاريخ_البداية'] = fmtDate(prog.startDate);
  m['تاريخ_النهاية'] = fmtDate(prog.endDate);
  m['الأيام'] = (prog.days || []).join('، ');
  m['الوقت'] = programTime(prog);
  m['الساعات'] = prog.hours ? toAr(prog.hours) : '';
  m['رقم_التسجيل'] = r.regId || '';
  m['تاريخ_التسجيل'] = fmtDate(r.created || now());
  m['التاريخ'] = fmtDate(today());
  m['اسم_المشرف'] = appr ? appr.name : '';
  m['صفة_المشرف'] = appr ? appr.title : '';
  m['تاريخ_الاعتماد'] = appr ? fmtDate(appr.date || today()) : '';
  m['ولي_الأمر'] = r.guardianName || '';
  m['كود_المتطوع'] = r.code || '';
  if (role) {
    m['الدور'] = role.title || '';
    m['مهام_الدور'] = role.tasks || '';
    m['ساعات_الدور'] = role.hours ? toAr(role.hours) + ' ساعة' : '';
    m['تكلفة_النقل'] = money(role.transport) + (num(role.transport) ? costBasisText(role.costBasis) : '');
    m['تكلفة_الإعاشة'] = money(role.meal) + (num(role.meal) ? costBasisText(role.costBasis) : '');
    m['التعامل_مع_الأطفال'] = role.childContact === YES ? 'نعم' : 'لا';
    m['أجر_الساعة'] = num(role.hourRate) ? money(role.hourRate) : '—';
    m['ساعات_الأيام'] = scheduleText(J(prog.scheduleRaw || '', null) || prog.schedule || []);
  }
  (prog.extras || []).forEach(function (x) { if (x && x.k) m[String(x.k).trim().replace(/\s+/g, '_')] = x.v || ''; });
  return m;
}
function money(v) { const n = num(v); return n ? toAr(round2(n)) + ' ريال' : '—'; }
function costBasisText(b) { return { day: ' عن كل يوم حضور', hour: ' عن كل ساعة', month: ' شهريا', program: ' للبرنامج كاملا' }[b] || ''; }

function* defaultText() {
  const v = yield Cache.get('default_text');
  if (v) return v;
  let t = '';
  try { t = yield Docs.text(yield Docs.defaultTemplate()); } catch (e) { yield Sys.log(String(e)); }
  try { if (t) yield Cache.put('default_text', t, 3600); } catch (e) {}
  return t;
}

// ===================== الإيميلات =====================
function* mailVolunteerReceived(r, prog) {
  const waits = {};
  waits[STATUS.EMPLOYER] = '<p><strong>باقي خطوة وحدة:</strong> أرسلنا رابط التوقيع لصاحب العمل على الواتساب. يفتحه ويقرأ الميثاق ويوقّع من جواله، وأول ما يوقّع يوصل طلبك للمشرف للاعتماد.</p>';
  waits[STATUS.GUARDIAN] = '<p><strong>باقي خطوة وحدة:</strong> أرسلنا رابط الموافقة والتوقيع لولي أمرك على الواتساب. أول ما يوقّع يوصل طلبك لمدير المشروع.</p>';
  waits[STATUS.PM] = '<p>تسجيلك الآن عند مدير المشروع للموافقة والتسكين، ثم تعتمده الإدارة وتوصلك الوثيقة المعتمدة على هذا البريد.</p>';
  const body = '<p>أهلا ' + h(firstName(r.name)) + '،</p><p>وصلنا تسجيلك في <strong>' + h(prog.name) + '</strong>' + (r.roleTitle ? ' (دور: ' + h(r.roleTitle) + ')' : '') + '، ورقم تسجيلك <strong dir="ltr">' + h(r.regId) + '</strong>.</p>' +
    (waits[r.status] || '<p>تسجيلك الآن عند فريق الجمعية للمراجعة والاعتماد، وتوصلك الوثيقة المعتمدة على هذا البريد.</p>') +
    '<p style="color:#6F6F6E;font-size:13px">احتفظ بهذا الإيميل؛ الرابط خاص بك ويفتح تسجيلك من أي جهاز.</p>';
  const title = r.status === STATUS.EMPLOYER ? 'خطوة أخيرة: توقيع صاحب العمل' : r.status === STATUS.GUARDIAN ? 'خطوة أخيرة: توقيع ولي الأمر' : 'وصل تسجيلك';
  yield* mail(r.email, 'وصل تسجيلك في ' + prog.name + ' — تطوع غراس', title, body, { text: 'متابعة التسجيل', url: yield* trackLink(r) });
}
function* mailVolunteerApproved(r, prog, pdf) {
  yield* mail(r.email, 'اعتُمد تسجيلك في ' + prog.name + ' — تطوع غراس', 'مبروك، اعتُمد تسجيلك',
    '<p>أهلا ' + h(firstName(r.name)) + '،</p><p>اعتمدت الجمعية تسجيلك في <strong>' + h(prog.name) + '</strong>' + (r.roleTitle ? ' بدور <strong>' + h(r.roleTitle) + '</strong>' : '') + '. أرفقنا لك ميثاق التطوع موقعا ومختوما من جميع الأطراف.</p>' +
    (prog.startDate ? '<p>يبدأ البرنامج في ' + fmtDate(prog.startDate) + (prog.location ? ' — ' + h(prog.location) : '') + '.</p>' : '') +
    (prog.kind === 'project' ? '<p>من رابط المتابعة تحضّر بنفسك في موعدك، وتشوف ساعاتك المعتمدة في أي وقت.</p>' : '') +
    '<p>نتطلع لأثرك معنا.</p>', { text: 'متابعة التسجيل', url: yield* trackLink(r) }, [pdf]);
}
function regSummaryHtml(r) {
  const row = function (k, v) { return v ? '<tr><td style="padding:4px 0;color:#6F6F6E;width:130px">' + k + '</td><td style="padding:4px 0">' + h(v) + '</td></tr>' : ''; };
  return '<table style="width:100%;border-collapse:collapse;margin:0 0 12px">' + row('الاسم', r.name) + row('البرنامج', r.programName) + row('الدور', r.roleTitle) +
    row('رقم التسجيل', r.regId) + row('الجنسية', r.nationality) + row('الجوال', r.phone) + row('البريد', r.email) + row('الحالة', r.status) + '</table>';
}

// ===================== أدوات البيانات =====================
function* allPrograms() { return (yield DB.all('programs')).map(programFromRow); }
function* getProgram(id) { const o = id ? yield DB.get('programs', id) : null; return o ? programFromRow(o) : null; }
function programFromRow(o) {
  return {
    id: o.id, order: Number(o.order) || 0, state: o.state || 'مغلق', kind: o.kind || 'program', name: o.name, desc: o.desc,
    location: o.location, startDate: o.startDate, endDate: o.endDate,
    days: o.days ? o.days.split('،').map(function (s) { return s.trim(); }).filter(function (s) { return s; }) : [],
    timeFrom: o.timeFrom, timeTo: o.timeTo, hours: o.hours, seats: o.seats, gender: o.gender || 'الكل',
    employerSig: o.employerSig === YES, extras: J(o.extras, []), questions: J(o.questions, []),
    templateId: o.templateId, templateName: o.templateName, charterText: o.charterText, image: o.image, platform: J(o.platform, {}),
    managerId: o.managerId || '', deputyId: o.deputyId || '', projStatus: o.projStatus || '', gherasProgram: o.gherasProgram || '',
    size: o.size || '', schedule: J(o.schedule, []), geo: J(o.geo, null), midCheck: o.midCheck === YES, inviteCode: o.inviteCode || '',
    submittedAt: o.submittedAt || '', projApprovedAt: o.projApprovedAt || '', projApprovedBy: o.projApprovedBy || '', returnNote: o.returnNote || '',
    clonedFrom: o.clonedFrom || '', createdBy: o.createdBy || '', created: o.created || ''
  };
}
function publicProgram(p, regs) {
  const used = regs.filter(function (r) { return r.programId === p.id && r.status !== STATUS.REJECTED; }).length;
  const o = Object.assign({}, p);
  delete o.templateId; delete o.inviteCode;
  o.used = used;
  o.seatsLeft = p.seats ? Math.max(0, Number(p.seats) - used) : null;
  return o;
}
function lightReg(r) {
  return { regId: r.regId, created: r.created, status: r.status, programId: r.programId, programName: r.programName, name: r.name,
    nationalId: r.nationalId, phone: r.phone, nationality: r.nationality, saudi: r.nationality === 'سعودي',
    employerRequired: r.employerRequired === YES, hasEmployer: !!(r.employerId || r.employerSigId), updated: r.updated,
    roleTitle: r.roleTitle || '', guardianRequired: r.guardianRequired === YES, platformStatus: r.platformStatus || '' };
}
function* regByToken(t) {
  t = String(t || '');
  if (!/^[a-f0-9]{32,}$/.test(t)) fail('الرابط غير صحيح');
  const r = yield DB.one('regs', { token: t });
  if (!r) fail('الرابط غير صحيح أو منتهي');
  return r;
}
function* regById(id) { const r = yield DB.get('regs', id); if (!r) fail('التسجيل غير موجود'); return r; }
function* activeSupervisors() { return (yield DB.all('supervisors')).filter(function (s) { return s.active !== NO; }); }
function* checkSupervisor(id, code) {
  yield* throttle('sup');
  const s = yield DB.get('supervisors', id);
  if (!s || s.active === NO || !code || s.codeHash !== (yield* hash('sup|' + s.id + '|' + code))) { yield* failed('sup'); fail('رمز الاعتماد غير صحيح'); }
  if (!s.signatureId) fail('لم يُرفع توقيع هذا المشرف، ارفعه من صفحة المشرفين');
  return s;
}
function* throttle(k) { const n = Number((yield Cache.get('fail_' + k)) || 0); if (n >= 15) fail('محاولات كثيرة خاطئة، حاول بعد ١٠ دقائق'); }
function* failed(k) { const n = Number((yield Cache.get('fail_' + k)) || 0) + 1; yield Cache.put('fail_' + k, String(n), 600); }

function cleanPerson(x) {
  x = x || {};
  const p = {};
  PERSON_FIELDS.forEach(function (f) { p[f[0]] = str(x[f[0]], 150); });
  p.nationalityName = str(x.nationalityName, 60);
  p.nationalId = digits(p.nationalId); p.phone = digits(p.phone);
  p.email = p.email.toLowerCase();
  if (!okId(p.nationalId)) fail('رقم الهوية أو الإقامة غير صحيح');
  if (!okPhone(p.phone)) fail('رقم الجوال غير صحيح');
  if (!okEmail(p.email)) fail('البريد الإلكتروني غير صحيح');
  if (p.name.split(/\s+/).filter(function (s) { return s; }).length < 3) fail('اكتب الاسم كاملا');
  if (['سعودي', 'غير سعودي'].indexOf(p.nationality) < 0) fail('اختر الجنسية');
  if (p.nationality === 'سعودي' && p.nationalId[0] !== '1') fail('رقم الهوية الوطنية يبدأ بـ ١');
  if (p.nationality === 'غير سعودي' && p.nationalId[0] !== '2') fail('رقم الإقامة يبدأ بـ ٢');
  if (['ذكر', 'أنثى'].indexOf(p.gender) < 0) fail('اختر الجنس');
  if (p.nationality === 'سعودي') p.nationalityName = '';
  return p;
}
function* cleanQuestions(list) {
  const types = ['text', 'long', 'number', 'choice', 'multi', 'yesno', 'date', 'file'];
  const out = [];
  const src = (list || []).filter(function (q) { return q && q.label; }).slice(0, 40);
  for (let i = 0; i < src.length; i++) {
    const q = src[i];
    out.push({ id: /^[\w-]{1,30}$/.test(q.id || '') ? q.id : 'q' + (yield Sys.uuid()).slice(0, 6), label: str(q.label, 200),
      type: types.indexOf(q.type) >= 0 ? q.type : 'text', required: !!q.required,
      options: (q.options || []).map(function (o) { return str(o, 120); }).filter(function (o) { return o; }).slice(0, 40) });
  }
  return out;
}
function cleanAnswers(prog, a) {
  a = a || {};
  const out = {};
  (prog.questions || []).forEach(function (q) {
    let v = a[q.id];
    if (q.type === 'multi') v = (Array.isArray(v) ? v : []).map(function (x) { return str(x, 120); }).filter(function (x) { return q.options.indexOf(x) >= 0; });
    else v = str(v, 3000);
    if (q.id === 'q_hours' && v) { const n = Number(digits(v)); if (!(n >= 1 && n <= 8)) fail('عدد الساعات في يوم التطوع من ١ إلى ٨'); v = String(n); }
    out[q.id] = v;
  });
  return out;
}
function answersText(prog, a) {
  return (prog.questions || []).map(function (q) {
    const v = a[q.id]; const t = Array.isArray(v) ? v.join('، ') : (v || '—');
    return q.label + ': ' + t;
  }).join('\n');
}
function* saveQuestionFiles(prog, r, files, prev) {
  const out = Object.assign({}, prev || {});
  const qs = (prog.questions || []).filter(function (q) { return q.type === 'file'; });
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i], f = files && files[q.id];
    if (f && f.b64) {
      if (out[q.id]) yield Files.del(out[q.id]);
      out[q.id] = yield* saveUpload(f, 'attachments', q.label + ' - ' + r.name + ' - ' + r.regId, prog.name);
    }
  }
  return out;
}
function* saveUpload(f, folderKey, name, sub) {
  if (!f || !f.b64) fail('الملف مفقود');
  const mime = /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.mime) ? f.mime : '';
  if (!mime) fail('نوع الملف غير مدعوم، ارفع صورة أو PDF');
  const b64 = String(f.b64).split(',').pop();
  if (Math.floor(b64.length * 3 / 4) > CONFIG.MAX_FILE_MB * 1048576) fail('حجم الملف أكبر من ' + toAr(CONFIG.MAX_FILE_MB) + ' م.ب');
  const ext = mime === 'application/pdf' ? '.pdf' : mime === 'image/png' ? '.png' : '.jpg';
  return yield Files.put(folderKey, name + ext, mime, b64, sub || '');
}
function* upsertVolunteer(p, verified) {
  const o = yield DB.get('volunteers', p.nationalId);
  if (o && o.phone && o.phone !== p.phone && !verified) return;
  const row = o || Object.assign(blankRow('volunteers'), { created: now(), source: 'تسجيل' });
  Object.assign(row, p, { updated: now() });
  if (o) yield DB.update('volunteers', row); else yield DB.insert('volunteers', row);
}
function* nextRegId() {
  const n = Number((yield KV.get('SEQ')) || 1000) + 1;
  yield KV.set('SEQ', String(n));
  return 'GV-' + n;
}
function* fileOut(id, name) {
  const f = yield Files.get(id);
  if (!f) fail('الملف غير موجود');
  return { b64: f.b64, mime: f.mime, name: name || f.name };
}
function* dataUrl(id) { const f = id ? yield Files.get(id) : null; return f ? 'data:' + f.mime + ';base64,' + f.b64 : ''; }
function* trackLink(r) { return ((yield* siteBase()) || '') + 'index.html#t=' + r.token; }
function programTime(p) { return p.timeFrom && p.timeTo ? 'من ' + fmtTime(p.timeFrom) + ' إلى ' + fmtTime(p.timeTo) : ''; }
function nationalityText(p) { return p.nationality === 'سعودي' ? 'سعودي' : (p.nationalityName || 'غير سعودي'); }
