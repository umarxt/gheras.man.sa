/* منصة الاستبانات — جمعية غراس لتنمية الطفل
   ملف واحد كامل للصق في Apps Script: الصقه كله مكان محتوى Code.gs ثم شغل الدالة setup.
   (هذا الملف هو Schema.gs ثم Code.gs معا. إذا عدلت أحدهما فأعد إنشاء هذا الملف.) */

/* منصة الاستبانات — المنطق المشترك بين الواجهة والخادم
   لا يعتمد على المتصفح، ويُنسخ كما هو إلى apps-script/Schema.gs حتى يتحقق الخادم بالقواعد نفسها:
   أنواع الأسئلة، والتحقق من الإجابات، ومسار الأقسام، وتصحيح الاختبار، وأعمدة الشيت، وملخص الردود.
   لا تستخدم هنا ?. ولا ?? حتى يعمل في Apps Script كما يعمل في المتصفح. */
var GSchema = (function () {
  "use strict";

  // q: سؤال يجاب عنه، choice: له خيارات، grade: يصحح في الاختبار، branch: يوجه إلى قسم حسب الإجابة
  var TYPES = {
    short: { label: "إجابة قصيرة", q: true, grade: true },
    paragraph: { label: "فقرة", q: true },
    radio: { label: "اختيار من متعدد", q: true, choice: true, grade: true, branch: true },
    checkbox: { label: "مربعات اختيار", q: true, choice: true, grade: true },
    dropdown: { label: "قائمة منسدلة", q: true, choice: true, grade: true, branch: true },
    scale: { label: "مقياس خطي", q: true },
    rating: { label: "تقييم بالنجوم", q: true },
    grid: { label: "شبكة اختيار من متعدد", q: true, grid: true, grade: true },
    checkgrid: { label: "شبكة مربعات اختيار", q: true, grid: true },
    date: { label: "تاريخ", q: true },
    time: { label: "وقت", q: true },
    file: { label: "رفع ملف", q: true },
    text: { label: "عنوان ووصف" },
    image: { label: "صورة" },
    video: { label: "فيديو" },
    download: { label: "ملف للتحميل" }
  };

  var FILE_KINDS = {
    doc: { label: "مستند", ext: ["doc", "docx", "odt", "rtf", "txt"] },
    sheet: { label: "جدول بيانات", ext: ["xls", "xlsx", "ods", "csv"] },
    slides: { label: "عرض تقديمي", ext: ["ppt", "pptx", "odp", "key"] },
    pdf: { label: "PDF", ext: ["pdf"] },
    image: { label: "صورة", ext: ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "svg"] },
    video: { label: "فيديو", ext: ["mp4", "mov", "avi", "mkv", "webm", "3gp"] },
    audio: { label: "صوت", ext: ["mp3", "wav", "m4a", "aac", "ogg", "opus"] }
  };

  var OTHER = "أخرى";
  var MSG = {
    required: "هذا السؤال مطلوب",
    other: "اكتب إجابتك في خانة (أخرى)",
    eachRow: "اختر إجابة في كل صف",
    onePerCol: "لا تكرر العمود نفسه في أكثر من صف",
    number: "أدخل رقما",
    int: "أدخل عددا صحيحا",
    email: "أدخل بريدا إلكترونيا صحيحا",
    url: "أدخل رابطا صحيحا يبدأ بـ https://",
    phone: "أدخل رقم جوال صحيحا مثل 05xxxxxxxx",
    files: "عدد الملفات أكثر من المسموح",
    fileType: "نوع الملف غير مسموح",
    invalid: "الإجابة غير صحيحة"
  };

  // ——— أدوات ———
  function uid(n) {
    var s = "", abc = "abcdefghijkmnpqrstuvwxyz23456789";
    for (var i = 0; i < (n || 8); i++) s += abc.charAt(Math.floor(Math.random() * abc.length));
    return s;
  }
  function digits(v) { // الأرقام العربية والفارسية إلى لاتينية
    return String(v == null ? "" : v).replace(/[٠-٩]/g, function (d) { return String("٠١٢٣٤٥٦٧٨٩".indexOf(d)); })
      .replace(/[۰-۹]/g, function (d) { return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)); });
  }
  function toAr(v) { return String(v).replace(/\d/g, function (d) { return "٠١٢٣٤٥٦٧٨٩".charAt(+d); }); }
  function norm(s) { return digits(s).trim().replace(/\s+/g, " ").toLowerCase().replace(/[إأآ]/g, "ا").replace(/ة$/g, "ه").replace(/ى/g, "ي"); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function isQ(it) { return !!(TYPES[it.type] && TYPES[it.type].q); }
  function items(survey) {
    var out = [];
    (survey.sections || []).forEach(function (s) { (s.items || []).forEach(function (it) { out.push(it); }); });
    return out;
  }
  function questions(survey) { return items(survey).filter(isQ); }
  function findItem(survey, id) { var all = items(survey); for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i]; return null; }
  function ext(name) { var m = /\.([^.]+)$/.exec(String(name || "")); return m ? m[1].toLowerCase() : ""; }
  function allowedExt(item) {
    var kinds = (item.file && item.file.kinds) || [];
    if (!kinds.length) return null; // كل الأنواع
    var out = [];
    kinds.forEach(function (k) { if (FILE_KINDS[k]) out = out.concat(FILE_KINDS[k].ext); });
    return out;
  }

  // ——— إجابة فارغة؟ ———
  function isEmpty(item, a) {
    if (a == null || a === "") return true;
    switch (item.type) {
      case "radio": case "checkbox": case "dropdown":
        return !((a.c && a.c.length) || a.o != null);
      case "grid": case "checkgrid":
        if (typeof a !== "object") return true;
        return !Object.keys(a).some(function (k) { var v = a[k]; return Array.isArray(v) ? v.length : v; });
      case "file": return !Array.isArray(a) || !a.length;
      case "scale": case "rating": return a === "" || isNaN(Number(a));
      default: return String(a).trim() === "";
    }
  }

  // ——— التحقق من إجابة سؤال: يرجع نص الخطأ أو "" ———
  function check(item, a) {
    if (!isQ(item)) return "";
    var empty = isEmpty(item, a);
    if (empty) return item.required ? MSG.required : "";
    var v = item.validation || {};
    var custom = v.msg ? String(v.msg) : "";
    switch (item.type) {
      case "short": {
        var s = String(a).trim(), d = digits(s);
        if (v.kind === "number") {
          var n = Number(d.replace(/,/g, ""));
          if (d === "" || isNaN(n)) return custom || MSG.number;
          var x = Number(digits(v.a)), y = Number(digits(v.b));
          var ok = {
            isnum: true, int: Math.floor(n) === n,
            gt: n > x, gte: n >= x, lt: n < x, lte: n <= x, eq: n === x, neq: n !== x,
            between: n >= Math.min(x, y) && n <= Math.max(x, y),
            nbetween: n < Math.min(x, y) || n > Math.max(x, y)
          }[v.op || "isnum"];
          if (!ok) return custom || (v.op === "int" ? MSG.int : MSG.invalid);
        } else if (v.kind === "text") {
          if (v.op === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return custom || MSG.email;
          if (v.op === "url" && !/^https?:\/\/[^\s.]+\.[^\s]{2,}/i.test(s)) return custom || MSG.url;
          if (v.op === "phone" && !/^(05\d{8}|(\+|00)?9665\d{8})$/.test(d.replace(/[\s-]/g, ""))) return custom || MSG.phone;
          if (v.op === "contains" && s.indexOf(String(v.a || "")) < 0) return custom || MSG.invalid;
          if (v.op === "ncontains" && v.a && s.indexOf(String(v.a)) >= 0) return custom || MSG.invalid;
        } else if (v.kind === "length") {
          var len = s.length, lim = Number(digits(v.a)) || 0;
          if (v.op === "max" && len > lim) return custom || ("الحد الأقصى " + toAr(lim) + " حرفا");
          if (v.op === "min" && len < lim) return custom || ("الحد الأدنى " + toAr(lim) + " حرفا");
        } else if (v.kind === "regex" && v.a) {
          var re; try { re = new RegExp(v.a); } catch (e) { re = null; }
          if (re && (v.op === "nmatches" ? re.test(s) : !re.test(s))) return custom || MSG.invalid;
        }
        return "";
      }
      case "paragraph": {
        var t = String(a).trim(), l2 = t.length, lim2 = Number(digits(v.a)) || 0;
        if (v.kind === "length" && v.op === "max" && l2 > lim2) return custom || ("الحد الأقصى " + toAr(lim2) + " حرفا");
        if (v.kind === "length" && v.op === "min" && l2 < lim2) return custom || ("الحد الأدنى " + toAr(lim2) + " حرفا");
        if (v.kind === "regex" && v.a) {
          var re2; try { re2 = new RegExp(v.a); } catch (e) { re2 = null; }
          if (re2 && (v.op === "nmatches" ? re2.test(t) : !re2.test(t))) return custom || MSG.invalid;
        }
        return "";
      }
      case "radio": case "dropdown": case "checkbox": {
        if (a.o != null && !String(a.o).trim()) return MSG.other;
        var labels = (item.options || []).map(function (o) { return o.label; });
        var bad = (a.c || []).some(function (c) { return labels.indexOf(c) < 0; });
        if (bad) return MSG.invalid;
        if (item.type !== "checkbox" && (a.c || []).length + (a.o != null ? 1 : 0) > 1) return MSG.invalid;
        if (item.type === "checkbox" && v.kind === "count") {
          var cnt = (a.c || []).length + (a.o != null ? 1 : 0), k = Number(digits(v.a)) || 0;
          if (v.op === "min" && cnt < k) return custom || ("اختر " + toAr(k) + " على الأقل");
          if (v.op === "max" && cnt > k) return custom || ("اختر " + toAr(k) + " على الأكثر");
          if (v.op === "eq" && cnt !== k) return custom || ("اختر " + toAr(k) + " بالضبط");
        }
        return "";
      }
      case "grid": case "checkgrid": {
        var rows = item.rows || [];
        if (item.required && rows.some(function (r) { var x = a[r.id]; return !(Array.isArray(x) ? x.length : x); })) return MSG.eachRow;
        if (item.onePerCol) {
          var used = {}, dup = false;
          rows.forEach(function (r) { [].concat(a[r.id] || []).forEach(function (c) { if (used[c]) dup = true; used[c] = 1; }); });
          if (dup) return MSG.onePerCol;
        }
        return "";
      }
      case "scale": {
        var sc = item.scale || {}, num = Number(a);
        if (num < (sc.min == null ? 1 : sc.min) || num > (sc.max || 5)) return MSG.invalid;
        return "";
      }
      case "rating": {
        var r2 = Number(a);
        if (r2 < 1 || r2 > ((item.rating && item.rating.max) || 5)) return MSG.invalid;
        return "";
      }
      case "file": {
        var max = (item.file && item.file.maxFiles) || 1;
        if (a.length > max) return MSG.files;
        var allow = allowedExt(item);
        if (allow && a.some(function (f) { return allow.indexOf(ext(f.name)) < 0; })) return MSG.fileType;
        return "";
      }
      default: return "";
    }
  }

  // ——— مسار الأقسام: الترتيب الذي يمر به المجيب حسب إجاباته ———
  function nextIndex(survey, idx, answers) {
    var secs = survey.sections || [], sec = secs[idx], target = sec.next || "";
    (sec.items || []).forEach(function (it) {
      if (!it.branch || !TYPES[it.type] || !TYPES[it.type].branch) return;
      var a = answers[it.id];
      if (!a) return;
      if (a.o != null) { if (it.otherGo) target = it.otherGo; return; }
      var lab = (a.c || [])[0];
      (it.options || []).forEach(function (o) { if (o.label === lab && o.go) target = o.go; });
    });
    if (target === "submit") return -1;
    if (target) { for (var i = 0; i < secs.length; i++) if (secs[i].id === target) return i; }
    return idx + 1 < secs.length ? idx + 1 : -1;
  }
  function path(survey, answers) {
    var secs = survey.sections || [], out = [], seen = {}, i = 0;
    while (i >= 0 && i < secs.length && !seen[secs[i].id]) {
      seen[secs[i].id] = 1;
      out.push(secs[i].id);
      i = nextIndex(survey, i, answers || {});
    }
    return out;
  }
  // سؤال يظهر حسب إجابة سؤال سابق: showIf = { item: معرف السؤال, value: الخيار }
  function visible(it, answers) {
    var c = it.showIf;
    if (!c || !c.item) return true;
    var a = (answers || {})[c.item];
    if (a == null || a === "") return false;
    if (typeof a === "object" && !Array.isArray(a)) return (a.c || []).indexOf(c.value) >= 0 || (c.value === OTHER && a.o != null);
    return String(a) === String(c.value);
  }
  // العناصر الظاهرة في الأقسام التي مر بها المجيب فقط
  function pathItems(survey, answers) {
    var ids = path(survey, answers), out = [];
    (survey.sections || []).forEach(function (s) { if (ids.indexOf(s.id) >= 0) (s.items || []).forEach(function (it) { if (visible(it, answers)) out.push(it); }); });
    return out;
  }
  // الرابط المخصص: حروف إنجليزية صغيرة أو عربية وأرقام وشرطات
  function slugify(v) {
    return digits(v).trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/[^a-z0-9\u0621-\u064A-]/g, "")
      .replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  }

  // ——— تحقق كامل قبل الحفظ (يستعمله الخادم) ———
  function validate(survey, answers, email) {
    var st = survey.settings || {};
    if (st.collectEmail === "required" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "").trim())) return "البريد الإلكتروني مطلوب";
    var list = pathItems(survey, answers);
    for (var i = 0; i < list.length; i++) {
      var err = check(list[i], answers[list[i].id]);
      if (err) return "«" + (list[i].title || "سؤال") + "»: " + err;
    }
    return "";
  }

  // ——— التصحيح ———
  function keyText(item) {
    var q = item.quiz || {};
    if (item.type === "grid") return (item.rows || []).map(function (r) { return r.label + ": " + ((q.gridKey || {})[r.id] || "—"); }).join("، ");
    return (q.key || []).join("، ");
  }
  function grade(survey, answers) {
    var st = survey.settings || {};
    if (!st.quiz || !st.quiz.on) return null;
    var res = { earned: 0, total: 0, items: [] };
    pathItems(survey, answers).forEach(function (it) {
      if (!TYPES[it.type] || !TYPES[it.type].grade) return;
      var q = it.quiz || {}, pts = Number(q.points) || 0;
      var hasKey = it.type === "grid" ? q.gridKey && Object.keys(q.gridKey).length : q.key && q.key.length;
      if (!pts || !hasKey) return;
      var a = answers[it.id], ok = false;
      if (!isEmpty(it, a)) {
        if (it.type === "short") {
          ok = q.key.some(function (k) { return norm(k) === norm(a); });
        } else if (it.type === "radio" || it.type === "dropdown") {
          ok = a.o == null && q.key.indexOf((a.c || [])[0]) >= 0;
        } else if (it.type === "checkbox") {
          var got = (a.c || []).slice().sort().join("\u0001"), want = q.key.slice().sort().join("\u0001");
          ok = a.o == null && got === want;
        } else if (it.type === "grid") {
          ok = (it.rows || []).every(function (r) { return !q.gridKey[r.id] || a[r.id] === q.gridKey[r.id]; });
        }
      }
      res.total += pts;
      if (ok) res.earned += pts;
      res.items.push({ id: it.id, title: it.title, ok: ok, points: pts, earned: ok ? pts : 0, key: keyText(it), fb: ok ? q.fbOk || "" : q.fbBad || "" });
    });
    return res;
  }

  // ——— ما يراه المجيب: بلا مفتاح الإجابات ولا إعدادات الإدارة ———
  function publicView(survey) {
    var s = clone(survey), st = s.settings || {};
    items(s).forEach(function (it) {
      if (it.quiz) it.quiz = { points: Number(it.quiz.points) || 0 };
    });
    s.settings = {
      collectEmail: st.collectEmail || "off", allowEdit: !!st.allowEdit, showProgress: st.showProgress !== false,
      shuffle: !!st.shuffle, confirmation: st.confirmation || "", allowAnother: st.allowAnother !== false,
      showSummary: !!st.showSummary, oneResponse: !!st.oneResponse, numbered: st.numbered !== false, sendCopy: !!st.sendCopy,
      quiz: st.quiz && st.quiz.on ? { on: true, release: st.quiz.release || "now", showPoints: st.quiz.showPoints !== false } : { on: false }
    };
    delete s.owner; delete s.editors;
    s.hasCode = !!st.accessCode;
    return s;
  }

  // ——— أعمدة ورقة الردود ———
  function columns(survey) {
    var cols = [];
    questions(survey).forEach(function (it) {
      if (TYPES[it.type].grid) (it.rows || []).forEach(function (r) { cols.push({ key: it.id + "." + r.id, title: (it.title || "سؤال") + " [" + r.label + "]" }); });
      else cols.push({ key: it.id, title: it.title || "سؤال" });
    });
    return cols;
  }
  function cellText(item, a, rowId) {
    if (isEmpty(item, a)) return "";
    switch (item.type) {
      case "radio": case "dropdown": case "checkbox":
        return (a.c || []).concat(a.o != null ? [a.o] : []).join("، ");
      case "grid": case "checkgrid":
        return [].concat(a[rowId] || []).join("، ");
      case "file": return a.map(function (f) { return f.url || f.name; }).join("\n");
      default: return String(a);
    }
  }
  function cell(item, a, rowId) {
    var t = cellText(item, a, rowId);
    if ((item.type === "scale" || item.type === "rating") && t !== "") return Number(t);
    if (item.type === "short" && item.validation && item.validation.kind === "number" && t !== "" && !isNaN(Number(digits(t)))) return Number(digits(t));
    return t;
  }
  function cellFor(survey, key, answers) {
    var p = key.split("."), it = findItem(survey, p[0]);
    return it ? cell(it, answers[it.id], p[1]) : "";
  }

  // ——— ملخص سؤال من مجموعة ردود ———
  function aggregate(item, list) {
    var out = { id: item.id, type: item.type, title: item.title, n: 0 };
    var answered = list.filter(function (a) { return !isEmpty(item, a); });
    out.n = answered.length;
    if (TYPES[item.type].choice) {
      var counts = (item.options || []).map(function (o) { return { label: o.label, n: 0 }; }), other = 0, others = [];
      answered.forEach(function (a) {
        (a.c || []).forEach(function (c) { counts.forEach(function (x) { if (x.label === c) x.n++; }); });
        if (a.o != null) { other++; others.push(String(a.o)); }
      });
      if (item.other || other) counts.push({ label: OTHER, n: other, other: true });
      out.counts = counts; out.others = others;
    } else if (item.type === "scale" || item.type === "rating") {
      var lo = item.type === "rating" ? 1 : ((item.scale && item.scale.min != null) ? item.scale.min : 1);
      var hi = item.type === "rating" ? ((item.rating && item.rating.max) || 5) : ((item.scale && item.scale.max) || 5);
      var c2 = [], sum = 0;
      for (var v = lo; v <= hi; v++) c2.push({ label: String(v), n: 0 });
      answered.forEach(function (a) { var n = Number(a); sum += n; var x = c2[n - lo]; if (x) x.n++; });
      out.counts = c2; out.avg = answered.length ? sum / answered.length : 0;
    } else if (TYPES[item.type].grid) {
      out.cols = (item.cols || []).map(function (c) { return c.label; });
      out.rows = (item.rows || []).map(function (r) {
        var cs = out.cols.map(function () { return 0; });
        answered.forEach(function (a) { [].concat(a[r.id] || []).forEach(function (c) { var i = out.cols.indexOf(c); if (i >= 0) cs[i]++; }); });
        return { label: r.label, counts: cs };
      });
    } else if (item.type === "file") {
      out.files = [];
      answered.forEach(function (a) { a.forEach(function (f) { out.files.push(f); }); });
    } else {
      out.texts = answered.map(function (a) { return String(a); });
    }
    return out;
  }
  function summary(survey, answerList, choiceOnly) {
    return questions(survey).filter(function (it) {
      return !choiceOnly || TYPES[it.type].choice || TYPES[it.type].grid || it.type === "scale" || it.type === "rating";
    }).map(function (it) {
      return aggregate(it, answerList.map(function (ans) { return (ans || {})[it.id]; }));
    });
  }

  // ——— استبانة جديدة ———
  function blank(title) {
    return {
      id: "", slug: "", official: false, title: title || "استبانة بلا عنوان", description: "", kicker: "استبانة",
      theme: { accent: "navy" },
      settings: {
        accepting: true, opensAt: "", closesAt: "", closedMessage: "", maxResponses: 0,
        collectEmail: "off", oneResponse: false, allowEdit: false, sendCopy: false, accessCode: "",
        showProgress: true, shuffle: false, numbered: true, confirmation: "", allowAnother: true, showSummary: false,
        notifyEmails: "", quiz: { on: false, release: "now", showMissed: true, showCorrect: true, showPoints: true }
      },
      sections: [{ id: uid(), title: "", description: "", next: "", items: [] }]
    };
  }
  function newItem(type) {
    var it = { id: uid(), type: type, title: "", description: "", required: false };
    if (TYPES[type].choice) { it.options = [{ label: "الخيار ١" }]; it.other = false; it.shuffle = false; }
    if (type === "scale") it.scale = { min: 1, max: 5, minLabel: "", maxLabel: "" };
    if (type === "rating") it.rating = { max: 5 };
    if (TYPES[type].grid) { it.rows = [{ id: uid(6), label: "الصف ١" }]; it.cols = [{ label: "العمود ١" }]; it.onePerCol = false; }
    if (type === "date") it.date = { time: false };
    if (type === "time") it.time = { duration: false };
    if (type === "file") it.file = { kinds: [], maxFiles: 1, maxMB: 10 };
    if (type === "image" || type === "video" || type === "download") it.media = { url: "", caption: "" };
    if (TYPES[type].grade) it.quiz = { points: 0, key: [], gridKey: {}, fbOk: "", fbBad: "" };
    return it;
  }

  // هل تستقبل الاستبانة ردودا الآن؟ يرجع "" أو سبب الإغلاق
  function closedReason(survey, count, now) {
    var st = survey.settings || {};
    var t = now || new Date();
    if (!st.accepting) return "closed";
    if (st.opensAt && t < new Date(st.opensAt)) return "notyet";
    if (st.closesAt && t > new Date(st.closesAt)) return "ended";
    if (Number(st.maxResponses) > 0 && Number(count || 0) >= Number(st.maxResponses)) return "full";
    return "";
  }

  return {
    TYPES: TYPES, FILE_KINDS: FILE_KINDS, OTHER: OTHER, MSG: MSG,
    uid: uid, digits: digits, toAr: toAr, clone: clone, isQ: isQ, items: items, questions: questions, findItem: findItem,
    ext: ext, allowedExt: allowedExt, isEmpty: isEmpty, check: check, nextIndex: nextIndex, path: path, pathItems: pathItems, visible: visible, slugify: slugify,
    validate: validate, grade: grade, publicView: publicView, columns: columns, cell: cell, cellText: cellText, cellFor: cellFor,
    aggregate: aggregate, summary: summary, blank: blank, newItem: newItem, closedReason: closedReason
  };
})();
if (typeof window !== "undefined") window.GSchema = GSchema;
if (typeof module !== "undefined" && module.exports) module.exports = GSchema;   // لخادم MCP على Netlify


