import { afterEach, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OmoCommandError, type OmoEvent, type OmoStatus } from "../../src/omo/client.ts";
import { Store, type WorkCommand, type WorkItem, type StoredEvent } from "../../src/store.ts";
import { WorkRouter, type WorkRequest, type WorkSessionOwner } from "../../src/work.ts";

const main = "/sessions/main.jsonl";
const token = "unit-owned-secret";
class FakeOmo {
	currentStatus: OmoStatus = "ready";
	readonly calls: { type: string; params: Record<string, unknown> }[] = [];
	readonly sent: Record<string, unknown>[] = [];
	readonly events = new EventEmitter();
	readonly sessions = new Map<string, { sessionId: string; sessionPath: string; status: string; role?: string; conv?: string; workId?: string }>([["main", { sessionId: "main", sessionPath: main, status: "open", role: "main", conv: "main" }]]);
	readonly entries = new Map<string, Record<string, unknown>[]>();
	readonly queues = new Map<string, string[]>();
	openError: Error | null = null;
	openGate: Promise<unknown> | null = null;
	identityGate: Promise<void> | null = null;
	promptGate: Promise<Record<string, unknown>> | null = null;
	promptError: Error | null = null;
	stateHook: (() => void) | null = null;
	modelError: Error | null = null;
	modelGate: Promise<void> | null = null;
	pendingQuestions: OmoEvent[] = [];
	streaming = false;
	private serial = 0;
	async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		this.calls.push({ type, params });
		this.events.emit("command", { type, params });
		if (typeof params.sessionId === "string" && !this.sessions.has(params.sessionId)) throw new OmoCommandError(type, "unknown_session");
		let value: unknown = {};
		if (type === "list_sessions") value = { sessions: [...this.sessions.values()] };
		else if (type === "extension_request" && params.name === "zgw.work_identity") {
			if (this.identityGate) await this.identityGate;
			value = this.sessions.get(String(params.sessionId));
		}
		else if (type === "extension_request" && params.name === "zgw.set_model") {
			if (this.modelGate) await this.modelGate;
			if (this.modelError) throw this.modelError;
		}
		else if (type === "open_session") {
			if (this.openError) throw this.openError;
			if (this.openGate) await this.openGate;
			const existing = [...this.sessions.values()].find((s) => s.sessionPath === params.sessionPath);
			const context = params.context as Record<string, string>;
			const sessionId = existing?.sessionId ?? `worker-${++this.serial}`;
			this.sessions.set(sessionId, { sessionId, sessionPath: String(params.sessionPath), status: "open", role: context.zgw_role, workId: context.zgw_work, conv: context.zgw_conv });
			value = { sessionId, attached: Boolean(existing), state: { pendingQuestions: this.pendingQuestions } };
		} else if (type === "get_entries") value = { entries: this.entries.get(String(params.sessionId)) ?? [] };
		else if (type === "get_state") {
			this.stateHook?.();
			value = { steering: this.queues.get(String(params.sessionId)) ?? [], followUp: [], ordered: [], isStreaming: this.streaming };
		} else if (type === "prompt") {
			if (this.promptError) throw this.promptError;
			value = this.promptGate ? await this.promptGate : { disposition: "started" };
		}
		return value as T;
	}
	send(value: Record<string, unknown>): void { this.sent.push(value); }
	count(type: string): number { return this.calls.filter((c) => c.type === type).length; }
	wait(type: string, count = 1): Promise<void> {
		if (this.count(type) >= count) return Promise.resolve();
		return signal(this.events, "command", () => this.count(type) >= count);
	}
}
function signal(events: EventEmitter, name: string, predicate: () => boolean): Promise<void> {
	return new Promise((resolve, reject) => {
		const listener = () => { if (predicate()) { clearTimeout(timer); events.off(name, listener); resolve(); } };
		const timer = setTimeout(() => { events.off(name, listener); reject(new Error(`missing ${name}`)); }, 2000);
		events.on(name, listener);
	});
}
const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });
function setup(ackTimeoutMs = 30_000) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-unit-"));
	const store = new Store(dir);
	store.createConversation("main", "main"); store.setThread("main", main);
	const omo = new FakeOmo();
	const published: StoredEvent[] = [];
	const errors: unknown[] = [];
	const events = new EventEmitter();
	const bound: { owner: WorkSessionOwner; pending: readonly OmoEvent[] }[] = [];
	const unbound: { owner: WorkSessionOwner; reason: string }[] = [];
	const ui: { owner: WorkSessionOwner; event: OmoEvent }[] = [];
	const lifecycle: string[] = [];
	const router = new WorkRouter(store, omo, { sessionDir: "/sessions", permissionPreset: "read-only", ackTimeoutMs,
		onPublished: (e) => published.push(e), onUpdate: () => events.emit("update"), onError: (e) => errors.push(e),
		onBound: (owner, pending) => { bound.push({ owner, pending }); lifecycle.push("bound"); },
		onUnbound: (owner, reason) => { unbound.push({ owner, reason }); lifecycle.push("unbound"); },
		onUiEvent: (owner, event) => { ui.push({ owner, event }); lifecycle.push("ui"); },
	});
	let storeClosed = false;
	const closeStore = () => {
		if (storeClosed) return;
		storeClosed = true;
		store.close();
	};
	cleanups.push(() => { router.stop(); closeStore(); rmSync(dir, { recursive: true, force: true }); });
	let key = 0;
	const request = (operation: WorkRequest["operation"], payload: Record<string, unknown>, id = `call-${++key}`, sourceSessionPath = main): WorkRequest => ({ operation, payload, sourceSessionPath, requestKey: JSON.stringify([sourceSessionPath, id]) });
	const http = (body: WorkRequest, headers: Record<string, string> = {}, local = true) => router.handleHttp(new Request("http://127.0.0.1/internal/work", { method: "POST", headers: { authorization: `Bearer ${token}`, ...headers }, body: JSON.stringify(body) }), local, token);
	const start = (id?: string) => router.request(request("start", { title: "work", goal: "verify", cwd: "/work", instructions: "do work" }, id)) as Promise<{ work: WorkItem; command: WorkCommand }>;
	return { store, omo, router, published, errors, events, request, http, start, bound, unbound, ui, lifecycle, closeStore };
}
function report(command: WorkCommand, sourceSessionPath: string, kind = "completed", reportId = "report-1") {
	const requestKey = JSON.stringify([sourceSessionPath, reportId]);
	const data = { report_id: requestKey, work_id: command.workId, command_id: command.id, command_seq: command.seq, kind, summary: "result", details: { verified: true } };
	return { requestKey, entry: { id: reportId, type: "custom", customType: "zgw.work_report", data } };
}

