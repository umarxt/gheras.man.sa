/* الجزء الأول: بوابة مدير المشروع.
 * - الإدارة تختار مدير كل مشروع من أسماء المنصة، ومدير المشروع يختار نائبه من صفحته.
 * - المشروع: حقول «إنشاء فرصة تطوعية» في المنصة الوطنية + أدوار (العدد، الساعات، المهام، النقل والإعاشة، التعامل المباشر مع الأطفال)
 *   + ساعات كل يوم (مثل: الأحد إلى الثلاثاء ٤ ساعات، والأربعاء ٨).
 * - يطلب مدير المشروع التنفيذ، فتعمّده الإدارة أو تعيده بملاحظة. بعد التعميد يصير له رابط دعوة.
 * المشروع صف في ورقة «البرامج» بنوع project، وأدواره في ورقة «الأدوار». */

const SIZES = ['كبرى', 'صغرى'];
const COST_BASIS = ['day', 'hour', 'month', 'program'];
const PROJECT_EDITABLE = [PROJECT.DRAFT, PROJECT.RETURNED];

// ——— ساعات الأيام ———
// [{ day: 0..6 (الأحد=0), from: 'HH:mm', hours: 4 }]
function cleanSchedule(list) {
  const seen = {}, out = [];
  (Array.isArray(list) ? list : []).forEach(function (x) {
    const d = Math.round(num(x && x.day, -1));
    if (!(d >= 0 && d <= 6) || seen[d]) return;
    const from = timeToMin(x.from), hrs = round2(num(x.hours));
    if (from == null) fail('حدد وقت البداية ليوم ' + DAYS[d]);
    if (!(hrs > 0 && hrs <= 16)) fail('ساعات يوم ' + DAYS[d] + ' غير صحيحة');
    if (from + hrs * 60 > 24 * 60) fail('دوام يوم ' + DAYS[d] + ' يتجاوز منتصف الليل');
    seen[d] = 1;
    out.push({ day: d, from: minToTime(from), hours: hrs });
  });
  return out.sort(function (a, b) { return a.day - b.day; });
}
// «الأحد إلى الثلاثاء ٤ ساعات، والأربعاء ٨ ساعات»
function scheduleText(s) {
  s = Array.isArray(s) ? s : [];
  if (!s.length) return '';
  const groups = [];
  s.forEach(function (x) {
    const g = groups[groups.length - 1];
    if (g && g.hours === x.hours && g.from === x.from && g.last === x.day - 1) { g.last = x.day; g.n++; }
    else groups.push({ first: x.day, last: x.day, hours: x.hours, from: x.from, n: 1 });
  });
  const hrs = function (n) { return n === 1 ? 'ساعة' : n === 2 ? 'ساعتان' : toAr(n) + (n >= 3 && n <= 10 ? ' ساعات' : ' ساعة'); };
  const parts = groups.map(function (g) {
    const days = g.n === 1 ? DAYS[g.first] : g.n === 2 ? DAYS[g.first] + ' و' + DAYS[g.last] : DAYS[g.first] + ' إلى ' + DAYS[g.last];
    return days + ' ' + hrs(g.hours) + ' (من ' + fmtTime(g.from) + ')';
  });
  return parts.length === 1 ? parts[0] : parts.slice(0, -1).join('، ') + '، و' + parts[parts.length - 1];
}
// مواعيد المشروع بين تاريخين: [{ date, from, to, hours }]
function projectSessions(prog, from, to) {
  const sched = Array.isArray(prog.schedule) ? prog.schedule : J(prog.schedule, []);
  if (!sched.length || !prog.startDate || !prog.endDate) return [];
  const a = from && from > prog.startDate ? from : prog.startDate;
  const b = to && to < prog.endDate ? to : prog.endDate;
  const byDay = {}; sched.forEach(function (x) { byDay[x.day] = x; });
  const out = [];
  for (let d = a, i = 0; d <= b && i < 800; d = addDays(d, 1), i++) {
    const x = byDay[weekday(d)];
    if (x) out.push({ date: d, from: x.from, to: minToTime(timeToMin(x.from) + Math.round(x.hours * 60)), hours: x.hours });
  }
  return out;
}
function scheduleTotals(prog) {
  const ss = projectSessions(prog);
  let total = 0, maxDay = 0;
  ss.forEach(function (x) { total += x.hours; if (x.hours > maxDay) maxDay = x.hours; });
  return { sessions: ss.length, hours: round2(total), maxDay: maxDay };
}

