// المرحلة الأولى: الكود الجديد يقرأ بيانات القديم بلا فقد، ويرد بنفس الشكل
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { makeGas } = require('./fakegas.cjs');

const OLD = fs.readFileSync(path.join(__dirname, 'fixtures/phase1-Code.gs'), 'utf8');
const NEW = fs.readFileSync(path.join(__dirname, '../../apps-script/Code.gs'), 'utf8');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const ADMIN = 'gheras-2026';
const person = (id, nat, phone) => ({ name: 'محمد عبدالله سالم القحطاني', nationalId: id, nationality: nat, nationalityName: nat === 'سعودي' ? '' : 'مصري', gender: 'ذكر', birthDate: '1990-05-01', phone, email: 'v' + id + '@example.com', city: 'الرياض', district: 'السويدي', qualification: 'بكالوريوس', major: 'تربية', employer: 'شركة', jobTitle: 'معلم' });

// سيناريو كامل على نسخة: يرجع الردود بالترتيب
function scenario(g) {
  const R = {};
  R.config = g.post({ action: 'config' });
  R.login = g.post({ action: 'adminLogin', admin: ADMIN });
  R.badLogin = g.post({ action: 'adminLogin', admin: 'xx' });
  R.saveSup = g.post({ action: 'saveSupervisor', admin: ADMIN, supervisor: { name: 'مشرف أول', title: 'مدير البرامج', code: '4321', signature: PNG } });
  R.stamp = g.post({ action: 'saveSettings', admin: ADMIN, stamp: PNG, alertEmail: 'alerts@example.com' });
  R.prog = g.post({ action: 'saveProgram', admin: ADMIN, program: { name: 'برنامج بيان', state: 'مفتوح', seats: '10', days: ['الأحد'], timeFrom: '16:00', timeTo: '19:00', hours: '30', employerSig: true, questions: [{ label: 'هل عملت مع الأطفال؟', type: 'yesno', required: true }] } });
  R.config2 = g.post({ action: 'config' });
  const pid = R.prog.id;
  const qid = R.config2.programs.find((p) => p.id === pid).questions[0].id;
  R.sub1 = g.post({ action: 'submit', programId: 'general', person: person('1012345678', 'سعودي', '0501111111'), answers: { q_interests: ['تعليمي'], q_prev: 'نعم', q_days: ['الأحد'], q_period: ['مسائية'], q_hours: '3', q_mode: ['حضوري'] }, signature: PNG, siteUrl: 'https://site.example/index.html' });
  R.sub2 = g.post({ action: 'submit', programId: pid, person: person('2012345678', 'غير سعودي', '0502222222'), answers: { [qid]: 'نعم' }, signature: PNG, employerPhone: '0503333333' });
  R.dup = g.post({ action: 'submit', programId: 'general', person: person('1012345678', 'سعودي', '0501111111'), answers: {}, signature: PNG });
  R.status1 = g.post({ action: 'status', token: R.sub1.token });
  R.lookup = g.post({ action: 'lookupStart', nationalId: '1012345678' });
  R.adminLoad = g.post({ action: 'adminLoad', admin: ADMIN });
  const sup = R.adminLoad.supervisors[0];
  R.detail = g.post({ action: 'regDetail', admin: ADMIN, regId: R.sub1.regId });
  R.checkSup = g.post({ action: 'checkSupervisor', admin: ADMIN, supervisorId: sup.id, code: '4321' });
  R.badSup = g.post({ action: 'checkSupervisor', admin: ADMIN, supervisorId: sup.id, code: '0000' });
  R.approve = g.post({ action: 'approve', admin: ADMIN, regId: R.sub1.regId, supervisorId: sup.id, code: '4321' });
  // صاحب العمل
  const etoken = (g.sheet('التسجيلات').find((r) => r[0] === R.sub2.regId) || [])[28];
  R.empView = g.post({ action: 'employerView', etoken });
  R.empSign = g.post({ action: 'employerSign', etoken, signature: PNG });
  R.changes = g.post({ action: 'requestChanges', admin: ADMIN, regId: R.sub2.regId, note: 'عدّل البريد' });
  R.resubmit = g.post({ action: 'resubmit', token: R.sub2.token, person: person('2012345678', 'غير سعودي', '0502222222'), answers: {}, signature: PNG });
  R.reject = g.post({ action: 'reject', admin: ADMIN, regId: R.sub2.regId, reason: 'غير مناسب' });
  R.import = g.post({ action: 'importVolunteers', admin: ADMIN, rows: [{ name: 'سارة خالد أحمد', nationalId: '1099999999', phone: '0509999999', email: 's@example.com' }, { name: 'x', nationalId: '123' }] });
  R.vols = g.post({ action: 'adminVolunteers', admin: ADMIN });
  R.del = g.post({ action: 'deleteVolunteer', admin: ADMIN, nationalId: '1099999999' });
  R.platform = g.post({ action: 'platformLoad', admin: ADMIN });
  R.resend = g.post({ action: 'resendLinks', nationalId: '1012345678', phone: '0501111111' });
  R.final = g.post({ action: 'doc', token: R.sub1.token, which: 'final' });
  return R;
}
// شكل الرد: المفاتيح وأنواعها (بلا القيم المتغيرة)
function shape(v) {
  if (Array.isArray(v)) return v.length ? [shape(v[0])] : [];
  if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort().forEach((k) => { o[k] = shape(v[k]); }); return o; }
  return typeof v;
}
function sheetCounts(g) { const o = {}; g.state.sheets.forEach((s) => { o[s.name] = Math.max(0, s.getLastRow() - 1); }); return o; }

