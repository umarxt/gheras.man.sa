/* الجزء الخامس: لوحة الإدارة.
 * - أرقام حية لكل برنامج ومشروع وللجمعية كلها: المعتمدون، طلبات قيد المراحل، الحاضرون الآن،
 *   ساعات الدورة الجارية ونسبة الحضور، وتكلفتها التقديرية من الحضور المثبت.
 * - حالة المنصة الوطنية لكل متطوع يدويا: دُعي ← قبل الدعوة ← أُضيف، ويصدّرها مسؤول المنصة. */

const PLATFORM_ST = ['دُعي', 'قبل الدعوة', 'أُضيف'];
const PIPELINE = [STATUS.GUARDIAN, STATUS.EMPLOYER, STATUS.PM, STATUS.ASSIGNED, STATUS.PENDING, STATUS.CHANGES];

function* apiPlatformStatus(p) {
  need(p.who, ['platform']);
  const st = str(p.status, 20);
  if (st && PLATFORM_ST.indexOf(st) < 0) fail('حالة غير معروفة');
  const ids = Array.isArray(p.regIds) ? p.regIds.slice(0, 2000) : [];
  if (!ids.length) fail('اختر المتطوعين');
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    const r = yield DB.get('regs', String(ids[i]));
    if (!r || [STATUS.APPROVED, STATUS.ENDED].indexOf(r.status) < 0) continue;
    if ((r.platformStatus || '') === st) continue;
    r.platformStatus = st; r.platformUpdated = now();
    out.push(r);
  }
  if (out.length) yield DB.save('regs', out);
  yield* audit(p.who.name, 'حالة المنصة الوطنية', out.length + ' تسجيل', st || 'لم يُدعَ');
  return { updated: out.length, status: st, at: now() };
}

function platformCounts(regs) {
  const o = { none: 0 }; PLATFORM_ST.forEach(function (s) { o[s] = 0; });
  regs.forEach(function (r) { const s = r.platformStatus || ''; if (o[s] != null && s) o[s]++; else o.none++; });
  return o;
}

function* apiDashboard(p) {
  need(p.who, ['programs', 'exec', 'finance', 'platform']);
  const money = ['admin', 'programs', 'exec', 'finance'].some(function (r) { return has(p.who, r); });
  const s = yield* settings(), d = today(), cyc = cycleOf(d, s);
  const regs = yield DB.all('regs');
  const atts = (yield DB.all('attendance')).filter(function (a) { return a.date >= cyc.start && a.date <= cyc.end; });
  const progs = (yield* allPrograms()).filter(function (x) { return x.kind !== 'general' && x.state !== 'مؤرشف'; });
  const items = [];
  for (let i = 0; i < progs.length; i++) {
    const pr = progs[i], isProj = pr.kind === 'project';
    if (isProj && [PROJECT.APPROVED, PROJECT.CLOSED].indexOf(pr.projStatus) < 0) continue;
    const mine = regs.filter(function (r) { return r.programId === pr.id; });
    const ok = mine.filter(function (r) { return r.status === STATUS.APPROVED || r.status === STATUS.ENDED; });
    const it = { id: pr.id, name: pr.name, kind: isProj ? 'مشروع' : 'برنامج', gherasProgram: pr.gherasProgram || '', status: isProj ? pr.projStatus : pr.state,
      approved: ok.length, pipeline: mine.filter(function (r) { return PIPELINE.indexOf(r.status) >= 0; }).length, platform: platformCounts(ok),
      presentNow: 0, todayExpected: 0, hours: 0, present: 0, absent: 0, cost: null };
    if (isProj) {
      const pa = atts.filter(function (a) { return a.projectId === pr.id; });
      it.presentNow = pa.filter(function (a) { return a.date === d && a.status === ATT.IN; }).length;
      it.hours = round2(pa.reduce(function (t, a) { return t + num(a.hours); }, 0));
      it.present = pa.filter(function (a) { return num(a.hours) > 0 || a.status === ATT.IN; }).length;
      it.absent = pa.filter(function (a) { return a.status === ATT.ABSENT; }).length;
      if (pr.projStatus === PROJECT.APPROVED && projectSessions(pr, d, d).length) it.todayExpected = ok.filter(function (r) { return r.status === STATUS.APPROVED; }).length;
      if (money) it.cost = Math.round((yield* buildProjectLines(cyc, pr, s)).reduce(function (t, l) { return t + num(l.total); }, 0));
    }
    items.push(it);
  }
  const sum = function (k) { return items.reduce(function (t, x) { return t + (x[k] || 0); }, 0); };
  // حسب برنامج غراس (مراكز التكلفة)
  const byProgram = {};
  items.filter(function (x) { return x.kind === 'مشروع'; }).forEach(function (x) {
    const k = x.gherasProgram || 'أخرى', o = byProgram[k] = byProgram[k] || { name: k, projects: 0, approved: 0, hours: 0, cost: 0, presentNow: 0 };
    o.projects++; o.approved += x.approved; o.hours = round2(o.hours + x.hours); o.cost += x.cost || 0; o.presentNow += x.presentNow;
  });
  const okAll = regs.filter(function (r) { return r.status === STATUS.APPROVED || r.status === STATUS.ENDED; });
  const pipeline = {}; PIPELINE.forEach(function (st) { pipeline[st] = regs.filter(function (r) { return r.status === st; }).length; });
  const cycles = (yield DB.all('cycles')).sort(function (a, b) { return b.id.localeCompare(a.id); });
  const last = cycles[0] || null;
  const present = sum('present'), absent = sum('absent');
  return {
    at: now(), cycle: { id: cyc.id, title: cycleTitle(cyc.id), start: cyc.start, end: cyc.end }, money: money,
    totals: { projects: items.filter(function (x) { return x.kind === 'مشروع' && x.status === PROJECT.APPROVED; }).length,
      programs: items.filter(function (x) { return x.kind === 'برنامج'; }).length,
      volunteers: Object.keys(okAll.reduce(function (o, r) { o[r.nationalId] = 1; return o; }, {})).length, approved: okAll.length,
      pipeline: sum('pipeline'), presentNow: sum('presentNow'), todayExpected: sum('todayExpected'), hours: round2(sum('hours')),
      attendanceRate: present + absent ? Math.round(present * 100 / (present + absent)) : null, cost: money ? sum('cost') : null,
      registry: yield DB.count('volunteers') },
    pipeline: pipeline, platform: platformCounts(okAll), platformStates: PLATFORM_ST,
    byProgram: Object.keys(byProgram).map(function (k) { return byProgram[k]; }).sort(function (a, b) { return b.approved - a.approved; }),
    items: items.sort(function (a, b) { return b.presentNow - a.presentNow || b.approved - a.approved; }),
    payroll: last ? { id: last.id, title: cycleTitle(last.id), status: last.status, stage: STAGE_TEXT[last.stage] || '', payoutDate: last.payoutDate } : null
  };
}

route('platformStatus', apiPlatformStatus, ['platform']);
route('dashboard', apiDashboard, ['programs', 'exec', 'finance', 'platform']);
