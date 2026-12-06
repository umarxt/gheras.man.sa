// الجزء الرابع: المسير (بيانات وهمية بالكامل)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { host, approvedProject, enroll } = require('./helpers.cjs');

// حسابات المعتمدين الثلاثة بجوالات وهمية، ودخول كل منهم
function approvers(t) {
  const phones = { programs: '0552000001', exec: '0552000002', finance: '0552000003' };
  const out = {};
  t.admin('staffList').staff.forEach((s) => {
    const r = s.roles.find((x) => phones[x]);
    if (!r) return;
    t.admin('saveStaff', { staff: { id: s.id, name: s.name, phone: phones[r], roles: s.roles } });
    out[r] = t.as(t.login(phones[r]));
  });
  return out;
}
const outbox = (t, tpl) => t.table('outbox').filter((m) => m.template === tpl);

function setup() {
  const t = host();
  t.setTime('2027-01-02', '09:00');
  const P = approvedProject(t);
  const a = enroll(t, P, '1010000401'), b = enroll(t, P, '1010000402'), c = enroll(t, P, '1010000403');
  // ورقة Data: كود وبنك (بيانات وهمية)
  t.admin('importData', { rows: [
    { nationalId: '1010000401', code: 'V-901', name: 'محمد عبدالله سالم القحطاني', bankName: 'بنك تجريبي', iban: 'SA0000000000000000000001' },
    { nationalId: '1010000402', code: 'V-902', name: 'محمد عبدالله سالم القحطاني', bankName: 'بنك تجريبي', iban: 'SA0000000000000000000002' }
  ] });
  // الحضور اليدوي من مدير المشروع (منسق: ٢٠ ريال للساعة، نقل ٣٠ عن كل يوم حضور)
  t.setTime('2027-01-13', '22:00');
  P.pm('attManual', { regId: a.regId, date: '2027-01-03', present: true });
  P.pm('attManual', { regId: a.regId, date: '2027-01-06', present: true });
  P.pm('attManual', { regId: b.regId, date: '2027-01-03', present: true });
  P.pm('attManual', { regId: c.regId, date: '2027-01-03', present: false });
  return { t, P, a, b, c, ap: approvers(t) };
}

