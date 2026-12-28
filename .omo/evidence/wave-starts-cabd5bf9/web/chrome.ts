// Work cabd5bf9: the Chrome helper of work 818c5518, with the folder of the pages as an argument.
// Starts an own hidden headless Chrome (see measure.ts for why it goes through "open") and speaks CDP with it.
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function chrome(ROOT: string, width: number, height: number, flags: string[] = [], app = "/Applications/Google Chrome.app") {
  const profile = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "wave-chrome-"));
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { const f = Bun.file(join(ROOT, decodeURIComponent(new URL(r.url).pathname))); return (await f.exists()) ? new Response(f) : new Response(null, { status: 404 }); } });
  Bun.spawnSync(["open", "-g", "-j", "-n", "-a", app, "--args", "--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--window-size=" + width + "," + height, ...flags, "about:blank"]);
  const close = async () => { Bun.spawnSync(["pkill", "-9", "-f", "user-data-dir=" + profile]); for (let i = 0; i < 50 && Bun.spawnSync(["pgrep", "-f", "user-data-dir=" + profile]).stdout.length; i++) await sleep(100); const left = Bun.spawnSync(["pgrep", "-f", "user-data-dir=" + profile]).stdout.toString().trim(); server.stop(true); rmSync(profile, { recursive: true, force: true }); return left ? "LEFT " + left : "LEFT 0"; };
  let url = ""; const born = Date.now();
  while (!url) { if (Date.now() - born > 20000) { await close(); throw new Error("chrome did not start"); } const f = Bun.file(join(profile, "DevToolsActivePort")); if (await f.exists()) { const [p, q] = (await f.text()).trim().split("\n"); if (p && q) url = "ws://127.0.0.1:" + p + q; } if (!url) await sleep(100); }
  const ws = new WebSocket(url); await new Promise((ok, no) => { ws.onopen = ok as any; ws.onerror = no as any; });
  let id = 0; const wait = new Map<number, (m: any) => void>(); ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } };
  const send = (method: string, params: any = {}, sessionId?: string) => new Promise<any>((ok, no) => { const n = ++id; wait.set(n, (m) => (m.error ? no(new Error(method + ": " + m.error.message)) : ok(m.result))); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  const open = async (path: string, dpr: number) => {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" }), { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const S = (m: string, p: any = {}) => send(m, p, sessionId); await S("Page.enable"); await S("Runtime.enable");
    await S("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: false });
    await S("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-reduced-transparency", value: "no-preference" }] });
    await S("Page.navigate", { url: "http://127.0.0.1:" + server.port + "/" + path });
    const js = async (expression: string) => { const r = await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    const t0 = Date.now(); while (!(await js('document.documentElement?.dataset.ready === "1"'))) { if (Date.now() - t0 > 20000) throw new Error("page not ready " + path); await sleep(100); }
    return { S, js, shut: () => send("Target.closeTarget", { targetId }) };
  };
  return { open, close, send };
}
