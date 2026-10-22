import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { startInboxServer } from "./inbox-server.ts";
import { runCompactionScenario } from "./compaction-ui.ts";

const readyFifo = process.env.ZGW_ANDROID_READY_FIFO;
if (!readyFifo) throw new Error("ZGW_ANDROID_READY_FIFO is required");
const evidenceDir = process.env.ZGW_TEST_EVIDENCE_DIR;
if (evidenceDir) mkdirSync(evidenceDir, { recursive: true });

const server = await startInboxServer();
const control = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname === "/scenario" && request.method === "POST") {
			await runCompactionScenario(server, await request.json());
			return Response.json({ ok: true, syntheticDisplayOnly: true });
		}
		if (url.pathname === "/restart" && request.method === "POST") {
			await server.restart();
			return Response.json({ ok: true });
		}
		if (url.pathname === "/audit" && request.method === "GET") {
			return Response.json({
				rpcEvents: server.rpcEvents.map((event) => ({
					type: event.type,
					id: typeof event.id === "string" ? event.id : null,
					contains: url.searchParams.get("submission")
						? JSON.stringify(event).includes(url.searchParams.get("submission")!)
						: false,
				})),
				fakeModelRequests: server.harness.fakeModelRequests(),
			});
		}
		return new Response("not found", { status: 404 });
	},
});

appendFileSync(readyFifo, `READY ${JSON.stringify({
	webUrl: server.webUrl,
	appUrl: server.appUrl,
	controlUrl: `http://127.0.0.1:${control.port}`,
	ids: server.ids,
})}\n`);

let stopping = false;
const stopped = Promise.withResolvers<void>();
const shutdown = () => {
	if (stopping) return;
	stopping = true;
	void (async () => {
		const errors: unknown[] = [];
		try { control.stop(true); } catch (error) { errors.push(error); }
		try { await server.stop(); } catch (error) { errors.push(error); }
		try {
			if (!existsSync(readyFifo)) throw new Error("readiness fifo disappeared before teardown acknowledgement");
			appendFileSync(readyFifo, `CLEANED ${JSON.stringify({ ok: errors.length === 0 })}\n`);
		} catch (error) { errors.push(error); }
		if (evidenceDir) await Bun.write(`${evidenceDir}/fixture.log`, server.log());
		if (errors.length) throw new AggregateError(errors, "android inbox fixture cleanup failed");
	})().then(stopped.resolve, stopped.reject);
};
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
await stopped.promise;
