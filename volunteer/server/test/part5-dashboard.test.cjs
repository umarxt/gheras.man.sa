// الجزء الخامس: لوحة الإدارة وحالة المنصة الوطنية (بيانات وهمية)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { host, approvedProject, enroll } = require('./helpers.cjs');
const IN = { lat: 24.8005, lng: 46.6503, acc: 10 };

test('اللوحة: أرقام حية لكل مشروع وللجمعية، والتكلفة لمن يملك صلاحية المال فقط', () => {
  const t = host();
  t.setTime('2027-01-02', '09:00');
  const P = approvedProject(t);
  const a = enroll(t, P, '1010000601'), b = enroll(t, P, '1010000602'), c = enroll(t, P, '1010000603');
  t.setTime('2027-01-03', '23:30');
  P.pm('attManual', { regId: a.regId, date: '2027-01-03', present: true });
  P.pm('attManual', { regId: b.regId, date: '2027-01-03', present: false });
  // الأربعاء: واحد حاضر الآن
  t.setTime('2027-01-06', '14:05');
  t.ok('attIn', Object.assign({ token: c.token }, IN));
  let d = t.admin('dashboard');
  const it = d.items.find((x) => x.id === P.id);
  assert.deepStrictEqual([it.approved, it.presentNow, it.todayExpected, it.hours, it.present, it.absent], [3, 1, 3, 4, 2, 1]);
  assert.strictEqual(it.cost, 4 * 20 + 30);
  assert.strictEqual(d.totals.presentNow, 1);
  assert.strictEqual(d.totals.attendanceRate, 67);
  assert.strictEqual(d.byProgram[0].name, 'لبنات');
  assert.strictEqual(d.cycle.id, '2027-01');
  // مسؤول المنصة: بلا مبالغ
  t.admin('saveStaff', { staff: { name: 'نورة محمد السبيعي', phone: '0553000001', roles: ['platform'] } });
  const pl = t.as(t.login('0553000001'));
  d = pl('dashboard');
  assert.strictEqual(d.money, false);
  assert.strictEqual(d.totals.cost, null);
  assert.strictEqual(d.items.find((x) => x.id === P.id).cost, null);
  // مدير المشروع لا يرى اللوحة
  assert.throws(() => P.pm('dashboard'), /صلاحية/);
});

test('حالة المنصة الوطنية: دُعي ← قبل الدعوة ← أُضيف، للمعتمدين فقط، وتظهر في اللوحة وبيانات التصدير', () => {
  const t = host();
  t.setTime('2027-01-02', '09:00');
  const P = approvedProject(t);
  const a = enroll(t, P, '1010000701'), b = enroll(t, P, '1010000702');
  t.admin('saveStaff', { staff: { name: 'نورة محمد السبيعي', phone: '0553000001', roles: ['platform'] } });
  const pl = t.as(t.login('0553000001'));
  assert.throws(() => pl('platformStatus', { regIds: [a.regId], status: 'غيره' }), /غير معروفة/);
  assert.strictEqual(pl('platformStatus', { regIds: [a.regId, b.regId], status: 'دُعي' }).updated, 2);
  assert.strictEqual(pl('platformStatus', { regIds: [a.regId], status: 'أُضيف' }).updated, 1);
  assert.strictEqual(pl('platformStatus', { regIds: [a.regId], status: 'أُضيف' }).updated, 0, 'لا تغيير');
  const load = pl('platformLoad');
  assert.strictEqual(load.regs.find((r) => r.regId === a.regId).platformStatus, 'أُضيف');
  assert.ok(load.regs.find((r) => r.regId === a.regId).platformUpdated);
  const d = pl('dashboard');
  assert.deepStrictEqual(d.platform, { none: 0, 'دُعي': 1, 'قبل الدعوة': 0, 'أُضيف': 1 });
  assert.throws(() => P.pm('platformStatus', { regIds: [a.regId], status: 'دُعي' }), /صلاحية/);
  assert.ok(t.table('audit').some((x) => x.action === 'حالة المنصة الوطنية'));
});
