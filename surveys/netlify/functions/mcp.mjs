/* منصة الاستبانات — خادم MCP لربط المنصة بـ Claude
   يعمل دالة على Netlify في الرابط /mcp/المفتاح، ويتكلم مع خادم Apps Script نفسه الذي تستعمله المنصة.
   يحتاج متغيرين في Netlify (Site configuration ← Environment variables):
     MCP_KEY        مفتاح سري طويل يكون آخر جزء في رابط الربط
     PLATFORM_CODE  رمز دخول المنصة (مستخدم يفتح الواجهات التي تريد أن يصل إليها Claude)
   الأدوات: عرض الاستبانات وقراءة ردودها وملخصها، وإنشاء استبانة وتعديلها، وفتحها وإغلاقها. لا حذف. */
import dns from "node:dns";
import https from "node:https";
import GSchema from "../../public/schema.js";
import CONFIG from "../../public/config.js";

dns.setDefaultResultOrder("ipv4first");

// طلب HTTPS باتصال جديد في كل مرة (agent: false). Netlify يجمد الدالة بين الطلبات،
// فالاتصال المحفوظ من طلب سابق قد يكون ميتا ويعلق الطلب التالي إذا أعيد استعماله.
function request(method, url, body, ms) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method, agent: false, timeout: ms,
      headers: body == null ? {} : { "Content-Type": "text/plain;charset=utf-8", "Content-Length": Buffer.byteLength(body) }
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, location: res.headers.location, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout after " + ms + "ms")));
    req.on("error", reject);
    if (body != null) req.write(body);
    req.end();
  });
}
// Apps Script يرد على POST بتحويل 302 إلى رابط فيه النتيجة يقرأ بـ GET
async function postFollow(url, body, ms) {
  const t0 = Date.now(), deadline = t0 + ms;
  const step = async (label, fn) => {
    try { return await fn(); } catch (e) { throw new Error(label + " failed after " + (Date.now() - t0) + "ms: " + (e && (e.code || e.message) || e)); }
  };
  let r = await step("POST " + new URL(url).host, () => request("POST", url, body, ms));
  for (let hops = 0; r.status >= 300 && r.status < 400 && r.location && hops < 3; hops++) {
    const next = new URL(r.location, url);
    r = await step("GET " + next.host + " (redirect)", () => request("GET", next.toString(), null, Math.max(1000, deadline - Date.now())));
  }
  return r;
}

const S = GSchema;
const SERVER = { name: "gheras-surveys", version: "1.0.0" };
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
// Apps Script يرد من خوادم Netlify أحيانا بعد ١٥ ثانية أو أكثر، فالمهلة طويلة
const TIMEOUT_MS = 25000;

// ——— الاتصال بخادم Apps Script ———
let token = "";
async function gas(payload) {
  const url = process.env.APPS_SCRIPT_URL || CONFIG.APPS_SCRIPT_URL;
  if (!url) throw new Error("APPS_SCRIPT_URL is not set in public/config.js");
  // تعاد القراءة والدخول مرة إذا انقطع الاتصال، لا إذا تأخر الرد (فالإعادة تضاعف الانتظار).
  // والحفظ لا يعاد أبدا حتى لا تنشأ استبانة مرتين.
  const tries = payload.action === "save" ? 1 : 2;
  for (let i = 1; ; i++) {
    const t0 = Date.now();
    try {
      const res = await postFollow(url, JSON.stringify(payload), TIMEOUT_MS);
      if (res.status !== 200) throw new Error("Apps Script HTTP " + res.status);
      const out = JSON.parse(res.text);
      console.log(`gas ${payload.action} ok in ${Date.now() - t0}ms (try ${i})`);
      return out;
    } catch (e) {
      const why = (e && e.message) || String(e);
      console.error(`gas ${payload.action} failed (try ${i}): ${why}`);
      if (i >= tries || /timeout/.test(why)) throw new UserError("The platform server did not answer (" + payload.action + "): " + why + ". Try again.");
    }
  }
}
async function login() {
  const code = process.env.PLATFORM_CODE;
  if (!code) throw new Error("PLATFORM_CODE is not set in Netlify environment variables");
  const r = await gas({ action: "login", code });
  if (!r.ok) throw new Error("Platform login failed: " + (r.error || "unknown error"));
  token = r.token;
}
// طلب يحتاج دخولا: يدخل مرة واحدة ويعيد المحاولة إذا انتهت الجلسة
async function call(p) {
  if (!token) await login();
  let r = await gas({ ...p, token });
  if (r && r.auth) { await login(); r = await gas({ ...p, token }); }
  if (!r || !r.ok) throw new UserError(r && r.error ? r.error : "The platform returned an error");
  return r;
}
class UserError extends Error {}

