// الجزء الأول: بوابة مدير المشروع
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { host, person } = require('./helpers.cjs');

function setupPm(t) {
  // متطوع في سجل المنصة يصير مدير مشروع
  t.admin('importVolunteers', { rows: [person('1011111111', { name: 'خالد سعد محمد العتيبي', phone: '0551111111' }), person('1022222222', { name: 'نورة فهد علي الدوسري', phone: '0552222222', gender: 'أنثى' })] });
}
const PROJECT = {
  name: 'مخيم غراس الشتوي', desc: 'مخيم للأطفال', location: 'الرياض — حي النرجس', startDate: '2027-01-03', endDate: '2027-01-14',
  gherasProgram: 'لبنات', size: 'كبرى', gender: 'الكل',
  schedule: [{ day: 0, from: '16:00', hours: 4 }, { day: 1, from: '16:00', hours: 4 }, { day: 2, from: '16:00', hours: 4 }, { day: 3, from: '14:00', hours: 8 }],
  platform: { mainField: 'التعليم والتدريب', subField: 'تعليم الأطفال', level: 'عام', participation: 'جماعي' },
  roles: [
    { title: 'ميسّر', count: 4, hours: '', tasks: 'تيسير الأنشطة', transport: 30, meal: 20, costBasis: 'day', childContact: true },
    { title: 'منسق لوجستي', count: 2, hours: 40, tasks: 'التجهيزات', transport: 30, meal: 0, costBasis: 'day', childContact: false }
  ],
  geo: { lat: 24.8, lng: 46.65, radius: 200, label: 'مدرسة النرجس' }
};

