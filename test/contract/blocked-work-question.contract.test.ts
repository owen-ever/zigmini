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
import { WorkRouter } from "../../src/work.ts";
import { within } from "./harness.ts";

// Bug 45: a work session asked a required question (waitForAnswer true, no deadline) and its turn blocked on it. Main
// then sent that work a new instruction. The router transmits it as a steer prompt, which native OMO queues until the
// current turn's tool calls finish (senpi docs/rpc.md "steer"). Bug 236 (operator decision 2026-11-05): the gateway then
// ends that question's native wait so the instruction runs, and keeps the question open for a later answer. Only the
// native wire is a fixture; Hub, WorkRouter, OmoClient, Store, the decision service and its HTTP API are real.

interface Fixture {
	readonly store: Store;
	readonly router: WorkRouter;
	readonly workId: string;
	readonly frames: OmoEvent[];
	push(event: OmoEvent): Promise<void>;
	sent(label: string, predicate: (frame: OmoEvent) => boolean): Promise<OmoEvent>;
	until(label: string, predicate: () => boolean): Promise<void>;
	instruct(text: string): Promise<void>;
	request(path: string, init?: RequestInit): Promise<Response>;
}

const WORK_SESSION = "work-rpc";
const MAIN_SESSION = "main-rpc";

async function withGateway(name: string, body: (f: Fixture) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), `zgw-${name}-`));
	const store = new Store(dir);
	const received = new EventEmitter();
	const outgoing = new EventEmitter();
	const changes = new EventEmitter();
	const ready = Promise.withResolvers<void>();
	const disconnected = Promise.withResolvers<void>();
	const closed = Promise.withResolvers<void>();
	const connected = Promise.withResolvers<ServerWebSocket<undefined>>();
	const token = crypto.randomUUID();
	const frames: OmoEvent[] = [];
	const errors: unknown[] = [];
	const mainPath = join(dir, "main.jsonl");
	const workPath = join(dir, "work.jsonl");
	store.createConversation("main", "main");
	store.setThread("main", mainPath);
	const { work: created } = store.createWork({
		ownerConv: "main", title: "blocked work", goal: "ask a required question", cwd: dir, sessionPath: workPath,
		requestKey: JSON.stringify([mainPath, crypto.randomUUID()]), sourceSessionPath: mainPath, payload: { instructions: "ask me" },
	});
	const sessionOf = (path: unknown) => path === workPath ? WORK_SESSION : MAIN_SESSION;
	const pathOf = (sessionId: unknown) => sessionId === WORK_SESSION ? workPath : mainPath;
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
					case "open_session": data = { sessionId: sessionOf(frame.sessionPath), state: { pendingQuestions: [], autoCompactionEnabled: true } }; break;
					case "get_entries": data = { entries: [], leafId: null }; break;
					// Both turns stream: the work turn's ask_user_question tool waits for the answer.
					case "get_state": data = { sessionFile: pathOf(frame.sessionId), sessionId: frame.sessionId, isStreaming: true }; break;
					case "get_commands": data = { commands: [] }; break;
					case "list_sessions": data = { sessions: [
						{ sessionId: MAIN_SESSION, sessionPath: mainPath, status: "open" },
						{ sessionId: WORK_SESSION, sessionPath: workPath, status: "open" },
					] }; break;
					case "extension_request":
						if (frame.name === "zgw.work_identity") data = frame.sessionId === MAIN_SESSION
							? { role: "main", conv: "main", sessionPath: mainPath }
							: { role: "work", workId: created.id, conv: "main", sessionPath: workPath };
						break;
					// A steer sent to a streaming session is queued behind the current turn's tool calls.
					case "prompt": data = { disposition: frame.sessionId === WORK_SESSION ? "queued" : "started" }; break;
				}
				socket.send(JSON.stringify({ type: "response", id: frame.id, command: frame.type, success: true, data }));
			},
		},
	});
	const hub = new Hub(store, new DialogGate(60_000), { name: "unused", transcribe: async () => "" },
		{ cwd: dir, sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	let decisions: DecisionService | undefined;
	const omo: OmoClient = new OmoClient(`ws://127.0.0.1:${rpc.port}`, token, {
		onEvent(event) {
			if (!work.onEvent(event)) hub.onEvent(event);
			received.emit("frame", event);
		},
		onStatus(status, detail) {
			const statusUpdate = hub.onOmoStatus(status);
			if (status === "ready") ready.resolve();
			else if (status === "disconnected") void statusUpdate.then(() => disconnected.resolve(), disconnected.reject);
			else if (detail) ready.reject(new Error(detail));
		},
	});
	const work = new WorkRouter(store, omo, {
		sessionDir: dir, permissionPreset: "read-only",
		onPublished: (event) => hub.publishStored(event),
		onUpdate: () => changes.emit("change"),
		onError: (error) => { errors.push(error); changes.emit("change"); },
		onDecisionsChanged: () => { decisions?.refresh(); changes.emit("change"); },
		onBound(owner, pendingQuestions) {
			if (hub.bindScopedUiOwner(owner)) hub.syncScopedQuestions(owner, pendingQuestions as never);
		},
		onUnbound: (owner) => hub.releaseScopedUiOwner(owner),
		onInstructionQueued: (owner) => hub.releaseScopedQuestions(owner),
		onUiEvent(owner, event) {
			if (hub.handleScopedNativeEvidence(owner, event)) return;
			if (event.type === "question_resolved") hub.handleScopedQuestionResolution(owner, event);
			else hub.handleScopedUiRequest(owner, event);
		},
	});
	decisions = new DecisionService(store, {
		liveBinding: (decision) => hub.decisionLiveBinding(decision),
		sendLive: (decision) => hub.sendDecisionLive(decision),
		dispatchMain: async () => { throw new Error("unexpected_main_dispatch"); },
		dispatchWork: (workId) => work.dispatch(workId),
		reconcile: (decision) => decision.workId !== null ? work.reconcile(decision.workId) : hub.reconcileDecisionMain(decision.ownerConv),
	}, () => changes.emit("change"), { onHistory: (event) => hub.publishStored(event) });
	hub.attachOmo(omo);
	hub.attachDecisions(decisions);
	const http = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => decisions!.handleHttp(req) });
	const until = (label: string, predicate: () => boolean): Promise<void> => {
		if (predicate()) return Promise.resolve();
		return within(new Promise<void>((resolve) => {
			const listener = () => {
				if (!predicate()) return;
				changes.off("change", listener);
				resolve();
			};
			changes.on("change", listener);
		}), label, 3000);
	};
	const sent = (label: string, predicate: (frame: OmoEvent) => boolean): Promise<OmoEvent> => {
		const hit = frames.find(predicate);
		if (hit) return Promise.resolve(hit);
		return within(new Promise<OmoEvent>((resolve) => {
			const listener = (frame: OmoEvent) => {
				if (!predicate(frame)) return;
				outgoing.off("frame", listener);
				resolve(frame);
			};
			outgoing.on("frame", listener);
		}), label, 3000);
	};
	try {
		omo.start();
		await within(ready.promise, "fixture RPC ready", 2000);
		const socket = await connected.promise;
		await within(work.onStatus("ready"), "work router ready", 3000);
		// The work's start command is transmitted and acknowledged; the worker is now running its turn.
		const start = store["listWorkCommands"](created.id)[0]!;
		await sent("start prompt", (frame) => frame.type === "prompt" && frame.clientInputId === start.id);
		await until("start accepted", () => store.getWorkCommand(start.id)?.delivery === "accepted");
		await body({
			store, router: work, workId: created.id, frames, sent, until,
			async push(event) {
				const seen = once(received, "frame", { signal: AbortSignal.timeout(2000) });
				socket.send(JSON.stringify(event));
				await seen;
			},
			async instruct(text) {
				// Main's zgw_work_send, through the real router request path.
				const result = await within(work.request({
					operation: "send", requestKey: JSON.stringify([mainPath, crypto.randomUUID()]), sourceSessionPath: mainPath,
					payload: { work_id: created.id, instructions: text },
				}), "work send", 3000) as { command: { id: string } };
				await sent(`instruct ${text}`, (frame) => frame.type === "prompt" && frame.clientInputId === result.command.id);
				await until(`instruct accepted ${text}`, () => store.getWorkCommand(result.command.id)?.delivery === "accepted");
			},
			request: (path, init) => fetch(`http://127.0.0.1:${http.port}${path}`, { ...init, signal: AbortSignal.timeout(5000) }),
		});
		expect(errors).toEqual([]);
	} finally {
		decisions.stop();
		work.stop();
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
	type: "extension_ui_request", sessionId: WORK_SESSION, id, method: "question", toolCallId: `tool-${id}`,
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

function decisionFor(f: Fixture, requestId: string) {
	const decision = f.store["allDecisions"](`work:${f.workId}`).find((candidate) => candidate.sourceRequestId === requestId);
	if (!decision) throw new Error(`decision_missing:${requestId}`);
	return decision;
}

const prompts = (f: Fixture) => f.frames.filter((frame) => frame.type === "prompt" && frame.sessionId === WORK_SESSION).length;

async function answerAndReceive(f: Fixture, requestId: string): Promise<void> {
	const current = await detail(f, decisionFor(f, requestId).id);
	const answers = { install: { selected: ["Yes"] } };
	const answered = await post(f, current, { mode: "answer", response: { answers } });
	expect({ status: answered.status, body: answered.status === 200 ? null : await answered.json() }).toEqual({ status: 200, body: null });
	const response = await f.sent(`native answer ${requestId}`, (frame) => frame.type === "extension_ui_response" && frame.id === requestId);
	expect(response).toMatchObject({ sessionId: WORK_SESSION, answers });
	await f.push({ type: "question_resolved", sessionId: WORK_SESSION, id: requestId, outcome: "answered", answers, comment: "", unanswered: [] });
	expect(f.store.getDecision(current.id)).toMatchObject({ status: "delivered", reason: "question_receipt" });
}

const released = (requestId: string) => (frame: OmoEvent) => frame.type === "extension_ui_response" && frame.id === requestId &&
	typeof frame.comment === "string" && frame.comment.startsWith("ZGW_QUESTION_OPEN ");

test("main's instruction queued behind a required work question ends its native wait; the question stays open and its late answer reaches the work", async () => {
	await withGateway("blocked-work-question", async (f) => {
		await f.push(question("blocked"));
		const id = decisionFor(f, "blocked").id;
		expect(await detail(f, id)).toMatchObject({ status: "pending", bindingState: "live", deadlineAt: null, allowedActions: ["answer"] });

		await f.instruct("make the card smaller");
		const release = await f.sent("question wait released", released("blocked"));
		expect(release).toMatchObject({ sessionId: WORK_SESSION, answers: {} });
		await f.push({ type: "question_resolved", sessionId: WORK_SESSION, id: "blocked", outcome: "comment-submitted", answers: {}, comment: release.comment, unanswered: ["install"] });
		const waiting = await detail(f, id);
		console.log(`BLOCKED_WORK_QUESTION ${JSON.stringify({ decision: id, status: waiting.status, bindingState: waiting.bindingState, reason: waiting.reason, allowed: waiting.allowedActions })}`);
		expect(waiting).toMatchObject({ status: "pending", bindingState: "closed", reason: "instruction_released", allowedActions: ["resume", "recheck"] });

		const commandsBefore = f.store["listWorkCommands"](f.workId).length;
		const answers = { install: { selected: ["Yes"] } };
		const resumed = await post(f, waiting, { mode: "resume", response: { answers } });
		expect(resumed.status).toBe(200);
		const created = f.store["listWorkCommands"](f.workId).slice(commandsBefore);
		expect(created).toHaveLength(1);
		expect(created[0]).toMatchObject({ kind: "instruct", payload: { decision_id: id, decision_operation: "answer", response: { answers } } });
		await f.sent("answer command prompt", (frame) => frame.type === "prompt" && frame.clientInputId === created[0]!.id);
		expect(f.frames.filter((frame) => frame.type === "extension_ui_response" && frame.id === "blocked")).toHaveLength(1);
	});
}, 20_000);

test("a watcher status request queued behind a required work question does not end its wait", async () => {
	await withGateway("blocked-work-status", async (f) => {
		await f.push(question("status"));
		const id = decisionFor(f, "status").id;
		const command = f.router.requestStatus(f.workId, JSON.stringify(["watcher", crypto.randomUUID()]), "report your status");
		if (!command) throw new Error("status_request_not_created");
		await f.sent("status prompt", (frame) => frame.type === "prompt" && frame.clientInputId === command.id);
		await f.until("status accepted", () => f.store.getWorkCommand(command.id)?.delivery === "accepted");
		expect(f.frames.filter((frame) => frame.type === "extension_ui_response" && frame.id === "status")).toEqual([]);
		expect(await detail(f, id)).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });
		await answerAndReceive(f, "status");
	});
}, 20_000);

