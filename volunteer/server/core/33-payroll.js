/* الجزء الرابع: المسير.
 * - يُحتسب من الحضور المثبت فقط: لا يدخل المسير إلا من له ميثاق معتمد ودور وحضور مثبت في الدورة.
 * - الإضافات (مكافأة، ساعات إضافية، خصم) يطلبها مدير المشروع وتعتمدها الإدارة، ثم يصله واتساب فيه
 *   «إعلام المتطوع» و«سأعلمه بنفسي».
 * - الدورة من ٢١ إلى ٢٠ (من الإعدادات). يوم ٢١ تُفتح دورة الشهر الماضي وتُرسل روابط الاعتماد بضغطة:
 *   مدير كل مشروع ← مدير إدارة البرامج ← المدير التنفيذي ← المالية. ويوم ٢٣ تنبيه بالمتأخر لمدير الإدارة.
 * - قبل الصرف بيوم: رسالة لكل متطوع بساعاته المعتمدة.
 * - التصدير يطابق كشف المكافآت الحالي (public/payroll-xlsx.js يبنيه من بيانات apiPayrollExport).
 * كل الوصول للبيانات عبر DB والمهام عبر job() — فلا يتغير شيء هنا عند النقل. */

const PAY = { OPEN: 'بانتظار الاعتماد', APPROVED: 'معتمد' };
const PAY_STAGES = ['pm', 'programs', 'exec', 'finance'];
const STAGE_TEXT = { pm: 'مديرو المشاريع', programs: 'مدير إدارة البرامج والأثر التنموي', exec: 'المدير التنفيذي', finance: 'المالية', done: 'اكتمل الاعتماد' };
const ADJ = { bonus: 'مكافأة', hours: 'ساعات إضافية', deduct: 'خصم' };
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const PAYABLE = [STATUS.APPROVED, STATUS.ENDED];

// ——— الدورات ———
function prevCycle(date, s) { return cycleOf(addDays(cycleOf(date, s).start, -1), s); }
function cycleById(id, s) {
  if (!/^\d{4}-\d{2}$/.test(String(id))) fail('الدورة غير صحيحة');
  // آخر يوم في الدورة يقع في شهر معرفها
  const end = s.capPeriod === 'month' ? addDays(cycleOf(id + '-01', s).end, 0) : id + '-' + pad2((s.cycleStartDay || 21) - 1 || 1);
  return cycleOf(end, s);
}
// موعد الصرف: أول يوم بعد نهاية الدورة يوافق يوم الصرف
function payoutOf(cyc, s) {
  let d = addDays(cyc.end, 1);
  for (let i = 0; i < 40; i++) { if (+d.slice(8) === s.payoutDay) return d; d = addDays(d, 1); }
  return addDays(cyc.end, 7);
}
function cycleTitle(id) { const m = +String(id).slice(5, 7); return MONTHS_AR[m - 1] + ' ' + String(id).slice(0, 4); }
function* cycleRow(id) { return yield DB.get('cycles', id); }
function cycleLog(c, entry) { const l = J(c.log, []); l.push(Object.assign({ at: now() }, entry)); c.log = JSON.stringify(l); }
function* pmApprovals(cycleId) { return (yield DB.find('approvals', { cycleId: cycleId })).filter(function (a) { return a.stage === 'pm'; }); }

// يقفل حضور مشروع في دورة اعتمد مديره مسيرها (أو اكتمل اعتمادها)
function* attendanceLocked(projectId, date) {
  const s = yield* settings();
  const cyc = cycleOf(date, s);
  const c = yield* cycleRow(cyc.id);
  if (!c) return false;
  if (c.status === PAY.APPROVED) return true;
  return (yield* pmApprovals(cyc.id)).some(function (a) { return a.projectId === projectId; });
}

// ——— الإضافات ———
function publicAdj(a) {
  return { id: a.id, projectId: a.projectId, regId: a.regId, type: a.type, typeText: ADJ[a.type] || a.type, value: num(a.value), reason: a.reason, cycleId: a.cycleId,
    status: a.status, requestedBy: a.requestedBy, requestedAt: a.requestedAt, decidedBy: a.decidedBy, decidedAt: a.decidedAt, notify: a.notify, notifiedAt: a.notifiedAt };
}
function adjText(a) { const v = num(a.value); return a.type === 'hours' ? toAr(v) + ' ساعة إضافية' : (a.type === 'deduct' ? 'خصم ' : 'مكافأة ') + toAr(v) + ' ريال'; }
function* frozenFor(cycleId, projectId) { return (yield* pmApprovals(cycleId)).some(function (a) { return a.projectId === projectId; }); }

