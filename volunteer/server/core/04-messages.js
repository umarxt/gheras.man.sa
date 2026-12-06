/* الرسائل: واتساب عبر Kapso، والبريد بديلا إلى أن تعتمد Meta النماذج.
 * نصوص النماذج هنا، ومنها يُولَّد ملف docs/WHATSAPP_TEMPLATES.md (node server/build.mjs --templates).
 * في بيئة الاختبار لا يرسل شيء فعليا (إلا إذا فُعّل testRealSend): تُحفظ الرسالة في ورقة «الرسائل» بحالة محاكاة. */

const MSG = {
  employer_signature: { cat: 'UTILITY', vars: ['اسم المتطوع', 'البرنامج', 'رابط التوقيع'],
    text: 'السلام عليكم، طلب منك {{1}} التوقيع على ميثاق التطوع في {{2}} لدى جمعية غراس لتنمية الطفل. للاطلاع والتوقيع: {{3}}',
    subject: 'طلب توقيع ميثاق التطوع', title: 'توقيع صاحب العمل' },
  guardian_signature: { cat: 'UTILITY', vars: ['اسم المتطوع', 'المشروع', 'رابط التوقيع'],
    text: 'السلام عليكم، سجّل ابنكم/ابنتكم {{1}} متطوعا في {{2}} لدى جمعية غراس لتنمية الطفل، ويحتاج ميثاق التطوع موافقة ولي الأمر وتوقيعه. للاطلاع والتوقيع: {{3}}',
    subject: 'موافقة ولي الأمر على ميثاق التطوع', title: 'توقيع ولي الأمر' },
  login_code: { cat: 'AUTHENTICATION', vars: ['رمز التحقق'],
    text: 'رمز التحقق للدخول إلى منصة تطوع غراس: {{1}}. لا تشاركه مع أحد.',
    subject: 'رمز الدخول — تطوع غراس', title: 'رمز الدخول', otp: true },
  volunteer_update: { cat: 'UTILITY', vars: ['الاسم', 'المشروع', 'الحالة', 'الرابط'],
    text: 'أهلا {{1}}، تحديث على تطوعك في {{2}}: {{3}}. للتفاصيل: {{4}}',
    subject: 'تحديث على تطوعك', title: 'تحديث على تطوعك' },
  staff_alert: { cat: 'UTILITY', vars: ['الاسم', 'المطلوب', 'المشروع', 'الرابط'],
    text: 'أهلا {{1}}، لديك في منصة تطوع غراس: {{2}} — {{3}}. للاطلاع: {{4}}',
    subject: 'مطلوب منك في تطوع غراس', title: 'مطلوب منك' },
  payroll_approval: { cat: 'UTILITY', vars: ['الاسم', 'الدورة', 'الملخص', 'رابط الاعتماد'],
    text: 'أهلا {{1}}، مسير مكافآت المتطوعين لدورة {{2}} جاهز لاعتمادك ({{3}}). للاعتماد بضغطة: {{4}}',
    subject: 'مسير المكافآت بانتظار اعتمادك', title: 'اعتماد المسير' },
  payroll_late: { cat: 'UTILITY', vars: ['الاسم', 'الدورة', 'المتأخرون', 'الرابط'],
    text: 'أهلا {{1}}، لم يكتمل اعتماد مسير دورة {{2}}. المتأخر: {{3}}. للمتابعة: {{4}}',
    subject: 'تأخر اعتماد المسير', title: 'تأخر اعتماد المسير' },
  checkout_reminder: { cat: 'UTILITY', vars: ['الاسم', 'المشروع', 'المهلة بالدقائق', 'الرابط'],
    text: 'أهلا {{1}}، انتهى دوامك في {{2}}. سجّل خروجك خلال {{3}} دقائق من هنا: {{4}}',
    subject: 'سجّل خروجك', title: 'سجّل خروجك' },
  mid_check: { cat: 'UTILITY', vars: ['الاسم', 'المشروع', 'المهلة بالدقائق', 'الرابط'],
    text: 'أهلا {{1}}، أكّد وجودك في {{2}} خلال {{3}} دقيقة من هنا: {{4}}',
    subject: 'أكّد وجودك', title: 'تأكيد منتصف الدوام' },
  weekly_report: { cat: 'UTILITY', vars: ['الاسم', 'أيام الحضور', 'أيام الغياب', 'الساعات المعتمدة', 'الرابط'],
    text: 'أهلا {{1}}، تقريرك الأسبوعي في غراس: حضرت {{2}}، وغبت {{3}}، وساعاتك المعتمدة {{4}}. التفاصيل: {{5}}',
    subject: 'تقريرك الأسبوعي — تطوع غراس', title: 'تقريرك الأسبوعي' },
  adjustment_approved: { cat: 'UTILITY', vars: ['الاسم', 'الإضافة', 'المتطوع', 'المشروع', 'رابط إعلام المتطوع', 'رابط سأعلمه بنفسي'],
    text: 'أهلا {{1}}، اعتمدت الإدارة إضافة {{2}} لـ {{3}} في {{4}}. لإعلام المتطوع: {{5}} — أو سأعلمه بنفسي: {{6}}',
    subject: 'اعتُمدت الإضافة', title: 'اعتُمدت الإضافة' },
  adjustment_notice: { cat: 'UTILITY', vars: ['الاسم', 'الإضافة', 'المشروع', 'المبرر'],
    text: 'أهلا {{1}}، أُضيف لك {{2}} في {{3}}، والسبب: {{4}}. شكرا لعطائك.',
    subject: 'إضافة على مكافأتك', title: 'إضافة على مكافأتك' },
  payout_hours: { cat: 'UTILITY', vars: ['الاسم', 'الدورة', 'الساعات', 'موعد الصرف'],
    text: 'أهلا {{1}}، ساعاتك المعتمدة في دورة {{2}}: {{3}} ساعة، وموعد الصرف {{4}}. شكرا لأثرك.',
    subject: 'ساعاتك المعتمدة — تطوع غراس', title: 'ساعاتك المعتمدة' },
  task_assigned: { cat: 'UTILITY', vars: ['الاسم', 'المشروع', 'المهمة', 'الموعد', 'الرابط'],
    text: 'أهلا {{1}}، أضيفت لك مهمة في {{2}}: {{3}}، الموعد {{4}}. للتفاصيل والتحضير: {{5}}',
    subject: 'مهمة جديدة', title: 'مهمة جديدة' }
};