/**
 * منصة الاستبانات — جمعية غراس لتنمية الطفل
 * خادم المنصة على Google Apps Script: يحفظ الاستبانات والردود في هذا الملف (قوقل شيتس)،
 * والملفات المرفوعة في Google Drive، ويرسل التنبيهات بالبريد.
 * يحتاج ملف Schema.gs (نسخة من public/schema.js) في المشروع نفسه.
 *
 * طريقة التركيب في surveys/README.md
 */

// ===================== الإعدادات =====================
const SETTINGS = {
  // اسم مجلد الملفات المرفوعة في Google Drive
  FILES_FOLDER: 'منصة الاستبانات — الملفات',
  // اسم مجلد ملفات الردود في Google Drive: لكل استبانة ملف قوقل شيتس مستقل باسمها
  RESPONSES_FOLDER: 'منصة الاستبانات — الردود',
  // الحد الأقصى لحجم الملف الواحد (ميغابايت)
  MAX_FILE_MB: 10,
  // مدة الجلسة بعد الدخول (ثوان، الحد الأعلى ٦ ساعات)
  SESSION_SECONDS: 21600,
  // رمز دخول «مدير المنصة» الذي تكتبه الدالة setup في ورقة المستخدمين
  ADMIN_CODE: '1198'
};

const SH_USERS = 'المستخدمون';
const SH_REG = 'الاستبانات';
const SH_LOG = 'سجل الردود';
const REG_HEAD = ['المعرف', 'العنوان', 'المالك', 'المحررون', 'أنشئت', 'آخر تعديل', 'الردود', 'ورقة الردود', 'أعمدة الردود', 'محذوفة', 'الرابط'];
const DEF_COL = REG_HEAD.length + 1;   // أول عمود للتعريف
const DEF_CHUNKS = 10;
const LOG_HEAD = ['رقم المرجع', 'الاستبانة', 'الوقت', 'البريد', 'رمز التعديل', 'الدرجة'];
const ANS_COL = LOG_HEAD.length + 1;   // أول عمود للإجابات
const ANS_CHUNKS = 5;
const CHUNK = 45000;
const FIXED_COLS = ['رقم المرجع', 'وقت الإرسال', 'البريد الإلكتروني', 'الدرجة'];