// ——— أدوات مساعدة ———
const STATUS = { "": "open", closed: "closed", notyet: "scheduled (not open yet)", ended: "ended (past closing date)", full: "full (reached max responses)" };
const link = (origin, s) => origin + "/s/" + encodeURIComponent(s.slug || s.id);
function answerText(item, a, rowId) { return S.cellText(item, a, rowId); }
function readable(survey, answers) {
  const out = {};
  S.questions(survey).forEach((it) => {
    const a = answers[it.id];
    if (a == null) return;
    if (S.TYPES[it.type].grid) (it.rows || []).forEach((r) => { const t = answerText(it, a, r.id); if (t !== "") out[(it.title || "سؤال") + " [" + r.label + "]"] = t; });
    else { const t = answerText(it, a); if (t !== "") out[it.title || "سؤال"] = t; }
  });
  return out;
}

// يحول وصف سؤال بسيط إلى عنصر كامل في الاستبانة
function buildItem(q) {
  if (!q || !S.TYPES[q.type]) throw new UserError("Unknown question type: " + (q && q.type) + ". Allowed: " + Object.keys(S.TYPES).join(", "));
  const it = S.newItem(q.type);
  it.title = String(q.title || "");
  if (q.description) it.description = String(q.description);
  if (q.required != null) it.required = !!q.required;
  if (Array.isArray(q.options) && S.TYPES[q.type].choice) it.options = q.options.map((o) => ({ label: String(typeof o === "object" ? o.label : o) }));
  if (q.other != null && S.TYPES[q.type].choice) it.other = !!q.other;
  if (q.scale && q.type === "scale") Object.assign(it.scale, q.scale);
  if (q.rating_max && q.type === "rating") it.rating.max = Math.max(3, Math.min(10, Number(q.rating_max) || 5));
  if (S.TYPES[q.type].grid) {
    if (Array.isArray(q.rows)) it.rows = q.rows.map((r) => ({ id: S.uid(6), label: String(r) }));
    if (Array.isArray(q.cols)) it.cols = q.cols.map((c) => ({ label: String(c) }));
  }
  if (q.validation && q.type === "short") it.validation = q.validation;
  if (q.media && it.media) Object.assign(it.media, q.media);
  return it;
}
// يكمل عناصر الاستبانة الجديدة أو الناقصة (مثلا سؤال أضافه Claude بلا معرف)
function completeSurvey(s) {
  if (!s || typeof s !== "object") throw new UserError("survey must be an object");
  if (!Array.isArray(s.sections) || !s.sections.length) throw new UserError("survey.sections must be a non-empty array");
  const seen = new Set();
  s.sections.forEach((sec) => {
    if (!sec.id) sec.id = S.uid();
    if (sec.next == null) sec.next = "";
    if (!Array.isArray(sec.items)) sec.items = [];
    sec.items = sec.items.map((it) => {
      if (!it || !S.TYPES[it.type]) throw new UserError("Unknown question type: " + (it && it.type));
      const full = Object.assign(S.newItem(it.type), it);
      if (!it.id || seen.has(it.id)) full.id = S.uid();
      if (Array.isArray(full.options)) full.options = full.options.map((o) => (typeof o === "object" ? o : { label: String(o) }));
      if (Array.isArray(full.rows)) full.rows = full.rows.map((r) => (typeof r === "object" ? Object.assign({ id: S.uid(6) }, r) : { id: S.uid(6), label: String(r) }));
      if (Array.isArray(full.cols)) full.cols = full.cols.map((c) => (typeof c === "object" ? c : { label: String(c) }));
      seen.add(full.id);
      return full;
    });
  });
  return s;
}

