// The server of race.ts: a maintenance endpoint with a 1 s idle limit that counts the POSTs that arrive.
const arrived: string[] = [];
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, idleTimeout: 1, async fetch(req) {
	const url = new URL(req.url);
	if (url.pathname === "/arrived") return Response.json({ total: arrived.length, distinct: new Set(arrived).size });
	if (req.method === "POST") {
		const { id } = await req.json() as { id: string };
		arrived.push(id);
		return Response.json({ version: 1, id, epoch: "e", generation: "g", binary: "b", phase: "checking", step: null, failure: null });
	}
	await Bun.sleep(Number(url.searchParams.get("wait") ?? 0));
	return new Response("ok");
} });
console.log(JSON.stringify({ port: server.port }));
