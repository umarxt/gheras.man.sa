// الجزء الثالث: الحضور
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { host, approvedProject, enroll } = require('./helpers.cjs');

const IN = { lat: 24.8005, lng: 46.6503, acc: 10 };   // داخل النطاق (~٦٠ م)
const OUT = { lat: 24.81, lng: 46.66, acc: 10 };       // خارجه (~١.٤ كم)

test('التحضير الذاتي: داخل النطاق فقط، ومن ٢٠ دقيقة قبل الموعد إلى ١٠ بعده، والساعات من الموعد المجدول', () => {
  const t = host();
  t.setTime('2027-01-02', '09:00');
  const P = approvedProject(t);
  const s = enroll(t, P, '1010000101');
  // الأحد ٣ يناير ١٦:٠٠ لمدة ٤ ساعات
  t.setTime('2027-01-03', '15:30');
  assert.match(t.call('attIn', Object.assign({ token: s.token }, IN)).error, /يفتح الساعة/);
  t.setTime('2027-01-03', '15:41');
  assert.match(t.call('attIn', Object.assign({ token: s.token }, OUT)).error, /خارج نطاق الحضور/);
  assert.match(t.call('attIn', { token: s.token }).error, /الموقع/);
  assert.match(t.call('attIn', Object.assign({ token: s.token }, IN, { acc: 900 })).error, /دقة الموقع/);
  t.ok('attIn', Object.assign({ token: s.token }, IN));
  assert.match(t.call('attIn', Object.assign({ token: s.token }, IN)).error, /من قبل/);
  let st = t.ok('status', { token: s.token });
  assert.strictEqual(st.today[0].row.status, 'حاضر الآن');
  assert.strictEqual(st.today[0].can, 'out');
  // يخرج بعد نهاية الدوام بخمس دقائق: تحسب ٤ ساعات من الموعد (لا من وقت الوصول المبكر)
  t.setTime('2027-01-03', '20:05');
  const out = t.ok('attOut', Object.assign({ token: s.token }, IN));
  assert.strictEqual(out.status, 'مكتمل'); assert.strictEqual(out.hours, 4);
  st = t.ok('status', { token: s.token });
  assert.strictEqual(st.hours.credited, 4);
  assert.strictEqual(st.certificate, true);
  // بعد انتهاء مهلة التحضير
  const s2 = enroll(t, P, '1010000102');
  t.setTime('2027-01-06', '14:11');
  assert.match(t.call('attIn', Object.assign({ token: s2.token }, IN)).error, /انتهت مهلة التحضير/);
  // متأخر خمس دقائق ضمن المهلة: تحسب من بداية الموعد، والخروج المبكر ينقص الساعات بربع الساعة
  const s3 = enroll(t, P, '1010000103');
  t.setTime('2027-01-06', '14:05');
  t.ok('attIn', Object.assign({ token: s3.token }, IN));
  t.setTime('2027-01-06', '19:50');
  const early = t.ok('attOut', Object.assign({ token: s3.token }, IN));
  assert.strictEqual(early.hours, 5.75);
  assert.match(t.table('attendance').find((a) => a.regId === s3.regId).note, /قبل نهاية الدوام/);
});

test('تنبيه الخروج ومهلته، وتأكيد منتصف الدوام، ومراجعة المدير', () => {
  const t = host();
  t.setTime('2027-01-02', '09:00');
  const P = approvedProject(t);
  P.pm('projectSave', { project: { id: P.id, midCheck: true } });
  const a = enroll(t, P, '1010000201'), b = enroll(t, P, '1010000202');
  t.setTime('2027-01-03', '15:55');
  t.ok('attIn', Object.assign({ token: a.token }, IN)); t.ok('attIn', Object.assign({ token: b.token }, IN));
  // منتصف الدوام ١٨:٠٠
  t.setTime('2027-01-03', '18:02'); t.ok('simRun', { job: 'attendance_tick' });
  assert.strictEqual(t.table('outbox').filter((m) => m.template === 'mid_check').length, 2);
  assert.strictEqual(t.ok('status', { token: a.token }).today[0].can, 'mid');
  t.ok('attMid', Object.assign({ token: a.token }, IN));
  t.setTime('2027-01-03', '18:20');
  assert.match(t.call('attMid', Object.assign({ token: b.token }, IN)).error, /غير متاح/);
  // نهاية الدوام ٢٠:٠٠: تنبيه الخروج مرة واحدة
  t.setTime('2027-01-03', '20:01'); t.ok('simRun', { job: 'attendance_tick' }); t.ok('simRun', { job: 'attendance_tick' });
  assert.strictEqual(t.table('outbox').filter((m) => m.template === 'checkout_reminder').length, 2);
  assert.strictEqual(t.ok('attOut', Object.assign({ token: a.token }, IN)).hours, 4);
  // ب لم يؤكد المنتصف: خروجه يحتاج تأكيد المدير
  assert.strictEqual(t.ok('attOut', Object.assign({ token: b.token }, IN)).status, 'بانتظار تأكيد المدير');
  // ج لم يسجل الخروج خلال المهلة
  const c = enroll(t, P, '1010000203');
  t.setTime('2027-01-06', '13:50'); t.ok('attIn', Object.assign({ token: c.token }, IN));
  t.setTime('2027-01-06', '22:11'); t.ok('simRun', { job: 'attendance_tick' });
  assert.match(t.call('attOut', Object.assign({ token: c.token }, IN)).error, /انتهت مهلة/);
  const row = t.table('attendance').find((x) => x.regId === c.regId);
  assert.strictEqual(row.status, 'بانتظار تأكيد المدير'); assert.match(row.note, /لم يسجل الخروج/);
  assert.ok(t.table('outbox').some((m) => m.to === '0551111111' && /بانتظار تأكيدك/.test(m.text)));
  // المدير يؤكد يدويا بملاحظة
  const sheet = P.pm('attSheet', { projectId: P.id, date: '2027-01-06' });
  assert.strictEqual(sheet.rows.length, 3);
  assert.strictEqual(sheet.rows.find((x) => x.regId === c.regId).session.row.status, 'بانتظار تأكيد المدير');
  assert.match(t.call('attManual', { sess: P.pmSess, regId: c.regId, date: '2027-01-06', present: true }).error, /سبب/);
  assert.strictEqual(P.pm('attManual', { regId: c.regId, date: '2027-01-06', present: true, note: 'نسي تسجيل الخروج، تأكدت بنفسي' }).hours, 8);
});