function* apiAdjRequest(p) {
  const prog = yield* projectFor(p.who, p.projectId, 'staff');
  if ([PROJECT.APPROVED, PROJECT.CLOSED].indexOf(prog.projStatus) < 0) fail('المشروع غير معمّد');
  const x = p.adj || {};
  const type = ADJ[x.type] ? x.type : fail('اختر نوع الإضافة');
  const value = round2(num(x.value));
  if (!(value > 0) || (type === 'hours' && value > 100) || (type !== 'hours' && value > 50000)) fail('القيمة غير صحيحة');
  const reason = str(x.reason, 1000); if (!reason) fail('اكتب المبرر');
  const ids = Array.isArray(x.regIds) ? x.regIds : [];
  const regs = (yield DB.find('regs', { programId: prog.id })).filter(function (r) { return ids.indexOf(r.regId) >= 0 && PAYABLE.indexOf(r.status) >= 0 && r.roleId; });
  if (!regs.length) fail('اختر المتطوعين (المعتمدين في المشروع)');
  const s = yield* settings(), cyc = cycleOf(today(), s), out = [];
  for (let i = 0; i < regs.length; i++) {
    const a = Object.assign(blankRow('adjustments'), { id: yield* newId('ad'), projectId: prog.id, scope: 'reg', regId: regs[i].regId, type: type, value: String(value),
      reason: reason, cycleId: cyc.id, status: TASK.PENDING, requestedBy: p.who.name, requestedAt: now() });
    yield DB.insert('adjustments', a); out.push(a.id);
  }
  yield* audit(p.who.name, 'طلب إضافة', prog.id, ADJ[type] + ' ' + value + ' — ' + regs.length + ' متطوع — ' + reason);
  yield* mailAdmin('إضافة بانتظار الاعتماد: ' + prog.name, 'إضافة على المسير',
    '<p>طلب <strong>' + h(p.who.name) + '</strong> ' + h(adjText({ type: type, value: value })) + ' لـ ' + toAr(regs.length) + ' متطوع في ' + h(prog.name) + '.</p><p>المبرر: ' + h(reason) + '</p>');
  yield* alertStaffRole('admin', 'إضافة بانتظار الاعتماد: ' + adjText({ type: type, value: value }), { id: prog.id, name: prog.name });
  return { ids: out };
}
function* apiAdjDecide(p) {
  need(p.who, ['admin']);
  const a = yield DB.get('adjustments', p.id); if (!a) fail('الإضافة غير موجودة');
  if (a.status !== TASK.PENDING) fail('الإضافة ' + a.status);
  const prog = yield* getProgram(a.projectId), r = yield DB.get('regs', a.regId);
  if (p.decision === 'approve') {
    a.status = TASK.APPROVED;
    // إن اعتُمد مسير المشروع في دورتها، تنتقل للدورة الجارية
    const s = yield* settings();
    if ((yield* frozenFor(a.cycleId, a.projectId)) || ((yield* cycleRow(a.cycleId)) || {}).status === PAY.APPROVED) a.cycleId = cycleOf(today(), s).id;
  } else if (p.decision === 'reject') { a.status = TASK.REJECTED; a.note = str(p.note, 500); }
  else fail('قرار غير معروف');
  a.decidedBy = p.who.name; a.decidedAt = now();
  yield DB.update('adjustments', a);
  yield* audit(p.who.name, a.status === TASK.APPROVED ? 'اعتماد إضافة' : 'رفض إضافة', a.id, adjText(a) + ' — ' + (r ? r.name : a.regId) + (p.note ? ' — ' + str(p.note, 300) : ''));
  if (a.status === TASK.APPROVED) {
    const mgr = prog && prog.managerId ? yield DB.get('staff', prog.managerId) : null;
    if (mgr && mgr.active !== NO) {
      const l1 = yield* magicLink(mgr.id, 'adj', a.id + ':volunteer', 14), l2 = yield* magicLink(mgr.id, 'adj', a.id + ':self', 14);
      yield* notify(mgr, 'adjustment_approved', [firstName(mgr.name), adjText(a), r ? r.name : '', prog.name, l1, l2], { link: l1, linkText: 'إعلام المتطوع', ref: a.id });
    }
  } else if (prog) yield* alertProjectManagers(prog, 'رُفضت إضافة ' + adjText(a) + ' لـ ' + (r ? r.name : '') + (p.note ? ': ' + str(p.note, 200) : ''));
  return { status: a.status, cycleId: a.cycleId };
}
// اختيار مدير المشروع بعد الاعتماد: volunteer (نرسل للمتطوع) | self (سيعلمه بنفسه)
function* apiAdjNotify(p) {
  const a = yield DB.get('adjustments', p.id); if (!a) fail('الإضافة غير موجودة');
  const prog = yield* projectFor(p.who, a.projectId, 'staff');
  if (a.status !== TASK.APPROVED) fail('الإضافة ' + a.status);
  const r = yield DB.get('regs', a.regId);
  if (a.notify) return { already: true, notify: a.notify, name: r ? r.name : '', text: adjText(a), project: prog.name };
  const choice = p.choice === 'self' ? 'self' : 'volunteer';
  if (choice === 'volunteer' && r) {
    const link = yield* trackLink(r);
    yield* notify({ phone: r.phone, email: r.email, name: r.name }, 'adjustment_notice', [firstName(r.name), adjText(a), prog.name, a.reason], { ref: r.regId, link: link, linkText: 'صفحة تطوعك' });
  }
  a.notify = choice === 'self' ? 'سيعلمه المدير' : 'أُعلم المتطوع'; a.notifiedAt = now();
  yield DB.update('adjustments', a);
  yield* audit(p.who.name, 'إعلام بإضافة', a.id, a.notify);
  return { notify: a.notify, name: r ? r.name : '', text: adjText(a), project: prog.name };
}
function* apiAdjList(p) {
  let list;
  if (p.projectId) { yield* projectFor(p.who, p.projectId, 'staff'); list = (yield DB.find('adjustments', { projectId: p.projectId })).reverse(); }
  else { need(p.who, ['admin']); list = (yield DB.all('adjustments')).filter(function (a) { return a.status === TASK.PENDING; }); }
  const names = {};
  for (let i = 0; i < list.length; i++) if (!names[list[i].regId]) { const r = yield DB.get('regs', list[i].regId); names[list[i].regId] = r ? r.name : ''; }
  return { adjustments: list.map(function (a) { const o = publicAdj(a); o.name = names[a.regId]; o.text = adjText(a); o.note = a.note || ''; return o; }) };
}