// ===================== نقاط الاستقبال =====================
function doGet() { return json({ ok: true, service: 'gheras-surveys' }); }

function doPost(e) {
  try {
    const p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const pub = { form: actForm, upload: actUpload, submit: actSubmit, summary: actSummary, login: actLogin };
    const adm = { list: actList, get: actGet, save: actSave, remove: actRemove, responses: actResponses, delResponse: actDelResponse, users: actUsers };
    if (pub[p.action]) return json(pub[p.action](p));
    if (adm[p.action]) {
      const user = session(p.token);
      if (!user) return json({ ok: false, auth: true, error: 'انتهت الجلسة، ادخل مرة أخرى' });
      return json(adm[p.action](p, user));
    }
    return json({ ok: false, error: 'طلب غير معروف' });
  } catch (err) {
    console.error(err && err.stack || err);
    return json({ ok: false, error: 'حدث خطأ في الخادم، حاول مرة أخرى' });
  }
}

function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ss() { return SpreadsheetApp.getActiveSpreadsheet(); }
function sheet(name) { const s = ss().getSheetByName(name); if (!s) throw new Error('شغل الدالة setup أولا'); return s; }

// يمنع حقن المعادلات ويقص النص الطويل
function clean(v, max) {
  let s = v == null ? '' : String(v);
  if (max && s.length > max) s = s.slice(0, max);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}
