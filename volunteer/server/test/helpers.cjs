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

// مشروع معمّد بدورين (أحدهما مع الأطفال) ومشرف وختم للاعتماد
function approvedProject(t, extra) {
  t.admin('saveStaff', { staff: { name: 'خالد سعد العتيبي', phone: '0551111111', roles: ['pm'] } });
  const pmSess = t.login('0551111111');
  const pm = t.as(pmSess);
  const pr = pm('projectSave', { project: Object.assign({
    name: 'مخيم غراس الشتوي', desc: 'مخيم', location: 'الرياض', startDate: '2027-01-03', endDate: '2027-01-14', gherasProgram: 'لبنات', size: 'كبرى',
    schedule: [{ day: 0, from: '16:00', hours: 4 }, { day: 3, from: '14:00', hours: 8 }],
    platform: { mainField: 'تعليمي', subField: 'تعليم الأطفال' },
    roles: [{ title: 'ميسّر', count: 2, tasks: 'تيسير الأنشطة', transport: 30, meal: 20, hourRate: 25, childContact: true },
      { title: 'منسق', count: 3, tasks: 'تجهيزات', transport: 30, hourRate: 20, childContact: false }],
    geo: { lat: 24.8, lng: 46.65, radius: 150, label: 'مدرسة النرجس' }
  }, extra || {}) });
  pm('projectSubmit', { id: pr.id });
  const code = t.admin('projectDecide', { id: pr.id, decision: 'approve' }).inviteLink.split('#j=')[1];
  t.admin('saveSupervisor', { supervisor: { name: 'مشرف أول', title: 'مدير البرامج', code: '4321', signature: PNG } });
  t.admin('saveSettings', { stamp: PNG });
  const sup = t.admin('adminLoad').supervisors[0];
  return { id: pr.id, code, pm, pmSess, sup };
}
// تسجيل متطوع في الدور (بلا تعامل مع الأطفال افتراضيا) حتى الاعتماد
function enroll(t, P, nid, roleIdx, extra) {
  const info = t.ok('joinInfo', { code: P.code });
  const s = t.ok('submit', { programId: P.id, person: person(nid, extra), answers: {}, signature: PNG, inviteCode: P.code, roleId: info.roles[roleIdx == null ? 1 : roleIdx].id });
  P.pm('pmAssign', { regId: s.regId }); P.pm('pmSend', { projectId: P.id, regIds: [s.regId] });
  t.admin('approve', { regId: s.regId, supervisorId: P.sup.id, code: '4321' });
  return s;
}


module.exports = { core, host, person, ADMIN, PNG, approvedProject, enroll };