// ——— بنود المسير ———
function* payeeOf(nid) { return (yield DB.get('payees', nid)) || null; }
function costAmount(amount, basis, days, hours, firstInCycle) {
  if (!amount) return 0;
  if (basis === 'hour') return round2(amount * hours);
  if (basis === 'month') return amount;
  if (basis === 'program') return firstInCycle ? amount : 0;
  return round2(amount * days);
}
// يبني بنود مشروع في دورة (لا يحفظها)
function* buildProjectLines(cyc, prog, s) {
  const roles = {}; (yield* projectRoles(prog.id)).forEach(function (r) { roles[r.id] = r; });
  const regs = (yield DB.find('regs', { programId: prog.id })).filter(function (r) { return PAYABLE.indexOf(r.status) >= 0 && r.roleId && roles[r.roleId]; });
  if (!regs.length) return [];
  const atts = yield DB.find('attendance', { projectId: prog.id });
  const adjs = (yield DB.find('adjustments', { projectId: prog.id })).filter(function (a) { return a.cycleId === cyc.id && a.status === TASK.APPROVED; });
  const out = [];
  for (let i = 0; i < regs.length; i++) {
    const r = regs[i], role = roles[r.roleId];
    const mine = atts.filter(function (a) { return a.regId === r.regId; });
    const rows = mine.filter(function (a) { return a.date >= cyc.start && a.date <= cyc.end && num(a.hours) > 0; });
    if (!rows.length) continue; // لا يدخل المسير بلا حضور مثبت
    const hours = round2(rows.reduce(function (t, a) { return t + num(a.hours); }, 0));
    const days = Object.keys(rows.reduce(function (o, a) { o[a.date] = 1; return o; }, {})).length;
    const planned = round2(mine.filter(function (a) { return a.date >= cyc.start && a.date <= cyc.end; }).reduce(function (t, a) { return t + num(a.schedHours); }, 0));
    const firstEver = mine.filter(function (a) { return num(a.hours) > 0; }).map(function (a) { return a.date; }).sort()[0];
    const firstInCycle = firstEver >= cyc.start && firstEver <= cyc.end;
    const my = adjs.filter(function (a) { return a.regId === r.regId; });
    const sum = function (t) { return round2(my.filter(function (a) { return a.type === t; }).reduce(function (x, a) { return x + num(a.value); }, 0)); };
    let extraH = sum('hours');
    const notes = [];
    if (extraH > 0) {
      const left = Math.max(0, round2(s.monthlyCap - (yield* capUsed(r.nationalId, cyc))));
      if (extraH > left) { notes.push('قُصّت الساعات الإضافية إلى سقف غراس'); extraH = left; }
    }
    const credited = round2(hours + extraH), rate = num(role.hourRate);
    const transport = costAmount(num(role.transport), role.costBasis, days, credited, firstInCycle);
    const meal = costAmount(num(role.meal), role.costBasis, days, credited, firstInCycle);
    const bonus = sum('bonus'), deduct = sum('deduct');
    const total = round2(credited * rate + transport + meal + bonus - deduct);
    const payee = yield* payeeOf(r.nationalId), vol = yield DB.get('volunteers', r.nationalId);
    out.push(Object.assign(blankRow('lines'), {
      id: cyc.id + '-' + r.regId, cycleId: cyc.id, projectId: prog.id, regId: r.regId, nationalId: r.nationalId,
      code: (payee && payee.code) || r.code || (vol && vol.code) || '', name: r.name, roleTitle: role.title, gherasProgram: prog.gherasProgram || '',
      plannedHours: String(planned), hours: String(hours), credited: String(credited), transport: String(transport), meal: String(meal),
      extras: String(round2(bonus - deduct)), total: String(total),
      detail: JSON.stringify({ rate: rate, days: days, basis: role.costBasis || 'day', bonus: bonus, deduct: deduct, extraHours: extraH, project: prog.name,
        adjs: my.map(function (a) { return { type: a.type, value: num(a.value), reason: a.reason }; }), notes: notes }),
      frozenAt: ''
    }));
  }
  return out;
}
function* payrollProjects() {
  return (yield* allPrograms()).filter(function (p) { return p.kind === 'project' && [PROJECT.APPROVED, PROJECT.CLOSED].indexOf(p.projStatus) >= 0; });
}
// يعيد احتساب بنود المشاريع التي لم يعتمدها مديروها بعد
function* refreshCycle(c) {
  if (c.status !== PAY.OPEN || c.stage !== 'pm') return;
  const s = yield* settings(), cyc = { id: c.id, start: c.start, end: c.end };
  const frozen = {}; (yield* pmApprovals(c.id)).forEach(function (a) { frozen[a.projectId] = 1; });
  const old = (yield DB.find('lines', { cycleId: c.id })).filter(function (l) { return !frozen[l.projectId]; });
  const projects = (yield* payrollProjects()).filter(function (p) { return !frozen[p.id]; });
  let fresh = [];
  for (let i = 0; i < projects.length; i++) fresh = fresh.concat(yield* buildProjectLines(cyc, projects[i], s));
  const keep = {}; fresh.forEach(function (l) { keep[l.id] = 1; });
  for (let i = 0; i < old.length; i++) if (!keep[old[i].id]) yield DB.remove('lines', old[i].id);
  if (fresh.length) yield DB.save('lines', fresh);
}
function* openCycle(cyc) {
  const s = yield* settings();
  let c = yield* cycleRow(cyc.id);
  if (c) return c;
  c = Object.assign(blankRow('cycles'), { id: cyc.id, start: cyc.start, end: cyc.end, status: PAY.OPEN, stage: 'pm', created: now(),
    payoutDate: payoutOf(cyc, s), log: '[]', updated: now() });
  cycleLog(c, { action: 'فتح الدورة' });
  yield DB.insert('cycles', c);
  yield* refreshCycle(c);
  if (!(yield DB.find('lines', { cycleId: c.id })).length) {
    // لا يوجد من يدخل المسير: تُغلق الدورة بلا تنبيهات
    c.status = PAY.APPROVED; c.stage = 'done'; cycleLog(c, { action: 'لا يوجد من يدخل المسير في هذه الدورة' });
    yield DB.update('cycles', c);
    return c;
  }
  yield* afterStageChange(c);
  return c;
}
function summaryOf(lines) {
  const people = {}; let total = 0, hours = 0;
  lines.forEach(function (l) { people[l.nationalId] = 1; total += num(l.total); hours += num(l.credited); });
  return { people: Object.keys(people).length, lines: lines.length, total: Math.round(total), hours: round2(hours) };
}
function summaryText(sm) { return toAr(sm.people) + ' متطوع، ' + toAr(sm.hours) + ' ساعة، ' + toAr(sm.total) + ' ريال'; }

