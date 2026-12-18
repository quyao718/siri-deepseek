// Siri（国行千问扩展）→ 直连 DeepSeek / Gemini / Claude / ChatGPT（或任意 OpenAI 格式接口）
// 运行环境：小火箭 / Surge / Loon 的 http-request 脚本
// 密钥不写在本文件里，存在手机本地 $persistentStore，用设置页填写：
//   https://oauth2-open.qianwen.com/siri-ds/   （小火箭连着时用 Safari 打开）

const STORE_KEY = "SiriDS_Config";
const DEFAULTS = {
  key: "",
  model: "deepseek-flash",
  baseURL: "https://api.deepseek.com/v1",
  timeout: 60,
  system: "",
  webSearch: true,
  provider: "deepseek", // deepseek | gemini | claude | openai
  geminiKey: "",
  geminiModel: "gemini-flash-latest",
  claudeKey: "",
  claudeModel: "claude-opus-5-5",
  openaiKey: "",
  openaiModel: "gpt-5-mini",
  openaiBase: "https://api.openai.com/v1",
  openaiName: "ChatGPT",
};
const PROVIDERS = ["deepseek", "gemini", "claude", "openai"];
const PROVIDER_LABEL = { deepseek: "DeepSeek", gemini: "Gemini", claude: "Claude", openai: "ChatGPT / 通用接口" };
const providerOf = (c) => (PROVIDERS.includes(c.provider) ? c.provider : "deepseek");
const keyOf = (c) => ({ deepseek: c.key, gemini: c.geminiKey, claude: c.claudeKey, openai: c.openaiKey }[providerOf(c)]);
const modelOf = (c) => ({ deepseek: c.model, gemini: c.geminiModel, claude: c.claudeModel, openai: c.openaiModel }[providerOf(c)]);
const nameOf = (c) => (providerOf(c) === "openai" ? c.openaiName || "通用接口" : PROVIDER_LABEL[providerOf(c)]);
const mask = (k) => (k ? `${k.slice(0, 5)}…${k.slice(-4)}` : "未填写");
const WEB_TOOLS = [{ type: "deepseek_web_search" }, { type: "deepseek_read_url" }];
const QWEN_CHAT_MODEL = "qwenapp-apple-tqa";
const QWEN_VISION_MODEL = "qwenapp-apple-vqa-siri";
const CONTINUE_URL = "https://chat.deepseek.com";

// ---------- 存储 ----------
function loadConfig() {
  let c = {};
  try { c = JSON.parse($persistentStore.read(STORE_KEY) || "{}") || {}; } catch (e) {}
  return Object.assign({}, DEFAULTS, c);
}
function saveConfig(c) {
  return $persistentStore.write(JSON.stringify(c), STORE_KEY);
}