// ——— الأدوار ———
function publicRole(r) {
  if (!r) return null;
  return { id: r.id, order: num(r.order), title: r.title, count: num(r.count), hours: num(r.hours), tasks: r.tasks || '',
    transport: num(r.transport), meal: num(r.meal), costBasis: r.costBasis || 'day', childContact: r.childContact === YES, hourRate: num(r.hourRate) };
}
function* projectRoles(projectId) {
  return (yield DB.find('roles', { projectId: projectId })).sort(function (a, b) { return num(a.order) - num(b.order); });
}
function roleCostText(r) {
  const b = costBasisText(r.costBasis);
  const parts = [];
  if (num(r.transport)) parts.push('نقل ' + money(r.transport) + b);
  if (num(r.meal)) parts.push('إعاشة ' + money(r.meal) + b);
  return parts.join('، ') || 'بلا تكاليف';
}

// ——— الصلاحيات على مشروع ———
function isManager(who, prog) { return has(who, 'admin') || (prog.managerId && prog.managerId === who.id); }
function isProjectStaff(who, prog) { return isManager(who, prog) || (prog.deputyId && prog.deputyId === who.id); }
function canSeeProject(who, prog) {
  return isProjectStaff(who, prog) || ['programs', 'exec', 'finance', 'platform'].some(function (r) { return who.roles.indexOf(r) >= 0; });
}
function* projectFor(who, id, level) {
  const prog = yield* getProgram(id);
  if (!prog || prog.kind !== 'project') fail('المشروع غير موجود');
  const ok = level === 'manage' ? isManager(who, prog) : level === 'staff' ? isProjectStaff(who, prog) : canSeeProject(who, prog);
  if (!ok) fail('ليس لديك صلاحية على هذا المشروع', 'perm');
  return prog;
}
function* staffName(id) { if (!id) return null; const s = yield DB.get('staff', id); return s ? publicStaff(s) : null; }

// ——— القوائم ———
function* apiProjects(p) {
  const who = p.who;
  const regs = yield DB.all('regs');
  const roles = yield DB.all('roles');
  const staff = {}; (yield DB.all('staff')).forEach(function (s) { staff[s.id] = s; });
  const list = (yield* allPrograms()).filter(function (x) { return x.kind === 'project' && canSeeProject(who, x); });
  const out = list.map(function (x) {
    const rr = regs.filter(function (r) { return r.programId === x.id; });
    const by = {}; rr.forEach(function (r) { by[r.status] = (by[r.status] || 0) + 1; });
    const ro = roles.filter(function (r) { return r.projectId === x.id; });
    return { id: x.id, name: x.name, projStatus: x.projStatus || PROJECT.DRAFT, state: x.state, gherasProgram: x.gherasProgram, size: x.size,
      startDate: x.startDate, endDate: x.endDate, location: x.location, image: x.image,
      manager: staff[x.managerId] ? staff[x.managerId].name : '', managerId: x.managerId, deputy: staff[x.deputyId] ? staff[x.deputyId].name : '', deputyId: x.deputyId,
      roles: ro.length, seats: ro.reduce(function (a, r) { return a + num(r.count); }, 0), regs: rr.length, byStatus: by,
      mine: x.managerId === who.id ? 'manager' : x.deputyId === who.id ? 'deputy' : '', updated: x.updated, submittedAt: x.submittedAt, returnNote: x.returnNote };
  }).sort(function (a, b) { return String(b.updated || '').localeCompare(String(a.updated || '')); });
  const s = yield* settings();
  return { projects: out, gherasPrograms: s.gherasPrograms, sizes: SIZES, canCreate: has(who, 'admin') || who.roles.indexOf('pm') >= 0 };
}

