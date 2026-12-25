export interface RefusingGateway {
	readonly url: string;
	/** Stops the server. Rejects when the engine sent it a write request: that test has to give the harness a gateway of its own. */
	close(): Promise<void>;
}

/**
 * Bug 756: the gateway of a test engine whose test gives none. It refuses every request, so the engine's extension
 * keeps its defaults, whatever runs on this Mac.
 */
export function startRefusingGateway(): RefusingGateway {
	const writes: string[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch(request) {
			if (request.method !== "GET" && request.method !== "HEAD") writes.push(`${request.method} ${new URL(request.url).pathname}`);
			return Response.json({ error: "test_engine_without_gateway" }, { status: 503 });
		},
	});
	return {
		url: `http://127.0.0.1:${server.port}`,
		async close() {
			await server.stop(true);
			if (writes.length > 0) throw new Error(`test_engine_wrote_to_gateway: ${writes.join(", ")}; give startHarness a workUrl (bug 756)`);
		},
	};
}
