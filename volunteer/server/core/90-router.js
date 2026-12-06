/* الموجّه: كل عملية وصلاحيتها. المحوّل يستدعي handle(p) لكل طلب، وcronTick() للمهام المجدولة. */

// public: بلا دخول | مصفوفة صلاحيات: يلزم أحدها (والإدارة تملك الكل)
const ROUTES = {
  // ——— المتطوع (المرحلة الأولى) ———
  config: [apiConfig, 'public'], lookupStart: [apiLookupStart, 'public'], lookupVerify: [apiLookupVerify, 'public'],
  submit: [apiSubmit, 'public'], status: [apiStatus, 'public'], doc: [apiDoc, 'public'],
  resubmit: [apiResubmit, 'public'], resendLinks: [apiResendLinks, 'public'],
  employerView: [apiEmployerView, 'public'], employerSign: [apiEmployerSign, 'public'], resendEmployer: [apiResendEmployer, 'public'],
  // ——— الإدارة (المرحلة الأولى) ———
  adminLogin: [function* (p) { yield* rememberSite(p.siteUrl); return { role: has(p.who, 'admin') ? 'admin' : 'uploader', me: { name: p.who.name, roles: p.who.roles, kind: p.who.kind } }; }, ['platform', 'pm', 'deputy', 'programs', 'exec', 'finance']],
  platformLoad: [apiPlatformLoad, ['platform']], testWhatsapp: [apiTestWhatsapp, ['admin']], adminLoad: [apiAdminLoad, ['admin']],
  regDetail: [apiRegDetail, ['admin', 'pm', 'deputy']], adminFile: [apiAdminFile, ['admin', 'pm', 'deputy']],
  checkSupervisor: [apiCheckSupervisor, ['admin']], approve: [apiApprove, ['admin']], requestChanges: [apiRequestChanges, ['admin', 'pm', 'deputy']], reject: [apiReject, ['admin', 'pm']],
  saveProgram: [apiSaveProgram, ['admin']], previewTemplate: [apiPreviewTemplate, ['admin', 'pm']], saveSupervisor: [apiSaveSupervisor, ['admin']],
  removeSupervisor: [apiRemoveSupervisor, ['admin']], saveSettings: [apiSaveSettings, ['admin']],
  adminVolunteers: [apiAdminVolunteers, ['admin', 'platform']], importVolunteers: [apiImportVolunteers, ['admin']], deleteVolunteer: [apiDeleteVolunteer, ['admin']],
  // ——— الحسابات ———
  otpStart: [apiOtpStart, 'public'], otpVerify: [apiOtpVerify, 'public'], magic: [apiMagic, 'public'],
  logout: [apiLogout, 'public'], me: [apiMe, ['platform', 'pm', 'deputy', 'programs', 'exec', 'finance']],
  staffList: [apiStaffList, ['admin']], saveStaff: [apiSaveStaff, ['admin']], peopleSearch: [apiPeopleSearch, ['admin', 'pm']],
  // ——— بيئة الاختبار ———
  simGet: [apiSimGet, 'public'], simSet: [apiSimSet, 'public'], simRun: [apiSimRun, 'public'], simOutbox: [apiSimOutbox, 'public'], simSeed: [apiSimSeed, 'public']
};
// عمليات الأجزاء التالية (تسجلها route() في ملفاتها)
EXTRA_ROUTES.forEach(function (r) { ROUTES[r[0]] = [r[1], r[2]]; });

function* handle(p) {
  yield* beginRequest();
  const def = ROUTES[p && p.action];
  if (!def) fail('عملية غير معروفة');
  yield* migrate();
  if (def[1] !== 'public') {
    p.who = yield* whoAmI(p);
    need(p.who, def[1]);
  } else if (p.sess || p.admin) {
    try { p.who = yield* whoAmI(p); } catch (e) { p.who = null; }
  }
  return Object.assign({ ok: true }, (yield* def[0](p)) || {});
}
// يحوّل الخطأ إلى رد للواجهة
function errorReply(err) {
  return { ok: false, error: err && err.user ? err.message : 'حدث خطأ في الخادم، حاول مرة أخرى', code: err && err.code ? err.code : undefined };
}