function* apiProjectGet(p) {
  const prog = yield* projectFor(p.who, p.id, 'view');
  const o = publicProgram(prog, yield DB.all('regs'));
  if (isManager(p.who, prog) && prog.inviteCode) o.inviteLink = yield* inviteLink(prog);
  const roles = (yield* projectRoles(prog.id)).map(publicRole);
  const regs = (yield DB.find('regs', { programId: prog.id })).map(function (r) {
    const x = lightReg(r); x.roleId = r.roleId; x.pmAt = r.pmAt; x.sentAt = r.sentAt; return x;
  });
  roles.forEach(function (r) { r.taken = regs.filter(function (x) { return x.roleId === r.id && [STATUS.REJECTED, STATUS.ENDED].indexOf(x.status) < 0; }).length; });
  const s = yield* settings();
  return { project: o, roles: roles, regs: isProjectStaff(p.who, prog) || has(p.who, 'admin') ? regs : [],
    manager: yield* staffName(prog.managerId), deputy: yield* staffName(prog.deputyId), totals: scheduleTotals(prog), scheduleText: scheduleText(prog.schedule),
    can: { manage: isManager(p.who, prog), edit: canEditProject(p.who, prog), admin: has(p.who, 'admin'), staff: isProjectStaff(p.who, prog) },
    gherasPrograms: s.gherasPrograms, sizes: SIZES };
}
function canEditProject(who, prog) {
  if (has(who, 'admin')) return true;
  return isManager(who, prog) && PROJECT_EDITABLE.indexOf(prog.projStatus || PROJECT.DRAFT) >= 0;
}
function* inviteLink(prog) { return ((yield* siteBase()) || '') + 'index.html#j=' + prog.inviteCode; }

