
const idle = process.env.IDLE === undefined ? {} : { idleTimeout: Number(process.env.IDLE) };
const server = Bun.serve({ hostname: "127.0.0.1", port: Number(process.env.PORT ?? 0), ...idle, async fetch(req) {
  const url = new URL(req.url);
  const at = Date.now();
  const wait = Number(url.searchParams.get("wait") ?? 0), block = Number(url.searchParams.get("block") ?? 0);
  console.log(JSON.stringify({ ev: "in", path: url.pathname + url.search }));
  if (wait) await Bun.sleep(wait);
  if (block) { const end = Date.now() + block; while (Date.now() < end); }
  console.log(JSON.stringify({ ev: "done", path: url.pathname + url.search, ms: Date.now() - at }));
  return Response.json({ ok: true });
} });
console.log(JSON.stringify({ ev: "listening", port: server.port }));
process.on("SIGTERM", () => { server.stop(true); process.exit(0); });