// ——— الأدوات ———
const questionSchema = {
  type: "object",
  properties: {
    type: { type: "string", enum: Object.keys(S.TYPES), description: "short, paragraph, radio (single choice), checkbox (multi), dropdown, scale (linear), rating (stars), grid, checkgrid, date, time, file, text (heading only), image, video, download" },
    title: { type: "string" },
    description: { type: "string" },
    required: { type: "boolean" },
    options: { type: "array", items: { type: "string" }, description: "For radio, checkbox, dropdown" },
    other: { type: "boolean", description: "Add an 'Other' free-text option (choice types)" },
    scale: { type: "object", description: "For scale: {min, max, minLabel, maxLabel}" },
    rating_max: { type: "number", description: "For rating: number of stars (3-10)" },
    rows: { type: "array", items: { type: "string" }, description: "For grid/checkgrid" },
    cols: { type: "array", items: { type: "string" }, description: "For grid/checkgrid" },
    validation: { type: "object", description: "For short: {kind:'text',op:'email'|'phone'|'url'} or {kind:'number',op:'isnum'|'int'|'between',a,b}" }
  },
  required: ["type", "title"]
};
const TOOLS = [
  {
    name: "list_surveys",
    description: "List the surveys on the Gheras survey platform (جمعية غراس) with their status, response counts and share links.",
    inputSchema: { type: "object", properties: { space: { type: "string", enum: ["survey", "admin", "all"], description: "survey = regular surveys, admin = official forms, all = both (default)" } } },
    annotations: { readOnlyHint: true },
    run: async ({ space = "all" }, ctx) => {
      const r = await call({ action: "list", ...(space === "all" ? {} : { space }) });
      return r.surveys.map((s) => ({ id: s.id, title: s.title, status: STATUS[s.reason || ""] || s.reason, responses: s.count, questions: s.questions, quiz: s.quiz, official: s.official, owner: s.owner, updated: s.updated, link: link(ctx.origin, s) }));
    }
  },
  {
    name: "get_survey",
    description: "Get one survey's full definition (sections, questions, settings) plus its share link and Google Sheets link. Edit this JSON and pass it to update_survey to change the survey.",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "Survey id or custom link name" } }, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: async ({ id }, ctx) => {
      const r = await call({ action: "get", id });
      return { link: link(ctx.origin, r.survey), sheet_url: r.sheetUrl, responses: r.count, status: STATUS[S.closedReason(r.survey, r.count)], survey: r.survey };
    }
  },
  {
    name: "get_responses",
    description: "Read a survey's individual responses, with each answer keyed by its question title.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, limit: { type: "number", description: "Max responses to return (default 200)" }, offset: { type: "number", description: "Skip this many (oldest first)" } }, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: async ({ id, limit = 200, offset = 0 }) => {
      if (!token) await login();
      const [g, r] = await Promise.all([call({ action: "get", id }), call({ action: "responses", id })]);
      const all = r.list;
      const page = all.slice(Number(offset) || 0, (Number(offset) || 0) + Math.min(Number(limit) || 200, 1000));
      return { title: g.survey.title, total: all.length, returned: page.length, sheet_url: r.sheetUrl,
        responses: page.map((x) => ({ ref: x.ref, time: x.time, email: x.email || undefined, score: x.score || undefined, answers: readable(g.survey, x.answers) })) };
    }
  },
  {
    name: "get_summary",
    description: "Summarize a survey's responses per question: counts per option, averages for scales and ratings, grid tallies, and the free-text answers.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    annotations: { readOnlyHint: true },
    run: async ({ id }) => {
      if (!token) await login();
      const [g, r] = await Promise.all([call({ action: "get", id }), call({ action: "responses", id })]);
      const list = r.list.map((x) => x.answers);
      const sum = S.summary(g.survey, list, false).map((q) => {
        const o = { question: q.title, type: q.type, answered: q.n };
        if (q.counts) o.counts = Object.fromEntries(q.counts.map((c) => [c.label, c.n]));
        if (q.avg != null && (q.type === "scale" || q.type === "rating")) o.average = Math.round(q.avg * 100) / 100;
        if (q.others && q.others.length) o.other_answers = q.others.slice(0, 100);
        if (q.rows) o.grid = Object.fromEntries(q.rows.map((row) => [row.label, Object.fromEntries(q.cols.map((c, i) => [c, row.counts[i]]))]));
        if (q.texts) { o.texts = q.texts.slice(0, 200); if (q.texts.length > 200) o.texts_truncated = q.texts.length; }
        if (q.files) o.files = q.files.length;
        return o;
      });
      return { title: g.survey.title, total_responses: list.length, questions: sum };
    }
  },
  {
    name: "create_survey",
    description: "Create a new survey on the platform and get its share link. A Google Sheets file named after the survey is created for its responses. Give either `questions` (one section) or `sections`.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string", description: "Shown on the start screen" },
        kicker: { type: "string", description: "Small label above the title, e.g. استبانة رضا" },
        questions: { type: "array", items: questionSchema },
        sections: { type: "array", items: { type: "object", properties: { title: { type: "string" }, description: { type: "string" }, questions: { type: "array", items: questionSchema } }, required: ["questions"] } },
        accent: { type: "string", enum: ["navy", "teal", "green"], description: "Color theme" },
        space: { type: "string", enum: ["survey", "admin"], description: "survey (default) or admin for an official form" },
        open: { type: "boolean", description: "Accept responses right away (default true)" }
      },
      required: ["title"]
    },
    run: async (a, ctx) => {
      const s = S.blank(String(a.title));
      if (a.description) s.description = String(a.description);
      if (a.kicker) s.kicker = String(a.kicker);
      if (a.accent) s.theme.accent = a.accent;
      s.space = a.space === "admin" ? "admin" : "survey";
      if (s.space === "admin") s.official = true;
      if (a.open === false) s.settings.accepting = false;
      const secs = Array.isArray(a.sections) && a.sections.length ? a.sections : [{ title: "", description: "", questions: a.questions || [] }];
      s.sections = secs.map((sec) => ({ id: S.uid(), title: String(sec.title || ""), description: String(sec.description || ""), next: "", items: (sec.questions || []).map(buildItem) }));
      const r = await call({ action: "save", survey: s });
      const g = await call({ action: "get", id: r.id });
      return { id: r.id, link: link(ctx.origin, g.survey), sheet_url: g.sheetUrl, status: STATUS[S.closedReason(g.survey, 0)] };
    }
  },
  {
    name: "update_survey",
    description: "Replace a survey's definition. Call get_survey first, change the returned `survey` object (title, description, sections, questions, settings) and pass the whole object here. New questions may omit `id`; keep existing ids so their response columns stay linked.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, survey: { type: "object", description: "The full survey object from get_survey, edited" } }, required: ["id", "survey"] },
    run: async ({ id, survey }, ctx) => {
      const cur = await call({ action: "get", id });
      const s = completeSurvey(JSON.parse(JSON.stringify(survey)));
      s.id = cur.survey.id;
      const r = await call({ action: "save", survey: s, base: cur.survey.updated });
      return { id: r.id, updated: r.updated, link: link(ctx.origin, s), questions: S.questions(s).length };
    }
  },
  {
    name: "update_survey_settings",
    description: "Open or close a survey for responses and change its schedule or limits without touching the questions.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        accepting: { type: "boolean", description: "true = open for responses, false = closed" },
        closed_message: { type: "string", description: "Message shown when closed" },
        opens_at: { type: "string", description: "ISO date-time to open, or empty to clear" },
        closes_at: { type: "string", description: "ISO date-time to close, or empty to clear" },
        max_responses: { type: "number", description: "0 = no limit" }
      },
      required: ["id"]
    },
    run: async (a, ctx) => {
      const cur = await call({ action: "get", id: a.id });
      const s = cur.survey, st = s.settings;
      if (a.accepting != null) st.accepting = !!a.accepting;
      if (a.closed_message != null) st.closedMessage = String(a.closed_message);
      if (a.opens_at != null) st.opensAt = String(a.opens_at);
      if (a.closes_at != null) st.closesAt = String(a.closes_at);
      if (a.max_responses != null) st.maxResponses = Math.max(0, Number(a.max_responses) || 0);
      await call({ action: "save", survey: s, base: s.updated });
      return { id: s.id, title: s.title, status: STATUS[S.closedReason(s, cur.count)], link: link(ctx.origin, s) };
    }
  }
];

