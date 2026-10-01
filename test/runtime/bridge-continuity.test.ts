import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { WorkCommand, WorkItem } from "../../src/store.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer } from "../fixtures/inbox-server.ts";
import { startHarness, within } from "../contract/harness.ts";

// These receipt assertions require the approved isolated Task7 runtime.
// Keep them out of the unchanged production-pin contract lane.
test("real native pending permission retains its private requester ID across frontend replacement", async () => {
	const h = await startHarness();
	const clients: OmoClient[] = [];
	const identity = crypto.randomUUID();
	async function connect(onEvent: (event: OmoEvent) => void) {
		const ready = Promise.withResolvers<void>();
		const closed = Promise.withResolvers<void>();
		const client = new OmoClient(h.url, h.token, {
			onEvent,
			onStatus(status, detail) {
				if (status === "ready") ready.resolve();
				if (status === "disconnected") { ready.reject(new Error(detail ?? "disconnected")); closed.resolve(); client.stop(); }
			},
		}, identity);
		clients.push(client);
		client.start();
		await within(ready.promise, "native requester ready", 10_000);
		return { client, async close() { client.stop(); await within(closed.promise, "native frontend close", 10_000); } };
	}
	try {
		const firstUi = Promise.withResolvers<OmoEvent>();
		const first = await connect((event) => { if (event.type === "extension_ui_request" && event.method === "select") firstUi.resolve(event); });
		await first.client.resumeUi();
		const path = join(h.sessionDir, "requester-continuity.jsonl");
		const opened = await first.client.command<{ sessionId: string }>("open_session", {
			sessionPath: path, cwd: h.workDir, kind: "worker", retain_on_disconnect: true,
			permissionPreset: "read-only", auto_title: false, context: { zgw_role: "work", zgw_work: "transport", zgw_conv: "main" },
		});
		const epoch = await first.client.command<{ epoch: string }>("zgw_transport_info");
		await first.client.command("prompt", { sessionId: opened.sessionId, message: "please write a note" });
		const ui = await within(firstUi.promise, "native permission frame", 30_000);
		expect(ui.nativePermission).toBeDefined();
		await first.close();

		const events: OmoEvent[] = [];
		const replay = Promise.withResolvers<OmoEvent>();
		const replied = Promise.withResolvers<OmoEvent>();
		const idle = Promise.withResolvers<void>();
		const second = await connect((event) => {
			events.push(event);
			if (event.type === "extension_ui_request" && event.id === ui.id) replay.resolve(event);
			if (event.sessionId !== opened.sessionId) return;
			if (event.type === "extension_event" && event.name === "zgw.native_permission_replied") replied.resolve(event);
			if (event.type === "agent_idle") idle.resolve();
		});
		const attached = await second.client.command<{ sessionId: string; attached: boolean }>("open_session", { sessionPath: path, cwd: h.workDir });
		expect(attached).toMatchObject({ sessionId: opened.sessionId, attached: true });
		expect(await second.client.command<{ epoch: string }>("zgw_transport_info")).toEqual(epoch);
		expect(events.some((event) => event.type === "extension_ui_request" && event.id === ui.id)).toBe(false);
		await second.client.resumeUi();
		const same = await within(replay.promise, "native exact UI replay", 10_000);
		expect(same.id).toBe(ui.id);
		expect(same.nativePermission).toEqual(ui.nativePermission);
		const response = { type: "extension_ui_response", sessionId: opened.sessionId, id: same.id, value: "Allow once" };
		second.client.send(response);
		second.client.send(response);
		const [receipt] = await within(Promise.all([replied.promise, idle.promise]), "native receipt and completion", 30_000);
		expect(receipt.data).toMatchObject({ reply: "once", source: "user", choice: "Allow once" });
		expect(events.filter((event) => event.type === "extension_event" && event.name === "zgw.native_permission_replied")).toHaveLength(1);
		expect(existsSync(join(h.workDir, "zgw-note.txt"))).toBe(true);
		console.log(`TRANSPORT_NATIVE_REPLAY ${JSON.stringify({ epoch, sessionId: opened.sessionId, sessionPath: path,
			owner: { work: "transport", conv: "main" }, uiId: ui.id, native: same.nativePermission, receipt: receipt.data, duplicateResponses: 2, nativeReceipts: 1 })}`);
	} finally {
		for (const client of clients) client.stop();
		await h.stop();
	}
}, 120_000);