// ---------- 工具 ----------
const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${(8 + Math.floor(Math.random() * 4)).toString(16)}${hex(3)}-${hex(12)}`;
const now = () => Math.floor(Date.now() / 1000);
const header = (h, name) => {
  for (const k of Object.keys(h || {})) if (k.toLowerCase() === name) return String(h[k]);
  return "";
};
const chunks = (s, n) => { const a = Array.from(s), out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n).join("")); return out; };

// 去掉「嘿 Siri，问千问」这类口令
const WAKE = /^\s*(?:嘿|hey|hi)\s*siri[,，、\s]*/i;
const ASK = /^(?:帮我|帮忙|麻烦|请|替我|给我|你)?(?:去|来)?(?:问问|问一下|问下|问|请教|询问|告诉|让|叫|请|用|找|跟|对)\s*(?:通义千问|千问|Qwen)(?:大模型)?(?:一下|下|吧|呀|啊)?[,，、:：\s]*/i;
function cleanAsk(t) {
  const s = t.replace(WAKE, "").trimStart();
  const m = ASK.exec(s);
  return (m ? s.slice(m[0].length) : s).trim() || t.trim();
}

// 千问助手回合可能是 JSON（{"content":..} / {"body":..}），取出正文
function unwrapAssistant(t) {
  if (!t.trimStart().startsWith("{")) return t;
  try { const j = JSON.parse(t); return j.body || j.content || t; } catch (e) { return t; }
}

// ---------- 解析 Siri 请求 ----------
function parseSiri(body, headers) {
  const j = typeof body === "string" ? JSON.parse(body) : body;
  const cp = j?.response_format?.json_schema?.content_property;
  const group = String(j?.configuration?.response_configuration_group_id ?? "");
  const compose = /^compose/i.test(group) || (typeof cp === "string" && cp !== "" && cp !== "content");
  const contentKey = typeof cp === "string" && cp ? cp : compose ? "body" : "content";
  const ua = header(headers, "user-agent");
  const vision = /^VisualIntelligence\b/i.test(ua) || /visualintelligence/i.test(group);
  const feature = compose ? "compose" : vision ? "vision" : "chat";

  const messages = [];
  for (const it of Array.isArray(j?.input) ? j.input : []) {
    if (it?.type !== "message" || !it.message) continue;
    const role = it.message.role === "assistant" ? "assistant" : "user";
    const raw = it.message.content;
    const parts = [];
    for (const p of typeof raw === "string" ? [{ text: raw }] : Array.isArray(raw) ? raw : []) {
      if (p?.type === "image_url" && typeof p.image_url?.url === "string") {
        parts.push({ type: "image_url", image_url: { url: p.image_url.url } });
      } else if (typeof p?.text === "string" && p.text.trim()) {
        let t = role === "assistant" ? unwrapAssistant(p.text) : feature === "chat" ? cleanAsk(p.text) : p.text;
        if (t.trim()) parts.push({ type: "text", text: t });
      }
    }
    if (!parts.length) continue;
    const content = parts.every((p) => p.type === "text") ? parts.map((p) => p.text).join("\n") : parts;
    messages.push({ role, content });
  }
  return messages.length ? { feature, contentKey, messages } : null;
}

// ---------- 提示词 ----------
function localTime() {
  const d = new Date();
  const w = "日一二三四五六"[d.getDay()];
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 星期${w} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const IDENTITY = { deepseek: "DeepSeek（深度求索）", gemini: "Google 的 Gemini", claude: "Anthropic 的 Claude" };
const identityOf = (c) => (providerOf(c) === "openai" ? nameOf(c) : IDENTITY[providerOf(c)]);
const chatSys = (c) => [
  `你是 ${identityOf(c)} 大模型，现在通过 iPhone 上的 Siri 回答用户。用户问你是谁、是什么模型时，如实说你是 ${identityOf(c)}。回答会显示在 Siri 卡片里，也可能被朗读。`,
  "先给结论，简洁口语化，通常不超过 150 字；用户要求详细时再展开。",
  "用纯文本，不用 Markdown 标题、加粗和表格，不用 emoji。",
  "问到新闻、天气、价格、比分等实时信息时，用联网搜索查了再答；搜不到就直说，不要编。不要在回答里贴网址。",
].join("\n");
const VISION_SYS = "用户用 iPhone 相机拍了一张照片。说清楚图里是什么，再给一两条有用的信息。简洁、纯文本、不用 Markdown。";
const COMPOSE_SYS = [
  "你是写作助手。直接给出完整成品，不寒暄、不解释。用户用什么语言就用什么语言写。",
  "用纯文本，不用 Markdown 标题和加粗，不用 emoji。",
  "格式：先写正文；正文写完后另起一行只写 @@@，再写 3 行修改建议（每行不超过 15 字，不编号）。",
].join("\n");

// ---------- 调模型：按服务商分发 ----------
function callModel(cfg, system, messages, opts = {}) {
  const p = providerOf(cfg);
  if (p === "gemini") return callGemini(cfg, system, messages, opts);
  if (p === "claude") return callClaude(cfg, system, messages, opts);
  if (p === "openai") return callOpenAI(cfg, system, messages, opts);
  return callDeepSeek(cfg, system, messages, opts);
}
const sysText = (cfg, system) => `${system}${cfg.system ? "\n" + cfg.system : ""}\n当前时间：${localTime()}`;
const dataURL = (u) => /^data:([^;,]+);base64,([\s\S]*)$/.exec(u || "");

// ---------- 调 Claude（Messages API，联网用 Anthropic 自带的 web_search） ----------
function toClaudeContent(content) {
  if (typeof content === "string") return content;
  return content.map((p) => {
    if (p.type === "text") return { type: "text", text: p.text };
    const m = dataURL(p.image_url?.url);
    return m ? { type: "image", source: { type: "base64", media_type: m[1], data: m[2] } } : { type: "text", text: "[图片]" };
  });
}
async function callClaude(cfg, system, messages, { web = false } = {}) {
  const useWeb = web && cfg.webSearch !== false;
  const msgs = messages.map((m) => ({ role: m.role, content: toClaudeContent(m.content) }));
  try {
    return await claudeOnce(cfg, system, msgs, useWeb);
  } catch (e) {
    if (!useWeb || /连不上|密钥|余额|地区|拒绝/.test(e.message)) throw e;
    console.log(`Claude 联网失败，改为不联网：${e.message}`);
    return claudeOnce(cfg, system, msgs, false);
  }
}
async function claudeOnce(cfg, system, msgs, web) {
  const model = String(cfg.claudeModel || DEFAULTS.claudeModel).trim();
  const headers = { "Content-Type": "application/json", "x-api-key": cfg.claudeKey, "anthropic-version": "2023-06-01" };
  const body = { model, max_tokens: 16000, system: sysText(cfg, system), messages: msgs };
  // 语音助手要快：思考深度设低（haiku-4-5 及更早的型号不认这个参数，不加）
  if (!/^claude-(haiku-4|[a-z]+-[0-3]|3)/.test(model)) body.output_config = { effort: "low" };
  // 被安全规则拒答时，自动换备用型号再答一次（只有这几个型号支持）
  if (/^claude-(opus-5|fable-5|sonnet-5-5)/.test(model)) {
    headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
    body.fallbacks = "default";
  }
  if (web) body.tools = [{ type: "web_search_20260318", name: "web_search", max_uses: 3 }];
  // 联网搜索时上游可能返回 pause_turn（还没答完），把已有内容带回去接着问，最多 3 轮
  for (let round = 0; round < 3; round++) {
    const j = await postJSON("Claude", "https://api.anthropic.com/v1/messages", headers, body, cfg);
    if (j.type === "error" || j.error) {
      const msg = j.error?.message || JSON.stringify(j.error);
      if (/credit balance/i.test(msg)) throw new Error(`Claude 余额不足：${msg.slice(0, 100)}`);
      if (/x-api-key|authentication|invalid.*key/i.test(msg)) throw new Error(`Claude 密钥不对：${msg.slice(0, 100)}`);
      if (/not available|region|country|not allowed/i.test(msg)) throw new Error(`Claude 不支持当前地区，检查小火箭节点：${msg.slice(0, 100)}`);
      throw new Error(`Claude 报错：${msg.slice(0, 160)}`);
    }
    if (j.stop_reason === "refusal") throw new Error("Claude 拒绝回答这个问题");
    if (j.stop_reason === "pause_turn") {
      body.messages = [...body.messages, { role: "assistant", content: j.content }];
      continue;
    }
    const text = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim();
    if (!text) throw new Error(`Claude 没有返回内容（${j.stop_reason || "无"}）`);
    return text;
  }
  throw new Error("Claude 联网搜索轮数太多，没答完");
}

// ---------- 调 ChatGPT / 任意 OpenAI 格式接口 ----------
// 官方 OpenAI 联网走 Responses API 的 web_search；其他接口（Kimi、通义、智谱、豆包等）走 chat/completions，不联网
const isReasoningModel = (m) => /^(gpt-5|o\d)/i.test(m || "");
async function callOpenAI(cfg, system, messages, { web = false } = {}) {
  const base = String(cfg.openaiBase || DEFAULTS.openaiBase).replace(/\/+$/, "");
  const label = nameOf(cfg);
  if (web && cfg.webSearch !== false && /api\.openai\.com/i.test(base)) {
    try {
      return await openaiResponses(cfg, base, label, system, messages);
    } catch (e) {
      if (/连不上|密钥|额度|地区/.test(e.message)) throw e;
      console.log(`${label} 联网失败，改为不联网：${e.message}`);
    }
  }
  const extra = isReasoningModel(cfg.openaiModel) ? { reasoning_effort: "low" } : {};
  return chatCompletions({ base, key: cfg.openaiKey, model: cfg.openaiModel, label, extra }, sysText(cfg, system), messages, null, cfg);
}
async function openaiResponses(cfg, base, label, system, messages) {
  const input = messages.map((m) => {
    if (typeof m.content === "string" || m.role === "assistant") {
      return { role: m.role, content: typeof m.content === "string" ? m.content : m.content.filter((p) => p.type === "text").map((p) => p.text).join("\n") };
    }
    return { role: m.role, content: m.content.map((p) => (p.type === "text" ? { type: "input_text", text: p.text } : { type: "input_image", image_url: p.image_url.url })) };
  });
  const body = { model: cfg.openaiModel, instructions: sysText(cfg, system), input, tools: [{ type: "web_search" }] };
  if (isReasoningModel(cfg.openaiModel)) body.reasoning = { effort: "low" };
  const j = await postJSON(label, `${base}/responses`, { "Content-Type": "application/json", Authorization: `Bearer ${cfg.openaiKey}` }, body, cfg);
  if (j.error) throw new Error(openaiError(label, j.error));
  const text = (typeof j.output_text === "string" && j.output_text) ||
    (j.output || []).filter((o) => o.type === "message").flatMap((o) => o.content || []).filter((c) => c.type === "output_text").map((c) => c.text).join("");
  if (!String(text).trim()) throw new Error(`${label} 没有返回内容（${j.status || "无"}）`);
  return String(text).trim();
}
function openaiError(label, err) {
  const msg = err?.message || JSON.stringify(err);
  if (/quota|billing|insufficient/i.test(msg)) return `${label} 额度不足：${msg.slice(0, 100)}`;
  if (/api key|incorrect.*key|invalid.*key|unauthorized/i.test(msg)) return `${label} 密钥不对：${msg.slice(0, 100)}`;
  if (/country|region|territory|unsupported_country/i.test(msg)) return `${label} 不支持当前地区，检查小火箭节点：${msg.slice(0, 100)}`;
  return `${label} 报错：${msg.slice(0, 160)}`;
}

// ---------- 发 JSON 请求，返回解析后的对象 ----------
function postJSON(label, url, headers, body, cfg) {
  return new Promise((resolve, reject) => {
    $httpClient.post({ url, headers, body: JSON.stringify(body), timeout: Number(cfg.timeout) || 60 }, (err, resp, data) => {
      if (err) return reject(new Error(`连不上 ${label}（检查网络或小火箭节点）：${err}`));
      const status = resp?.status ?? resp?.statusCode;
      try { resolve(JSON.parse(data)); } catch (e) { reject(new Error(`${label} 返回 ${status}：${String(data).slice(0, 120)}`)); }
    });
  });
}

// ---------- 调 Gemini（原生接口，联网用 Google 搜索） ----------
function toGeminiParts(content) {
  if (typeof content === "string") return [{ text: content }];
  return content.map((p) => {
    if (p.type === "text") return { text: p.text };
    const m = /^data:([^;,]+);base64,([\s\S]*)$/.exec(p.image_url?.url || "");
    return m ? { inlineData: { mimeType: m[1], data: m[2] } } : { text: "[图片]" };
  });
}
async function callGemini(cfg, system, messages, { web = false } = {}) {
  const useWeb = web && cfg.webSearch !== false;
  try {
    return await geminiOnce(cfg, system, messages, useWeb);
  } catch (e) {
    if (!useWeb || /连不上|额度|密钥|API key/i.test(e.message)) throw e;
    console.log(`Google 搜索失败，改为不联网：${e.message}`);
    return geminiOnce(cfg, system, messages, false);
  }
}
function geminiOnce(cfg, system, messages, web) {
  return new Promise((resolve, reject) => {
    const body = {
      systemInstruction: { parts: [{ text: `${system}${cfg.system ? "\n" + cfg.system : ""}\n当前时间：${localTime()}` }] },
      contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: toGeminiParts(m.content) })),
      generationConfig: { maxOutputTokens: 2048 },
    };
    if (web) body.tools = [{ google_search: {} }];
    const model = String(cfg.geminiModel || "").replace(/^models\//, "");
    $httpClient.post(
      {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.geminiKey },
        body: JSON.stringify(body),
        timeout: Number(cfg.timeout) || 60,
      },
      (err, resp, data) => {
        if (err) return reject(new Error(`连不上 Gemini（检查小火箭节点）：${err}`));
        const status = resp?.status ?? resp?.statusCode;
        let j;
        try { j = JSON.parse(data); } catch (e) { return reject(new Error(`Gemini 返回 ${status}：${String(data).slice(0, 120)}`)); }
        if (j.error) {
          const msg = j.error.message || JSON.stringify(j.error);
          return reject(new Error(/prepayment|credits|billing/i.test(msg) ? `Gemini 额度不足或没绑结算账号：${msg.slice(0, 100)}` : `Gemini 报错：${msg.slice(0, 160)}`));
        }
        const c = j.candidates?.[0];
        const text = (c?.content?.parts || []).filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("").trim();
        if (!text) return reject(new Error(`Gemini 没有返回内容（${c?.finishReason || j.promptFeedback?.blockReason || "HTTP " + status}）`));
        resolve(text);
      }
    );
  });
}

// ---------- 调 DeepSeek ----------
// 联网搜索只有 deepseek-flash 支持；上游不认工具时自动退回不联网再问一次
async function callDeepSeek(cfg, system, messages, { web = false } = {}) {
  const useWeb = web && cfg.webSearch !== false && /^deepseek-flash$/i.test(cfg.model);
  if (!useWeb) return callOnce(cfg, system, messages, null);
  try {
    return await callOnce(cfg, system, messages, WEB_TOOLS);
  } catch (e) {
    if (/连不上|超时|timeout/i.test(e.message)) throw e;
    console.log(`联网搜索失败，改为不联网：${e.message}`);
    return callOnce(cfg, system, messages, null);
  }
}

function callOnce(cfg, system, messages, tools) {
  const ds = { base: cfg.baseURL, key: cfg.key, model: cfg.model, label: "DeepSeek", extra: { thinking: { type: "disabled" }, max_tokens: 2048 } };
  return chatCompletions(ds, sysText(cfg, system), messages, tools, cfg);
}

// OpenAI 格式的 chat/completions（DeepSeek、ChatGPT、Kimi、通义、智谱、豆包都认）
async function chatCompletions({ base, key, model, label, extra }, sys, messages, tools, cfg) {
  const body = { model, messages: [{ role: "system", content: sys }, ...messages], stream: false, ...extra };
  if (tools) body.tools = tools;
  const url = String(base).replace(/\/+$/, "") + "/chat/completions";
  const j = await postJSON(label, url, { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body, cfg);
  if (j.error) throw new Error(openaiError(label, j.error));
  const text = j?.choices?.[0]?.message?.content;
  if (!text) throw new Error(`${label} 没有返回内容`);
  return String(text).trim();
}

// ---------- 拼千问格式的 SSE ----------
const EV = {
  sessionCreated: "session.created",
  responseCreated: "session.response.created",
  choiceAdded: "session.response.choices[].added",
  itemAdded: "session.response.choices[].items[].added",
  contentAdded: "session.response.choices[].items[].message.content[].added",
  delta: "session.response.choices[].items[].message.content[].text.value.delta",
  valueDone: "session.response.choices[].items[].message.content[].text.value.done",
  contentDone: "session.response.choices[].items[].message.content[].done",
  itemDone: "session.response.choices[].items[].done",
  choiceCompleted: "session.response.choices[].completed",
  choiceDone: "session.response.choices[].done",
  responseDone: "session.response.done",
};
const ev = (t, v) => `event: ${t}\ndata: ${JSON.stringify({ [t]: v, type: t })}\n\n`;
const textPart = (v) => ({ text: { annotations: [], value: v }, type: "text" });
const asstItem = (c) => ({ type: "message", message: { role: "assistant", content: c } });

function buildSSE({ payload, model, sessionId, resumed }) {
  const t = now();
  const sid = sessionId || `sess_${uuid()}`;
  const rid = `resp_${uuid().replace(/-/g, "")}`;
  const cid = `choice_${uuid()}`;
  let out = "";
  if (!resumed) out += ev(EV.sessionCreated, { expires_at: t + 600, expires_after: { seconds: 600, anchor: "last_active_at" }, last_active_at: t, created_at: t, id: sid, object: "session" });
  out += ev(EV.responseCreated, { notices: [], session_id: sid, created_at: t, model: QWEN_CHAT_MODEL, id: rid, choices: [], object: "session.response" });
  out += ev(EV.choiceAdded, { index: 0, choice: { output: [], id: cid, continue_url: CONTINUE_URL, status: "incomplete" } });
  out += ev(EV.itemAdded, { choice_index: 0, item: asstItem([]), index: 0 });
  out += ev(EV.contentAdded, { item_index: 0, choice_index: 0, index: 0, content: textPart("") });
  for (const c of chunks(payload, 40)) out += ev(EV.delta, { item_index: 0, choice_index: 0, content_index: 0, delta: c });
  out += ev(EV.valueDone, { item_index: 0, choice_index: 0, content_index: 0, value: payload });
  out += ev(EV.contentDone, { item_index: 0, choice_index: 0, index: 0, content: textPart(payload) });
  const item = asstItem([textPart(payload)]);
  out += ev(EV.itemDone, { choice_index: 0, item, index: 0 });
  const choice = { output: [item], moderation: [], id: cid, continue_url: CONTINUE_URL, status: "completed" };
  out += ev(EV.choiceCompleted, { index: 0, choice });
  out += ev(EV.choiceDone, { index: 0, choice });
  out += ev(EV.responseDone, { notices: [], session_id: sid, created_at: now(), model, id: rid, choices: [choice], object: "session.response" });
  return out;
}

function splitCompose(text) {
  const lines = text.split("\n");
  const i = lines.findIndex((l) => /^[\s*_`>-]*@{3,}[\s*_`-]*$/.test(l));
  if (i < 0) return { body: text.trim(), refinements: ["改成更简短的版本", "换成更正式的语气", "换成更口语化的语气"] };
  const refs = lines.slice(i + 1).map((l) => l.replace(/^[\s\-*•·\d.、)）]+/, "").trim()).filter(Boolean).slice(0, 3);
  while (refs.length < 3) refs.push("");
  return { body: lines.slice(0, i).join("\n").trim(), refinements: refs };
}

function payloadFor(feature, contentKey, text, summary) {
  if (feature === "compose") {
    const { body, refinements } = splitCompose(text);
    return JSON.stringify({ [contentKey]: body, refinements });
  }
  return JSON.stringify({ [contentKey]: text, suggestions: ["", "", ""], summary });
}

// ---------- 设置页 ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function settingsPage(msg) {
  const c = loadConfig();
  const p = providerOf(c);
  const opt = (v) => `<option value="${v}" ${p === v ? "selected" : ""}>${PROVIDER_LABEL[v]}</option>`;
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Siri → ${esc(nameOf(c))}</title>
<style>body{font:16px -apple-system,sans-serif;max-width:520px;margin:24px auto;padding:0 16px;background:#f7f4ee;color:#222}
h1{font-size:22px}label{display:block;margin:14px 0 4px;font-size:14px;color:#666}
input,select{width:100%;box-sizing:border-box;padding:10px;font-size:16px;border:1px solid #ccc;border-radius:6px;background:#fff}
fieldset{border:1px solid #ddd;border-radius:8px;margin-top:16px;padding:4px 12px 12px}legend{font-size:14px;color:#444}
button{margin-top:18px;padding:12px;width:100%;font-size:16px;border:0;border-radius:6px;background:#222;color:#fff}
.msg{padding:10px;background:#e8f0e6;border-radius:6px;margin-top:12px;white-space:pre-wrap}</style>
<h1>Siri → ${esc(nameOf(c))}</h1>
<div>正在用：${esc(nameOf(c))} · ${esc(modelOf(c))}　密钥：${esc(mask(keyOf(c)))}　联网：${c.webSearch !== false ? "开" : "关"}</div>
${msg ? `<div class="msg">${esc(msg)}</div>` : ""}
<form method="POST" action="/siri-ds/save">
<label>服务商</label><select name="provider">${PROVIDERS.map(opt).join("")}</select>
<fieldset><legend>DeepSeek（国内直连）</legend>
<label>API Key（留空则不改，现在：${esc(mask(c.key))}）</label><input name="key" autocomplete="off" placeholder="sk-...">
<label>模型</label><input name="model" value="${esc(c.model)}"></fieldset>
<fieldset><legend>Gemini（要走小火箭节点）</legend>
<label>API Key（留空则不改，现在：${esc(mask(c.geminiKey))}）</label><input name="geminiKey" autocomplete="off" placeholder="AIza...">
<label>模型</label><input name="geminiModel" value="${esc(c.geminiModel)}"></fieldset>
<fieldset><legend>Claude（要走小火箭节点）</legend>
<label>API Key（留空则不改，现在：${esc(mask(c.claudeKey))}）</label><input name="claudeKey" autocomplete="off" placeholder="sk-ant-...">
<label>模型</label><input name="claudeModel" value="${esc(c.claudeModel)}"></fieldset>
<fieldset><legend>ChatGPT / 通用接口（OpenAI 格式）</legend>
<label>API Key（留空则不改，现在：${esc(mask(c.openaiKey))}）</label><input name="openaiKey" autocomplete="off" placeholder="sk-...">
<label>模型</label><input name="openaiModel" value="${esc(c.openaiModel)}">
<label>接口地址（ChatGPT 不用改；Kimi、通义、智谱、豆包等填各家的 OpenAI 兼容地址）</label><input name="openaiBase" value="${esc(c.openaiBase)}">
<label>名字（Siri 自我介绍用，比如 ChatGPT、Kimi）</label><input name="openaiName" value="${esc(c.openaiName)}"></fieldset>
<label>最长等待（秒，10–110）</label><input name="timeout" inputmode="numeric" value="${esc(c.timeout)}">
<label>附加提示词（可空）</label><input name="system" value="${esc(c.system)}">
<label style="display:flex;align-items:center;gap:10px;color:#222;font-size:16px"><input type="checkbox" name="webSearch" value="1" style="width:22px;height:22px" ${c.webSearch !== false ? "checked" : ""}>Siri 对话联网搜索（DeepSeek 只有 deepseek-flash 支持；Gemini 用 Google 搜索；Claude 用自带搜索；ChatGPT 只有官方接口支持）</label>
<button>保存</button></form>
<form method="POST" action="/siri-ds/test"><button style="background:#555">测试连接</button></form>
</html>`;
}
function parseForm(s) {
  const o = {};
  for (const kv of String(s || "").split("&")) {
    const i = kv.indexOf("=");
    if (i > 0) o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " "));
  }
  return o;
}
const html = (body) => ({ response: { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }, body } });