test("recheck of a pending required work question is settled by the gateway, not queued behind the blocked turn", async () => {
	await withGateway("blocked-work-recheck", async (f) => {
		await f.push(question("recheck"));
		const id = decisionFor(f, "recheck").id;
		// The binding became unknown (as after an owner reconnect) although the native wait is still pending.
		const before = f.store.getDecision(id)!;
		f.store.setDecisionBinding(id, before.revision, { state: "unknown", reason: "owner_disconnected" });
		// An unknown binding is not a confirmed live wait, so a newer instruction does not end it.
		await f.instruct("a newer instruction");
		expect(f.frames.filter((frame) => frame.type === "extension_ui_response" && frame.id === "recheck")).toEqual([]);
		const stale = await detail(f, id);
		expect(stale.allowedActions).toEqual(["recheck"]);
		const commandsBefore = f.store["listWorkCommands"](f.workId).length;
		const promptsBefore = prompts(f);

		const rechecked = await post(f, stale, { mode: "recheck" });
		expect(rechecked.status).toBe(200);
		const after = await rechecked.json() as DecisionInfo;
		const created = f.store["listWorkCommands"](f.workId).slice(commandsBefore).map((command) => ({ kind: command.kind, payload: command.payload }));
		console.log(`BLOCKED_WORK_RECHECK ${JSON.stringify({ decision: id, status: after.status, reason: after.reason, allowed: after.allowedActions, createdCommands: created.length, createdOperations: created.map((c) => (c.payload as Record<string, unknown>).decision_operation) })}`);
		expect(created).toEqual([]);
		expect(after).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });
		expect(prompts(f)).toBe(promptsBefore);

		await answerAndReceive(f, "recheck");
	});
}, 20_000);

test("an optional work question (with an idle deadline) still asks for a recheck after a newer instruction, routed as a work command", async () => {
	await withGateway("optional-work-question", async (f) => {
		await f.push(question("optional", { deadlineAtMs: Date.now() + 600_000 }));
		const id = decisionFor(f, "optional").id;
		expect((await detail(f, id)).allowedActions).toEqual(["answer"]);
		await f.instruct("a newer instruction");
		const stale = await detail(f, id);
		expect(stale).toMatchObject({ status: "needs_review", reason: "context_changed", allowedActions: ["recheck"] });

		const commandsBefore = f.store["listWorkCommands"](f.workId).length;
		const rechecked = await post(f, stale, { mode: "recheck" });
		expect(rechecked.status).toBe(200);
		const created = f.store["listWorkCommands"](f.workId).slice(commandsBefore);
		expect(created).toHaveLength(1);
		expect(created[0]).toMatchObject({ kind: "instruct", payload: { decision_id: id, decision_operation: "recheck" } });
		await f.sent("recheck prompt", (frame) => frame.type === "prompt" && frame.clientInputId === created[0]!.id);
		await f.until("recheck command accepted", () => f.store.getWorkCommand(created[0]!.id)?.delivery === "accepted");
	});
}, 20_000);