// ——— الحفظ ———
function cleanGeo(g) {
  if (!g || g.lat === '' || g.lat == null) return null;
  const lat = num(g.lat, NaN), lng = num(g.lng, NaN), radius = Math.round(num(g.radius, 150));
  if (!(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) fail('إحداثيات الموقع غير صحيحة');
  if (!(radius >= 20 && radius <= 5000)) fail('نصف قطر النطاق بين ٢٠ و٥٠٠٠ متر');
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, radius: radius, label: str(g.label, 120) };
}
function* apiProjectSave(p) {
  const who = p.who, x = p.project || {};
  let row = x.id ? yield DB.get('programs', x.id) : null;
  if (x.id && (!row || row.kind !== 'project')) fail('المشروع غير موجود');
  const isNew = !row;
  if (isNew) { if (!has(who, 'admin') && who.roles.indexOf('pm') < 0) fail('إنشاء المشاريع لمدير المشروع أو الإدارة', 'perm'); }
  else {
    const cur = programFromRow(row);
    if (!isManager(who, cur)) fail('ليس لديك صلاحية على هذا المشروع', 'perm');
    if (!canEditProject(who, cur)) {
      // بعد طلب التنفيذ: النطاق الجغرافي وتأكيد المنتصف فقط (والباقي عبر الإدارة)
      if (cur.projStatus === PROJECT.SUBMITTED) fail('المشروع بانتظار التعميد، ولا يعدّل حتى يُعمّد أو يُعاد');
      // الحقل الغائب لا يُمسح: يتغير ما أُرسل فقط
      if ('geo' in x) row.geo = JSON.stringify(cleanGeo(x.geo));
      if ('midCheck' in x) row.midCheck = x.midCheck ? YES : NO;
      row.updated = now();
      yield DB.update('programs', row);
      yield* audit(who.name, 'تعديل نطاق المشروع', row.id, row.name);
      return { id: row.id, limited: true };
    }
  }
  const name = str(x.name, 120); if (!name) fail('اكتب اسم المشروع');
  const s = yield* settings();
  const o = row || Object.assign(blankRow('programs'), { id: yield* newId('p'), kind: 'project', order: String(yield DB.count('programs')),
    created: now(), createdBy: who.name, projStatus: PROJECT.DRAFT, state: 'مغلق', managerId: who.kind === 'staff' && who.roles.indexOf('pm') >= 0 ? who.id : '' });
  const sched = cleanSchedule(x.schedule);
  const startDate = str(x.startDate, 10), endDate = str(x.endDate, 10);
  if (startDate && endDate && endDate < startDate) fail('تاريخ النهاية قبل البداية');
  Object.assign(o, {
    name: name, desc: str(x.desc, 1500), location: str(x.location, 300), startDate: startDate, endDate: endDate,
    gender: ['الكل', 'رجال', 'نساء'].indexOf(x.gender) >= 0 ? x.gender : 'الكل', employerSig: x.employerSig ? YES : NO,
    extras: JSON.stringify((x.extras || []).filter(function (e) { return e && e.k; }).slice(0, 30).map(function (e) { return { k: str(e.k, 60), v: str(e.v, 1000) }; })),
    questions: JSON.stringify(yield* cleanQuestions(x.questions)),
    image: /^data:image\/(jpeg|png|webp);base64,/.test(x.image || '') && x.image.length < 49000 ? x.image : '',
    platform: JSON.stringify(cleanPlatform(x.platform)),
    gherasProgram: s.gherasPrograms.indexOf(x.gherasProgram) >= 0 ? x.gherasProgram : '',
    size: SIZES.indexOf(x.size) >= 0 ? x.size : '',
    schedule: JSON.stringify(sched), geo: JSON.stringify(cleanGeo(x.geo)), midCheck: x.midCheck ? YES : NO,
    updated: now()
  });
  // الحقول المشتقة لواجهة المرحلة الأولى والمنصة الوطنية
  const pr = programFromRow(o);
  const tot = scheduleTotals(pr);
  o.days = sched.map(function (d) { return DAYS[d.day]; }).join('، ');
  o.timeFrom = sched.length ? minToTime(Math.min.apply(null, sched.map(function (d) { return timeToMin(d.from); }))) : '';
  o.timeTo = sched.length ? minToTime(Math.max.apply(null, sched.map(function (d) { return timeToMin(d.from) + Math.round(d.hours * 60); }))) : '';
  o.hours = tot.hours ? String(tot.hours) : '';
  // الأدوار
  const roles = yield* saveRoles(o.id, x.roles, tot.hours, isNew);
  o.seats = String(roles.reduce(function (a, r) { return a + num(r.count); }, 0) || '');
  yield* applyTemplate(o, p, name);
  if (isNew) yield DB.insert('programs', o); else yield DB.update('programs', o);
  yield Cache.del('config');
  yield* audit(who.name, isNew ? 'إنشاء مشروع' : 'تعديل مشروع', o.id, name);
  return { id: o.id };
}
function* saveRoles(projectId, list, totalHours, isNew) {
  list = Array.isArray(list) ? list.slice(0, 40) : [];
  const old = isNew ? [] : yield* projectRoles(projectId);
  const keep = {}, out = [];
  for (let i = 0; i < list.length; i++) {
    const x = list[i] || {};
    const title = str(x.title, 120); if (!title) fail('اكتب اسم الدور رقم ' + toAr(i + 1));
    const count = Math.round(num(x.count)); if (!(count >= 1 && count <= 5000)) fail('عدد المتطوعين في دور «' + title + '» غير صحيح');
    const hours = x.hours === '' || x.hours == null ? totalHours : round2(num(x.hours));
    if (!(hours >= 0 && hours <= 5000)) fail('ساعات دور «' + title + '» غير صحيحة');
    const transport = round2(num(x.transport)), meal = round2(num(x.meal)), hourRate = round2(num(x.hourRate));
    if (hourRate < 0 || hourRate > 1000) fail('أجر الساعة في دور «' + title + '» غير صحيح');
    if (transport < 0 || meal < 0 || transport > 100000 || meal > 100000) fail('تكاليف دور «' + title + '» غير صحيحة');
    let r = x.id ? old.filter(function (o) { return o.id === x.id; })[0] : null;
    const isNewRole = !r;
    r = r || Object.assign(blankRow('roles'), { id: yield* newId('r'), projectId: projectId });
    Object.assign(r, { order: String(i), title: title, count: String(count), hours: String(hours || ''), tasks: str(x.tasks, 2000),
      transport: String(transport || ''), meal: String(meal || ''), costBasis: COST_BASIS.indexOf(x.costBasis) >= 0 ? x.costBasis : 'day',
      childContact: x.childContact ? YES : NO, hourRate: String(hourRate || ''), updated: now() });
    if (isNewRole) yield DB.insert('roles', r); else yield DB.update('roles', r);
    keep[r.id] = 1; out.push(r);
  }
  const gone = old.filter(function (o) { return !keep[o.id]; });
  if (gone.length) {
    const regs = yield DB.find('regs', { programId: projectId });
    for (let i = 0; i < gone.length; i++) {
      if (regs.some(function (r) { return r.roleId === gone[i].id && r.status !== STATUS.REJECTED; })) fail('لا يمكن حذف دور «' + gone[i].title + '» وفيه متطوعون');
      yield DB.remove('roles', gone[i].id);
    }
  }
  return out;
}

