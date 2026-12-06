/* صفحة المراجعة: يعمل داخل إطار النظام قبل api.js.
   - يحوّل طلبات الخادم إلى النواة التي تعمل في الصفحة الأم (بيئة اختبار في المتصفح، بلا خادم)
   - يعرض الملفات المنزّلة (Excel وPDF) في الصفحة الأم بدل التنزيل
   - الموقع الجغرافي ثابت في الرياض (والمحاكاة من «بيئة الاختبار» تتقدم عليه)
   - confirm/alert/print بدائل تعمل داخل الإطار */
(function () {
  "use strict";
  const P = (function () { try { return window.parent !== window && window.parent.__GS ? window.parent.__GS : null; } catch (e) { return null; } })();
  window.__GS_FRAME = !!P;
  if (!P) return;
  const API = "/sandbox-api";

  // ——— الخادم ———
  const realFetch = window.fetch.bind(window);
  window.fetch = function (url, opt) {
    if (String(url) === API || String(url) === "/api") {
      return new Promise(function (res) {
        setTimeout(function () {
          let out;
          try { out = P.request(JSON.parse((opt && opt.body) || "{}")); } catch (e) { out = { ok: false, error: "تعذر تنفيذ الطلب في بيئة المراجعة" }; }
          res(new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } }));
        }, 120);
      });
    }
    return realFetch(url, opt);
  };

  // ——— الملفات المنزّلة ———
  const blobs = {};
  const mk = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (b) { const u = mk(b); if (b instanceof Blob) blobs[u] = b; return u; };
  const dataBlob = function (href) {
    const m = /^data:([^;,]*)(;base64)?,(.*)$/.exec(href); if (!m) return null;
    const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]), u8 = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i);
    return new Blob([u8], { type: m[1] || "application/octet-stream" });
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute("download")) {
      const b = blobs[this.href] || (this.href.indexOf("data:") === 0 ? dataBlob(this.href) : null);
      if (b) { P.viewFile(this.getAttribute("download") || "ملف", b); return; }
    }
    if (this.target === "_blank" && /^https?:/.test(this.href)) { P.note("الرابط الخارجي يفتح في الموقع الحقيقي: " + this.href); return; }
    return click.call(this);
  };

  // ——— بدائل ما يمنعه إطار المعاينة ———
  window.confirm = function (msg) { P.note("أُكّد تلقائيا في بيئة المراجعة: " + msg); return true; };
  window.alert = function (msg) { P.note(String(msg)); };
  window.print = function () { P.note("في الموقع الحقيقي يفتح هذا الزر نافذة الطباعة، ومنها «حفظ PDF». هنا تراجع الشهادة كما تظهر في الصفحة."); };
  const geo = { getCurrentPosition: function (ok) { setTimeout(function () { ok({ coords: { latitude: 24.8, longitude: 46.65, accuracy: 12 }, timestamp: Date.now() }); }, 200); },
    watchPosition: function () { return 0; }, clearWatch: function () {} };
  try { Object.defineProperty(navigator, "geolocation", { configurable: true, get: function () { return geo; } }); } catch (e) {}

  // تبلغ الصفحة الأم بالصفحة الحالية (لتحديث العنوان وأزرار التنقل)
  window.addEventListener("load", function () { P.framePage(location.pathname.split("/").pop() + location.hash, document.title); });
  window.addEventListener("hashchange", function () { P.framePage(location.pathname.split("/").pop() + location.hash, document.title); });
})();