test("connection loss before identity validation rejects, while loss after durable acceptance preserves pending", async () => {
	const h = setup();
	const gate = Promise.withResolvers<void>();
	h.omo.identityGate = gate.promise;
	const validating = h.omo.wait("extension_request");
	const body = h.request("start", { title: "boundary", goal: "g", cwd: "/work", instructions: "run" }, "boundary");
	const pending = h.http(body);
	await validating;
	await h.router.onStatus("disconnected");
	gate.resolve();
	const rejected = await pending;
	expect(rejected.status).toBe(503);
	expect(await rejected.json()).toMatchObject({ error: "omo_not_ready" });
	expect(h.store.listWorks("main")).toEqual([]);

	h.omo.identityGate = null;
	await h.router.onStatus("ready");
	const accepted = await h.http(body);
	expect(accepted.status).toBe(200);
	const result = await accepted.json() as { work: WorkItem; command: WorkCommand };
	expect(result.command.delivery).toBe("pending");
	await h.router.onStatus("disconnected");
	expect(h.store.getWorkCommand(result.command.id)?.delivery).toBe("pending");
	expect(h.omo.count("prompt")).toBe(0);
	await h.router.onStatus("ready");
	await h.router.dispatch(result.work.id);
	expect(h.store.listWorkCommands(result.work.id)).toHaveLength(1);
	expect(h.store.getWorkCommand(result.command.id)?.delivery).toBe("accepted");
});

test("a new ready generation cannot authorize a request using an old identity response", async () => {
	const h = setup();
	const gate = Promise.withResolvers<void>();
	h.omo.identityGate = gate.promise;
	const validating = h.omo.wait("extension_request");
	const pending = h.http(h.request("start", { title: "epoch", goal: "g", cwd: "/work", instructions: "run" }));
	await validating;
	await h.router.onStatus("disconnected");
	await h.router.onStatus("ready");
	gate.resolve();
	const response = await pending;
	expect(response.status).toBe(503);
	expect(await response.json()).toMatchObject({ error: "omo_not_ready" });
	expect(h.store.listWorks("main")).toEqual([]);
});

