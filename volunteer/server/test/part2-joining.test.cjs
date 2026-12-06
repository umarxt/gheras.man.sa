// الجزء الثاني: الانضمام والاعتماد وبوابة المتطوع
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { host, person, PNG } = require('./helpers.cjs');

// مشروع معمّد بدورين (أحدهما مع الأطفال) ومشرف وختم للاعتماد
function approvedProject(t) {
  t.admin('saveStaff', { staff: { name: 'خالد سعد العتيبي', phone: '0551111111', roles: ['pm'] } });
  const pmSess = t.login('0551111111');
  const pm = t.as(pmSess);
  const pr = pm('projectSave', { project: {
    name: 'مخيم غراس الشتوي', desc: 'مخيم', location: 'الرياض', startDate: '2027-01-03', endDate: '2027-01-14', gherasProgram: 'لبنات', size: 'كبرى',
    schedule: [{ day: 0, from: '16:00', hours: 4 }, { day: 3, from: '14:00', hours: 8 }],
    platform: { mainField: 'تعليمي', subField: 'تعليم الأطفال' },
    roles: [{ title: 'ميسّر', count: 2, tasks: 'تيسير الأنشطة', transport: 30, meal: 20, hourRate: 25, childContact: true },
      { title: 'منسق', count: 3, tasks: 'تجهيزات', transport: 30, hourRate: 20, childContact: false }]
  } });
  pm('projectSubmit', { id: pr.id });
  const code = t.admin('projectDecide', { id: pr.id, decision: 'approve' }).inviteLink.split('#j=')[1];
  t.admin('saveSupervisor', { supervisor: { name: 'مشرف أول', title: 'مدير البرامج', code: '4321', signature: PNG } });
  t.admin('saveSettings', { stamp: PNG });
  const sup = t.admin('adminLoad').supervisors[0];
  return { id: pr.id, code, pm, pmSess, sup };
}

test('رابط الدعوة يعرض الأدوار وتكاليفها، والتسجيل بالدور، وولي الأمر للقاصر', () => {
  const t = host();
  t.setTime('2026-12-20', '10:00');
  const P = approvedProject(t);
  const info = t.ok('joinInfo', { code: P.code });
  assert.strictEqual(info.roles.length, 2);
  assert.strictEqual(info.roles[0].transport, 30); assert.strictEqual(info.roles[0].childContact, true); assert.strictEqual(info.roles[0].hourRate, 25);
  assert.match(info.scheduleText, /الأحد ٤ ساعات/);
  assert.ok(!info.program.inviteCode && !info.program.templateId);
  assert.strictEqual(t.call('joinInfo', { code: 'deadbeef00' }).ok, false);
  // لا تسجيل بلا رابط الدعوة أو بلا دور
  const base = { action: 'submit', programId: P.id, person: person('1010000001'), answers: {}, signature: PNG };
  assert.match(t.call('submit', Object.assign({}, base, { roleId: info.roles[1].id })).error, /رابط الدعوة/);
  assert.match(t.call('submit', Object.assign({}, base, { inviteCode: P.code })).error, /الدور/);
  const adult = t.ok('submit', Object.assign({}, base, { inviteCode: P.code, roleId: info.roles[1].id }));
  assert.strictEqual(adult.status, 'بانتظار مدير المشروع');
  // قاصر: يلزم ولي الأمر، ويصله رابط التوقيع
  const kid = Object.assign({}, base, { person: person('1010000002', { birthDate: '2010-03-01', phone: '0560000002' }), inviteCode: P.code, roleId: info.roles[1].id });
  assert.match(t.call('submit', kid).error, /ولي الأمر/);
  const k = t.ok('submit', Object.assign({}, kid, { guardianPhone: '0570000002', guardianName: 'عبدالله القحطاني' }));
  assert.strictEqual(k.status, 'بانتظار توقيع ولي الأمر');
  assert.ok(t.table('outbox').some((m) => m.to === '0570000002' && m.template === 'guardian_signature'));
  const gtoken = t.table('regs').find((r) => r.regId === k.regId).guardianToken;
  const view = t.ok('employerView', { etoken: gtoken });
  assert.strictEqual(view.signer, 'guardian'); assert.strictEqual(view.role.title, 'منسق');
  t.ok('employerSign', { etoken: gtoken, signature: PNG });
  assert.strictEqual(t.ok('status', { token: k.token }).reg.status, 'بانتظار مدير المشروع');
});

