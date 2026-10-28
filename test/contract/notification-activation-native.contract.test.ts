import { expect, test } from "bun:test";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import type { ReplyNotification } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

test("approved app enables notifications without opening a completed large native history", async () => {
	// Given: a completed synthetic work whose native history exceeds one RPC frame.
	let historicalPath = "";
	let workId = "";
	const assistant = (id: string, text: string) => ({
		type: "message", id, parentId: "history-67", timestamp: "2026-01-01T00:00:00.000Z",
		message: { role: "assistant", content: text, stopReason: "stop" },
	});
	const inheritedEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
		!key.startsWith("ZGW_") && !key.startsWith("ZIGMINI_")));
	const server = await startInboxServer({
		inheritedEnv,
		prepare(harness, dataDir) {
			historicalPath = join(harness.sessionDir, "completed-large-history.jsonl");
			const timestamp = "2026-01-01T00:00:00.000Z";
			const header = { type: "session", version: 3, id: crypto.randomUUID(), timestamp, cwd: harness.workDir };
			const payload = "x".repeat(1024 * 1024);
			const history = Array.from({ length: 68 }, (_, index) => ({
				type: "custom", customType: "public-fixture", id: `history-${index}`,
				parentId: index === 0 ? null : `history-${index - 1}`, timestamp, data: payload,
			}));
			writeFileSync(historicalPath, [header, ...history, assistant("historical-reply", "same")]
				.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
			const store = new Store(dataDir);
			try {
				const { work, command } = store.createWork({
					ownerConv: "main", title: "Completed fixture", goal: "Historical notification baseline",
					cwd: harness.workDir, sessionPath: historicalPath, requestKey: "completed-history",
					sourceSessionPath: join(harness.sessionDir, "zgw-main.jsonl"), payload: { instructions: "No execution" },
				});
				const report = store.recordWorkUpdate(work.id, {
					sourceKey: "completed-fixture", kind: "completed", commandSeq: command.seq,
					summary: "Completed fixture", details: {},
				});
				store.publishWorkUpdates("main", [report.id], "Completed fixture");
				workId = work.id;
			} finally {
				store.close();
			}
		},
	});
	const sockets: InboxSocket[] = [];
	try {
		const app = await server.pair();
		const commandMark = server.rpcCommands.length;
		// When: the approved app selects all replies through the actual HTTP/RPC boundary.
		const response = await app.request("/api/settings/notifications", {
			method: "PUT", body: JSON.stringify({ mode: "all-replies" }),
		});
		const responseText = await response.text();
		const overflow = server.log().match(/socket event queue overflow: \d+ queued \+ \d+ incoming > \d+/)?.[0] ?? null;
		const openedHistorical = server.rpcCommands.slice(commandMark).filter((command) =>
			command.type === "open_session" && command.sessionPath === historicalPath).length;
		console.log(JSON.stringify({
			scenario: "completed-large-history-activation", status: response.status, overflow,
			openedHistorical, fakeProviderRequests: server.harness.fakeModelRequests().length,
		}));
		// Then: saving succeeds without activating the completed work or calling a model.
		expect(response.status).toBe(200);
		expect(JSON.parse(responseText)).toEqual({ mode: "all-replies" });
		expect(openedHistorical).toBe(0);
		expect(server.harness.fakeModelRequests()).toHaveLength(0);
		const connect = async () => {
			const socket = await app.connect(true);
			sockets.push(socket);
			socket.socket.send(JSON.stringify({ type: "hello", data: { client: "android", version: "test" } }));
			return socket;
		};
		const barrier = async (socket: InboxSocket, title: string) => {
			const received = socket.wait((event) => event.type === "reminder" &&
				(event.data as { title?: string }).title === title, socket.events.length);
			const response = await fetch(`${server.webUrl}/api/notify`, { method: "POST", body: JSON.stringify({ title }),
				signal: AbortSignal.timeout(10_000) });
			expect(response.status).toBe(200);
			await received;
		};
		let phone = await connect();
		await barrier(phone, "activation-complete");
		expect(phone.events.filter((event) => event.type === "reply.notification")).toHaveLength(0);
		await phone.close();
		// Native is not opened: a persisted final tail after the completion report is authoritative.
		const restartMark = server.rpcCommands.length;
		await server.restart(async () => {
			appendFileSync(historicalPath, JSON.stringify(assistant("downtime-reply", "same")) + "\n");
		});
		expect(await (await app.request("/api/settings/notifications")).json()).toEqual({ mode: "all-replies" });
		phone = await connect();
		const reply = (await phone.wait((event) => event.type === "reply.notification")).data as ReplyNotification;
		await barrier(phone, "restart-complete");
		expect(phone.events.filter((event) => event.type === "reply.notification").map((event) => event.data)).toEqual([reply]);
		expect(reply).toMatchObject({ conv: "main", workId, text: "same" });
		await phone.close();
		phone = await connect();
		expect(((await phone.wait((event) => event.type === "reply.notification")).data as ReplyNotification).id).toBe(reply.id);
		phone.socket.send(JSON.stringify({ type: "reply.notification.ack", data: { id: reply.id } }));
		await barrier(phone, "ack-complete");
		await phone.close();
		await server.restart();
		phone = await connect();
		await barrier(phone, "ack-restart-complete");
		expect(phone.events.filter((event) => event.type === "reply.notification")).toHaveLength(0);
		expect(server.rpcCommands.slice(restartMark).filter((command) =>
			(command.type === "open_session" && command.sessionPath === historicalPath) ||
			command.type === "prompt" || command.type === "send_custom_message" || command.type === "resume_queued_input")).toEqual([]);
		expect(server.harness.fakeModelRequests()).toHaveLength(0);
		expect(server.log()).not.toContain("socket event queue overflow");
		console.log(JSON.stringify({ scenario: "completed-history-restart-reconnect-ack", oldNotifications: 0,
			downtimeNotifications: 1, acknowledgedReplay: 0, openedHistorical: 0, modelRequests: 0 }));
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 180_000);
