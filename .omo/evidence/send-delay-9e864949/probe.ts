
const port = process.argv[2]; const label = process.argv[3];
const ws = new WebSocket("ws://127.0.0.1:" + port + "/ws");
const waits = new Map();
ws.onmessage = (ev) => { try { const e = JSON.parse(String(ev.data)); if (e.type === "message.user") { const t = e.data?.text ?? ""; for (const [k, r] of waits) if (t.includes(k)) { r(); waits.delete(k); } } } catch {} };
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const health = async () => { const t = performance.now(); try { await fetch("http://127.0.0.1:" + port + "/api/health", { signal: AbortSignal.timeout(30000) }); } catch { return -1; } return Math.round(performance.now() - t); };
for (let i = 0; i < 3; i++) {
  const mark = "probe-" + label + "-" + i + "-" + Date.now();
  const t = performance.now();
  const got = new Promise((r) => waits.set(mark, r));
  ws.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "[격리 측정] " + mark } }));
  const res = await Promise.race([got.then(() => Math.round(performance.now() - t)), new Promise((r) => setTimeout(() => r(-1), 30000))]);
  console.log(JSON.stringify({ label, i, echoMs: res, healthMs: await health() }));
  await new Promise((r) => setTimeout(r, 10000));
}
ws.close(); process.exit(0);