function fillMsg(key, params) {
  return MSG[key].text.replace(/\{\{(\d+)\}\}/g, function (_, i) { const v = params[+i - 1]; return v == null ? '' : String(v); });
}

// ——— الواتساب ———
function* waConfig() {
  return { phoneNumberId: (yield KV.get('WA_PHONE_ID')) || '', apiKey: (yield KV.get('WA_KEY')) || '',
    template: (yield KV.get('WA_TEMPLATE')) || CONFIG.WA_TEMPLATE, lang: (yield KV.get('WA_LANG')) || CONFIG.WA_LANG, url: (yield KV.get('WA_URL')) || '' };
}
function* sendWhatsapp(phone, params, templateName, otp) {
  const w = yield* waConfig();
  if (!w.phoneNumberId || !w.apiKey) throw new Error('الواتساب غير مفعّل: أضف معرف الرقم والمفتاح من الإعدادات');
  const to = '966' + digits(phone).replace(/^0/, '');
  const url = (w.url || CONFIG.WA_URL).replace('{phone_number_id}', encodeURIComponent(w.phoneNumberId));
  const headers = {}; headers[CONFIG.WA_KEY_HEADER] = w.apiKey;
  const comps = [{ type: 'body', parameters: params.map(function (t) { return { type: 'text', text: String(t == null ? '' : t).slice(0, 500) }; }) }];
  if (otp) comps.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(params[0]) }] });
  const res = yield Net.fetch(url, { method: 'post', contentType: 'application/json', headers: headers,
    payload: JSON.stringify({ messaging_product: 'whatsapp', to: to, type: 'template',
      template: { name: templateName || w.template, language: { code: w.lang }, components: comps } }) });
  if (res.status >= 300) throw new Error('رد Kapso ' + res.status + ': ' + String(res.text).slice(0, 400));
}

