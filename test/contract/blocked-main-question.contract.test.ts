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
import type { DecisionInfo } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { within } from "./harness.ts";

// Bug 43: main asked a required question (waitForAnswer true, no deadline) and its turn blocked on it. A chat message
// the user sent meanwhile queued behind that turn, yet it turned the card into recheck-only, and the recheck itself
// went to main as one more queued message. Only the native wire is a fixture; Hub, OmoClient, Store, the decision
// service and its HTTP API are real.

interface Fixture {
	readonly store: Store;
	readonly hub: Hub;
	readonly frames: OmoEvent[];
	readonly mainDispatches: number[];
	push(event: OmoEvent): Promise<void>;
	sent(label: string, predicate: (frame: OmoEvent) => boolean): Promise<OmoEvent>;
	request(path: string, init?: RequestInit): Promise<Response>;
}

async function withGateway(name: string, body: (f: Fixture) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), `zgw-${name}-`));
	const store = new Store(dir);
	const received = new EventEmitter();
	const outgoing = new EventEmitter();
	const ready = Promise.withResolvers<void>();
	const disconnected = Promise.withResolvers<void>();
	const closed = Promise.withResolvers<void>();
	const connected = Promise.withResolvers<ServerWebSocket<undefined>>();
	const token = crypto.randomUUID();
	const frames: OmoEvent[] = [];
	const mainDispatches: number[] = [];
	const sessionPath = join(dir, "main.jsonl");
	store.createConversation("main", "main");
	store.setThread("main", sessionPath);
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
				outgoing.emit("frame", frame);
				if (typeof frame.id !== "string" || frame.type === "extension_ui_response") return;
				let data: unknown = {};
				switch (frame.type) {
					case "get_protocol_info": data = { mode: "multi" }; break;
					case "open_session": data = { sessionId: "current-rpc", state: { pendingQuestions: [], autoCompactionEnabled: true } }; break;
					case "get_entries": data = { entries: [], leafId: null }; break;
					// The blocked turn: the session streams while its tool waits for the answer.
					case "get_state": data = { sessionFile: sessionPath, sessionId: "native-main", isStreaming: true }; break;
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
			else if (status === "disconnected") void statusUpdate.then(() => disconnected.resolve(), disconnected.reject);
			else if (detail) ready.reject(new Error(detail));
		},
	});
	const decisions = new DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchMain: async (input) => { mainDispatches.push(input.seq); },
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
		await body({
			store, hub, frames, mainDispatches,
			async push(event) {
				const seen = once(received, "frame", { signal: AbortSignal.timeout(2000) });
				socket.send(JSON.stringify(event));
				await seen;
			},
			sent(label, predicate) {
				const hit = frames.find(predicate);
				if (hit) return Promise.resolve(hit);
				return within(new Promise<OmoEvent>((resolve) => {
					const listener = (frame: OmoEvent) => {
						if (!predicate(frame)) return;
						outgoing.off("frame", listener);
						resolve(frame);
					};
					outgoing.on("frame", listener);
				}), label, 2000);
			},
			request: (path, init) => fetch(`http://127.0.0.1:${http.port}${path}`, { ...init, signal: AbortSignal.timeout(5000) }),
		});
	} finally {
		decisions.stop();
		omo.stop();
		rpc.stop(true);
		http.stop(true);
		try {
			await Promise.all([within(closed.promise, "fixture RPC closed", 2000), within(disconnected.promise, "fixture client disconnected", 2000)]);
		} finally {
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	}
	expect(existsSync(dir)).toBe(false);
}

const question = (id: string, extra: Record<string, unknown> = {}): OmoEvent => ({
	type: "extension_ui_request", sessionId: "current-rpc", id, method: "question", toolCallId: `tool-${id}`,
	questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }, { label: "No" }] }],
	...extra,
});

async function detail(f: Fixture, id: string): Promise<DecisionInfo> {
	const response = await f.request(`/api/decisions/${id}`);
	expect(response.status).toBe(200);
	return await response.json() as DecisionInfo;
}

function post(f: Fixture, decision: DecisionInfo, body: Record<string, unknown>): Promise<Response> {
	return f.request(`/api/decisions/${decision.id}/answer`, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), ...body }),
	});
}

