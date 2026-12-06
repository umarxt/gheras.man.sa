/* بيانات تجريبية لبيئة الاختبار فقط (كلها وهمية: أسماء أمثلة، جوالات 055…، آيبانات SA000…).
 * تنشئ حسابا لكل صلاحية، ومشرفا بختم، وصفوفا في ورقة Data، ومشروعين معمّدين:
 *   - الأول بدورين (أحدهما مع الأطفال) وساعات أيام مختلفة وتأكيد منتصف الدوام، وفيه متطوعان معتمدان
 *   - الثاني بلا تأكيد منتصف الدوام، وفيه متطوع معتمد
 * تُشغَّل من لوحة المحاكاة (simSeed) أو seedTest() في Apps Script، ومرة واحدة فقط. */

const SEED_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SEED_STAFF = [
  ['pm', 'خالد سعد العتيبي', '0550000001'],
  ['deputy', 'نورة محمد السبيعي', '0550000002'],
  ['programs', '', '0550000003'],
  ['exec', '', '0550000004'],
  ['finance', '', '0550000005'],
  ['platform', 'ريم عبدالعزيز الحربي', '0550000006']
];
// ورقة Data: الأول والثاني يُسجَّلان في المشروع، والثالث موجود في الورقة فقط لتجربة التعبئة التلقائية
const SEED_DATA = [
  ['1010000101', 'V-101', 'عبدالله سعد محمد الدوسري', '0550001101'],
  ['1010000102', 'V-102', 'فيصل ناصر علي الشمري', '0550001102'],
  ['1010000103', 'V-103', 'سلمان فهد عبدالرحمن المطيري', '0550001103'],
  ['1010000104', 'V-104', 'ماجد خالد سعد الحربي', '0550001104']
];

function* seedCall(action, p, who) {
  const def = ROUTES[action];
  if (!def) throw new Error('عملية غير معروفة: ' + action);
  p.who = who;
  return (yield* def[0](p)) || {};
}
function* seedWho(phone) {
  const st = (yield DB.all('staff')).filter(function (s) { return s.phone === phone; })[0];
  return { kind: 'staff', id: st.id, name: st.name, roles: staffRoles(st), phone: st.phone, email: st.email, nationalId: st.nationalId };
}

