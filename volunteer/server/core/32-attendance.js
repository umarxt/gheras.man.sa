/* الجزء الثالث: الحضور.
 * - نطاق جغرافي لكل مشروع، والتحضير الذاتي من داخله فقط: من ٢٠ دقيقة قبل الموعد إلى ١٠ دقائق بعده (من الإعدادات).
 * - تسجيل الخروج: تنبيه على الجوال عند نهاية الدوام ومهلة ١٠ دقائق، وتأكيد منتصف الدوام إذا فعّله مدير المشروع.
 * - تحضير يدوي من مدير المشروع أو نائبه، بملاحظة.
 * - الساعات تحسب من الموعد المجدول لكل يوم (لا من وقت الوصول)، وضمن سقف غراس الشهري لكل متطوع في كل مشاريعه.
 * - تقرير أسبوعي للمتطوع.
 * كل الوصول للبيانات عبر DB، والمهام المجدولة عبر job() — فلا يتغير شيء هنا عند النقل. */

const ATT = { IN: 'حاضر الآن', DONE: 'مكتمل', REVIEW: 'بانتظار تأكيد المدير', ABSENT: 'غائب' };
const ATT_SELF = 'ذاتي', ATT_MANUAL = 'يدوي', ATT_AUTO = 'تلقائي';

// ——— الدورة (فترة السقف والمسير) ———
// cycle: من يوم البداية (٢١) إلى اليوم السابق له في الشهر التالي (٢٠) | month: الشهر الميلادي
// معرف الدورة = شهر نهايتها (yyyy-MM)
function cycleOf(date, s) {
  const m = String(date).match(/^(\d{4})-(\d{2})-(\d{2})/);
  let y = +m[1], mo = +m[2];
  const ym = function (yy, mm) { while (mm > 12) { mm -= 12; yy++; } while (mm < 1) { mm += 12; yy--; } return yy + '-' + pad2(mm); };
  if (s.capPeriod === 'month') {
    const start = ym(y, mo) + '-01', end = addDays(ym(y, mo + 1) + '-01', -1);
    return { id: ym(y, mo), start: start, end: end };
  }
  const sd = s.cycleStartDay || 21;
  if (+m[3] < sd) mo -= 1;
  const start = ym(y, mo) + '-' + pad2(sd), end = addDays(ym(y, mo + 1) + '-' + pad2(sd), -1);
  return { id: end.slice(0, 7), start: start, end: end };
}
function* capUsed(nid, cyc, excludeId) {
  return round2((yield DB.find('attendance', { nationalId: String(nid) })).filter(function (a) {
    return a.id !== excludeId && a.date >= cyc.start && a.date <= cyc.end;
  }).reduce(function (t, a) { return t + num(a.hours); }, 0));
}
// يقص الساعات عند سقف غراس الشهري
function* applyCap(row, hours) {
  const s = yield* settings();
  const cyc = cycleOf(row.date, s);
  const used = yield* capUsed(row.nationalId, cyc, row.id);
  const left = Math.max(0, round2(s.monthlyCap - used));
  if (hours > left) return { hours: left, note: 'قُصّت إلى سقف غراس (' + toAr(s.monthlyCap) + ' ساعة في الدورة)' };
  return { hours: hours, note: '' };
}
// ربع ساعة للأسفل
function quarter(h) { return Math.max(0, Math.floor(h * 4 + 1e-9) / 4); }

// ——— الموقع ———
function distanceM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
// في بيئة الاختبار: الموقع المحاكى (من لوحة المحاكاة) يحل محل موقع الجهاز
function positionFrom(p) {
  if (isTest() && SIM && SIM.lat != null && SIM.lng != null) return { lat: Number(SIM.lat), lng: Number(SIM.lng), acc: 5, sim: true };
  const lat = Number(p.lat), lng = Number(p.lng);
  if (!isFinite(lat) || !isFinite(lng) || (!lat && !lng)) fail('ما وصلنا موقعك. شغّل خدمة الموقع واسمح للمتصفح باستخدامها، ثم حاول مرة أخرى');
  return { lat: lat, lng: lng, acc: Math.max(0, num(p.acc)) };
}
function* assertInside(prog, pos) {
  const g = prog.geo;
  if (!g || !isFinite(Number(g.lat))) fail('لم يحدد مدير المشروع نطاق الحضور بعد، تواصل معه');
  const s = yield* settings();
  if (pos.acc > 300) fail('دقة الموقع ضعيفة (' + toAr(Math.round(pos.acc)) + ' متر). اقترب من نافذة أو شغّل الموقع الدقيق وحاول مرة أخرى');
  const d = distanceM({ lat: Number(g.lat), lng: Number(g.lng) }, pos);
  const allow = num(g.radius) + Math.min(pos.acc, s.geoTolerance);
  if (d > allow) fail('أنت خارج نطاق الحضور (' + (g.label ? g.label + '، ' : '') + 'تبعد ' + toAr(Math.round(d)) + ' متر). التحضير من داخل الموقع فقط');
  return Math.round(d);
}
const geoText = function (pos, d) { return round6(pos.lat) + ',' + round6(pos.lng) + (pos.acc ? ' ±' + Math.round(pos.acc) : '') + (d != null ? ' (' + d + 'م)' : '') + (pos.sim ? ' محاكاة' : ''); };
function round6(n) { return Math.round(n * 1e6) / 1e6; }

