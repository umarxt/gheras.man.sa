// أدوات مشتركة لاختبارات المرحلة الثانية على محوّل الذاكرة (بيئة اختبار)
'use strict';
const crypto = require('node:crypto');
const core = require('../dist/node.cjs');

const ADMIN = 'gheras-2026';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function host(opts) {
  const h = core.createMemoryHost(Object.assign({ crypto, env: 'test', log: false }, opts || {}));
  h.run((function* () { yield* core.beginRequest(); yield* core.setupData(); })());
  const call = (action, d) => h.request(Object.assign({ action }, d || {}));
  const ok = (action, d) => { const r = call(action, d); if (!r.ok) throw new Error(action + ': ' + r.error); return r; };
  const admin = (action, d) => ok(action, Object.assign({ admin: ADMIN }, d || {}));
  // دخول حساب بالجوال: الرمز يظهر في بيئة الاختبار
  const login = (phone) => { const s = ok('otpStart', { login: phone }); return ok('otpVerify', { login: phone, code: s.testCode }).sess; };
  const as = (sess) => (action, d) => ok(action, Object.assign({ sess }, d || {}));
  const setTime = (date, time) => ok('simSet', { date, time, frozen: true });
  return { h, call, ok, admin, login, as, setTime, table: (t) => h.state().tables[t] || [] };
}
const person = (id, extra) => Object.assign({ name: 'محمد عبدالله سالم القحطاني', nationalId: id, nationality: 'سعودي', nationalityName: '', gender: 'ذكر',
  birthDate: '1995-05-01', phone: '05' + id.slice(-8), email: 'v' + id + '@example.com', city: 'الرياض', district: 'السويدي', qualification: 'بكالوريوس',
  major: 'تربية', employer: '', jobTitle: '' }, extra || {});

module.exports = { core, host, person, ADMIN, PNG };
