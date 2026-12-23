
const env0 = { PATH: process.env.PATH!, HOME: process.env.HOME! };
async function start(env: Record<string, string> = {}, stderr: any = "ignore") {
  const proc = Bun.spawn(["bun", import.meta.dir + "/server2.ts"], { env: { ...env0, ...env }, stdout: "pipe", stderr });
  const lines: any[] = []; const waiters = new Set<() => void>();
  (async () => { let buf = ""; const dec = new TextDecoder();
    for await (const c of proc.stdout) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf("\n")) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } for (const w of [...waiters]) w(); } })();
  const until = (p: (l: any) => boolean) => new Promise<any>((res) => { const w = () => { const h = lines.find(p); if (h) { waiters.delete(w); res(h); } }; waiters.add(w); w(); });
  const l = await until((x) => x.ev === "listening");
  return { port: l.port as number, base: `http://127.0.0.1:${l.port}`, proc, lines, until, stop: async () => { proc.kill("SIGTERM"); await proc.exited; } };
}
async function go(url: string, init: RequestInit = {}) { const t = performance.now();
  try { const r = await fetch(url, { signal: AbortSignal.timeout(40_000), ...init }); await r.text(); return { result: String(r.status), ms: Math.round(performance.now() - t) }; }
  catch (e: any) { return { result: String(e.code ?? e.name), ms: Math.round(performance.now() - t) }; } }
const out = (o: any) => console.log(JSON.stringify(o));
const post = (extra: RequestInit = {}): RequestInit => ({ method: "POST", body: JSON.stringify({ a: 1 }), headers: { "content-type": "application/json" }, ...extra });
const tally = (xs: { result: string }[]) => xs.reduce((m, x) => { m[x.result] = (m[x.result] ?? 0) + 1; return m; }, {} as Record<string, number>);
const mode = process.argv[2];
if (mode === "postlong") {
  const s = await start();
  await Promise.all([["GET", 14000], ["POST", 14000], ["POST", 20000], ["POST", 35000]].map(async ([m, w]) => out({ mode, method: m, handlerMs: w, ...(await go(s.base + "/?key=" + m + w + "&after=" + w, m === "POST" ? post({ keepalive: false }) : { keepalive: false })) })));
  await s.stop();
} else if (mode === "raw") { // the server closes a reused connection exactly when the next request arrives on it
  for (const m of ["GET", "POST"]) { let arrivals = 0, conns = 0;
    const srv = Bun.listen<{ n: number }>({ hostname: "127.0.0.1", port: 0, socket: { open(k) { k.data = { n: 0 }; conns++; },
      data(k) { k.data.n++; if (k.data.n === 1 && conns === 1) k.write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok"); else { arrivals++; if (conns === 1) k.end(); else k.write("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok"); } } } });
    const u = `http://127.0.0.1:${srv.port}/`; await go(u); await Bun.sleep(50); const r = await go(u, m === "POST" ? post() : {});
    out({ mode, method: m, ...r, arrivalsOfSecondRequest: arrivals, connections: conns }); srv.stop(true); }
} else if (mode === "stall") { // idle pooled connections, then the server's loop blocks, and POSTs are sent during the block
  const variants = [{ label: "default idle, reused", env: {}, keep: true }, { label: "idleTimeout 0, reused", env: { IDLE: "0" }, keep: true }, { label: "default idle, new connection", env: {}, keep: false }];
  await Promise.all(variants.flatMap((v) => [4500, 6500, 8500, 10500].map(async (idleFor) => {
    const s = await start(v.env as any); const N = 30;
    await Promise.all(Array.from({ length: N }, (_, i) => go(s.base + "/?key=w" + i + "&after=300", v.keep ? {} : { keepalive: false })));
    await Bun.sleep(idleFor);
    const blocker = go(s.base + "/?key=blocker&block=5000", { keepalive: false }); await s.until((l) => l.key === "blocker" && l.ev === "body");
    await Bun.sleep(500);
    const rs = await Promise.all(Array.from({ length: N }, async (_, i) => { await Bun.sleep(i * 100); return go(s.base + "/?key=p" + i, post(v.keep ? {} : { keepalive: false })); }));
    await blocker; await Bun.sleep(200);
    const arrived = Array.from({ length: N }, (_, i) => s.lines.filter((l) => l.key === "p" + i && l.ev === "in").length);
    out({ mode, variant: v.label, idleForMs: idleFor, posts: tally(rs), neverArrived: arrived.filter((n) => n === 0).length, arrivedTwice: arrived.filter((n) => n > 1).length });
    await s.stop(); })));
} else if (mode === "race") { // no block: POSTs aimed at the very tick that closes idle connections
  for (const keep of [true, false]) { const all: any[] = []; let lost = 0;
    const s = await start({ IDLE: "1" });
    for (let round = 0; round < 5; round++) {
      const closed = Promise.withResolvers<number>();
      const probe = await Bun.connect({ hostname: "127.0.0.1", port: s.port, socket: { data() {}, close() { closed.resolve(performance.now()); }, open(k) { k.write("GET /?key=probe HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"); } } });
      const tick = await closed.promise; void probe;
      await Promise.all(Array.from({ length: 50 }, (_, i) => go(s.base + "/?key=w&after=100", keep ? {} : { keepalive: false })));
      const next = tick + 4000; await Bun.sleep(Math.max(0, next - performance.now() - 30));
      const batch: Promise<any>[] = []; for (let i = 0; i < 50; i++) { const at = next - 5 + i * 0.25; while (performance.now() < at); batch.push(go(s.base + "/?key=r" + round + "_" + i + keep, post(keep ? {} : { keepalive: false }))); }
      all.push(...await Promise.all(batch)); }
    await Bun.sleep(100); const seen = new Set(s.lines.filter((l) => l.ev === "in").map((l) => l.key));
    for (let r = 0; r < 5; r++) for (let i = 0; i < 50; i++) if (!seen.has("r" + r + "_" + i + keep)) lost++;
    out({ mode, reused: keep, posts: tally(all), neverArrived: lost }); await s.stop(); }
} else if (mode === "warn") { // when does the Bun warning reach a log file
  const f = import.meta.dir + "/warn.log"; await Bun.write(f, ""); const s = await start({}, Bun.file(f)); const has = async () => (await Bun.file(f).text()).includes("timed out a request");
  const r = await go(s.base + "/?key=x&after=14000", { keepalive: false }); const atCut = await has(); await Bun.sleep(8000); const later = await has();
  const r2 = await go(s.base + "/?key=y&after=14000", { keepalive: false }); const second = await has(); await s.stop(); out({ mode, first: r, warningAtCut: atCut, warning8sLater: later, second: r2, afterSecondCut: second, afterExit: await has(), count: (await Bun.file(f).text()).split("timed out a request").length - 1 });
}