test('حماية الطفل تمنع التسكين، ثم موافقة المدير والإرسال وتعميد الإدارة', () => {
  const t = host();
  t.setTime('2026-12-20', '10:00');
  const P = approvedProject(t);
  const info = t.ok('joinInfo', { code: P.code });
  const facil = info.roles[0], coord = info.roles[1];
  const s = t.ok('submit', { programId: P.id, person: person('1010000003'), answers: {}, signature: PNG, inviteCode: P.code, roleId: facil.id });
  // مدير مشروع آخر لا يصل للتسجيل
  t.admin('saveStaff', { staff: { name: 'فهد ناصر الشهري', phone: '0554444444', roles: ['pm'] } });
  assert.strictEqual(t.call('regDetail', { sess: t.login('0554444444'), regId: s.regId }).ok, false);
  assert.strictEqual(t.call('pmAssign', { sess: t.login('0554444444'), regId: s.regId }).ok, false);
  // دور مع الأطفال: يرفض حتى الاستيفاء
  const r1 = t.call('pmAssign', { sess: P.pmSess, regId: s.regId, roleId: facil.id });
  assert.strictEqual(r1.ok, false); assert.match(r1.error, /حماية/);
  // المتطوع يستوفي: إقرار + مرفقان، والإدارة تتحقق
  const st = t.ok('status', { token: s.token });
  assert.strictEqual(st.protectionRequired, true);
  const reqs = st.protection.items;
  assert.strictEqual(reqs.length, 3);
  t.ok('protSubmit', { token: s.token, reqId: reqs[0].reqId, ack: true });
  for (const q of reqs.slice(1)) t.ok('protSubmit', { token: s.token, reqId: q.reqId, file: { b64: PNG.split(',')[1], mime: 'image/png', name: 'x.png' } });
  const queue = t.admin('protQueue').items;
  assert.strictEqual(queue.length, 2);
  t.admin('protReview', { id: queue[0].id, decision: 'approve' });
  t.admin('protReview', { id: queue[1].id, decision: 'reject', note: 'الصورة غير واضحة' });
  assert.strictEqual(t.call('pmAssign', { sess: P.pmSess, regId: s.regId, roleId: facil.id }).ok, false);
  const again = t.ok('status', { token: s.token }).protection.items.find((x) => x.status === 'مرفوض');
  t.ok('protSubmit', { token: s.token, reqId: again.reqId, file: { b64: PNG.split(',')[1], mime: 'image/png' } });
  t.admin('protReview', { id: t.admin('protQueue').items[0].id, decision: 'approve' });
  // الآن يسكّن ويرسل
  P.pm('pmAssign', { regId: s.regId, roleId: facil.id });
  assert.strictEqual(t.ok('status', { token: s.token }).reg.status, 'مسكّن بانتظار الإرسال');
  assert.strictEqual(P.pm('pmSend', { projectId: P.id }).sent, 1);
  assert.strictEqual(t.ok('status', { token: s.token }).reg.status, 'بانتظار الاعتماد');
  // الإدارة تعمّد بتوقيع المشرف
  const ap = t.admin('approve', { regId: s.regId, supervisorId: P.sup.id, code: '4321' });
  assert.strictEqual(ap.status, 'معتمد');
  const out = t.table('outbox').map((m) => m.text).join('\n');
  assert.match(out, /اعتُمد تسكينك في دور ميسّر/);
  assert.match(out, /عُمّد تسكين/);
  // الدور الآخر بلا أطفال: يسكّن مباشرة
  const s2 = t.ok('submit', { programId: P.id, person: person('1010000004'), answers: {}, signature: PNG, inviteCode: P.code, roleId: coord.id });
  P.pm('pmAssign', { regId: s2.regId });
  // اكتمال العدد عند تغيير الدور
  const s3 = t.ok('submit', { programId: P.id, person: person('1010000005'), answers: {}, signature: PNG, inviteCode: P.code, roleId: coord.id });
  const s4 = t.ok('submit', { programId: P.id, person: person('1010000006'), answers: {}, signature: PNG, inviteCode: P.code, roleId: coord.id });
  assert.ok(s3.ok && s4.ok);
  const full = t.call('submit', { programId: P.id, person: person('1010000007'), answers: {}, signature: PNG, inviteCode: P.code, roleId: coord.id });
  assert.match(full.error, /اكتمل العدد/);
});

