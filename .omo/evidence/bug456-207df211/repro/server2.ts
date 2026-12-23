
const idle = process.env.IDLE === undefined ? {} : { idleTimeout: Number(process.env.IDLE) };
const log = (o: any) => console.log(JSON.stringify(o));
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, ...idle, async fetch(req) {
  const url = new URL(req.url); const key = url.searchParams.get("key");
  const before = Number(url.searchParams.get("before") ?? 0), after = Number(url.searchParams.get("after") ?? 0), block = Number(url.searchParams.get("block") ?? 0);
  log({ ev: "in", key, method: req.method });
  try {
    if (before) await Bun.sleep(before);
    const body = req.method === "POST" ? await req.text() : "";
    log({ ev: "body", key, len: body.length });
    if (after) await Bun.sleep(after);
    if (block) { const end = Date.now() + block; while (Date.now() < end); }
    log({ ev: "done", key });
  } catch (e: any) { log({ ev: "handler_error", key, error: String(e.name) + ":" + String(e.message).slice(0, 60) }); }
  return Response.json({ ok: true });
} });
log({ ev: "listening", port: server.port });
process.on("SIGTERM", () => { server.stop(true); process.exit(0); });