// بعد كل انتقال: من عليه الدور يصله رابط الاعتماد بضغطة
function* afterStageChange(c) {
  const lines = yield DB.find('lines', { cycleId: c.id });
  const title = cycleTitle(c.id);
  if (c.stage === 'pm') {
    const done = {}; (yield* pmApprovals(c.id)).forEach(function (a) { done[a.projectId] = 1; });
    const pids = Object.keys(lines.reduce(function (o, l) { o[l.projectId] = 1; return o; }, {})).filter(function (id) { return !done[id]; });
    if (!pids.length) { yield* advanceCycle(c, null); return; }
    for (let i = 0; i < pids.length; i++) {
      const prog = yield* getProgram(pids[i]);
      const mgr = prog && prog.managerId ? yield DB.get('staff', prog.managerId) : null;
      if (!mgr || mgr.active === NO) continue;
      const link = yield* magicLink(mgr.id, 'payroll', c.id + ':' + prog.id, 14);
      const sm = summaryOf(lines.filter(function (l) { return l.projectId === prog.id; }));
      yield* notify(mgr, 'payroll_approval', [firstName(mgr.name), title + ' — ' + prog.name, summaryText(sm), link], { link: link, linkText: 'اعتماد المسير', ref: c.id });
    }
    return;
  }
  if (c.stage === 'done') return;
  const st = yield* approverOf(c.stage);
  if (!st) { yield* mailAdmin('لا يوجد حساب لـ ' + STAGE_TEXT[c.stage], 'مسير ' + title, '<p>المسير بانتظار ' + h(STAGE_TEXT[c.stage]) + '، ولا يوجد حساب نشط بهذه الصلاحية. أضفه من «الحسابات».</p>'); return; }
  const link = yield* magicLink(st.id, 'payroll', c.id, 14);
  yield* notify(st, 'payroll_approval', [firstName(st.name), title, summaryText(summaryOf(lines)), link], { link: link, linkText: 'اعتماد المسير', ref: c.id });
}
function* advanceCycle(c, who) {
  const i = PAY_STAGES.indexOf(c.stage);
  c.stage = i >= 0 && i < PAY_STAGES.length - 1 ? PAY_STAGES[i + 1] : 'done';
  if (c.stage === 'done') {
    c.status = PAY.APPROVED;
    const lines = yield DB.find('lines', { cycleId: c.id });
    const at = now(); lines.forEach(function (l) { if (!l.frozenAt) l.frozenAt = at; });
    if (lines.length) yield DB.save('lines', lines);
  }
  c.updated = now();
  cycleLog(c, { action: c.stage === 'done' ? 'اكتمل الاعتماد' : 'انتقل إلى ' + STAGE_TEXT[c.stage], by: who ? who.name : 'النظام' });
  yield DB.update('cycles', c);
  yield* afterStageChange(c);
  // إن اكتمل الاعتماد بعد موعد رسالة الصرف، تُرسل الآن
  if (c.status === PAY.APPROVED && today() >= addDays(c.payoutDate, -1)) yield* sendPayoutHours(c);
}