test("shutdown while identity validation is pending never reads the closed Store", async () => {
	const h = setup();
	const gate = Promise.withResolvers<void>();
	h.omo.identityGate = gate.promise;
	const validating = h.omo.wait("extension_request");
	const pending = h.http(h.request("start", { title: "shutdown", goal: "g", cwd: "/work", instructions: "run" }));
	await validating;
	h.router.stop();
	h.closeStore();
	gate.resolve();
	const response = await pending;
	expect(response.status).toBe(503);
	expect(await response.json()).toMatchObject({ error: "work_router_stopped" });
	expect(h.errors).toEqual([]);
	expect(h.omo.count("prompt")).toBe(0);
});

test("ten durable starts return before any open completes, duplicate source keys do not create more work", async () => {
	const h = setup();
	const gate = Promise.withResolvers<void>(); h.omo.openGate = gate.promise;
	const accepted = await Promise.all(Array.from({ length: 10 }, (_, n) => h.start(`start-${n}`)));
	expect(h.store.listWorks("main")).toHaveLength(10);
	expect(accepted.every((r) => r.command.delivery === "pending")).toBe(true);
	expect(h.omo.count("prompt")).toBe(0);
	expect((await h.start("start-0")).work.id).toBe(accepted[0]!.work.id);
	gate.resolve();
	await Promise.all(accepted.map((r) => h.router.dispatch(r.work.id)));
	expect(h.omo.count("prompt")).toBe(10);
	expect(new Set(accepted.map((r) => r.work.sessionPath)).size).toBe(10);
});

test("same request key with changed content conflicts; source keys must bind the caller's path", async () => {
	const h = setup();
	const first = h.request("start", { title: "a", goal: "g", cwd: "/work", instructions: "i" }, "same");
	expect((await h.http(first)).status).toBe(200);
	expect((await h.http({ ...first, payload: { ...first.payload, instructions: "changed" } })).status).toBe(409);
	expect((await h.http({ ...first, requestKey: JSON.stringify(["/wrong", "same"]) })).status).toBe(400);
	expect(h.store.listWorks("main")).toHaveLength(1);
});

test("bearer, even empty Origin, LAN, wrong role and stale source paths are rejected without writes", async () => {
	const h = setup();
	const body = h.request("start", { title: "a", goal: "g", cwd: "/work", instructions: "i" });
	expect((await h.http(body, { authorization: "Bearer wrong" })).status).toBe(401);
	expect((await h.http(body, { origin: "" })).status).toBe(403);
	expect((await h.http(body, {}, false)).status).toBe(404);
	h.omo.sessions.get("main")!.role = "voice";
	expect((await h.http(body)).status).toBe(403);
	h.omo.sessions.get("main")!.role = "main";
	h.store.setThread("main", "/sessions/new-main.jsonl");
	expect((await h.http(body)).status).toBe(403);
	expect(h.store.listWorks("main")).toHaveLength(0);
});

test("typed pre-prompt host_memory_pressure preserves pending and only explicit retry reuses that command", async () => {
	const h = setup();
	class AdmissionError extends OmoCommandError { readonly errorData = { rssMb: 999, retry_after_ms: 1000 }; }
	h.omo.openError = new AdmissionError("open_session", "host_memory_pressure");
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	expect(h.store.getWorkCommand(command.id)).toMatchObject({ delivery: "pending", error: "host_memory_pressure" });
	expect(h.omo.count("prompt")).toBe(0);
	h.omo.openError = null;
	await h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id }));
	await h.router.dispatch(work.id);
	expect(h.store.listWorkCommands(work.id)).toHaveLength(1);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
	await expect(h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id }))).rejects.toThrow("command_not_pending");
	await expect(h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id, instructions: "wrong" }))).rejects.toThrow("invalid_retry");
});