test('الردود الجديدة تطابق المرحلة الأولى (المفاتيح الأصلية موجودة)', () => {
  const a = makeGas().load(OLD); a.call('setup');
  const b = makeGas().load(NEW); b.call('setup');
  const RA = scenario(a), RB = scenario(b);
  Object.keys(RA).forEach((k) => {
    assert.strictEqual(RB[k].ok, RA[k].ok, `${k}: ok ${RA[k].ok} ≠ ${RB[k].ok} (${RB[k].error || ''})`);
    if (!RA[k].ok) { assert.strictEqual(RB[k].error, RA[k].error, k); return; }
    // كل مفتاح في الرد القديم موجود في الجديد بنفس النوع (الجديد قد يضيف)
    const sa = shape(RA[k]), sb = shape(RB[k]);
    (function cmp(x, y, p) {
      if (x && typeof x === 'object' && !Array.isArray(x)) Object.keys(x).forEach((kk) => { assert.ok(y && kk in y, `${k}: المفتاح ${p}${kk} ناقص`); cmp(x[kk], y[kk], p + kk + '.'); });
      else if (Array.isArray(x) && x.length && Array.isArray(y) && y.length) cmp(x[0], y[0], p + '[].');
      else if (!Array.isArray(x) && typeof x === 'string' && x !== 'undefined') assert.ok(y === x || (x === 'object' && y === 'object'), `${k}: نوع ${p} ${x} ≠ ${y}`);
    })(sa, sb, '');
  });
  assert.strictEqual(RB.approve.status, 'معتمد');
  assert.strictEqual(RB.empSign.ok, true);
});

test('الترقية من بيانات المرحلة الأولى: لا فقد، والرموز تعمل، ونسخة احتياطية قبل الترحيل', () => {
  const g = makeGas().load(OLD); g.call('setup');
  const R = scenario(g);
  // تسجيل إضافي بانتظار الاعتماد
  const pending = g.post({ action: 'submit', programId: 'general', person: person('1055555555', 'سعودي', '0505555555'), answers: { q_interests: ['تقني'], q_prev: 'لا', q_days: ['الاثنين'], q_period: ['صباحية'], q_hours: '2', q_mode: ['عن بعد'] }, signature: PNG });
  const before = sheetCounts(g);
  const oldRegs = JSON.stringify(g.sheet('التسجيلات'));
  // نشر الكود الجديد على نفس الشيت والخصائص والملفات
  const h = makeGas({ state: g.state }).load(NEW);
  const st = h.post({ action: 'status', token: R.sub1.token });
  assert.ok(st.ok, st.error); assert.strictEqual(st.reg.status, 'معتمد');
  const after = sheetCounts(h);
  ['التسجيلات', 'البرامج', 'المتطوعون', 'المشرفون'].forEach((n) => assert.strictEqual(after[n], before[n], n));
  // البيانات القديمة كما هي في أعمدتها الأصلية
  const regsNow = h.sheet('التسجيلات');
  JSON.parse(oldRegs).forEach((row, i) => row.forEach((v, j) => { if (v !== '') assert.strictEqual(regsNow[i][j], v, `صف ${i} عمود ${j}`); }));
  const props = h.state.props;
  assert.ok(props.LAST_BACKUP, 'نسخة احتياطية قبل الترحيل');
  assert.strictEqual(JSON.parse(props.MIGRATION_CHECK).ok, true);
  // الرموز القديمة ما زالت تعمل
  assert.ok(h.post({ action: 'adminLogin', admin: ADMIN }).ok);
  const load = h.post({ action: 'adminLoad', admin: ADMIN });
  assert.ok(load.ok); assert.strictEqual(load.regs.length, before['التسجيلات']);
  const sup = load.supervisors[0];
  const ap = h.post({ action: 'approve', admin: ADMIN, regId: pending.regId, supervisorId: sup.id, code: '4321' });
  assert.ok(ap.ok, ap.error); assert.strictEqual(ap.status, 'معتمد');
  // المعتمدون الثلاثة أُنشئت حساباتهم
  assert.strictEqual(h.sheet('الحسابات').length - 1, 3);
});