test('التحضير اليدوي والغياب التلقائي والتقرير الأسبوعي', () => {
  const t = host();
  t.setTime('2027-01-02', '09:00');
  const P = approvedProject(t);
  const a = enroll(t, P, '1010000301'), b = enroll(t, P, '1010000302');
  t.setTime('2027-01-03', '12:00');
  assert.match(t.call('attManual', { sess: P.pmSess, regId: a.regId, date: '2027-01-06', present: true }).error, /لم يأت/);
  assert.match(t.call('attManual', { sess: P.pmSess, regId: a.regId, date: '2027-01-02', present: true }).error, /لا يوجد موعد/);
  t.setTime('2027-01-03', '23:10');
  // حضور جزئي يدوي: من ١٧:٠٠ إلى ٢١:٠٠ → ٣ ساعات داخل الموعد
  assert.strictEqual(P.pm('attManual', { regId: a.regId, date: '2027-01-03', present: true, from: '17:00', to: '21:00' }).hours, 3);
  t.ok('simRun', { job: 'attendance_absent' });
  const rb = t.table('attendance').filter((x) => x.regId === b.regId);
  assert.strictEqual(rb.length, 1); assert.strictEqual(rb[0].status, 'غائب');
  t.ok('simRun', { job: 'attendance_absent' });
  assert.strictEqual(t.table('attendance').length, 2, 'لا يتكرر الغياب');
  // الخميس ٧ يناير ٢٠:٠٠: التقرير الأسبوعي
  t.setTime('2027-01-07', '20:30'); t.ok('simRun', { job: 'weekly_report' });
  const w = t.table('outbox').filter((m) => m.template === 'weekly_report');
  assert.strictEqual(w.length, 2);
  assert.ok(w.some((m) => /حضرت يوما واحدا/.test(m.text) && /٣ ساعة/.test(m.text)));
  // صلاحيات: مدير مشروع آخر لا يحضّر
  t.admin('saveStaff', { staff: { name: 'فهد ناصر الشهري', phone: '0554444444', roles: ['pm'] } });
  assert.strictEqual(t.call('attManual', { sess: t.login('0554444444'), regId: a.regId, date: '2027-01-03', present: false }).ok, false);
  // سجل المتطوعين يعرض الساعات المحتسبة
  assert.strictEqual(t.admin('adminVolunteers').credited['1010000301'], 3);
});

test('سقف غراس الشهري لكل متطوع في كل مشاريعه (دورة ٢١ إلى ٢٠)', () => {
  const t = host();
  t.setTime('2027-01-02', '09:00');
  t.admin('saveSettings', { phase2: { monthlyCap: 10 } });
  const P = approvedProject(t);
  const a = enroll(t, P, '1010000401');
  t.setTime('2027-01-06', '23:00');
  assert.strictEqual(P.pm('attManual', { regId: a.regId, date: '2027-01-03', present: true }).hours, 4);
  const r = P.pm('attManual', { regId: a.regId, date: '2027-01-06', present: true });
  assert.strictEqual(r.hours, 6, 'قُصّت إلى المتبقي من السقف');
  assert.match(t.table('attendance').find((x) => x.date === '2027-01-06').note, /سقف غراس/);
  const sh = P.pm('attSheet', { projectId: P.id, date: '2027-01-06' });
  assert.deepStrictEqual(sh.cycle, { id: '2027-01', start: '2026-12-21', end: '2027-01-20' });
  assert.deepStrictEqual(P.pm('attSheet', { projectId: P.id, date: '2027-01-21' }).cycle, { id: '2027-02', start: '2027-01-21', end: '2027-02-20' });
});