// ——— بروتوكول MCP (HTTP بلا جلسات، ردود JSON) ———
async function handle(msg, ctx) {
  const { id, method, params = {} } = msg || {};
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  const fail = (code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== "2.0" || typeof method !== "string") return fail(-32600, "Invalid Request");
  if (id === undefined) return null; // إشعار: لا رد
  switch (method) {
    case "initialize":
      return reply({
        protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: SERVER,
        instructions: "Gheras Child Development Association survey platform (منصة استبانات جمعية غراس). Surveys are in Arabic; answer the user in Arabic unless they write otherwise. Use get_summary for analysis and get_responses for individual answers."
      });
    case "ping": return reply({});
    case "tools/list": return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(-32602, "Unknown tool: " + params.name);
      try {
        const out = await tool.run(params.arguments || {}, ctx);
        return reply({ content: [{ type: "text", text: JSON.stringify(out, null, 1) }] });
      } catch (e) {
        if (!(e instanceof UserError)) console.error(e);
        return reply({ content: [{ type: "text", text: "Error: " + (e.message || String(e)) }], isError: true });
      }
    }
    default: return fail(-32601, "Method not found: " + method);
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
function safeEqual(a, b) {
  a = String(a || ""); b = String(b || "");
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

export default async (req, context) => {
  const key = process.env.MCP_KEY;
  const given = (context && context.params && context.params.key) || "";
  if (!key || key.length < 16 || !safeEqual(given, key)) return new Response("Not found", { status: 404 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  let body;
  try { body = await req.json(); } catch (e) { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  const ctx = { origin: process.env.SITE_URL_OVERRIDE || new URL(req.url).origin };
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(m, ctx)))).filter(Boolean);
    return out.length ? json(out) : new Response(null, { status: 202 });
  }
  const out = await handle(body, ctx);
  return out ? json(out) : new Response(null, { status: 202 });
};

export const config = { path: "/mcp/:key" };