// ——— مواعيد اليوم وحالتها ———
function sessKey(s) { return s.kind === 'task' ? 't:' + s.taskId : 'day'; }
function rowKey(a) { return a.kind === 'task' ? 't:' + a.taskId : 'day'; }
function* dayState(r, prog, date) {
  const s = yield* settings();
  const sessions = yield* volunteerSessions(r, prog, date, date);
  const rows = (yield DB.find('attendance', { regId: r.regId })).filter(function (a) { return a.date === date; });
  const t = nowMs();
  return sessions.map(function (x) {
    const start = toMs(date, x.from), end = start + Math.round(x.hours * 60) * 60000, mid = start + Math.round(x.hours * 30) * 60000;
    const row = rows.filter(function (a) { return rowKey(a) === sessKey(x); })[0] || null;
    const o = { date: date, from: x.from, to: x.to, hours: x.hours, kind: x.kind, taskId: x.taskId || '', title: x.title || '',
      opensAt: start - s.checkInBefore * 60000, closesAt: start + s.checkInAfter * 60000, startAt: start, endAt: end, graceUntil: end + s.checkoutGrace * 60000,
      midCheck: !!prog.midCheck, midFrom: mid, midTo: mid + s.midWindow * 60000,
      row: row ? { id: row.id, status: row.status, inAt: row.inAt, outAt: row.outAt, midAt: row.midAt, hours: num(row.hours), method: row.method, note: row.note } : null, can: '' };
    if (!row && t >= o.opensAt && t <= o.closesAt) o.can = 'in';
    else if (row && row.status === ATT.IN) {
      if (o.midCheck && !row.midAt && t >= o.midFrom && t <= o.midTo) o.can = 'mid';
      else if (t <= o.graceUntil) o.can = 'out';
    }
    return o;
  });
}
function* liveReg(token) {
  const r = yield* regByToken(token);
  if (r.status !== STATUS.APPROVED) fail('الحضور بعد اعتماد تسكينك');
  const prog = yield* getProgram(r.programId);
  if (!prog || prog.kind !== 'project') fail('التسجيل ليس في مشروع');
  if (prog.projStatus === PROJECT.CLOSED) fail('انتهى المشروع');
  return { r: r, prog: prog };
}
function* pickSession(r, prog, want) {
  const list = yield* dayState(r, prog, today());
  const x = list.filter(function (s) { return s.can === want; })[0];
  return { x: x, list: list };
}

