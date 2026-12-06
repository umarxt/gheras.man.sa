// البيانات التجريبية: حساب لكل صلاحية، ومشروعان معمّدان، وثلاثة متطوعين معتمدين، ومرة واحدة فقط
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { host } = require('./helpers.cjs');

test('البيانات التجريبية تجهز بيئة الاختبار للمراجعة', () => {
  const t = host();
  t.setTime('2027-01-03', '09:00');
  const r = t.ok('simSeed', {});
  assert.equal(r.accounts.length, 6);
  assert.deepEqual(r.accounts.map((a) => a.role), ['pm', 'deputy', 'programs', 'exec', 'finance', 'platform']);
  assert.ok(r.accounts.every((a) => /^0550000\d{3}$/.test(a.phone) && a.name));
  assert.equal(r.projects.length, 2);
  assert.equal(r.volunteers.length, 3);
  // كل حساب يدخل برمز التحقق
  r.accounts.forEach((a) => assert.ok(t.login(a.phone)));
  const regs = t.table('regs').filter((x) => x.status === 'معتمد');
  assert.equal(regs.length, 3);
  assert.equal(t.table('payees').length, 4);
  assert.ok(t.table('payees').every((p) => /^SA0{20}\d\d$/.test(p.iban)));
  // المشروع الأول فيه تأكيد منتصف الدوام والثاني بلا تأكيد
  const progs = t.table('programs').filter((x) => x.kind === 'project');
  assert.deepEqual(progs.map((x) => x.midCheck).sort(), ['لا', 'نعم']);
  // مرة واحدة فقط
  const again = t.ok('simSeed', {});
  assert.equal(again.already, true);
  assert.equal(t.table('regs').length, 3);
  // ورقة Data: إدخال الهوية يجلب البيانات والكود
  assert.equal(r.dataOnly.code, 'V-103');
});

test('البيانات التجريبية مرفوضة في الإنتاج', () => {
  const t = host({ env: 'prod' });
  assert.match(t.call('simSeed', {}).error, /الاختبار/);
});
