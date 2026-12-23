
async function start(env: Record<string, string> = {}) {
  const proc = Bun.spawn(["bun", import.meta.dir + "/server3.ts"], { env: { PATH: process.env.PATH!, HOME: process.env.HOME!, ...env }, stdout: "pipe", stderr: "ignore" });
  const lines: any[] = []; const waiters = new Set<() => void>();
  (async () => { let buf = ""; const dec = new TextDecoder();
    for await (const c of proc.stdout) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf("\n")) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } for (const w of [...waiters]) w(); } })();
  const l = await new Promise<any>((res) => { const w = () => { const h = lines.find((x) => x.ev === "listening"); if (h) { waiters.delete(w); res(h); } }; waiters.add(w); w(); });
  return { port: l.port as number, base: `http://127.0.0.1:${l.port}`, lines, stop: async () => { proc.kill("SIGTERM"); await proc.exited; } };
}
async function go(url: string, init: RequestInit = {}) { const t = performance.now();
  try { const r = await fetch(url, { signal: AbortSignal.timeout(30_000), ...init }); await r.text(); return { result: String(r.status), ms: Math.round(performance.now() - t) }; }
  catch (e: any) { return { result: String(e.code ?? e.name), ms: Math.round(performance.now() - t) }; } }
const tally = (xs: { result: string }[]) => xs.reduce((m, x) => { m[x.result] = (m[x.result] ?? 0) + 1; return m; }, {} as Record<string, number>);
const probe = async (port: number) => { const closed = Promise.withResolvers<number>(); const t = performance.now();
  await Bun.connect({ hostname: "127.0.0.1", port, socket: { data() {}, close() { closed.resolve(performance.now()); }, open(k) { k.write("GET /?key=probe HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"); } } });
  const at = await Promise.race([closed.promise, Bun.sleep(16_000).then(() => 0)]); return { at, afterMs: at ? Math.round(at - t) : null }; };
const [mode, a, b] = process.argv.slice(2);
if (mode === "race") { // a = method:keepalive, b = offset from the closing tick in ms
  const [method, ka] = a!.split(":"); const keep = ka === "reused"; const offset = Number(b); const s = await start({ IDLE: "1" }); const all: any[] = [];
  const init = (m: string): RequestInit => ({ method: m, ...(m === "POST" ? { body: "{}", headers: { "content-type": "application/json" } } : {}), ...(keep ? {} : { keepalive: false }) });
  for (let round = 0; round < 5; round++) { const { at } = await probe(s.port);
    await Promise.all(Array.from({ length: 50 }, () => go(s.base + "/?key=w&after=100", init("GET"))));
    const aim = at + 4000 + offset; await Bun.sleep(Math.max(0, aim - performance.now() - 30)); const batch: Promise<any>[] = [];
    for (let i = 0; i < 50; i++) { const t = aim - 5 + i * 0.7; while (performance.now() < t); batch.push(go(s.base + "/?key=r" + round + "_" + i, init(method!))); } all.push(...await Promise.all(batch)); }
  await Bun.sleep(100); const seen = new Set(s.lines.map((l) => l.key)); let never = 0; for (let r = 0; r < 5; r++) for (let i = 0; i < 50; i++) if (!seen.has("r" + r + "_" + i)) never++;
  console.log(JSON.stringify({ mode, method, connection: keep ? "reused" : "new", offsetMs: offset, sent: 250, results: tally(all), neverArrived: never })); await s.stop();
} else if (mode === "default10") { // the production setting: no idleTimeout option
  const s = await start(); const all: any[] = []; const gaps: any[] = [];
  for (let round = 0; round < 2; round++) { const { at, afterMs } = await probe(s.port); gaps.push(afterMs);
    await Promise.all(Array.from({ length: 50 }, () => go(s.base + "/?key=w&after=100"))); const aim = at + Number(a); await Bun.sleep(Math.max(0, aim - performance.now() - 30)); const batch: Promise<any>[] = [];
    for (let i = 0; i < 50; i++) { const t = aim - 5 + i * 0.7; while (performance.now() < t); batch.push(go(s.base + "/?key=d" + round + "_" + i, { method: "POST", body: "{}", ...(b === "new" ? { keepalive: false } : {}) })); } all.push(...await Promise.all(batch)); }
  console.log(JSON.stringify({ mode, idleCloseAfterMs: gaps, aimMs: Number(a), connection: b ?? "reused", neverArrived: Array.from({ length: 2 }, (_, r) => Array.from({ length: 50 }, (_, i) => "d" + r + "_" + i)).flat().filter((k) => !s.lines.some((l) => l.key === k)).length, sent: all.length, results: tally(all) })); await s.stop();
} else if (mode === "fix") { // srv.timeout(req, 0) while a request is handled: does the slow GET pass, and is an idle connection still closed?
  const s = await start({ FIX: "perRequest" }); const [slow, idle] = await Promise.all([go(s.base + "/?key=slow&after=16000", { keepalive: false }), probe(s.port)]);
  console.log(JSON.stringify({ mode, fix: "srv.timeout(req, 0)", slowGet16s: slow, idleConnectionClosedAfterMs: idle.afterMs })); await s.stop();
}
