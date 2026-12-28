// Work cabd5bf9: the measuring tool of work 818c5518, with the folder of the pages as its third argument.
// Measures only the processes of the headless Chrome it starts itself. Usage: bun measure.ts <plan.json> <out.json> <pages folder>
// plan: { dpr, width, height, warm, sample, rounds, trace, conditions: [{ name, page, query }] }
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { cpus, loadavg } from "node:os";
const busy = () => cpus().reduce((s, c) => ({ idle: s.idle + c.times.idle, all: s.all + c.times.user + c.times.sys + c.times.idle + c.times.nice + c.times.irq }), { idle: 0, all: 0 });
import { dlopen, FFIType, ptr } from "bun:ffi";
// proc_pid_rusage (RUSAGE_INFO_V6): instructions, cycles and CPU energy of one process. Instructions hardly move with the clock speed, CPU time does.
const sys = dlopen("libSystem.B.dylib", { proc_pid_rusage: { args: [FFIType.i32, FFIType.i32, FFIType.ptr], returns: FFIType.i32 } });
function rusage(pids: Iterable<number>) { let ins = 0, cyc = 0, nj = 0, ptime = 0, time = 0; for (const p of pids) { const b = new BigUint64Array(80); if (sys.symbols.proc_pid_rusage(p, 6, ptr(b)) !== 0) continue; const at = (byte: number) => Number(b[byte / 8]); ins += at(248); cyc += at(256); nj += at(336); time += at(16) + at(24); ptime += at(304) + at(312); } return { ins, cyc, nj, time, ptime }; }
const [planPath, outPath, pages] = process.argv.slice(2);
const plan = await Bun.file(planPath).json();
const ROOT = pages;
const profile = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "wave-chrome-"));
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (r) => { const f = Bun.file(join(ROOT, decodeURIComponent(new URL(r.url).pathname))); return (await f.exists()) ? new Response(f) : new Response(null, { status: 404 }); } });
// Started through LaunchServices (open -g -j: hidden, never in front): a process started from this shell inherits a launchd job whose timers macOS delays by about 130 ms, so the page would draw only 12 times a second.
const APP = plan.app ?? "/Applications/Google Chrome.app";
const args = ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--window-size=" + plan.width + "," + plan.height, ...(plan.flags ?? []), "about:blank"];
Bun.spawnSync(["open", "-g", "-j", "-n", "-a", APP, "--args", ...args]);
const alive = () => Bun.spawnSync(["pgrep", "-f", "user-data-dir=" + profile]).stdout.toString().trim().split("\n").filter(Boolean);
const stop = () => { Bun.spawnSync(["pkill", "-9", "-f", "user-data-dir=" + profile]); };
process.on("SIGTERM", () => { stop(); process.exit(143); }); process.on("SIGINT", () => { stop(); process.exit(130); });
let ws: WebSocket, id = 0; const wait = new Map<number, (v: any) => void>(), listeners: ((m: any) => void)[] = [];
const send = (method: string, params: any = {}, sessionId?: string) => new Promise<any>((ok, no) => { const n = ++id; wait.set(n, (m) => m.error ? no(new Error(method + ": " + m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sh = async (cmd: string[]) => await new Response(Bun.spawn(cmd, { env: process.env, stdin: "ignore", stdout: "pipe", stderr: "ignore" }).stdout).text();
/** GPU nanoseconds per process, as the macOS graphics driver counts them. */
async function gpuTime(pids: Set<number>) {
  const text = await sh(["ioreg", "-r", "-c", "AGXDeviceUserClient", "-d", "1", "-w", "0"]); const sum: Record<number, number> = {};
  for (const block of text.split("+-o ")) { const pid = Number(block.match(/"IOUserClientCreator" = "pid (\d+)/)?.[1]); if (!pids.has(pid)) continue; for (const m of block.matchAll(/"accumulatedGPUTime"=(\d+)/g)) sum[pid] = (sum[pid] ?? 0) + Number(m[1]); }
  return sum;
}
const procs = async () => { const { processInfo } = await send("SystemInfo.getProcessInfo"); return new Map<number, { type: string; cpu: number }>(processInfo.map((p: any) => [p.id, { type: p.type, cpu: p.cpuTime }])); };
async function footprint(pids: number[]) { const out: Record<number, number> = {}; for (const p of pids) { const t = await sh(["footprint", "-p", String(p)]); const m = t.match(/Footprint:\s+([\d.]+)\s*(KB|MB|GB)/); if (m) out[p] = Number(m[1]) * ({ KB: 1 / 1024, MB: 1, GB: 1024 } as any)[m[2]]; } return out; }
const results: any[] = []; let meta: any = {};
try {
  let url = ""; const born = Date.now();
  while (!url) { if (Date.now() - born > 20000) throw new Error("chrome did not start"); const f = Bun.file(join(profile, "DevToolsActivePort")); if (await f.exists()) { const [port, path] = (await f.text()).trim().split("\n"); if (port && path) url = "ws://127.0.0.1:" + port + path; } if (!url) await sleep(100); }
  ws = new WebSocket(url); await new Promise((ok, no) => { ws.onopen = ok as any; ws.onerror = no as any; });
  ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } else for (const l of listeners) l(m); };
  const info = await send("SystemInfo.getInfo"), version = await send("Browser.getVersion");
  meta = { browser: version.product, gpu: info.gpu.devices?.[0]?.deviceString || info.gpu.auxAttributes?.glRenderer, features: info.gpu.featureStatus, startedAt: new Date().toISOString(), load: (await sh(["sysctl", "-n", "vm.loadavg"])).trim(), plan: { ...plan, chrome: undefined } };
  const first = plan.conditions as any[];
  for (let round = 0; round < plan.rounds; round++) for (const c of (plan.orders[round] as string[]).map((n) => first.find((x) => x.name === n))) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const S = (m: string, p: any = {}) => send(m, p, sessionId);
    await S("Page.enable"); await S("Runtime.enable");
    await S("Emulation.setDeviceMetricsOverride", { width: plan.width, height: plan.height, deviceScaleFactor: c.dpr ?? plan.dpr, mobile: false });
    await S("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }, { name: "prefers-reduced-transparency", value: "no-preference" }] });
    const errors: string[] = []; const onErr = (m: any) => { if (m.sessionId === sessionId && m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); }; listeners.push(onErr);
    await S("Page.navigate", { url: "http://127.0.0.1:" + server.port + "/" + (c.page ?? "lab.html") + "?" + c.query });
    const evalJs = async (expression: string) => (await S("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.value;
    const t0 = Date.now(); while (!(await evalJs('document.documentElement?.dataset.ready === "1"')) ) { if (Date.now() - t0 > 20000) throw new Error("page not ready: " + c.name + " " + errors.join("|")); await sleep(100); }
    await sleep(plan.warm * 1000);
    const a = await procs(), ga = await gpuTime(new Set(a.keys())), ra = rusage(a.keys()), ba = busy(), ta = performance.now();
    await sleep(plan.sample * 1000);
    const rb = rusage(a.keys()), trb = performance.now(), bb = busy(), b = await procs(), tb = performance.now(), gb = await gpuTime(new Set(b.keys())), tgb = performance.now();
    const secs = (tb - ta) / 1000, cpu: Record<string, number> = {}; let total = 0;
    for (const [pid, p] of b) { const d = Math.max(0, p.cpu - (a.get(pid)?.cpu ?? p.cpu)); const k = p.type; cpu[k] = (cpu[k] ?? 0) + (d / secs) * 100; total += (d / secs) * 100; }
    let gpu = 0; for (const [pid, ns] of Object.entries(gb)) gpu += ns - (ga[Number(pid)] ?? ns);
    const state = await evalJs('({ hidden: document.hidden, buttons: document.querySelectorAll(".send-modes.open .send-mode").length, running: document.getAnimations().filter((x) => x.playState === "running").length, reduce: matchMedia("(prefers-reduced-motion: reduce)").matches, dpr: devicePixelRatio, lab: { late: window.LAB_STATE ?? null, swells: window.SWELLS ?? 0, paints: window.PAINTS ?? 0 } })');
    const raf = plan.raf === false ? null : await evalJs('new Promise((ok) => { let n = 0; const t = performance.now(); const f = () => { n++; performance.now() - t < 1500 ? requestAnimationFrame(f) : ok(+(n / ((performance.now() - t) / 1000)).toFixed(1)); }; requestAnimationFrame(f); })');
    const row: any = { name: c.name, round, rafPerSec: raf, macBusyPct: +(100 * (1 - (bb.idle - ba.idle) / (bb.all - ba.all))).toFixed(0), load1: +loadavg()[0]!.toFixed(1), cpuTotal: +total.toFixed(1), cpu: Object.fromEntries(Object.entries(cpu).map(([k, v]) => [k, +v.toFixed(1)])), minstrPerSec: +((rb.ins - ra.ins) / 1e6 / ((trb - ta) / 1000)).toFixed(1), cpuMilliwatt: +((rb.nj - ra.nj) / 1e6 / ((trb - ta) / 1000)).toFixed(1), fastCoreShare: +((rb.ptime - ra.ptime) / Math.max(1, rb.time - ra.time)).toFixed(2), gpuBusyPct: +((gpu / 1e6 / (tgb - ta)) * 100).toFixed(2), state, errors };
    if (plan.memory) { const kinds = new Map([...b].map(([p, v]) => [p, v.type])); const f = await footprint([...kinds].filter(([, t]) => t === "GPU" || t === "renderer").map(([p]) => p)); const m: any = {}; for (const [p, v] of Object.entries(f)) { const k = kinds.get(Number(p))!; m[k] = +((m[k] ?? 0) + v).toFixed(1); } row.footprintMB = m; }
    if (plan.trace) {
      const hist: Record<string, { n: number; ms: number }> = {}; let done: () => void; const finished = new Promise<void>((r) => (done = r));
      const on = (m: any) => { if (m.method === "Tracing.dataCollected") for (const e of m.params.value) { if (e.ph !== "X" && e.ph !== "B" && e.ph !== "I" && e.ph !== "n") continue; const h = (hist[e.name] ??= { n: 0, ms: 0 }); h.n++; h.ms += (e.dur ?? 0) / 1000; } if (m.method === "Tracing.tracingComplete") done(); };
      listeners.push(on); await send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "cc", "viz", "gpu", "blink", "disabled-by-default-devtools.timeline", "disabled-by-default-viz.quads"] } });
      await sleep(plan.trace * 1000); await send("Tracing.end"); await finished; listeners.splice(listeners.indexOf(on), 1);
      row.trace = Object.fromEntries(Object.entries(hist).map(([k, v]) => [k, { perSec: +(v.n / plan.trace).toFixed(1), msPerSec: +(v.ms / plan.trace).toFixed(2) }]).filter(([, v]: any) => v.perSec >= 0.5).sort((x: any, y: any) => y[1].msPerSec - x[1].msPerSec).slice(0, 160));
    }
    if (plan.shots && round === 0) { const { data } = await S("Page.captureScreenshot", { format: "png" }); await Bun.write(join(plan.shots, c.name + ".png"), Buffer.from(data, "base64")); }
    results.push(row); console.log("ROW " + JSON.stringify({ name: row.name, round, cpu: row.cpuTotal, by: row.cpu, mi: row.minstrPerSec, mw: row.cpuMilliwatt, p: row.fastCoreShare, mac: row.macBusyPct, gpu: row.gpuBusyPct, raf, mem: row.footprintMB, run: state?.running, hidden: state?.hidden, err: errors.length, frames: row.trace?.["DirectRenderer::DrawFrame"]?.perSec, passes: row.trace?.["SkiaOutputSurfaceImplOnGpu::FinishPaintRenderPass"]?.perSec, paint: row.trace?.Paint?.perSec ?? 0, raster: row.trace?.RasterTask?.perSec ?? 0, late: state?.lab })); if (errors.length) throw new Error(c.name + ": " + errors[0]);
    listeners.splice(listeners.indexOf(onErr), 1); await send("Target.closeTarget", { targetId });
    await Bun.write(outPath, JSON.stringify({ meta, results }, null, 1));
  }
  meta.loadEnd = (await sh(["sysctl", "-n", "vm.loadavg"])).trim(); await Bun.write(outPath, JSON.stringify({ meta, results }, null, 1));
  console.log("DONE " + results.length);
} catch (e) { console.log("FAILED " + (e as Error).message); process.exitCode = 1; }
finally { stop(); for (let i = 0; i < 50 && alive().length; i++) await sleep(100); console.log("LEFT " + alive().length); server.stop(true); rmSync(profile, { recursive: true, force: true }); process.exit(); }