function* seedTestData(wipe) {
  if (!isTest()) fail('هذه العملية في بيئة الاختبار فقط');
  const done = yield KV.get('SEEDED');
  if (done && !wipe) return { already: true, seeded: J(done, {}) };
  const AD = { kind: 'code', id: 'admin', name: 'الإدارة', roles: ['admin'] };

  // ١) الحسابات: المعتمدون الثلاثة موجودون بأسمائهم، فنضع لهم جوالات وهمية فقط
  const staff = yield DB.all('staff');
  const accounts = [];
  for (let i = 0; i < SEED_STAFF.length; i++) {
    const role = SEED_STAFF[i][0], phone = SEED_STAFF[i][2];
    let st = staff.filter(function (s) { return s.phone === phone; })[0] || null;
    if (!st && !SEED_STAFF[i][1]) st = staff.filter(function (s) { return staffRoles(s).indexOf(role) >= 0; })[0] || null;
    if (st) yield* seedCall('saveStaff', { staff: { id: st.id, name: st.name, phone: phone, roles: staffRoles(st) } }, AD);
    else yield* seedCall('saveStaff', { staff: { name: SEED_STAFF[i][1], phone: phone, roles: [role] } }, AD);
    const who = yield* seedWho(phone);
    accounts.push({ role: role, name: who.name, phone: phone });
  }

  // ٢) المشرف والختم وورقة Data
  if (!(yield* activeSupervisors()).length) yield* seedCall('saveSupervisor', { supervisor: { name: 'مشرف تجريبي', title: 'مدير البرامج', code: '4321', signature: SEED_PNG } }, AD);
  yield* seedCall('saveSettings', { stamp: SEED_PNG }, AD);
  const sup = (yield* activeSupervisors())[0];
  yield* seedCall('importData', { rows: SEED_DATA.map(function (x, i) {
    return { nationalId: x[0], code: x[1], name: x[2], phone: x[3], bankName: 'بنك تجريبي', iban: 'SA00000000000000000000' + pad2(i + 1) };
  }) }, AD);

  // ٣) المشروعان (يبدآن اليوم ويستمران شهرين)
  const pm = yield* seedWho('0550000001'), d0 = today();
  const geo = { lat: 24.8, lng: 46.65, radius: 150, label: 'مدرسة النرجس (تجريبي)' };
  const p1 = yield* seedCall('projectSave', { project: {
    name: 'مخيم غراس الشتوي (تجريبي)', desc: 'مخيم تجريبي لاختبار المنصة', location: 'الرياض', startDate: d0, endDate: addDays(d0, 60),
    gherasProgram: 'لبنات', size: 'كبرى', midCheck: true,
    schedule: [{ day: 0, from: '16:00', hours: 4 }, { day: 2, from: '16:00', hours: 3 }, { day: 3, from: '14:00', hours: 8 }],
    platform: { mainField: 'تعليمي', subField: 'تعليم الأطفال' },
    roles: [{ title: 'ميسّر', count: 3, tasks: 'تيسير الأنشطة مع الأطفال', transport: 30, meal: 20, hourRate: 25, childContact: true },
      { title: 'منسق', count: 4, tasks: 'التجهيزات والتنسيق', transport: 30, hourRate: 20, childContact: false }],
    geo: geo } }, pm);
  yield* seedCall('projectSubmit', { id: p1.id }, pm);
  const inv1 = yield* seedCall('projectDecide', { id: p1.id, decision: 'approve' }, AD);
  const p2 = yield* seedCall('projectSave', { project: {
    name: 'نادي غراس الأسبوعي (تجريبي)', desc: 'نادٍ تجريبي بلا تأكيد منتصف الدوام', location: 'الرياض', startDate: d0, endDate: addDays(d0, 60),
    gherasProgram: 'نادي غراس', size: 'صغرى', midCheck: false,
    schedule: [{ day: 1, from: '17:00', hours: 3 }, { day: 4, from: '17:00', hours: 3 }],
    platform: { mainField: 'تعليمي', subField: 'تعليم الأطفال' },
    roles: [{ title: 'مساعد نشاط', count: 4, tasks: 'مساندة المدرب', transport: 25, hourRate: 18, childContact: false }],
    geo: { lat: 24.71, lng: 46.68, radius: 150, label: 'مركز الحي (تجريبي)' } } }, pm);
  yield* seedCall('projectSubmit', { id: p2.id }, pm);
  const inv2 = yield* seedCall('projectDecide', { id: p2.id, decision: 'approve' }, AD);

  // ٤) متطوعان من ورقة Data في «منسق» بالمشروع الأول، وثالث جديد في المشروع الثاني، حتى الاعتماد
  const code1 = String(inv1.inviteLink || '').split('#j=')[1], code2 = String(inv2.inviteLink || '').split('#j=')[1];
  const info1 = yield* seedCall('joinInfo', { code: code1 }, null), info2 = yield* seedCall('joinInfo', { code: code2 }, null);
  const coord = info1.roles.filter(function (r) { return r.title === 'منسق'; })[0];
  const plan = [[SEED_DATA[0], p1.id, code1, coord.id], [SEED_DATA[1], p1.id, code1, coord.id],
    [['1010000201', '', 'سعود عبدالله ناصر القحطاني', '0550001201'], p2.id, code2, info2.roles[0].id]];
  const regs = [];
  for (let i = 0; i < plan.length; i++) {
    const x = plan[i][0];
    const s = yield* seedCall('submit', { programId: plan[i][1], inviteCode: plan[i][2], roleId: plan[i][3], signature: SEED_PNG, answers: {}, person: {
      name: x[2], nationalId: x[0], nationality: 'سعودي', nationalityName: '', gender: 'ذكر', birthDate: '1996-03-1' + i, phone: x[3],
      email: 'v' + x[0] + '@example.com', city: 'الرياض', district: 'النرجس', qualification: 'بكالوريوس', major: 'تربية', employer: '', jobTitle: '' } }, null);
    yield* seedCall('pmAssign', { regId: s.regId }, pm);
    yield* seedCall('pmSend', { projectId: plan[i][1], regIds: [s.regId] }, pm);
    yield* seedCall('approve', { regId: s.regId, supervisorId: sup.id, code: '4321' }, AD);
    regs.push({ regId: s.regId, name: x[2], token: s.token, projectId: plan[i][1] });
  }
  const out = { at: now(), accounts: accounts, supervisorCode: '4321', projects: [
    { id: p1.id, name: 'مخيم غراس الشتوي (تجريبي)', invite: inv1.inviteLink, midCheck: true },
    { id: p2.id, name: 'نادي غراس الأسبوعي (تجريبي)', invite: inv2.inviteLink, midCheck: false }],
    volunteers: regs, dataOnly: { nationalId: SEED_DATA[2][0], name: SEED_DATA[2][2], code: SEED_DATA[2][1] } };
  yield KV.set('SEEDED', JSON.stringify(out));
  return out;
}