test('الإدارة تعيّن مدير المشروع، وهو ينشئ المشروع ويختار نائبه ويطلب التنفيذ، والإدارة تعمّد', () => {
  const t = host();
  setupPm(t);
  // الإدارة تبحث في أسماء المنصة وتنشئ مشروعا وتعيّن مديره
  const people = t.admin('peopleSearch', { q: 'خالد' }).people;
  assert.strictEqual(people.length, 1);
  const created = t.admin('projectSave', { project: { name: 'مشروع مبدئي' } });
  t.admin('projectSetManager', { id: created.id, pick: { nationalId: people[0].nationalId } });
  // مدير المشروع يدخل برمز التحقق
  const pm = t.as(t.login('0551111111'));
  const mine = pm('projects').projects;
  assert.strictEqual(mine.length, 1); assert.strictEqual(mine[0].mine, 'manager');
  // يكمل بيانات المشروع
  pm('projectSave', { project: Object.assign({ id: created.id }, PROJECT) });
  const g = pm('projectGet', { id: created.id });
  assert.strictEqual(g.roles.length, 2);
  // ٣ يناير ٢٠٢٧ أحد: أسبوعان × (أحد، اثنين، ثلاثاء ٤ ساعات + أربعاء ٨)
  assert.strictEqual(g.totals.sessions, 8);
  assert.strictEqual(g.totals.hours, 40);
  assert.strictEqual(g.project.days.join('،'), 'الأحد،الاثنين،الثلاثاء،الأربعاء');
  assert.strictEqual(g.project.timeFrom, '14:00'); assert.strictEqual(g.project.timeTo, '22:00');
  assert.strictEqual(g.roles[0].hours, g.totals.hours, 'ساعات الدور الافتراضية = ساعات البرنامج');
  assert.strictEqual(g.project.seats, '6');
  assert.match(g.scheduleText, /الأحد إلى الثلاثاء ٤ ساعات/);
  assert.match(g.scheduleText, /والأربعاء ٨ ساعات/);
  // يختار نائبه من أسماء المنصة
  const dep = pm('peopleSearch', { q: 'نورة' }).people[0];
  pm('projectSetDeputy', { id: created.id, pick: { nationalId: dep.nationalId } });
  const depSess = t.login('0552222222');
  const deputy = t.as(depSess);
  assert.strictEqual(deputy('projects').projects[0].mine, 'deputy');
  // النائب لا يعدّل المشروع
  const r = t.call('projectSave', { sess: depSess, project: { id: created.id, name: 'x' } });
  assert.strictEqual(r.ok, false);
  // لا يظهر للمتطوعين قبل التعميد
  assert.ok(!t.call('config').programs.some((p) => p.id === created.id));
  // طلب التنفيذ ثم الإعادة ثم التعميد
  pm('projectSubmit', { id: created.id });
  assert.strictEqual(t.call('projectSave', { sess: t.login('0551111111'), project: Object.assign({ id: created.id }, PROJECT) }).ok, false, 'لا يعدّل وهو بانتظار التعميد');
  t.admin('projectDecide', { id: created.id, decision: 'return', note: 'وضّح مهام المنسق' });
  assert.strictEqual(pm('projectGet', { id: created.id }).project.returnNote, 'وضّح مهام المنسق');
  pm('projectSave', { project: Object.assign({ id: created.id }, PROJECT, { roles: PROJECT.roles.map((x, i) => Object.assign({}, x, { id: g.roles[i].id })) }) });
  pm('projectSubmit', { id: created.id });
  const d = t.admin('projectDecide', { id: created.id, decision: 'approve' });
  assert.strictEqual(d.projStatus, 'معمّد');
  assert.match(d.inviteLink, /index\.html#j=[a-f0-9]{12}$/);
  assert.ok(pm('projectGet', { id: created.id }).project.inviteLink);
  // تنبيهات مدير المشروع والنائب وصلت (محاكاة في سجل الرسائل)
  const out = t.table('outbox');
  assert.ok(out.some((m) => m.to === '0551111111' && /عُمّد/.test(m.text)));
  assert.ok(out.some((m) => m.to === '0552222222' && /عُمّد/.test(m.text)));
  // السجل
  assert.ok(t.table('audit').some((a) => a.action === 'تعميد مشروع'));
});

test('مدير المشروع ينسخ مشروعا سابقا بأدواره، ولا يرى مشاريع غيره', () => {
  const t = host();
  setupPm(t);
  t.admin('saveStaff', { staff: { name: 'سعد علي الحربي', phone: '0553333333', roles: ['pm'] } });
  const pm = t.as(t.login('0553333333'));
  const a = pm('projectSave', { project: PROJECT });
  const c = pm('projectClone', { id: a.id });
  const g = pm('projectGet', { id: c.id });
  assert.strictEqual(g.project.projStatus, 'مسودة');
  assert.strictEqual(g.project.clonedFrom, a.id);
  assert.strictEqual(g.roles.length, 2);
  assert.strictEqual(g.project.startDate, '');
  assert.strictEqual(pm('projects').projects.length, 2);
  // مدير آخر لا يرى ولا ينسخ
  t.admin('saveStaff', { staff: { name: 'فهد ناصر الشهري', phone: '0554444444', roles: ['pm'] } });
  const other = t.as(t.login('0554444444'));
  assert.strictEqual(other('projects').projects.length, 0);
  assert.strictEqual(t.call('projectGet', { sess: t.login('0554444444'), id: a.id }).ok, false);
  assert.strictEqual(t.call('projectClone', { sess: t.login('0554444444'), id: a.id }).ok, false);
  // طلب التنفيذ بلا بيانات كاملة يرفض بقائمة الناقص
  const empty = pm('projectSave', { project: { name: 'فارغ' } });
  const r = t.call('projectSubmit', { sess: t.login('0553333333'), id: empty.id });
  assert.strictEqual(r.ok, false); assert.match(r.error, /الوصف.*دور واحد/);
});

test('ساعات الأيام: التحقق والنص', () => {
  const t = host();
  t.admin('saveStaff', { staff: { name: 'سعد علي الحربي', phone: '0553333333', roles: ['pm'] } });
  const sess = t.login('0553333333');
  const bad = t.call('projectSave', { sess, project: { name: 'x', schedule: [{ day: 0, from: '22:00', hours: 4 }] } });
  assert.strictEqual(bad.ok, false); assert.match(bad.error, /منتصف الليل/);
  const r = t.call('projectSave', { sess, project: { name: 'x', roles: [{ title: 'دور', count: 0 }] } });
  assert.strictEqual(r.ok, false); assert.match(r.error, /عدد/);
});
