/* الحسابات والدخول.
 * - رمز الإدارة (المرحلة الأولى) يبقى يعمل: صلاحية admin، ورمز موظف المنصة: صلاحية platform.
 * - الحسابات بالأسماء (مدير مشروع، نائب، المعتمدون، مسؤول المنصة…) تدخل برمز تحقق يصل الواتساب أو البريد،
 *   وتنشأ لها جلسة ٣٠ يوما. في بيئة الاختبار يظهر الرمز على الشاشة.
 * - روابط الدخول بضغطة (في رسائل الاعتماد) تفتح الجلسة مباشرة لعملية محددة. */

const SESSION_DAYS = 30;

function* staffList() { return (yield DB.all('staff')).filter(function (s) { return s.active !== NO; }); }
function staffRoles(s) { return String(s.roles || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
function publicStaff(s) { return s ? { id: s.id, name: s.name, phone: s.phone, email: s.email, nationalId: s.nationalId, roles: staffRoles(s), title: s.title, active: s.active !== NO } : null; }

// من هو صاحب الطلب؟ { kind, id, name, roles }
function* whoAmI(p) {
  if (p.admin) {
    yield* throttle('admin');
    const hc = yield* hash(String(p.admin));
    if (hc === (yield KV.get('ADMIN_HASH'))) return { kind: 'code', id: 'admin', name: 'الإدارة', roles: ['admin'] };
    const up = yield KV.get('UPLOADER_HASH');
    if (up && hc === up) return { kind: 'code', id: 'uploader', name: 'موظف منصة التطوع', roles: ['platform'] };
    yield* failed('admin'); fail('رمز الدخول غير صحيح', 'auth');
  }
  if (p.sess) {
    const t = String(p.sess);
    if (!/^[a-f0-9]{32,}$/.test(t)) fail('انتهت الجلسة، ادخل من جديد', 'auth');
    const s = yield DB.get('sessions', t);
    if (!s || stampMs(s.expires) < nowMs()) fail('انتهت الجلسة، ادخل من جديد', 'auth');
    const st = yield DB.get('staff', s.who);
    if (!st || st.active === NO) fail('الحساب غير نشط', 'auth');
    return { kind: 'staff', id: st.id, name: st.name, roles: staffRoles(st), phone: st.phone, email: st.email, nationalId: st.nationalId };
  }
  fail('سجّل الدخول أولا', 'auth');
}
function has(who, role) { return who.roles.indexOf(role) >= 0 || who.roles.indexOf('admin') >= 0; }
function need(who, roles) {
  if (who.roles.indexOf('admin') >= 0) return;
  for (let i = 0; i < roles.length; i++) if (who.roles.indexOf(roles[i]) >= 0) return;
  fail('ليس لديك صلاحية لهذه العملية', 'perm');
}

// ——— رمز التحقق ———
function* apiOtpStart(p) {
  const key = digits(p.login);
  if (!key) fail('اكتب جوالك أو رقم هويتك');
  const rl = 'otp_rl_' + key, n = Number((yield Cache.get(rl)) || 0);
  if (n >= 5) fail('طلبات كثيرة، حاول بعد ١٠ دقائق');
  yield Cache.put(rl, String(n + 1), 600);
  const st = (yield* staffList()).filter(function (s) { return s.phone === key || s.nationalId === key; })[0];
  const out = { sent: true };
  if (!st) return out; // لا نكشف وجود الحساب
  const code = String(100000 + Math.floor(Math.random() * 900000));
  yield Cache.put('otp_' + st.id, JSON.stringify({ code: code, tries: 0 }), 600);
  yield Cache.put('otp_key_' + key, st.id, 600);
  const res = yield* notify({ phone: st.phone, email: st.email, name: st.name }, 'login_code', [code], { forceWa: false });
  out.channel = res.channel;
  out.to = res.channel === 'whatsapp' ? maskPhone(st.phone) : maskEmail(st.email || '');
  if (isTest()) out.testCode = code;
  return out;
}
function* apiOtpVerify(p) {
  const key = digits(p.login), code = digits(p.code);
  const id = yield Cache.get('otp_key_' + key);
  if (!id) fail('اطلب رمزا جديدا');
  const o = J(yield Cache.get('otp_' + id), null);
  if (!o) fail('انتهت صلاحية الرمز، اطلب رمزا جديدا');
  if (o.code !== code) {
    o.tries++;
    if (o.tries >= 5) { yield Cache.del('otp_' + id); fail('محاولات كثيرة، اطلب رمزا جديدا'); }
    yield Cache.put('otp_' + id, JSON.stringify(o), 600);
    fail('الرمز غير صحيح');
  }
  yield Cache.del('otp_' + id);
  return yield* openSession(id);
}
function* openSession(staffId) {
  const st = yield DB.get('staff', staffId);
  if (!st || st.active === NO) fail('الحساب غير نشط');
  const token = yield* newToken();
  yield DB.insert('sessions', { token: token, who: st.id, kind: 'staff', created: now(), expires: now(nowMs() + SESSION_DAYS * 86400000) });
  st.lastLogin = now(); yield DB.update('staff', st);
  return { sess: token, me: publicStaff(st) };
}
function* apiLogout(p) {
  if (p.sess) { const s = yield DB.get('sessions', String(p.sess)); if (s) { s.expires = now(); yield DB.update('sessions', s); } }
  return {};
}
function* apiMe(p) {
  const w = p.who;
  const out = { me: { id: w.id, name: w.name, roles: w.roles, kind: w.kind }, env: ENV };
  return out;
}

// ——— روابط الدخول بضغطة ———
function* magicLink(staffId, purpose, ref, days) {
  const token = yield* newToken();
  yield DB.insert('links', { token: token, who: staffId, purpose: purpose, ref: ref || '', created: now(), expires: now(nowMs() + (days || 7) * 86400000), usedAt: '' });
  return ((yield* siteBase()) || '') + 'admin.html#k=' + token;
}
function* apiMagic(p) {
  const t = String(p.k || '');
  if (!/^[a-f0-9]{32,}$/.test(t)) fail('الرابط غير صحيح');
  const l = yield DB.get('links', t);
  if (!l || stampMs(l.expires) < nowMs()) fail('انتهت صلاحية الرابط، ادخل برمز التحقق');
  l.usedAt = now(); yield DB.update('links', l);
  const s = yield* openSession(l.who);
  s.purpose = l.purpose; s.ref = l.ref;
  return s;
}

// ——— إدارة الحسابات (الإدارة) ———
function* apiStaffList(p) {
  need(p.who, ['admin']);
  return { staff: (yield DB.all('staff')).map(publicStaff) };
}
function* apiSaveStaff(p) {
  need(p.who, ['admin']);
  const x = p.staff || {};
  let o = x.id ? yield DB.get('staff', x.id) : null;
  const isNew = !o;
  if (x.id && !o) fail('الحساب غير موجود');
  const name = str(x.name, 120); if (name.split(/\s+/).length < 2) fail('اكتب الاسم');
  const phone = digits(x.phone); if (!okPhone(phone)) fail('رقم الجوال غير صحيح');
  const email = str(x.email, 120).toLowerCase(); if (email && !okEmail(email)) fail('البريد غير صحيح');
  const nid = digits(x.nationalId); if (nid && !okId(nid)) fail('رقم الهوية غير صحيح');
  const roles = (x.roles || []).filter(function (r) { return ROLES[r]; });
  const dup = (yield DB.all('staff')).filter(function (s) { return s.id !== (o && o.id) && s.active !== NO && s.phone === phone; })[0];
  if (dup) fail('الجوال مستخدم لحساب آخر: ' + dup.name);
  o = o || Object.assign(blankRow('staff'), { id: yield* newId('u'), created: now(), active: YES });
  Object.assign(o, { name: name, phone: phone, email: email, nationalId: nid, roles: roles.join(','), title: str(x.title, 120), updated: now() });
  if (x.active != null) o.active = x.active ? YES : NO;
  if (isNew) yield DB.insert('staff', o); else yield DB.update('staff', o);
  yield* audit(p.who.name, isNew ? 'إضافة حساب' : 'تعديل حساب', o.id, name + ' — ' + o.roles);
  return { id: o.id };
}
// إنشاء حساب أو إضافة صلاحية لشخص من أسماء المنصة (سجل المتطوعين) أو حساب موجود
function* ensureStaff(person, role, title) {
  const all = yield DB.all('staff');
  let o = all.filter(function (s) { return (person.id && s.id === person.id) || (person.nationalId && s.nationalId === person.nationalId) || (person.phone && s.phone === person.phone); })[0];
  if (!o) {
    if (!okPhone(person.phone || '')) fail('لا يوجد جوال صحيح لهذا الشخص في المنصة');
    o = Object.assign(blankRow('staff'), { id: yield* newId('u'), name: person.name, phone: person.phone, email: person.email || '', nationalId: person.nationalId || '',
      roles: role, title: title || '', active: YES, created: now(), updated: now() });
    yield DB.insert('staff', o);
    return o;
  }
  const roles = staffRoles(o);
  if (roles.indexOf(role) < 0) roles.push(role);
  o.roles = roles.join(','); o.active = YES; o.updated = now();
  yield DB.update('staff', o);
  return o;
}
// أسماء المنصة: المتطوعون والحسابات، للبحث عند اختيار مدير مشروع أو نائب
function* apiPeopleSearch(p) {
  need(p.who, ['admin', 'pm']);
  const q = str(p.q, 60);
  if (q.length < 2) return { people: [] };
  const dq = digits(q);
  const match = function (o) { return String(o.name || '').indexOf(q) >= 0 || (dq.length >= 4 && (String(o.phone || '').indexOf(dq) >= 0 || String(o.nationalId || '').indexOf(dq) >= 0)); };
  const out = [], seen = {};
  (yield DB.all('staff')).filter(match).forEach(function (s) { seen[s.phone] = 1; out.push({ id: s.id, name: s.name, phone: maskPhone(s.phone), source: 'حساب', roles: staffRoles(s) }); });
  (yield DB.all('volunteers')).filter(match).forEach(function (v) { if (!seen[v.phone]) out.push({ nationalId: v.nationalId, name: v.name, phone: maskPhone(v.phone), source: 'متطوع' }); });
  return { people: out.slice(0, 20) };
}
function* personFromPick(pick) {
  pick = pick || {};
  if (pick.id) { const s = yield DB.get('staff', pick.id); if (s) return { id: s.id, name: s.name, phone: s.phone, email: s.email, nationalId: s.nationalId }; }
  if (pick.nationalId) { const v = yield DB.get('volunteers', digits(pick.nationalId)); if (v) return { name: v.name, phone: v.phone, email: v.email, nationalId: v.nationalId }; }
  fail('اختر شخصا من القائمة');
}

// المعتمدون الثلاثة (المرحلة الثانية): تنشأ حساباتهم بأسمائهم، والأرقام تدخل من الإعدادات
const APPROVERS = [
  ['exec', 'عمر بن سعد آل الشيخ', 'المدير التنفيذي'],
  ['programs', 'محمد بن سلمان الصفار', 'مدير إدارة البرامج والأثر التنموي'],
  ['finance', 'سلطان بن عبيد العتيبي', 'المحاسب']
];
function* seedApprovers() {
  const all = yield DB.all('staff');
  for (let i = 0; i < APPROVERS.length; i++) {
    const a = APPROVERS[i];
    if (all.some(function (s) { return staffRoles(s).indexOf(a[0]) >= 0; })) continue;
    yield DB.insert('staff', Object.assign(blankRow('staff'), { id: yield* newId('u'), name: a[1], title: a[2], roles: a[0], active: YES, created: now(), updated: now() }));
  }
}
function* approverOf(role) { return (yield* staffList()).filter(function (s) { return staffRoles(s).indexOf(role) >= 0; })[0] || null; }
