import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import { startInboxServer } from "./inbox-server.ts";

/** Manual emulator QA: real gateway/native transport, synthetic history, no model prompts. */
const gateway = await startInboxServer({
	prepare(harness, dataDir) {
		const path = join(harness.sessionDir, "completed-notification-ui.jsonl");
		const timestamp = "2026-01-01T00:00:00.000Z";
		const header = { type: "session", version: 3, id: crypto.randomUUID(), timestamp, cwd: harness.workDir };
		const body = "x".repeat(1024 * 1024);
		const entries = Array.from({ length: 68 }, (_, i) => ({
			type: "custom", customType: "public-ui-fixture", id: `history-${i}`,
			parentId: i === 0 ? null : `history-${i - 1}`, timestamp, data: body,
		}));
		writeFileSync(path, [header, ...entries].map((entry) => JSON.stringify(entry)).join("\n") + "\n");
		const store = new Store(dataDir);
		try {
			const { work, command } = store.createWork({
				ownerConv: "main", title: "Completed fixture", goal: "Notification UI",
				cwd: harness.workDir, sessionPath: path, requestKey: "notification-ui",
				sourceSessionPath: join(harness.sessionDir, "zgw-main.jsonl"), payload: { instructions: "No execution" },
			});
			const report = store.recordWorkUpdate(work.id, {
				sourceKey: "completed-fixture", kind: "completed", commandSeq: command.seq,
				summary: "Completed fixture", details: {},
			});
			store.publishWorkUpdates("main", [report.id], "Completed fixture");
		} finally {
			store.close();
		}
	},
});
const stopped = Promise.withResolvers<void>();
const control = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		switch (new URL(request.url).pathname) {
			case "/enroll":
				writeFileSync(join(gateway.harness.home, "access.json"), JSON.stringify({ url: gateway.appUrl }));
				return fetch(`${gateway.webUrl}/api/enroll/tokens`, { method: "POST" });
			case "/restart":
				if (request.method !== "POST") return new Response(null, { status: 405 });
				await gateway.restart();
				return Response.json({ restarted: true });
			case "/status":
				return Response.json({
					modelRequests: gateway.harness.fakeModelRequests().length,
					historicalOpens: gateway.rpcCommands.filter((command) => command.type === "open_session" &&
						typeof command.sessionPath === "string" && command.sessionPath.endsWith("completed-notification-ui.jsonl")).length,
				});
			default: return new Response(null, { status: 404 });
		}
	},
});
process.once("SIGTERM", () => stopped.resolve());
process.once("SIGINT", () => stopped.resolve());
console.log(`NOTIFICATION_UI_READY ${JSON.stringify({ webUrl: gateway.webUrl, appUrl: gateway.appUrl, controlPort: control.port })}`);
try {
	await stopped.promise;
} finally {
	control.stop(true);
	await gateway.stop();
	console.log("NOTIFICATION_UI_CLEAN");
}
