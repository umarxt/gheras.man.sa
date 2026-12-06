/* مخطط البيانات: مصدر واحد للجداول.
 * - في Apps Script: كل جدول ورقة في الشيت باسم name، والعمود الأول عنوانه label.
 * - في D1: جدول باسم key وأعمدة نصية بأسماء المفاتيح (server/adapters/cf.js يولّد CREATE TABLE منه).
 * كل القيم نصوص (كما في المرحلة الأولى)، والنواة تحوّلها عند القراءة.
 * لا تغيّر ترتيب الأعمدة القائمة ولا تحذف منها: أضف الجديد في آخر القائمة فقط. */

const STATUS = {
  EMPLOYER: 'بانتظار توقيع صاحب العمل',
  GUARDIAN: 'بانتظار توقيع ولي الأمر',
  PM: 'بانتظار مدير المشروع',
  ASSIGNED: 'مسكّن بانتظار الإرسال',
  PENDING: 'بانتظار الاعتماد',
  CHANGES: 'مطلوب تعديل',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  ENDED: 'منتهي'
};
const OLD_EMPLOYER = 'بانتظار وثيقة صاحب العمل';
const PROJECT = { DRAFT: 'مسودة', SUBMITTED: 'بانتظار التعميد', RETURNED: 'معاد للتعديل', APPROVED: 'معمّد', CLOSED: 'منتهي' };
const ROLES = {
  admin: 'الإدارة', pm: 'مدير مشروع', deputy: 'نائب مدير مشروع', platform: 'مسؤول المنصة الوطنية',
  programs: 'مدير إدارة البرامج والأثر التنموي', exec: 'المدير التنفيذي', finance: 'المالية'
};

const PERSON_FIELDS = [
  ['name', 'الاسم الرباعي', 'الاسم'],
  ['nationalId', 'رقم الهوية أو الإقامة', 'رقم_الهوية'],
  ['nationality', 'الجنسية', 'الجنسية'],
  ['gender', 'الجنس', 'الجنس'],
  ['birthDate', 'تاريخ الميلاد', 'تاريخ_الميلاد'],
  ['phone', 'الجوال', 'الجوال'],
  ['email', 'البريد الإلكتروني', 'البريد'],
  ['city', 'المدينة', 'المدينة'],
  ['district', 'الحي', 'الحي'],
  ['qualification', 'المؤهل الدراسي', 'المؤهل'],
  ['major', 'التخصص', 'التخصص'],
  ['employer', 'جهة العمل', 'جهة_العمل'],
  ['jobTitle', 'المسمى الوظيفي', 'المسمى_الوظيفي']
];