// ===================== المهام المجدولة =====================
// كل مهمة: { name, every: 'tick' | 'daily', hour?, due(ctx) → مفتاح التشغيل أو '' , run(ctx) }
// المفتاح يمنع تكرار التشغيل (يحفظ في KV باسم JOB_<name>).
function* cronTick(only) {
  yield* beginRequest();
  yield* migrate();
  const s = yield* settings();
  const ctx = { ms: nowMs(), p: rParts(), date: today(), s: s };
  const ran = [];
  for (let i = 0; i < JOBS.length; i++) {
    const j = JOBS[i];
    if (only && j.name !== only) continue;
    const key = j.due(ctx);
    if (!key) continue;
    const last = yield KV.get('JOB_' + j.name);
    if (last === key && !only) continue;
    try {
      const r = yield* j.run(ctx);
      yield KV.set('JOB_' + j.name, key);
      ran.push({ job: j.name, key: key, result: r || '' });
    } catch (e) {
      yield Sys.log('job ' + j.name + ': ' + (e && e.stack ? e.stack : e));
      ran.push({ job: j.name, key: key, error: String(e.message || e) });
    }
  }
  return ran;
}

// ===================== محاكاة بيئة الاختبار =====================
function testOnly() { if (!isTest()) fail('هذه العملية في بيئة الاختبار فقط'); }
function* apiSimGet() {
  testOnly();
  const geos = (yield* allPrograms()).filter(function (p) { return p.kind === 'project' && p.geo && p.projStatus !== PROJECT.CLOSED; })
    .map(function (p) { return { name: p.name, lat: Number(p.geo.lat), lng: Number(p.geo.lng), radius: num(p.geo.radius), label: p.geo.label || '' }; });
  return { env: ENV, now: now(), nowMs: nowMs(), sim: SIM || null, geos: geos, jobs: JOBS.map(function (j) { return { name: j.name, label: j.label || j.name }; }) };
}
function* apiSimSet(p) {
  testOnly();
  const real = yield Sys.realNow();
  if (p.reset) { yield KV.set('SIM', ''); SIM = null; NOW_MS = real; return { now: now() }; }
  const o = Object.assign({}, SIM || {});
  // الموقع المحاكى (يحل محل موقع الجهاز في التحضير)
  if (p.clearGeo) { delete o.lat; delete o.lng; }
  if (p.lat != null && p.lng != null) {
    const lat = Number(p.lat), lng = Number(p.lng);
    if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) fail('الإحداثيات غير صحيحة');
    o.lat = lat; o.lng = lng;
  }
  if (p.date || p.addMinutes || p.frozen != null) {
    let base = NOW_MS;
    if (p.date) { base = toMs(p.date, p.time || '09:00'); if (isNaN(base)) fail('التاريخ غير صحيح'); }
    if (p.addMinutes) base += Number(p.addMinutes) * 60000;
    o.base = base; o.setAt = real; o.frozen = !!p.frozen;
  }
  if (p.realTime) { delete o.base; delete o.setAt; delete o.frozen; }
  yield KV.set('SIM', JSON.stringify(o));
  SIM = o; NOW_MS = simNow(real);
  return { now: now(), sim: o };
}
function* apiSimRun(p) {
  testOnly();
  // تشغيل المهام المجدولة الآن على الوقت المحاكى (all: كل المهام المستحقة | job: مهمة بعينها ولو شُغّلت قبل)
  const ran = yield* cronTick(p.job || '');
  return { now: now(), ran: ran };
}
function* apiSimOutbox(p) {
  testOnly();
  const list = (yield DB.all('outbox')).slice(-Math.min(200, Number(p.limit) || 60)).reverse();
  return { messages: list };
}
function* apiSimSeed(p) {
  testOnly();
  return yield* seedTestData(!!p.wipe);
}