// ——— البريد بهوية غراس ———
function* mail(to, subject, title, html, button, attachments) {
  if (!to) return false;
  const base = yield* siteBase();
  const logo = base ? '<img src="' + h(base) + 'assets/logo.png" alt="غراس" width="110" style="display:block;margin:0 0 18px">' : '<div style="color:#27B5C1;margin-bottom:12px">' + CONFIG.ORG_NAME + '</div>';
  const btn = button && button.url ? '<p style="margin:22px 0"><a href="' + h(button.url) + '" style="display:inline-block;background:#1C437D;color:#ffffff;text-decoration:none;padding:12px 26px;border-radius:999px;font-size:16px">' + h(button.text) + '</a></p>' : '';
  const htmlBody = '<div dir="rtl" style="background:#EEF1F6;padding:24px 12px;font-family:Tahoma,Arial,sans-serif">' +
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden">' +
    '<div style="height:6px;background:#27B5C1;background:linear-gradient(90deg,#27B5C1,#6CBD53)"></div>' +
    '<div style="padding:28px 28px 10px;color:#14213A;font-size:15px;line-height:1.9;text-align:right">' + logo +
    '<h1 style="font-size:22px;font-weight:normal;color:#1C437D;margin:0 0 14px">' + h(title) + '</h1>' + html + btn + '</div>' +
    '<div style="padding:16px 28px;background:#F4F6FA;color:#6F6F6E;font-size:12px;text-align:right">' + CONFIG.ORG_NAME +
    ' — الرياض، السويدي الغربي — 0555432555 — www.Gheras.sa</div></div></div>';
  const m = { to: to, subject: subject, html: htmlBody, name: CONFIG.SENDER_NAME, attachments: attachments || [] };
  if (isTest() && !(yield* settings()).testRealSend) {
    yield* outbox('email', to, '', subject + ' — ' + html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 900) + (button && button.url ? ' [' + button.url + ']' : ''), 'محاكاة');
    return true;
  }
  try { yield Mail.send(m); yield* outbox('email', to, '', subject, 'أُرسل'); return true; }
  catch (e) { yield Sys.log('تعذر الإرسال إلى ' + to + ': ' + e); yield* outbox('email', to, '', subject, 'تعذر: ' + String(e.message || e).slice(0, 200)); return false; }
}
function* mailAdmin(subject, title, html) {
  const base = yield* siteBase();
  return yield* mail(yield* alertEmail(), subject, title, html, base ? { text: 'فتح لوحة الإدارة', url: base + 'admin.html' } : null);
}
function* notifyAdminError(subject, err) {
  yield* mail(yield* alertEmail(), 'تنبيه: ' + subject, 'تنبيه', '<pre style="white-space:pre-wrap;direction:ltr;text-align:left">' + h(String(err && err.stack ? err.stack : err)) + '</pre>');
}
function* outbox(channel, to, template, text, status, ref) {
  try {
    yield DB.insert('outbox', { id: yield* newId('m'), at: now(), channel: channel, to: str(to, 120), template: template || '', text: str(text, 1500), status: status, ref: str(ref, 80) });
  } catch (e) { yield Sys.log('outbox: ' + e); }
}

/* إرسال تنبيه لشخص: { name, phone, email }
 * القناة: واتساب إذا كان النموذج معتمدا من Meta (أو كان نموذج صاحب العمل/ولي الأمر)، وإلا البريد.
 * يرجع { ok, channel } */
function* notify(person, key, params, opts) {
  opts = opts || {};
  const def = MSG[key]; if (!def) throw new Error('نموذج غير معروف: ' + key);
  const s = yield* settings(), w = yield* waConfig();
  const text = fillMsg(key, params);
  const link = opts.link || '';
  const waReady = !!(w.apiKey && w.phoneNumberId) && okPhone(person.phone || '') &&
    (s.waApproved.indexOf(key) >= 0 || key === 'employer_signature' || opts.forceWa);
  const simulate = isTest() && !s.testRealSend;
  if (waReady || (simulate && okPhone(person.phone || '') && !opts.emailOnly)) {
    if (simulate) { yield* outbox('whatsapp', person.phone, key, text, 'محاكاة', opts.ref); return { ok: true, channel: 'whatsapp' }; }
    try {
      const name = key === 'employer_signature' ? w.template : key;
      yield* sendWhatsapp(person.phone, params, name, def.otp);
      yield* outbox('whatsapp', person.phone, key, text, 'أُرسل', opts.ref);
      return { ok: true, channel: 'whatsapp' };
    } catch (e) {
      yield* outbox('whatsapp', person.phone, key, text, 'تعذر: ' + String(e.message || e).slice(0, 200), opts.ref);
      if (opts.noFallback) throw e;
    }
  }
  if (person.email && !opts.waOnly) {
    const body = '<p>' + h(text).replace(/https?:\/\/\S+/g, function (u) { return u === h(link) ? '' : '<a href="' + u + '" style="color:#1C437D">' + u + '</a>'; }) + '</p>';
    const ok = yield* mail(person.email, def.subject, def.title, body, link ? { text: opts.linkText || 'فتح', url: link } : null);
    return { ok: ok, channel: 'email' };
  }
  return { ok: false, channel: '' };
}