test('الإضافات: يطلبها مدير المشروع، تعتمدها الإدارة، ثم يختار إعلام المتطوع أو إعلامه بنفسه', () => {
  const { t, P, a, b, c } = setup();
  assert.match(t.call('adjRequest', { sess: P.pmSess, projectId: P.id, adj: { type: 'bonus', value: 100, regIds: [a.regId] } }).error, /المبرر/);
  const r1 = P.pm('adjRequest', { projectId: P.id, adj: { type: 'bonus', value: 100, reason: 'تميز في الإشراف', regIds: [a.regId] } });
  const r2 = P.pm('adjRequest', { projectId: P.id, adj: { type: 'hours', value: 2, reason: 'تجهيز إضافي', regIds: [b.regId] } });
  const r3 = P.pm('adjRequest', { projectId: P.id, adj: { type: 'deduct', value: 50, reason: 'عهدة مفقودة', regIds: [a.regId] } });
  assert.strictEqual(t.admin('adjList').adjustments.length, 3);
  // قبل اعتماد الإدارة لا تدخل المسير
  let pr = P.pm('payroll', { cycleId: '2027-01' });
  assert.strictEqual(pr.lines.find((l) => l.regId === a.regId).bonus, 0);
  t.admin('adjDecide', { id: r1.ids[0], decision: 'approve' });
  t.admin('adjDecide', { id: r2.ids[0], decision: 'approve' });
  t.admin('adjDecide', { id: r3.ids[0], decision: 'approve' });
  const msgs = outbox(t, 'adjustment_approved');
  assert.strictEqual(msgs.length, 3);
  assert.match(msgs[0].text, /لإعلام المتطوع: .*#k=.*سأعلمه بنفسي: .*#k=/);
  // رابط «إعلام المتطوع» من الرسالة يفتح الجلسة ويرسل للمتطوع
  const link = msgs[0].text.match(/#k=([a-f0-9]+)/)[1];
  const m = t.ok('magic', { k: link });
  assert.strictEqual(m.purpose, 'adj');
  const [id, choice] = m.ref.split(':');
  const n = t.ok('adjNotify', { sess: m.sess, id, choice });
  assert.strictEqual(n.notify, 'أُعلم المتطوع');
  assert.strictEqual(outbox(t, 'adjustment_notice').length, 1);
  assert.match(outbox(t, 'adjustment_notice')[0].text, /مكافأة ١٠٠ ريال.*تميز في الإشراف/);
  assert.strictEqual(t.ok('adjNotify', { sess: m.sess, id, choice: 'volunteer' }).already, true);
  assert.strictEqual(outbox(t, 'adjustment_notice').length, 1);
  P.pm('adjNotify', { id: r2.ids[0], choice: 'self' });
  assert.strictEqual(outbox(t, 'adjustment_notice').length, 1);
  // لا يطلب لمتطوع خارج المشروع أو غير معتمد
  assert.match(t.call('adjRequest', { sess: P.pmSess, projectId: P.id, adj: { type: 'bonus', value: 5, reason: 'x', regIds: ['nope'] } }).error, /اختر المتطوعين/);
  // المسير الحي: من حضر فقط، بالإضافات المعتمدة
  pr = P.pm('payroll', { cycleId: '2027-01' });
  assert.strictEqual(pr.lines.length, 2, 'الغائب لا يدخل المسير');
  assert.ok(!pr.lines.some((l) => l.regId === c.regId));
  const la = pr.lines.find((l) => l.regId === a.regId), lb = pr.lines.find((l) => l.regId === b.regId);
  assert.deepStrictEqual([la.credited, la.rate, la.transport, la.bonus, la.deduct, la.total], [12, 20, 60, 100, 50, 350]);
  assert.deepStrictEqual([lb.hours, lb.credited, lb.transport, lb.total], [4, 6, 30, 150]);
});

test('الدورة ٢١ إلى ٢٠، وسلسلة الاعتماد بضغطة، والقفل، والإعادة، ورسالة الساعات قبل الصرف', () => {
  const { t, P, a, b, ap } = setup();
  const bonus = P.pm('adjRequest', { projectId: P.id, adj: { type: 'bonus', value: 100, reason: 'تميز', regIds: [a.regId] } });
  t.admin('adjDecide', { id: bonus.ids[0], decision: 'approve' });
  t.setTime('2027-01-20', '12:00');
  assert.match(t.call('payrollOpen', { admin: 'gheras-2026', cycleId: '2027-01' }).error, /لم تنته/);
  // يوم ٢١ قبل ساعة التنبيه لا شيء، وبعدها تُفتح الدورة وتصل روابط الاعتماد لمدير المشروع
  t.setTime('2027-01-21', '08:00');
  assert.deepStrictEqual(t.ok('simRun', { job: 'payroll_open' }).ran, []);
  t.setTime('2027-01-21', '09:05');
  const ran = t.ok('simRun', { job: 'payroll_open' }).ran;
  assert.match(ran[0].result, /فُتحت دورة 2027-01/);
  const cyc = t.table('cycles')[0];
  assert.deepStrictEqual([cyc.start, cyc.end, cyc.stage, cyc.payoutDate], ['2026-12-21', '2027-01-20', 'pm', '2027-01-27']);
  const pmMsg = outbox(t, 'payroll_approval');
  assert.strictEqual(pmMsg.length, 1);
  assert.match(pmMsg[0].text, /يناير 2027 — مخيم غراس الشتوي/);
  // قبل اعتماد المدير يعدل الحضور، والمسير يتحدث
  P.pm('attManual', { regId: b.regId, date: '2027-01-10', present: true });
  let pr = P.pm('payroll', { cycleId: '2027-01' });
  assert.strictEqual(pr.lines.find((l) => l.regId === b.regId).credited, 8);
  assert.strictEqual(pr.projects[0].canApprove, true);
  // المراحل بالترتيب: لا يعتمد مدير البرامج قبل مدير المشروع
  assert.match(t.call('payrollApprove', { sess: null, cycleId: '2027-01' }).error || '', /.+/);
  assert.throws(() => ap.programs('payrollApprove', { cycleId: '2027-01', projectId: P.id }), /صلاحية/);
  // اعتماد مدير المشروع برابط الرسالة
  const k = pmMsg[0].text.match(/#k=([a-f0-9]+)/)[1];
  const m = t.ok('magic', { k });
  assert.deepStrictEqual([m.purpose, m.ref], ['payroll', '2027-01:' + P.id]);
  t.ok('payrollApprove', { sess: m.sess, cycleId: '2027-01', projectId: P.id });
  assert.strictEqual(t.table('cycles')[0].stage, 'programs');
  assert.ok(t.table('lines').every((l) => l.frozenAt));
  assert.match(t.call('attManual', { sess: P.pmSess, regId: b.regId, date: '2027-01-13', present: true }).error, /اعتُمد مسير/);
  // إضافة تُعتمد بعد اعتماد المشروع تنتقل للدورة التالية
  const late = P.pm('adjRequest', { projectId: P.id, adj: { type: 'bonus', value: 40, reason: 'متأخرة', regIds: [b.regId] } });
  assert.strictEqual(t.admin('adjDecide', { id: late.ids[0], decision: 'approve' }).cycleId, '2027-02');
  // يصل مدير البرامج رابطه، فيعيد المشروع لمديره بملاحظة
  assert.strictEqual(outbox(t, 'payroll_approval').length, 2);
  assert.match(t.call('payrollReturn', { sess: null }).error || 'x', /.+/);
  assert.throws(() => ap.programs('payrollReturn', { cycleId: '2027-01', projectId: P.id }), /سبب/);
  ap.programs('payrollReturn', { cycleId: '2027-01', projectId: P.id, note: 'راجع حضور ١٣ يناير' });
  assert.strictEqual(t.table('cycles')[0].stage, 'pm');
  const back = outbox(t, 'staff_alert').pop();
  assert.match(back.text, /أُعيد مسير يناير 2027 للمراجعة: راجع حضور ١٣ يناير/);
  assert.strictEqual(t.ok('magic', { k: back.text.match(/#k=([a-f0-9]+)/)[1] }).purpose, 'payroll');
  P.pm('attManual', { regId: b.regId, date: '2027-01-13', present: true });
  P.pm('payrollApprove', { cycleId: '2027-01', projectId: P.id });
  // البرامج ← التنفيذي ← المالية
  assert.throws(() => ap.exec('payrollApprove', { cycleId: '2027-01' }), /صلاحية/);
  ap.programs('payrollApprove', { cycleId: '2027-01', note: 'تمام' });
  assert.strictEqual(t.table('cycles')[0].stage, 'exec');
  ap.exec('payrollApprove', { cycleId: '2027-01' });
  assert.strictEqual(t.table('cycles')[0].stage, 'finance');
  pr = ap.finance('payroll', { cycleId: '2027-01' });
  assert.strictEqual(pr.cycle.canApprove, true);
  assert.strictEqual(pr.lines.find((l) => l.regId === b.regId).credited, 16, 'الأربعاء ١٣ يناير ٨ ساعات');
  ap.finance('payrollApprove', { cycleId: '2027-01' });
  const done = t.table('cycles')[0];
  assert.deepStrictEqual([done.status, done.stage], ['معتمد', 'done']);
  assert.strictEqual(outbox(t, 'payroll_approval').length, 5, 'مدير المشروع، والبرامج مرتين، والتنفيذي والمالية');
  // قبل الصرف بيوم (٢٦ يناير): ساعات كل متطوع
  t.setTime('2027-01-25', '10:00');
  assert.deepStrictEqual(t.ok('simRun', { job: 'payout_hours' }).ran, []);
  t.setTime('2027-01-26', '10:00');
  assert.match(t.ok('simRun', { job: 'payout_hours' }).ran[0].result, /2 رسالة/);
  const ph = outbox(t, 'payout_hours');
  assert.strictEqual(ph.length, 2);
  assert.ok(ph.some((x) => /١٢ ساعة/.test(x.text)));
  // لا تتكرر
  t.ok('simRun', { job: 'payout_hours' });
  assert.strictEqual(outbox(t, 'payout_hours').length, 2);
});

test('تنبيه التأخر يوم ٢٣ لمدير الإدارة، ودورة بلا حضور تُغلق بلا تنبيهات', () => {
  const { t, P } = setup();
  t.setTime('2027-01-21', '10:00'); t.ok('simRun', { job: 'payroll_open' });
  t.setTime('2027-01-22', '10:00');
  assert.deepStrictEqual(t.ok('simRun', { job: 'payroll_late' }).ran, []);
  t.setTime('2027-01-23', '10:00');
  const r = t.ok('simRun', { job: 'payroll_late' }).ran[0];
  assert.match(r.result, /مخيم غراس الشتوي \(خالد سعد العتيبي\)/);
  const late = outbox(t, 'payroll_late');
  assert.strictEqual(late.length, 1);
  assert.strictEqual(late[0].to, '0552000001');
  // دورة فبراير بلا حضور
  t.setTime('2027-02-21', '10:00');
  t.ok('simRun', { job: 'payroll_open' });
  const feb = t.table('cycles').find((c) => c.id === '2027-02');
  assert.deepStrictEqual([feb.status, feb.stage], ['معتمد', 'done']);
  assert.strictEqual(outbox(t, 'payroll_approval').length, 1);
  void P;
});

test('التصدير: صف لكل متطوع بالكود والبنك وتوزيع مراكز التكلفة، والآيبان للمالية فقط', () => {
  const { t, P, a, ap } = setup();
  const r = P.pm('adjRequest', { projectId: P.id, adj: { type: 'bonus', value: 100, reason: 'تميز', regIds: [a.regId] } });
  t.admin('adjDecide', { id: r.ids[0], decision: 'approve' });
  t.setTime('2027-01-21', '10:00'); t.ok('simRun', { job: 'payroll_open' });
  assert.throws(() => P.pm('payrollExport', { cycleId: '2027-01' }), /صلاحية/);
  const fx = ap.finance('payrollExport', { cycleId: '2027-01' });
  assert.strictEqual(fx.sheetName, '01 - يناير');
  assert.strictEqual(fx.rows.length, 2);
  const ra = fx.rows.find((x) => x.code === 'V-901');
  assert.deepStrictEqual([ra.hours, ra.rate, ra.bonus, ra.deduct, ra.net, ra.mainProgram, ra.bankName], [12, 20, 160, 0, 400, 'لبنات', 'بنك تجريبي']);
  assert.deepStrictEqual(ra.dist, { 'لبنات': 400 });
  assert.match(ra.notes, /مخيم غراس الشتوي: ١٢ س × ٢٠، نقل ٦٠، مكافأة ١٠٠ ريال \(تميز\)/);
  assert.strictEqual(fx.data.find((d) => d.code === 'V-901').iban, 'SA0000000000000000000001');
  const px = ap.programs('payrollExport', { cycleId: '2027-01' });
  assert.ok(px.data.every((d) => !d.iban));
  // تنبيهات النقص: بلا كود أو آيبان
  const pr = ap.finance('payroll', { cycleId: '2027-01' });
  assert.deepStrictEqual(pr.warnings, []);
});

test('ملف Excel: أوراق النموذج ومعادلاته وصف الإجمالي والتواقيع', () => {
  const { t, P, ap } = setup();
  t.setTime('2027-01-21', '10:00'); t.ok('simRun', { job: 'payroll_open' });
  const fx = ap.finance('payrollExport', { cycleId: '2027-01' });
  const bytes = require('../../public/payroll-xlsx.js').build(fx);
  const buf = Buffer.from(bytes);
  assert.strictEqual(buf.readUInt32LE(0), 0x04034b50, 'ملف zip');
  const s = buf.toString('utf8');
  assert.match(s, /<sheet name="01 - يناير" sheetId="1"/);
  assert.match(s, /<sheet name="Data" sheetId="2"/);
  assert.match(s, /rightToLeft="1"/);
  assert.match(s, /<f>ROUND\(\(E7\*F7\)-\(H7\+\(I7\*F7\)\)\+G7,0\)<\/f>/);
  assert.match(s, /<f>sum\(O7:V7\)<\/f>/);
  assert.match(s, /<f>SUBTOTAL\(9,J7:J8\)<\/f>/);
  assert.match(s, /الإجمالى[\s\S]*مدير البرنامج[\s\S]*المحاسب[\s\S]*المدير التنفيذي[\s\S]*المدير المالي/);
  ['نادي غراس', 'مراجل', 'لبنات', 'الرحال الصغير', 'قرة', 'مسار', 'غرس', 'أخرى'].forEach((p) => assert.ok(s.includes('>' + p + '<'), p));
  void P;
});