function iso(v) { if (!v) return ''; const d = v instanceof Date ? v : new Date(v); return isNaN(d) ? '' : d.toISOString(); }

// ===================== الدخول والجلسات =====================
function actLogin(p) {
  const code = String(p.code || '').trim();
  if (!code) return { ok: false, error: 'أدخل رمزك الشخصي' };
  const rows = sheet(SH_USERS).getDataRange().getValues().slice(1);
  const r = rows.find(x => String(x[1]).trim() === code && String(x[4]).trim() !== 'لا' && String(x[0]).trim());
  if (!r) { Utilities.sleep(600); return { ok: false, error: 'رمز الدخول غير صحيح' }; }
  const user = { name: String(r[0]).trim(), role: String(r[2]).trim() === 'مدير' ? 'مدير' : 'مصمم', email: String(r[3] || '').trim(), spaces: spacesOf(r) };
  if (p.space && user.spaces.indexOf(p.space) < 0) return { ok: false, error: 'هذا الرمز لا يفتح واجهة ' + SPACE_NAMES[p.space] };
  const token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(user), SETTINGS.SESSION_SECONDS);
  return { ok: true, token: token, user: { name: user.name, role: user.role, spaces: user.spaces } };
}
function session(token) {
  if (!token) return null;
  const raw = CacheService.getScriptCache().get('s_' + token);
  if (!raw) return null;
  const u = JSON.parse(raw);
  // إذا ألغي المستخدم من الورقة تنتهي جلسته
  const rows = sheet(SH_USERS).getDataRange().getValues().slice(1);
  const r = rows.find(x => String(x[0]).trim() === u.name);
  if (!r || String(r[4]).trim() === 'لا') return null;
  u.role = String(r[2]).trim() === 'مدير' ? 'مدير' : 'مصمم';
  u.spaces = spacesOf(r);
  return u;
}
// الواجهات التي يفتحها الرمز: المدير يفتح الثلاث، وغيره حسب عمود «الواجهات» (فارغ = الاستبانات)
const SPACE_NAMES = { admin: 'الإدارة', survey: 'الاستبانات', ads: 'إعلانات البرامج' };
function spacesOf(r) {
  if (String(r[2]).trim() === 'مدير') return ['admin', 'survey', 'ads'];
  const t = String(r[5] || '');
  const out = [];
  if (/الإدارة|الادارة/.test(t)) out.push('admin');
  if (/الاستبانات|الإستبانات/.test(t) || !t.trim()) out.push('survey');
  if (/الإعلانات|الاعلانات/.test(t)) out.push('ads');
  return out;
}
function spaceOf(s) { return s.space || (s.official ? 'admin' : 'survey'); }
function actUsers() {
  const rows = sheet(SH_USERS).getDataRange().getValues().slice(1);
  return { ok: true, users: rows.filter(x => String(x[0]).trim() && String(x[4]).trim() !== 'لا').map(x => String(x[0]).trim()) };
}
function can(user, rec) { return user.role === 'مدير' || rec.owner === user.name || rec.editors.indexOf(user.name) >= 0; }

