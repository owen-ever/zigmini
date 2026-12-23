import { expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerWebSocket } from "bun";
import { DialogGate } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import { Hub } from "../../src/hub.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { within } from "./harness.ts";

test("authenticated RPC reissue reconciles through HTTP without answers or native runtime access", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-question-reissue-"));
	const store = new Store(dir);
	const received = new EventEmitter();
	const ready = Promise.withResolvers<void>();
	const disconnected = Promise.withResolvers<void>();
	const closed = Promise.withResolvers<void>();
	const connected = Promise.withResolvers<ServerWebSocket<undefined>>();
	const token = crypto.randomUUID();
	const frames: OmoEvent[] = [];
	const lifecycle: string[] = [];
	const sessionPath = join(dir, "main.jsonl");
	store.createConversation("main", "main");
	store.setThread("main", sessionPath);
	// Only the native wire is a fixture. Hub, OmoClient, Store and HTTP service are real.
	const rpc = Bun.serve<undefined>({
		hostname: "127.0.0.1", port: 0,
		fetch(req, server) {
			if (req.headers.get("authorization") !== `Bearer ${token}`) return new Response("unauthorized", { status: 401 });
			return server.upgrade(req) ? undefined : new Response("upgrade required", { status: 426 });
		},
		websocket: {
			open(socket) { connected.resolve(socket); },
			close() { closed.resolve(); },
			message(socket, message) {
				const frame: OmoEvent = JSON.parse(String(message));
				frames.push(frame);
				let data: unknown = {};
				switch (frame.type) {
					case "get_protocol_info": data = { mode: "multi" }; break;
					case "open_session": data = { sessionId: "current-rpc", state: { pendingQuestions: [], autoCompactionEnabled: true } }; break;
					case "get_entries": data = { entries: [], leafId: null }; break;
					case "get_state": data = { sessionFile: sessionPath, sessionId: "native-main", isStreaming: false }; break;
					case "get_commands": data = { commands: [] }; break;
					case "list_sessions": data = { sessions: [] }; break;
				}
				socket.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: true, data }));
			},
		},
	});
	const hub = new Hub(store, new DialogGate(60_000), { name: "unused", transcribe: async () => "" },
		{ cwd: dir, sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	const omo = new OmoClient(`ws://127.0.0.1:${rpc.port}`, token, {
		onEvent(event) { hub.onEvent(event); received.emit("frame", event); },
		onStatus(status, detail) {
			const statusUpdate = hub.onOmoStatus(status);
			if (status === "ready") ready.resolve();
			else if (status === "disconnected") {
				void statusUpdate.then(() => {
					lifecycle.push("client.status.disconnected");
					disconnected.resolve();
				}, disconnected.reject);
			}
			else if (detail) ready.reject(new Error(detail));
		},
	});
	const decisions = new DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchMain: async () => { throw new Error("unexpected_main_dispatch"); },
		dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
		reconcile: (decision) => hub.reconcileDecisionMain(decision.ownerConv),
	}, () => {}, { onHistory: (event) => hub.publishStored(event) });
	hub.attachOmo(omo);
	hub.attachDecisions(decisions);
	const http = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => decisions.handleHttp(req) });
	try {
		omo.start();
		await within(ready.promise, "fixture RPC ready", 2000);
		await hub.commands("main");
		const socket = await connected.promise;
		const send = async (event: OmoEvent) => {
			const seen = once(received, "frame", { signal: AbortSignal.timeout(2000) });
			socket.send(JSON.stringify(event));
			await seen;
		};
		const frame = { type: "extension_ui_request", sessionId: "current-rpc", id: "old-request",
			method: "question", toolCallId: "same-owning-tool",
			questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }] }],
			// An optional question: a main question without an idle deadline is released at once and never reissued.
			deadlineAtMs: Date.now() + 600_000 };
		await send(frame);
		const old = store.getDecisionByAlias("conv:main", "conv:main::old-request");
		if (!old) throw new Error("old_decision_missing");
		await send({ type: "question_resolved", sessionId: frame.sessionId, id: frame.id,
			outcome: "cancelled", answers: {}, comment: "", unanswered: ["install"] });
		const oldHistory = store.eventsAfter("main", 0, -1);
		await send({ ...frame, id: "reissued", sessionId: "retired-rpc" });
		expect(store["allDecisions"]()).toHaveLength(1);
		expect(store.getDecision(old.id)?.status).toBe("needs_review");

		await send({ ...frame, id: "reissued" });
		const replacement = store.getDecisionByAlias("conv:main", "conv:main::reissued");
		if (!replacement) throw new Error("replacement_decision_missing");
		const request = (path: string) => fetch(`http://127.0.0.1:${http.port}${path}`, { signal: AbortSignal.timeout(2000) });
		const list = await request("/api/decisions");
		expect(list.status).toBe(200);
		expect(await list.json()).toMatchObject({ counters: { pending: 1, required: 1, unresolved: 1, needsReview: 0 } });
		const detail = await request(`/api/decisions/${old.id}`);
		expect(detail.status).toBe(200);
		expect(await detail.json()).toMatchObject({
			status: "closed", reason: "replaced", supersededBy: replacement.id, answer: null, submissionId: null, allowedActions: [],
		});
		expect(store.getDecision(replacement.id)).toMatchObject({ status: "pending", required: true, answer: null });
		expect(store.eventsAfter("main", 0, -1).slice(0, oldHistory.length)).toEqual(oldHistory);
		const audit = store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.replacement");
		expect(audit).toHaveLength(1);
		expect(frames.filter((frame) => frame.type === "extension_ui_response" || frame.type === "prompt")).toEqual([]);
		console.log(`QUESTION_REISSUE_HTTP ${JSON.stringify({ oldId: old.id, replacementId: replacement.id,
			required: 1, historyPreserved: true, replacementEventSeq: audit[0]?.seq, nativeResponsesSent: 0 })}`);
	} finally {
		decisions.stop();
		omo.stop();
		rpc.stop(true);
		http.stop(true);
		try {
			await Promise.all([
				within(closed.promise, "fixture RPC closed", 2000),
				within(disconnected.promise, "fixture client disconnected", 2000),
			]);
		}
		finally {
			lifecycle.push("store.close");
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	}
	expect(lifecycle).toEqual(["client.status.disconnected", "store.close"]);
	console.log(`QUESTION_REISSUE_LIFECYCLE ${JSON.stringify(lifecycle)}`);
	expect(existsSync(dir)).toBe(false);
}, 10_000);