async function handleSettings(url, method, body) {
  if (/\/siri-ds\/save/.test(url) && method === "POST") {
    const f = parseForm(body), c = loadConfig();
    if (f.key && f.key.trim()) c.key = f.key.trim();
    if (f.model && f.model.trim()) c.model = f.model.trim();
    if (f.geminiKey && f.geminiKey.trim()) c.geminiKey = f.geminiKey.trim();
    if (f.geminiModel && f.geminiModel.trim()) c.geminiModel = f.geminiModel.trim().replace(/^models\//, "");
    if (f.claudeKey && f.claudeKey.trim()) c.claudeKey = f.claudeKey.trim();
    if (f.claudeModel && f.claudeModel.trim()) c.claudeModel = f.claudeModel.trim();
    if (f.openaiKey && f.openaiKey.trim()) c.openaiKey = f.openaiKey.trim();
    if (f.openaiModel && f.openaiModel.trim()) c.openaiModel = f.openaiModel.trim();
    if (f.openaiBase && /^https:\/\//i.test(f.openaiBase.trim())) c.openaiBase = f.openaiBase.trim();
    if (f.openaiName && f.openaiName.trim()) c.openaiName = f.openaiName.trim();
    if (PROVIDERS.includes(f.provider)) c.provider = f.provider;
    const t = parseInt(f.timeout, 10);
    if (t >= 10 && t <= 110) c.timeout = t;
    c.system = (f.system || "").trim();
    c.webSearch = f.webSearch === "1";
    return html(settingsPage(saveConfig(c) ? "已保存" : "保存失败"));
  }
  if (/\/siri-ds\/test/.test(url) && method === "POST") {
    const c = loadConfig();
    if (!keyOf(c)) return html(settingsPage(`还没填 ${nameOf(c)} 的密钥`));
    const t0 = Date.now();
    try {
      const r = await callModel(c, "只回复：pong", [{ role: "user", content: "ping" }]);
      return html(settingsPage(`成功（${nameOf(c)} · ${modelOf(c)}）：${r}（${Date.now() - t0} 毫秒）`));
    } catch (e) {
      return html(settingsPage(`失败：${e.message}`));
    }
  }
  return html(settingsPage(""));
}

// ---------- 主流程 ----------
async function main() {
  const req = $request;
  if (/\/siri-ds(\/|$|\?)/.test(req.url)) return handleSettings(req.url, req.method, req.body);

  let parsed = null;
  try { parsed = parseSiri(req.body, req.headers); } catch (e) {}
  if (!parsed) return {}; // 看不懂的请求原样交给千问

  const cfg = loadConfig();
  const m = /\/v1\/sessions\/([^/?#]+)\/responses/.exec(req.url);
  const sessionId = m ? m[1] : "";
  const newSessionId = sessionId || `sess_${uuid()}`;
  const firstUser = parsed.messages.filter((x) => x.role === "user").pop();
  const firstText = typeof firstUser?.content === "string" ? firstUser.content : (firstUser?.content || []).find((p) => p.type === "text")?.text || "";
  const summary = Array.from(firstText.split("\n")[0]).slice(0, 20).join("") || "对话";

  // 追问：Siri 只发最新一句，前文从本地取（1 小时内、最近 6 段对话、图片不存）
  const HIST = "SiriDS_History";
  let hist = {};
  try { hist = JSON.parse($persistentStore.read(HIST) || "{}") || {}; } catch (e) {}
  const prev = sessionId && hist[sessionId] && Date.now() - hist[sessionId].t < 3600e3 && !parsed.messages.some((x) => x.role === "assistant") ? hist[sessionId].messages : [];
  parsed.messages = [...prev, ...parsed.messages];

  let text, ok = false;
  if (!keyOf(cfg)) {
    text = `还没填 ${nameOf(cfg)} 密钥。小火箭连着时用 Safari 打开 https://oauth2-open.qianwen.com/siri-ds/ 填写。`;
  } else {
    const sys = parsed.feature === "compose" ? COMPOSE_SYS : parsed.feature === "vision" ? VISION_SYS : chatSys(cfg);
    try {
      text = await callModel(cfg, sys, parsed.messages, { web: parsed.feature === "chat" });
      ok = true;
    } catch (e) {
      text = `请求失败\n模型：${nameOf(cfg)} · ${modelOf(cfg)}\n原因：${e.message}`;
    }
  }
  if (ok && parsed.feature === "chat") {
    const sid = sessionId || newSessionId;
    const textOnly = (c) => (typeof c === "string" ? c : c.filter((p) => p.type === "text").map((p) => p.text).join("\n") || "[之前发过一张图片]");
    const msgs = [...parsed.messages, { role: "assistant", content: text }].map((x) => ({ role: x.role, content: textOnly(x.content) })).slice(-24);
    hist[sid] = { t: Date.now(), messages: msgs };
    const keep = Object.entries(hist).filter(([, v]) => Date.now() - v.t < 3600e3).sort((a, b) => a[1].t - b[1].t).slice(-6);
    $persistentStore.write(JSON.stringify(Object.fromEntries(keep)), HIST);
  }
  const body = buildSSE({
    payload: payloadFor(parsed.feature, parsed.contentKey, text, summary),
    model: parsed.feature === "vision" ? QWEN_VISION_MODEL : QWEN_CHAT_MODEL,
    sessionId: newSessionId,
    resumed: !!sessionId,
  });
  return { response: { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" }, body } };
}

main().then((r) => $done(r || {}), (e) => { console.log(`siri-deepseek 出错：${e && e.message}`); $done({}); });
