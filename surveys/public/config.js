// إعدادات منصة الاستبانات — ضع هنا رابط تطبيق الويب من Google Apps Script بعد نشره
// (Deploy → New deployment → Web app) ويبدأ بـ https://script.google.com/macros/s/...
// إن تركته فارغا تعمل المنصة في وضع التجربة داخل المتصفح، ورمز الدخول 1198
window.GHERAS_CONFIG = {
  APPS_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbytq3sFiDCIovb8OW98_-v3ACu4fuhDNU4AYHq-yqRgjsut4g7Vp2GPN3kLd5eSKnlj/exec",
  // أسماء البرامج، تظهر في قوالب الاستبانات الجاهزة
  PROGRAMS: ["بيان", "غرس", "فنار", "لبنات", "نادي غراس", "مراجل", "رواء"],
  // الحد الأعلى لحجم الملف الذي يرفعه المجيب (ميغابايت). Apps Script لا يقبل طلبا أكبر من نحو ٥٠ م.ب
  MAX_FILE_MB: 10
};