// ——— مدير المشروع ونائبه ———
function* apiProjectSetManager(p) {
  need(p.who, ['admin']);
  const prog = yield* projectFor(p.who, p.id, 'manage');
  const row = yield DB.get('programs', prog.id);
  const person = yield* personFromPick(p.pick);
  const st = yield* ensureStaff(person, 'pm', 'مدير مشروع');
  row.managerId = st.id; row.updated = now();
  if (row.deputyId === st.id) row.deputyId = '';
  yield DB.update('programs', row);
  yield* audit(p.who.name, 'تعيين مدير مشروع', row.id, st.name);
  const link = yield* magicLink(st.id, 'project', row.id, 14);
  yield* notify(st, 'staff_alert', [firstName(st.name), 'عُيّنت مديرا لمشروع، أكمل بياناته وأدواره ثم اطلب التنفيذ', row.name, link], { link: link, linkText: 'فتح المشروع', ref: row.id });
  return { manager: publicStaff(st) };
}
function* apiProjectSetDeputy(p) {
  const prog = yield* projectFor(p.who, p.id, 'manage');
  const row = yield DB.get('programs', prog.id);
  if (!p.pick) { row.deputyId = ''; row.updated = now(); yield DB.update('programs', row); yield* audit(p.who.name, 'إزالة نائب', row.id, row.name); return { deputy: null }; }
  const person = yield* personFromPick(p.pick);
  const st = yield* ensureStaff(person, 'deputy', 'نائب مدير مشروع');
  if (st.id === row.managerId) fail('النائب لازم يختلف عن مدير المشروع');
  row.deputyId = st.id; row.updated = now();
  yield DB.update('programs', row);
  yield* audit(p.who.name, 'تعيين نائب', row.id, st.name);
  const link = yield* magicLink(st.id, 'project', row.id, 14);
  yield* notify(st, 'staff_alert', [firstName(st.name), 'اختارك ' + (p.who.name || 'مدير المشروع') + ' نائبا له', row.name, link], { link: link, linkText: 'فتح المشروع', ref: row.id });
  return { deputy: publicStaff(st) };
}