const TABLES = {
  // ——— المرحلة الأولى (الأوراق القائمة) ———
  regs: { name: 'التسجيلات', pk: 'regId', cols: [
    ['regId', 'رقم التسجيل'], ['created', 'تاريخ التسجيل'], ['status', 'الحالة'], ['programName', 'البرنامج'],
    ['name', 'الاسم'], ['nationalId', 'رقم الهوية'], ['phone', 'الجوال'], ['email', 'البريد'], ['nationality', 'الجنسية'],
    ['employerRequired', 'يحتاج صاحب العمل'], ['answersText', 'الإجابات'], ['finalUrl', 'رابط الوثيقة المعتمدة'],
    ['approvedBy', 'المعتمد'], ['approvedAt', 'تاريخ الاعتماد'], ['note', 'ملاحظة التعديل'], ['reason', 'سبب الرفض'],
    ['updated', 'آخر تحديث'], ['programId', 'معرف البرنامج'], ['token', 'رمز المتابعة'],
    ['person', 'بيانات المتطوع (لا تعدل)'], ['answers', 'الإجابات (لا تعدل)'], ['files', 'المرفقات (لا تعدل)'],
    ['signatureId', 'ملف توقيع المتطوع'], ['draftId', 'ملف الميثاق'], ['employerId', 'ملف صاحب العمل'],
    ['employerMime', 'نوع ملف صاحب العمل'], ['finalId', 'ملف الوثيقة المعتمدة'],
    ['employerPhone', 'جوال صاحب العمل'], ['employerToken', 'رمز توقيع صاحب العمل'], ['employerSigId', 'ملف توقيع صاحب العمل'],
    ['employerSignedAt', 'تاريخ توقيع صاحب العمل'], ['waStatus', 'حالة رسالة الواتساب'],
    // المرحلة الثانية
    ['roleId', 'معرف الدور'], ['roleTitle', 'الدور'], ['guardianRequired', 'يحتاج ولي الأمر'], ['guardianName', 'اسم ولي الأمر'],
    ['guardianPhone', 'جوال ولي الأمر'], ['guardianToken', 'رمز توقيع ولي الأمر'], ['guardianSigId', 'ملف توقيع ولي الأمر'],
    ['guardianSignedAt', 'تاريخ توقيع ولي الأمر'], ['guardianWaStatus', 'حالة واتساب ولي الأمر'],
    ['pmBy', 'وافق مدير المشروع'], ['pmAt', 'تاريخ موافقة مدير المشروع'], ['sentAt', 'تاريخ الإرسال للإدارة'],
    ['platformStatus', 'حالة المنصة الوطنية'], ['platformUpdated', 'تحديث حالة المنصة'], ['endedAt', 'تاريخ الانتهاء'],
    ['teamId', 'الفريق التطوعي (لاحقا)'], ['code', 'كود المتطوع']
  ] },
  programs: { name: 'البرامج', pk: 'id', cols: [
    ['id', 'المعرف'], ['order', 'الترتيب'], ['state', 'الحالة'], ['kind', 'النوع'], ['name', 'الاسم'], ['desc', 'الوصف'],
    ['location', 'المكان'], ['startDate', 'تاريخ البداية'], ['endDate', 'تاريخ النهاية'], ['days', 'الأيام'],
    ['timeFrom', 'الوقت من'], ['timeTo', 'الوقت إلى'], ['hours', 'الساعات'], ['seats', 'المقاعد'], ['gender', 'الفئة'],
    ['employerSig', 'توقيع صاحب العمل لغير السعوديين'], ['extras', 'تفاصيل إضافية (لا تعدل)'], ['questions', 'الأسئلة (لا تعدل)'],
    ['templateId', 'معرف القالب'], ['templateName', 'اسم القالب'], ['charterText', 'نص القالب'], ['image', 'الصورة'], ['updated', 'آخر تحديث'],
    ['platform', 'بيانات منصة التطوع (لا تعدل)'],
    // المرحلة الثانية: المشروع
    ['managerId', 'مدير المشروع'], ['deputyId', 'نائب مدير المشروع'], ['projStatus', 'حالة المشروع'], ['gherasProgram', 'برنامج غراس'],
    ['size', 'حجم المبادرة'], ['schedule', 'ساعات الأيام (لا تعدل)'], ['geo', 'النطاق الجغرافي (لا تعدل)'], ['midCheck', 'تأكيد منتصف الدوام'],
    ['inviteCode', 'رمز الدعوة'], ['submittedAt', 'تاريخ طلب التنفيذ'], ['projApprovedAt', 'تاريخ التعميد'], ['projApprovedBy', 'عمّده'],
    ['returnNote', 'ملاحظة الإعادة'], ['clonedFrom', 'منسوخ من'], ['createdBy', 'أنشأه'], ['created', 'تاريخ الإنشاء']
  ] },
  volunteers: { name: 'المتطوعون', pk: 'nationalId', cols: PERSON_FIELDS.map(function (f) { return [f[0], f[1]]; })
    .concat([['nationalityName', 'اسم الجنسية'], ['created', 'أول تسجيل'], ['updated', 'آخر تحديث'], ['source', 'المصدر'],
      ['code', 'كود المتطوع'], ['teamId', 'الفريق التطوعي (لاحقا)']]) },
  supervisors: { name: 'المشرفون', pk: 'id', cols: [
    ['id', 'المعرف'], ['name', 'الاسم'], ['title', 'الصفة'], ['codeHash', 'رمز الاعتماد (مشفر)'],
    ['signatureId', 'ملف التوقيع'], ['active', 'نشط'], ['updated', 'آخر تحديث']
  ] },

  // ——— المرحلة الثانية ———
  staff: { name: 'الحسابات', pk: 'id', cols: [
    ['id', 'المعرف'], ['name', 'الاسم'], ['phone', 'الجوال'], ['email', 'البريد'], ['nationalId', 'رقم الهوية'],
    ['roles', 'الصلاحيات'], ['title', 'الصفة'], ['active', 'نشط'], ['created', 'تاريخ الإنشاء'], ['updated', 'آخر تحديث'], ['lastLogin', 'آخر دخول']
  ] },
  sessions: { name: 'الجلسات', pk: 'token', cols: [
    ['token', 'الرمز'], ['who', 'الحساب'], ['kind', 'النوع'], ['created', 'الإنشاء'], ['expires', 'الانتهاء']
  ] },
  links: { name: 'روابط الدخول', pk: 'token', cols: [
    ['token', 'الرمز'], ['who', 'الحساب'], ['purpose', 'الغرض'], ['ref', 'المرجع'], ['created', 'الإنشاء'], ['expires', 'الانتهاء'], ['usedAt', 'الاستخدام']
  ] },
  roles: { name: 'الأدوار', pk: 'id', cols: [
    ['id', 'المعرف'], ['projectId', 'المشروع'], ['order', 'الترتيب'], ['title', 'الدور'], ['count', 'العدد'], ['hours', 'الساعات خلال البرنامج'],
    ['tasks', 'المهام'], ['transport', 'تكلفة النقل'], ['meal', 'تكلفة الإعاشة'], ['costBasis', 'أساس التكلفة'], ['childContact', 'تعامل مباشر مع الأطفال'],
    ['updated', 'آخر تحديث'], ['hourRate', 'أجر الساعة']
  ] },
  tasks: { name: 'المهام الطارئة', pk: 'id', cols: [
    ['id', 'المعرف'], ['projectId', 'المشروع'], ['title', 'المهمة'], ['date', 'التاريخ'], ['timeFrom', 'من'], ['timeTo', 'إلى'], ['hours', 'الساعات'],
    ['reason', 'المبرر'], ['regs', 'المتطوعون (لا تعدل)'], ['status', 'الحالة'], ['requestedBy', 'طلبها'], ['requestedAt', 'تاريخ الطلب'],
    ['decidedBy', 'قرار'], ['decidedAt', 'تاريخ القرار'], ['note', 'ملاحظة']
  ] },
  attendance: { name: 'الحضور', pk: 'id', cols: [
    ['id', 'المعرف'], ['regId', 'رقم التسجيل'], ['nationalId', 'رقم الهوية'], ['projectId', 'المشروع'], ['date', 'التاريخ'],
    ['kind', 'النوع'], ['taskId', 'المهمة'], ['schedFrom', 'الموعد من'], ['schedTo', 'الموعد إلى'], ['schedHours', 'ساعات الموعد'],
    ['inAt', 'وقت الحضور'], ['inGeo', 'موقع الحضور'], ['outAt', 'وقت الخروج'], ['outGeo', 'موقع الخروج'], ['midAt', 'تأكيد المنتصف'], ['midGeo', 'موقع تأكيد المنتصف'],
    ['method', 'الطريقة'], ['status', 'الحالة'], ['hours', 'الساعات المحتسبة'], ['note', 'ملاحظة'], ['by', 'بواسطة'], ['updated', 'آخر تحديث'],
    ['alerts', 'التنبيهات (لا تعدل)']
  ] },
  protReqs: { name: 'متطلبات الحماية', pk: 'id', cols: [
    ['id', 'المعرف'], ['order', 'الترتيب'], ['title', 'المتطلب'], ['desc', 'الوصف'], ['needsFile', 'يحتاج مرفقا'], ['validMonths', 'مدة الصلاحية بالأشهر'],
    ['active', 'نشط'], ['updated', 'آخر تحديث']
  ] },
  protection: { name: 'استيفاء الحماية', pk: 'id', cols: [
    ['id', 'المعرف'], ['nationalId', 'رقم الهوية'], ['reqId', 'المتطلب'], ['status', 'الحالة'], ['fileId', 'المرفق'], ['note', 'ملاحظة'],
    ['submittedAt', 'تاريخ الرفع'], ['verifiedBy', 'تحقق منه'], ['verifiedAt', 'تاريخ التحقق'], ['expiresAt', 'تاريخ الانتهاء']
  ] },
  payees: { name: 'بيانات الصرف', pk: 'nationalId', cols: [
    ['nationalId', 'رقم الهوية'], ['code', 'كود المتطوع'], ['name', 'الاسم في البنك'], ['bankName', 'البنك'], ['iban', 'الآيبان'],
    ['extra', 'أعمدة أخرى من ورقة Data (لا تعدل)'], ['source', 'المصدر'], ['updated', 'آخر تحديث']
  ] },
  adjustments: { name: 'الإضافات', pk: 'id', cols: [
    ['id', 'المعرف'], ['projectId', 'المشروع'], ['scope', 'النطاق'], ['regId', 'رقم التسجيل'], ['type', 'النوع'], ['value', 'القيمة'],
    ['reason', 'المبرر'], ['cycleId', 'الدورة'], ['status', 'الحالة'], ['requestedBy', 'طلبها'], ['requestedAt', 'تاريخ الطلب'],
    ['decidedBy', 'قرار'], ['decidedAt', 'تاريخ القرار'], ['notify', 'إعلام المتطوع'], ['notifiedAt', 'تاريخ الإعلام'], ['note', 'ملاحظة']
  ] },
  cycles: { name: 'دورات المسير', pk: 'id', cols: [
    ['id', 'الدورة'], ['start', 'من'], ['end', 'إلى'], ['status', 'الحالة'], ['stage', 'المرحلة'], ['created', 'الإنشاء'],
    ['payoutDate', 'موعد الصرف'], ['log', 'سجل الاعتمادات (لا تعدل)'], ['updated', 'آخر تحديث']
  ] },
  lines: { name: 'بنود المسير', pk: 'id', cols: [
    ['id', 'المعرف'], ['cycleId', 'الدورة'], ['projectId', 'المشروع'], ['regId', 'رقم التسجيل'], ['nationalId', 'رقم الهوية'], ['code', 'الكود'],
    ['name', 'الاسم'], ['roleTitle', 'الدور'], ['gherasProgram', 'البرنامج'], ['plannedHours', 'الساعات المخططة'], ['hours', 'الساعات المثبتة'],
    ['credited', 'الساعات المحتسبة'], ['transport', 'النقل'], ['meal', 'الإعاشة'], ['extras', 'الإضافات'], ['total', 'الإجمالي'],
    ['detail', 'التفاصيل (لا تعدل)'], ['frozenAt', 'تاريخ التجميد']
  ] },
  approvals: { name: 'اعتمادات المسير', pk: 'id', cols: [
    ['id', 'المعرف'], ['cycleId', 'الدورة'], ['stage', 'المرحلة'], ['projectId', 'المشروع'], ['by', 'المعتمد'], ['at', 'التاريخ'], ['note', 'ملاحظة']
  ] },
  outbox: { name: 'الرسائل', pk: 'id', cols: [
    ['id', 'المعرف'], ['at', 'الوقت'], ['channel', 'القناة'], ['to', 'إلى'], ['template', 'النموذج'], ['text', 'النص'], ['status', 'الحالة'], ['ref', 'المرجع']
  ] },
  audit: { name: 'السجل', pk: 'id', cols: [
    ['id', 'المعرف'], ['at', 'الوقت'], ['who', 'من'], ['action', 'العملية'], ['ref', 'المرجع'], ['detail', 'التفاصيل']
  ] },

  // ——— لاحقا (مخطط فقط، بلا واجهة الآن) ———
  // بوابة الفرق التطوعية
  teams: { name: 'الفرق التطوعية', pk: 'id', cols: [
    ['id', 'المعرف'], ['name', 'الاسم'], ['leaderId', 'رقم هوية القائد'], ['city', 'المدينة'], ['status', 'الحالة'], ['created', 'الإنشاء'], ['meta', 'بيانات (لا تعدل)']
  ] },
  // جدارات العاملين مع الطفولة
  competencies: { name: 'الجدارات', pk: 'id', cols: [
    ['id', 'المعرف'], ['nationalId', 'رقم الهوية'], ['competency', 'الجدارة'], ['level', 'المستوى'], ['fileId', 'الشاهد'],
    ['verifiedBy', 'تحقق منه'], ['verifiedAt', 'تاريخ التحقق'], ['expiresAt', 'الانتهاء']
  ] },
  // سياسة المكافآت: سقف للمبادرات الكبرى وسقف للصغرى
  policies: { name: 'سياسة المكافآت', pk: 'id', cols: [
    ['id', 'المعرف'], ['size', 'حجم المبادرة'], ['capAmount', 'سقف المبلغ'], ['capHours', 'سقف الساعات'], ['rules', 'قواعد (لا تعدل)'],
    ['activeFrom', 'يسري من'], ['activeTo', 'إلى'], ['updated', 'آخر تحديث']
  ] }
};
// الأوراق التي تنشأ عند التركيب (الجداول المستقبلية تنشأ عند أول استخدام)
const FUTURE_TABLES = ['teams', 'competencies', 'policies'];

const FOLDERS = {
  templates: 'القوالب',
  signatures: 'التواقيع والختم',
  drafts: 'الميثاق بتوقيع المتطوع',
  employer: 'وثائق صاحب العمل',
  attachments: 'مرفقات المتطوعين',
  approved: 'الوثائق المعتمدة',
  protection: 'مستندات الحماية',
  tmp: 'مؤقت'
};

function blankRow(t) { const o = {}; TABLES[t].cols.forEach(function (c) { o[c[0]] = ''; }); return o; }
