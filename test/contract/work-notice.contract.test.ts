import { expect, test } from "bun:test";
import { join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData, Envelope } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

// Bug 442 end to end: an isolated gateway, the real bridge and the native engine with a scripted model and the notice probe
// extension. A work session's own ui.notify (the RPC frame the engine's terminal extension sends for a background command's
// age) never becomes a notice line in main's chat; the work's record keeps it. Main's own notice and the gateway's /version
// notice still reach main's chat.

const ROOT = join(import.meta.dir, "..", "..");

function decisionOf(event: Envelope): DecisionInfo | undefined {
	return event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
}
const noticeWith = (token: string) => (event: Envelope) => event.type === "notice" && event.conv === "main" &&
	String((event.data as { message?: unknown }).message ?? "").includes(token);

test("real gateway: a work session's engine notice stays in the work's record, main's own notices still show", async () => {
	const server = await startInboxServer({
		modelFixture: join(ROOT, "test/fixtures/work-notice-model.ts"),
		extensions: [join(ROOT, "test/fixtures/notice-probe.ts")],
	});
	const sockets: InboxSocket[] = [];
	let allowing = true;
	try {
		const device = await server.pair();
		const socket = await device.connect();
		sockets.push(socket);
		// Native permission prompts (work start, the probe tool) are allowed once, in main and the work.
		const handled = new Set<string>();
		void (async () => {
			let from = socket.events.length;
			while (allowing) {
				const event = await socket.wait((e) => {
					const d = decisionOf(e);
					return d !== undefined && d.permission && d.status === "pending" && !handled.has(d.id);
				}, from, 200_000).catch(() => null);
				if (event === null) return;
				const decision = decisionOf(event)!;
				handled.add(decision.id);
				from = socket.events.indexOf(event) + 1;
				if (allowing) {
					await device.request(`/api/decisions/${decision.id}/answer`, {
						method: "POST", headers: { "content-type": "application/json" },
						body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
					});
				}
			}
		})();
		const said = (marker: string) => server.waitRpc(marker, (e) => e.type === "message_end" &&
			JSON.stringify(e.message ?? "").includes(marker), server.rpcEvents.length, 120_000).then((e) => JSON.stringify(e.message ?? ""));
		const send = (text: string) => socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));

		// 1. The work session sends its own engine notice.
		const workToken = `work-notice-${crypto.randomUUID()}`;
		const workNotice = server.waitRpc("work engine notice", (e) => e.type === "extension_ui_request" && e.method === "notify" &&
			e.message === workToken, server.rpcEvents.length, 120_000);
		const workDone = said("ZGW_NOTICE_WORK_DONE");
		send(`ZGW_NOTICE_WORK ${server.harness.workDir} ${workToken}`);
		const frame = await workNotice;
		expect(frame.sessionId).not.toBe(server.mainSessionId);
		await workDone;
		const start = server.rpcCommands.find((c) => typeof c.message === "string" && c.message.startsWith("ZGW_WORK_COMMAND ") &&
			c.message.includes(`ZGW_NOTICE_WORK_RUN ${workToken}`));
		if (typeof start?.message !== "string") throw new Error("work start command not seen");
		const workId = (JSON.parse(start.message.slice("ZGW_WORK_COMMAND ".length)) as { work_id: string }).work_id;

		// 2. Main's chat never got the work's notice; the work's record keeps it (main reads it with include_observations).
		expect(socket.events.filter(noticeWith(workToken))).toEqual([]);
		const get = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "get", sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]),
				payload: { work_id: workId, include_observations: true } }),
			signal: AbortSignal.timeout(30_000),
		});
		expect(get.status).toBe(200);
		const state = await get.json() as { updates: { kind: string; summary: string; details: unknown }[] };
		expect(state.updates.filter((u) => u.summary === workToken)).toMatchObject([
			{ kind: "observation", details: { origin: "native_notice", level: "info" } }]);

		// 3. Main's own engine notice and the gateway's /version notice still show in main's chat.
		const mainToken = `main-notice-${crypto.randomUUID()}`;
		const mainNotice = socket.wait(noticeWith(mainToken), socket.events.length, 120_000);
		send(`ZGW_NOTICE_MAIN ${mainToken}`);
		await mainNotice;
		const version = socket.wait((e) => e.type === "notice" && e.conv === "main" && !noticeWith(mainToken)(e), socket.events.length, 30_000);
		send("/version");
		await version;

		// Main's chat never got the work's notice, live or in its stored history.
		expect(socket.events.filter(noticeWith(workToken))).toEqual([]);
		const page = socket.wait((e) => e.type === "history" && e.conv === "main", socket.events.length, 30_000);
		socket.socket.send(JSON.stringify({ type: "history.get", conv: "main", limit: 200 }));
		const stored = ((await page).data as { events?: Envelope[] }).events ?? [];
		expect(stored.filter(noticeWith(workToken))).toEqual([]);
		expect(stored.filter(noticeWith(mainToken))).toHaveLength(1);
	} finally {
		allowing = false;
		await cleanupInbox(server, sockets);
	}
}, 300_000);
