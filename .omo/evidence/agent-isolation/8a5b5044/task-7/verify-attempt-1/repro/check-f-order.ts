
import { applyPatch } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/src/engine/apply-patch.ts";
import { readFileSync } from "node:fs"; import { createHash } from "node:crypto";
const P = "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/host/omo-check/patches/"; const E1 = process.argv[2];
const sha = (t) => createHash("sha256").update(t).digest("hex");
function run(order) {
  const state = new Map();
  const read = (p) => state.get(p) ?? readFileSync(E1 + "/" + p, "utf8");
  try { for (const n of order) for (const [p, t] of applyPatch(readFileSync(P + "omo-5.1.51-agent-isolation-" + n + ".patch", "utf8"), read)) state.set(p, t); }
  catch (e) { return { order: order.join(","), error: String(e.message).slice(0, 120) }; }
  return { order: order.join(","), files: Object.fromEntries([...state].filter(([p]) => /agent-session.js$|dispatch.js$/.test(p)).map(([p, t]) => [p.split("/").slice(-1)[0], sha(t).slice(0, 12)])) };
}
for (const o of [["t02","t03","t05"],["t02","t03","t05","t07"],["t07"],["t07","t02","t03","t05"],["t02","t07","t03","t05"]]) console.log(JSON.stringify(run(o)));