// ===================== سجل الاستبانات =====================
function readChunks(row, from, n) { return row.slice(from - 1, from - 1 + n).join(''); }
function chunks(text, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(text.slice(i * CHUNK, (i + 1) * CHUNK));
  return out;
}
function regAll() {
  const sh = sheet(SH_REG);
  const last = sh.getLastRow();
  if (last < 2) return [];
  const vals = sh.getRange(2, 1, last - 1, REG_HEAD.length + DEF_CHUNKS).getValues();
  return vals.map((r, i) => ({
    row: i + 2, id: String(r[0]), title: String(r[1]), owner: String(r[2]),
    editors: String(r[3] || '').split('،').map(x => x.trim()).filter(Boolean),
    created: iso(r[4]), updated: iso(r[5]), count: Number(r[6]) || 0, file: fileIdOf(r[7]),
    cols: r[8] ? JSON.parse(r[8]) : [], deleted: String(r[9]) === 'نعم', slug: String(r[10] || ''), raw: r
  })).filter(x => x.id);
}
// الاستبانة بمعرفها أو برابطها المخصص
function regFind(id) {
  const key = String(id || '').trim(), low = key.toLowerCase();
  if (!key) return null;
  return regAll().find(x => !x.deleted && (x.id === key || (x.slug && x.slug === low))) || null;
}
function regSurvey(rec) {
  const s = JSON.parse(readChunks(rec.raw, DEF_COL, DEF_CHUNKS) || '{}');
  s.id = rec.id; s.owner = rec.owner; s.editors = rec.editors; s.created = rec.created; s.updated = rec.updated;
  return normalize(s);
}
function normalize(s) {
  const b = GSchema.blank();
  s.settings = Object.assign(b.settings, s.settings || {});
  s.settings.quiz = Object.assign(b.settings.quiz, s.settings.quiz || {});
  s.theme = Object.assign({ accent: 'navy' }, s.theme || {});
  if (!s.sections || !s.sections.length) s.sections = b.sections;
  return s;
}
function regWrite(rec, survey) {
  const sh = sheet(SH_REG);
  const def = JSON.stringify(Object.assign({}, survey, { owner: undefined, editors: undefined, created: undefined, updated: undefined }));
  if (def.length > CHUNK * DEF_CHUNKS) throw new Error('too big');
  const row = [rec.id, clean(survey.title, 200), rec.owner, rec.editors.join('، '), new Date(rec.created), new Date(rec.updated), rec.count,
    rec.file || '', JSON.stringify(rec.cols), rec.deleted ? 'نعم' : '', survey.slug || ''].concat(chunks(def, DEF_CHUNKS));
  if (!rec.row) rec.row = sh.getLastRow() + 1;
  sh.getRange(rec.row, 1, 1, row.length).setValues([row]);
}

