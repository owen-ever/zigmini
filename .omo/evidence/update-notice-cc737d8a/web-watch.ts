// The real web page during the isolated update: every change of the update line in the settings.
import { existsSync, writeFileSync } from "node:fs"; import { join } from "node:path";
const [root, out, stop] = process.argv.slice(2) as [string, string, string];
const { chrome, sleep } = await import(join(root, ".omo/evidence/wave-starts-cabd5bf9/web/chrome.ts"));
const URL_ = "http://127.0.0.1:18640/";
while (!existsSync(stop)) { const ok = await fetch(URL_ + "api/health").then((r) => r.ok, () => false); if (ok) break; await sleep(300); }
if (existsSync(stop)) process.exit(1);
const c = await chrome(root, 1280, 900); const rows: unknown[] = [];
try {
  const { targetId } = await c.send("Target.createTarget", { url: URL_ }), { sessionId } = await c.send("Target.attachToTarget", { targetId, flatten: true });
  let last = "";
  while (!existsSync(stop)) {
    const r = await c.send("Runtime.evaluate", { returnByValue: true, expression: '(() => { const p = document.getElementById("update-progress"), v = document.getElementById("update-current"); return p ? { line: p.hidden ? null : p.textContent, version: v?.textContent } : null; })()' }, sessionId).catch((e: Error) => ({ result: { value: { error: e.message } } }));
    const now = JSON.stringify(r.result.value); if (now !== last) { last = now; rows.push({ at: new Date().toISOString(), ...r.result.value }); writeFileSync(out, JSON.stringify(rows, null, 1)); }
    await sleep(150);
  }
} finally { console.log("web-watch chrome", await c.close()); }
