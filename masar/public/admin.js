/* منصة أسئلة مسار — لوحة المشرفين (مقدمي الحقيبة)
   لكل مشرف رمزه الخاص (من ورقة «المشرفون» في الشيت)، وكل المشرفين يرون كل الأسئلة.
   - السؤال العام: «نشر للجميع» مع الرد (هذا هو إذن النشر)، أو «رد خاص» يراه المشارك وحده.
   - السؤال الخاص: رد خاص فقط.
   - «تم الرد»: الأسئلة المجابة، ويمكن إلغاء نشر المنشور فيرجع إلى «أسئلة جديدة». */
(function () {
  "use strict";
  const K = GherasKit, A = MasarAPI, $ = K.$, $$ = K.$$;
  const C = A.C, MAXQ = C.MAX_QUESTION || 600, MAXA = C.MAX_ANSWER || 3000;
  const SKEY = "masar-admin";

  const st = { role: "sup", sups: null, status: null, code: "", name: "", fresh: [], done: [], tab: "fresh", type: "", timer: 0, loading: false };

  // رمز الجلسة يحفظ في هذه النافذة فقط ويحذف عند إغلاقها
  const ss = { get() { try { return sessionStorage.getItem(SKEY) || ""; } catch (e) { return ""; } },
               set(v) { try { v ? sessionStorage.setItem(SKEY, v) : sessionStorage.removeItem(SKEY); } catch (e) {} } };
  // مسودات الرد على جهاز المشرف
  const draftKey = (id) => "masar-draft-" + id;
  const draft = { get: (id) => K.storage((ls) => ls.getItem(draftKey(id))) || "",
                  set: (id, v) => K.storage((ls) => (v ? ls.setItem(draftKey(id), v) : ls.removeItem(draftKey(id)))) };

  const ICON = {
    globe: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.5 3.5 5.3 3.5 8.5s-1.1 6-3.5 8.5c-2.4-2.5-3.5-5.3-3.5-8.5s1.1-6 3.5-8.5Z"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>',
    undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
    reply: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4V5Z"/></svg>'
  };
  const typeChip = (t) => t === "خاص" ? `<span class="chip lock">${ICON.lock}خاص</span>` : `<span class="chip blue">${ICON.globe}عام</span>`;

  function show(id) {
    ["screenGate", "screenAdmin"].forEach((s) => ($("#" + s).hidden = s !== id));
    const gate = id === "screenGate";
    $("#topbar").hidden = gate;
    document.body.classList.toggle("stage-mode", gate);
    window.scrollTo(0, 0);
    gate ? K.stage.start($("#screenGate")) : K.stage.stop();
  }

  // ——— الدخول ———
  K.portalGate({
    verify: async (code) => {
      const r = await A.call("login", { code });
      if (r && r.ok) { st.name = r.name || ""; st.role = r.role || "sup"; return { ok: true }; }
      return { ok: false, error: (r && r.error) || "رمز الدخول غير صحيح" };
    },
    onEnter: (code) => enter(code)
  });
  if (A.PREVIEW) $("#gateSub").textContent = "وضع المعاينة — المدير العام: 1000، والمشرفون: 1198 و 1996";

  function enter(code) {
    st.code = code; ss.set(code);
    $("#accessCode").value = "";
    showName();
    st.tab = "fresh";
    show("screenAdmin");
    load();
    clearInterval(st.timer);
    st.timer = setInterval(() => { if (!document.hidden && !busyEditing()) load(true); }, 60000);
  }
  // اسم المشرف: في الشريط العلوي (يختفي في الجوال لضيق المكان) وفي رأس اللوحة (يظهر دائما)
  function showName() {
    const admin = st.role === "admin";
    $("#roleChip").textContent = st.name + (admin ? " · مدير عام" : "");
    $("#admEyebrow").textContent = (admin ? "لوحة المدير العام" : "لوحة المشرفين") + (st.name ? " · " + st.name : "");
    $("#tabSup").hidden = !admin;
    if (!admin && st.tab === "sup") st.tab = "fresh";
    if (st.status) renderStatus(st.status);
  }
  function logout(msg) {
    clearInterval(st.timer);
    st.code = ""; st.name = ""; ss.set("");
    show("screenGate");
    if (msg) $("#gateMsg").textContent = msg;
  }
  $("#logoutBtn").addEventListener("click", () => logout());

  // لا نحدث القائمة تلقائيا والمشرف يكتب
  const busyEditing = () => { const a = document.activeElement; return st.tab === "sup" || (a && a.tagName === "TEXTAREA" && $("#admHost").contains(a)); };

  // ——— التحميل ———
  async function load(quiet) {
    if (st.loading) return;
    st.loading = true;
    if (!quiet) $("#admHost").innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>';
    let r;
    try { r = await A.call("list", { code: st.code }); } catch (e) { r = { ok: false, error: "تعذر الاتصال" }; }
    st.loading = false;
    if (!r || !r.ok) {
      if (r && /رمز|محاولات/.test(r.error || "")) return logout(r.error);
      if (!quiet) $("#admHost").innerHTML = empty("تعذر تحميل الأسئلة", (r && r.error) || "حاول مرة أخرى");
      return;
    }
    const before = st.fresh.length;
    st.fresh = r.fresh || [];
    st.done = r.done || [];
    if (r.status) renderStatus(r.status);
    if (r.name) { st.name = r.name; if (r.role) st.role = r.role; showName(); }
    $("#syncNote").textContent = "آخر تحديث: " + new Date().toLocaleTimeString("ar-SA-u-nu-arab", { hour: "numeric", minute: "2-digit" });
    counts();
    render();
    if (quiet && st.fresh.length > before) MasarFX.notify("وصل سؤال جديد");
  }
  function counts() {
    $("#cFresh").textContent = A.toAr(st.fresh.length);
    $("#cDone").textContent = A.toAr(st.done.length);
    $("#cFresh").classList.toggle("hot", st.fresh.length > 0);
  }
  $("#refreshBtn").addEventListener("click", () => load());
  $$(".tab").forEach((b) => b.addEventListener("click", () => { st.tab = b.dataset.tab; if (st.tab === "sup") loadSups(); else render(); }));
  K.bindChoices($("#typeFilter"));
  $("#typeFilter").addEventListener("change", (e) => { st.type = e.target.value; render(); });

  // ——— استقبال الأسئلة: تشغيل وإيقاف ———
  function renderStatus(s) {
    st.status = s;
    const off = !!s.paused, card = $("#statusCard"), sw = $("#pauseSwitch");
    card.classList.toggle("off", off);
    sw.setAttribute("aria-checked", off ? "false" : "true");
    sw.disabled = st.role !== "admin";
    sw.title = st.role === "admin" ? "" : "يتحكم بالاستقبال المدير العام";
    $("#statusTitle").textContent = off ? "استقبال الأسئلة متوقف" : "استقبال الأسئلة يعمل";
    const who = s.by ? " · " + (off ? "أوقفه " : "شغّله ") + s.by + " " + A.ago(s.at) : "";
    $("#statusSub").textContent = (off ? "يرى الطلاب شاشة انتظار: «" + s.message + "»" + who : "الطلاب يقدرون يرسلون أسئلتهم الآن" + who)
      + (st.role === "admin" ? "" : " · التشغيل والإيقاف للمدير العام");
  }
  async function saveStatus(paused, message) {
    const sw = $("#pauseSwitch");
    sw.disabled = true;
    let r;
    try { r = await A.call("setStatus", { code: st.code, paused, message }); } catch (e) { r = { ok: false, error: "تعذر الاتصال، حاول مرة أخرى" }; }
    sw.disabled = st.role !== "admin";
    if (r && r.ok) {
      renderStatus(r.status);
      MasarFX.notify(paused ? "أُوقف استقبال الأسئلة، ويرى الطلاب شاشة الانتظار" : "رجع استقبال الأسئلة، والمنصة مفتوحة للطلاب");
    } else if (r && /طلب غير معروف/.test(r.error || "")) {
      K.toast("حدّث سكربت قوقل إلى النسخة الجديدة أولا", 4200);
    } else handleFail(r);
  }
  // نافذة الإيقاف: اختيار العبارة
  const pauseDlg = $("#pauseDlg"), customMsg = $("#customMsg");
  K.bindChoices($("#presetList"));
  $("#presetList").addEventListener("change", () => {
    const custom = ($('input[name="pmsg"]:checked') || {}).value === "";
    customMsg.hidden = !custom;
    if (custom) customMsg.focus();
    $("#pauseMsgErr").textContent = "";
  });
  $("#pauseForm").addEventListener("submit", (e) => {
    if (e.submitter && e.submitter.value === "ok" && !customMsg.hidden && !customMsg.value.trim()) {
      e.preventDefault();
      $("#pauseMsgErr").textContent = "اكتب العبارة أولا";
      customMsg.focus();
    }
  });
  $("#pauseSwitch").addEventListener("click", async () => {
    const paused = !!(st.status && st.status.paused);
    if (!paused) {
      pauseDlg.returnValue = "";
      pauseDlg.showModal();
      pauseDlg.addEventListener("close", () => {
        if (pauseDlg.returnValue !== "ok") return;
        const v = ($('input[name="pmsg"]:checked') || {}).value;
        saveStatus(true, v === "" ? customMsg.value.trim() : v);
      }, { once: true });
    } else {
      if (!(await confirmDlg({ title: "تشغيل استقبال الأسئلة؟", text: "تختفي شاشة الانتظار، ويقدر الطلاب يرسلون أسئلتهم من جديد.", ok: "تشغيل الاستقبال" }))) return;
      saveStatus(false, st.status.message);
    }
  });

  // ——— المدير العام: إدارة المشرفين ———
  // كل إضافة أو تعديل أو حذف هنا يكتب في ورقة «المشرفون» في الشيت
  async function loadSups() {
    render();
    if (!st.sups) $("#admHost").innerHTML = '<div class="skeleton"></div>';
    let r;
    try { r = await A.call("supList", { code: st.code }); } catch (e) { r = { ok: false, error: "تعذر الاتصال" }; }
    if (r && r.ok) { st.sups = r.items || []; $("#cSup").textContent = A.toAr(st.sups.filter((u) => u.active).length); if (st.tab === "sup") renderSups(); }
    else if (r && /طلب غير معروف/.test(r.error || "")) $("#admHost").innerHTML = empty("حدّث سكربت قوقل", "إدارة المشرفين تحتاج النسخة الجديدة من السكربت");
    else handleFail(r);
  }
  const genCode = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(100000 + (a[0] % 900000)); };
  function renderSups() {
    const list = st.sups || [];
    $("#admTitle").textContent = "المشرفون";
    $("#admLead").textContent = "أضف مقدمي الحقيبة وأعطِ كل واحد رمزه، أو أوقفه أو احذفه. كل تغيير يحفظ في ورقة «المشرفون» في الشيت";
    $("#admNum").textContent = A.toAr(list.filter((u) => u.active).length);
    const roleChip = (u) => u.role === "admin" ? '<span class="chip new">مدير عام</span>' : '<span class="chip">مشرف</span>';
    $("#admHost").innerHTML = `
      <form class="card sup-add" id="supForm" novalidate>
        <h2 class="card-title">إضافة مشرف</h2>
        <div class="sup-grid">
          <div class="field"><label for="supName">الاسم<span class="req">*</span></label><input class="input" id="supName" maxlength="60" placeholder="مثال: أ. محمد" autocomplete="off"><small class="hint">يظهر مع ردوده</small></div>
          <div class="field"><label for="supCode">رمز الدخول<span class="req">*</span></label>
            <div class="ticket-row"><input class="input" id="supCode" dir="ltr" maxlength="20" autocomplete="off" value="${genCode()}"><button class="btn btn-ghost-line btn-sm" type="button" id="supGen">رمز جديد</button></div>
            <small class="hint">أرقام أو حروف إنجليزية، ٤ على الأقل</small></div>
          <div class="field"><label for="supEmail">البريد (اختياري)</label><input class="input" id="supEmail" dir="ltr" type="email" maxlength="120" placeholder="name@example.com" autocomplete="off"><small class="hint">يصله تنبيه عند وصول سؤال جديد</small></div>
          <div class="field"><span class="field-label">الصلاحية</span>
            <div class="seg" id="supRole" role="radiogroup"><label class="checked"><input type="radio" name="supRole" value="sup" checked>مشرف</label><label><input type="radio" name="supRole" value="admin">مدير عام</label></div>
            <small class="hint">المدير العام يدير المشرفين ويوقف الاستقبال</small></div>
        </div>
        <p class="hint" id="supMsg" role="alert"></p>
        <div class="adm-actions"><button class="btn btn-primary btn-sm" type="submit" id="supAddBtn">إضافة المشرف</button></div>
      </form>
      ${list.length ? list.map((u) => `
      <article class="qa sup-row${u.active ? "" : " off"}" data-key="${A.esc(u.code)}">
        <div class="sup-head">
          <div class="sup-who"><strong>${A.esc(u.name)}</strong>${roleChip(u)}${u.me ? '<span class="chip blue">أنت</span>' : ""}${u.active ? "" : '<span class="chip muted">موقوف</span>'}</div>
          <button class="switch sm" type="button" role="switch" aria-checked="${u.active}" aria-label="تفعيل ${A.esc(u.name)}" data-sact="toggle"${u.me ? " disabled" : ""}><span class="switch-knob" aria-hidden="true"></span></button>
        </div>
        <div class="sup-meta">
          <span>الرمز <bdi class="sup-code" dir="ltr">${A.esc(u.code)}</bdi> <button class="link-btn" type="button" data-sact="copy">نسخ</button></span>
          ${u.email ? `<span><bdi dir="ltr">${A.esc(u.email)}</bdi></span>` : ""}
        </div>
        <div class="adm-actions">
          <button class="btn btn-ghost-line btn-sm" type="button" data-sact="code">تغيير الرمز</button>
          ${u.me ? "" : `<button class="btn btn-ghost-line btn-sm" type="button" data-sact="role">${u.role === "admin" ? "اجعله مشرفا" : "اجعله مديرا عاما"}</button>
          <button class="btn btn-danger btn-sm" type="button" data-sact="remove">حذف</button>`}
        </div>
      </article>`).join("") : empty("لا يوجد مشرفون", "أضف أول مشرف من النموذج أعلاه")}`;
    K.bindChoices($("#supRole"));
  }
  $("#admHost").addEventListener("submit", async (e) => {
    if (e.target.id !== "supForm") return;
    e.preventDefault();
    const name = $("#supName").value.trim(), code = $("#supCode").value.trim(), email = $("#supEmail").value.trim();
    const role = ($('input[name="supRole"]:checked') || {}).value || "sup";
    const m = $("#supMsg");
    if (!name) { m.textContent = "اكتب اسم المشرف"; $("#supName").focus(); return; }
    if (!/^[A-Za-z0-9]{4,20}$/.test(code)) { m.textContent = "الرمز من ٤ إلى ٢٠ حرفا أو رقما إنجليزيا، بلا مسافات"; $("#supCode").focus(); return; }
    m.textContent = "";
    $("#supAddBtn").disabled = true;
    const r = await supCall("supAdd", { name, newCode: code, email, role });
    $("#supAddBtn").disabled = false;
    if (r) { MasarFX.notify("أُضيف " + name + "، ورمزه " + code); loadSups(); }
  });
  async function supCall(action, data) {
    let r;
    try { r = await A.call(action, Object.assign({ code: st.code }, data)); } catch (e) { r = { ok: false, error: "تعذر الاتصال، حاول مرة أخرى" }; }
    if (r && r.ok) return r;
    const msg = (r && r.error) || "تعذر تنفيذ الطلب";
    if (/رمز الدخول|محاولات/.test(msg)) { logout(msg); return null; }
    const m = $("#supMsg"); if (m && action === "supAdd") m.textContent = msg; else K.toast(msg, 3600);
    return null;
  }
  $("#admHost").addEventListener("click", async (e) => {
    if (e.target.id === "supGen") { $("#supCode").value = genCode(); return; }
    const b = e.target.closest("[data-sact]");
    if (!b) return;
    const row = b.closest("[data-key]"), key = row.dataset.key, u = (st.sups || []).find((x) => x.code === key);
    if (!u) return;
    const act = b.dataset.sact;
    if (act === "copy") {
      try { await navigator.clipboard.writeText(u.code); K.toast("نُسخ رمز " + u.name); } catch (err) { K.toast("الرمز: " + u.code); }
      return;
    }
    if (act === "toggle") {
      b.disabled = true;
      const r = await supCall("supUpdate", { key, active: !u.active });
      b.disabled = false;
      if (r) { MasarFX.notify(u.active ? "أُوقف " + u.name + "، ولا يقدر يدخل اللوحة" : "فُعّل " + u.name + " من جديد"); loadSups(); }
      return;
    }
    if (act === "code") {
      const code = genCode();
      if (!(await confirmDlg({ title: "تغيير رمز " + u.name + "؟", text: "الرمز القديم يتوقف فورا، وأعطه الرمز الجديد ليدخل به.", quote: code, ok: "تغيير الرمز" }))) return;
      const r = await supCall("supUpdate", { key, newCode: code });
      if (r) { MasarFX.notify("رمز " + u.name + " الجديد: " + code); loadSups(); }
      return;
    }
    if (act === "role") {
      const toAdmin = u.role !== "admin";
      if (!(await confirmDlg({ title: toAdmin ? "جعل " + u.name + " مديرا عاما؟" : "جعل " + u.name + " مشرفا؟", text: toAdmin ? "يقدر يضيف المشرفين ويحذفهم ويوقف استقبال الأسئلة." : "يبقى يرد على الأسئلة، لكن ما يدير المشرفين ولا يوقف الاستقبال.", ok: "تأكيد" }))) return;
      const r = await supCall("supUpdate", { key, role: toAdmin ? "admin" : "sup" });
      if (r) { MasarFX.notify(toAdmin ? u.name + " صار مديرا عاما" : u.name + " صار مشرفا"); loadSups(); }
      return;
    }
    if (act === "remove") {
      if (!(await confirmDlg({ title: "حذف " + u.name + "؟", text: "يُحذف من ورقة «المشرفون» ولا يقدر يدخل اللوحة. ردوده السابقة تبقى باسمه.", ok: "حذف", danger: true }))) return;
      const r = await supCall("supRemove", { key });
      if (r) { MasarFX.notify("حُذف " + u.name); loadSups(); }
    }
  });

  // ——— العرض ———
  function render() {
    $$(".tab").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === st.tab ? "true" : "false"));
    const sup = st.tab === "sup";
    $("#typeFilter").hidden = sup;
    $("#listBar").hidden = sup;
    if (sup) return renderSups();
    const host = $("#admHost");
    const fresh = st.tab === "fresh";
    const list = (fresh ? st.fresh : st.done).filter((i) => !st.type || i.type === st.type);
    $("#admTitle").textContent = fresh ? "أسئلة جديدة" : "تم الرد";
    $("#admLead").textContent = fresh
      ? "اكتب ردك. السؤال العام تنشره للجميع مع الرد أو ترد عليه ردا خاصا، والسؤال الخاص رده خاص دائما"
      : "الأسئلة التي رد عليها المشرفون. المنشور يمكن إلغاء نشره فيرجع إلى «أسئلة جديدة»";
    $("#admNum").textContent = A.toAr(list.length);
    if (!list.length) {
      host.innerHTML = fresh ? empty("لا توجد أسئلة جديدة", "ستظهر هنا أسئلة المشاركين فور وصولها")
                             : empty("لا توجد ردود بعد", "ستظهر هنا الأسئلة بعد الرد عليها");
      return;
    }
    host.innerHTML = list.map((i) => fresh ? freshCard(i) : doneCard(i)).join("");
  }

  function freshCard(i) {
    const id = A.esc(i.id), pub = i.type !== "خاص";
    const d = draft.get(i.id) || i.draft || "";
    return `<article class="qa adm-card${pub ? "" : " is-private"}" data-id="${id}">
      <p class="qa-meta">${typeChip(i.type)}<span>وصل ${A.esc(A.ago(i.created))}</span>${draft.get(i.id) ? '<span class="draft-tag">مسودة محفوظة</span>' : ""}</p>
      ${pub ? `<label class="sr-only" for="q-${id}">نص السؤال</label>
      <textarea class="textarea q-edit" id="q-${id}" data-role="qtext" maxlength="${MAXQ}">${A.esc(i.q)}</textarea>
      <p class="edit-note">يمكنك تعديل صياغة السؤال قبل نشره، مثلا لحذف ما يدل على كاتبه.</p>`
      : `<p class="qa-q">${A.esc(i.q)}</p><p class="edit-note">${ICON.lock} سؤال خاص: لا ينشر، والرد يصل للمشارك وحده.</p>`}
      <label class="answer-label" for="a-${id}">ردك</label>
      <textarea class="textarea" id="a-${id}" data-role="answer" maxlength="${MAXA}" placeholder="اكتب ردك هنا…">${A.esc(d)}</textarea>
      <div class="adm-actions">
        ${pub ? `<button class="btn btn-primary btn-sm btn-icon" data-act="public" type="button">${ICON.globe}نشر للجميع مع الرد</button>
        <button class="btn btn-ghost-line btn-sm btn-icon" data-act="private" type="button">${ICON.lock}رد خاص</button>`
        : `<button class="btn btn-primary btn-sm btn-icon" data-act="private" type="button">${ICON.lock}إرسال رد خاص</button>`}
        <button class="btn btn-danger btn-sm btn-icon" data-act="delete" type="button">${ICON.trash}حذف</button>
      </div>
    </article>`;
  }
  function doneCard(i) {
    const pub = i.status === "public";
    return `<article class="qa adm-card" data-id="${A.esc(i.id)}">
      <p class="qa-meta">${pub ? `<span class="chip new">${ICON.globe}منشور للجميع</span>` : `<span class="chip lock">${ICON.lock}رد خاص</span>`}${typeChip(i.type)}<span>${A.esc(A.ago(i.at))}</span></p>
      <p class="qa-q">${A.esc(i.q)}</p>
      <div class="qa-a${pub ? "" : " private"}">
        <p class="qa-a-label">${ICON.reply}رد ${A.esc(i.by || "المشرف")}</p>
        <p>${A.esc(i.a)}</p>
      </div>
      ${pub ? `<div class="adm-actions"><button class="btn btn-ghost-line btn-sm btn-icon" data-act="unpublish" type="button">${ICON.undo}إلغاء النشر</button></div>` : ""}
    </article>`;
  }
  function empty(title, sub) {
    return `<div class="empty"><svg viewBox="0 0 110 80" aria-hidden="true"><path class="e2" d="M20 30h40a12 12 0 0 1 12 12v12a12 12 0 0 1-12 12H30l-12 9v-9.6A12 12 0 0 1 8 54V42a12 12 0 0 1 12-12Z"/><path class="e1" d="M52 6h36a12 12 0 0 1 12 12v10a12 12 0 0 1-12 12h-2l5 9-12-9H52a12 12 0 0 1-12-12V18A12 12 0 0 1 52 6Z"/></svg><strong>${title}</strong><span>${sub}</span></div>`;
  }

  // حفظ مسودة الرد أثناء الكتابة
  $("#admHost").addEventListener("input", (e) => {
    const t = e.target;
    t.classList.remove("bad");
    if (t.dataset.role === "answer") draft.set(t.closest("[data-id]").dataset.id, t.value);
  });

  // ——— الإجراءات ———
  function confirmDlg({ title, text, quote, ok = "تأكيد", danger = false }) {
    const d = $("#dlg");
    $("#dlgTitle").textContent = title;
    $("#dlgText").textContent = text;
    $("#dlgQ").textContent = quote || "";
    $("#dlgQ").hidden = !quote;
    const okBtn = $("#dlgOk");
    okBtn.textContent = ok;
    okBtn.className = "btn btn-sm " + (danger ? "btn-danger-solid" : "btn-primary");
    return new Promise((res) => {
      d.returnValue = "";
      d.addEventListener("close", () => res(d.returnValue === "ok"), { once: true });
      d.showModal();
    });
  }

  $("#admHost").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const card = b.closest("[data-id]"), id = card.dataset.id, act = b.dataset.act;
    const item = (st.tab === "fresh" ? st.fresh : st.done).find((i) => i.id === id);
    if (!item) return;

    if (act === "delete") {
      if (!(await confirmDlg({ title: "حذف السؤال؟", text: "لن يظهر هذا السؤال لأحد، ولن يصل للمشارك رد عليه.", quote: item.q, ok: "حذف", danger: true }))) return;
      return act1(card, "delete", { id }, "حُذف السؤال", () => { st.fresh = st.fresh.filter((i) => i !== item); });
    }
    if (act === "unpublish") {
      if (!(await confirmDlg({ title: "إلغاء نشر السؤال؟", text: "يختفي من «أسئلة المشاركين» ويرجع إلى «أسئلة جديدة» بنصه الأصلي، وردك يبقى مسودة تعدلها ثم تنشره أو ترد ردا خاصا.", quote: item.q, ok: "إلغاء النشر" }))) return;
      return act1(card, "unpublish", { id }, "أُلغي النشر، ورجع السؤال إلى أسئلة جديدة", (r) => {
        st.done = st.done.filter((i) => i !== item);
        st.fresh.push({ id: item.id, q: (r && r.q) || item.q, type: item.type, created: new Date().toISOString(), draft: item.a });
      });
    }
    if (act === "public" || act === "private") {
      const ta = $("[data-role=answer]", card), text = ta.value.trim();
      if (text.length < 2) { ta.classList.add("bad"); ta.focus(); return K.toast("اكتب ردك أولا"); }
      const qta = $("[data-role=qtext]", card), qtext = qta ? qta.value.trim() : item.q;
      if (act === "public" && qtext.length < 3) { qta.classList.add("bad"); qta.focus(); return K.toast("نص السؤال فارغ"); }
      const pub = act === "public";
      const ok = await confirmDlg(pub
        ? { title: "نشر السؤال مع ردك للجميع؟", text: "يظهر في «أسئلة المشاركين» مع اسمك، ويصل للمشارك في «أسئلتي».", quote: text, ok: "نشر للجميع" }
        : { title: "إرسال رد خاص؟", text: "يراه المشارك صاحب السؤال وحده في «أسئلتي»، ولا ينشر لأحد.", quote: text, ok: "إرسال رد خاص" });
      if (!ok) return;
      MasarFX.courier.start(pub ? "جار نشر الرد…" : "جار إرسال الرد الخاص…");
      MasarFX.courier.creep(5, 88);
      let r;
      try { r = await A.call("reply", { code: st.code, id, mode: act, answer: text, question: pub && qtext !== item.q ? qtext : "" }); }
      catch (err) { r = { ok: false, error: "تعذر الإرسال، تأكد من الاتصال" }; }
      if (r && r.ok) {
        await MasarFX.courier.finish(pub ? "نُشر الرد" : "وصل الرد الخاص");
        await MasarFX.courier.hide();
        draft.set(id, "");
        st.fresh = st.fresh.filter((i) => i !== item);
        st.done.unshift({ id, q: pub ? qtext : item.q, type: item.type, status: pub ? "public" : "private", a: text, by: st.name, at: new Date().toISOString() });
        counts(); render();
        MasarFX.notify(pub ? "نُشر السؤال مع ردك في أسئلة المشاركين" : "أُرسل ردك الخاص، ويراه المشارك في «أسئلتي»");
      } else {
        await MasarFX.courier.hide();
        handleFail(r);
      }
    }
  });

  async function act1(card, action, data, okMsg, apply) {
    $$("button", card).forEach((x) => (x.disabled = true));
    let r;
    try { r = await A.call(action, Object.assign({ code: st.code }, data)); } catch (e) { r = { ok: false, error: "تعذر الاتصال، حاول مرة أخرى" }; }
    if (r && r.ok) {
      card.classList.add("leaving");
      await K.W(420);
      apply(r); counts(); render();
      MasarFX.notify(okMsg);
    } else {
      $$("button", card).forEach((x) => (x.disabled = false));
      handleFail(r);
    }
  }
  function handleFail(r) {
    const msg = (r && r.error) || "تعذر تنفيذ الطلب";
    if (/رمز الدخول|محاولات/.test(msg)) return logout(msg);
    K.toast(msg, 3600);
    load(true);
  }

  // ——— البدء ———
  MasarFX.theme.init();
  const saved = ss.get();
  if (saved) {
    A.call("login", { code: saved }).then((r) => { if (r && r.ok) { st.name = r.name || ""; st.role = r.role || "sup"; enter(saved); } else { ss.set(""); show("screenGate"); } })
      .catch(() => show("screenGate"));
  } else show("screenGate");
})();