// ——— طلب التنفيذ والتعميد ———
function projectMissing(prog, roles) {
  const m = [];
  if (!prog.desc) m.push('الوصف');
  if (!prog.location) m.push('المكان');
  if (!prog.startDate || !prog.endDate) m.push('التاريخ');
  if (!prog.schedule.length) m.push('ساعات الأيام');
  if (!prog.gherasProgram) m.push('برنامج غراس');
  if (!prog.size) m.push('حجم المبادرة');
  if (!roles.length) m.push('دور واحد على الأقل');
  const pl = prog.platform || {};
  if (!pl.mainField || !pl.subField) m.push('مجال التطوع في بيانات المنصة');
  if (prog.schedule.length && !projectSessions(prog).length) m.push('لا توجد أيام دوام بين التاريخين');
  if (!prog.managerId) m.push('مدير المشروع');
  return m;
}
function* apiProjectSubmit(p) {
  const prog = yield* projectFor(p.who, p.id, 'manage');
  if (PROJECT_EDITABLE.indexOf(prog.projStatus || PROJECT.DRAFT) < 0) fail('المشروع ' + prog.projStatus);
  const roles = yield* projectRoles(prog.id);
  const miss = projectMissing(prog, roles);
  if (miss.length) fail('أكمل قبل طلب التنفيذ: ' + miss.join('، '));
  const row = yield DB.get('programs', prog.id);
  row.projStatus = PROJECT.SUBMITTED; row.submittedAt = now(); row.returnNote = ''; row.updated = now();
  yield DB.update('programs', row);
  yield* audit(p.who.name, 'طلب تنفيذ مشروع', row.id, row.name);
  const tot = scheduleTotals(prog);
  const cost = roles.reduce(function (a, r) { return a + num(r.count); }, 0);
  yield* mailAdmin('طلب تنفيذ مشروع: ' + row.name, 'مشروع بانتظار التعميد',
    '<p>طلب <strong>' + h(p.who.name) + '</strong> تنفيذ مشروع <strong>' + h(row.name) + '</strong> (' + h(prog.gherasProgram) + ').</p>' +
    '<p>' + fmtDate(prog.startDate) + ' — ' + fmtDate(prog.endDate) + '، ' + h(scheduleText(prog.schedule)) + '، ' + toAr(tot.sessions) + ' يوم دوام، ' + toAr(cost) + ' متطوع في ' + toAr(roles.length) + ' أدوار.</p>');
  yield* alertStaffRole('admin', 'مشروع بانتظار التعميد', row);
  return { projStatus: row.projStatus };
}
function* apiProjectDecide(p) {
  need(p.who, ['admin']);
  const prog = yield* projectFor(p.who, p.id, 'manage');
  if (prog.projStatus !== PROJECT.SUBMITTED) fail('المشروع ليس بانتظار التعميد');
  const row = yield DB.get('programs', prog.id);
  if (p.decision === 'approve') {
    row.projStatus = PROJECT.APPROVED; row.state = 'مفتوح'; row.projApprovedAt = now(); row.projApprovedBy = p.who.name;
    if (!row.inviteCode) row.inviteCode = (yield* newToken()).slice(0, 12);
  } else if (p.decision === 'return') {
    const note = str(p.note, 1500); if (!note) fail('اكتب ملاحظة الإعادة');
    row.projStatus = PROJECT.RETURNED; row.returnNote = note;
  } else fail('قرار غير معروف');
  row.updated = now();
  yield DB.update('programs', row);
  yield Cache.del('config');
  yield* audit(p.who.name, p.decision === 'approve' ? 'تعميد مشروع' : 'إعادة مشروع', row.id, row.name + (row.returnNote && p.decision !== 'approve' ? ' — ' + row.returnNote : ''));
  const fresh = programFromRow(row);
  if (p.decision === 'approve') yield* alertProjectManagers(fresh, 'عُمّد المشروع، وصار رابط الدعوة جاهزا لإرساله للمتطوعين');
  else yield* alertProjectManagers(fresh, 'أُعيد المشروع للتعديل: ' + row.returnNote.slice(0, 200));
  return { projStatus: row.projStatus, inviteLink: row.inviteCode ? yield* inviteLink(fresh) : '' };
}
function* apiProjectClose(p) {
  need(p.who, ['admin']);
  const prog = yield* projectFor(p.who, p.id, 'manage');
  const row = yield DB.get('programs', prog.id);
  if (p.reopen) { if (row.projStatus !== PROJECT.CLOSED) fail('المشروع ليس منتهيا'); row.projStatus = PROJECT.APPROVED; row.state = 'مفتوح'; }
  else { row.projStatus = PROJECT.CLOSED; row.state = 'مغلق'; }
  row.updated = now();
  yield DB.update('programs', row);
  yield Cache.del('config');
  yield* audit(p.who.name, p.reopen ? 'إعادة فتح مشروع' : 'إنهاء مشروع', row.id, row.name);
  return { projStatus: row.projStatus };
}
// فتح التسجيل وإغلاقه مؤقتا (بعد التعميد)
function* apiProjectState(p) {
  const prog = yield* projectFor(p.who, p.id, 'manage');
  if (prog.projStatus !== PROJECT.APPROVED) fail('يفتح التسجيل بعد التعميد');
  const row = yield DB.get('programs', prog.id);
  row.state = p.open ? 'مفتوح' : 'مغلق'; row.updated = now();
  yield DB.update('programs', row);
  yield Cache.del('config');
  return { state: row.state };
}