test("same-work transmission serializes only to ACK and reuses the fixed worker path and model", async () => {
	const h = setup();
	h.store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "chosen" }));
	const ack = Promise.withResolvers<Record<string, unknown>>(); h.omo.promptGate = ack.promise;
	const firstPrompt = h.omo.wait("prompt");
	const { work, command } = await h.start();
	const dispatch = h.router.dispatch(work.id);
	await firstPrompt;
	const next = await h.router.request(h.request("send", { work_id: work.id, instructions: "next" })) as { command: WorkCommand };
	expect(h.omo.count("prompt")).toBe(1);
	expect(h.store.getWorkCommand(next.command.id)?.delivery).toBe("pending");
	h.omo.promptGate = null; ack.resolve({ disposition: "started" });
	await dispatch;
	expect(h.omo.count("open_session")).toBe(1);
	expect(h.omo.calls.find((c) => c.type === "open_session")?.params).toMatchObject({ sessionPath: work.sessionPath, kind: "worker", permissionPreset: "read-only", context: { zgw_role: "work", zgw_work: work.id } });
	expect(h.omo.calls.filter((c) => c.type === "prompt").map((c) => JSON.parse(String(c.params.message).slice("ZGW_WORK_COMMAND ".length)).command_id)).toEqual([command.id, next.command.id]);
	expect(h.omo.calls.some((c) => c.type === "extension_request" && c.params.name === "zgw.set_model")).toBe(true);
	expect(h.store.getWork(work.id)?.status).toBe("submitted"); // ACK is not execution or completion.
});

test("lost ACK is unknown, blocks later instructions, and late ACK changes only its original command", async () => {
	const h = setup(20);
	const ack = Promise.withResolvers<Record<string, unknown>>(); h.omo.promptGate = ack.promise;
	const { work, command } = await h.start();
	const firstPrompt = h.omo.wait("prompt");
	const dispatch = h.router.dispatch(work.id); await firstPrompt;
	const next = await h.router.request(h.request("send", { work_id: work.id, instructions: "queued" })) as { command: WorkCommand };
	await dispatch; // The clock is the behavior under test: the ACK bound releases transmission.
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("unknown");
	expect(h.omo.count("prompt")).toBe(1);
	await expect(h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id }))).rejects.toThrow("command_not_pending");
	await expect(h.router.request(h.request("send", { work_id: work.id, instructions: "unsafe" }))).rejects.toThrow("prior_command_unknown");
	const updated = signal(h.events, "update", () => h.store.getWorkCommand(command.id)?.delivery === "accepted");
	ack.resolve({ disposition: "steered" }); await updated;
	expect(h.store.getWorkCommand(next.command.id)?.delivery).toBe("pending");
	expect(h.omo.count("prompt")).toBe(1);
});

test("queue and history are positive evidence; unrelated strings and absence never replay an unknown", async () => {
	const h = setup();
	h.omo.promptError = new Error("omo_disconnected");
	const { work, command } = await h.start(); await h.router.dispatch(work.id);
	const prompt = h.omo.calls.find((c) => c.type === "prompt")!;
	const sid = String(prompt.params.sessionId);
	h.omo.entries.set(sid, [{ id: "misleading", type: "message", message: { role: "assistant", content: String(prompt.params.message) } }]);
	await h.router.reconcile(work.id);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("unknown");
	expect(h.omo.count("prompt")).toBe(1);
	h.omo.queues.set(sid, [String(prompt.params.message)]);
	await h.router.reconcile(work.id);
	expect(h.store.getWorkCommand(command.id)).toMatchObject({ delivery: "accepted", disposition: "command_envelope" });
});

test("explicit supersede refuses a live queued envelope, then replaces rather than retries unknown", async () => {
	const h = setup();
	h.omo.promptError = new Error("lost");
	const { work, command } = await h.start(); await h.router.dispatch(work.id);
	const prompt = h.omo.calls.find((c) => c.type === "prompt")!;
	const sid = String(prompt.params.sessionId);
	h.omo.queues.set(sid, [String(prompt.params.message)]);
	const replacement = h.request("send", { work_id: work.id, instructions: "confirmed replacement", supersedes_command_id: command.id });
	await expect(h.router.request(replacement)).rejects.toThrow("superseded_command_in_live_queue");
	h.omo.queues.set(sid, []); h.omo.promptError = null;
	const accepted = await h.router.request(replacement) as { command: WorkCommand };
	await h.router.dispatch(work.id);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("superseded");
	expect(h.store.getWorkCommand(accepted.command.id)?.delivery).toBe("accepted");
	expect((await h.router.request(replacement) as { command: WorkCommand }).command.id).toBe(accepted.command.id);
	expect(h.store.listWorkCommands(work.id)).toHaveLength(2);
});

