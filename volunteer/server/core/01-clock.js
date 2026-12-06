/* الوقت بتوقيت الرياض (UTC+3 دائما، بلا توقيت صيفي)، مع محاكاة الوقت في بيئة الاختبار فقط.
 * يُضبط NOW_MS في بداية كل طلب أو مهمة مجدولة (beginRequest)، والدوال المتزامنة تقرأ منه. */
let NOW_MS = Date.now();
let ENV = 'prod';
let SIM = null; // { base, setAt, frozen, lat, lng } في بيئة الاختبار فقط
const RIYADH_OFFSET = 3 * 3600000;

function* beginRequest() {
  ENV = (yield Sys.env()) || 'prod';
  const real = yield Sys.realNow();
  SIM = ENV === 'prod' ? null : J(yield KV.get('SIM'), null);
  NOW_MS = simNow(real);
  return NOW_MS;
}
function simNow(real) {
  if (!SIM || !SIM.base) return real;
  return SIM.frozen ? SIM.base : SIM.base + (real - (SIM.setAt || real));
}
function nowMs() { return NOW_MS; }
function isTest() { return ENV !== 'prod'; }

// أجزاء التاريخ بتوقيت الرياض
function rParts(ms) {
  const d = new Date((ms == null ? NOW_MS : ms) + RIYADH_OFFSET);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), H: d.getUTCHours(), M: d.getUTCMinutes(), wd: d.getUTCDay() };
}
function now(ms) { const p = rParts(ms); return p.y + '-' + pad2(p.m) + '-' + pad2(p.d) + ' ' + pad2(p.H) + ':' + pad2(p.M); }
function today(ms) { return now(ms).slice(0, 10); }
// 'yyyy-MM-dd' + 'HH:mm' بتوقيت الرياض → ms
function toMs(date, time) {
  const a = String(date).match(/^(\d{4})-(\d{2})-(\d{2})/); if (!a) return NaN;
  const t = String(time || '00:00').match(/^(\d{1,2}):(\d{2})/) || [0, 0, 0];
  return Date.UTC(+a[1], +a[2] - 1, +a[3], +t[1], +t[2]) - RIYADH_OFFSET;
}
// 'yyyy-MM-dd HH:mm' → ms
function stampMs(s) { const m = String(s || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/); return m ? toMs(m[1], m[2]) : NaN; }
function addDays(date, n) { const ms = toMs(date, '12:00') + n * 86400000; return today(ms); }
function weekday(date) { return rParts(toMs(date, '12:00')).wd; }
function daysBetween(a, b) { return Math.round((toMs(b, '12:00') - toMs(a, '12:00')) / 86400000); }
function minToTime(n) { n = ((n % 1440) + 1440) % 1440; return pad2(Math.floor(n / 60)) + ':' + pad2(n % 60); }
function timeToMin(t) { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; }
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

function fmtDate(v) {
  if (!v) return '';
  if (typeof v === 'number') v = today(v);
  if (v instanceof Date) v = today(v.getTime());
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? toAr(m[3] + '/' + m[2] + '/' + m[1]) : String(v);
}
function fmtTime(v) {
  if (!v) return '';
  const p = String(v).split(':'), hh = Number(p[0]), mm = Number(p[1] || 0);
  if (isNaN(hh)) return String(v);
  return toAr(((hh + 11) % 12 + 1) + ':' + pad2(mm)) + (hh < 12 ? ' ص' : ' م');
}
function ageOn(birth, date) {
  const b = String(birth || '').match(/^(\d{4})-(\d{2})-(\d{2})/), d = String(date || today()).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!b || !d) return null;
  let a = +d[1] - +b[1];
  if (+d[2] < +b[2] || (+d[2] === +b[2] && +d[3] < +b[3])) a--;
  return a;
}