test('المهام الطارئة: قبل موعدها ولو في نفس اليوم، بمبرر واعتماد الإدارة', () => {
  const t = host();
  t.setTime('2027-01-04', '09:00');
  const P = approvedProject(t);
  const info = t.ok('joinInfo', { code: P.code });
  const s = t.ok('submit', { programId: P.id, person: person('1010000008'), answers: {}, signature: PNG, inviteCode: P.code, roleId: info.roles[1].id });
  P.pm('pmAssign', { regId: s.regId }); P.pm('pmSend', { projectId: P.id });
  t.admin('approve', { regId: s.regId, supervisorId: P.sup.id, code: '4321' });
  const base = { title: 'تجهيز القاعة', date: '2027-01-04', timeFrom: '08:00', hours: 2, reason: 'زيارة طارئة', regIds: [s.regId] };
  assert.match(t.call('taskRequest', { sess: P.pmSess, projectId: P.id, task: base }).error, /قبل موعدها/);
  assert.match(t.call('taskRequest', { sess: P.pmSess, projectId: P.id, task: Object.assign({}, base, { timeFrom: '13:00', reason: '' }) }).error, /المبرر/);
  const tk = P.pm('taskRequest', { projectId: P.id, task: Object.assign({}, base, { timeFrom: '13:00' }) });
  assert.strictEqual(t.admin('tasks').tasks.length, 1);
  t.admin('taskDecide', { id: tk.id, decision: 'approve' });
  assert.ok(t.table('outbox').some((m) => m.template === 'task_assigned' && /تجهيز القاعة/.test(m.text)));
  const st = t.ok('status', { token: s.token });
  assert.ok(st.upcoming.some((x) => x.kind === 'task' && x.from === '13:00'));
  assert.ok(st.upcoming.some((x) => x.kind === 'day' && x.date === '2027-01-06' && x.hours === 8));
});

test('ورقة Data: الكود يظهر عند إدخال الهوية، والشهادة بالساعات المعتمدة', () => {
  const t = host();
  t.setTime('2026-12-20', '10:00');
  const r = t.admin('importData', { rows: [
    { code: 'A3-900', name: 'سعد سالم اليامي', nationalId: '1010000009', phone: '512345678', email: 'S@Example.com', nationality: 'سعودي', bankName: 'الراجحي', iban: 'SA00 0000 0000 0000 0000 0000' },
    { code: '', name: 'بلا كود', nationalId: '1010000010' }, { code: 'A3-1', name: 'هوية خطأ', nationalId: '123' }] });
  assert.strictEqual(r.added, 1); assert.strictEqual(r.errors.length, 2);
  const lk = t.ok('lookupStart', { nationalId: '1010000009' });
  assert.strictEqual(lk.found, true); assert.strictEqual(lk.code, 'A3-900');
  assert.strictEqual(lk.person.phone, '0512345678'); assert.strictEqual(lk.person.email, 's@example.com');
  assert.ok(!JSON.stringify(lk).includes('SA00'), 'لا بيانات بنكية في البحث');
  // الشهادة
  const P = approvedProject(t);
  const info = t.ok('joinInfo', { code: P.code });
  const s = t.ok('submit', { programId: P.id, person: person('1010000009'), answers: {}, signature: PNG, inviteCode: P.code, roleId: info.roles[1].id });
  assert.strictEqual(t.table('regs').find((x) => x.regId === s.regId).code, 'A3-900');
  P.pm('pmAssign', { regId: s.regId }); P.pm('pmSend', { projectId: P.id });
  t.admin('approve', { regId: s.regId, supervisorId: P.sup.id, code: '4321' });
  assert.strictEqual(t.call('certificate', { token: s.token }).ok, false);
  t.table('attendance').push(Object.assign({}, ...require('./helpers.cjs').core.TABLES.attendance.cols.map((c) => ({ [c[0]]: '' })),
    { id: 'at1', regId: s.regId, nationalId: '1010000009', projectId: P.id, date: '2027-01-03', schedFrom: '16:00', schedTo: '20:00', status: 'حاضر', hours: '4' }));
  const c = t.ok('certificate', { token: s.token }).cert;
  assert.strictEqual(c.hours, 4); assert.strictEqual(c.code, 'A3-900'); assert.match(c.serial, /^GH-\d+-[A-Z0-9]{6}$/);
  assert.strictEqual(t.ok('certVerify', { serial: c.serial }).hours, 4);
  assert.strictEqual(t.call('certVerify', { serial: c.serial.slice(0, -1) + 'Z' }).ok, false);
  assert.strictEqual(t.ok('status', { token: s.token }).hours.credited, 4);
});