test("report HTTP binds entry ID, report ID, work owner and exact command seq, then dedupes history recovery", async () => {
	const h = setup();
	const { work, command } = await h.start(); await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	const r = report(command, work.sessionPath);
	h.omo.entries.set(sid, [r.entry]);
	const body = h.request("report", { work_id: work.id, entry_id: r.entry.id, report: r.entry.data }, "report-1", work.sessionPath);
	expect((await h.http({ ...body, payload: { ...body.payload, entry_id: "forged" } })).status).toBe(409);
	expect((await h.http(body)).status).toBe(200);
	expect(h.store.getWork(work.id)?.status).toBe("completed");
	await h.router.reconcile(work.id);
	expect(h.store.listWorkUpdates(work.id)).toHaveLength(1);
	expect(h.store.getWork(work.id)?.omoCursor).toBe(r.entry.id);
	const foreign = await h.start("foreign");
	expect((await h.http({ ...body, payload: { ...body.payload, work_id: foreign.work.id } })).status).toBe(403);
	const invalid = report(command, work.sessionPath, "completed", "invalid"); invalid.entry.data.command_id = "another-command";
	h.omo.entries.set(sid, [invalid.entry]);
	expect((await h.http(h.request("report", { work_id: work.id, entry_id: "invalid", report: invalid.entry.data }, "invalid", work.sessionPath))).status).toBe(409);
});

test("stale reports and stale runtime events do not complete a newer instruction", async () => {
	const h = setup();
	const { work, command } = await h.start(); await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	await h.router.request(h.request("send", { work_id: work.id, instructions: "new instruction" }));
	h.omo.entries.set(sid, [report(command, work.sessionPath).entry]);
	await h.router.reconcile(work.id);
	expect(h.store.getWork(work.id)?.status).toBe("submitted");
	expect(h.router.onEvent({ type: "agent_settled", sessionId: "stale-runtime" })).toBe(false);
	expect(h.router.onEvent({ type: "session_parked", sessionId: sid })).toBe(true);
	h.omo.sessions.delete(sid);
	await h.router.reconcile(work.id);
	expect(h.omo.calls.filter((c) => c.type === "open_session").map((c) => c.params.sessionPath)).toEqual([work.sessionPath, work.sessionPath]);
});

test("interrupt ACK and settled do not claim cancellation; only worker cleanup report does", async () => {
	const h = setup();
	const { work } = await h.start(); await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	h.router.onEvent({ type: "extension_ui_request", method: "select", id: "permission", sessionId: sid });
	const cancelled = await h.router.request(h.request("cancel", { work_id: work.id, reason: "stop", mode: "interrupt" })) as { command: WorkCommand };
	await h.router.dispatch(work.id);
	expect(h.omo.count("abort")).toBe(1);
	expect(h.omo.sent).toContainEqual({ type: "extension_ui_response", id: "permission", sessionId: sid, cancelled: true });
	expect(h.store.getWork(work.id)?.status).not.toBe("cancelled");
	expect(h.store.getWorkCommand(cancelled.command.id)?.disposition).toBe("turn_aborted_cleanup_unconfirmed");
});

test("cooperative cancellation is a steer command and publish emits precisely the committed event once", async () => {
	const h = setup();
	const { work } = await h.start(); await h.router.dispatch(work.id);
	const cancel = await h.router.request(h.request("cancel", { work_id: work.id, reason: "cleanup" })) as { command: WorkCommand };
	await h.router.dispatch(work.id);
	expect(h.omo.count("abort")).toBe(0);
	const update = h.store.recordWorkUpdate(work.id, { sourceKey: "cleaned", kind: "cancelled", commandSeq: cancel.command.seq, summary: "cleaned", details: { remaining: [] } });
	const publish = h.request("publish", { update_ids: [update.id], text: "Result" });
	await h.router.request(publish); await h.router.request(publish);
	expect(h.published).toHaveLength(1);
	expect(h.published[0]?.seq).toBe(h.store.getWorkUpdate(update.id)?.reportedEventSeq ?? -1);
	expect(h.store.recentEvents("main")).toHaveLength(1);
});

