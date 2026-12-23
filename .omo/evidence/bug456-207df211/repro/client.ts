
type Srv = { port: number; proc: any; lines: any[]; until(p: (l: any) => boolean): Promise<any> };
async function start(env: Record<string, string>): Promise<Srv> {
  const proc = Bun.spawn(["bun", import.meta.dir + "/server.ts"], { env: { PATH: process.env.PATH!, HOME: process.env.HOME!, ...env }, stdout: "pipe", stderr: "inherit" });
  const lines: any[] = []; const waiters = new Set<() => void>();
  (async () => { let buf = ""; const dec = new TextDecoder();
    for await (const c of proc.stdout) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf("\n")) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } for (const w of [...waiters]) w(); } })();
  const until = (p: (l: any) => boolean) => new Promise<any>((res) => { const w = () => { const h = lines.find(p); if (h) { waiters.delete(w); res(h); } }; waiters.add(w); w(); });
  const l = await until((x) => x.ev === "listening");
  return { port: l.port, proc, lines, until };
}
async function stop(s: Srv) { s.proc.kill("SIGTERM"); await s.proc.exited; }
async function get(url: string, init: RequestInit = {}) { const t = performance.now();
  try { const r = await fetch(url, { signal: AbortSignal.timeout(30_000), ...init }); await r.text(); return { result: r.status, ms: Math.round(performance.now() - t) }; }
  catch (e: any) { return { result: e.code ?? e.name, message: String(e.message).slice(0, 52), ms: Math.round(performance.now() - t) }; } }
const out = (o: any) => console.log(JSON.stringify(o));
const mode = process.argv[2];
if (mode === "slow") { // hypothesis 4: a request that is answered later than the server's idle timeout
  await Promise.all([[undefined, 5000], [undefined, 9000], [undefined, 14000], ["0", 14000], ["60", 14000]].map(async ([idle, wait]) => {
    const s = await start(idle === undefined ? {} : { IDLE: String(idle) });
    const r = await get(`http://127.0.0.1:${s.port}/slow?wait=${wait}`);
    if (r.result !== 200) await s.until((l) => l.ev === "done");
    out({ mode, idle: idle ?? "default", wait, ...r, handlerRan: s.lines.filter((l) => l.ev === "in").length, handlerFinished: s.lines.some((l) => l.ev === "done") });
    await stop(s); }));
} else if (mode === "block") { // hypothesis 3: the event loop is blocked by another request while this one waits
  for (const [idle, block] of [[undefined, 5000], [undefined, 14000], ["0", 14000]] as const) {
    const s = await start(idle === undefined ? {} : { IDLE: String(idle) });
    const blocker = get(`http://127.0.0.1:${s.port}/blocker?block=${block}`);
    await s.until((l) => l.ev === "in");
    const r = await get(`http://127.0.0.1:${s.port}/victim`);
    out({ mode, idle: idle ?? "default", block, victim: r, blocker: await blocker, victimHandled: s.lines.some((l) => l.path === "/victim") });
    await stop(s); }
} else if (mode === "reuse") { // hypothesis 1: requests spaced right around the moment the server closes an idle kept-alive connection
  for (const keepalive of [true, false]) {
    const s = await start({ IDLE: "1" }); const tally: Record<string, number> = {};
    await Promise.all(Array.from({ length: 200 }, async (_, i) => { const u = `http://127.0.0.1:${s.port}/a${i}`;
      const init = keepalive ? {} : { keepalive: false };
      await get(u, init); await Bun.sleep(500 + i * 25); const r = await get(u + "b", init); tally[String(r.result)] = (tally[String(r.result)] ?? 0) + 1; }));
    out({ mode, keepalive, pairs: 200, second: tally }); await stop(s); }
} else if (mode === "port") { // hypothesis 2: a new server process on the port of a stopped one, with a pooled connection to the old one
  for (const kill of ["SIGTERM", "SIGKILL"] as const) { const tally: Record<string, number> = {};
    for (let i = 0; i < 30; i++) { const a = await start({ IDLE: "0" }); await get(`http://127.0.0.1:${a.port}/x`);
      a.proc.kill(kill); await a.proc.exited; const b = await start({ IDLE: "0", PORT: String(a.port) });
      const r = await get(`http://127.0.0.1:${b.port}/api/commands`); tally[String(r.result)] = (tally[String(r.result)] ?? 0) + 1; await stop(b); }
    out({ mode, kill, rounds: 30, first: tally }); }
}