// ===================== ملفات الردود =====================
// لكل استبانة ملف قوقل شيتس مستقل باسمها، في مجلد «منصة الاستبانات — الردود» في درايف.
// يحفظ معرف الملف في عمود «ورقة الردود» في ورقة الاستبانات.
function fileIdOf(v) {
  const t = String(v == null ? '' : v).trim();
  return /^\d*$/.test(t) ? '' : t;   // رقم = ورقة داخلية من نسخة سابقة، فينشأ لها ملف جديد
}
function fileName(title) {
  return String(title || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'استبانة بلا عنوان';
}
function driveFolder(prop, name) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(prop);
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* أنشئه من جديد */ } }
  const f = DriveApp.createFolder(name);
  props.setProperty(prop, f.getId());
  return f;
}
function respBook(rec) {
  if (!rec.file) return null;
  try {
    if (DriveApp.getFileById(rec.file).isTrashed()) return null;
    return SpreadsheetApp.openById(rec.file);
  } catch (e) { return null; }
}
function respSheet(rec, survey) {
  const book = respBook(rec);
  if (book) return book.getSheets()[0];
  const nb = SpreadsheetApp.create(fileName(survey.title));
  nb.setSpreadsheetTimeZone('Asia/Riyadh');
  DriveApp.getFileById(nb.getId()).moveTo(driveFolder('RESPONSES_FOLDER_ID', SETTINGS.RESPONSES_FOLDER));
  const sh = nb.getSheets()[0];
  sh.setName('الردود');
  sh.setRightToLeft(true);
  sh.getRange(1, 1, 1, FIXED_COLS.length).setValues([FIXED_COLS]);
  sh.setFrozenRows(1);
  sh.setFrozenColumns(1);
  sh.getRange('B2:B').setNumberFormat('yyyy/mm/dd hh:mm');
  rec.file = nb.getId();
  rec.cols = [];
  return sh;
}
// يضيف أعمدة الأسئلة الجديدة ويحدث عناوين الموجودة؛ لا يحذف عمودا حتى لا تضيع ردود سابقة
function syncColumns(rec, survey, sh) {
  const want = GSchema.columns(survey);
  want.forEach(c => { if (!rec.cols.some(x => x.key === c.key)) rec.cols.push({ key: c.key, title: c.title }); });
  const titles = rec.cols.map(c => { const w = want.find(x => x.key === c.key); return w ? w.title : c.title; });
  rec.cols.forEach((c, i) => { c.title = titles[i]; });
  const head = FIXED_COLS.concat(titles);
  if (sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
  sh.getRange(1, 1, 1, head.length).setValues([head])
    .setFontWeight('bold').setBackground('#1C437D').setFontColor('#ffffff').setWrap(true).setVerticalAlignment('middle');
  // إذا تغير عنوان الاستبانة يتغير اسم ملفها
  const book = sh.getParent(), name = fileName(survey.title);
  if (book.getName() !== name) book.rename(name);
}
function respRow(rec, survey, ref, time, email, grade, answers) {
  return [ref, time, clean(email, 200), grade ? grade.earned + '/' + grade.total : '']
    .concat(rec.cols.map(c => { const v = GSchema.cellFor(survey, c.key, answers); return typeof v === 'number' ? v : clean(v, 5000); }));
}
function findRef(sh, ref) {
  const f = sh.getRange('A:A').createTextFinder(ref).matchEntireCell(true).findNext();
  return f ? f.getRow() : 0;
}

// ===================== الإدارة =====================
function actList(p, user) {
  if (p.space && user.spaces.indexOf(p.space) < 0) return { ok: false, error: 'لا تملك صلاحية هذه الواجهة' };
  return { ok: true, surveys: regAll().filter(r => !r.deleted && can(user, r)).map(r => ({ r: r, s: regSurvey(r) }))
    .filter(x => !p.space || spaceOf(x.s) === p.space).map(x => {
    const r = x.r, s = x.s;
    return { id: r.id, title: s.title, owner: r.owner, updated: r.updated, created: r.created, count: r.count,
      accepting: !!s.settings.accepting, reason: GSchema.closedReason(s, r.count), quiz: !!s.settings.quiz.on,
      questions: GSchema.questions(s).length, accent: s.theme.accent || 'navy', slug: s.slug || '', official: !!s.official };
  }) };
}
function sheetUrl(rec) { return rec.file ? 'https://docs.google.com/spreadsheets/d/' + rec.file + '/edit' : ''; }
function actGet(p, user) {
  const rec = regFind(p.id);
  if (!rec || !can(user, rec)) return { ok: false, error: 'الاستبانة غير موجودة أو لا تملك صلاحيتها' };
  return { ok: true, survey: regSurvey(rec), count: rec.count, sheetUrl: sheetUrl(rec) };
}
function actSave(p, user) {
  const s = normalize(p.survey || {});
  delete s._full;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    s.slug = GSchema.slugify(s.slug || '');
    if (s.slug && regAll().some(x => !x.deleted && x.id !== s.id && (x.slug === s.slug || x.id === s.slug))) return { ok: false, error: 'الرابط «' + s.slug + '» مستخدم في استبانة أخرى، اختر اسما غيره' };
    let rec = s.id ? regFind(s.id) : null;
    if (s.id && !rec) return { ok: false, error: 'الاستبانة غير موجودة' };
    const now = new Date().toISOString();
    if (rec) {
      if (!can(user, rec)) return { ok: false, error: 'لا تملك صلاحية تعديل هذه الاستبانة' };
      s.space = spaceOf(regSurvey(rec));
      if (p.base && rec.updated && Math.abs(new Date(p.base) - new Date(rec.updated)) > 1000) return { ok: false, conflict: true, error: 'عدل شخص آخر هذه الاستبانة الآن' };
      // المالك وحده (أو المدير) يغير المتعاونين
      if (rec.owner === user.name || user.role === 'مدير') rec.editors = (s.editors || []).map(String);
    } else {
      const all = regAll().map(x => x.id);
      let id; do { id = GSchema.uid(6); } while (all.indexOf(id) >= 0);
      s.space = spaceOf(s) === 'admin' ? 'admin' : 'survey';
      rec = { row: 0, id: id, owner: user.name, editors: [], created: now, count: 0, file: '', cols: [], deleted: false };
      s.id = id;
    }
    if (user.spaces.indexOf(s.space) < 0) return { ok: false, error: 'لا تملك صلاحية واجهة ' + SPACE_NAMES[s.space] };
    rec.updated = now;
    const sh = respSheet(rec, s);
    syncColumns(rec, s, sh);
    try { regWrite(rec, s); } catch (e) { return { ok: false, error: 'الاستبانة كبيرة جدا، قسمها إلى استبانتين' }; }
    return { ok: true, id: rec.id, updated: rec.updated, owner: rec.owner };
  } finally { lock.releaseLock(); }
}
function actRemove(p, user) {
  const rec = regFind(p.id);
  if (!rec || !can(user, rec)) return { ok: false, error: 'الاستبانة غير موجودة' };
  if (rec.owner !== user.name && user.role !== 'مدير') return { ok: false, error: 'يحذف الاستبانة مالكها أو المدير فقط' };
  sheet(SH_REG).getRange(rec.row, REG_HEAD.indexOf('محذوفة') + 1).setValue('نعم');
  const book = respBook(rec);
  if (book) { try { book.rename('محذوفة — ' + book.getName()); } catch (e) { /* تجاهل */ } }
  return { ok: true };
}
function logRows(id) {
  const sh = sheet(SH_LOG), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, LOG_HEAD.length + ANS_CHUNKS).getValues()
    .map((r, i) => ({ row: i + 2, r: r })).filter(x => String(x.r[1]) === id);
}
function actResponses(p, user) {
  const rec = regFind(p.id);
  if (!rec || !can(user, rec)) return { ok: false, error: 'الاستبانة غير موجودة' };
  const list = logRows(rec.id).map(x => ({
    ref: String(x.r[0]), time: iso(x.r[2]), email: String(x.r[3] || ''), score: String(x.r[5] || ''),
    answers: JSON.parse(readChunks(x.r, ANS_COL, ANS_CHUNKS) || '{}')
  }));
  return { ok: true, list: list, sheetUrl: sheetUrl(rec) };
}
function actDelResponse(p, user) {
  const rec = regFind(p.id);
  if (!rec || !can(user, rec)) return { ok: false, error: 'الاستبانة غير موجودة' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const hit = logRows(rec.id).find(x => String(x.r[0]) === String(p.ref));
    if (hit) sheet(SH_LOG).deleteRow(hit.row);
    const book = respBook(rec), sh = book ? book.getSheets()[0] : null;
    if (sh) { const row = findRef(sh, String(p.ref)); if (row > 1) sh.deleteRow(row); }
    rec.count = Math.max(0, logRows(rec.id).length);
    sheet(SH_REG).getRange(rec.row, 7).setValue(rec.count);
    return { ok: true };
  } finally { lock.releaseLock(); }
}