// ——— الواجهة ———
function* visibleProjects(who) {
  const all = yield* payrollProjects();
  if (['admin', 'programs', 'exec', 'finance'].some(function (r) { return who.roles.indexOf(r) >= 0; })) return { all: true, ids: all.map(function (p) { return p.id; }), list: all };
  const mine = all.filter(function (p) { return isProjectStaff(who, p); });
  return { all: false, ids: mine.map(function (p) { return p.id; }), list: mine };
}
function publicLine(l) {
  const d = J(l.detail, {});
  return { id: l.id, projectId: l.projectId, regId: l.regId, code: l.code, name: l.name, roleTitle: l.roleTitle, gherasProgram: l.gherasProgram,
    plannedHours: num(l.plannedHours), hours: num(l.hours), credited: num(l.credited), rate: num(d.rate), days: num(d.days), transport: num(l.transport), meal: num(l.meal),
    bonus: num(d.bonus), deduct: num(d.deduct), extraHours: num(d.extraHours), adjs: d.adjs || [], notes: d.notes || [], total: num(l.total), frozen: !!l.frozenAt };
}
function* apiPayroll(p) {
  const s = yield* settings();
  const vis = yield* visibleProjects(p.who);
  const cycles = (yield DB.all('cycles')).sort(function (a, b) { return b.id.localeCompare(a.id); });
  const cur = cycleOf(today(), s);
  let id = str(p.cycleId, 7) || (cycles[0] ? cycles[0].id : cur.id);
  let c = yield* cycleRow(id);
  if (c) yield* refreshCycle(c);
  const cyc = c ? { id: c.id, start: c.start, end: c.end } : cycleById(id, s);
  // دورة لم تُفتح بعد (الجارية): معاينة حية بلا حفظ
  let lines;
  if (c) lines = yield DB.find('lines', { cycleId: id });
  else { lines = []; for (let i = 0; i < vis.list.length; i++) lines = lines.concat(yield* buildProjectLines(cyc, vis.list[i], s)); }
  lines = lines.filter(function (l) { return vis.ids.indexOf(l.projectId) >= 0; });
  const appr = c ? yield DB.find('approvals', { cycleId: id }) : [];
  const byProj = {};
  lines.forEach(function (l) { (byProj[l.projectId] = byProj[l.projectId] || []).push(l); });
  const projects = [];
  const pids = Object.keys(byProj);
  for (let i = 0; i < pids.length; i++) {
    const prog = vis.list.filter(function (x) { return x.id === pids[i]; })[0] || (yield* getProgram(pids[i]));
    const a = appr.filter(function (x) { return x.stage === 'pm' && x.projectId === pids[i]; })[0];
    const mgr = yield* staffName(prog.managerId);
    projects.push({ id: prog.id, name: prog.name, gherasProgram: prog.gherasProgram, manager: mgr ? mgr.name : '', approvedBy: a ? a.by : '', approvedAt: a ? a.at : '',
      canApprove: !!(c && c.status === PAY.OPEN && c.stage === 'pm' && !a && isManager(p.who, prog)), summary: summaryOf(byProj[pids[i]]) });
  }
  const stageHolder = c && c.stage !== 'pm' && c.stage !== 'done' ? c.stage : '';
  const warnings = [];
  const missing = {};
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (missing[l.nationalId]) continue;
    const py = yield* payeeOf(l.nationalId);
    const w = [];
    if (!l.code && !(py && py.code)) w.push('بلا كود');
    if (!py || !py.iban) w.push('بلا آيبان');
    if (!num(J(l.detail, {}).rate)) w.push('بلا أجر ساعة');
    if (w.length) { missing[l.nationalId] = 1; warnings.push({ name: l.name, regId: l.regId, issues: w }); }
  }
  return {
    cycle: { id: id, title: cycleTitle(id), start: cyc.start, end: cyc.end, opened: !!c, status: c ? c.status : 'لم تُفتح', stage: c ? c.stage : '',
      stageText: c ? STAGE_TEXT[c.stage] : '', payoutDate: c ? c.payoutDate : payoutOf(cyc, s), log: c ? J(c.log, []) : [],
      canApprove: !!(stageHolder && has(p.who, stageHolder)), canReturn: !!(c && c.status === PAY.OPEN && c.stage !== 'pm' && has(p.who, c.stage)) },
    cycles: cycles.map(function (x) { return { id: x.id, title: cycleTitle(x.id), status: x.status, stage: x.stage }; }),
    current: cur.id, stages: PAY_STAGES.map(function (k) { return { key: k, text: STAGE_TEXT[k] }; }),
    approvals: appr.filter(function (a) { return a.stage !== 'pm'; }).map(function (a) { return { stage: a.stage, by: a.by, at: a.at, note: a.note }; }),
    projects: projects, lines: lines.map(publicLine), summary: summaryOf(lines), warnings: warnings,
    canExport: ['admin', 'programs', 'exec', 'finance'].some(function (r) { return has(p.who, r); }), all: vis.all
  };
}
function* apiPayrollApprove(p) {
  const c = yield* cycleRow(str(p.cycleId, 7)); if (!c) fail('الدورة غير موجودة');
  if (c.status !== PAY.OPEN) fail('اكتمل اعتماد هذه الدورة');
  const note = str(p.note, 500);
  if (c.stage === 'pm') {
    const prog = yield* projectFor(p.who, p.projectId, 'manage');
    if (yield* frozenFor(c.id, prog.id)) fail('اعتمدت مسير هذا المشروع من قبل');
    yield* refreshCycle(c);
    const lines = (yield DB.find('lines', { cycleId: c.id })).filter(function (l) { return l.projectId === prog.id; });
    if (!lines.length) fail('لا يوجد في هذا المشروع من يدخل المسير');
    const at = now(); lines.forEach(function (l) { l.frozenAt = at; });
    yield DB.save('lines', lines);
    yield DB.insert('approvals', { id: yield* newId('ap'), cycleId: c.id, stage: 'pm', projectId: prog.id, by: p.who.name, at: at, note: note });
    cycleLog(c, { action: 'اعتماد مدير المشروع', projectId: prog.id, project: prog.name, by: p.who.name, note: note });
    c.updated = now(); yield DB.update('cycles', c);
    yield* audit(p.who.name, 'اعتماد مسير مشروع', c.id, prog.name);
    // اكتمل اعتماد كل المشاريع؟
    const all = yield DB.find('lines', { cycleId: c.id });
    const done = {}; (yield* pmApprovals(c.id)).forEach(function (a) { done[a.projectId] = 1; });
    if (all.every(function (l) { return done[l.projectId]; })) yield* advanceCycle(c, p.who);
    return { stage: c.stage, status: c.status };
  }
  need(p.who, [c.stage]);
  yield DB.insert('approvals', { id: yield* newId('ap'), cycleId: c.id, stage: c.stage, projectId: '', by: p.who.name, at: now(), note: note });
  cycleLog(c, { action: 'اعتماد ' + STAGE_TEXT[c.stage], by: p.who.name, note: note });
  yield* audit(p.who.name, 'اعتماد المسير', c.id, STAGE_TEXT[c.stage]);
  yield* advanceCycle(c, p.who);
  return { stage: c.stage, status: c.status };
}
// إعادة مسير مشروع لمديره (من صاحب المرحلة الحالية): يُفك تجميده ويرجع المسير لمرحلة مديري المشاريع
function* apiPayrollReturn(p) {
  const c = yield* cycleRow(str(p.cycleId, 7)); if (!c) fail('الدورة غير موجودة');
  if (c.status !== PAY.OPEN || c.stage === 'pm') fail('لا يمكن الإعادة في هذه المرحلة');
  need(p.who, [c.stage]);
  const note = str(p.note, 500); if (!note) fail('اكتب سبب الإعادة');
  const prog = yield* getProgram(p.projectId); if (!prog) fail('المشروع غير موجود');
  const a = (yield* pmApprovals(c.id)).filter(function (x) { return x.projectId === prog.id; })[0];
  if (!a) fail('المشروع غير معتمد في هذه الدورة');
  a.stage = 'returned'; a.note = [a.note, 'أُعيد: ' + note].filter(Boolean).join(' — ');
  yield DB.update('approvals', a);
  const lines = (yield DB.find('lines', { cycleId: c.id })).filter(function (l) { return l.projectId === prog.id; });
  lines.forEach(function (l) { l.frozenAt = ''; });
  if (lines.length) yield DB.save('lines', lines);
  // اعتمادات المراحل التالية تسقط، والمسير يرجع لمرحلة المديرين
  const later = (yield DB.find('approvals', { cycleId: c.id })).filter(function (x) { return PAY_STAGES.indexOf(x.stage) > 0; });
  for (let i = 0; i < later.length; i++) { later[i].stage = 'returned-' + later[i].stage; yield DB.update('approvals', later[i]); }
  c.stage = 'pm'; c.updated = now();
  cycleLog(c, { action: 'إعادة مسير مشروع لمديره', projectId: prog.id, project: prog.name, by: p.who.name, note: note });
  yield DB.update('cycles', c);
  yield* audit(p.who.name, 'إعادة مسير مشروع', c.id, prog.name + ' — ' + note);
  const mgr = prog.managerId ? yield DB.get('staff', prog.managerId) : null;
  if (mgr && mgr.active !== NO) {
    const link = yield* magicLink(mgr.id, 'payroll', c.id + ':' + prog.id, 14);
    yield* notify(mgr, 'staff_alert', [firstName(mgr.name), 'أُعيد مسير ' + cycleTitle(c.id) + ' للمراجعة: ' + note, prog.name, link], { link: link, linkText: 'مراجعة المسير', ref: c.id });
  }
  return { stage: c.stage };
}
// فتح دورة يدويا (الإدارة) إن تأخر المؤقت أو لدورة سابقة
function* apiPayrollOpen(p) {
  need(p.who, ['admin']);
  const s = yield* settings();
  const cyc = cycleById(str(p.cycleId, 7), s);
  if (today() <= cyc.end) fail('الدورة لم تنته بعد: تُفتح بعد ' + fmtDate(cyc.end));
  const c = yield* openCycle(cyc);
  yield* audit(p.who.name, 'فتح دورة المسير', c.id, '');
  return { id: c.id };
}

