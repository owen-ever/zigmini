
const log = (o: any) => console.log(JSON.stringify(o));
const mode = process.env.FIX ?? "none"; const idle = process.env.IDLE === undefined ? {} : { idleTimeout: Number(process.env.IDLE) };
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, ...idle, async fetch(req, srv) {
  const url = new URL(req.url); log({ ev: "in", key: url.searchParams.get("key") });
  if (mode === "perRequest") srv.timeout(req, 0);
  if (req.method === "POST") await req.text();
  const after = Number(url.searchParams.get("after") ?? 0); if (after) await Bun.sleep(after);
  return Response.json({ ok: true });
} });
log({ ev: "listening", port: server.port });
process.on("SIGTERM", () => { server.stop(true); process.exit(0); });