// ===================== المجيب =====================
function actForm(p) {
  const rec = regFind(p.id);
  if (!rec) return { ok: false, missing: true, error: 'الاستبانة غير موجودة أو حذفت' };
  const s = regSurvey(rec), st = s.settings;
  const brief = { title: s.title, kicker: s.kicker, description: s.description, theme: s.theme };
  const reason = GSchema.closedReason(s, rec.count);
  if (reason && !p.edit) return { ok: true, closed: reason, opens: st.opensAt || '', message: st.closedMessage || '', survey: brief };
  if (st.accessCode && String(p.code || '').trim() !== String(st.accessCode).trim()) {
    return p.code ? { ok: false, error: 'رمز الاستبانة غير صحيح' } : { ok: true, needCode: true, survey: brief };
  }
  let prev = null;
  if (p.edit) {
    const hit = st.allowEdit ? logRows(rec.id).find(x => String(x.r[4]) === String(p.edit)) : null;
    if (!hit) return { ok: false, error: 'رابط التعديل غير صالح' };
    prev = { ref: String(hit.r[0]), email: String(hit.r[3] || ''), answers: JSON.parse(readChunks(hit.r, ANS_COL, ANS_CHUNKS) || '{}') };
  }
  return { ok: true, survey: GSchema.publicView(s), prev: prev };
}

function filesFolder(rec, survey) {
  const props = PropertiesService.getScriptProperties();
  let root = null;
  const id = props.getProperty('FILES_FOLDER_ID');
  if (id) { try { root = DriveApp.getFolderById(id); } catch (e) { root = null; } }
  if (!root) { root = DriveApp.createFolder(SETTINGS.FILES_FOLDER); props.setProperty('FILES_FOLDER_ID', root.getId()); }
  const name = String(survey.title || 'استبانة').replace(/[\\/]/g, ' ').slice(0, 80) + ' (' + rec.id + ')';
  const it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}
function actUpload(p) {
  const rec = regFind(p.id);
  if (!rec) return { ok: false, error: 'الاستبانة غير موجودة' };
  const s = regSurvey(rec);
  if (GSchema.closedReason(s, rec.count) && !p.edit) return { ok: false, error: 'الاستبانة لا تستقبل ردودا الآن' };
  if (s.settings.accessCode && String(p.code || '').trim() !== String(s.settings.accessCode).trim()) return { ok: false, error: 'رمز الاستبانة غير صحيح' };
  const it = GSchema.findItem(s, p.item);
  if (!it || it.type !== 'file') return { ok: false, error: 'سؤال الملف غير موجود' };
  const allow = GSchema.allowedExt(it);
  if (allow && allow.indexOf(GSchema.ext(p.name)) < 0) return { ok: false, error: 'نوع الملف غير مسموح' };
  const bytes = Utilities.base64Decode(String(p.data || ''));
  const maxMB = Math.min((it.file && it.file.maxMB) || 10, SETTINGS.MAX_FILE_MB);
  if (!bytes.length) return { ok: false, error: 'الملف فارغ' };
  if (bytes.length > maxMB * 1024 * 1024) return { ok: false, error: 'الملف أكبر من الحد المسموح' };
  const name = String(it.title || 'ملف').slice(0, 60) + ' - ' + String(p.name || 'ملف').slice(0, 120);
  const file = filesFolder(rec, s).createFile(Utilities.newBlob(bytes, String(p.type || 'application/octet-stream').slice(0, 100), name));
  return { ok: true, url: file.getUrl() };
}

function actSubmit(p) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  let mail = null;
  try {
    const rec = regFind(p.id);
    if (!rec) return { ok: false, error: 'الاستبانة غير موجودة' };
    const s = regSurvey(rec), st = s.settings;
    const logs = logRows(rec.id);
    const editHit = p.edit && st.allowEdit ? logs.find(x => String(x.r[4]) === String(p.edit)) : null;
    if (p.edit && !editHit) return { ok: false, error: 'رابط التعديل غير صالح' };
    if (!editHit && GSchema.closedReason(s, rec.count)) return { ok: false, error: 'الاستبانة لا تستقبل ردودا الآن' };
    if (st.accessCode && String(p.code || '').trim() !== String(st.accessCode).trim()) return { ok: false, error: 'رمز الاستبانة غير صحيح' };

    // لا نحفظ إلا إجابات الأسئلة الموجودة في المسار الذي مر به المجيب
    const raw = p.answers || {}, answers = {};
    GSchema.pathItems(s, raw).forEach(it => { if (GSchema.isQ(it) && raw[it.id] != null) answers[it.id] = trimAnswer(raw[it.id]); });
    const err = GSchema.validate(s, answers, p.email);
    if (err) return { ok: false, error: err };
    const email = String(p.email || '').trim().toLowerCase().slice(0, 200);
    if (!editHit && st.oneResponse && email && logs.some(x => String(x.r[3]).toLowerCase() === email)) return { ok: false, error: 'سبق أن أرسل رد بهذا البريد' };
    const ansJson = JSON.stringify(answers);
    if (ansJson.length > CHUNK * ANS_CHUNKS) return { ok: false, error: 'الرد طويل جدا' };

    const grade = GSchema.grade(s, answers);
    const now = new Date();
    const ref = editHit ? String(editHit.r[0]) : 'ST-' + Utilities.formatDate(now, 'Asia/Riyadh', 'yyMMdd') + '-' + GSchema.uid(4).toUpperCase();
    const tok = editHit ? String(editHit.r[4]) : GSchema.uid(20);
    const logRow = [ref, rec.id, now, email, tok, grade ? grade.earned + '/' + grade.total : ''].concat(chunks(ansJson, ANS_CHUNKS));

    const sh = respSheet(rec, s);
    syncColumns(rec, s, sh);
    const row = respRow(rec, s, ref, now, email, grade, answers);
    if (editHit) {
      sheet(SH_LOG).getRange(editHit.row, 1, 1, logRow.length).setValues([logRow]);
      const r = findRef(sh, ref);
      if (r > 1) sh.getRange(r, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
    } else {
      sheet(SH_LOG).appendRow(logRow);
      sh.appendRow(row);
      rec.count = logs.length + 1;
    }
    regWrite(rec, s);
    mail = { s: s, rec: rec, ref: ref, email: email, answers: answers, grade: grade, edited: !!editHit };
    return { ok: true, ref: ref, edit: st.allowEdit ? tok : '', grade: releaseGrade(s, grade) };
  } finally {
    lock.releaseLock();
    if (mail) { try { sendMails(mail); } catch (e) { console.error(e); } }
  }
}
// يقص النصوص الطويلة داخل الإجابة
function trimAnswer(a) {
  if (typeof a === 'string') return a.slice(0, 5000);
  if (Array.isArray(a)) return a.slice(0, 20).map(x => (typeof x === 'object' && x ? { name: String(x.name || '').slice(0, 200), url: String(x.url || '').slice(0, 500) } : String(x).slice(0, 500)));
  if (a && typeof a === 'object') {
    const o = {};
    Object.keys(a).slice(0, 100).forEach(k => { o[k] = trimAnswer(a[k]); });
    return o;
  }
  return a;
}
function releaseGrade(s, g) {
  const q = s.settings.quiz || {};
  if (!g || q.release === 'later') return null;
  return { earned: g.earned, total: g.total, items: g.items.map(x => ({
    id: x.id, title: x.title, ok: x.ok, points: q.showPoints !== false ? x.points : null, earned: q.showPoints !== false ? x.earned : null,
    key: q.showCorrect !== false ? x.key : '', fb: x.fb, show: q.showMissed !== false
  })) };
}
function actSummary(p) {
  const rec = regFind(p.id);
  if (!rec) return { ok: false, error: 'الاستبانة غير موجودة' };
  const s = regSurvey(rec);
  if (!s.settings.showSummary) return { ok: false, error: 'ملخص الردود غير متاح لهذه الاستبانة' };
  const list = logRows(rec.id).map(x => JSON.parse(readChunks(x.r, ANS_COL, ANS_CHUNKS) || '{}'));
  return { ok: true, n: list.length, title: s.title, theme: s.theme, summary: GSchema.summary(s, list, true) };
}