// ——— التصدير: بيانات كشف المكافآت ———
function* apiPayrollExport(p) {
  need(p.who, ['programs', 'exec', 'finance']);
  const s = yield* settings();
  const c = yield* cycleRow(str(p.cycleId, 7)); if (!c) fail('الدورة لم تُفتح بعد');
  yield* refreshCycle(c);
  const lines = yield DB.find('lines', { cycleId: c.id });
  const bank = has(p.who, 'finance');
  const cols = s.gherasPrograms.slice();
  const other = cols.indexOf('أخرى') >= 0 ? 'أخرى' : cols[cols.length - 1];
  const groups = {}, order = [];
  lines.forEach(function (l) {
    const d = J(l.detail, {}), k = l.nationalId + '|' + num(d.rate);
    if (!groups[k]) { groups[k] = { lines: [] }; order.push(k); }
    groups[k].lines.push(l);
  });
  const rows = [], data = [], seen = {};
  for (let i = 0; i < order.length; i++) {
    const g = groups[order[i]].lines, f = g[0], d0 = J(f.detail, {});
    const py = yield* payeeOf(f.nationalId), vol = yield DB.get('volunteers', f.nationalId);
    const rate = num(d0.rate);
    let hours = 0, addTotal = 0, deduct = 0;
    const dist = {}, roles = [], notes = [];
    g.forEach(function (l) {
      const d = J(l.detail, {});
      hours += num(l.credited); deduct += num(d.deduct);
      const add = num(l.transport) + num(l.meal) + num(d.bonus); addTotal += add;
      const col = cols.indexOf(l.gherasProgram) >= 0 ? l.gherasProgram : other;
      dist[col] = (dist[col] || 0) + num(l.total);
      if (roles.indexOf(l.roleTitle) < 0) roles.push(l.roleTitle);
      const parts = [d.project + ': ' + toAr(num(l.credited)) + ' س × ' + toAr(rate)];
      if (num(l.transport)) parts.push('نقل ' + toAr(num(l.transport)));
      if (num(l.meal)) parts.push('إعاشة ' + toAr(num(l.meal)));
      (d.adjs || []).forEach(function (a) { parts.push(adjText(a) + ' (' + a.reason + ')'); });
      (d.notes || []).forEach(function (n) { parts.push(n); });
      notes.push(parts.join('، '));
    });
    hours = round2(hours); addTotal = round2(addTotal); deduct = round2(deduct);
    // التوزيع بالريال الصحيح، والفرق على أكبر مركز ليطابق الصافي
    const net = Math.round(hours * rate - deduct + addTotal);
    const keys = Object.keys(dist);
    keys.forEach(function (k) { dist[k] = Math.round(dist[k]); });
    const diff = net - keys.reduce(function (t, k) { return t + dist[k]; }, 0);
    if (diff && keys.length) { const big = keys.sort(function (a, b) { return dist[b] - dist[a]; })[0]; dist[big] += diff; }
    const main = keys.sort(function (a, b) { return dist[b] - dist[a]; })[0] || '';
    rows.push({ code: f.code || (py && py.code) || '', name: f.name, role: roles.join('، '), hours: hours, rate: rate, bonus: addTotal, deduct: deduct, absent: 0,
      net: net, mainProgram: main, bankName: py ? py.bankName : '', transferName: py ? py.name : '', dist: dist, notes: notes.join(' | ') });
    if (!seen[f.nationalId]) {
      seen[f.nationalId] = 1;
      const progs = {}; lines.filter(function (l) { return l.nationalId === f.nationalId; }).forEach(function (l) { progs[J(l.detail, {}).project] = 1; });
      data.push({ code: f.code || (py && py.code) || '', name: f.name, programs: Object.keys(progs).join('، '), nationalId: f.nationalId,
        phone: vol ? vol.phone : '', birthDate: vol ? vol.birthDate : '', nationality: vol ? (vol.nationalityName || vol.nationality) : '', email: vol ? vol.email : '',
        qualification: vol ? vol.qualification : '', major: vol ? vol.major : '', district: vol ? vol.district : '',
        bankName: py ? py.bankName : '', iban: bank && py ? py.iban : '', holder: py ? py.name : '' });
    }
  }
  rows.sort(function (a, b) { return String(a.code || 'zz').localeCompare(String(b.code || 'zz')) || a.name.localeCompare(b.name); });
  yield* audit(p.who.name, 'تصدير المسير', c.id, rows.length + ' صف');
  const m = +c.id.slice(5, 7);
  return { cycle: { id: c.id, title: cycleTitle(c.id), status: c.status, stage: c.stage, start: c.start, end: c.end, payoutDate: c.payoutDate },
    sheetName: pad2(m) + ' - ' + MONTHS_AR[m - 1], month: MONTHS_AR[m - 1], year: c.id.slice(0, 4), programs: cols, rows: rows, data: data, withIban: bank };
}

