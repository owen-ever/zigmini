
async function start(env: Record<string, string> = {}) {
  const proc = Bun.spawn(["bun", import.meta.dir + "/server2.ts"], { env: { PATH: process.env.PATH!, HOME: process.env.HOME!, ...env }, stdout: "pipe", stderr: "pipe" });
  const lines: any[] = []; const waiters = new Set<() => void>(); let err = "";
  (async () => { for await (const c of proc.stderr) err += new TextDecoder().decode(c); })();
  (async () => { let buf = ""; const dec = new TextDecoder();
    for await (const c of proc.stdout) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf("\n")) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } for (const w of [...waiters]) w(); } })();
  const until = (p: (l: any) => boolean) => new Promise<any>((res) => { const w = () => { const h = lines.find(p); if (h) { waiters.delete(w); res(h); } }; waiters.add(w); w(); });
  const l = await until((x) => x.ev === "listening");
  return { base: `http://127.0.0.1:${l.port}`, proc, lines, until, err: () => err.trim(), stop: async () => { proc.kill("SIGTERM"); await proc.exited; } };
}
async function go(url: string, init: RequestInit = {}) { const t = performance.now();
  try { const r = await fetch(url, { signal: AbortSignal.timeout(30_000), ...init }); await r.text(); return { result: r.status, ms: Math.round(performance.now() - t) }; }
  catch (e: any) { return { result: e.code ?? e.name, ms: Math.round(performance.now() - t) }; } }
const out = (o: any) => console.log(JSON.stringify(o));
const count = (s: any, key: string, ev: string) => s.lines.filter((l: any) => l.key === key && l.ev === ev).length;
const post = { method: "POST", body: JSON.stringify({ a: 1 }), headers: { "content-type": "application/json" } };
const mode = process.argv[2];
if (mode === "dup") { // does Bun's client resend a request whose reused connection the server closed at the idle timeout?
  await Promise.all([["GET", false], ["GET", true], ["POST", false], ["POST", true]].map(async ([method, warm]) => {
    const s = await start(); if (warm) await go(s.base + "/?key=warm");
    const r = await go(s.base + "/?key=slow&after=13000", method === "POST" ? post : {}); await s.until((l) => l.ev === "done" && l.key === "slow");
    out({ mode, method, reusedConnection: warm, ...r, arrivals: count(s, "slow", "in"), finished: count(s, "slow", "done"), stderr: s.err() }); await s.stop(); }));
} else if (mode === "body") { // the handler waits before it reads the body, like an admission queue
  const s = await start(); const r = await go(s.base + "/?key=slow&before=13000", post);
  await s.until((l) => l.key === "slow" && (l.ev === "done" || l.ev === "handler_error"));
  out({ mode, ...r, handler: s.lines.filter((l) => l.key === "slow") }); await s.stop();
} else if (mode === "edge") { // when exactly does the default cut
  const s = await start(); const rs = await Promise.all([9500, 10500, 11000, 11500, 12500].map(async (w) => ({ w, ...(await go(s.base + "/?key=e" + w + "&after=" + w)) })));
  const later = await Promise.all([0, 1000, 2000, 3000].map(async (d) => { await Bun.sleep(d); return { startedLater: d, ...(await go(s.base + "/?key=l" + d + "&after=14000")) }; }));
  out({ mode, rs, later }); await s.stop();
} else if (mode === "mixed") { // a request waits on async work while another request blocks the loop
  await Promise.all([[1000, 14000], [2000, 14000]].map(async ([after, block]) => {
    const s = await start(); const victim = go(s.base + "/?key=victim&after=" + after, post); await s.until((l) => l.key === "victim" && l.ev === "body");
    const blocker = go(s.base + "/?key=blocker&block=" + block); out({ mode, after, block, victim: await victim, blocker: await blocker, finished: count(s, "victim", "done") }); await s.stop(); }));
} else if (mode === "clientblock") { // the client's own JS thread is blocked while the server closes the pooled connection, then sends at once
  const s = await start({ IDLE: "1" }); const tally: Record<string, number> = {};
  for (let i = 0; i < 6; i++) { await go(s.base + "/?key=a" + i); const end = Date.now() + 4000 + i * 200; while (Date.now() < end); const r = await go(s.base + "/?key=b" + i, post); tally[String(r.result)] = (tally[String(r.result)] ?? 0) + 1; }
  out({ mode, tally }); await s.stop();
}