test("real native host exit leaves the old permission and work unknown, without replaying the accepted prompt", async () => {
	const server = await startInboxServer();
	const sockets: Awaited<ReturnType<typeof connectInboxSocket>>[] = [];
	function card(event: Envelope): DecisionInfo | undefined {
		return event.type === "decision.updated" ? (event.data as { decision: DecisionInfo }).decision : undefined;
	}
	async function work<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
		const response = await fetch(`${server.webUrl}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation, payload, sourceSessionPath: server.mainPath,
				requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]) }), signal: AbortSignal.timeout(30_000),
		});
		if (!response.ok) throw new Error(`host_loss_work:${response.status}:${await response.text()}`);
		return response.json();
	}
	try {
		const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
		sockets.push(socket);
		const pending = socket.wait((event) => card(event)?.permission === true && card(event)?.bindingState === "live");
		const started = await work<{ work: WorkItem; command: WorkCommand }>("start", {
			title: "host loss", goal: "conservative recovery", cwd: server.harness.workDir, instructions: "fixture:report:host_loss",
		});
		const decision = card(await pending);
		if (!decision) throw new Error("native_permission_missing");
		expect(decision.workId).toBe(started.work.id);
		const mark = socket.events.length;
		const disconnected = socket.wait((event) => event.type === "omo.status" &&
			(event.data as { status: string }).status === "disconnected", mark);
		const unknown = socket.wait((event) => card(event)?.id === decision.id && card(event)?.bindingState === "unknown", mark);
		const ready = socket.wait((event) => event.type === "omo.status" &&
			(event.data as { status: string }).status === "ready", mark);
		// This PID comes only from this fixture's bridge pidfile and its direct
		// child. Never search by process name or touch the live parent bridge.
		const bridgePid = Number(readFileSync(join(server.harness.home, "run/omo-bridge.pid"), "utf8"));
		const children = Bun.spawnSync(["pgrep", "-P", String(bridgePid)]);
		expect(children.exitCode).toBe(0);
		const pids = children.stdout.toString().trim().split(/\s+/).map(Number);
		expect(pids).toHaveLength(1);
		const nativePid = pids[0];
		if (!nativePid || nativePid <= 1) throw new Error("owned_native_pid_missing");
		process.kill(nativePid, "SIGKILL");
		await Promise.all([disconnected, unknown, ready]);
		const admitted = await fetch(`${server.webUrl}/api/commands?conv=main`, { signal: AbortSignal.timeout(30_000) });
		expect(admitted.status).toBe(200);
		const recovered = await work<{ work: WorkItem; commands: WorkCommand[] }>("get", { work_id: started.work.id });
		expect(recovered.work.status).toBe("unknown");
		expect(recovered.commands).toHaveLength(1);
		expect(recovered.commands[0]?.id).toBe(started.command.id);
		const detail = await fetch(`${server.webUrl}/api/decisions/${decision.id}`, { signal: AbortSignal.timeout(10_000) });
		const old: DecisionInfo = await detail.json();
		expect(old.bindingState).toBe("unknown");
		expect(old.status).not.toBe("delivered");
		const answered = await fetch(`${server.webUrl}/api/decisions/${old.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
			signal: AbortSignal.timeout(10_000),
		});
		// Existing API preserves the user's selection as review-only intent;
		// HTTP acceptance is not a native delivery receipt.
		expect(answered.status).toBe(200);
		const receipt: DecisionInfo = await answered.json();
		expect(receipt).toMatchObject({ bindingState: "unknown", status: "needs_review", reason: "binding_unknown",
			answerRoute: null, sourceRequestId: old.sourceRequestId });
		expect(server.rpcCommands.filter((command) => command.type === "extension_ui_response")).toEqual([]);
		expect(server.rpcCommands.filter((command) => command.type === "prompt" && command.clientInputId === started.command.id)).toHaveLength(1);
		console.log(`TRANSPORT_HOST_LOSS ${JSON.stringify({ bridgePid, nativePid, workId: started.work.id,
			sessionPath: started.work.sessionPath, ownerConv: started.work.ownerConv, sourceRequestId: old.sourceRequestId,
			binding: old.bindingState, status: recovered.work.status, commands: recovered.commands,
			staleAnswerHttp: answered.status, answerStatus: receipt.status, answerRoute: receipt.answerRoute,
			nativeResponses: 0, originalPromptWrites: 1 })}`);
	} finally { await cleanupInbox(server, sockets); }
}, 120_000);