// ——— رسالة الساعات قبل الصرف ———
function* sendPayoutHours(c) {
  const log = J(c.log, []);
  if (log.some(function (x) { return x.action === 'رسائل الساعات'; })) return 0;
  const lines = yield DB.find('lines', { cycleId: c.id });
  const per = {};
  lines.forEach(function (l) { (per[l.nationalId] = per[l.nationalId] || { hours: 0, regId: l.regId }).hours += num(l.credited); });
  const ids = Object.keys(per);
  for (let i = 0; i < ids.length; i++) {
    const r = yield DB.get('regs', per[ids[i]].regId); if (!r) continue;
    const link = yield* trackLink(r);
    yield* notify({ phone: r.phone, email: r.email, name: r.name }, 'payout_hours', [firstName(r.name), cycleTitle(c.id), toAr(round2(per[ids[i]].hours)), fmtDate(c.payoutDate)], { ref: r.regId, link: link, linkText: 'صفحة تطوعك' });
  }
  cycleLog(c, { action: 'رسائل الساعات', count: ids.length });
  yield DB.update('cycles', c);
  return ids.length;
}

// ——— المهام المجدولة ———
// يوم ٢١ (بداية الدورة) من ساعة التنبيه: فتح الدورة المنتهية وإرسال روابط الاعتماد
job({ name: 'payroll_open', label: 'فتح دورة المسير وإرسال روابط الاعتماد', due: function (c) {
  const cur = cycleOf(c.date, c.s);
  return c.date > cur.start || c.p.H >= c.s.payrollOpenHour ? prevCycle(c.date, c.s).id : '';
}, run: function* (c) {
  const cyc = prevCycle(c.date, c.s);
  if (yield* cycleRow(cyc.id)) return 'الدورة مفتوحة من قبل';
  const row = yield* openCycle(cyc);
  return 'فُتحت دورة ' + row.id + ' — ' + summaryText(summaryOf(yield DB.find('lines', { cycleId: row.id })));
} });
// يوم ٢٣: تنبيه مدير الإدارة بالمتأخر
job({ name: 'payroll_late', label: 'تنبيه تأخر اعتماد المسير', due: function (c) {
  return c.p.d >= c.s.lateAlertDay && c.p.H >= c.s.payrollOpenHour && c.date > cycleOf(c.date, c.s).start ? prevCycle(c.date, c.s).id : '';
}, run: function* (c) {
  const row = yield* cycleRow(prevCycle(c.date, c.s).id);
  if (!row || row.status !== PAY.OPEN) return 'لا تأخير';
  yield* refreshCycle(row);
  const late = [];
  if (row.stage === 'pm') {
    const done = {}; (yield* pmApprovals(row.id)).forEach(function (a) { done[a.projectId] = 1; });
    const pids = Object.keys((yield DB.find('lines', { cycleId: row.id })).reduce(function (o, l) { o[l.projectId] = 1; return o; }, {})).filter(function (id) { return !done[id]; });
    for (let i = 0; i < pids.length; i++) {
      const prog = yield* getProgram(pids[i]), mgr = prog ? yield* staffName(prog.managerId) : null;
      late.push(prog.name + (mgr ? ' (' + mgr.name + ')' : ''));
    }
  } else late.push(STAGE_TEXT[row.stage]);
  const to = [yield* approverOf('programs')];
  if (row.stage === 'programs') to.push(yield* approverOf('exec'));
  const title = cycleTitle(row.id);
  let n = 0;
  for (let i = 0; i < to.length; i++) {
    if (!to[i]) continue;
    const link = yield* magicLink(to[i].id, 'payroll', row.id, 7);
    yield* notify(to[i], 'payroll_late', [firstName(to[i].name), title, late.join('، '), link], { link: link, linkText: 'متابعة المسير', ref: row.id });
    n++;
  }
  return n + ' تنبيه — المتأخر: ' + late.join('، ');
} });
// قبل الصرف بيوم: ساعات كل متطوع
job({ name: 'payout_hours', label: 'رسالة الساعات المعتمدة قبل الصرف', due: function (c) {
  const prev = prevCycle(c.date, c.s);
  return c.date === addDays(payoutOf(prev, c.s), -1) && c.p.H >= c.s.payrollOpenHour ? prev.id : '';
}, run: function* (c) {
  const row = yield* cycleRow(prevCycle(c.date, c.s).id);
  if (!row) return 'لا دورة';
  if (row.status !== PAY.APPROVED) return 'المسير لم يكتمل اعتماده بعد (تُرسل الرسائل عند اكتماله)';
  return (yield* sendPayoutHours(row)) + ' رسالة';
} });

route('adjRequest', apiAdjRequest, ['pm', 'deputy']);
route('adjDecide', apiAdjDecide, ['admin']);
route('adjNotify', apiAdjNotify, ['pm', 'deputy']);
route('adjList', apiAdjList, ['pm', 'deputy']);
route('payroll', apiPayroll, ['pm', 'deputy', 'programs', 'exec', 'finance']);
route('payrollApprove', apiPayrollApprove, ['pm', 'programs', 'exec', 'finance']);
route('payrollReturn', apiPayrollReturn, ['programs', 'exec', 'finance']);
route('payrollOpen', apiPayrollOpen, ['admin']);
route('payrollExport', apiPayrollExport, ['programs', 'exec', 'finance']);
