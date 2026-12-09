
import { buildEngineClone, CANDIDATE_MANIFEST, BASELINE_MANIFEST } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/test/fixtures/agent-tool-engine.ts";
import { applyPatch } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/src/engine/apply-patch.ts";
import { readFileSync, mkdirSync } from "node:fs"; import { createHash } from "node:crypto";
const [scratch] = process.argv.slice(2); const H = process.env.HOME; const red = (s) => s.replaceAll(H, "~");
const E1 = process.env.AGENT_TOOL_ENGINE_SOURCE; const sha = (t) => createHash("sha256").update(t).digest("hex");
const cand = JSON.parse(readFileSync(CANDIDATE_MANIFEST, "utf8")); const base = JSON.parse(readFileSync(BASELINE_MANIFEST, "utf8"));
const temp = scratch + "/fclone"; mkdirSync(temp);
let clone = null, cloneErr = null, verified = 0;
try { clone = buildEngineClone(temp); for (const f of cand.files) { if (sha(readFileSync(clone + "/" + f.path)) === f.patchedSha256) verified++; } } catch (e) { cloneErr = String(e.message); }
const P = "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/host/omo-check/patches/";
function run(order) {
  const state = new Map(); const root = E1 + "/" + cand.patchRoot;
  const read = (p) => state.get(p) ?? readFileSync(root + "/" + p, "utf8");
  try { for (const n of order) for (const [p, t] of applyPatch(readFileSync(P + "omo-5.1.51-agent-isolation-" + n + ".patch", "utf8"), read)) state.set(p, t); }
  catch (e) { return { order: order.join(","), error: String(e.message).slice(0, 80) }; }
  const exp = Object.fromEntries(cand.files.map((f) => [f.path.slice(cand.patchRoot.length + 1), f.patchedSha256]));
  const mismatch = [...state].filter(([p, t]) => exp[p] !== undefined && exp[p] !== sha(t)).map(([p]) => p.split("/").at(-1));
  return { order: order.join(","), files: state.size, mismatchVsCandidate: mismatch };
}
console.log(red(JSON.stringify({ candidatePatches: cand.patches, candidateFiles: cand.files.length, baselineRevision: base.revision, baselinePatches: base.patches.length, cloneErr, verifiedPatched: verified,
  orders: [["t02","t03","t05","t07"], ["t02","t03","t05"], ["t07"], ["t07","t02","t03","t05"], ["t02","t07","t03","t05"]].map(run) }, null, 1)));