// ——— التحضير الذاتي ———
function* apiAttIn(p) {
  const L = yield* liveReg(p.token), r = L.r, prog = L.prog;
  const pick = yield* pickSession(r, prog, 'in');
  if (!pick.x) {
    const t = nowMs(), next = pick.list.filter(function (s) { return !s.row && t < s.opensAt; })[0];
    if (pick.list.some(function (s) { return s.row && s.row.status === ATT.IN; })) fail('سجّلت حضورك من قبل');
    if (next) fail('التحضير يفتح الساعة ' + fmtTime(minToTime(rParts(next.opensAt).H * 60 + rParts(next.opensAt).M)) + ' (قبل الموعد بـ ' + toAr((yield* settings()).checkInBefore) + ' دقيقة)');
    if (pick.list.length) fail('انتهت مهلة التحضير لموعد اليوم. تواصل مع مدير المشروع ليحضّرك يدويا');
    fail('لا يوجد عندك موعد اليوم');
  }
  const pos = positionFrom(p);
  const d = yield* assertInside(prog, pos);
  const x = pick.x;
  yield Lock.on();
  try {
    const dup = (yield DB.find('attendance', { regId: r.regId })).some(function (a) { return a.date === x.date && rowKey(a) === sessKey(x); });
    if (dup) fail('سجّلت حضورك من قبل');
    yield DB.insert('attendance', Object.assign(blankRow('attendance'), { id: yield* newId('at'), regId: r.regId, nationalId: r.nationalId, projectId: prog.id,
      date: x.date, kind: x.kind, taskId: x.taskId, schedFrom: x.from, schedTo: x.to, schedHours: String(x.hours), inAt: now(), inGeo: geoText(pos, d),
      method: ATT_SELF, status: ATT.IN, hours: '0', updated: now(), alerts: '{}' }));
  } finally { yield Lock.off(); }
  return { ok: true, at: now(), until: x.to };
}
function* openRow(r, x) {
  const row = yield DB.get('attendance', x.row.id);
  if (!row || row.status !== ATT.IN) fail('لا يوجد حضور مفتوح');
  return row;
}
function* apiAttMid(p) {
  const L = yield* liveReg(p.token), r = L.r, prog = L.prog;
  const pick = yield* pickSession(r, prog, 'mid');
  if (!pick.x) fail('تأكيد منتصف الدوام غير متاح الآن');
  const pos = positionFrom(p);
  const d = yield* assertInside(prog, pos);
  const row = yield* openRow(r, pick.x);
  row.midAt = now(); row.updated = now();
  row.midGeo = geoText(pos, d);
  yield DB.update('attendance', row);
  return { ok: true };
}
function* apiAttOut(p) {
  const L = yield* liveReg(p.token), r = L.r, prog = L.prog;
  const list = yield* dayState(r, prog, today());
  const x = list.filter(function (s) { return s.row && s.row.status === ATT.IN; })[0];
  if (!x) {
    if (list.some(function (s) { return s.row && s.row.status === ATT.REVIEW; })) fail('انتهت مهلة تسجيل الخروج. يراجع مدير المشروع حضورك');
    fail('لا يوجد حضور مفتوح لتسجيل خروجه');
  }
  if (nowMs() > x.graceUntil) fail('انتهت مهلة تسجيل الخروج. يراجع مدير المشروع حضورك');
  const pos = positionFrom(p);
  const d = yield* assertInside(prog, pos);
  const row = yield* openRow(r, x);
  row.outAt = now(); row.outGeo = geoText(pos, d); row.updated = now();
  yield* finishSelf(row, x, prog);
  yield DB.update('attendance', row);
  return { ok: true, status: row.status, hours: num(row.hours) };
}
// الساعات من الموعد المجدول: من بدايته إلى الخروج (أو نهايته إن خرج بعدها)، بربع الساعة
function* finishSelf(row, x, prog) {
  const out = Math.min(stampMs(row.outAt), x.endAt);
  let h = quarter((out - x.startAt) / 3600000);
  h = Math.min(h, num(row.schedHours));
  const notes = [];
  if (stampMs(row.outAt) < x.endAt) notes.push('خرج قبل نهاية الدوام');
  if (prog.midCheck && !row.midAt) {
    row.status = ATT.REVIEW; row.hours = '0';
    notes.push('لم يؤكد منتصف الدوام');
  } else {
    const c = yield* applyCap(row, h);
    row.hours = String(c.hours); row.status = ATT.DONE;
    if (c.note) notes.push(c.note);
  }
  if (notes.length) row.note = [row.note].concat(notes).filter(Boolean).join(' — ');
}