test("gateway restart reconciles sending to unknown without a prompt; cold reopen is not resumption", async () => {
	const h = setup();
	const { work, command } = await h.start();
	h.store.setWorkCommandDelivery(command.id, "sending");
	await h.router.onStatus("disconnected");
	await h.router.onStatus("ready");
	await h.router.dispatch(work.id);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("unknown");
	expect(h.omo.count("prompt")).toBe(0);
	expect(h.omo.calls.find((c) => c.type === "open_session")?.params.sessionPath).toBe(work.sessionPath);
});

test("late ACK during supersede validation rejects before accepting a replacement command", async () => {
	const h = setup();
	const { work, command } = await h.start();
	h.store.setWorkCommandDelivery(command.id, "sending");
	h.store.setWorkCommandDelivery(command.id, "unknown");
	h.omo.stateHook = () => h.store.setWorkCommandDelivery(command.id, "accepted", { disposition: "late_ack" });
	await expect(h.router.request(h.request("send", {
		work_id: work.id, instructions: "replacement", supersedes_command_id: command.id,
	}))).rejects.toThrow("invalid_supersede");
	expect(h.store.listWorkCommands(work.id)).toHaveLength(1);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
});

test("a current completion receipt does not hide an earlier unknown command", async () => {
	const h = setup();
	h.omo.promptError = new Error("lost");
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const next = h.store.addWorkCommand(work.id, {
		kind: "instruct", requestKey: "already-queued", sourceSessionPath: main, payload: { instructions: "next" },
	});
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	h.omo.entries.set(sid, [report(next, work.sessionPath).entry]);
	await expect(h.router.reconcile(work.id)).rejects.toThrow("unresolved_work_commands");
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("unknown");
	expect(h.store.getWorkCommand(next.id)?.delivery).toBe("accepted");
	expect(h.store.getWork(work.id)?.status).not.toBe("completed");
});

test("only an acknowledged current open binds authority, before snapshot and buffered UI delivery", async () => {
	const h = setup();
	const gate = Promise.withResolvers<void>();
	h.omo.openGate = gate.promise;
	const frame: OmoEvent = {
		type: "extension_ui_request", sessionId: "worker-1", id: "permission", method: "select",
		scope: "work:forged", conv: "forged", options: ["Allow once", "Deny"],
	};
	h.omo.pendingQuestions = [{ type: "extension_ui_request", id: "question", method: "question", questions: [] }];
	const opened = h.omo.wait("open_session");
	const { work } = await h.start();
	const dispatch = h.router.dispatch(work.id);
	await opened;
	expect(h.router.onEvent(frame)).toBe(false);
	expect(h.router.onEvent({ ...frame, sessionId: "unrelated" })).toBe(false);
	expect(h.bound).toEqual([]);
	expect(h.ui).toEqual([]);
	gate.resolve();
	await dispatch;
	expect(h.bound).toHaveLength(1);
	expect(h.bound[0]?.owner).toEqual({
		conv: "main", scope: `work:${work.id}`, sessionId: "worker-1", sessionPath: work.sessionPath,
	});
	expect(h.bound[0]?.pending).toEqual(h.omo.pendingQuestions);
	expect(h.ui).toHaveLength(1);
	expect(h.ui[0]?.owner).toBe(h.bound[0]?.owner);
	expect(h.ui[0]?.event).toBe(frame);
	expect(h.lifecycle).toEqual(["bound", "ui"]);
});

test("disconnect during open prevents stale ACK authority and readiness blocks reconciliation", async () => {
	const h = setup();
	const gate = Promise.withResolvers<void>();
	h.omo.openGate = gate.promise;
	const opened = h.omo.wait("open_session");
	const { work, command } = await h.start();
	const dispatch = h.router.dispatch(work.id);
	await opened;
	h.router.onEvent({ type: "extension_ui_request", sessionId: "worker-1", id: "stale", method: "select" });
	await h.router.onStatus("disconnected");
	gate.resolve();
	await dispatch;
	expect(h.bound).toEqual([]);
	expect(h.ui).toEqual([]);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("pending");
	expect(h.omo.count("prompt")).toBe(0);
	const opens = h.omo.count("open_session");
	await expect(h.router.reconcile(work.id)).rejects.toThrow("omo_not_ready");
	expect(h.omo.count("open_session")).toBe(opens);
	expect(h.router.onEvent({ type: "extension_ui_request", sessionId: "worker-1", id: "late", method: "select" })).toBe(false);
});

