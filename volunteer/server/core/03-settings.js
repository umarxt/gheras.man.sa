/* الإعدادات القابلة للتعديل من لوحة الإدارة + الإعدادات الثابتة */
const CONFIG = {
  ADMIN_CODE: 'gheras-2026',          // رمز دخول اللوحة عند أول تركيب (يتغير من الإعدادات)
  ALERT_EMAIL: 'prog@gheras.sa',
  ROOT_FOLDER: 'تطوع غراس',
  ORG_NAME: 'جمعية غراس لتنمية الطفل',
  SENDER_NAME: 'تطوع غراس',
  MAX_FILE_MB: 10,
  WA_URL: 'https://api.kapso.ai/meta/whatsapp/v24.0/{phone_number_id}/messages',
  WA_KEY_HEADER: 'X-API-Key',
  WA_TEMPLATE: 'employer_signature',
  WA_LANG: 'ar',
  LOOKUP_LIMIT: 120
};

// القيم الافتراضية لإعدادات المرحلة الثانية (تُحفظ في KV باسم SETTINGS، وتعدل من «الإعدادات»)
const DEFAULT_SETTINGS = {
  monthlyCap: 224,            // سقف الساعات الشهري في غراس كلها
  capPeriod: 'cycle',         // cycle: من ٢١ إلى ٢٠ | month: الشهر الميلادي
  cycleStartDay: 21,          // بداية دورة المسير
  payrollOpenHour: 9,         // ساعة تنبيه يوم ٢١
  lateAlertDay: 23,           // يوم تنبيه المتأخر
  payoutDay: 27,              // موعد الصرف (يوم من الشهر)، والتنبيه قبله بيوم
  checkInBefore: 20,          // التحضير يفتح قبل الموعد بـ (دقيقة)
  checkInAfter: 10,           // ويغلق بعده بـ (دقيقة)
  checkoutGrace: 10,          // مهلة تسجيل الخروج بعد نهاية الدوام (دقيقة)
  midWindow: 15,              // مهلة تأكيد منتصف الدوام (دقيقة)
  geoTolerance: 50,           // سماحية دقة الموقع (متر)
  weeklyDay: 4,               // يوم التقرير الأسبوعي (٠ الأحد … ٤ الخميس)
  weeklyHour: 20,
  minorAge: 18,
  // مراكز التكلفة في كشف المكافآت (أعمدة «توزيع مراكز التكلفة» بالترتيب)
  gherasPrograms: ['نادي غراس', 'مراجل', 'لبنات', 'الرحال الصغير', 'قرة', 'مسار', 'غرس', 'أخرى'],
  waApproved: [],             // مفاتيح نماذج الواتساب التي اعتمدتها Meta (غيرها يرسل بالبريد)
  testRealSend: false         // في بيئة الاختبار: إرسال فعلي؟ (الافتراضي: محاكاة في سجل الرسائل)
};

function* settings() {
  const s = J(yield KV.get('SETTINGS'), {});
  const o = clone(DEFAULT_SETTINGS);
  Object.keys(s).forEach(function (k) { if (k in o) o[k] = s[k]; });
  return o;
}
function cleanSettings(x, cur) {
  const o = clone(cur);
  const ints = { monthlyCap: [1, 744], cycleStartDay: [1, 28], payrollOpenHour: [0, 23], lateAlertDay: [1, 28], payoutDay: [1, 28],
    checkInBefore: [0, 120], checkInAfter: [0, 120], checkoutGrace: [0, 120], midWindow: [5, 120], geoTolerance: [0, 500],
    weeklyDay: [0, 6], weeklyHour: [0, 23], minorAge: [10, 21] };
  Object.keys(ints).forEach(function (k) {
    if (x[k] == null || x[k] === '') return;
    const n = Math.round(num(x[k], NaN));
    if (!(n >= ints[k][0] && n <= ints[k][1])) fail('قيمة غير صحيحة: ' + k);
    o[k] = n;
  });
  if (x.capPeriod) o.capPeriod = x.capPeriod === 'month' ? 'month' : 'cycle';
  if (Array.isArray(x.gherasPrograms)) o.gherasPrograms = x.gherasPrograms.map(function (s) { return str(s, 60); }).filter(Boolean).slice(0, 40);
  if (Array.isArray(x.waApproved)) o.waApproved = x.waApproved.map(function (s) { return str(s, 60); }).filter(function (k) { return MSG[k]; });
  if (x.testRealSend != null) o.testRealSend = !!x.testRealSend;
  return o;
}

function* alertEmail() { return (yield KV.get('ALERT_EMAIL')) || CONFIG.ALERT_EMAIL; }
function* siteBase() {
  const u = (yield KV.get('SITE_URL')) || '';
  return u ? u.replace(/[?#].*$/, '').replace(/[^\/]*$/, '') : '';
}
function* rememberSite(u) {
  u = String(u || '');
  if (/^https:\/\/[^\s"'<>]+$/.test(u) && !(yield KV.get('SITE_URL'))) yield KV.set('SITE_URL', u);
}
function* audit(who, action, ref, detail) {
  try {
    yield DB.insert('audit', { id: yield* newId('a'), at: now(), who: str(who, 120), action: action, ref: str(ref, 120), detail: str(typeof detail === 'string' ? detail : JSON.stringify(detail || ''), 2000) });
  } catch (e) { yield Sys.log('audit: ' + e); }
}