// ——— مدير المشروع: كشف اليوم والتحضير اليدوي ———
function* apiAttSheet(p) {
  const prog = yield* projectFor(p.who, p.projectId, 'staff');
  const days = projectSessions(prog).map(function (x) { return x.date; });
  // بلا تاريخ: اليوم إن كان يوم دوام، وإلا آخر يوم دوام مضى، وإلا أول يوم
  const t0 = today();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? p.date : days.indexOf(t0) >= 0 ? t0 : (days.filter(function (d) { return d < t0; }).pop() || days[0] || t0);
  const regs = (yield DB.find('regs', { programId: prog.id })).filter(function (r) { return r.status === STATUS.APPROVED; });
  const out = [];
  for (let i = 0; i < regs.length; i++) {
    const st = yield* dayState(regs[i], prog, date);
    st.forEach(function (x) { out.push({ regId: regs[i].regId, name: regs[i].name, roleTitle: regs[i].roleTitle, session: x }); });
  }
  const s = yield* settings();
  return { date: date, today: today(), rows: out, days: days, editable: date <= today() && !(yield* attendanceLocked(prog.id, date)), cycle: cycleOf(date, s), cap: s.monthlyCap };
}
function* apiAttManual(p) {
  const r = yield* regById(p.regId);
  yield* assertRegAccess(p.who, r);
  if (r.status !== STATUS.APPROVED) fail('المتطوع غير معتمد في المشروع');
  const prog = yield* getProgram(r.programId);
  const date = str(p.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('حدد التاريخ');
  if (date > today()) fail('لا يحضّر يوم لم يأت بعد');
  if (yield* attendanceLocked(prog.id, date)) fail('اعتُمد مسير هذه الفترة، فلا يعدل حضورها');
  const x = (yield* dayState(r, prog, date)).filter(function (s) { return sessKey(s) === (p.taskId ? 't:' + p.taskId : 'day'); })[0];
  if (!x) fail('لا يوجد موعد لهذا المتطوع في هذا التاريخ');
  const note = str(p.note, 500);
  const present = p.present !== false && p.present !== 'false';
  if (x.row && x.row.method === ATT_SELF && !note) fail('اكتب سبب تعديل تحضير المتطوع الذاتي');
  let h = 0;
  if (present) {
    const f = timeToMin(p.from || x.from), t = timeToMin(p.to || x.to), sf = timeToMin(x.from), stt = timeToMin(x.to);
    if (f == null || t == null || t <= f) fail('وقت الحضور غير صحيح');
    h = quarter((Math.min(t, stt) - Math.max(f, sf)) / 60);
    if (!(h > 0)) fail('وقت الحضور خارج الموعد المجدول (' + fmtTime(x.from) + ' إلى ' + fmtTime(x.to) + ')');
  }
  let row = x.row ? yield DB.get('attendance', x.row.id) : null;
  const isNew = !row;
  row = row || Object.assign(blankRow('attendance'), { id: yield* newId('at'), regId: r.regId, nationalId: r.nationalId, projectId: prog.id, date: date,
    kind: x.kind, taskId: x.taskId, schedFrom: x.from, schedTo: x.to, schedHours: String(x.hours), alerts: '{}' });
  row.method = ATT_MANUAL; row.by = p.who.name; row.updated = now();
  const notes = [note];
  if (present) {
    const c = yield* applyCap(row, h);
    row.status = ATT.DONE; row.hours = String(c.hours);
    if (c.note) notes.push(c.note);
    if (!row.inAt) row.inAt = date + ' ' + (p.from || x.from);
    if (!row.outAt) row.outAt = date + ' ' + (p.to || x.to);
  } else { row.status = ATT.ABSENT; row.hours = '0'; }
  row.note = notes.filter(Boolean).join(' — ');
  if (isNew) yield DB.insert('attendance', row); else yield DB.update('attendance', row);
  yield* audit(p.who.name, present ? 'تحضير يدوي' : 'تغييب', r.regId, date + ' ' + row.hours + ' ساعة' + (note ? ' — ' + note : ''));
  return { status: row.status, hours: num(row.hours) };
}

// الساعات المحتسبة لكل متطوع (برقم الهوية) — لسجل المتطوعين
function* creditedHoursByVolunteer() {
  const out = {};
  (yield DB.all('attendance')).forEach(function (a) { if (num(a.hours) > 0) out[a.nationalId] = round2((out[a.nationalId] || 0) + num(a.hours)); });
  return out;
}

// ——— المهام المجدولة ———
// كل دقيقة (أو كل تشغيل للمؤقت): تنبيه الخروج والمنتصف، ووسم من فاتته المهلة
job({ name: 'attendance_tick', label: 'تنبيهات الخروج ومنتصف الدوام', due: function (c) { return now(c.ms); }, run: function* (c) {
  const open = yield DB.find('attendance', { status: ATT.IN });
  if (!open.length) return '';
  const s = c.s, t = c.ms, flagged = {}, sent = [];
  const progs = {}, regs = {};
  for (let i = 0; i < open.length; i++) {
    const a = open[i];
    const prog = progs[a.projectId] || (progs[a.projectId] = yield* getProgram(a.projectId));
    const r = regs[a.regId] || (regs[a.regId] = yield DB.get('regs', a.regId));
    if (!prog || !r) continue;
    const start = toMs(a.date, a.schedFrom), end = start + Math.round(num(a.schedHours) * 60) * 60000, mid = start + Math.round(num(a.schedHours) * 30) * 60000;
    const al = J(a.alerts, {});
    let dirty = false;
    const link = yield* trackLink(r);
    if (prog.midCheck && !a.midAt && t >= mid && !al.mid && t < end) {
      yield* notify({ phone: r.phone, email: r.email, name: r.name }, 'mid_check', [firstName(r.name), prog.name, s.midWindow, link], { ref: r.regId, link: link, linkText: 'أكّد وجودك' });
      al.mid = now(); dirty = true; sent.push('mid ' + r.regId);
    }
    if (t >= end && !al.out) {
      yield* notify({ phone: r.phone, email: r.email, name: r.name }, 'checkout_reminder', [firstName(r.name), prog.name, s.checkoutGrace, link], { ref: r.regId, link: link, linkText: 'سجّل خروجك' });
      al.out = now(); dirty = true; sent.push('out ' + r.regId);
    }
    if (t > end + s.checkoutGrace * 60000) {
      a.status = ATT.REVIEW; a.hours = '0';
      a.note = [a.note, 'لم يسجل الخروج خلال المهلة'].filter(Boolean).join(' — ');
      dirty = true;
      (flagged[prog.id] = flagged[prog.id] || []).push(r.name);
    }
    if (dirty) { a.alerts = JSON.stringify(al); a.updated = now(); yield DB.update('attendance', a); }
  }
  const ids = Object.keys(flagged);
  for (let i = 0; i < ids.length; i++) yield* alertProjectManagers(progs[ids[i]], 'حضور بانتظار تأكيدك (لم يسجل الخروج): ' + flagged[ids[i]].join('، '));
  return sent.length + ' تنبيه، ' + ids.length + ' مشروع فيه حضور للمراجعة';
} });
// نهاية اليوم: من لم يحضر موعده يسجل غائبا (اليوم والأمس، احتياطا لو فات تشغيل)
job({ name: 'attendance_absent', label: 'تسجيل الغياب نهاية اليوم', due: function (c) { return c.p.H >= 23 ? c.date : ''; }, run: function* (c) {
  const projects = (yield* allPrograms()).filter(function (p) { return p.kind === 'project' && p.projStatus === PROJECT.APPROVED; });
  let n = 0;
  for (let k = 0; k < projects.length; k++) {
    const prog = projects[k];
    const regs = (yield DB.find('regs', { programId: prog.id })).filter(function (r) { return r.status === STATUS.APPROVED; });
    for (let i = 0; i < regs.length; i++) {
      for (let back = 1; back >= 0; back--) {
        const date = addDays(c.date, -back);
        const st = yield* dayState(regs[i], prog, date);
        for (let j = 0; j < st.length; j++) {
          const x = st[j];
          if (x.row || nowMs() < x.graceUntil) continue;
          yield DB.insert('attendance', Object.assign(blankRow('attendance'), { id: yield* newId('at'), regId: regs[i].regId, nationalId: regs[i].nationalId, projectId: prog.id,
            date: date, kind: x.kind, taskId: x.taskId, schedFrom: x.from, schedTo: x.to, schedHours: String(x.hours), method: ATT_AUTO, status: ATT.ABSENT, hours: '0', updated: now(), alerts: '{}' }));
          n++;
        }
      }
    }
  }
  return n + ' غياب';
} });
// التقرير الأسبوعي للمتطوع
job({ name: 'weekly_report', label: 'التقرير الأسبوعي للمتطوعين', due: function (c) { return c.p.wd === c.s.weeklyDay && c.p.H >= c.s.weeklyHour ? c.date : ''; }, run: function* (c) {
  const from = addDays(c.date, -6);
  const regs = (yield DB.all('regs')).filter(function (r) { return r.status === STATUS.APPROVED && r.roleId; });
  let n = 0;
  for (let i = 0; i < regs.length; i++) {
    const r = regs[i];
    const rows = (yield DB.find('attendance', { regId: r.regId })).filter(function (a) { return a.date >= from && a.date <= c.date; });
    if (!rows.length) continue;
    const present = rows.filter(function (a) { return num(a.hours) > 0; }).length, absent = rows.filter(function (a) { return a.status === ATT.ABSENT; }).length;
    const hrs = round2(rows.reduce(function (t, a) { return t + num(a.hours); }, 0));
    const link = yield* trackLink(r);
    yield* notify({ phone: r.phone, email: r.email, name: r.name }, 'weekly_report', [firstName(r.name), arDays(present), arDays(absent), toAr(hrs) + ' ساعة', link], { ref: r.regId, link: link, linkText: 'التفاصيل' });
    n++;
  }
  return n + ' تقرير';
} });
function arDays(n) { return n === 0 ? 'لا أيام' : n === 1 ? 'يوما واحدا' : n === 2 ? 'يومين' : toAr(n) + (n <= 10 ? ' أيام' : ' يوما'); }

route('attIn', apiAttIn, 'public');
route('attOut', apiAttOut, 'public');
route('attMid', apiAttMid, 'public');
route('attSheet', apiAttSheet, ['pm', 'deputy']);
route('attManual', apiAttManual, ['pm', 'deputy']);