// ——— نسخ مشروع سابق ———
function* apiProjectClone(p) {
  const who = p.who;
  if (!has(who, 'admin') && who.roles.indexOf('pm') < 0) fail('النسخ لمدير المشروع أو الإدارة', 'perm');
  const src = yield DB.get('programs', p.id);
  if (!src || src.kind !== 'project') fail('المشروع غير موجود');
  const sp = programFromRow(src);
  if (!isManager(who, sp) && !has(who, 'admin')) fail('تنسخ مشاريعك فقط', 'perm');
  const o = clone(src);
  Object.assign(o, { id: yield* newId('p'), order: String(yield DB.count('programs')), name: str(src.name + ' (نسخة)', 120),
    projStatus: PROJECT.DRAFT, state: 'مغلق', startDate: '', endDate: '', hours: '', inviteCode: '', submittedAt: '', projApprovedAt: '', projApprovedBy: '',
    returnNote: '', clonedFrom: src.id, createdBy: who.name, created: now(), updated: now(), deputyId: src.deputyId,
    managerId: who.kind === 'staff' && who.roles.indexOf('pm') >= 0 ? who.id : src.managerId });
  yield DB.insert('programs', o);
  const roles = yield* projectRoles(src.id);
  for (let i = 0; i < roles.length; i++) {
    const r = clone(roles[i]); r.id = yield* newId('r'); r.projectId = o.id; r.updated = now();
    yield DB.insert('roles', r);
  }
  yield* audit(who.name, 'نسخ مشروع', o.id, 'من ' + src.name);
  return { id: o.id };
}

// ——— التنبيهات ———
function* alertProjectManagers(prog, what) {
  const ids = [prog.managerId, prog.deputyId].filter(Boolean);
  for (let i = 0; i < ids.length; i++) {
    const st = yield DB.get('staff', ids[i]);
    if (!st || st.active === NO) continue;
    const link = yield* magicLink(st.id, 'project', prog.id, 7);
    yield* notify(st, 'staff_alert', [firstName(st.name), what, prog.name, link], { link: link, linkText: 'فتح المشروع', ref: prog.id });
  }
}
function* alertStaffRole(role, what, row) {
  const list = (yield* staffList()).filter(function (s) { return staffRoles(s).indexOf(role) >= 0; });
  for (let i = 0; i < list.length; i++) {
    const link = yield* magicLink(list[i].id, 'project', row.id, 7);
    yield* notify(list[i], 'staff_alert', [firstName(list[i].name), what, row.name, link], { link: link, linkText: 'فتح المشروع', ref: row.id });
  }
}

route('projects', apiProjects, ['pm', 'deputy', 'programs', 'exec', 'finance', 'platform']);
route('projectGet', apiProjectGet, ['pm', 'deputy', 'programs', 'exec', 'finance', 'platform']);
route('projectSave', apiProjectSave, ['pm']);
route('projectSetManager', apiProjectSetManager, ['admin']);
route('projectSetDeputy', apiProjectSetDeputy, ['pm']);
route('projectSubmit', apiProjectSubmit, ['pm']);
route('projectDecide', apiProjectDecide, ['admin']);
route('projectClose', apiProjectClose, ['admin']);
route('projectState', apiProjectState, ['pm']);
route('projectClone', apiProjectClone, ['pm']);
