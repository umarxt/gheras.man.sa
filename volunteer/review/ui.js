/* صفحة المراجعة: القائمة، والدخول بالحسابات التجريبية، ومحاكاة الوقت والموقع، والرسائل، وعرض الملفات. */
{
  const G = window.GSHost, $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const toAr = (v) => String(v).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const ROLE = { admin: "الإدارة", pm: "مدير المشروع", deputy: "النائب", programs: "إدارة البرامج", exec: "المدير التنفيذي", finance: "المالية", platform: "مسؤول المنصة الوطنية" };
  const P1 = { lat: 24.8, lng: 46.65 }, P2 = { lat: 24.71, lng: 46.68 }, OUT = { lat: 24.83, lng: 46.7 };
  const frame = $("#frame");
  let seed = G.seed(), who = "", curPage = "";

  // ——— البنود: نص القائمة كما كتبته، وتحته تلميح وأزرار تنقلك للمكان ———
  const L = (as, label) => ({ as, label: label || "ادخل كـ" + ROLE[as] });
  const SECTIONS = [
    { t: "قبل النقل وبعده", sub: "أغلبها على البيئة الحقيقية", items: [
      { t: "جدول المقارنة في HANDOVER: أعداد المتطوعين والطلبات والمواثيق متطابقة", real: "بعد النقل", hint: "أكتب الجدول عند النقل من نسخة الإنتاج الاحتياطية، قبله وبعده." },
      { t: "افتح ميثاقاً معتمداً قديماً، وتأكد إن التوقيع والختم يظهرون", real: "بعد النقل", hint: "يُختبر على بيانات الإنتاج. في هذه الصفحة الميثاق نسخة مبسطة لأن قوالب Google لا تعمل داخلها." },
      { t: "جرّب مسار المرحلة الأولى كامل بتسجيل جديد", hint: "تقدر تجربه هنا على «التطوع العام»، وتعيده على البيئة الحقيقية بعد النقل. رمز اعتماد المشرف: 4321", acts: [{ page: "index.html", label: "صفحة التسجيل" }, L("admin")] },
      { t: "مجلد private/ مو موجود في المستودع على GitHub", ok: "تحققتُ", hint: "المجلد مستثنى في ‎.gitignore، ولا يوجد منه أي ملف في المستودع. تقدر تتأكد من صفحة المستودع.", acts: [{ url: "https://github.com/umarxt/gheras.man.sa", label: "المستودع على GitHub" }] },
      { t: "بعد ما تغيّر خوادم الأسماء: موقع الجمعية يفتح، والنطاق الفرعي الثاني يفتح، والبريد يرسل ويستقبل", real: "بعد تغيير DNS", hint: "أجهّز قائمة سجلات DNS الحالية قبل النقل، وأتوقف لموافقتك قبل أي تغيير." }] },
    { t: "بوابة مدير المشروع", items: [
      { t: "من حساب الإدارة: اختر موظف مديراً لمشروع", hint: "«المشاريع» ← «مشروع جديد» ← احفظ، ثم «تعيين مدير» وابحث «خالد».", acts: [L("admin")] },
      { t: "من حساب المدير: أضف نائب", hint: "افتح المشروع ← «اختيار النائب» وابحث «نورة».", acts: [L("pm")] },
      { t: "أضف مشروع بدورين، واحد منهم فيه تعامل مع أطفال، وخلّ ساعات الأيام مختلفة", hint: "علّم «يتعامل مع الأطفال» في أحد الدورين، وغيّر ساعات كل يوم في الجدول.", acts: [L("pm")] },
      { t: "استنسخ المشروع، وتأكد إن الأدوار والساعات والتكاليف كلها انتقلت", acts: [L("pm")] }] },
    { t: "الانضمام", items: [
      { t: "افتح رابط الدعوة من جوالك: الدور والمهام والساعات والتكاليف تظهر قبل التسجيل", hint: "رابط دعوة «مخيم غراس الشتوي (تجريبي)»: يفتح على المشروع وأدواره قبل البيانات الشخصية. الزر الثاني يعرض النظام بمقاس الجوال.", acts: [{ invite: 0, label: "رابط الدعوة" }, { phone: true, label: "عرض الجوال" }] },
      { t: "أدخل هوية متطوع موجود في ورقة Data: بياناته وكوده يطلعون تلقائياً", hint: "اكتب الهوية 1010000103 (سلمان فهد المطيري، كوده V-103).", acts: [{ invite: 0, label: "رابط الدعوة" }] },
      { t: "سجّل متطوع عمره أقل من 18: يوصل رابط توقيع ولي الأمر", hint: "اختر تاريخ ميلاد بعد ٢٠٠٩، ثم افتح «الرسائل» وتلقى رابط ولي الأمر، وافتحه منها.", acts: [{ invite: 0, label: "رابط الدعوة" }, { msgs: true, label: "الرسائل" }] },
      { t: "حاول تسكّن متطوع في دور الأطفال قبل ما يستوفي متطلبات الحماية: لازم ينرفض", hint: "سجّل متطوعا في دور «ميسّر» (مع الأطفال) من رابط الدعوة، ثم حاول تسكينه من حساب المدير.", acts: [{ invite: 0, label: "رابط الدعوة" }, L("pm")] },
      { t: "مدير المشروع يوافق، ثم يوصل الإدارة تنبيه واتساب فتعمّد", acts: [L("pm"), { msgs: true, label: "الرسائل" }, L("admin")] },
      { t: "أضف مهمة طارئة: ما تتفعل قبل تعميد الإدارة", acts: [L("pm"), L("admin")] },
      { t: "صفحة المتطوع: ساعاته تظهر، وشهادة الخبرة تنزل PDF", hint: "في الموقع الحقيقي تُحفظ الشهادة PDF من نافذة الطباعة. هنا تراجع الشهادة كما تظهر.", acts: [{ vol: 0, label: "صفحة عبدالله الدوسري" }] }] },
    { t: "الحضور", sub: "بمحاكاة الوقت والموقع", note: "مواعيد «مخيم غراس الشتوي»: الأحد ٤:٠٠ م (٤ ساعات)، الثلاثاء ٤:٠٠ م (٣)، الأربعاء ٢:٠٠ م (٨). الأزرار تنقل الوقت لأقرب أحد، وموقعك داخل المشروع.", items: [
      { t: "قبل الموعد بـ25 دقيقة: ينرفض. قبله بـ20: ينقبل. بعده بـ11: ينرفض", hint: "اضغط الوقت ثم افتح صفحة المتطوع وجرّب «تسجيل الحضور».", acts: [{ sim: [0, "15:35"], label: "قبل ٢٥ د" }, { sim: [0, "15:40"], label: "قبل ٢٠ د" }, { sim: [0, "16:11"], label: "بعد ١١ د" }, { vol: 0, label: "صفحة المتطوع" }] },
      { t: "من خارج النطاق الجغرافي: ينرفض", acts: [{ sim: [0, "15:50"], geo: OUT, label: "قبل الموعد وخارج الموقع" }, { vol: 0, label: "صفحة المتطوع" }] },
      { t: "متطوع وصل متأخر 5 دقائق: ساعاته تنحسب من الموعد", acts: [{ sim: [0, "16:05"], label: "بعد ٥ د" }, { vol: 1, label: "صفحة فيصل الشمري" }, { sim: [0, "20:02"], label: "نهاية الدوام" }] },
      { t: "تنبيه الخروج يوصل، والمهلة 10 دقائق", hint: "سجّل حضور متطوع أولا، ثم انقل الوقت لنهاية الدوام وافتح «الرسائل».", acts: [{ sim: [0, "20:01"], label: "بعد النهاية بدقيقة" }, { sim: [0, "20:12"], label: "بعد المهلة" }, { msgs: true, label: "الرسائل" }, { vol: 0, label: "صفحة المتطوع" }] },
      { t: "تأكيد منتصف الدوام يشتغل في مشروع ومتعطّل في مشروع ثاني", hint: "«المخيم» فيه تأكيد المنتصف (الأحد ٦:٠٠ م)، و«النادي» بلا تأكيد (الاثنين ٥:٠٠ م، سعود القحطاني). سجّل الحضور أولا ثم انتقل للمنتصف.", acts: [{ sim: [0, "15:50"], label: "المخيم: وقت الحضور" }, { sim: [0, "18:02"], label: "المخيم: المنتصف" }, { vol: 0, label: "متطوع المخيم" }, { sim: [1, "16:50"], geo: P2, label: "النادي: وقت الحضور" }, { sim: [1, "18:32"], geo: P2, label: "النادي: المنتصف" }, { vol: 2, label: "متطوع النادي" }] },
      { t: "النائب يحضّر متطوع يدوياً", hint: "بعد ما تضيف النائب للمشروع من حساب المدير.", acts: [L("deputy")] },
      { t: "متطوع وصل 224 ساعة: ينمنع من ساعات زيادة", hint: "للتجربة بسرعة: الزر الأول يخفّض السقف إلى ٦ ساعات، ثم حضّر متطوعا يوم الأربعاء (٨ ساعات) فتُقص عند ٦. الزر الثاني يعيده ٢٢٤. والسقف يتعدل من «الإعدادات».", acts: [{ cap: 6, label: "السقف ٦ ساعات" }, { sim: [3, "13:45"], label: "الأربعاء قبل الموعد" }, { sim: [3, "22:02"], label: "الأربعاء بعد النهاية" }, { cap: 224, label: "أعد السقف ٢٢٤" }] }] },
    { t: "المسير", sub: "بمحاكاة التاريخ", note: "المسير يجمع حضور الدورة من ٢١ إلى ٢٠. ثبّت حضورا في الدورة أولا (قسم الحضور)، ثم انقل التاريخ ليوم ٢١.", items: [
      { t: "محاكاة يوم 21: يوصل التنبيه لمدير المشروع، والتعميد يمشي بالترتيب: مدير المشروع ثم إدارة البرامج ثم المدير التنفيذي ثم المالية", acts: [{ dom: [21, "09:05"], label: "يوم ٢١ الساعة ٩:٠٥" }, { msgs: true, label: "الرسائل" }, L("pm"), L("programs"), L("exec"), L("finance")] },
      { t: "محاكاة يوم 23: يوصل تنبيه بالمتأخر", acts: [{ dom: [23, "09:05"], label: "يوم ٢٣ الساعة ٩:٠٥" }, { msgs: true, label: "الرسائل" }] },
      { t: "إضافة ساعات فوق السقف: تنرفض", hint: "من صفحة المشروع ← «طلب إضافة» ← ساعات.", acts: [L("pm")] },
      { t: "مبلغ مقطوع بمبرر: ما يدخل المسير قبل التعميد، وبعده يطلع خيارا «إعلام المتطوع» و«سأعلمه بنفسي»", acts: [L("pm"), L("admin")] },
      { t: "متطوع بدون حضور مثبت أو بدون ميثاق: ما يطلع في المسير", hint: "اترك أحد المتطوعين بلا حضور، وتأكد أنه غائب عن المسير.", acts: [L("pm")] },
      { t: "الأهم: قارن المسير المُصدَّر مع آخر مسير فعلي عمود عمود: الأعمدة، والأكواد، واسم البنك، وتوزيع المكافأة على البرامج", hint: "من «المسير» ← «تصدير»: يظهر الملف هنا جدولا بدل تنزيله، فقارنه بآخر مسير عندك. الأكواد والبنوك والآيبانات هنا وهمية.", acts: [L("finance"), L("admin")] }] },
    { t: "لوحة الإدارة", items: [
      { t: "حساب مسؤول المنصة الوطنية: يصدّر بيانات المتطوعين والمشاريع", acts: [L("platform")] },
      { t: "غيّر حالة متطوع بين دعي وقبل وأضيف", acts: [L("platform")] },
      { t: "الأرقام اللحظية تطابق اللي أدخلته في الاختبار", hint: "تبويب «اللوحة» يتحدث كل دقيقة.", acts: [L("admin"), L("exec")] }] }
  ];

  // ——— العلامات والملاحظات (تُحفظ في هذا المتصفح) ———
  const TK = "gheras-review-ticks-v1";
  let marks = {}; try { marks = JSON.parse(localStorage.getItem(TK)) || {}; } catch (e) { marks = {}; }
  const saveMarks = () => { try { localStorage.setItem(TK, JSON.stringify(marks)); } catch (e) {} };
  const total = SECTIONS.reduce((n, s) => n + s.items.length, 0);

  function actBtn(a, i) { return a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.label)}</a>` : `<button type="button" data-a="${i}">${esc(a.label)}</button>`; }
  function render() {
    $("#items").innerHTML = SECTIONS.map((s, si) => `<div class="sec"><h2>${esc(s.t)}${s.sub ? `<small>${esc(s.sub)}</small>` : ""}</h2>${s.note ? `<p class="hint" style="margin:0 0 4px">${esc(s.note)}</p>` : ""}
      ${s.items.map((it, ii) => { const id = `s${si}-${ii}`, m = marks[id] || {};
        return `<div class="it${m.done ? " done" : ""}${m.note ? " has-note" : ""}" data-id="${id}">
          <div class="row"><input type="checkbox" id="c-${id}" ${m.done ? "checked" : ""}><label for="c-${id}">${esc(it.t)}${it.real ? `<span class="tag">${esc(it.real)}</span>` : ""}${it.ok ? `<span class="tag ok">${esc(it.ok)}</span>` : ""}</label></div>
          ${it.hint ? `<p class="hint">${esc(it.hint)}</p>` : ""}
          <div class="acts">${(it.acts || []).map(actBtn).join("")}<button type="button" class="note-btn" data-note>${m.note ? "الملاحظة" : "+ ملاحظة"}</button></div>
          <div class="note"><textarea placeholder="اكتب ملاحظتك على هذا البند" aria-label="ملاحظة">${esc(m.note || "")}</textarea></div></div>`; }).join("")}</div>`).join("");
    count();
  }
  function count() {
    const n = Object.keys(marks).filter((k) => marks[k].done).length;
    $("#count").textContent = `${toAr(n)} من ${toAr(total)}`;
    $("#meter").style.width = (n * 100 / total) + "%";
  }
  const itemOf = (id) => { const [si, ii] = id.slice(1).split("-").map(Number); return SECTIONS[si].items[ii]; };
  $("#items").addEventListener("change", (e) => {
    const box = e.target.closest(".it"); if (!box || e.target.type !== "checkbox") return;
    const id = box.dataset.id; marks[id] = Object.assign(marks[id] || {}, { done: e.target.checked });
    box.classList.toggle("done", e.target.checked); saveMarks(); count();
  });
  $("#items").addEventListener("input", (e) => {
    if (e.target.tagName !== "TEXTAREA") return;
    const id = e.target.closest(".it").dataset.id; marks[id] = Object.assign(marks[id] || {}, { note: e.target.value }); saveMarks();
  });
  $("#items").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const box = b.closest(".it"), it = itemOf(box.dataset.id);
    if (b.hasAttribute("data-note")) { box.classList.add("show-note"); box.querySelector("textarea").focus(); return; }
    run(it.acts[Number(b.dataset.a)]);
  });

  // ——— الأفعال ———
  function toast(msg, ms) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), ms || 3600); }
  function showSys() { if (matchMedia("(max-width: 900px)").matches) setM("sys"); }
  function nav(page, quiet) {
    const url = "app/" + page; curPage = page; closeDrawer(); if (!quiet) showSys();
    frame.src = "about:blank"; setTimeout(() => { frame.src = url; }, 40);
  }
  function login(as, quiet) {
    try {
      if (as === "admin") { sessionStorage.setItem("tg-admin", "gheras-2026"); localStorage.removeItem("tg-sess"); }
      else {
        const acc = seed.accounts.filter((x) => x.role === as)[0];
        const s = G.request({ action: "otpStart", login: acc.phone });
        const v = G.request({ action: "otpVerify", login: acc.phone, code: s.testCode });
        if (!v.ok) throw new Error(v.error);
        localStorage.setItem("tg-sess", v.sess); sessionStorage.removeItem("tg-admin");
      }
      who = as;
    } catch (e) { toast("ادخل يدويا: " + (e.message || e)); }
    nav("admin.html", quiet);
  }
  function simNow() { const r = G.request({ action: "simGet" }); return r.ok ? r : null; }
  function nextDate(cur, fn) {
    const [y, m, d] = cur.split("-").map(Number);
    for (let i = 0; i < 70; i++) { const t = new Date(Date.UTC(y, m - 1, d + i)); if (fn(t)) return t.toISOString().slice(0, 10); }
    return cur;
  }
  function setTime(date, time, geo) {
    const g = geo || P1;
    const r = G.request({ action: "simSet", date, time, frozen: true, lat: g.lat, lng: g.lng });
    if (!r.ok) { toast(r.error); return; }
    let ran = []; try { ran = G.tick() || []; } catch (e) {}
    clock();
    toast(`الوقت الآن ${fmtNow(r.now)}${ran.length ? ` — شُغّلت المهام المجدولة: ${toAr(ran.length)}` : ""}`);
    if (frame.src && frame.src.indexOf("app/") >= 0) { const u = frame.src; frame.src = "about:blank"; setTimeout(() => { frame.src = u; }, 40); }
  }
  function run(a) {
    if (!a) return;
    if (a.as) return login(a.as);
    if (a.page) return nav(a.page);
    if (a.invite != null) { const p = seed.projects[a.invite]; return nav("index.html#j=" + String(p.invite).split("#j=")[1]); }
    if (a.vol != null) return nav("index.html#t=" + encodeURIComponent(seed.volunteers[a.vol].token));
    if (a.phone) return togglePhone(true);
    if (a.msgs) return messages();
    if (a.cap) {
      const r = G.request({ action: "saveSettings", admin: "gheras-2026", phase2: { monthlyCap: a.cap } });
      toast(r.ok ? `سقف الساعات الآن ${toAr(a.cap)} ساعة في الدورة` : r.error); return;
    }
    const s = simNow(); if (!s) return;
    const cur = s.now.slice(0, 10);
    if (a.sim) return setTime(nextDate(cur, (t) => t.getUTCDay() === a.sim[0]), a.sim[1], a.geo);
    if (a.dom) return setTime(nextDate(cur, (t) => t.getUTCDate() === a.dom[0]), a.dom[1], a.geo);
  }

  // ——— شريط النظام ———
  function fmtNow(s) {
    const d = s.slice(0, 10), t = s.slice(11, 16), [y, m, dd] = d.split("-").map(Number), wd = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
    const [hh, mm] = t.split(":").map(Number), h12 = ((hh + 11) % 12) + 1;
    return `${DAYS[wd]} ${toAr(dd)}/${toAr(m)} ${toAr(h12)}:${toAr(String(mm).padStart(2, "0"))} ${hh < 12 ? "ص" : "م"}`;
  }
  function clock() {
    const s = simNow(); if (!s) return;
    const sim = s.sim || {};
    $("#clock").innerHTML = `الوقت المحاكى: <b>${esc(fmtNow(s.now))}</b>${sim.lat != null ? (Math.abs(sim.lat - OUT.lat) < 1e-6 ? " — خارج الموقع" : " — داخل الموقع") : ""}`;
  }
  const PAGES = { "admin.html": "لوحة الإدارة والبوابات", "index.html": "صفحة المتطوع والتسجيل", "certificate.html": "شهادة الخبرة" };
  window.__GS = {
    request: G.request,
    note: (m) => toast(m, 5200),
    framePage: (page) => {
      const f = page.split("#")[0] || "index.html";
      $("#where").innerHTML = `<b>${esc(PAGES[f] || f)}</b>${f === "admin.html" && who ? " — " + esc(ROLE[who] || "") : ""}`;
    },
    viewFile
  };
  function togglePhone(on) {
    const st = $("#stage"), v = on == null ? !st.classList.contains("phone") : on;
    st.classList.toggle("phone", v); $("#phoneBtn").setAttribute("aria-pressed", String(v)); showSys();
  }
  $("#phoneBtn").onclick = () => togglePhone();

  // ——— الطبقات: الرسائل والحسابات والملفات ———
  function drawer(title, html, tools) { $("#dTitle").textContent = title; $("#dBody").innerHTML = html; $("#dTools").innerHTML = tools || ""; $("#drawer").classList.add("on"); showSys(); }
  function closeDrawer() { $("#drawer").classList.remove("on"); }
  $("#dClose").onclick = closeDrawer;
  const LINK = /(?:https?:\/\/\S*?\/)?((?:index|admin|certificate)\.html)?(#[a-z]=[A-Za-z0-9%]+)/g;
  function messages() {
    const r = G.request({ action: "simOutbox", limit: 80 }); const list = r.messages || [];
    drawer("الرسائل (محاكاة، لا ترسل فعليا)", list.length ? list.map((m, i) => {
      const links = []; String(m.text).replace(LINK, (all, f, h) => { links.push((f || (/#k=/.test(h) ? "admin.html" : "index.html")) + h); return all; });
      return `<div class="msg"><div class="m-h"><b>${/whatsapp|واتساب/.test(m.channel) ? "واتساب" : /mail|بريد/.test(m.channel || "") ? "بريد" : esc(m.channel || "بريد")}</b><span dir="ltr">${esc(m.to)}</span><span>${esc(m.template || "")}</span><span>${esc(m.at)}</span></div><p>${esc(m.text)}</p>${links.map((l) => `<div class="acts" style="margin:8px 0 0"><button type="button" data-open="${esc(l)}">افتح الرابط في النظام</button></div>`).join("")}</div>`;
    }).join("") : '<p class="hint">لا رسائل بعد.</p>', '<button class="x" type="button" id="msgRe">تحديث</button>');
    $("#msgRe").onclick = messages;
  }
  $("#dBody").addEventListener("click", (e) => {
    const o = e.target.closest("[data-open]"); if (o) { nav(o.dataset.open); return; }
    const l = e.target.closest("[data-login]"); if (l) { login(l.dataset.login); return; }
    const v = e.target.closest("[data-vol]"); if (v) { run({ vol: Number(v.dataset.vol) }); }
  });
  $("#msgBtn").onclick = messages;
  $("#accBtn").onclick = () => {
    const rows = [["admin", "الإدارة", "رمز الدخول gheras-2026"]].concat(seed.accounts.map((a) => [a.role, a.name, a.phone]));
    drawer("الحسابات التجريبية", `<table class="acc"><tbody>${rows.map(([r, n, p]) => `<tr><td><b>${esc(ROLE[r])}</b><br><span class="hint" style="margin:0">${esc(n)}</span></td><td class="ph">${esc(p)}</td><td><button class="x" type="button" data-login="${r}">ادخل</button></td></tr>`).join("")}</tbody></table>
      <h3 style="font-size:15px;margin:18px 0 6px">المتطوعون</h3><table class="acc"><tbody>${seed.volunteers.map((v, i) => `<tr><td>${esc(v.name)}<br><span class="hint" style="margin:0">${esc(i < 2 ? "مخيم غراس الشتوي — منسق" : "نادي غراس الأسبوعي")}</span></td><td></td><td><button class="x" type="button" data-vol="${i}">صفحته</button></td></tr>`).join("")}</tbody></table>
      <p class="hint">في ورقة Data فقط (لتجربة التعبئة التلقائية): الهوية <span dir="ltr">${esc(seed.dataOnly.nationalId)}</span> — ${esc(seed.dataOnly.name)} — الكود ${esc(seed.dataOnly.code)}.<br>رمز اعتماد المشرف التجريبي: 4321. رمز التحقق للدخول بالجوال يظهر داخل النظام في بيئة الاختبار.</p>`);
  };

  // عرض الملفات بدل تنزيلها (Excel وPDF)
  let pdfLib = null;
  function loadScript(src) { return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
  async function pdfjs() {
    if (pdfLib) return pdfLib;
    const base = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
    await loadScript(base + "pdf.min.js"); await loadScript(base + "pdf.worker.min.js");
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.js";
    return (pdfLib = window.pdfjsLib);
  }
  async function viewFile(name, blob) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    if (/\.xlsx?$/i.test(name) || /sheet|excel/.test(blob.type)) {
      try { if (!window.XLSX) await loadScript("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.mini.min.js"); }
      catch (e) { drawer(name, '<p class="hint">تعذر تحميل قارئ Excel. في الموقع الحقيقي ينزل الملف مباشرة.</p>'); return; }
      const wb = XLSX.read(buf, { type: "array" });
      const show = (n) => { $("#xl").innerHTML = XLSX.utils.sheet_to_html(wb.Sheets[n], { header: "", footer: "" }); document.querySelectorAll("[data-sh]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sh === n))); };
      drawer(name, `<p class="hint" style="margin:0 0 10px">في الموقع الحقيقي ينزل الملف. هنا يظهر محتواه للمراجعة.</p><div class="sheet-tabs">${wb.SheetNames.map((n) => `<button class="chip" type="button" data-sh="${esc(n)}">${esc(n)}</button>`).join("")}</div><div class="xl" id="xl" dir="rtl"></div>`);
      document.querySelectorAll("[data-sh]").forEach((b) => { b.onclick = () => show(b.dataset.sh); });
      show(wb.SheetNames[0]); return;
    }
    if (/\.pdf$/i.test(name) || /pdf/.test(blob.type)) {
      drawer(name, '<div class="pdfp" id="pdfp"><p class="hint">جار عرض الملف…</p></div>');
      try {
        const lib = await pdfjs(), doc = await lib.getDocument({ data: buf }).promise, box = $("#pdfp"); box.innerHTML = "";
        for (let i = 1; i <= Math.min(doc.numPages, 20); i++) {
          const pg = await doc.getPage(i), w = Math.min(box.clientWidth || 700, 900), vp0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: (w / vp0.width) * (window.devicePixelRatio || 1) });
          const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; c.style.width = w + "px"; box.appendChild(c);
          await pg.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
        }
      } catch (e) { $("#pdfp").innerHTML = '<p class="hint">تعذر عرض الملف هنا. في الموقع الحقيقي ينزل مباشرة.</p>'; }
      return;
    }
    drawer(name, `<p class="hint">ملف (${toAr(Math.round(buf.length / 1024))} ك.ب). في الموقع الحقيقي ينزل مباشرة.</p>`);
  }

  // ——— أدوات القائمة ———
  $("#copyBtn").onclick = () => {
    const lines = ["مراجعة المرحلة الثانية — " + $("#count").textContent];
    SECTIONS.forEach((s, si) => { lines.push("", "## " + s.t); s.items.forEach((it, ii) => { const m = marks[`s${si}-${ii}`] || {}; lines.push(`${m.done ? "[x]" : "[ ]"} ${it.t}`); if (m.note) lines.push("    ملاحظة: " + m.note.replace(/\n/g, " ")); }); });
    const txt = lines.join("\n");
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast("نُسخت النتيجة، الصقها لي في المحادثة")).catch(() => {
      drawer("النتيجة", `<p class="hint">انسخ النص يدويا:</p><textarea style="width:100%;height:70vh;font:inherit" readonly>${esc(txt)}</textarea>`);
    });
  };
  $("#resetBtn").onclick = () => { G.reset(); seed = G.seed(); who = ""; try { localStorage.removeItem("tg-sess"); sessionStorage.removeItem("tg-admin"); } catch (e) {} clock(); nav("admin.html"); toast("بدأ النظام من جديد ببيانات تجريبية جديدة. علاماتك باقية."); };
  $("#clearBtn").onclick = () => { marks = {}; saveMarks(); render(); toast("مُسحت العلامات والملاحظات"); };
  function setM(m) { document.body.dataset.m = m; document.querySelectorAll(".mtabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.m === m))); }
  document.querySelectorAll(".mtabs button").forEach((b) => { b.onclick = () => setM(b.dataset.m); });
  G.onNote((m) => toast(m, 6000));

  render(); clock(); setInterval(clock, 30000);
  if (!G.persistent) toast("ذاكرة المتصفح غير متاحة: البيانات تبقى حتى تغلق الصفحة.", 6000);
  login("admin", true);
}
