// 对比两份 harness 输出的 SSE：事件顺序、每个事件的字段结构（忽略随机 id 和时间）、最终 payload
const fs = require("fs");
const [, , a, b] = process.argv;
const parse = (f) => {
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  const body = j.response?.body || "";
  const evs = body.split("\n\n").filter(Boolean).map((blk) => {
    const t = /^event: (.*)$/m.exec(blk)[1];
    const d = JSON.parse(/^data: (.*)$/m.exec(blk)[1]);
    return { t, d };
  });
  return { j, evs };
};
const shape = (v) => Array.isArray(v) ? v.map(shape) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, shape(v[k])])) : typeof v;
const A = parse(a), B = parse(b);
console.log("events:", A.evs.length, "vs", B.evs.length);
const ta = A.evs.map((e) => e.t), tb = B.evs.map((e) => e.t);
// delta 数可能不同（分块），压缩连续 delta
const squash = (ts) => ts.filter((t, i) => !(t.endsWith("text.value.delta") && ts[i - 1] === t));
console.log("event order same:", JSON.stringify(squash(ta)) === JSON.stringify(squash(tb)));
const sa = squash(ta);
let diffs = 0;
for (const t of sa) {
  const ea = A.evs.find((e) => e.t === t), eb = B.evs.find((e) => e.t === t);
  if (!eb) { console.log("MISSING in B:", t); diffs++; continue; }
  const x = JSON.stringify(shape(ea.d)), y = JSON.stringify(shape(eb.d));
  if (x !== y) { diffs++; console.log("SHAPE DIFF", t, "\n A:", x, "\n B:", y); }
}
const last = (P) => P.evs.find((e) => e.t.endsWith("text.value.done"))?.d;
const va = last(A), vb = last(B);
const key = (d) => Object.keys(d).find((k) => k !== "type");
console.log("final value A:", va[key(va)].value);
console.log("final value B:", vb[key(vb)].value);
console.log("headers A:", JSON.stringify(A.j.response.headers), " B:", JSON.stringify(B.j.response.headers));
console.log("shape diffs:", diffs);
