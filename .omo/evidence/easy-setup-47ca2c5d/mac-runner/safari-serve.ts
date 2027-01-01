// Work 47ca2c5d: web folders as they are, for a look in Safari. /plain is a page without anything of zigmini. Usage: bun safari-serve.ts <port> <web folder>
import { join } from "node:path";
const folder = process.argv[3]!;
Bun.serve({ hostname: "127.0.0.1", port: Number(process.argv[2]), fetch: async (req) => {
	const path = new URL(req.url).pathname;
	if (path === "/plain") return new Response("<!doctype html><title>plain</title><h1>Plain words</h1><button>A button</button>", { headers: { "content-type": "text/html" } });
	if (path === "/first") return new Response(Bun.file(join(folder, "onboarding-bootstrap/index.html")));
	for (const file of [path, `/onboarding-bootstrap${path}`]) if (path !== "/" && await Bun.file(join(folder, file)).exists()) return new Response(Bun.file(join(folder, file)));
	return path.startsWith("/api/") || path === "/ws" ? Response.json({ error: "not_found" }, { status: 404 }) : new Response(Bun.file(join(folder, "index.html")));
} });
