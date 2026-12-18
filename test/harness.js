// 用法：node harness.js <脚本路径> <场景名>
// 模拟小火箭的 $request/$httpClient/$persistentStore/$done，假 DeepSeek 固定回答
const fs = require("fs"), vm = require("vm");
const [, , script, scenario] = process.argv;

const scenarios = {
  chat: {
    url: "https://prod-yabuli.qianwen.com/v1/sessions/responses",
    headers: { "User-Agent": "Siri/1.0" },
    body: { input: [{ type: "message", message: { role: "user", content: [{ type: "input_text", text: process.env.ASK || "嘿Siri，问千问今天适合吃什么" }] } }] },
  },
  followup: {
    url: "https://prod-yabuli.qianwen.com/v1/sessions/sess_abc/responses",
    headers: { "User-Agent": "Siri/1.0" },
    body: { input: [{ type: "message", message: { role: "user", content: "那晚饭呢" } }] },
  },
  compose: {
    url: "https://prod-yabuli.qianwen.com/v1/sessions/responses",
    headers: { "User-Agent": "WritingTools/1.0" },
    body: { configuration: { response_configuration_group_id: "compose-default" }, response_format: { json_schema: { content_property: "body" } },
      input: [{ type: "message", message: { role: "user", content: "写一句请假理由" } }] },
  },
  save: { url: "https://oauth2-open.qianwen.com/siri-ds/save", headers: {}, body: null },
  page: { url: "https://oauth2-open.qianwen.com/siri-ds/", headers: {}, body: null },
  vision: {
    url: "https://prod-yabuli.qianwen.com/v1/sessions/responses",
    headers: { "User-Agent": "VisualIntelligence/1.0" },
    body: { input: [{ type: "message", message: { role: "user", content: [{ type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } }, { type: "text", text: "这是什么" }] } }] },
  },
};

const sc = scenarios[scenario];
if (process.env.SID) sc.url = sc.url.replace("sess_abc", process.env.SID);
const store = {
  SiriDS_Config: JSON.stringify({ key: "sk-test1234567890" }),
  SiriLLMSettings: JSON.stringify({ Provider: "deepseek", DeepSeek_Key: "sk-test1234567890", Key: "sk-test1234567890", LogLevel: "OFF" }),
};
if (process.env.CFG) store.SiriDS_Config = JSON.stringify({ ...JSON.parse(store.SiriDS_Config), ...JSON.parse(process.env.CFG) });
const SF = process.env.STORE_FILE; if (SF && fs.existsSync(SF)) Object.assign(store, JSON.parse(fs.readFileSync(SF, "utf8")));
const calls = [];
const fakeAnswer = scenario === "compose" ? "家里有事，请假一天。\n@@@\n更正式一点\n更简短\n加上日期" : "清淡点，来碗番茄鸡蛋面。";
const ctx = {
  console: { log: () => {} },
  $environment: { "shadowrocket-version": "2.2.93" },
  $script: { startTime: Date.now() / 1000 },
  $argument: "",
  $request: { url: sc.url, method: sc.url.endsWith("/siri-ds/") ? "GET" : "POST", headers: { "Content-Type": "application/json", ...sc.headers }, body: sc.body === null ? (process.env.FORM || "") : JSON.stringify(sc.body) },
  $persistentStore: { read: (k) => store[k] ?? null, write: (v, k) => ((store[k] = v), true) },
  $notification: { post: () => {} },
  $httpClient: {
    post: (opt, cb) => {
      if (/generativelanguage/.test(opt.url)) {
        calls.push({ url: opt.url, body: JSON.parse(opt.body), headers: opt.headers });
        if (process.env.REAL_GEMINI) {
          const h = { ...opt.headers, "x-goog-api-key": process.env.REAL_GEMINI };
          fetch(opt.url, { method: sc.url.endsWith("/siri-ds/") ? "GET" : "POST", headers: h, body: opt.body }).then(async (r) => cb(null, { status: r.status }, await r.text()), (e) => cb(String(e)));
        } else setTimeout(() => cb(null, { status: 200 }, JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "思考中", thought: true }, { text: fakeAnswer }] }, finishReason: "STOP" }] })), 5);
        return;
      }
      if (/api\.anthropic\.com/.test(opt.url)) {
        calls.push({ url: opt.url, body: JSON.parse(opt.body), headers: opt.headers });
        const n = calls.filter((c) => /anthropic/.test(c.url)).length;
        // 第一轮模拟联网时的 pause_turn，第二轮给答案（检查脚本会接着问）
        const paused = process.env.MOCK_PAUSE && n === 1;
        setTimeout(() => cb(null, { status: 200 }, JSON.stringify(paused
          ? { type: "message", role: "assistant", content: [{ type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "x" } }], stop_reason: "pause_turn" }
          : { type: "message", role: "assistant", content: [{ type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "x" } }, { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] }, { type: "text", text: fakeAnswer }], stop_reason: "end_turn" })), 5);
        return;
      }
      if (/\/responses$/.test(opt.url)) {
        calls.push({ url: opt.url, body: JSON.parse(opt.body), headers: opt.headers });
        setTimeout(() => cb(null, { status: 200 }, JSON.stringify({ status: "completed", output: [{ type: "web_search_call", status: "completed" }, { type: "message", role: "assistant", content: [{ type: "output_text", text: fakeAnswer, annotations: [] }] }] })), 5);
        return;
      }
      if (process.env.REAL_KEY) {
        calls.push({ url: opt.url, body: JSON.parse(opt.body) });
        const h = { ...opt.headers, Authorization: `Bearer ${process.env.REAL_KEY}` };
        fetch(opt.url, { method: sc.url.endsWith("/siri-ds/") ? "GET" : "POST", headers: h, body: opt.body }).then(async (r) => cb(null, { status: r.status }, await r.text()), (e) => cb(String(e)));
        return;
      }
      calls.push({ url: opt.url, body: JSON.parse(opt.body) });
      setTimeout(() => cb(null, { status: 200, statusCode: 200, headers: {} },
        JSON.stringify({ choices: [{ message: { role: "assistant", content: fakeAnswer } }], usage: {} })), 5);
    },
    get: (opt, cb) => cb("no get in test"),
  },
  $done: (r) => {
    const out = { request_to_deepseek: calls.map((c) => (c.body.contents ? { url: c.url, tools: c.body.tools, system: c.body.systemInstruction.parts[0].text.slice(0, 60), contents: c.body.contents } : { url: c.url, model: c.body.model, tools: c.body.tools, extra: { effort: c.body.output_config, fallbacks: c.body.fallbacks, reasoning: c.body.reasoning || c.body.reasoning_effort, max_tokens: c.body.max_tokens, thinking: c.body.thinking, beta: c.headers?.["anthropic-beta"] }, system: String(c.body.system || c.body.instructions || "").slice(0, 60), messages: (c.body.messages || c.body.input).map((m) => ({ role: m.role, content: typeof m.content === "string" ? m.content.slice(0, 80) : m.content })) })), response: r?.response ? { status: r.response.status, headers: r.response.headers, body: r.response.body } : r };
    if (SF) fs.writeFileSync(SF, JSON.stringify(store));
    process.stdout.write(JSON.stringify(out, null, 1));
    process.exit(0);
  },
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(script, "utf8"), ctx);
setTimeout(() => { console.error("TIMEOUT"); process.exit(1); }, (process.env.REAL_KEY || process.env.REAL_GEMINI) ? 120000 : 5000);
