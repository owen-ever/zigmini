import { parseArgs } from "node:util";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMPACTION_FAILURE_KINDS } from "../../src/omo/client.ts";
import { connectInboxSocket, startInboxServer, type InboxServer } from "./inbox-server.ts";

/** Public synthetic display input, not evidence of an actual engine compaction. */
export async function runCompactionScenario(server: InboxServer, input: unknown): Promise<void> {
	if (typeof input !== "object" || input === null || !("case" in input) || !("requestId" in input) ||
		typeof input.requestId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(input.requestId)) throw new Error("invalid_compaction_scenario");
	const requestId = input.requestId;
	if (input.case === "reconnect") {
		await server.restart();
		return;
	}
	if (input.case !== "failure-duplicate" && input.case !== "success" && input.case !== "cancelled") throw new Error("invalid_compaction_case");
	const rawKind = "failureKind" in input ? input.failureKind : "refused";
	const failureKind = COMPACTION_FAILURE_KINDS.find((kind) => kind === rawKind);
	if (!failureKind) throw new Error("invalid_compaction_failure_kind");
	const observer = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	try {
		observer.socket.send(JSON.stringify({ type: "hello", data: { client: "compaction-display", version: "1" } }));
		await observer.wait((event) => event.type === "state.snapshot");
		const terminalKind = input.case === "success" ? "compaction-completed" :
			input.case === "cancelled" ? "compaction-cancelled" : "compaction-failed";
		// Subscribe before inserting frames, with the existing bounded event waiter.
		const terminal = observer.wait((event) => {
			const data = event.data;
			return typeof data === "object" && data !== null && "kind" in data && data.kind === terminalKind &&
				"requestId" in data && data.requestId === requestId;
		}, observer.events.length, 15_000);
		server.injectRpc({ type: "compaction_start", reason: "threshold", requestId });
		const end = {
			type: "compaction_end", reason: "threshold", requestId,
			aborted: input.case === "cancelled", accepted: input.case === "success",
			...(input.case === "failure-duplicate" ? {
				failure: { kind: failureKind, provider: "PRIVATE_FIXTURE", model: "PRIVATE_FIXTURE" },
				errorMessage: "PRIVATE_FIXTURE",
			} : {}),
		};
		server.injectRpc(end);
		if (input.case === "failure-duplicate") server.injectRpc(end);
		await terminal;
	} finally {
		await observer.close();
	}
}

if (import.meta.main) {
	const { values } = parseArgs({ args: process.argv.slice(2), options: {
		"deadline-ms": { type: "string", default: "180000" }, "evidence-dir": { type: "string" },
	} });
	const deadlineMs = Number(values["deadline-ms"]);
	if (!Number.isFinite(deadlineMs) || deadlineMs <= 0 || deadlineMs > 180_000) throw new Error("invalid_display_deadline");
	if (!process.env.ZGW_OMO_BIN) throw new Error("task6_candidate_required");
	const server = await startInboxServer({ omoBin: process.env.ZGW_OMO_BIN });
	const cases: Record<string, number> = {};
	const stopped = Promise.withResolvers<void>();
	let stopping = false;
	const control = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(request) {
			if (request.method !== "POST" || new URL(request.url).pathname !== "/scenario") return new Response("not found", { status: 404 });
			const input: unknown = await request.json();
			await runCompactionScenario(server, input);
			if (typeof input === "object" && input !== null && "case" in input && typeof input.case === "string") {
				cases[input.case] = (cases[input.case] ?? 0) + 1;
			}
			return Response.json({ ok: true, syntheticDisplayOnly: true });
		},
	});
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		clearTimeout(timer);
		control.stop(true);
		void server.stop().then(() => {
			if (values["evidence-dir"]) {
				mkdirSync(values["evidence-dir"], { recursive: true });
				writeFileSync(join(values["evidence-dir"], "fixture-cleanup.json"),
					JSON.stringify({ syntheticDisplayOnly: true, cases, cleaned: true, ownedProcesses: 0 }) + "\n");
			}
			console.log('CLEANED {"ok":true,"ownedProcesses":0}');
			stopped.resolve();
		}).catch(stopped.reject);
	};
	const timer = setTimeout(shutdown, deadlineMs);
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	// Ephemeral addresses stay in process output, never committed evidence.
	console.log(`READY ${JSON.stringify({ webUrl: server.webUrl, controlUrl: `http://127.0.0.1:${control.port}` })}`);
	try { await stopped.promise; }
	finally {
		process.removeListener("SIGINT", shutdown);
		process.removeListener("SIGTERM", shutdown);
	}
}