// ===================== البريد =====================
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function answersHtml(s, answers) {
  return '<table style="border-collapse:collapse;width:100%">' + GSchema.questions(s).filter(it => answers[it.id] != null).map(it => {
    let v;
    if (GSchema.TYPES[it.type].grid) v = (it.rows || []).map(r => r.label + ': ' + GSchema.cellText(it, answers[it.id], r.id)).join('<br>');
    else v = esc(GSchema.cellText(it, answers[it.id])).replace(/\n/g, '<br>');
    return '<tr><td style="padding:8px;border-bottom:1px solid #E6EAF1;color:#6F6F6E;vertical-align:top;width:40%">' + esc(it.title) + '</td><td style="padding:8px;border-bottom:1px solid #E6EAF1">' + v + '</td></tr>';
  }).join('') + '</table>';
}
function sendMails(m) {
  const st = m.s.settings;
  const wrap = (title, body) => '<div dir="rtl" style="font-family:Tahoma,Arial;font-size:15px;line-height:1.8;color:#14213A"><h2 style="color:#1C437D;margin:0 0 8px">' + esc(title) + '</h2>' + body +
    '<p style="color:#6F6F6E;font-size:13px">جمعية غراس لتنمية الطفل — منصة الاستبانات</p></div>';
  const to = String(st.notifyEmails || '').split(/[,،;\s]+/).filter(x => /@/.test(x)).slice(0, 10);
  if (to.length) {
    MailApp.sendEmail({ to: to.join(','), subject: (m.edited ? 'تعديل رد: ' : 'رد جديد: ') + m.s.title + ' — ' + m.ref,
      htmlBody: wrap((m.edited ? 'عدل مجيب رده على ' : 'رد جديد على ') + m.s.title,
        '<p>رقم المرجع: ' + m.ref + (m.email ? '<br>البريد: ' + esc(m.email) : '') + (m.grade ? '<br>الدرجة: ' + m.grade.earned + ' من ' + m.grade.total : '') + '<br>عدد الردود: ' + m.rec.count + '</p>' +
        answersHtml(m.s, m.answers) + '<p><a href="' + sheetUrl(m.rec) + '">فتح ورقة الردود</a></p>') });
  }
  if (st.sendCopy && m.email) {
    MailApp.sendEmail({ to: m.email, subject: 'نسخة من ردك: ' + m.s.title,
      htmlBody: wrap('نسخة من ردك', '<p>' + esc(m.s.title) + '<br>رقم المرجع: ' + m.ref + '</p>' + answersHtml(m.s, m.answers)) });
  }
}

// ===================== التهيئة =====================
/** شغل هذه الدالة مرة واحدة من المحرر لإنشاء الأوراق ومنح الصلاحيات */
function setup() {
  const book = ss();
  book.setSpreadsheetTimeZone('Asia/Riyadh');
  const head = (sh, h, color) => {
    sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold').setBackground(color || '#1C437D').setFontColor('#ffffff');
    sh.setFrozenRows(1); sh.setRightToLeft(true);
  };
  let u = book.getSheetByName(SH_USERS);
  if (!u) {
    u = book.insertSheet(SH_USERS, 0);
    head(u, ['الاسم', 'الرمز الشخصي', 'الدور (مدير / مصمم)', 'البريد', 'مفعل (نعم / لا)', 'الواجهات (الإدارة، الاستبانات، الإعلانات)']);
    const code = String(SETTINGS.ADMIN_CODE || ('gheras-' + GSchema.uid(6)));
    u.getRange('B:B').setNumberFormat('@');
    u.getRange(2, 1, 1, 6).setValues([['مدير المنصة', code, 'مدير', Session.getEffectiveUser().getEmail(), 'نعم', 'الإدارة، الاستبانات، الإعلانات']]);
    u.setColumnWidths(1, 6, 180);
    Logger.log('رمز دخول مدير المنصة: ' + code + ' (تغيره من ورقة المستخدمين)');
  }
  u.getRange('C2:C').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['مدير', 'مصمم'], true).build());
  u.getRange('E2:E').setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['نعم', 'لا'], true).build());
  let r = book.getSheetByName(SH_REG);
  if (!r) { r = book.insertSheet(SH_REG); head(r, REG_HEAD.concat(['التعريف'])); r.getRange('E2:F').setNumberFormat('yyyy/mm/dd hh:mm'); }
  let l = book.getSheetByName(SH_LOG);
  if (!l) { l = book.insertSheet(SH_LOG); head(l, LOG_HEAD.concat(['الإجابات']), '#6F6F6E'); l.getRange('C2:C').setNumberFormat('yyyy/mm/dd hh:mm'); }
  r.hideSheet(); l.hideSheet();
  const def = book.getSheetByName('Sheet1') || book.getSheetByName('الورقة1') || book.getSheetByName('ورقة1');
  if (def && book.getSheets().length > 1 && def.getLastRow() === 0) book.deleteSheet(def);
  DriveApp.getRootFolder();
  MailApp.getRemainingDailyQuota();
  Logger.log('تمت التهيئة.');
}