test("release callbacks identify the exact invalidated handle and stale closes cannot release its replacement", async () => {
	const h = setup();
	const { work } = await h.start();
	await h.router.dispatch(work.id);
	const old = h.bound[0]!.owner;
	h.router.onEvent({ type: "session_parked", sessionId: old.sessionId });
	expect(h.unbound).toEqual([{ owner: old, reason: "parked" }]);
	h.omo.sessions.delete(old.sessionId);
	await h.router.reconcile(work.id);
	const current = h.bound[1]!.owner;
	expect(current.sessionPath).toBe(old.sessionPath);
	expect(current.sessionId).not.toBe(old.sessionId);
	expect(h.router.onEvent({ type: "session_closed", sessionId: old.sessionId })).toBe(false);
	expect(h.unbound).toHaveLength(1);
	h.router.stop();
	expect(h.unbound.at(-1)).toEqual({ owner: current, reason: "stopped" });
	expect(h.router.onEvent({ type: "extension_ui_request", sessionId: current.sessionId, id: "after-stop", method: "select" })).toBe(false);
});

for (const lifecycle of ["session_closed", "session_parked"] as const) {
	test(`${lifecycle} during model preparation discards the handle and UI, then recovers the same path without consuming the pending command`, async () => {
		const h = setup();
		h.store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "selected" }));
		const gate = Promise.withResolvers<void>();
		h.omo.modelGate = gate.promise;
		h.omo.pendingQuestions = [{
			type: "extension_ui_request", id: "old-snapshot", method: "question", questions: [],
		}];
		const modelStarted = signal(h.omo.events, "command", () =>
			h.omo.calls.some((call) => call.type === "extension_request" && call.params.name === "zgw.set_model"));
		let flight: Promise<void> | undefined;
		try {
			const { work, command } = await h.start();
			flight = h.router.dispatch(work.id);
			await modelStarted;
			const modelCall = h.omo.calls.find((call) => call.type === "extension_request" && call.params.name === "zgw.set_model");
			if (!modelCall || typeof modelCall.params.sessionId !== "string") throw new Error("missing_model_session");
			const oldSessionId = modelCall.params.sessionId;
			const staleUi: OmoEvent = {
				type: "extension_ui_request", sessionId: oldSessionId,
				id: "permission-before-invalidation", method: "select", options: ["Allow once", "Deny"],
			};

			expect(h.router.onEvent(staleUi)).toBe(false);
			// An unrelated event must not create a tombstone for a future opening.
			expect(h.router.onEvent({ type: lifecycle, sessionId: "worker-2", reason: "error" })).toBe(false);
			h.omo.sessions.delete(oldSessionId);
			expect(h.router.onEvent({ type: lifecycle, sessionId: oldSessionId, reason: "error" })).toBe(true);
			expect(h.router.onEvent({ ...staleUi, id: "permission-after-invalidation" })).toBe(true);
			expect(h.bound).toEqual([]);
			expect(h.ui).toEqual([]);
			expect(h.unbound).toEqual([]);
			expect(h.store.getWorkCommand(command.id)?.delivery).toBe("pending");

			gate.resolve();
			await flight;
			expect(h.bound).toEqual([]);
			expect(h.ui).toEqual([]);
			expect(h.unbound).toEqual([]);
			expect(h.omo.sent).toEqual([]);
			expect(h.omo.count("prompt")).toBe(0);
			expect(h.store.getWorkCommand(command.id)).toMatchObject({
				delivery: "pending", acceptedAt: null, error: "stale_open_session",
			});
			expect(h.store.getWork(work.id)?.status).toBe("submitted");
			// The completed attempt no longer retains lifecycle tracking.
			expect(h.router.onEvent({ type: lifecycle, sessionId: oldSessionId, reason: "error" })).toBe(false);

			h.omo.modelGate = null;
			h.omo.pendingQuestions = [];
			await h.router.reconcile(work.id);
			expect(h.omo.calls.filter((call) => call.type === "open_session").map((call) => call.params.sessionPath))
				.toEqual([work.sessionPath, work.sessionPath]);
			expect(h.omo.calls.filter((call) => call.type === "extension_request" && call.params.name === "zgw.set_model")).toHaveLength(2);
			expect(h.bound).toHaveLength(1);
			const recovered = h.bound[0]!.owner;
			expect(recovered).toEqual({
				conv: "main", scope: `work:${work.id}`, sessionId: "worker-2", sessionPath: work.sessionPath,
			});
			expect(h.bound[0]?.pending).toEqual([]);
			expect(h.ui).toEqual([]);
			expect(h.unbound).toEqual([]);
			expect(h.omo.count("prompt")).toBe(0);
			expect(h.store.getWorkCommand(command.id)?.delivery).toBe("pending");

			await h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id }));
			await h.router.dispatch(work.id);
			expect(h.store.listWorkCommands(work.id)).toHaveLength(1);
			expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
			expect(h.omo.calls.filter((call) => call.type === "prompt").map((call) => call.params.sessionId))
				.toEqual([recovered.sessionId]);
			expect(h.router.onEvent({ type: lifecycle, sessionId: oldSessionId, reason: "error" })).toBe(false);
			expect(h.unbound).toEqual([]);
			expect(h.errors).toEqual([]);
		} finally {
			gate.resolve();
			await flight;
		}
	});
}