async function chat(f: Fixture, text: string): Promise<void> {
	await within(f.hub.sendText("main", text, { channel: "web", adapter: "contract" }, "owner"), "chat prompt", 3000);
	await f.sent(`prompt ${text}`, (frame) => frame.type === "prompt" && String(frame.message).includes(text));
}

function decisionFor(f: Fixture, requestId: string) {
	const decision = f.store.getDecisionByAlias("conv:main", `conv:main::${requestId}`);
	if (!decision) throw new Error(`decision_missing:${requestId}`);
	return decision;
}

async function answerAndReceive(f: Fixture, requestId: string): Promise<void> {
	const current = await detail(f, decisionFor(f, requestId).id);
	const answers = { install: { selected: ["Yes"] } };
	const answered = await post(f, current, { mode: "answer", response: { answers } });
	expect(answered.status).toBe(200);
	const response = await f.sent(`native answer ${requestId}`, (frame) => frame.type === "extension_ui_response" && frame.id === requestId);
	expect(response).toMatchObject({ sessionId: "current-rpc", answers });
	await f.push({ type: "question_resolved", sessionId: "current-rpc", id: requestId, outcome: "answered", answers, comment: "", unanswered: [] });
	expect(f.store.getDecision(current.id)).toMatchObject({ status: "delivered", reason: "question_receipt" });
}

test("a required main question stays answerable while chat messages queue behind its blocked turn", async () => {
	await withGateway("blocked-question", async (f) => {
		await f.push(question("blocked"));
		const id = decisionFor(f, "blocked").id;
		expect(await detail(f, id)).toMatchObject({ status: "pending", bindingState: "live", deadlineAt: null, allowedActions: ["answer"] });

		await chat(f, "make the card smaller");
		await chat(f, "where did you go?");
		const waiting = await detail(f, id);
		expect(waiting).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });

		await answerAndReceive(f, "blocked");
		expect(f.mainDispatches).toEqual([]);
		console.log(`BLOCKED_MAIN_QUESTION ${JSON.stringify({ decision: id, queuedChats: 2, allowedWhileWaiting: waiting.allowedActions, outcome: "delivered" })}`);
	});
}, 15_000);

test("recheck of a pending required main question is settled by the gateway, not queued behind the blocked turn", async () => {
	await withGateway("blocked-recheck", async (f) => {
		await f.push(question("recheck"));
		const id = decisionFor(f, "recheck").id;
		// The binding became unknown (as after an owner reconnect) although the native wait is still pending.
		const before = f.store.getDecision(id)!;
		f.store.setDecisionBinding(id, before.revision, { state: "unknown", reason: "owner_disconnected" });
		const stale = await detail(f, id);
		expect(stale.allowedActions).toEqual(["recheck"]);

		const rechecked = await post(f, stale, { mode: "recheck" });
		expect(rechecked.status).toBe(200);
		const after = await rechecked.json() as DecisionInfo;
		expect(after).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });
		expect(f.mainDispatches).toEqual([]);
		expect(f.store.eventsAfter("main", 0).filter((event) => event.type === "message.user")).toEqual([]);
		expect(f.frames.filter((frame) => frame.type === "prompt")).toEqual([]);

		await answerAndReceive(f, "recheck");
		console.log(`BLOCKED_MAIN_RECHECK ${JSON.stringify({ decision: id, mainInputs: 0, revision: after.revision, outcome: "delivered" })}`);
	});
}, 15_000);

// Bug 93: an unrelated chat line turned a waitForAnswer:false question recheck-only, and the chosen answer got 409.
test("an optional main question (with an idle deadline) stays answerable after a newer chat message", async () => {
	await withGateway("optional-question", async (f) => {
		await f.push(question("optional", { deadlineAtMs: Date.now() + 600_000 }));
		const id = decisionFor(f, "optional").id;
		expect((await detail(f, id)).allowedActions).toEqual(["answer"]);
		await chat(f, "a newer instruction");
		expect(await detail(f, id)).toMatchObject({ status: "pending", reason: null, allowedActions: ["answer"] });
		await answerAndReceive(f, "optional");
		expect(f.mainDispatches).toEqual([]);
	});
}, 15_000);
