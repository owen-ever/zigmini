// The real page on a test gateway: a running step, a new language, a silent update, a finished one and a reload.
import { writeFileSync } from "node:fs"; import { join } from "node:path";
const [root, dir] = process.argv.slice(2) as [string, string];
const { chrome, sleep } = await import(join(root, ".omo/evidence/wave-starts-cabd5bf9/web/chrome.ts"));
const { startInboxServer } = await import(join(root, "test/fixtures/inbox-server.ts"));
const { writeState, STALE_MS } = await import(join(root, "src/update/state.ts"));
const version = JSON.parse(await Bun.file(join(root, "package.json")).text()).version;
const server = await startInboxServer({}); const c = await chrome(root, 1280, 900); const log: string[] = []; let bad = 0;
try {
  const home = server.harness.home;
  const { targetId } = await c.send("Target.createTarget", { url: server.webUrl }), { sessionId } = await c.send("Target.attachToTarget", { targetId, flatten: true });
  const js = async (expression: string) => (await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId)).result.value;
  const line = () => js('(() => { const p = document.getElementById("update-progress"); return !p ? "?" : p.hidden ? null : p.textContent; })()');
  const until = async (name: string, ok: (l: string | null) => boolean) => { const t0 = Date.now(); let l = await line(); while (!ok(l) && Date.now() - t0 < 15000) { await sleep(100); l = await line(); } if (!ok(l)) bad++; const row = (ok(l) ? "PASS " : "FAIL ") + name + " | " + l; log.push(row); console.log(row); };
  const shot = async (name: string) => { await js('document.getElementById("update-notice-open").click()'); await sleep(600); const { data } = await c.send("Page.captureScreenshot", { format: "png" }, sessionId); writeFileSync(join(dir, name + ".png"), Buffer.from(data, "base64")); };
  const language = (l: string) => js(`fetch("/api/settings/language", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: "${l}" }) }).then((r) => r.status)`);
  const step = (id: string, at = new Date()) => ({ id, from: "3.3.2-beta", to: version, phase: "restart", at: at.toISOString(), result: null });
  await until("page is up, no update", (l) => l === null);
  console.log("language en ->", await language("en"));
  writeState(home, step("u1"));
  await until("a running step, all English", (l) => l === `Updating (3.3.2-beta → ${version}): Restarting the gateway and bridge`);
  console.log("language ko ->", await language("ko"));
  await until("the same step in the new language, no mix", (l) => l === `업데이트 중 (3.3.2-beta → ${version}): 게이트웨이와 브리지를 다시 시작하는 중`);
  await shot("web-running-ko");
  writeState(home, step("u1", new Date(Date.now() - STALE_MS)));
  await until("20 minutes without news end it", (l) => !!l && l.startsWith("업데이트가 진행 소식을 더 보내지 않아"));
  await shot("web-silent-ko");
  writeState(home, step("u1"));
  await until("it goes on: its step again", (l) => !!l && l.startsWith("업데이트 중"));
  const now = new Date().toISOString();
  writeState(home, { ...step("u1"), phase: "done", result: { ok: true, from: "3.3.2-beta", to: version, rolledBack: false, logPath: "", message: "m", omo: "ready", finishedAt: now } });
  await until("the result takes the running line away", (l) => l === null || l.startsWith("업데이트를 마쳤습니다"));
} finally { writeFileSync(join(dir, "web-qa.txt"), log.join("\n") + "\n"); console.log("web-qa chrome", await c.close()); await server.stop(); }
console.log("WEB_QA " + (bad === 0 ? "PASS" : "FAIL " + bad)); process.exit(bad === 0 ? 0 : 1);