test("a failed saved-model application is retried before binding or prompting an attached session", async () => {
	const h = setup();
	h.store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "selected" }));
	h.omo.modelError = new Error("model unavailable");
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("pending");
	expect(h.bound).toEqual([]);
	expect(h.omo.count("prompt")).toBe(0);
	h.omo.modelError = null;
	await h.router.dispatch(work.id);
	expect(h.omo.calls.filter((call) => call.type === "extension_request" && call.params.name === "zgw.set_model")).toHaveLength(2);
	expect(h.bound).toHaveLength(1);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
	expect(h.omo.count("prompt")).toBe(1);
});

test("agent_start and unexpected loss persist observations; live-state recovery does not replay", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	expect(h.router.onEvent({ type: "agent_start", sessionId: sid })).toBe(true);
	expect(h.store.getWork(work.id)?.status).toBe("running");
	expect(h.router.onEvent({ type: "agent_start", sessionId: "stale" })).toBe(false);
	await h.router.onStatus("disconnected");
	expect(h.store.getWork(work.id)?.status).toBe("unknown");
	expect(h.store.listWorkUpdates(work.id).at(-1)?.details).toMatchObject({ previousStatus: "running" });
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
	h.omo.streaming = true;
	await h.router.onStatus("ready");
	expect(h.store.getWork(work.id)?.status).toBe("running");
	expect(h.omo.count("prompt")).toBe(1);
});

test("parking preserves waiting; same-path reopen and stale events neither fail nor resume work", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	h.store.recordWorkUpdate(work.id, {
		sourceKey: "waiting", kind: "waiting", commandSeq: command.seq, summary: "external wait", details: {},
	});
	h.router.onEvent({ type: "session_parked", sessionId: sid });
	expect(h.store.getWork(work.id)?.status).toBe("waiting");
	h.omo.sessions.delete(sid);
	await h.router.reconcile(work.id);
	expect(h.store.getWork(work.id)?.status).toBe("waiting");
	expect(h.omo.count("prompt")).toBe(1);
	expect(h.omo.calls.filter((c) => c.type === "open_session").map((c) => c.params.sessionPath)).toEqual([work.sessionPath, work.sessionPath]);
	expect(h.router.onEvent({ type: "agent_start", sessionId: sid })).toBe(false);
	expect(h.store.getWork(work.id)?.status).toBe("waiting");
});

test("unexpected session closure marks unfinished work unknown but preserves completed results", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	h.router.onEvent({ type: "agent_start", sessionId: sid });
	h.router.onEvent({ type: "session_closed", sessionId: sid, reason: "error" });
	expect(h.store.getWork(work.id)?.status).toBe("unknown");
	h.store.recordWorkUpdate(work.id, {
		sourceKey: "verified-terminal", kind: "completed", commandSeq: command.seq, summary: "verified", details: {},
	});
	await h.router.reconcile(work.id);
	h.router.onEvent({ type: "agent_start", sessionId: sid });
	await h.router.onStatus("disconnected");
	expect(h.store.getWork(work.id)?.status).toBe("completed");
});
