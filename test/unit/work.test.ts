import { afterEach, expect, setSystemTime, spyOn, test } from "bun:test";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OmoCommandError, type OmoClient, type OmoEvent, type OmoStatus } from "../../src/omo/client.ts";
import { DialogGate, scopedActionId } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import { Hub, type ScopedQuestionFrame } from "../../src/hub.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store, type WorkCommand, type WorkItem, type StoredEvent, type WorkUpdate } from "../../src/store.ts";
import { WorkRouter, type WorkRequest, type WorkRouterOptions, type WorkSessionOwner } from "../../src/work.ts";
import taskControl from "../../host/omo-bridge/task-control.ts";
import { OmoCheckScheduler } from "../../src/omo-check.ts";
import { ReplyNotifications, type NativeReplyObserver } from "../../src/reply-notifications.ts";
import { judge, newLive, WorkWatcher } from "../../src/work-watch.ts";
import { systemWorkWorktreeDeps, systemWorktreeDeps } from "../../src/housekeeping/collectors/worktree.ts";
import { createHousekeeping } from "../../src/housekeeping/engine.ts";
import { registry, type RegistryDeps } from "../../src/housekeeping/registry.ts";

const main = "/sessions/main.jsonl";
const token = "unit-owned-secret";

/** Real omo links each appended entry to the previous one and answers `since` strictly after that id. */
function nativeEntries(entries: Record<string, unknown>[], since: unknown): { entries: Record<string, unknown>[]; leafId: string | null } {
	const linked: Record<string, unknown>[] = entries.map((entry, index) => ({ parentId: index === 0 ? null : entries[index - 1]?.id ?? null, ...entry }));
	const leafId = (linked.at(-1)?.id as string | undefined) ?? null;
	if (since === undefined) return { entries: linked, leafId };
	const at = linked.findIndex((entry) => entry.id === since);
	if (at < 0) throw new OmoCommandError("get_entries", `Entry not found: ${String(since)}`);
	return { entries: linked.slice(at + 1), leafId };
}

class FakeOmo {
	currentStatus: OmoStatus = "ready";
	readonly calls: { type: string; params: Record<string, unknown> }[] = [];
	readonly sent: Record<string, unknown>[] = [];
	readonly events = new EventEmitter();
	readonly sessions = new Map<string, { sessionId: string; sessionPath: string; status: string; role?: string; conv?: string; workId?: string }>([["main", { sessionId: "main", sessionPath: main, status: "open", role: "main", conv: "main" }]]);
	readonly entries = new Map<string, Record<string, unknown>[]>();
	readonly queues = new Map<string, string[]>();
	readonly models = new Map<string, unknown>();
	openError: Error | null = null;
	openGate: Promise<unknown> | null = null;
	identityGate: Promise<void> | null = null;
	promptGate: Promise<Record<string, unknown>> | null = null;
	customGate: Promise<void> | null = null;
	customHistory = true;
	entriesGate: Promise<void> | null = null;
	promptError: Error | null = null;
	stateHook: (() => void) | null = null;
	stateOverride: Record<string, unknown> | null = null;
	modelError: Error | null = null;
	/** The answer to `omo.task.list`: a value, a refusal, or "never" (no answer). Null: an OMO without that request. */
	taskList: Record<string, unknown> | Error | "never" | null = null;
	pendingQuestions: OmoEvent[] = [];
	/** Bug 453: the session's open dialogs in open_session and get_state; null like an engine that does not list them. */
	pendingDialogs: OmoEvent[] | null = null;
	/** Bug 426: the reply to an extension_ui_response command fails with this; the answered-request ledger of get_state. */
	uiResponseError: Error | null = null;
	answered: { uiRequestId: string; answerId?: string }[] = [];
	/** Bug 343: the session lifecycle get_state reports. */
	lifecycle: { state: string; waitingOn?: unknown } | null = null;
	/** Every command's result promise, in call order; awaiting one runs the callers' own handlers first. */
	readonly results: Promise<unknown>[] = [];
	streaming = false;
	persisted = false;
	/** The sessions this connection is attached to. Null: an engine before 5.1.188, which serves every connection (senpi#7598). */
	attached: Set<string> | null = null;
	private serial = 0;
	command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		const result = this.run<T>(type, params);
		this.results.push(result);
		return result;
	}
	private async run<T>(type: string, params: Record<string, unknown>): Promise<T> {
		this.calls.push({ type, params });
		this.events.emit("command", { type, params });
		if (typeof params.sessionId === "string" && !this.sessions.has(params.sessionId)) throw new OmoCommandError(type, "unknown_session");
		if (type === "extension_request" && this.attached?.has(String(params.sessionId)) === false) throw new OmoCommandError(type, "session_not_attached");
		if (type === "attach_session" && params.durableSessionId !== `durable-${params.sessionId}`) throw new OmoCommandError(type, "session_identity_mismatch");
		if (type === "attach_session") this.attached?.add(String(params.sessionId));
		if (type === "release_attachment") this.attached?.delete(String(params.sessionId));
		let value: unknown = {};
		if (type === "list_sessions") value = { sessions: [...this.sessions.values()].map((session) => ({ ...session, durableSessionId: `durable-${session.sessionId}` })) };
		else if (type === "extension_request" && params.name === "zgw.continuity_readiness") {
			value = {
				version: 1, status: "ready", sessionId: `durable-${params.sessionId}`,
				sessionPath: this.sessions.get(String(params.sessionId))?.sessionPath,
			};
		}
		else if (type === "extension_request" && params.name === "zgw.work_identity") {
			if (this.identityGate) await this.identityGate;
			value = this.sessions.get(String(params.sessionId));
		}
		else if (type === "extension_request" && params.name === "omo.task.list") {
			if (this.taskList === null) throw new OmoCommandError(type, "Unknown extension RPC request: omo.task.list");
			if (this.taskList instanceof Error) throw this.taskList;
			if (this.taskList === "never") await new Promise<never>(() => {});
			value = this.taskList;
		}
		else if (type === "extension_request" && params.name === "zgw.set_model") {
			if (this.modelError) throw this.modelError;
			this.models.set(this.sessions.get(String(params.sessionId))?.sessionPath ?? "", params.data);
		}
		else if (type === "open_session") {
			if (params.kind === "worker" && this.openError) throw this.openError;
			if (this.openGate) await this.openGate;
			const existing = [...this.sessions.values()].find((s) => s.sessionPath === params.sessionPath);
			const context = params.context as Record<string, string>;
			const sessionId = existing?.sessionId ?? `worker-${++this.serial}`;
			if (!existing && !this.persisted && params.provider && params.modelId) {
				if (this.modelError) throw this.modelError;
				this.models.set(String(params.sessionPath), { provider: params.provider, modelId: params.modelId });
			}
			this.sessions.set(sessionId, { sessionId, sessionPath: String(params.sessionPath), status: "open", role: context.zgw_role, workId: context.zgw_work, conv: context.zgw_conv });
			this.attached?.add(sessionId);
			value = { sessionId, attached: Boolean(existing), state: {
				sessionId: `durable-${sessionId}`,
				pendingQuestions: this.pendingQuestions, isStreaming: this.streaming, autoCompactionEnabled: true,
				...(this.pendingDialogs ? { pendingDialogs: this.pendingDialogs } : {}),
			} };
		} else if (type === "get_entries") {
			if (this.entriesGate) await this.entriesGate;
			value = nativeEntries(this.entries.get(String(params.sessionId)) ?? [], params.since);
		}
		else if (type === "extension_ui_response") {
			if (this.uiResponseError) throw this.uiResponseError;
			value = { disposition: "applied" };
		}
		else if (type === "get_state") {
			this.stateHook?.();
			value = this.stateOverride ?? {
				sessionId: `durable-${params.sessionId}`,
				sessionFile: this.sessions.get(String(params.sessionId))?.sessionPath,
				steering: this.queues.get(String(params.sessionId)) ?? [], followUp: [], ordered: [], isStreaming: this.streaming,
				isCompacting: false, isBashRunning: false, pendingMessageCount: this.queues.get(String(params.sessionId))?.length ?? 0,
				retryAttempt: 0, thinkingLevel: "high", pendingQuestions: this.pendingQuestions,
				answeredUiRequests: this.answered, ...(this.lifecycle ? { lifecycle: this.lifecycle } : {}),
				...(this.pendingDialogs ? { pendingDialogs: this.pendingDialogs } : {}),
			};
		} else if (type === "prompt") {
			if (this.promptError) throw this.promptError;
			value = this.promptGate ? await this.promptGate : { disposition: "started" };
		} else if (type === "send_custom_message") {
			const sessionId = String(params.sessionId);
			const entries = this.entries.get(sessionId) ?? [];
			if (this.customHistory) entries.push({
				id: `custom-${this.calls.length}`, type: "custom_message",
				customType: params.customType, content: params.content, details: params.details,
			});
			this.entries.set(sessionId, entries);
			if (this.customGate) await this.customGate;
		} else if (type === "close_session") {
			this.sessions.delete(String(params.sessionId));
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
function setup(ackTimeoutMs = 30_000, integrateHub = false, integrateDecisions = false, replies?: NativeReplyObserver, extra: Partial<WorkRouterOptions> = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-unit-"));
	const store = new Store(dir);
	store.createConversation("main", "main"); store.setThread("main", main);
	const omo = new FakeOmo();
	const published: StoredEvent[] = [];
	const errors: unknown[] = [];
	const events = new EventEmitter();
	const mainEvents: Envelope[] = [];
	const publicationDelivery = { drop: false };
	const hub = integrateHub ? new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
		cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko",
		workNotificationAckMs: ackTimeoutMs,
	}, (event) => { mainEvents.push(event); events.emit("main", event); }) : null;
	hub?.attachOmo(omo as unknown as OmoClient);
	const mainReady = hub?.onOmoStatus("ready") ?? Promise.resolve(0);
	const bound: { owner: WorkSessionOwner; pending: readonly OmoEvent[] }[] = [];
	const unbound: { owner: WorkSessionOwner; reason: string }[] = [];
	const ui: { owner: WorkSessionOwner; event: OmoEvent }[] = [];
	const lifecycle: string[] = [];
	let decisions: DecisionService | null = null;
	const sessionDir = replies ? join(dir, "sessions") : "/sessions";
	if (replies) mkdirSync(sessionDir);
	const router = new WorkRouter(store, omo, { sessionDir, permissionPreset: "read-only", ackTimeoutMs,
		replies,
		onPublished: (e) => {
			published.push(e);
			if (!publicationDelivery.drop) hub?.publishStored(e);
		},
		onUpdate: (work) => {
			hub?.publishActivity(work.ownerConv);
			void hub?.notifyWorkUpdates(work.ownerConv);
			events.emit("update");
		},
		onError: (e) => errors.push(e),
		onDecisionsChanged: () => decisions?.refresh(),
		onDialogAnswers: (owner, receipts) => decisions?.dialogAnswersReceived(owner, receipts),
		...(hub ? { mainLedger: (conv: string, sessionId: string) => hub.mainLedger(conv, sessionId) } : {}),
		onBound: (owner, pending) => {
			bound.push({ owner, pending }); lifecycle.push("bound");
			if (hub?.bindScopedUiOwner(owner)) hub.syncScopedQuestions(owner, pending as unknown as readonly ScopedQuestionFrame[]);
		},
		onUnbound: (owner, reason) => {
			unbound.push({ owner, reason }); lifecycle.push("unbound");
			hub?.releaseScopedUiOwner(owner);
		},
		onUiEvent: (owner, event) => {
			ui.push({ owner, event }); lifecycle.push("ui");
			if (event.type === "question_resolved") hub?.handleScopedQuestionResolution(owner, event);
			else hub?.handleScopedUiRequest(owner, event);
		},
		...extra,
	});
	if (hub && integrateDecisions) {
		decisions = new DecisionService(store, {
			liveBinding: (decision) => hub.decisionLiveBinding(decision),
			sendLive: (decision) => hub.sendDecisionLive(decision),
			dispatchWork: (workId) => router.dispatch(workId),
			dispatchMain: (input) => hub.dispatchDecisionMain(input),
			reconcile: (decision) => decision.workId !== null && store.getWork(decision.workId)?.sessionPath === decision.sourceSessionPath
				? router.reconcile(decision.workId) : hub.reconcileDecisionMain(decision.ownerConv),
		}, () => {}, { onHistory: (event) => hub.publishStored(event) });
		hub.attachDecisions(decisions);
	}
	let storeClosed = false;
	const closeStore = () => {
		if (storeClosed) return;
		storeClosed = true;
		store.close();
	};
	cleanups.push(() => {
		router.stop();
		decisions?.stop();
		if (!storeClosed) void hub?.onOmoStatus("disconnected");
		closeStore();
		rmSync(dir, { recursive: true, force: true });
	});
	let key = 0;
	const request = (operation: WorkRequest["operation"], payload: Record<string, unknown>, id = `call-${++key}`, sourceSessionPath = main): WorkRequest => ({ operation, payload, sourceSessionPath, requestKey: JSON.stringify([sourceSessionPath, id]) });
	const http = (body: WorkRequest, headers: Record<string, string> = {}, local = true) => router.handleHttp(new Request("http://127.0.0.1/internal/work", { method: "POST", headers: { authorization: `Bearer ${token}`, ...headers }, body: JSON.stringify(body) }), local, token);
	const start = (id?: string) => router.request(request("start", { title: "work", goal: "verify", cwd: "/work", instructions: "do work" }, id)) as Promise<{ work: WorkItem; command: WorkCommand }>;
	return {
		store, omo, router, published, errors, events, request, http, start, bound, unbound, ui, lifecycle, closeStore,
		dir, hub, mainEvents, mainReady, publicationDelivery, decisions: () => decisions,
	};
}

function notificationWorkRig() {
	let replies: ReplyNotifications<object> | undefined;
	const t = setup(30_000, false, false, {
		settings: () => replies?.settings() ?? { mode: "inbox-only" },
		revision: () => replies?.revision() ?? "0",
		observe: (...args) => replies?.observe(...args),
	});
	const sent: import("../../src/protocol.ts").ReplyNotification[] = [];
	replies = new ReplyNotifications(t.store, (_connection, notification) => sent.push(notification));
	replies.connectDevice({}, "phone");
	return { ...t, replies, sent, persist(sessionId: string) {
		const path = t.omo.sessions.get(sessionId)?.sessionPath;
		if (!path) throw new Error("missing_session_path");
		writeFileSync(path, [{ type: "session", id: `durable-${sessionId}` }, ...(t.omo.entries.get(sessionId) ?? [])]
			.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
	} };
}

test("work native completion collects every message with durable work attribution before turn settlement", async () => {
	// Given: an enabled currently bound work.
	const t = notificationWorkRig();
	const { work } = await t.start();
	await t.router.dispatch(work.id);
	await t.router.notificationBaseline();
	t.replies.setMode("all-replies");
	const sid = t.bound.at(-1)?.owner.sessionId;
	if (!sid) throw new Error("missing_work_binding");
	const entries = ["a", "b", "c"].map((id) => ({
		id, type: "message", message: { role: "assistant", content: "same", stopReason: id === "c" ? "stop" : "toolUse" },
	}));
	// When: native emits each completed message in the same still-running turn.
	t.omo.entries.set(sid, entries);
	for (const entry of entries) {
		t.router.onEvent({ type: "message_end", sessionId: sid, message: entry.message });
		t.router.onEvent({ type: "entry_appended", sessionId: sid, entry });
	}
	// Then: the current work owns each occurrence, without text-based collapse.
	expect(t.sent.map((n) => ({ text: n.text, workId: n.workId, conv: n.conv }))).toEqual(
		entries.map(() => ({ text: "same", workId: work.id, conv: "main" })),
	);
	expect(new Set(t.sent.map((n) => n.id)).size).toBe(3);
	await t.router.reconcile(work.id);
	expect(t.sent).toHaveLength(3);
	expect(t.errors).toEqual([]);
});

test("work recovery captures enabled downtime text and excludes aborted error and non-assistant entries", async () => {
	// Given: a bound enabled work with no messages yet.
	const t = notificationWorkRig();
	const { work } = await t.start();
	await t.router.dispatch(work.id);
	await t.router.notificationBaseline();
	t.replies.setMode("all-replies");
	const sid = t.bound.at(-1)?.owner.sessionId;
	if (!sid) throw new Error("missing_work_binding");
	await t.router.onStatus("disconnected");
	t.omo.entries.set(sid, [
		{ id: "tool-use", type: "message", message: { role: "assistant", content: "same", stopReason: "toolUse" } },
		{ id: "abort", type: "message", message: { role: "assistant", content: "partial", stopReason: "aborted" } },
		{ id: "error", type: "message", message: { role: "assistant", content: "partial", stopReason: "stop", errorMessage: "failed" } },
		{ id: "user", type: "message", message: { role: "user", content: "input" } },
		{ id: "tool", type: "message", message: { role: "toolResult", content: "output" } },
		{ id: "final", type: "message", message: { role: "assistant", content: "same", stopReason: "stop" } },
	]);
	// When: the router recovers the current acknowledged binding.
	await t.router.onStatus("ready");
	// Then: both genuine successful messages are delivered exactly once.
	expect(t.sent.map((n) => n.text)).toEqual(["same", "same"]);
	await t.router.reconcile(work.id);
	expect(t.sent).toHaveLength(2);
	expect(t.store.workEntryCursor(work.id)).toBe("final");
	expect(t.errors).toEqual([]);
});

test("enabled startup recovers a final reply appended after a work was recorded complete", async () => {
	// Given: the completion report is durable, but the final assistant reply was missed at shutdown.
	const t = notificationWorkRig();
	const { work, command } = await t.start();
	await t.router.dispatch(work.id);
	await t.router.notificationBaseline();
	t.replies.setMode("all-replies");
	const sid = t.bound.at(-1)?.owner.sessionId;
	if (!sid) throw new Error("missing_work_binding");
	t.store.recordWorkUpdate(work.id, {
		sourceKey: "completion-before-reply", kind: "completed", commandSeq: command.seq,
		summary: "done", details: {},
	});
	expect(t.store.getWork(work.id)?.status).toBe("completed");
	// Bug 768: a session that is not held yet would be opened once for that. 0: no command lifted a hold yet.
	t.store.recordWorkUpdate(work.id, { sourceKey: "ended-hold:0", kind: "observation", commandSeq: null, summary: "ended_session_held", details: {} });
	t.router.stop();
	t.omo.entries.set(sid, [{ id: "final-after-report", type: "message",
		message: { role: "assistant", content: "completed reply", stopReason: "stop" } }]);
	t.persist(sid);
	const opens = t.omo.count("open_session");
	const cursor = t.store.workEntryCursor(work.id);
	const restarted = new WorkRouter(t.store, t.omo, {
		sessionDir: "/sessions", permissionPreset: "read-only", replies: t.replies, onPublished() {},
		onError: (error) => t.errors.push(error),
	});
	cleanups.push(() => restarted.stop());
	// When: a new gateway router starts with all-replies still enabled.
	await restarted.onStatus("ready");
	// Then: completion state does not hide the final native message, and recovery stays idempotent.
	expect(t.sent.map((notification) => notification.text)).toEqual(["completed reply"]);
	expect(t.store.getWork(work.id)?.status).toBe("completed");
	expect(t.omo.count("open_session")).toBe(opens);
	expect(t.store.workEntryCursor(work.id)).toBe(cursor);
	await restarted.onStatus("ready");
	expect(t.sent).toHaveLength(1);
	expect(t.errors).toEqual([]);
});

test("work activation seeds historical entries and stale or internal session frames cannot collect", async () => {
	// Given: historical work replies before activation.
	const t = notificationWorkRig();
	const { work } = await t.start();
	await t.router.dispatch(work.id);
	const sid = t.bound.at(-1)?.owner.sessionId;
	if (!sid) throw new Error("missing_work_binding");
	t.omo.entries.set(sid, [{ id: "old", type: "message", message: { role: "assistant", content: "old", stopReason: "stop" } }]);
	t.persist(sid);
	await t.router.notificationBaseline();
	t.replies.setMode("all-replies");
	// When: foreign frames and old-history recovery arrive.
	expect(t.router.onEvent({ type: "entry_appended", sessionId: "internal-summary" })).toBe(false);
	await t.router.reconcile(work.id);
	await t.router.onStatus("disconnected");
	expect(t.router.onEvent({ type: "message_end", sessionId: sid })).toBe(false);
	// Then: no historical or unowned reply is delivered.
	expect(t.sent).toHaveLength(0);
});

test("persisted work entry is collected before its native session can park", async () => {
	// Given: a bound work with enabled notifications.
	const t = notificationWorkRig();
	const { work } = await t.start();
	await t.router.dispatch(work.id);
	t.replies.setMode("all-replies");
	const sid = t.bound.at(-1)?.owner.sessionId;
	if (!sid) throw new Error("missing_work_binding");
	// When: native confirms persistence immediately before parking the session.
	const entry = { id: "last", type: "message", message: { role: "assistant", stopReason: "stop", content: "last work reply" } };
	t.router.onEvent({ type: "entry_appended", sessionId: sid, entry });
	t.router.onEvent({ type: "session_parked", sessionId: sid });
	// Then: the durable entry does not depend on a later read of the now-parked session.
	expect(t.sent.map((notification) => notification.text)).toEqual(["last work reply"]);
	expect(t.router.onEvent({ type: "entry_appended", sessionId: sid, entry: { ...entry, id: "stale" } })).toBe(false);
});
function report(command: WorkCommand, sourceSessionPath: string, kind = "completed", reportId = "report-1") {
	const requestKey = JSON.stringify([sourceSessionPath, reportId]);
	const data = { report_id: requestKey, work_id: command.workId, command_id: command.id, command_seq: command.seq, kind, ...(kind === "completed" ? { scope: "work" } : {}), summary: "result", details: { verified: true } };
	return { requestKey, entry: { id: reportId, type: "custom", customType: "zgw.work_report", data } };
}

test.each(["success", "failure"] as const)("scheduled admission and native %s report use the durable router without an early main wake", async (outcome) => {
	const h = setup(30_000, true);
	await h.mainReady;
	const clock = spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-06T06:59:00+09:00"));
	try {
		let dispatch: Promise<void> = Promise.resolve();
		const scheduler = new OmoCheckScheduler(h.store, {
			cwd: "/work", sessionDir: "/sessions", token,
			dispatch: (id) => { dispatch = h.router.dispatch(id); },
		});
		const response = await scheduler.handle(new Request("http://localhost/internal/omo-check", {
			method: "POST", headers: { authorization: `Bearer ${token}` },
			body: JSON.stringify({ version: "5.1.20", checkedAt: "2026-10-05T19:00:00Z" }),
		}), true);
		expect([response.status, await response.text()]).toEqual([200, expect.any(String)]);
		await dispatch;
		const work = h.store.listWorks("main")[0];
		if (!work) throw new Error("scheduled work missing");
		const command = h.store["listWorkCommands"](work.id)[0];
		const session = [...h.omo.sessions.values()].find((s) => s.sessionPath === work.sessionPath);
		if (!command || !session) throw new Error("scheduled receipt missing");
		expect(command.delivery).toBe("accepted");
		expect(h.omo.count("prompt")).toBe(1);
		const r = report(command, work.sessionPath, outcome === "success" ? "completed" : "failed");
		const entry = { ...r.entry, data: { ...r.entry.data, details: {
			verdict: outcome === "success" ? "가능" : "불가", requiresUserAction: outcome !== "success",
		} } };
		h.omo.entries.set(session.sessionId, [entry]);
		await h.router.request(h.request("report", {
			work_id: work.id, entry_id: entry.id, report: entry.data,
		}, "report-1", work.sessionPath));
		await h.hub?.notifyWorkUpdates("main");
		expect(h.omo.count("send_custom_message")).toBe(0);
		expect(h.store.getWork(work.id)?.status).toBe(outcome === "success" ? "completed" : "failed");

		clock.mockReturnValue(Date.parse("2026-10-06T07:00:00+09:00"));
		await h.hub?.notifyWorkUpdates("main");
		expect(h.omo.count("send_custom_message")).toBe(outcome === "success" ? 0 : 1);
		expect(h.store["listWorkUpdates"](work.id).some((u) => u.kind === entry.data.kind)).toBe(true);
		expect(h.omo.calls.some((c) => ["maintenance", "restart", "set_model"].includes(c.type))).toBe(false);
	} finally { clock.mockRestore(); }
});

test("activity publication follows real WorkRouter status transitions", async () => {
	const h = setup(30_000, true);
	const recovery = await h.mainReady;
	if (recovery === null) throw new Error("activity_recovery_failed");
	expect(h.hub?.finishActivityRecovery(recovery)).toBe(true);
	const { work, command } = await h.start("activity-router");
	await h.router.dispatch(work.id);
	const session = [...h.omo.sessions.values()].find((candidate) => candidate.sessionPath === work.sessionPath);
	if (!session) throw new Error("activity_worker_session_missing");

	expect(h.router.onEvent({ type: "agent_start", sessionId: session.sessionId })).toBe(true);
	expect(h.mainEvents.filter((event) => event.type === "activity.updated").at(-1)?.data)
		.toMatchObject({ main: false, works: 1, state: "busy" });

	await reportThroughRouter(h, work, command, "activity-router-complete");
	expect(h.mainEvents.filter((event) => event.type === "activity.updated").at(-1)?.data)
		.toMatchObject({ main: false, works: 0, state: "idle" });
	expect(h.store.recentEvents("main").some((event) => event.type === "activity.updated")).toBe(false);

	const unfinished = await h.start("activity-recovery-unknown");
	await h.router.dispatch(unfinished.work.id);
	const unfinishedSession = [...h.omo.sessions.values()].find((candidate) => candidate.sessionPath === unfinished.work.sessionPath);
	if (!unfinishedSession) throw new Error("activity_recovery_worker_missing");
	h.router.onEvent({ type: "agent_start", sessionId: unfinishedSession.sessionId });
	h.omo.currentStatus = "disconnected";
	await h.hub?.onOmoStatus("disconnected");
	await h.router.onStatus("disconnected");
	expect(h.store.getWork(unfinished.work.id)?.status).toBe("unknown");
	h.omo.openError = new Error("owned_worker_recovery_failure");
	h.omo.currentStatus = "ready";
	const failedMainRecovery = await h.hub?.onOmoStatus("ready");
	const statusResult = await h.router.onStatus("ready");
	expect(statusResult).toBeUndefined();
	expect(h.errors.some((error) => error instanceof Error && error.message === "owned_worker_recovery_failure")).toBe(true);
	if (failedMainRecovery === null || failedMainRecovery === undefined) throw new Error("main_recovery_token_missing");
	expect(h.hub?.finishActivityRecovery(failedMainRecovery)).toBe(true);
	expect(h.hub?.activity("main").state).toBe("unknown");
});

test.each([
	{ scheduled: true, level: "info" },
	{ scheduled: true, level: "error" },
	{ scheduled: false, level: "info" },
	{ scheduled: false, level: "warning" },
	{ scheduled: false, level: "error" },
])("native notice of a work stays in the work's record, never main's chat (bug 442), for %j", async ({ scheduled, level }) => {
	const h = setup(30_000, true);
	await h.mainReady;
	const clock = spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-06T04:00:00+09:00"));
	try {
		const id = scheduled ? h.store.createOmoCheck("5.1.20", {
			ownerConv: "main", title: "check", goal: "check", cwd: "/work", sessionPath: "/sessions/scheduled.jsonl",
			requestKey: "omo-check:5.1.20", sourceSessionPath: "/internal/omo-check", payload: { instructions: "fixture" },
		}).workId : (await h.start()).work.id;
		if (!id) throw new Error("missing fixture work");
		await h.router.dispatch(id);
		const work = h.store.getWork(id);
		const session = [...h.omo.sessions.values()].find((s) => s.sessionPath === work?.sessionPath);
		if (!work || !session) throw new Error("missing fixture session");
		const beforeCommands = h.store["listWorkCommands"](id);
		const frame = { type: "extension_ui_request", method: "notify", sessionId: session.sessionId,
			id: "native-notice", message: "fixture native notice", notifyType: level };
		expect(h.router.onEvent(frame)).toBe(true);
		await h.hub?.notifyWorkUpdates("main");
		expect(h.mainEvents.filter((e) => e.type === "notice")).toHaveLength(0);
		expect(h.omo.count("send_custom_message")).toBe(0);
		expect(h.store["listWorkUpdates"](id).filter((u) => u.sourceKey === "native-notice:native-notice")).toMatchObject([{
			kind: scheduled && level === "error" ? "failed" : "observation", commandSeq: null, summary: "fixture native notice",
			details: { origin: "native_notice", level } }]);
		expect(h.store["listWorkCommands"](id)).toEqual(beforeCommands);
		expect(h.store.getWork(id)?.status).toBe(work.status);
		clock.mockReturnValue(Date.parse("2026-10-06T07:00:00+09:00"));
		await h.hub?.notifyWorkUpdates("main");
		expect(h.omo.count("send_custom_message")).toBe(scheduled && level === "error" ? 1 : 0);
		expect(h.mainEvents.filter((e) => e.type === "notice")).toHaveLength(0);
	} finally { clock.mockRestore(); }
});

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
	expect(h.store["listWorkCommands"](result.work.id)).toHaveLength(1);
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
	class AdmissionError extends OmoCommandError { override readonly errorData = { rssMb: 999, retry_after_ms: 1000 }; }
	h.omo.openError = new AdmissionError("open_session", "host_memory_pressure");
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	expect(h.store.getWorkCommand(command.id)).toMatchObject({ delivery: "pending", error: "host_memory_pressure" });
	expect(h.omo.count("prompt")).toBe(0);
	h.omo.openError = null;
	await h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id }));
	await h.router.dispatch(work.id);
	expect(h.store["listWorkCommands"](work.id)).toHaveLength(1);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
	await expect(h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id }))).rejects.toThrow("command_not_pending");
	await expect(h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id, instructions: "wrong" }))).rejects.toThrow("invalid_retry");
});

// Work 567c0b80: main can send an instruction that needs no report; the stored payload says so with report "none".
test("send with no_report stores report none and refuses a non-boolean flag or a retry with it", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const quiet = await h.router.request(h.request("send", { work_id: work.id, instructions: "wait for a later instruction", no_report: true })) as { command: WorkCommand };
	expect(quiet.command.payload).toEqual({ instructions: "wait for a later instruction", report: "none" });
	const plain = await h.router.request(h.request("send", { work_id: work.id, instructions: "next", no_report: false })) as { command: WorkCommand };
	expect(plain.command.payload).toEqual({ instructions: "next" });
	const before = h.store["listWorkCommands"](work.id).length;
	const refused: unknown[] = [];
	for (const payload of [{ work_id: work.id, instructions: "x", no_report: "yes" }, { work_id: work.id, retry_command_id: command.id, no_report: true }]) {
		const response = await h.http(h.request("send", payload));
		refused.push([response.status, ((await response.json()) as { error?: string }).error]);
	}
	expect(refused).toEqual([[400, "invalid_no_report"], [400, "invalid_retry"]]);
	expect(h.store["listWorkCommands"](work.id)).toHaveLength(before);
});

test("main's zgw_work_send tool offers an optional boolean no_report", () => {
	type Api = Parameters<typeof taskControl>[0];
	type Tool = Parameters<Api["registerTool"]>[0];
	const tools = new Map<string, Tool>();
	taskControl({
		sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" },
		rpc: { handle() {}, emit() {} }, events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
		on() {}, registerTool(tool) { tools.set(tool.name, tool); }, appendEntry() {},
	});
	const parameters = tools.get("zgw_work_send")?.parameters as { properties: Record<string, { type?: string; description?: string }>; required: string[] };
	expect(parameters.properties.no_report?.type).toBe("boolean");
	expect(parameters.properties.no_report?.description).toBeString();
	expect(parameters.required).toEqual(["work_id"]);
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
	expect(h.omo.calls.find((c) => c.type === "open_session")?.params).toMatchObject({ sessionPath: work.sessionPath, kind: "worker", promptSurface: "app", permissionPreset: "read-only", context: { zgw_role: "work", zgw_work: work.id } });
	expect(h.omo.calls.filter((c) => c.type === "prompt").map((c) => JSON.parse(String(c.params.message).slice("ZGW_WORK_COMMAND ".length)).command_id)).toEqual([command.id, next.command.id]);
	expect(h.omo.models.get(work.sessionPath)).toEqual({ provider: "fake", modelId: "chosen" });
	expect(h.store.getWork(work.id)?.status).toBe("submitted"); // ACK is not execution or completion.
});

test.each([false, true])("ordinary work recovery preserves controls after cold eviction=%s", async (evicted) => {
	const h = setup();
	h.store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "chosen" }));
	const { work } = await h.start();
	await h.router.dispatch(work.id);
	expect(h.omo.models.get(work.sessionPath)).toEqual({ provider: "fake", modelId: "chosen" });
	await h.router.onStatus("disconnected");
	if (evicted) {
		for (const [id, session] of h.omo.sessions) if (session.sessionPath === work.sessionPath) h.omo.sessions.delete(id);
		h.omo.persisted = true;
	}
	h.store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "different-default" }));
	await h.router.onStatus("ready");
	await h.router.request(h.request("send", { work_id: work.id, instructions: "next" }));
	await h.router.dispatch(work.id);
	expect(h.omo.count("prompt")).toBe(2);
	expect(h.omo.models.get(work.sessionPath)).toEqual({ provider: "fake", modelId: "chosen" });
	expect(h.omo.calls.filter((call) => call.type === "extension_request" && call.params.name === "zgw.set_model")).toEqual([]);
});

test("the watcher's status request is one instruct prompt to the work's own session, never main, and waits for unsettled commands", async () => {
	const h = setup();
	const { work, command } = await h.start("watched");
	await h.router.dispatch(work.id);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
	const before = h.omo.calls.length;

	const request = h.router.requestStatus(work.id, `watch:status:${work.id}:1`, "report now");
	expect(request).toMatchObject({ kind: "instruct", seq: 2, sourceSessionPath: work.sessionPath, payload: { instructions: "report now", watcher: "status_request" } });
	expect(h.router.requestStatus(work.id, `watch:status:${work.id}:1`, "report now")).toBeNull();
	await h.router.dispatch(work.id);

	const prompts = h.omo.calls.slice(before).filter((call) => call.type === "prompt");
	expect(prompts).toHaveLength(1);
	const worker = [...h.omo.sessions.values()].find((session) => session.sessionPath === work.sessionPath);
	expect(prompts[0]?.params.sessionId).toBe(worker?.sessionId);
	expect(prompts[0]?.params.sessionId).not.toBe("main");
	expect(String(prompts[0]?.params.message)).toContain('"watcher":"status_request"');
	expect(h.store["listWorkCommands"](work.id).map((c) => c.delivery)).toEqual(["accepted", "accepted"]);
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

test("a history envelope that OMO extended with an injected block is still receipt evidence", async () => {
	const h = setup();
	h.omo.promptError = new Error("omo_disconnected");
	const { work, command } = await h.start(); await h.router.dispatch(work.id);
	const prompt = h.omo.calls.find((c) => c.type === "prompt")!;
	const sid = String(prompt.params.sessionId);
	const text = `${String(prompt.params.message)}\n\n<omo-senpi-ulw-execute>\nAn active ulw-execute plan.\n</omo-senpi-ulw-execute>`;
	h.omo.entries.set(sid, [{ id: "user", type: "message", message: { role: "user", content: [{ type: "text", text }] } }]);
	await h.router.reconcile(work.id);
	expect(h.store.getWorkCommand(command.id)).toMatchObject({ delivery: "accepted", disposition: "command_envelope" });
	expect(h.omo.count("prompt")).toBe(1);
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
	expect(h.store["listWorkCommands"](work.id)).toHaveLength(2);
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
	// One report, and the hold of the ended work's session (bug 768).
	expect(h.store["listWorkUpdates"](work.id).map((update) => [update.kind, update.summary])).toEqual([["completed", r.entry.data.summary], ["observation", "ended_session_hold_sent"], ["observation", "ended_session_held"]]);
	expect(h.store.getWork(work.id)?.omoCursor).toBe(r.entry.id);
	const foreign = await h.start("foreign");
	expect((await h.http({ ...body, payload: { ...body.payload, work_id: foreign.work.id } })).status).toBe(403);
	const invalid = report(command, work.sessionPath, "completed", "invalid"); invalid.entry.data.command_id = "another-command";
	h.omo.entries.set(sid, [invalid.entry]);
	expect((await h.http(h.request("report", { work_id: work.id, entry_id: "invalid", report: invalid.entry.data }, "invalid", work.sessionPath))).status).toBe(409);
});

// Engine 5.1.188 answers the identity request only on a connection attached to that session, and recovery has not opened it yet.
test.each(["every connection", "attached connections only"])("a work session reports while restart recovery is still on an earlier work, on an engine that serves %s (bug 5)", async (served) => {
	const h = setup();
	const works = [await h.start("first"), await h.start("second")];
	for (const { work } of works) await h.router.dispatch(work.id);
	const sids = h.omo.calls.filter((c) => c.type === "prompt").map((c) => String(c.params.sessionId));
	await h.router.onStatus("disconnected");
	if (served === "attached connections only") h.omo.attached = new Set();
	// Recovery reads works one at a time; hold it on whichever work it reads first.
	let release!: () => void;
	let reached!: (sessionId: string) => void;
	const held = new Promise<void>((resolve) => { release = resolve; });
	const holding = new Promise<string>((resolve) => { reached = resolve; });
	let heldSid: string | null = null;
	let reporterPath: string | null = null;
	const command0 = h.omo.command.bind(h.omo);
	h.omo.command = async <T,>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
		if (type === "get_entries" && (heldSid === null || heldSid === params.sessionId)) {
			heldSid = String(params.sessionId); reached(heldSid); await held;
		}
		// The report's own rebind lets recovery go on; its read shares recovery's one-at-a-time queue.
		if (type === "open_session" && params.sessionPath === reporterPath) release();
		return command0<T>(type, params);
	};
	const recovery = h.router.onStatus("ready");
	const index = sids.indexOf(await holding) === 0 ? 1 : 0;
	const { work, command } = works[index]!;
	const sid = sids[index]!;
	reporterPath = work.sessionPath;
	const r = report(command, work.sessionPath, "progress", "during-recovery");
	h.omo.entries.set(sid, [r.entry]);
	const response = await h.http(h.request("report", { work_id: work.id, entry_id: r.entry.id, report: r.entry.data }, "during-recovery", work.sessionPath));
	expect(response.status).toBe(200);
	expect(h.store["listWorkUpdates"](work.id).map((u) => u.kind)).toContain("progress");
	// A session that claims the work from another path stays forbidden.
	h.omo.sessions.set("impostor", { sessionId: "impostor", sessionPath: "/sessions/impostor.jsonl", status: "open", role: "work", workId: work.id, conv: "main" });
	const forged = report(command, "/sessions/impostor.jsonl", "progress", "forged");
	expect((await h.http(h.request("report", { work_id: work.id, entry_id: forged.entry.id, report: forged.entry.data }, "forged", "/sessions/impostor.jsonl"))).status).toBe(403);
	release();
	await recovery;
	expect(h.omo.count("prompt")).toBe(2);
	expect(h.errors).toEqual([]);
});

test("a worker replacement report publishes one canonical chat card and replay stays silent", async () => {
	const h = setup(30_000, true, true);
	await h.mainReady;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const old = h.store.createDecision({
		ownerConv: "main", scope: `work:${work.id}`, workId: work.id,
		sourceSessionPath: work.sessionPath, sourceRequestId: "old-question", sourceCommandSeq: command.seq,
		method: "select", payload: { title: "Old", options: ["A"] }, bindingState: "unknown",
	});
	const claim = h.store.claimDecision(old.id, {
		expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "recheck",
	});
	const operation = claim.operation;
	if (!operation || operation.data.commandId === null) throw new TypeError("recheck operation missing command");
	const control = h.store.getWorkCommand(operation.data.commandId);
	if (!control) throw new TypeError("recheck command missing");
	await h.router.dispatch(work.id);
	const requestKey = JSON.stringify([work.sessionPath, "replacement-report"]);
	const data = {
		report_id: requestKey, work_id: work.id, command_id: control.id, command_seq: control.seq,
		kind: "question", summary: "Current question", details: {
			replaces_decision_id: old.id, submission_id: operation.data.request.submissionId,
			replacement: { method: "select", required: true, payload: { title: "Current", options: ["Continue"] } },
		},
	};
	const session = [...h.omo.sessions.values()].find((candidate) => candidate.sessionPath === work.sessionPath);
	if (!session) throw new TypeError("worker session missing");
	h.omo.entries.set(session.sessionId, [{ id: "replacement-report", type: "custom", customType: "zgw.work_report", data }]);
	const body = h.request("report", { work_id: work.id, entry_id: "replacement-report", report: data }, "replacement-report", work.sessionPath);
	const mark = h.mainEvents.length;
	const liveCard = signal(h.events, "main", () => h.mainEvents.some((event) => event.type === "action.request" &&
		(event.data as { decisionId?: string }).decisionId === h.store.getDecision(old.id)?.supersededBy));

	expect((await h.http(body)).status).toBe(200);
	await liveCard;
	const replacementId = h.store.getDecision(old.id)?.supersededBy;
	const accepted: Envelope[] = [];
	let newestSeq = 0;
	for (const event of h.mainEvents.slice(mark)) {
		if (typeof event.seq === "number") {
			if (event.seq <= newestSeq) continue;
			newestSeq = event.seq;
		}
		accepted.push(event);
	}
	const cards = accepted.filter((event) => event.type === "action.request" &&
		(event.data as { decisionId?: string }).decisionId === replacementId);
	expect(cards).toHaveLength(1);
	expect(cards[0]?.data).toMatchObject({ conv: "main", deadlineAt: null });
	expect(typeof (cards[0]?.data as { createdAt?: unknown }).createdAt).toBe("number");
	expect((await h.http(body)).status).toBe(200);
	await h.router.reconcile(work.id);
	expect(h.mainEvents.filter((event) => event.type === "action.request" &&
		(event.data as { decisionId?: string }).decisionId === replacementId)).toHaveLength(1);
});

/** Bug 426: a work's Init-deep extension dialog, opened by the work session and answered from the inbox. */
async function answeredDialog(h: ReturnType<typeof setup>, decisions: DecisionService, requestId = "init-deep-1") {
	await h.mainReady;
	const { work } = await h.start();
	await h.router.dispatch(work.id);
	const sid = h.bound.at(-1)?.owner.sessionId;
	if (!sid) throw new Error("missing_work_binding");
	expect(h.router.onEvent({ type: "extension_ui_request", sessionId: sid, id: requestId, method: "select", title: "Init-deep",
		options: ["Run now", "Skip this time"], timeout: 60_000 })).toBe(true);
	const card = h.store.getDecisionBySource({ scope: `work:${work.id}`, sourceSessionPath: work.sessionPath, sourceRequestId: requestId });
	if (!card) throw new Error("missing_dialog_card");
	const submissionId = crypto.randomUUID();
	const answered = decisions.answer(card.id, { expectedRevision: card.revision, submissionId, mode: "answer", response: { value: "Run now" } });
	return { work, sid, card, submissionId, answered };
}

test("an answered extension dialog card of a work is delivered by the engine's reply to the answer (bug 426)", async () => {
	// Given: the gateway wiring of src/main.ts with a work whose session opened an Init-deep dialog.
	const h = setup(30_000, true, true);
	const decisions = h.decisions()!;
	const { sid, card, submissionId, answered } = await answeredDialog(h, decisions);
	expect(answered).toMatchObject({ status: "submitted", answerRoute: "live_response" });
	// When: the answer goes to the engine, which replies once the extension's dialog took it.
	const call = h.omo.calls.find((c) => c.type === "extension_ui_response");
	expect(call?.params).toEqual({ uiRequestId: "init-deep-1", sessionId: sid, value: "Run now", answerId: submissionId });
	expect(h.omo.sent.filter((frame) => frame.type === "extension_ui_response")).toEqual([]);
	await h.omo.results.at(-1);
	// Then: the card is delivered, not left to needs_review/receipt_unknown.
	expect(h.store.getDecision(card.id)).toMatchObject({ status: "delivered", reason: "dialog_receipt" });
});

test("a refused dialog answer leaves the card unconfirmed; the work's ledger read delivers a lost reply (bug 426)", async () => {
	const h = setup(30_000, true, true);
	const decisions = h.decisions()!;
	h.omo.uiResponseError = new OmoCommandError("extension_ui_response", "unknown_extension_ui_request");
	const { work, card, submissionId } = await answeredDialog(h, decisions);
	await h.omo.results.at(-1)?.catch(() => undefined);
	expect(h.store.getDecision(card.id)?.status).toBe("submitted");
	// A ledger entry of another submission is not this card's receipt.
	h.omo.answered = [{ uiRequestId: "init-deep-1", answerId: crypto.randomUUID() }];
	await h.router.reconcile(work.id);
	expect(h.store.getDecision(card.id)?.status).toBe("submitted");
	h.omo.answered = [{ uiRequestId: "init-deep-1", answerId: submissionId }];
	await h.router.reconcile(work.id);
	expect(h.store.getDecision(card.id)).toMatchObject({ status: "delivered", reason: "dialog_receipt" });
});

test("a work whose session waits for child tasks or background work stays running, not unknown (bug 343)", async () => {
	const h = setup();
	const { work } = await h.start();
	await h.router.dispatch(work.id);
	h.omo.streaming = true;
	await h.router.reconcile(work.id);
	expect(h.store.getWork(work.id)).toMatchObject({ status: "running", statusReason: "streaming_state" });
	h.omo.streaming = false;
	for (const state of ["waiting_children", "waiting_background"]) {
		h.omo.lifecycle = { state: "done" };
		await h.router.reconcile(work.id);
		expect(h.store.getWork(work.id)).toMatchObject({ status: "unknown", statusReason: "runtime_not_running" });
		h.omo.lifecycle = { state };
		await h.router.reconcile(work.id);
		expect(h.store.getWork(work.id)).toMatchObject({ status: "running", statusReason: "session_waiting" });
	}
});

test("a native permission event that arrives while the work session opens is replayed to Hub after the open", async () => {
	const h = setup();
	const gate = Promise.withResolvers<void>();
	h.omo.openGate = gate.promise;
	const frame: OmoEvent = { type: "extension_event", sessionId: "worker-1", name: "zgw.native_permission_asked", data: { id: "p1" } };
	const opened = h.omo.wait("open_session");
	const { work } = await h.start();
	const dispatch = h.router.dispatch(work.id);
	await opened;
	expect(h.router.onEvent(frame)).toBe(false);
	expect(h.ui).toEqual([]);
	gate.resolve();
	await dispatch;
	expect(h.ui.map((item) => item.event)).toEqual([frame]);
	expect(h.ui[0]?.owner).toBe(h.bound[0]?.owner);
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
	expect(h.omo.calls.filter((c) => c.type === "open_session").map((c) => c.params.promptSurface)).toEqual(["app", "app"]);
});

test("a terminal report on an older command_seq says the work was not closed and names the latest seq; the current one closes (bug 75)", async () => {
	const h = setup();
	const { work, command } = await h.start(); await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	const newer = await h.router.request(h.request("send", { work_id: work.id, instructions: "cancel and clean up" })) as { command: WorkCommand };
	await h.router.dispatch(work.id);
	const stale = report(command, work.sessionPath, "cancelled", "stale");
	h.omo.entries.set(sid, [stale.entry]);
	const staleResponse = await h.http(h.request("report", { work_id: work.id, entry_id: stale.entry.id, report: stale.entry.data }, "stale", work.sessionPath));
	expect(staleResponse.status).toBe(200);
	expect(await staleResponse.json()).toMatchObject({
		work_not_closed: { reason: "stale_command_seq", report_command_seq: command.seq, latest_command_seq: newer.command.seq },
		notice: expect.stringContaining("NOT closed"),
	});
	expect(h.store.getWork(work.id)?.status).not.toBe("cancelled");
	const current = report(newer.command, work.sessionPath, "cancelled", "current");
	h.omo.entries.set(sid, [stale.entry, current.entry]);
	const currentResponse = await h.http(h.request("report", { work_id: work.id, entry_id: current.entry.id, report: current.entry.data }, "current", work.sessionPath));
	expect(currentResponse.status).toBe(200);
	const closed = await currentResponse.json() as Record<string, unknown>;
	expect(closed.work_not_closed).toBeUndefined();
	expect(closed.notice).toBeUndefined();
	expect(h.store.getWork(work.id)?.status).toBe("cancelled");
});

test("the command envelope tells the worker to report with the highest command_seq it received (bug 75)", async () => {
	const h = setup();
	const { work } = await h.start(); await h.router.dispatch(work.id);
	const prompt = JSON.stringify(h.omo.calls.find((c) => c.type === "prompt")!.params);
	expect(prompt).toContain("Report completed or failed with the highest command_seq of the ZGW_WORK_COMMAND envelopes you received.");
	expect(prompt).not.toContain("most recent ZGW_WORK_COMMAND");
});

test("interrupt ACK and settled do not claim cancellation; only worker cleanup report does", async () => {
	const h = setup();
	const { work } = await h.start(); await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	h.router.onEvent({ type: "extension_ui_request", method: "select", id: "permission", sessionId: sid });
	const cancelled = await h.router.request(h.request("cancel", { work_id: work.id, reason: "stop", mode: "interrupt" })) as { command: WorkCommand };
	await h.router.dispatch(work.id);
	// Agent isolation todo 18: the interrupt is the engine's session Stop; an answer without a readable receipt stops nothing for sure.
	expect(h.omo.count("abort")).toBe(0);
	expect(h.omo.calls.filter((c) => c.type === "interrupt").map((c) => c.params)).toEqual([{ sessionId: sid, background: "session" }]);
	expect(h.omo.sent).toContainEqual({ type: "extension_ui_response", id: "permission", sessionId: sid, cancelled: true });
	expect(h.store.getWork(work.id)?.status).not.toBe("cancelled");
	expect(h.store.getWorkCommand(cancelled.command.id)?.disposition).toBe("stop_receipt");
	expect(h.store["listWorkUpdates"](work.id).find((u) => u.sourceKey === `owned-stop:${cancelled.command.id}`)?.details)
		.toEqual({ stopped: [], failed: [{ kind: "engine", id: "receipt", reason: "stop_receipt_unreadable" }] });
});

test("bug 453: each state read of a bound work passes the engine's waiting questions and dialogs, and an interrupt ends its dialogs", async () => {
	const pendingUi: { questions: readonly OmoEvent[] | null; dialogs: readonly OmoEvent[] | null }[] = [];
	const interrupted: WorkSessionOwner[] = [];
	const h = setup(30_000, false, false, undefined, {
		onPendingUi: (_owner, questions, dialogs) => pendingUi.push({ questions, dialogs }),
		onInterrupted: (owner) => interrupted.push(owner),
	});
	const dialog: OmoEvent = { type: "extension_ui_request", id: "guard-select", method: "select", title: "Git security check: commit refused", options: ["Fix and try again"] };
	h.omo.pendingDialogs = [dialog];
	const { work } = await h.start(); await h.router.dispatch(work.id);
	await h.router.reconcile(work.id);
	expect(pendingUi.at(-1)).toEqual({ questions: h.omo.pendingQuestions, dialogs: [dialog] });
	const sid = h.bound[0]!.owner.sessionId;
	h.router.onEvent({ ...dialog, sessionId: sid });
	await h.router.request(h.request("cancel", { work_id: work.id, reason: "stop", mode: "interrupt" }));
	await h.router.dispatch(work.id);
	expect(h.omo.sent).toContainEqual({ type: "extension_ui_response", id: "guard-select", sessionId: sid, cancelled: true });
	expect(interrupted).toEqual([h.bound[0]!.owner]);
});

test("bug 453: an engine that does not list dialogs leaves them unknown, not empty", async () => {
	const pendingUi: (readonly OmoEvent[] | null)[] = [];
	const h = setup(30_000, false, false, undefined, { onPendingUi: (_owner, _questions, dialogs) => pendingUi.push(dialogs) });
	const { work } = await h.start(); await h.router.dispatch(work.id);
	await h.router.reconcile(work.id);
	expect(pendingUi.length).toBeGreaterThan(0);
	expect(pendingUi.every((dialogs) => dialogs === null)).toBe(true);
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
	expect(h.store["listWorkCommands"](work.id)).toHaveLength(1);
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
	await h.router.reconcile(work.id);
	expect(h.store.getWorkCommand(command.id)?.delivery).toBe("unknown");
	expect(h.store.getWorkCommand(next.id)?.delivery).toBe("accepted");
	expect(h.store.getWork(work.id)?.status).not.toBe("completed");
	expect(h.store.workEntryCursor(work.id)).toBe("report-1");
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
	test(`${lifecycle} during native creation leaves rejected admission unbound and permits an explicit retry`, async () => {
		const h = setup();
		h.store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "selected" }));
		const gate = Promise.withResolvers<void>();
		h.omo.openGate = gate.promise;
		const opening = h.omo.wait("open_session");
		let flight: Promise<void> | undefined;
		try {
			const { work, command } = await h.start();
			flight = h.router.dispatch(work.id);
			await opening;
			const staleUi: OmoEvent = {
				type: "extension_ui_request", sessionId: "rejected-native-handle",
				id: "permission-before-invalidation", method: "select", options: ["Allow once", "Deny"],
			};
			expect(h.router.onEvent(staleUi)).toBe(false);
			expect(h.router.onEvent({ type: lifecycle, sessionId: staleUi.sessionId, reason: "error" })).toBe(false);
			expect(h.bound).toEqual([]);
			expect(h.ui).toEqual([]);
			expect(h.store.getWorkCommand(command.id)?.delivery).toBe("pending");

			// Model preparation now belongs to native open_session, so failure
			// is returned before any handle is acknowledged to the gateway.
			gate.reject(new OmoCommandError("open_session", "session_closing"));
			await flight;
			expect(h.bound).toEqual([]);
			expect(h.ui).toEqual([]);
			expect(h.unbound).toEqual([]);
			expect(h.omo.sent).toEqual([]);
			expect(h.omo.count("prompt")).toBe(0);
			expect(h.store.getWorkCommand(command.id)).toMatchObject({
				delivery: "pending", acceptedAt: null, error: "session_closing",
			});
			expect(h.store.getWork(work.id)?.status).toBe("submitted");

			h.omo.openGate = null;
			await h.router.reconcile(work.id);
			expect(h.omo.calls.filter((call) => call.type === "open_session").map((call) => call.params.sessionPath))
				.toEqual([work.sessionPath, work.sessionPath]);
			expect(h.omo.models.get(work.sessionPath)).toEqual({ provider: "fake", modelId: "selected" });
			expect(h.bound).toHaveLength(1);
			const recovered = h.bound[0]!.owner;
			expect(recovered).toEqual({
				conv: "main", scope: `work:${work.id}`, sessionId: "worker-1", sessionPath: work.sessionPath,
			});
			expect(h.bound[0]?.pending).toEqual([]);
			expect(h.ui).toEqual([]);
			expect(h.unbound).toEqual([]);
			expect(h.omo.count("prompt")).toBe(0);
			expect(h.store.getWorkCommand(command.id)?.delivery).toBe("pending");

			await h.router.request(h.request("send", { work_id: work.id, retry_command_id: command.id }));
			await h.router.dispatch(work.id);
			expect(h.store["listWorkCommands"](work.id)).toHaveLength(1);
			expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
			expect(h.omo.calls.filter((call) => call.type === "prompt").map((call) => call.params.sessionId))
				.toEqual([recovered.sessionId]);
			expect(h.router.onEvent({ type: lifecycle, sessionId: staleUi.sessionId, reason: "error" })).toBe(false);
			expect(h.unbound).toEqual([]);
			expect(h.errors).toEqual([]);
		} finally {
			gate.resolve();
			await flight;
		}
	});
}

test("a failed native creation default blocks prompting until a successful explicit retry", async () => {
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
	expect(h.omo.models.get(work.sessionPath)).toEqual({ provider: "fake", modelId: "selected" });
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
	expect(h.store["listWorkUpdates"](work.id).at(-1)?.details).toMatchObject({ previousStatus: "running" });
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

test("agent_settled that a closing session publishes does not read the closing session", async () => {
	const h = setup();
	const { work } = await h.start();
	await h.router.dispatch(work.id);
	const sid = String(h.omo.calls.find((c) => c.type === "prompt")!.params.sessionId);
	// senpi 2026.10.6+ publishes the turn's agent_settled before it seals a session closed mid-turn.
	h.omo.sessions.delete(sid);
	expect(h.router.onEvent({ type: "agent_settled", sessionId: sid, reason: "session_closed" })).toBe(true);
	expect(h.router.onEvent({ type: "session_closed", sessionId: sid, reason: "client_close" })).toBe(true);
	await h.router.reconcile(work.id);
	expect(h.omo.calls.filter((c) => c.type === "get_entries" && c.params.sessionId === sid)).toEqual([]);
	expect(h.errors).toEqual([]);
});

async function reportThroughRouter(h: ReturnType<typeof setup>, work: WorkItem, command: WorkCommand, id: string): Promise<WorkUpdate> {
	const session = [...h.omo.sessions.values()].find((candidate) => candidate.sessionPath === work.sessionPath);
	if (!session) throw new Error("worker_not_attached");
	const r = report(command, work.sessionPath, "completed", id);
	const entries = h.omo.entries.get(session.sessionId) ?? [];
	entries.push(r.entry);
	h.omo.entries.set(session.sessionId, entries);
	const result = await h.router.request(h.request("report", {
		work_id: work.id, entry_id: r.entry.id, report: r.entry.data,
	}, id, work.sessionPath)) as { update: WorkUpdate };
	return result.update;
}

const userSource = { channel: "web" as const, adapter: "integration-test" };

test("a queued work ACK uses only an exact owned atomic resume and never resends its prompt", async () => {
	const h = setup();
	const ack = Promise.withResolvers<Record<string, unknown>>();
	h.omo.promptGate = ack.promise;
	const { work, command } = await h.start();
	const sent = h.omo.wait("prompt");
	const flight = h.router.dispatch(work.id);
	await sent;
	const prompt = h.omo.calls.find((call) => call.type === "prompt");
	const wire = String(prompt?.params.message);
	expect(prompt?.params.clientInputId).toBe(command.id);
	const state = { isStreaming: false, atomicQueuedResume: true, queueEpoch: "owned-epoch",
		ordered: [{ text: wire, mode: "steer", clientInputId: command.id }] };
	h.omo.stateOverride = state;
	const resumed = h.omo.wait("resume_queued_input");
	ack.resolve({ disposition: "queued" });
	await Promise.all([flight, resumed]);
	expect(h.omo.calls.find((call) => call.type === "resume_queued_input")?.params).toMatchObject({
		clientInputId: command.id, queueEpoch: "owned-epoch",
	});
	h.omo.stateOverride = { ...state, ordered: [{ text: wire, mode: "steer", clientInputId: "foreign-input" }] };
	await h.router.reconcile(work.id);
	expect(h.omo.count("resume_queued_input")).toBe(1);
	h.store.recordWorkUpdate(work.id, { sourceKey: "terminal", kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
	h.omo.stateOverride = state;
	await h.router.reconcile(work.id);
	expect(h.omo.count("resume_queued_input")).toBe(1);
	expect(h.omo.count("prompt")).toBe(1);
});

function mainPromptBody(message: unknown): string {
	const wire = String(message);
	return wire.startsWith("ZGW_MAIN_INPUT ") ? wire.slice(wire.indexOf("\n") + 1) : wire;
}

function consumeMainPrompt(h: ReturnType<typeof setup>): void {
	const call = h.omo.calls.filter((candidate) => candidate.type === "prompt" && candidate.params.sessionId === "main").at(-1);
	if (!call || !h.hub) throw new Error("main_prompt_not_sent");
	h.hub.onEvent({ type: "message_end", sessionId: "main", message: { role: "user", content: call.params.message } });
}

function consumeNotification(h: ReturnType<typeof setup>): void {
	const call = h.omo.calls.filter((candidate) => candidate.type === "send_custom_message").at(-1);
	if (!call) throw new Error("notification_not_sent");
	h.hub!.onEvent({
		type: "message_end", sessionId: String(call.params.sessionId),
		message: { role: "custom", customType: call.params.customType, details: call.params.details, content: call.params.content },
	});
}

test("consumed user completion does not wait for an unrelated notification history read", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const injecting = h.omo.wait("send_custom_message");
	await reportThroughRouter(h, work, command, "pending-notification");
	await injecting;
	await hub.notifyWorkUpdates("main");
	await hub.sendText("main", "actual-user", userSource, "owner");
	hub.onEvent({ type: "agent_start", sessionId: "main" });
	consumeMainPrompt(h);
	const release = Promise.withResolvers<void>();
	h.omo.entriesGate = release.promise;
	const settling = hub.onEvent({ type: "agent_settled", sessionId: "main" });
	try {
		const pending = h.store.mainTurn("main")?.inputs.find((input) =>
			(input.data as { origin?: string }).origin === "work_update");
		expect(h.mainEvents.filter((event) => event.type === "turn.completed").at(-1)?.data)
			.toMatchObject({ status: "completed", pending_input_seqs: [pending?.seq] });
	} finally {
		release.resolve();
		await settling;
		h.omo.entriesGate = null;
	}
	expect(h.store.mainTurn("main")).toBeNull();
	expect(h.mainEvents.filter((event) => event.type === "turn.completed")).toHaveLength(1);
});

test("Hub does not wake main for work status observations, which count as delivered", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work } = await h.start();
	await h.router.dispatch(work.id);
	const before = h.omo.count("send_custom_message");

	h.store.observeWork(work.id, "unknown", "runtime_not_running");
	h.store.observeWork(work.id, "running", "agent_start");
	await hub.notifyWorkUpdates("main");

	expect(h.store["listWorkUpdates"](work.id).filter((update) => update.kind === "observation").length).toBeGreaterThan(0);
	expect(h.store.unreportedWorkUpdates("main")).toEqual([]);
	expect(h.omo.count("send_custom_message")).toBe(before);
});

test("Hub wakes main for a work report, carrying only the report and not earlier observations", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	h.store.observeWork(work.id, "unknown", "runtime_not_running");
	const injecting = h.omo.wait("send_custom_message");

	const update = await reportThroughRouter(h, work, command, "report-wakes-main");
	await injecting;

	const wake = h.omo.calls.filter((call) => call.type === "send_custom_message").at(-1);
	expect(wake?.params).toMatchObject({ sessionId: "main", customType: "zgw.work_update", triggerTurn: true });
	expect((wake?.params.details as { update_ids?: string[] }).update_ids).toEqual([update.id]);
});

test("Hub coalesces report wakes before agent_start, accepts user steer, and publishes atomically through the router", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const ack = Promise.withResolvers<void>();
	h.omo.customGate = ack.promise;
	const injecting = h.omo.wait("send_custom_message");
	const first = await reportThroughRouter(h, work, command, "first");
	await injecting;
	const notification = hub.notifyWorkUpdates("main");
	try {
		await hub.sendText("main", "new-user-input", userSource, "owner");
		const second = await reportThroughRouter(h, work, command, "second");
		const third = await reportThroughRouter(h, work, command, "third");
		expect(h.omo.count("send_custom_message")).toBe(1);
		expect(h.store.unreportedWorkUpdates("main").map((update) => update.id)).toEqual([first.id, second.id, third.id]);
		const prompts = () => h.omo.calls.filter((call) => call.type === "prompt" && call.params.sessionId === "main");
		expect(prompts()).toEqual([]); // Bug 718: before the wake's turn runs, the engine would hold the message until that turn ended.
		const steered = h.omo.wait("prompt", h.omo.count("prompt") + 1);
		hub.onEvent({ type: "agent_start", sessionId: "main" });
		await steered;
		const prompt = prompts().at(-1);
		expect(prompt?.params.streamingBehavior).toBe("steer");
		expect(mainPromptBody(prompt?.params.message)).toBe("new-user-input");
		expect(h.store.mainTurn("main")?.source).toEqual({
			origin: "user", input_ref: { message_seq: h.store.lastSeq("main", "message.user") },
		});
		const publication = h.request("publish", { update_ids: [first.id, second.id], text: "combined-result" });
		consumeNotification(h);
		const published = await h.router.request(publication) as { events: StoredEvent[]; terminate: boolean };
		expect(published.terminate).toBe(false);
		expect(h.store.getWorkUpdate(first.id)?.reportedEventSeq).toBe(published.events[0]?.seq);
		expect(h.store.getWorkUpdate(second.id)?.reportedEventSeq).toBe(published.events[0]?.seq);
		const repeated = await h.router.request(publication) as { events: StoredEvent[] };
		expect(repeated.events).toEqual(published.events);
		const conflict = await h.http(h.request("publish", { update_ids: [second.id, third.id], text: "mixed-result" }));
		expect(conflict.status).toBe(409);
		expect(await conflict.json()).toEqual({ error: "publish_conflict", ids: [third.id] });
		expect(h.store.getWorkUpdate(third.id)?.reportedEventSeq).toBeNull();
		await h.router.request(h.request("publish", { update_ids: [third.id], text: "remaining-result" }));
		expect(h.mainEvents.filter((event) => event.type === "message.final")).toHaveLength(2);
		consumeMainPrompt(h);
		ack.resolve();
		await notification;
		hub.onEvent({ type: "agent_settled", sessionId: "main" });
		expect(h.mainEvents.filter((event) => event.type === "turn.completed").at(-1)?.data).toEqual({ status: "completed" });
		expect(h.store.unreportedWorkUpdates("main")).toEqual([]);
		expect(h.errors).toEqual([]);
	} finally {
		ack.resolve();
		await notification;
	}
});

test("report-only completion selects the stored publication, not a trailing assistant sentence", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const injected = h.omo.wait("send_custom_message");
	const update = await reportThroughRouter(h, work, command, "report-only");
	await injected;
	await hub.notifyWorkUpdates("main");
	hub.onEvent({ type: "agent_start", sessionId: "main" });
	consumeNotification(h);
	const result = await h.router.request(h.request("publish", { update_ids: [update.id], text: "published-result" })) as {
		events: StoredEvent[]; terminate: boolean;
	};
	expect(result.terminate).toBe(true);
	hub.onEvent({ type: "message_end", sessionId: "main", message: { role: "assistant", content: [{ type: "text", text: "trailing" }] } });
	hub.onEvent({ type: "agent_settled", sessionId: "main" });
	const seq = result.events[0]!.seq;
	expect(h.mainEvents.filter((event) => event.type === "turn.completed").at(-1)?.data)
		.toEqual({ status: "completed", report_event_seq: seq });
	expect(h.store.getEvent(seq)?.data).toMatchObject({ text: "published-result", work_update_ids: [update.id] });
	expect(h.store.recentEvents("main").filter((event) => event.type === "message.final")).toHaveLength(2);
});

/** A user turn settles while a second user prompt was never consumed, so that input is carried into later turns. */
async function carryUnconsumedUserInput(h: ReturnType<typeof setup>): Promise<StoredEvent> {
	const hub = h.hub!;
	await hub.sendText("main", "delivered-user", userSource, "owner");
	hub.onEvent({ type: "agent_start", sessionId: "main" });
	consumeMainPrompt(h);
	await hub.sendText("main", "lost-user", userSource, "owner");
	const lost = h.store.mainTurn("main")!.inputs.at(-1)!;
	await hub.onEvent({ type: "agent_settled", sessionId: "main" });
	expect(h.store.getEvent(h.store.lastSeq("main", "turn.completed"))?.data)
		.toMatchObject({ status: "completed", pending_input_seqs: [lost.seq] });
	return lost;
}

async function publishAfterCarriedUser(h: ReturnType<typeof setup>, lateDelivery: boolean): Promise<boolean> {
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const lost = await carryUnconsumedUserInput(h);
	const injected = h.omo.wait("send_custom_message");
	const update = await reportThroughRouter(h, work, command, "after-carried-user");
	await injected;
	await hub.notifyWorkUpdates("main");
	hub.onEvent({ type: "agent_start", sessionId: "main" });
	consumeNotification(h);
	if (lateDelivery) consumeMainPrompt(h);
	expect(h.store.mainInputConsumed(lost)).toBe(lateDelivery);
	const result = await h.router.request(h.request("publish", { update_ids: [update.id], text: "carried-result" })) as {
		events: StoredEvent[]; terminate: boolean;
	};
	expect(result.events[0]?.data).toMatchObject({ text: "carried-result", work_update_ids: [update.id] });
	return result.terminate;
}

test("a report-only publish terminates even when an earlier turn carried an unconsumed user input", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	// Without termination the model is called again after publish and must add a filler sentence.
	expect(await publishAfterCarriedUser(h, false)).toBe(true);
});

test("a publish does not terminate when the carried user input is delivered in the same run", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	// The user turn keeps its answer, so a response with no visible text is still re-prompted downstream.
	expect(await publishAfterCarriedUser(h, true)).toBe(false);
});

test("lost injection ACK is reconciled from actual custom history before recovery can send another notification", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	await hub.sendText("main", "old-delegation", userSource, "owner");
	consumeMainPrompt(h);
	hub.onEvent({ type: "agent_settled", sessionId: "main" });
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const ack = Promise.withResolvers<void>();
	h.omo.customGate = ack.promise;
	const injecting = h.omo.wait("send_custom_message");
	const update = await reportThroughRouter(h, work, command, "lost-ack");
	await injecting;
	const notification = hub.notifyWorkUpdates("main");
	await hub.onOmoStatus("disconnected");
	await h.router.onStatus("disconnected");
	ack.reject(new Error("lost_ack"));
	await notification;
	h.omo.customGate = null;
	h.omo.streaming = true;
	const count = h.omo.count("prompt");
	await hub.onOmoStatus("ready");
	await h.router.onStatus("ready");
	expect(h.omo.count("prompt")).toBe(count);
	expect(h.omo.count("send_custom_message")).toBe(1);
	expect(h.store.getWorkUpdate(update.id)?.notifiedSessionPath).toBe(main);
	expect(h.store.getWorkUpdate(update.id)?.reportedEventSeq).toBeNull();
	expect(h.store.mainTurn("main")?.source.origin).toBe("work_update");

	// Cold main: no living execution is assumed from the retained path or old input.
	await hub.onOmoStatus("disconnected");
	await h.router.onStatus("disconnected");
	h.omo.streaming = false;
	const mark = h.omo.calls.length;
	const reinjected = h.omo.wait("send_custom_message", 2);
	await hub.onOmoStatus("ready");
	await reinjected;
	await hub.notifyWorkUpdates("main");
	expect(h.omo.count("prompt")).toBe(count);
	const calls = h.omo.calls.slice(mark);
	expect(calls.findIndex((call) => call.type === "get_entries"))
		.toBeLessThan(calls.findIndex((call) => call.type === "send_custom_message"));
	expect(h.mainEvents.filter((event) => event.type === "turn.completed").at(-1)?.data)
		.toEqual({ status: "interrupted" });
	expect(h.store.getWorkUpdate(update.id)?.reportedEventSeq).toBeNull();
});

test("disconnect before publish commit preserves unreported updates; after commit recovery preserves the report reference", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const injected = h.omo.wait("send_custom_message");
	const update = await reportThroughRouter(h, work, command, "commit-boundary");
	await injected;
	await hub.notifyWorkUpdates("main");
	const identity = Promise.withResolvers<void>();
	h.omo.identityGate = identity.promise;
	const validating = h.omo.wait("extension_request", h.omo.count("extension_request") + 1);
	const pending = h.http(h.request("publish", { update_ids: [update.id], text: "before-commit" }));
	await validating;
	await hub.onOmoStatus("disconnected");
	await h.router.onStatus("disconnected");
	identity.resolve();
	expect((await pending).status).toBe(503);
	expect(h.store.getWorkUpdate(update.id)?.reportedEventSeq).toBeNull();
	expect(h.store.recentEvents("main").filter((event) => event.type === "message.final")).toEqual([]);
	h.omo.identityGate = null;
	await hub.onOmoStatus("ready");
	await h.router.onStatus("ready");
	await hub.notifyWorkUpdates("main");
	h.publicationDelivery.drop = true; // Commit succeeds, but no client receives its broadcast.
	consumeNotification(h);
	const result = await h.router.request(h.request("publish", { update_ids: [update.id], text: "after-commit" })) as { events: StoredEvent[] };
	const seq = result.events[0]!.seq;
	expect(h.mainEvents.some((event) => event.type === "message.final")).toBe(false);
	await hub.onOmoStatus("disconnected");
	h.router.stop();
	h.closeStore();
	const reopened = new Store(h.dir);
	const recoveredEvents: Envelope[] = [];
	const replacement = new Hub(reopened, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
		cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko",
	}, (event) => recoveredEvents.push(event));
	replacement.attachOmo(h.omo as unknown as OmoClient);
	try {
		const prompts = h.omo.count("prompt");
		await replacement.onOmoStatus("ready");
		expect(recoveredEvents.find((event) => event.type === "turn.completed")?.data)
			.toEqual({ status: "completed", report_event_seq: seq });
		expect(reopened.getWorkUpdate(update.id)?.reportedEventSeq).toBe(seq);
		expect(reopened.recentEvents("main").filter((event) => event.type === "message.final")).toHaveLength(1);
		expect(h.omo.count("prompt")).toBe(prompts);
	} finally {
		await replacement.onOmoStatus("disconnected");
		reopened.close();
	}
});

test("replacement main includes current unfinished work in its first notification and consumes handoff only after receipt", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	await hub.sendText("main", "context", userSource, "owner");
	consumeMainPrompt(h);
	hub.onEvent({ type: "agent_settled", sessionId: "main" });
	await hub.rotateSession("main", "manual");
	const path = h.store.getConversation("main")!.threadId!;
	const { work, command } = h.store.createWork({
		ownerConv: "main", title: "unfinished", goal: "verify", cwd: "/work",
		sessionPath: "/sessions/unfinished.jsonl", requestKey: "handoff-fixture",
		sourceSessionPath: path, payload: { instructions: "wait" },
	});
	h.store.recordWorkUpdate(work.id, {
		sourceKey: "waiting", kind: "waiting", commandSeq: command.seq,
		summary: "external wait", details: {},
	});
	const handoff = h.store.getSessionMeta("main").handoff;
	expect(handoff).not.toBeNull();
	const ack = Promise.withResolvers<void>();
	h.omo.customGate = ack.promise;
	const injecting = h.omo.wait("send_custom_message");
	const notification = hub.notifyWorkUpdates("main");
	try {
		await injecting;
		const call = h.omo.calls.find((candidate) => candidate.type === "send_custom_message")!;
		const content = JSON.parse(String(call.params.content));
		expect(content.handoff).toBe(handoff);
		expect(content.works).toContainEqual(expect.objectContaining({
			id: work.id, cwd: "/work", status: "waiting", latest_command_seq: command.seq,
		}));
		expect(h.store.getSessionMeta("main").handoff).toBe(handoff);
		expect(h.store.unreportedWorkUpdates("main")[0]?.notifiedSessionPath).toBeNull();
		ack.resolve();
		await notification;
		expect(h.store.getSessionMeta("main").handoff).toBeNull();
		expect(h.store.unreportedWorkUpdates("main")[0]?.notifiedSessionPath).toBe(path);
		expect(h.store.unreportedWorkUpdates("main")[0]?.reportedEventSeq).toBeNull();
	} finally {
		ack.resolve();
		await notification;
	}
});

test("a required inbox question recovers on gateway readiness and answers through the recovered binding", async () => {
	// Given: the previous gateway persisted a decision, but this gateway has no work binding yet.
	const h = setup(30_000, true, true);
	await h.mainReady;
	const { work, command } = await h.start();
	h.store.setWorkCommandDelivery(command.id, "accepted");
	const decision = h.store.createDecision({
		ownerConv: work.ownerConv, scope: `work:${work.id}`, workId: work.id,
		sourceSessionPath: work.sessionPath, sourceRequestId: "reconnect-question", sourceCommandSeq: command.seq,
		method: "question", payload: { title: "Choose", questions: [{ id: "q", question: "Choose", options: [{ label: "A" }] }] },
		bindingState: "unknown", required: true,
	});
	h.store.recordWorkUpdate(work.id, { sourceKey: "persisted-question", commandSeq: command.seq,
		kind: "question", summary: "waiting for answer", details: null });
	h.omo.pendingQuestions = [{
		type: "extension_ui_request", method: "question", id: "reconnect-question", waitForAnswer: true,
		questions: [{ id: "q", question: "Choose", options: [{ label: "A" }] }],
	}];
	expect(h.bound).toEqual([]);
	// When: OMO becomes ready and the gateway restores the native pending-question snapshot.
	await h.router.onStatus("ready");
	// Then: the same inbox decision has a live new binding and accepts an answer.
	const recovered = h.bound.at(-1)?.owner;
	if (!recovered || !h.hub) throw new Error("recovered_question_binding_missing");
	expect(h.store["allDecisions"](`work:${work.id}`)).toMatchObject([
		{ id: decision.id, status: "pending", bindingState: "live", method: "question" },
	]);
	expect(h.store.getWork(work.id)?.status).toBe("waiting_input");
	expect(h.hub.answerAction({
		actionId: scopedActionId(recovered.scope, "reconnect-question"), answers: { q: { selected: ["A"] } },
	})).toBe(true);
	expect(h.omo.sent.at(-1)?.sessionId).toBe(recovered.sessionId);
	expect(h.errors).toEqual([]);
});

test("acknowledged worker questions do not hold main rotation and survive stale release", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	await hub.sendText("main", "main-input", userSource, "owner");
	consumeMainPrompt(h);
	hub.onEvent({ type: "agent_settled", sessionId: "main" });
	const gate = Promise.withResolvers<void>();
	h.omo.openGate = gate.promise;
	const question = { id: "worker-question", questions: [{ id: "q", question: "Choose", options: [{ label: "A" }] }] };
	h.omo.pendingQuestions = [{ type: "extension_ui_request", method: "question", ...question }];
	const opening = h.omo.wait("open_session", h.omo.count("open_session") + 1);
	const { work } = await h.start();
	const dispatch = h.router.dispatch(work.id);
	await opening;
	h.router.onEvent({
		type: "extension_ui_request", sessionId: "worker-1", id: "worker-confirm",
		method: "confirm", scope: "work:forged", conv: "forged", title: "Confirm",
	});
	expect(hub.answerAction({ actionId: scopedActionId(`work:${work.id}`, question.id), cancel: true })).toBe(false);
	gate.resolve();
	await dispatch;
	const old = h.bound[0]!.owner;
	expect(h.mainEvents.filter((event) => event.type === "action.request").map((event) => (event.data as { actionId: string }).actionId))
		.toEqual([scopedActionId(old.scope, question.id), scopedActionId(old.scope, "worker-confirm")]);
	expect(hub.answerAction({ actionId: scopedActionId(old.scope, "worker-confirm"), confirmed: true })).toBe(true);
	// Bugs 72/86: a work and its questions belong to the work session; they never hold main's session rotation.
	expect(hub.rotationStatus().main?.blockers).toEqual([]);
	expect(hub.answerAction({ actionId: scopedActionId(old.scope, question.id), answers: { q: { selected: ["A"] } } })).toBe(true);
	expect(h.omo.sent.at(-1)?.sessionId).toBe(old.sessionId);
	h.router.onEvent({ type: "session_parked", sessionId: old.sessionId });
	h.omo.sessions.delete(old.sessionId);
	expect(hub.answerAction({ actionId: scopedActionId(old.scope, question.id), cancel: true })).toBe(false);
	h.omo.openGate = null;
	await h.router.reconcile(work.id);
	const current = h.bound.at(-1)!.owner;
	hub.releaseScopedUiOwner(old);
	expect(h.router.onEvent({ type: "session_closed", sessionId: old.sessionId })).toBe(false);
	expect(hub.answerAction({ actionId: scopedActionId(current.scope, question.id), cancel: true })).toBe(true);
	expect(h.omo.sent.at(-1)?.sessionId).toBe(current.sessionId);
	expect(h.omo.calls.filter((call) => call.type === "close_session")).toHaveLength(0);
});

test("the host publish tool propagates the router's report-only termination decision over actual HTTP", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const injected = h.omo.wait("send_custom_message");
	const update = await reportThroughRouter(h, work, command, "extension-publish");
	await injected;
	await hub.notifyWorkUpdates("main");
	consumeNotification(h);
	type Api = Parameters<typeof taskControl>[0];
	type Tool = Parameters<Api["registerTool"]>[0];
	const tools = new Map<string, Tool>();
	taskControl({
		sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" },
		rpc: { handle() {}, emit() {} }, events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
		on() {}, registerTool(tool) { tools.set(tool.name, tool); },
		appendEntry() { throw new Error("main_must_not_append_worker_reports"); },
	});
	const tool = tools.get("zgw_work_publish");
	if (!tool) throw new Error("missing_publish_tool");
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => h.router.handleHttp(req, true, token) });
	const tokenPath = join(h.dir, "test-token");
	writeFileSync(tokenPath, token);
	const oldUrl = process.env.ZGW_WORK_URL;
	const oldToken = process.env.ZGW_OMO_TOKEN_FILE;
	process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
	process.env.ZGW_OMO_TOKEN_FILE = tokenPath;
	try {
		const context = { sessionManager: { getSessionFile: () => main, getEntries: () => [] } };
		const result = await tool.execute("publish-call", { update_ids: [update.id], text: "extension-result" }, undefined, undefined, context) as { terminate?: boolean };
		expect(result.terminate).toBe(true);
		await hub.sendText("main", "user-follow-up", userSource, "owner");
		const repeated = await tool.execute("publish-again", { update_ids: [update.id], text: "extension-result" }, undefined, undefined, context) as { terminate?: boolean };
		expect(repeated.terminate).toBeUndefined();
		expect(h.store.recentEvents("main").filter((event) => event.type === "message.final")).toHaveLength(1);
	} finally {
		server.stop(true);
		if (oldUrl === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = oldUrl;
		if (oldToken === undefined) delete process.env.ZGW_OMO_TOKEN_FILE; else process.env.ZGW_OMO_TOKEN_FILE = oldToken;
	}
});

test("the main precomment tool records one immediate message per call and returns failures as results", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	type Api = Parameters<typeof taskControl>[0];
	type Tool = Parameters<Api["registerTool"]>[0];
	const tools = new Map<string, Tool>();
	taskControl({
		sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" },
		rpc: { handle() {}, emit() {} }, events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
		on() {}, registerTool(tool) { tools.set(tool.name, tool); },
		appendEntry() { throw new Error("precomment_must_not_append_entries"); },
	});
	const tool = tools.get("zgw_precomment");
	if (!tool) throw new Error("missing_precomment_tool");
	const workerTools = new Map<string, Tool>();
	taskControl({
		sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "w" },
		rpc: { handle() {}, emit() {} }, events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
		on() {}, registerTool(t) { workerTools.set(t.name, t); }, appendEntry() {},
	});
	expect(workerTools.has("zgw_precomment")).toBe(false);
	let up = true;
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => up ? h.router.handleHttp(req, true, token) : Response.json({ error: "down" }, { status: 503 }) });
	const tokenPath = join(h.dir, "test-token");
	writeFileSync(tokenPath, token);
	const oldUrl = process.env.ZGW_WORK_URL;
	const oldToken = process.env.ZGW_OMO_TOKEN_FILE;
	process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
	process.env.ZGW_OMO_TOKEN_FILE = tokenPath;
	try {
		const context = { sessionManager: { getSessionFile: () => main, getEntries: () => [] } };
		const run = async (call: string, text: unknown) =>
			(await tool.execute(call, { text }, undefined, undefined, context) as { details: Record<string, unknown> }).details;
		const first = await run("pre-1", "  로그를 읽는 중입니다  ");
		const second = await run("pre-2", "빌드 결과를 확인하는 중입니다");
		const stored = h.store.recentEvents("main").filter((event) => event.type === "message.precomment");
		expect(stored.map((event) => event.data)).toEqual([{ text: "로그를 읽는 중입니다" }, { text: "빌드 결과를 확인하는 중입니다" }]);
		expect([first, second]).toEqual(stored.map((event) => ({ recorded: true, message_id: event.seq })));
		for (const bad of ["", "   ", "두\n줄", "x".repeat(201), 7]) {
			expect(await run("bad", bad)).toEqual({ recorded: false, error: "invalid_precomment" });
		}
		up = false;
		expect(await run("down", "연결이 끊긴 상태")).toMatchObject({ recorded: false, error: expect.stringContaining("work_http_503") });
		up = true;
		// The gateway checks the same boundary when a caller skips the bridge.
		const direct = await fetch(`http://127.0.0.1:${server.port}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "precomment", requestKey: JSON.stringify([main, "direct"]), sourceSessionPath: main, payload: { text: "a\nb" } }),
		});
		expect(direct.status).toBe(400);
		expect(h.store.recentEvents("main").filter((event) => event.type === "message.precomment")).toHaveLength(2);
	} finally {
		server.stop(true);
		if (oldUrl === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = oldUrl;
		if (oldToken === undefined) delete process.env.ZGW_OMO_TOKEN_FILE; else process.env.ZGW_OMO_TOKEN_FILE = oldToken;
	}
});

test("the main report tool accepts JSON-string details for a received recheck and still requires that exact command", async () => {
	type Api = Parameters<typeof taskControl>[0];
	type Tool = Parameters<Api["registerTool"]>[0];
	type Entry = { id: string; type: string; customType?: string; data?: unknown; message?: { role: string; content: unknown } };
	const tools = new Map<string, Tool>();
	const entries: Entry[] = [];
	taskControl({
		sessionKind: "interactive", sessionContext: { zgw_role: "main", zgw_conv: "main" },
		rpc: { handle() {}, emit() {} }, events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
		on() {}, registerTool(tool) { tools.set(tool.name, tool); },
		appendEntry(customType, data) { entries.push({ id: `entry-${entries.length}`, type: "custom", customType, data }); },
	});
	const tool = tools.get("zgw_work_report");
	if (!tool) throw new Error("missing_report_tool");
	const decisionId = crypto.randomUUID();
	const submissionId = crypto.randomUUID();
	entries.push({ id: "user", type: "message", message: { role: "user", content: `ZGW_DECISION_COMMAND ${JSON.stringify({
		decision_id: decisionId, decision_operation: "recheck", decision_revision: 2, submission_id: submissionId,
	})}` } });
	const bodies: unknown[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (req) => {
		bodies.push(await req.json());
		return Response.json({ decision: { id: "replacement" } });
	} });
	const dir = mkdtempSync(join(tmpdir(), "zgw-main-report-"));
	const tokenPath = join(dir, "test-token");
	writeFileSync(tokenPath, token);
	const oldUrl = process.env.ZGW_WORK_URL;
	const oldToken = process.env.ZGW_OMO_TOKEN_FILE;
	process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
	process.env.ZGW_OMO_TOKEN_FILE = tokenPath;
	try {
		const context = { sessionManager: { getSessionFile: () => main, getEntries: () => entries } };
		const details = {
			replaces_decision_id: decisionId, submission_id: submissionId,
			replacement: { method: "select", required: true, payload: { title: "Current", options: ["A"] } },
		};
		for (const [call, value, error] of [
			["unreceived", JSON.stringify({ ...details, replaces_decision_id: crypto.randomUUID() }), "report_command_not_received"],
			["wrong-submission", JSON.stringify({ ...details, submission_id: crypto.randomUUID() }), "report_command_not_received"],
			["not-json", "{replaces_decision_id", "main_question_command_required"],
			["json-array", JSON.stringify([details]), "main_question_command_required"],
		] as const) {
			await expect(tool.execute(call, { kind: "question", summary: "Current", details: value }, undefined, undefined, context))
				.rejects.toThrow(error);
		}
		expect(bodies).toHaveLength(0);
		expect(entries).toHaveLength(1);
		await tool.execute("string-details", { kind: "question", summary: "Current", details: JSON.stringify(details) }, undefined, undefined, context);
		expect(entries[1]?.data).toMatchObject({ command_id: submissionId, owner_conv: "main", details });
		expect(bodies).toEqual([expect.objectContaining({
			operation: "report", payload: { work_id: null, entry_id: "entry-1", report: entries[1]?.data, owner_conv: "main" },
		})]);
	} finally {
		server.stop(true);
		rmSync(dir, { recursive: true, force: true });
		if (oldUrl === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = oldUrl;
		if (oldToken === undefined) delete process.env.ZGW_OMO_TOKEN_FILE; else process.env.ZGW_OMO_TOKEN_FILE = oldToken;
	}
});

test("the worker report tool finds a received envelope that OMO extended with an injected block, and still refuses an unreceived seq", async () => {
	type Api = Parameters<typeof taskControl>[0];
	type Tool = Parameters<Api["registerTool"]>[0];
	type Entry = { id: string; type: string; customType?: string; data?: unknown; message?: { role: string; content: unknown } };
	const tools = new Map<string, Tool>();
	const entries: Entry[] = [];
	const workId = crypto.randomUUID();
	taskControl({
		sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: workId, zgw_conv: "main" },
		rpc: { handle() {}, emit() {} }, events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
		on() {}, registerTool(tool) { tools.set(tool.name, tool); },
		appendEntry(customType, data) { entries.push({ id: `entry-${entries.length}`, type: "custom", customType, data }); },
	});
	const tool = tools.get("zgw_work_report");
	if (!tool) throw new Error("missing_report_tool");
	const commandId = crypto.randomUUID();
	// Recorded shape (work 11317e4b, commands 3/8/12/15): OMO appended an ulw-execute block to the steered envelope.
	entries.push({ id: "user", type: "message", message: { role: "user", content: [{ type: "text", text:
		`ZGW_WORK_COMMAND ${JSON.stringify({ version: 1, work_id: workId, command_id: commandId, command_seq: 3, kind: "instruct", payload: { instructions: "x" } })}` +
		"\n\n<omo-senpi-ulw-execute>\nAn active ulw-execute plan.\n</omo-senpi-ulw-execute>" }] } });
	const bodies: unknown[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (req) => {
		bodies.push(await req.json());
		return Response.json({ update: { id: "u" } });
	} });
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-report-"));
	const tokenPath = join(dir, "test-token");
	writeFileSync(tokenPath, token);
	const oldUrl = process.env.ZGW_WORK_URL;
	const oldToken = process.env.ZGW_OMO_TOKEN_FILE;
	process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
	process.env.ZGW_OMO_TOKEN_FILE = tokenPath;
	try {
		const context = { sessionManager: { getSessionFile: () => "/work.jsonl", getEntries: () => entries } };
		await expect(tool.execute("unreceived", { kind: "completed", scope: "work", command_seq: 4, summary: "done", details: {} }, undefined, undefined, context))
			.rejects.toThrow("report_command_not_received");
		expect(bodies).toHaveLength(0);
		await tool.execute("received", { kind: "completed", scope: "work", command_seq: 3, summary: "done", details: {} }, undefined, undefined, context);
		expect(entries[1]?.data).toMatchObject({ work_id: workId, command_id: commandId, command_seq: 3, kind: "completed" });
		expect(bodies).toHaveLength(1);
	} finally {
		server.stop(true);
		rmSync(dir, { recursive: true, force: true });
		if (oldUrl === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = oldUrl;
		if (oldToken === undefined) delete process.env.ZGW_OMO_TOKEN_FILE; else process.env.ZGW_OMO_TOKEN_FILE = oldToken;
	}
});

test("a live lost custom ACK cannot hold later wakes after settled; receipt is reconciled before another injection", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const ack = Promise.withResolvers<void>();
	h.omo.customGate = ack.promise;
	const injecting = h.omo.wait("send_custom_message");
	const first = await reportThroughRouter(h, work, command, "live-lost-first");
	await injecting;
	const firstFlight = hub.notifyWorkUpdates("main");
	try {
		hub.onEvent({ type: "agent_start", sessionId: "main" });
		await h.router.request(h.request("publish", { update_ids: [first.id], text: "first-result" }));
		const mark = h.omo.calls.length;
		const nextInjection = h.omo.wait("send_custom_message", 2);
		hub.onEvent({ type: "agent_settled", sessionId: "main" });
		h.omo.customGate = null;
		const second = await reportThroughRouter(h, work, command, "live-lost-second");
		await nextInjection;
		await firstFlight;
		await hub.notifyWorkUpdates("main");
		const calls = h.omo.calls.slice(mark);
		expect(calls.findIndex((call) => call.type === "get_entries"))
			.toBeLessThan(calls.findIndex((call) => call.type === "send_custom_message"));
		expect(h.omo.currentStatus).toBe("ready");
		expect(h.store.getWorkUpdate(first.id)?.notifiedSessionPath).toBe(main);
		expect(h.store.getWorkUpdate(second.id)?.reportedEventSeq).toBeNull();
		await hub.sendText("main", "after-settled-user", userSource, "owner");
		expect(h.store.mainTurn("main")?.source).toEqual({
			origin: "user", input_ref: { message_seq: h.store.lastSeq("main", "message.user") },
		});
		expect(h.errors).toEqual([]);
	} finally {
		ack.resolve();
		await firstFlight;
	}
});

for (const historyMatches of [true, false]) {
	test(`custom ACK timeout reconciles exact history without treating absence as receipt (${historyMatches})`, async () => {
		const h = setup(20, true);
		await h.mainReady;
		const hub = h.hub!;
		const { work, command } = await h.start();
		await h.router.dispatch(work.id);
		const ack = Promise.withResolvers<void>();
		h.omo.customGate = ack.promise;
		const injected = h.omo.wait("send_custom_message");
		const update = await reportThroughRouter(h, work, command, `timeout-${historyMatches}`);
		await injected;
		const flight = hub.notifyWorkUpdates("main");
		try {
			if (!historyMatches) {
				h.omo.entries.set("main", [{
					id: "unrelated", type: "custom_message", customType: "zgw.work_update",
					details: { notification_id: "different-notification" },
				}]);
			}
			await flight; // The receipt deadline itself is the behavior under test.
			expect(h.store.getWorkUpdate(update.id)?.notifiedSessionPath).toBe(historyMatches ? main : null);
			expect(h.store.getWorkUpdate(update.id)?.reportedEventSeq).toBeNull();
			expect(h.omo.count("send_custom_message")).toBe(1);
			expect(h.mainEvents.some((event) => event.type === "notice"
				&& (event.data as { kind?: string }).kind === "work-input-receipt-unknown")).toBe(!historyMatches);
			await hub.sendText("main", "still-responsive", userSource, "owner");
			const prompt = h.omo.calls.filter((call) => call.type === "prompt" && call.params.sessionId === "main").at(-1);
			expect(prompt?.params.streamingBehavior).toBe("steer");
			expect(mainPromptBody(prompt?.params.message)).toBe("still-responsive");
		} finally {
			ack.resolve();
			await flight;
		}
	});
}

test("recovery cannot close a user input accepted while the older reporting history is in flight", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	await hub.sendText("main", "old-delegation", userSource, "owner");
	consumeMainPrompt(h);
	hub.onEvent({ type: "agent_settled", sessionId: "main" });
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const injected = h.omo.wait("send_custom_message");
	await reportThroughRouter(h, work, command, "recovery-race");
	await injected;
	await hub.notifyWorkUpdates("main");
	await hub.onOmoStatus("disconnected");
	await h.router.onStatus("disconnected");
	const release = Promise.withResolvers<void>();
	h.omo.entriesGate = release.promise;
	const reading = h.omo.wait("get_entries", h.omo.count("get_entries") + 1);
	const recovering = hub.onOmoStatus("ready");
	try {
		await reading;
		const completed = h.store.lastSeq("main", "turn.completed");
		await hub.sendText("main", "new-user", userSource, "owner");
		const messageSeq = h.store.lastSeq("main", "message.user");
		release.resolve();
		await recovering;
		expect(h.store.lastSeq("main", "turn.completed")).toBe(completed);
		expect(h.store.mainTurn("main")?.source).toEqual({ origin: "user", input_ref: { message_seq: messageSeq } });
		expect(h.omo.calls.filter((call) => call.type === "prompt" && call.params.sessionId === "main").map((call) => mainPromptBody(call.params.message)))
			.toEqual(["old-delegation", "new-user"]);
	} finally {
		release.resolve();
		await recovering;
		h.omo.entriesGate = null;
	}
});

test("ready attaches main before a worker with no reports, and worker admission does not block main input", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	await hub.onOmoStatus("disconnected");
	await h.router.onStatus("disconnected");
	const { work, command } = h.store.createWork({
		ownerConv: "main", title: "pending", goal: "verify", cwd: "/work",
		sessionPath: "/sessions/ready-worker.jsonl", requestKey: "ready-worker",
		sourceSessionPath: main, payload: { instructions: "wait" },
	});
	const mark = h.omo.calls.length;
	await hub.onOmoStatus("ready");
	expect(h.omo.calls.slice(mark).find((call) => call.type === "open_session")?.params)
		.toMatchObject({ sessionPath: main, kind: "interactive", context: { zgw_role: "main" } });
	const gate = Promise.withResolvers<void>();
	h.omo.openGate = gate.promise;
	const workerOpening = h.omo.wait("open_session", h.omo.count("open_session") + 1);
	const workReady = h.router.onStatus("ready");
	try {
		await workerOpening;
		await hub.sendText("main", "while-worker-opens", userSource, "owner");
		expect(h.store.mainTurn("main")?.source.origin).toBe("user");
		expect(h.bound).toEqual([]);
		expect(h.store.getWorkCommand(command.id)?.delivery).toBe("pending");
		gate.resolve();
		await workReady;
		await h.router.dispatch(work.id);
		expect(h.bound[0]?.owner).toMatchObject({ conv: "main", scope: `work:${work.id}`, sessionPath: work.sessionPath });
		expect(h.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
	} finally {
		gate.resolve();
		await workReady;
	}
});

test("accepted user intent survives notification admission disconnect and is dispatched once", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	await hub.sendText("main", "old-delegation", userSource, "owner");
	consumeMainPrompt(h);
	hub.onEvent({ type: "agent_settled", sessionId: "main" });
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	hub.onEvent({ type: "session_parked", sessionId: "main" });
	const gate = Promise.withResolvers<void>();
	h.omo.openGate = gate.promise;
	const opening = h.omo.wait("open_session", h.omo.count("open_session") + 1);
	await reportThroughRouter(h, work, command, "admission-result");
	await opening;
	const accepted = signal(h.events, "main", () => h.mainEvents.some((event) =>
		event.type === "message.user" && (event.data as { text?: string }).text === "admission-user"));
	const sending = hub.sendText("main", "admission-user", userSource, "owner");
	await accepted;
	const messageSeq = h.store.lastSeq("main", "message.user");
	try {
		expect(h.store.pendingMainUsers("main").map((event) => event.seq)).toEqual([messageSeq]);
		await hub.onOmoStatus("disconnected");
		await h.router.onStatus("disconnected");
		gate.resolve();
		await sending;
		const reopened = new Store(h.dir);
		try {
			expect(reopened.pendingMainUsers("main").map((event) => event.seq)).toEqual([messageSeq]);
		} finally { reopened.close(); }
		h.omo.openGate = null;
		await hub.onOmoStatus("ready");
		await h.router.onStatus("ready");
		await hub.notifyWorkUpdates("main");
		expect(h.store.pendingMainUsers("main")).toEqual([]);
		expect(h.omo.calls.filter((call) => call.type === "prompt"
			&& String(call.params.message).endsWith("admission-user"))).toHaveLength(1);
		expect(h.omo.calls.filter((call) => call.type === "prompt" && mainPromptBody(call.params.message) === "old-delegation")).toHaveLength(1);
		h.omo.streaming = true;
		await hub.onOmoStatus("disconnected");
		await h.router.onStatus("disconnected");
		await hub.onOmoStatus("ready");
		expect(h.omo.calls.filter((call) => call.type === "prompt"
			&& String(call.params.message).endsWith("admission-user"))).toHaveLength(1);
	} finally {
		gate.resolve();
		await sending;
	}
});

test("a dispatched user with lost ACK is uncertain, not a definitely-unsent admission retry", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const ack = Promise.withResolvers<Record<string, unknown>>();
	h.omo.promptGate = ack.promise;
	const dispatched = h.omo.wait("prompt");
	const sending = hub.sendText("main", "uncertain-user", userSource, "owner");
	await dispatched;
	try {
		expect(h.store.pendingMainUsers("main")).toEqual([]);
		await hub.onOmoStatus("disconnected");
		ack.resolve({});
		await sending;
		h.omo.promptGate = null;
		await hub.onOmoStatus("ready");
		expect(h.omo.calls.filter((call) => call.type === "prompt")).toHaveLength(1);
		expect(h.mainEvents.some((event) => event.type === "notice"
			&& (event.data as { kind?: string }).kind === "user-input-receipt-unknown")).toBe(true);
	} finally {
		ack.resolve({});
		await sending;
	}
});

test("an acknowledged queued notification survives bootstrap settle until exact consumption", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	h.omo.customHistory = false;
	const injected = h.omo.wait("send_custom_message");
	const update = await reportThroughRouter(h, work, command, "bootstrap-result");
	await injected;
	await hub.notifyWorkUpdates("main");
	hub.onEvent({ type: "agent_start", sessionId: "main" });
	await hub.onEvent({ type: "agent_settled", sessionId: "main" });
	expect(h.store.lastSeq("main", "turn.completed")).toBe(0);
	expect(h.store.mainTurn("main")?.source.origin).toBe("work_update");
	expect(h.omo.count("send_custom_message")).toBe(1);
	hub.onEvent({ type: "agent_start", sessionId: "main" });
	consumeNotification(h);
	const published = await h.router.request(h.request("publish", { update_ids: [update.id], text: "native-result" })) as {
		events: StoredEvent[]; terminate: boolean;
	};
	expect(published.terminate).toBe(true);
	hub.onEvent({ type: "agent_settled", sessionId: "main" });
	expect(h.mainEvents.filter((event) => event.type === "turn.completed").at(-1)?.data)
		.toEqual({ status: "completed", report_event_seq: published.events[0]!.seq });
});

test("missing ACK and missing history reply have a bounded uncertain outcome without late-generation writes", async () => {
	const h = setup(10, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const replies: Promise<unknown>[] = [];
	const rpcCommand = h.omo.command.bind(h.omo);
	h.omo.command = <T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
		const response = rpcCommand<T>(type, params);
		if (type === "send_custom_message" || (type === "get_entries" && params.sessionId === "main")) replies.push(response);
		return response;
	};
	h.store.setHandoff("main", "pending-handoff");
	const ack = Promise.withResolvers<void>();
	const history = Promise.withResolvers<void>();
	h.omo.customGate = ack.promise;
	h.omo.entriesGate = history.promise;
	const uncertain = signal(h.events, "main", () => h.mainEvents.some((event) =>
		event.type === "notice" && (event.data as { kind?: string }).kind === "work-input-receipt-unknown"));
	const injected = h.omo.wait("send_custom_message");
	// Report verification also reads entries, so hold only main history after the report is accepted.
	h.omo.entriesGate = null;
	const update = await reportThroughRouter(h, work, command, "missing-history");
	h.omo.entriesGate = history.promise;
	await injected;
	const flight = hub.notifyWorkUpdates("main");
	try {
		await uncertain;
		await flight;
		expect(h.store.getWorkUpdate(update.id)?.notifiedSessionPath).toBeNull();
		expect(h.store.getWorkUpdate(update.id)?.reportedEventSeq).toBeNull();
		await hub.sendText("main", "responsive-user", userSource, "owner");
		expect(h.omo.count("send_custom_message")).toBe(1);
		await hub.onOmoStatus("disconnected");
		history.resolve();
		ack.resolve();
		await Promise.all(replies);
		expect(h.store.getWorkUpdate(update.id)?.notifiedSessionPath).toBeNull();
		expect(h.store.getWorkUpdate(update.id)?.reportedEventSeq).toBeNull();
	} finally {
		history.resolve();
		ack.resolve();
		await flight;
		await Promise.all(replies);
	}
});

test("ready recovery reads one work session at a time", async () => {
	const h = setup();
	for (const id of ["serial-a", "serial-b", "serial-c"]) await h.start(id);
	await h.router.onStatus("disconnected");
	const gate = Promise.withResolvers<void>();
	h.omo.entriesGate = gate.promise;
	const mark = h.omo.calls.length;
	let opensAtFirstRead = -1;
	h.omo.events.on("command", ({ type }: { type: string }) => {
		if (type === "get_entries" && opensAtFirstRead < 0) {
			opensAtFirstRead = h.omo.calls.slice(mark).filter((call) => call.type === "open_session").length;
		}
	});
	const recovering = h.router.onStatus("ready");
	await h.omo.wait("get_entries", h.omo.count("get_entries") + 1);
	expect(opensAtFirstRead).toBe(1);
	gate.resolve();
	await recovering;
	expect(h.omo.calls.slice(mark).filter((call) => call.type === "open_session" || call.type === "get_entries").map((call) => call.type))
		.toEqual(["open_session", "get_entries", "open_session", "get_entries", "open_session", "get_entries"]);
	expect(h.errors).toEqual([]);
});


function workSession(h: ReturnType<typeof setup>, work: WorkItem): string {
	const session = [...h.omo.sessions.values()].find((candidate) => candidate.sessionPath === work.sessionPath);
	if (!session) throw new TypeError("worker session missing");
	return session.sessionId;
}
function entryReads(h: ReturnType<typeof setup>, sessionId: string): (string | null)[] {
	return h.omo.calls.filter((call) => call.type === "get_entries" && call.params.sessionId === sessionId)
		.map((call) => typeof call.params.since === "string" ? call.params.since : null);
}

test("work recovery reads only entries after its applied cursor, which survives a gateway restart", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const sid = workSession(h, work);
	const first = report(command, work.sessionPath, "progress", "report-1");
	h.omo.entries.set(sid, [{ id: "user-1", type: "message", message: { role: "user", content: "hello" } }, first.entry]);
	await h.router.reconcile(work.id);
	expect(entryReads(h, sid)).toEqual([null]);
	expect(h.store.workEntryCursor(work.id)).toBe("report-1");
	h.omo.entries.get(sid)?.push({ id: "user-2", type: "message", message: { role: "user", content: "more" } });
	await h.router.reconcile(work.id);
	expect(entryReads(h, sid)).toEqual([null, "report-1"]);
	expect(h.store.workEntryCursor(work.id)).toBe("user-2");

	const restarted = new WorkRouter(h.store, h.omo, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {} });
	cleanups.push(() => restarted.stop());
	await restarted.reconcile(work.id);
	expect(entryReads(h, sid)).toEqual([null, "report-1", "user-2"]);
	expect(h.store["listWorkUpdates"](work.id).filter((update) => update.sourceKey.includes("report-1"))).toHaveLength(1);
});

test("a cursor native no longer has is rebuilt from one whole-session read", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const sid = workSession(h, work);
	h.omo.entries.set(sid, [report(command, work.sessionPath, "progress", "report-1").entry]);
	h.store.setWorkEntryCursor(work.id, "gone");
	await h.router.reconcile(work.id);
	expect(entryReads(h, sid)).toEqual(["gone", null]);
	expect(h.store.workEntryCursor(work.id)).toBe("report-1");
	expect(h.store["listWorkUpdates"](work.id).filter((update) => update.sourceKey.includes("report-1"))).toHaveLength(1);
});

test("a completion deferred by a required decision stays after the cursor and is read again", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	h.store.createDecision({
		ownerConv: "main", scope: `work:${work.id}`, workId: work.id,
		sourceSessionPath: work.sessionPath, sourceRequestId: "pending-question", sourceCommandSeq: command.seq,
		method: "select", payload: { title: "Pending", options: ["A"] }, bindingState: "unknown",
	});
	const sid = workSession(h, work);
	h.omo.entries.set(sid, [
		report(command, work.sessionPath, "progress", "progress-1").entry,
		report(command, work.sessionPath, "completed", "done-1").entry,
		{ id: "after", type: "message", message: { role: "assistant", content: "done" } },
	]);
	await h.router.reconcile(work.id);
	expect(h.store.workEntryCursor(work.id)).toBe("progress-1");
	expect(h.store.getWork(work.id)?.status).toBe("waiting_input");
	await h.router.reconcile(work.id);
	expect(entryReads(h, sid)).toEqual([null, "progress-1"]);
	expect(h.store.workEntryCursor(work.id)).toBe("progress-1");
});

test("a question report without an inbox decision is refused over HTTP and skipped by recovery; with one it waits for input (bug 24)", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const sid = workSession(h, work);
	const bare = report(command, work.sessionPath, "question", "question-1");
	h.omo.entries.set(sid, [bare.entry]);
	const refused = await h.http(h.request("report", { work_id: work.id, entry_id: bare.entry.id, report: bare.entry.data }, "question-1", work.sessionPath));
	expect(refused.status).toBe(409);
	expect(await refused.json()).toMatchObject({ error: "question_without_decision", ids: [work.id] });
	h.omo.entries.get(sid)?.push(report(command, work.sessionPath, "progress", "progress-1").entry);
	await h.router.reconcile(work.id);
	expect(h.store.workEntryCursor(work.id)).toBe("progress-1");
	expect(h.store["listWorkUpdates"](work.id).filter((update) => update.kind !== "observation").map((update) => update.kind)).toEqual(["progress"]);
	expect(h.store.getWork(work.id)?.status).not.toBe("waiting_input");

	h.store.createDecision({
		ownerConv: "main", scope: `work:${work.id}`, workId: work.id,
		sourceSessionPath: work.sessionPath, sourceRequestId: "asked", sourceCommandSeq: command.seq,
		method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "live",
	});
	const asked = report(command, work.sessionPath, "question", "question-2");
	h.omo.entries.get(sid)?.push(asked.entry);
	expect((await h.http(h.request("report", { work_id: work.id, entry_id: asked.entry.id, report: asked.entry.data }, "question-2", work.sessionPath))).status).toBe(200);
	expect(h.store.getWork(work.id)?.status).toBe("waiting_input");
});

test("whole-session reads stay one at a time when works reconcile outside ready recovery", async () => {
	const h = setup();
	const a = await h.start("whole-a");
	const b = await h.start("whole-b");
	await h.router.dispatch(a.work.id);
	await h.router.dispatch(b.work.id);
	let inFlight = 0;
	let most = 0;
	const command = h.omo.command.bind(h.omo);
	h.omo.command = async <T,>(type: string, params: Record<string, unknown> = {}): Promise<T> => {
		const whole = type === "get_entries" && params.since === undefined;
		if (whole) most = Math.max(most, ++inFlight);
		try { return await command<T>(type, params); } finally { if (whole) inFlight--; }
	};
	const gate = Promise.withResolvers<void>();
	h.omo.entriesGate = gate.promise;
	const states = h.omo.count("get_state");
	const both = Promise.all([h.router.reconcile(a.work.id), h.router.reconcile(b.work.id)]);
	// Each reconcile asks for its entries in the same step as its state, so both reads have been requested here.
	await h.omo.wait("get_state", states + 2);
	gate.resolve();
	await both;
	expect(most).toBe(1);
	expect(entryReads(h, workSession(h, a.work))).toEqual([null]);
	expect(entryReads(h, workSession(h, b.work))).toEqual([null]);
});

test("bug 127: the worker report tool unwraps JSON-string details to an object; a non-object string stays as sent", async () => {
	type Api = Parameters<typeof taskControl>[0];
	type Tool = Parameters<Api["registerTool"]>[0];
	type Entry = { id: string; type: string; customType?: string; data?: unknown; message?: { role: string; content: unknown } };
	const tools = new Map<string, Tool>();
	const entries: Entry[] = [];
	const workId = crypto.randomUUID();
	taskControl({
		sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: workId, zgw_conv: "main" },
		rpc: { handle() {}, emit() {} }, events: { emit() {}, on() { return () => {}; } }, sendMessage() {},
		on() {}, registerTool(tool) { tools.set(tool.name, tool); },
		appendEntry(customType, data) { entries.push({ id: `entry-${entries.length}`, type: "custom", customType, data }); },
	});
	const tool = tools.get("zgw_work_report");
	if (!tool) throw new Error("missing_report_tool");
	const commandId = crypto.randomUUID();
	entries.push({ id: "user", type: "message", message: { role: "user", content:
		`ZGW_WORK_COMMAND ${JSON.stringify({ version: 1, work_id: workId, command_id: commandId, command_seq: 4, kind: "instruct", payload: { decision_operation: "recheck" } })}` } });
	const bodies: { payload: { report: { details: unknown } } }[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (req) => {
		bodies.push(await req.json());
		return Response.json({ ok: true });
	} });
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-report-details-"));
	const tokenPath = join(dir, "test-token");
	writeFileSync(tokenPath, token);
	const oldUrl = process.env.ZGW_WORK_URL;
	const oldToken = process.env.ZGW_OMO_TOKEN_FILE;
	process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
	process.env.ZGW_OMO_TOKEN_FILE = tokenPath;
	try {
		const context = { sessionManager: { getSessionFile: () => "/sessions/work.jsonl", getEntries: () => entries } };
		const details = { replaces_decision_id: crypto.randomUUID(), submission_id: crypto.randomUUID(), replacement: { method: "select", required: true, payload: { title: "Now", options: ["A"] } } };
		await tool.execute("string", { kind: "question", command_seq: 4, summary: "Now", details: JSON.stringify(details) }, undefined, undefined, context);
		await tool.execute("plain", { kind: "progress", command_seq: 4, summary: "Going", details: "still going" }, undefined, undefined, context);
		await tool.execute("array", { kind: "progress", command_seq: 4, summary: "Going", details: "[1]" }, undefined, undefined, context);
		expect(bodies.map((body) => body.payload.report.details)).toEqual([details, "still going", "[1]"]);
		expect(entries.filter((entry) => entry.customType === "zgw.work_report").map((entry) => (entry.data as { details: unknown }).details))
			.toEqual([details, "still going", "[1]"]);
	} finally {
		server.stop(true);
		rmSync(dir, { recursive: true, force: true });
		if (oldUrl === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = oldUrl;
		if (oldToken === undefined) delete process.env.ZGW_OMO_TOKEN_FILE; else process.env.ZGW_OMO_TOKEN_FILE = oldToken;
	}
});

test("bug 127: a recheck question report without object details is refused over HTTP with a detail and skipped by recovery", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	const sid = workSession(h, work);
	const decision = h.store.createDecision({
		ownerConv: "main", scope: `work:${work.id}`, workId: work.id,
		sourceSessionPath: work.sessionPath, sourceRequestId: "asked", sourceCommandSeq: command.seq,
		method: "select", payload: { title: "Which?", options: ["A"] }, bindingState: "closed",
	});
	const claim = h.store.claimDecision(decision.id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
	const recheck = h.store.getWorkCommand(claim.operation!.data.commandId!)!;
	const bad = report(recheck, work.sessionPath, "question", "recheck-1");
	const data = { ...bad.entry.data, details: JSON.stringify({ replaces_decision_id: decision.id }) };
	h.omo.entries.set(sid, [{ ...bad.entry, data }]);
	const refused = await h.http(h.request("report", { work_id: work.id, entry_id: bad.entry.id, report: data }, "recheck-1", work.sessionPath));
	expect(refused.status).toBe(400);
	expect(await refused.json()).toMatchObject({ error: "invalid_replacement_details", ids: [work.id], detail: expect.stringContaining("JSON object") });
	h.omo.entries.get(sid)?.push(report(command, work.sessionPath, "progress", "progress-1").entry);
	await h.router.reconcile(work.id);
	expect(h.store.workEntryCursor(work.id)).toBe("progress-1");
	expect(h.store.getDecision(decision.id)?.status).toBe("submitted");
});

// Housekeeping todo 11 = bug 282 todo 4: evidence reconcile at work events (T1-T4), never a timer.
function reconcileRig() {
	const audit: AuditLine[] = [];
	const children: { value: number | null } = { value: 0 };
	const extra: Partial<WorkRouterOptions> = { children: () => children.value, audit: { append: (line) => audit.push(line) } };
	const t = setup(30_000, false, false, undefined, extra);
	cleanups.push(() => setSystemTime());
	const alerts = (workId: string) => t.store["listWorkUpdates"](workId).filter((u) =>
		typeof u.details === "object" && u.details !== null && (u.details as Record<string, unknown>).reconcile === true);
	const updates: WorkItem[] = [];
	/** A new gateway process on the same store and native host. */
	const restart = (previous: WorkRouter) => {
		previous.stop();
		const router = new WorkRouter(t.store, t.omo, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {},
			onUpdate: (work) => updates.push(work), onError: (error) => t.errors.push(error), ...extra });
		cleanups.push(() => router.stop());
		return router;
	};
	return { ...t, audit, children, alerts, restart, updates };
}
/** Moves the wall clock forward so later evidence is strictly newer; the classifier never reads the clock. */
function later(ms = 1000) { setSystemTime(new Date(Date.now() + ms)); }
/** Lets an already scheduled dispatch start, then awaits that flight, which includes its reconcile (T1). */
async function settled(router: WorkRouter, workId: string) {
	await new Promise((resolve) => setImmediate(resolve));
	await router.dispatch(workId);
}
const unsettled = (store: Store, workId: string) => store["listWorkCommands"](workId).filter((c) => ["pending", "sending", "unknown"].includes(c.delivery));

test("reconcile (b): restart with an unknown command absent from an idle session asks main once", async () => {
	const t = reconcileRig();
	t.omo.promptError = new Error("socket_lost");
	const { work, command } = await t.start();
	await settled(t.router, work.id);
	expect(t.store.getWorkCommand(command.id)?.delivery).toBe("unknown");
	expect(t.alerts(work.id)).toEqual([]);
	t.omo.promptError = null;
	later();
	let router = t.restart(t.router);
	await router.onStatus("ready");
	await settled(router, work.id);
	const [alert, ...rest] = t.alerts(work.id);
	expect(rest).toEqual([]);
	expect(alert).toMatchObject({ sourceKey: `reconcile:reconcile_confirm_undelivered:${command.id}`, commandSeq: command.seq, reportedEventSeq: null,
		details: { source: "watcher", reconcile: true, requiresUserAction: true, row: "A1", commandId: command.id } });
	expect(["completed", "failed", "cancelled"]).not.toContain(t.store.getWork(work.id)?.status);
	expect(t.audit).toEqual([expect.objectContaining({ trigger: "work_event", actor: "reconcile", collector: "reconcile-work",
		id: `reconcile:reconcile_confirm_undelivered:${command.id}`, target: work.id, verdict: "confirm", method: null, ok: true })]);
	expect(router.reconcileItems()).toEqual([expect.objectContaining({ workId: work.id, kind: "confirm", reason: "reconcile_confirm_undelivered", commandId: command.id })]);
	// A second restart re-evaluates the same evidence: no new alert, no new audit line, nothing re-sent.
	later();
	router = t.restart(router);
	await router.onStatus("ready");
	await settled(router, work.id);
	expect(t.alerts(work.id)).toHaveLength(1);
	expect(t.audit).toHaveLength(1);
	expect(t.omo.count("prompt")).toBe(1);
	expect(t.errors).toEqual([]);
});

test("reconcile (c): restart that delivers a pending command raises no alert", async () => {
	const t = reconcileRig();
	const { work, command } = t.store.createWork({ ownerConv: "main", title: "work", goal: "verify", cwd: "/work",
		sessionPath: "/sessions/zgw-work-c.jsonl", requestKey: JSON.stringify([main, "c"]), sourceSessionPath: main, payload: { instructions: "do work" } });
	later();
	const router = t.restart(t.router);
	await router.onStatus("ready");
	await settled(router, work.id);
	expect(t.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
	expect(t.alerts(work.id)).toEqual([]);
	expect(t.audit).toEqual([]);
	expect(router.reconcileItems()).toEqual([]);
});

test("reconcile (d): main's cancel closes an undelivered work even if the session never admits it, and a new instruct reopens it", async () => {
	const t = reconcileRig();
	t.omo.promptError = new Error("socket_lost");
	const { work } = await t.start();
	await settled(t.router, work.id);
	t.omo.promptError = null;
	later();
	const router = t.restart(t.router);
	await router.onStatus("ready");
	await settled(router, work.id);
	expect(t.alerts(work.id)).toHaveLength(1);
	// The cancel's receipt is lost too; the fresh get_state is read after the cancel was created.
	// Agent isolation todo 18: the idle read also shows every owned execution ended (the engine's get_state lifecycle).
	t.omo.lifecycle = { state: "done", waitingOn: { children: 0, background: [], human: [] } };
	t.omo.promptError = new Error("socket_lost");
	t.omo.stateHook = () => later();
	const { command: cancel } = await router.request(t.request("cancel", { work_id: work.id, reason: "operator confirmed" })) as { command: WorkCommand };
	await settled(router, work.id);
	expect(t.store.getWork(work.id)).toMatchObject({ status: "cancelled", statusReason: "reconcile_cancel_unreachable" });
	expect(unsettled(t.store, work.id)).toEqual([]);
	expect(t.store.getWorkCommand(cancel.id)).toMatchObject({ delivery: "rejected", error: "reconcile_cancel_unreachable" });
	expect(t.updates.filter((w) => w.status === "cancelled")).toHaveLength(1);
	const close = t.audit.filter((line) => line.verdict === "act");
	expect(close).toEqual([expect.objectContaining({ trigger: "work_event", actor: "reconcile", collector: "reconcile-work",
		id: `reconcile:reconcile_cancel_unreachable:${cancel.id}`, target: work.id, method: "state", ok: true })]);
	expect(close[0]?.evidence).toMatchObject({ row: "D1", commandId: cancel.id });
	expect(router.reconcileItems()).toEqual([expect.objectContaining({ workId: work.id, kind: "close", reason: "reconcile_cancel_unreachable" })]);
	// IS-7: closure is recoverable; prior_command_unknown does not refuse the new instruct.
	t.omo.promptError = null;
	t.omo.stateHook = null;
	const { command: next } = await router.request(t.request("send", { work_id: work.id, instructions: "again" })) as { command: WorkCommand };
	await settled(router, work.id);
	expect(t.store.getWorkCommand(next.id)?.delivery).toBe("accepted");
	expect(t.store.getWork(work.id)?.status).toBe("submitted");
	expect(router.reconcileItems()).toEqual([]);
	expect(t.errors).toEqual([]);
});

test("reconcile (d): a cancel refused by a non-retryable native error closes the same way", async () => {
	const t = reconcileRig();
	const { work } = await t.start();
	await settled(t.router, work.id);
	// Agent isolation todo 18: the idle read also shows every owned execution ended (the engine's get_state lifecycle).
	t.omo.lifecycle = { state: "done", waitingOn: { children: 0, background: [], human: [] } };
	t.omo.promptError = new OmoCommandError("prompt", "session_not_accepting");
	t.omo.stateHook = () => later();
	const { command: cancel } = await t.router.request(t.request("cancel", { work_id: work.id, reason: "stop" })) as { command: WorkCommand };
	await settled(t.router, work.id);
	expect(t.store.getWorkCommand(cancel.id)?.delivery).toBe("rejected");
	expect(t.store.getWork(work.id)).toMatchObject({ status: "cancelled", statusReason: "reconcile_cancel_unreachable" });
	expect(t.audit.filter((line) => line.verdict === "act")).toHaveLength(1);
});

test("reconcile (e): an unexpected session_closed without a report fails the work and a restart sends nothing", async () => {
	const t = reconcileRig();
	const { work, command } = await t.start();
	await settled(t.router, work.id);
	const sessionId = t.bound.at(-1)!.owner.sessionId;
	later();
	t.router.onEvent({ type: "session_closed", sessionId, reason: "error" });
	await settled(t.router, work.id);
	expect(t.store.getWork(work.id)).toMatchObject({ status: "failed", statusReason: "reconcile_session_closed" });
	expect(unsettled(t.store, work.id)).toEqual([]);
	expect(t.audit).toEqual([expect.objectContaining({ id: `reconcile:reconcile_session_closed:${command.id}`, verdict: "act", method: "state", ok: true })]);
	const prompts = t.omo.count("prompt");
	const router = t.restart(t.router);
	await router.onStatus("ready");
	await settled(router, work.id);
	expect(t.omo.count("prompt")).toBe(prompts);
	expect(t.store.getWork(work.id)?.status).toBe("failed");
	expect(t.errors).toEqual([]);
});

test("reconcile (i): after a session_closed closure a new instruct reopens the session and is not closed again", async () => {
	const t = reconcileRig();
	const { work } = await t.start();
	await settled(t.router, work.id);
	const sessionId = t.bound.at(-1)!.owner.sessionId;
	later();
	t.router.onEvent({ type: "session_closed", sessionId, reason: "error" });
	await settled(t.router, work.id);
	expect(t.store.getWork(work.id)?.status).toBe("failed");
	const opens = t.omo.count("open_session");
	later();
	const { command } = await t.router.request(t.request("send", { work_id: work.id, instructions: "again" })) as { command: WorkCommand };
	await settled(t.router, work.id);
	expect(t.omo.count("open_session")).toBe(opens + 1);
	expect(t.store.getWorkCommand(command.id)?.delivery).toBe("accepted");
	expect(t.store.getWork(work.id)?.status).toBe("submitted");
	expect(t.audit).toHaveLength(1);
});

test("reconcile (f): a state read before the latest acceptance never counts as idle", async () => {
	const t = reconcileRig();
	const { work } = await t.start();
	await settled(t.router, work.id);
	await t.router.reconcile(work.id);
	later();
	await t.router.request(t.request("send", { work_id: work.id, instructions: "more" }));
	await settled(t.router, work.id);
	expect(t.alerts(work.id)).toEqual([]);
	expect(t.audit).toEqual([]);
});

for (const event of [
	{ type: "session_closed", reason: "handoff_parked" },
	{ type: "session_parked", reason: "handoff_parked" },
	{ type: "session_closed", reason: "generation_ended", synthetic: true },
] as const) {
	test(`reconcile (g): ${event.type}/${event.reason} on an idle unfinished work raises no alert and closes nothing`, async () => {
		const t = reconcileRig();
		const { work } = await t.start();
		await settled(t.router, work.id);
		later();
		// An idle state read after acceptance: without the park this is the A2 (no report) evidence.
		await t.router.reconcile(work.id);
		const sessionId = t.bound.at(-1)!.owner.sessionId;
		t.router.onEvent({ ...event, sessionId });
		await settled(t.router, work.id);
		expect(t.alerts(work.id)).toEqual([]);
		expect(["completed", "failed", "cancelled"]).not.toContain(t.store.getWork(work.id)?.status);
		expect(t.audit).toEqual([]);
	});
}

test("reconcile (h): an agent_settled read after acceptance with no report asks main exactly once", async () => {
	const t = reconcileRig();
	const { work, command } = await t.start();
	await settled(t.router, work.id);
	const sessionId = t.bound.at(-1)!.owner.sessionId;
	for (let i = 0; i < 2; i++) {
		later();
		t.router.onEvent({ type: "agent_settled", sessionId, reason: "stop" });
		await t.router.reconcile(work.id);
		await settled(t.router, work.id);
	}
	expect(t.alerts(work.id).map((u) => u.sourceKey)).toEqual([`reconcile:reconcile_confirm_no_report:${command.id}`]);
	expect(t.audit).toEqual([expect.objectContaining({ verdict: "confirm", id: `reconcile:reconcile_confirm_no_report:${command.id}` })]);
	expect(t.store.getWork(work.id)?.status).not.toBe("failed");
});

test("reconcile: active children keep an idle work and emit nothing", async () => {
	const t = reconcileRig();
	t.children.value = 2;
	const { work } = await t.start();
	await settled(t.router, work.id);
	const sessionId = t.bound.at(-1)!.owner.sessionId;
	later();
	t.router.onEvent({ type: "agent_settled", sessionId, reason: "stop" });
	await t.router.reconcile(work.id);
	await settled(t.router, work.id);
	later();
	t.router.onEvent({ type: "session_closed", sessionId, reason: "error" });
	await settled(t.router, work.id);
	expect(t.alerts(work.id)).toEqual([]);
	expect(t.store.getWork(work.id)?.status).not.toBe("failed");
	expect(t.audit).toEqual([]);
});

test("reconcile: without a children source close rows stay unknown and keep", async () => {
	const t = reconcileRig();
	t.children.value = null;
	const { work } = await t.start();
	await settled(t.router, work.id);
	later();
	t.router.onEvent({ type: "session_closed", sessionId: t.bound.at(-1)!.owner.sessionId, reason: "error" });
	await settled(t.router, work.id);
	expect(t.store.getWork(work.id)?.status).toBe("unknown");
	expect(t.audit).toEqual([]);
});

test("reconcile (T2): a restart whose reconcile is refused still dispatches and asks main about an unreachable session", async () => {
	const t = reconcileRig();
	t.omo.promptError = new Error("socket_lost");
	const { work, command } = await t.start();
	await settled(t.router, work.id);
	t.omo.promptError = null;
	t.omo.openError = new OmoCommandError("open_session", "session_file_corrupt");
	const router = t.restart(t.router);
	await router.onStatus("ready");
	await settled(router, work.id);
	expect(t.alerts(work.id).map((u) => u.sourceKey)).toEqual([`reconcile:reconcile_confirm_unreachable:${command.id}`]);
	expect(t.store.getWork(work.id)?.status).not.toBe("failed");
});

// F3 F-1 (bug 282): after a gateway-only restart the child-task count comes from OMO's `omo.task.list` answer at bind.
// The children source is the real WorkWatcher, wired as src/main.ts wires it.
function watchedRig() {
	const audit: AuditLine[] = [];
	const holder: { watcher: WorkWatcher | null } = { watcher: null };
	const extra: Partial<WorkRouterOptions> = {
		audit: { append: (line) => audit.push(line) },
		onWorkEvent: (workId, event) => holder.watcher!.observe(workId, event),
		onChildTasks: (workId, tasks) => holder.watcher!.childTasks(workId, tasks),
		children: (workId) => holder.watcher!.children(workId),
	};
	const t = setup(30_000, false, false, undefined, extra);
	const watcher = new WorkWatcher(t.store, { requestStatus() {}, alerted() {}, changed() {} });
	holder.watcher = watcher;
	cleanups.push(() => { watcher.stop(); setSystemTime(); });
	/** A new gateway process on the same store and native host; the watcher forgets its live signals as main.ts does. */
	const restart = async (previous: WorkRouter) => {
		previous.stop();
		watcher.pause();
		const router = new WorkRouter(t.store, t.omo, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {},
			onError: (error) => t.errors.push(error), ...extra });
		cleanups.push(() => router.stop());
		watcher.beginObserving();
		await router.onStatus("ready");
		watcher.resume();
		return router;
	};
	const asked = () => t.omo.calls.filter((c) => c.type === "extension_request" && c.params.name === "omo.task.list");
	return { ...t, audit, watcher, restart, asked };
}

test("F-1: after a gateway-only restart an idle work with no sub-tasks learns 0 children at bind, so its session loss closes it", async () => {
	const t = watchedRig();
	t.omo.taskList = { parent_session_id: "durable-worker-1", tasks: [] };
	const { work, command } = await t.start();
	await settled(t.router, work.id);
	const sessionId = t.bound.at(-1)!.owner.sessionId;
	later();
	const router = await t.restart(t.router);
	await settled(router, work.id);
	expect(t.watcher.children(work.id)).toBe(0);
	expect(t.asked().at(-1)?.params).toEqual({ sessionId, name: "omo.task.list", data: { parent_session_id: `durable-${sessionId}` } });
	// Known children also let the idle no-report confirm (A2) through after the restart.
	expect(t.audit.map((line) => [line.verdict, line.id])).toEqual([["confirm", `reconcile:reconcile_confirm_no_report:${command.id}`]]);
	later();
	router.onEvent({ type: "session_closed", sessionId, reason: "released" });
	await settled(router, work.id);
	expect(t.store.getWork(work.id)).toMatchObject({ status: "failed", statusReason: "reconcile_session_closed" });
	expect(t.audit.map((line) => [line.verdict, line.id])).toEqual([
		["confirm", `reconcile:reconcile_confirm_no_report:${command.id}`],
		["act", `reconcile:reconcile_session_closed:${command.id}`],
	]);
	expect(t.errors).toEqual([]);
});

test("F-1: a running sub-task in OMO's answer keeps the work open after its session loss", async () => {
	const t = watchedRig();
	t.omo.taskList = { parent_session_id: "durable-worker-1", tasks: [{ task_id: "a", status: "completed" }, { task_id: "b", status: "running" }] };
	const { work } = await t.start();
	await settled(t.router, work.id);
	const sessionId = t.bound.at(-1)!.owner.sessionId;
	later();
	const router = await t.restart(t.router);
	await settled(router, work.id);
	expect(t.watcher.children(work.id)).toBe(1);
	later();
	router.onEvent({ type: "session_closed", sessionId, reason: "released" });
	await settled(router, work.id);
	expect(t.store.getWork(work.id)?.status).toBe("unknown");
	expect(t.audit).toEqual([]);
});

for (const [label, answer] of [
	["an OMO without omo.task.list (refused)", null],
	["a parent session OMO does not know", { kind: "not_found", reason: "No such parent session on this connection." }],
	["no answer at all", "never"],
] as const) {
	test(`F-1: ${label} keeps the child count unknown, so the session loss keeps the work`, async () => {
		const t = watchedRig();
		t.omo.taskList = answer;
		const { work } = await t.start();
		await settled(t.router, work.id);
		const sessionId = t.bound.at(-1)!.owner.sessionId;
		later();
		const router = await t.restart(t.router);
		await settled(router, work.id);
		expect(t.asked().length).toBeGreaterThan(0);
		expect(t.watcher.children(work.id)).toBeNull();
		later();
		router.onEvent({ type: "session_closed", sessionId, reason: "released" });
		await settled(router, work.id);
		expect(t.store.getWork(work.id)?.status).toBe("unknown");
		expect(t.audit).toEqual([]);
		expect(t.errors).toEqual([]);
	});
}

// Bug 335: work 10099181 after an update restart. Nine received commands, a progress report on the last one, the engine
// connection cut (unknown/omo_disconnected), no session_closed, and a held session with open todo tasks for ten days.
// The children come from OMO's `omo.task.list` answer through the real WorkWatcher, as src/main.ts wires them.
async function stalledFixture(t: ReturnType<typeof watchedRig>) {
	const { work, command } = await t.start();
	await settled(t.router, work.id);
	const sessionId = t.bound.at(-1)!.owner.sessionId;
	for (let seq = 2; seq <= 9; seq++) {
		const next = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: `stalled-${seq}`, sourceSessionPath: main, payload: { instructions: `step ${seq}` } });
		t.store.setWorkCommandDelivery(next.id, "accepted");
	}
	t.store.recordWorkUpdate(work.id, { sourceKey: "stalled-report-9", kind: "progress", commandSeq: 9, summary: "updating", details: {} });
	t.store.observeWork(work.id, "unknown", "omo_disconnected");
	const at = Date.now() - 10 * 24 * 3_600_000;
	const time = (offset: number) => new Date(at + offset).toISOString();
	const db = Reflect.get(t.store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
	db.query("UPDATE work_commands SET created_at = ?, accepted_at = ? WHERE work_id = ?").run(time(0), time(0), work.id);
	db.query("UPDATE work_updates SET received_at = ? WHERE work_id = ?").run(time(7000), work.id);
	t.omo.entries.set(sessionId, [
		{ id: "todo", type: "custom", customType: "senpi.todo-state", timestamp: time(1000), data: { phases: [{ tasks: [{ status: "completed" }, { status: "pending" }] }] } },
		{ id: "report-9", type: "custom", customType: "zgw.work_report", timestamp: time(7000), data: { work_id: work.id, kind: "progress", command_seq: 9 } },
		{ id: "reply-9", type: "message", timestamp: time(47_000), message: { role: "assistant", content: [{ type: "text", text: "updating" }] } },
		{ id: "held", type: "custom", customType: "session-lifecycle", timestamp: time(3 * 24 * 3_600_000), data: { state: "held" } },
	]);
	t.store.setWorkEntryCursor(work.id, "report-9");
	return { work, command, latest: t.store["listWorkCommands"](work.id).at(-1)! };
}

test("bug 335: the 10099181 stalled work closes as reconcile_stalled after a gateway restart, from its session record", async () => {
	const t = watchedRig();
	t.omo.taskList = { parent_session_id: "durable-worker-1", tasks: [] };
	const { work, latest } = await stalledFixture(t);
	const prompts = t.omo.count("prompt");
	const router = await t.restart(t.router);
	await settled(router, work.id);
	expect(t.store.getWork(work.id)).toMatchObject({ status: "failed", statusReason: "reconcile_stalled" });
	expect(t.audit.map((line) => [line.verdict, line.id])).toEqual([["act", `reconcile:reconcile_stalled:${latest.id}`]]);
	expect(t.audit[0]?.evidence).toMatchObject({ row: "S1", commandSeq: 9, lifecycle: "held", children: 0, todo: { open: 1, done: 1 },
		lastReport: { kind: "progress", commandSeq: 9 } });
	expect(t.omo.count("prompt")).toBe(prompts);
	expect(t.errors).toEqual([]);
});

test("bug 335: without a child-task answer the same stalled work is not closed and main is asked once", async () => {
	const t = watchedRig();
	t.omo.taskList = null;
	const { work, latest } = await stalledFixture(t);
	let router = await t.restart(t.router);
	await settled(router, work.id);
	router = await t.restart(router);
	await settled(router, work.id);
	expect(t.store.getWork(work.id)?.status).toBe("unknown");
	const id = `reconcile:reconcile_confirm_stalled:${latest.id}`;
	expect(t.store["listWorkUpdates"](work.id).filter((u) => u.sourceKey === id)).toHaveLength(1);
	expect(t.audit.map((line) => [line.verdict, line.id, line.evidence?.ambiguous])).toEqual([["confirm", id, "children_unknown"]]);
	expect(t.errors).toEqual([]);
});

/** Work 3680071a: two works of one repository, each bound to its own worker session, with fake git answers. */
async function mergeRig(extra: Partial<WorkRouterOptions> = {}) {
	const files = new Map<string, string[]>([["feat/a", ["src/work.ts"]], ["feat/b", ["src/store.ts"]]]);
	const h = setup(30_000, false, false, undefined, { mergeGit: { repoOf: async () => "/repo/.git",
		branchChanges: async (_r, _t, branch) => ({ files: files.get(branch) ?? [], code: (files.get(branch) ?? []).filter((file) => !file.endsWith(".md")) }) }, ...extra });
	const a = await h.start("merge-a"); await h.router.dispatch(a.work.id);
	const b = await h.start("merge-b"); await h.router.dispatch(b.work.id);
	let call = 0;
	const merge = async (work: WorkItem, payload: Record<string, unknown>) => {
		const response = await h.http(h.request("merge", { repo: "/repo/wt", ...payload }, `merge-${++call}`, work.sessionPath));
		return { status: response.status, body: await response.json() as Record<string, unknown> };
	};
	const notices = (work: WorkItem) => h.store["listWorkCommands"](work.id).filter((c) => (c.payload as Record<string, unknown>).notice === "merge");
	const sessionOf = (work: WorkItem) => [...h.omo.sessions.values()].find((s) => s.sessionPath === work.sessionPath)?.sessionId;
	return { ...h, a: a.work, b: b.work, aCommand: a.command, bCommand: b.command, files, merge, notices, sessionOf };
}

test("work 3680071a: entering the final test sends the other work an informational merge notice, and its code merge then waits", async () => {
	const h = await mergeRig();
	expect((await h.merge(h.b, { action: "announce", branch: "feat/b", phase: "preparing" })).body.notices_sent).toEqual([]);
	const announced = await h.merge(h.a, { action: "announce", branch: "feat/a", phase: "final_test", tested_sha: "abc" });
	expect(announced.status).toBe(200);
	expect(announced.body.notices_sent).toEqual([{ to: h.b.id, kind: "upcoming" }]);
	const [notice] = h.notices(h.b);
	expect(notice).toMatchObject({ kind: "instruct", sourceSessionPath: h.b.sessionPath });
	expect(notice?.payload).toMatchObject({ notice: "merge", merge_notice: { kind: "upcoming", from_work_id: h.a.id, branch: "feat/a", files: ["src/work.ts"], docs_only: false } });
	expect(h.notices(h.a)).toEqual([]);
	await h.router.dispatch(h.b.id);
	const prompt = h.omo.calls.filter((c) => c.type === "prompt" && c.params.sessionId === h.sessionOf(h.b)).at(-1);
	expect(String(prompt?.params.message)).toContain("Gateway merge notice (informational, no report needed).");
	const refused = await h.merge(h.b, { action: "claim" });
	expect(refused.body).toMatchObject({ granted: false, reason: "ahead", position: 2 });
	expect((refused.body.ahead as { work_id: string }[]).map((e) => e.work_id)).toEqual([h.a.id]);
	expect((await h.merge(h.a, { action: "claim" })).body).toMatchObject({ granted: true, reason: "granted", position: 1 });
	const list = await h.router.request(h.request("list", {})) as { merge_queue: { repo: string; target: string; holder: string; order: { work_id: string; phase: string; waiting: boolean }[] }[] };
	expect(list.merge_queue).toEqual([{ repo: "/repo/.git", target: "dev", holder: h.a.id, order: [
		expect.objectContaining({ work_id: h.a.id, phase: "merging", tested_sha: "abc", changed_files: 1 }),
		expect.objectContaining({ work_id: h.b.id, phase: "preparing", waiting: true }),
	] }]);
	const released = await h.merge(h.a, { action: "release", outcome: "merged", merged_sha: "m1" });
	expect((released.body.notices_sent as { kind: string }[]).map((n) => n.kind).sort()).toEqual(["merged", "turn_free"]);
	expect((await h.merge(h.b, { action: "claim" })).body).toMatchObject({ granted: true });
});

test("work 3680071a: a merge notice neither keeps an earlier completion report from closing the work (bug 75) nor raises the queued-instruction notice (bug 236)", async () => {
	const queued: string[] = [];
	const h = await mergeRig({ onInstructionQueued: (owner) => queued.push(owner.scope) });
	await h.merge(h.b, { action: "announce", branch: "feat/b", phase: "preparing" });
	h.omo.promptGate = Promise.resolve({ disposition: "queued" });
	await h.merge(h.a, { action: "announce", branch: "feat/a", phase: "final_test" });
	await h.router.dispatch(h.b.id);
	expect(h.notices(h.b).map((c) => c.delivery)).toEqual(["accepted"]);
	expect(queued).toEqual([]);
	const done = report(h.bCommand, h.b.sessionPath, "completed", "b-done");
	h.omo.entries.set(String(h.sessionOf(h.b)), [done.entry]);
	const response = await h.http(h.request("report", { work_id: h.b.id, entry_id: done.entry.id, report: done.entry.data }, "b-done", h.b.sessionPath));
	const body = await response.json() as Record<string, unknown>;
	expect(body.work_not_closed).toBeUndefined();
	expect(h.store.getWork(h.b.id)?.status).toBe("completed");
});

test("work 3680071a: the watcher waits on the work's own last command, not on a merge notice after it", async () => {
	const h = await mergeRig();
	await h.merge(h.b, { action: "announce", branch: "feat/b", phase: "preparing" });
	h.store.recordWorkUpdate(h.b.id, { sourceKey: "b-progress", kind: "progress", commandSeq: h.bCommand.seq, summary: "testing", details: null });
	await h.merge(h.a, { action: "announce", branch: "feat/a", phase: "final_test" });
	await h.router.dispatch(h.b.id);
	const now = Date.now();
	const live = { ...newLive(now - 10 * 60_000), streaming: false, stoppedAt: now - 10 * 60_000 };
	const verdict = judge({ work: h.store.getWork(h.b.id)!, commands: h.store["listWorkCommands"](h.b.id), updates: h.store["listWorkUpdates"](h.b.id), openDecisions: 0, live, ready: true, now });
	expect(verdict).toMatchObject({ state: "waiting", reason: "reported_progress" });
	expect(verdict.action).toBeUndefined();
});

test("work 3680071a: only a work session may use the merge turn, and a work that ends leaves it and wakes the waiting work", async () => {
	const h = await mergeRig();
	expect((await h.http(h.request("merge", { action: "status" }))).status).toBe(403);
	expect((await h.merge(h.a, { action: "claim" })).body).toEqual({ error: "merge_not_announced" });
	expect((await h.merge(h.a, { action: "bogus" })).status).toBe(400);
	expect((await h.merge(h.a, { action: "release", outcome: "maybe" })).status).toBe(400);
	await h.merge(h.a, { action: "announce", branch: "feat/a", phase: "ready" });
	await h.merge(h.b, { action: "announce", branch: "feat/b", phase: "preparing" });
	await h.merge(h.a, { action: "claim" });
	expect((await h.merge(h.b, { action: "claim" })).body).toMatchObject({ granted: false, reason: "holder_busy", holder: expect.objectContaining({ work_id: h.a.id }) });
	const before = h.notices(h.b).length;
	const done = report(h.aCommand, h.a.sessionPath, "completed", "a-done");
	h.omo.entries.set(String(h.sessionOf(h.a)), [done.entry]);
	const ended = signal(h.events, "update", () => h.notices(h.b).length > before);
	expect((await h.http(h.request("report", { work_id: h.a.id, entry_id: done.entry.id, report: done.entry.data }, "a-done", h.a.sessionPath))).status).toBe(200);
	await ended;
	expect(h.notices(h.b).at(-1)?.payload).toMatchObject({ merge_notice: { kind: "turn_free", from_work_id: h.a.id } });
	const status = await h.merge(h.b, { action: "status" });
	expect((status.body.merge_queue as { order: { work_id: string }[] }[])[0]?.order.map((e) => e.work_id)).toEqual([h.b.id]);
	expect((await h.merge(h.b, { action: "claim" })).body).toMatchObject({ granted: true });
});

test("work 3680071a: the work session's zgw_merge tool posts the merge operation with its cwd as the default repository", async () => {
	const tools = new Map<string, { execute: (...args: unknown[]) => Promise<unknown> }>();
	const api = {
		sessionKind: "worker", sessionContext: { zgw_role: "work", zgw_work: "w1", zgw_conv: "main" },
		rpc: { handle() {}, emit() {} }, events: { on: () => () => {} }, on() {}, appendEntry() {},
		registerTool: (tool: { name: string; execute: (...args: unknown[]) => Promise<unknown> }) => tools.set(tool.name, tool),
	};
	taskControl(api as never);
	expect([...tools.keys()].sort()).toEqual(["zgw_merge", "zgw_work_report"]);
	const posted: unknown[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (req) => { posted.push(await req.json()); return Response.json({ granted: true }); } });
	const dir = mkdtempSync(join(tmpdir(), "zgw-merge-tool-"));
	const env = { url: process.env.ZGW_WORK_URL, home: process.env.ZIGMINI_HOME };
	try {
		mkdirSync(join(dir, "run"), { recursive: true });
		process.env.ZIGMINI_HOME = dir;
		process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
		const { runtimePaths } = await import("../../src/runtime/paths.ts");
		mkdirSync(join(runtimePaths().omoTokenFile, ".."), { recursive: true });
		writeFileSync(runtimePaths().omoTokenFile, "tok\n");
		const ctx = { cwd: "/repo/wt", sessionManager: { getSessionFile: () => "/sessions/w1.jsonl", getEntries: () => [] } };
		const result = await tools.get("zgw_merge")!.execute("call-1", { action: "claim" }, undefined, undefined, ctx);
		expect(result).toMatchObject({ details: { granted: true } });
		expect(posted).toEqual([{ operation: "merge", requestKey: JSON.stringify(["/sessions/w1.jsonl", "call-1"]), sourceSessionPath: "/sessions/w1.jsonl", payload: { action: "claim", repo: "/repo/wt" } }]);
	} finally {
		server.stop(true);
		if (env.url === undefined) delete process.env.ZGW_WORK_URL; else process.env.ZGW_WORK_URL = env.url;
		if (env.home === undefined) delete process.env.ZIGMINI_HOME; else process.env.ZIGMINI_HOME = env.home;
		rmSync(dir, { recursive: true, force: true });
	}
});

// Usage-leak fix (work 90f218a9, items 1, 2, 4, 5): every work tool response is bounded.
function seedWorks(h: ReturnType<typeof setup>, count: number, terminalEvery = 2) {
	const items: WorkItem[] = [];
	for (let i = 0; i < count; i++) {
		const { work, command } = h.store.createWork({ ownerConv: "main", title: `work ${i}`, goal: "g".repeat(400), cwd: "/work",
			sessionPath: `/sessions/seed-${i}.jsonl`, requestKey: `seed-${i}`, sourceSessionPath: main, payload: { instructions: "i".repeat(400) } });
		if (i % terminalEvery === 0) h.store.recordWorkUpdate(work.id, { sourceKey: `done-${i}`, kind: "completed", commandSeq: command.seq, summary: "done", details: {} });
		items.push(h.store.getWork(work.id) as WorkItem);
	}
	return items;
}
function seedDecision(h: ReturnType<typeof setup>, id: string, scope = "conv:main", close = true, workId: string | null = null) {
	const decision = h.store.createDecision({ ownerConv: "main", scope, workId, sourceSessionPath: main, sourceRequestId: id,
		method: "select", payload: { title: id, options: ["A"], body: "b".repeat(2000) }, bindingState: "unknown" });
	if (close) h.store.transitionDecision(decision.id, decision.revision, { status: "closed", reason: "answered" });
	return decision;
}
type Listing = { works?: { id: string; status: string }[]; unreported?: unknown[]; unreported_remaining?: number; decisions?: { id: string }[]; total?: number; next_cursor?: string | null };

test("zgw_work_list without a filter lists only unfinished works with short rows (usage leak 2)", async () => {
	const h = setup();
	const works = seedWorks(h, 6);
	const listing = await h.router.request(h.request("list", {})) as Listing;
	expect(listing.works?.map((w) => w.id).sort()).toEqual(works.filter((_, i) => i % 2 === 1).map((w) => w.id).sort());
	expect(Object.keys(listing.works?.[0] ?? {})).not.toContain("goal");
});

test("zgw_work_list returns open decisions and replacement candidates only, never older history (usage leak 1)", async () => {
	const h = setup();
	const at = (minute: number) => setSystemTime(new Date(Date.UTC(2026, 10, 18, 1, minute)));
	cleanups.push(() => setSystemTime());
	at(0);
	for (let i = 0; i < 5; i++) seedDecision(h, `old-${i}`);
	const none = await h.router.request(h.request("list", {})) as Listing;
	expect(none.decisions).toEqual([]);
	at(1);
	const open = seedDecision(h, "open-1", "conv:main", false);
	at(2);
	const newer = seedDecision(h, "newer-answered");
	const plain = await h.router.request(h.request("list", {})) as Listing;
	expect(plain.decisions?.map((d) => d.id)).toEqual([open.id]);
	// Once the open question awaits a replacement, a newer answered question is a valid target (Store.replaceDecisionFromReport).
	h.store.claimDecision(open.id, { expectedRevision: h.store.getDecision(open.id)!.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
	for (const filter of ["active", "unreported"]) {
		const listing = await h.router.request(h.request("list", { filter })) as Listing;
		expect(listing.decisions?.map((d) => d.id)).toEqual([open.id, newer.id]);
	}
	at(3);
	for (let i = 0; i < 30; i++) seedDecision(h, `later-${i}`);
	for (let i = 0; i < 24; i++) seedDecision(h, `backlog-${i}`, "conv:main", false);
	const backlog = await h.router.request(h.request("list", {})) as Listing & { decisions_remaining: number };
	const all = h.store["allDecisions"]("conv:main");
	const openAll = all.filter((d) => ["pending", "submitted", "needs_review"].includes(d.status));
	const later = all.filter((d) => d.status === "closed" && d.createdAt >= h.store.getDecision(open.id)!.createdAt);
	expect(backlog.decisions?.map((d) => d.id)).toEqual([...openAll.slice(0, 10), ...later.slice(-10)].map((d) => d.id));
	expect(backlog.decisions_remaining).toBe(openAll.length - 10);
});

test("zgw_work_list filter unreported carries no work rows and caps unreported updates (usage leak 6)", async () => {
	const h = setup();
	const [work] = seedWorks(h, 1, 99);
	const command = h.store["listWorkCommands"](work!.id)[0]!;
	for (let i = 0; i < 25; i++) h.store.recordWorkUpdate(work!.id, { sourceKey: `p-${i}`, kind: "progress", commandSeq: command.seq, summary: `p${i}`, details: {} });
	const listing = await h.router.request(h.request("list", { filter: "unreported" })) as Listing;
	expect(listing.works).toBeUndefined();
	const pending = h.store.unreportedWorkUpdates("main");
	expect(pending.length).toBeGreaterThanOrEqual(25);
	expect(listing.unreported).toEqual(pending.slice(0, 20));
	expect(listing.unreported_remaining).toBe(pending.length - 20);
});

test("zgw_work_list filter all pages newest first with a cursor and no history fields (usage leak 2)", async () => {
	const h = setup();
	seedWorks(h, 30);
	const works = h.store.listWorks("main");
	const first = await h.router.request(h.request("list", { filter: "all" })) as Listing;
	expect(first.total).toBe(30);
	expect(first.works?.map((w) => w.id)).toEqual(works.slice(10).reverse().map((w) => w.id));
	expect(first.decisions).toBeUndefined();
	expect(first.unreported).toBeUndefined();
	const second = await h.router.request(h.request("list", { filter: "all", cursor: first.next_cursor })) as Listing;
	expect(second.works?.map((w) => w.id)).toEqual(works.slice(0, 10).reverse().map((w) => w.id));
	expect(second.next_cursor).toBeNull();
	const small = await h.router.request(h.request("list", { filter: "all", limit: 500 })) as Listing;
	expect(small.works).toHaveLength(30);
	await expect(h.router.request(h.request("list", { filter: "all", cursor: "missing" }))).rejects.toThrow("invalid_cursor");
});

test("zgw_work_get returns the latest reports without observations and pages older ones (usage leak 4)", async () => {
	const h = setup();
	const [work] = seedWorks(h, 1, 99);
	const command = h.store["listWorkCommands"](work!.id)[0]!;
	for (let i = 0; i < 30; i++) {
		h.store.recordWorkUpdate(work!.id, { sourceKey: `r-${i}`, kind: "progress", commandSeq: command.seq, summary: `r${i}`, details: {} });
		h.store.recordWorkUpdate(work!.id, { sourceKey: `o-${i}`, kind: "observation", commandSeq: null, summary: `o${i}`, details: {} });
	}
	type Got = { updates: { summary: string; id: string }[]; updates_total: number; next_before: string | null; commands: unknown[]; commands_total: number };
	const got = await h.router.request(h.request("get", { work_id: work!.id })) as Got;
	const reports = h.store["listWorkUpdates"](work!.id).filter((u) => u.kind !== "observation");
	expect(reports.length).toBeGreaterThanOrEqual(30);
	expect(got.updates.map((u) => u.summary)).toEqual(reports.slice(-20).map((u) => u.summary));
	expect(got.updates.map((u) => u.summary)).toContain("r29");
	expect(got.updates_total).toBe(reports.length);
	expect(got.commands_total).toBe(1);
	const older = await h.router.request(h.request("get", { work_id: work!.id, before: got.next_before, limit: 5 })) as Got;
	expect(older.updates.map((u) => u.summary)).toEqual(reports.slice(-25, -20).map((u) => u.summary));
	const all = await h.router.request(h.request("get", { work_id: work!.id, include_observations: true, limit: 100 })) as Got;
	const everything = h.store["listWorkUpdates"](work!.id);
	expect(all.updates_total).toBe(everything.length);
	expect(all.updates.map((u) => u.id)).toEqual(everything.slice(-100).map((u) => u.id));
});

test("a work report response names only that work's actionable decisions (usage leak 5)", async () => {
	const h = setup();
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	cleanups.push(() => setSystemTime());
	setSystemTime(new Date(Date.UTC(2026, 10, 18, 2, 0)));
	for (let i = 0; i < 4; i++) seedDecision(h, `w-old-${i}`, `work:${work.id}`, true, work.id);
	setSystemTime(new Date(Date.UTC(2026, 10, 18, 2, 1)));
	const open = seedDecision(h, "w-open", `work:${work.id}`, false, work.id);
	setSystemTime();
	const sid = workSession(h, work);
	const progress = report(command, work.sessionPath, "progress", "progress-bounded");
	h.omo.entries.set(sid, [progress.entry]);
	const result = await h.router.request(h.request("report", { work_id: work.id, entry_id: progress.entry.id, report: progress.entry.data }, "progress-bounded", work.sessionPath)) as { decisions: { id: string }[] };
	expect(result.decisions.map((d) => d.id)).toEqual([open.id]);
});

test("work tool responses stay under fixed size bounds with a large history (usage leak 1, 2, 4)", async () => {
	const h = setup();
	const works = [...seedWorks(h, 490, 1), ...seedWorks(h, 10, 99)];
	const lingering = seedDecision(h, "lingering-open", "conv:main", false);
	h.store.claimDecision(lingering.id, { expectedRevision: lingering.revision, submissionId: crypto.randomUUID(), mode: "recheck" });
	for (let i = 0; i < 300; i++) seedDecision(h, `hist-${i}`);
	const busy = works.at(-1)!;
	const command = h.store["listWorkCommands"](busy.id)[0]!;
	for (let i = 0; i < 600; i++) h.store.recordWorkUpdate(busy.id, { sourceKey: `u-${i}`, kind: i % 3 ? "observation" : "progress", commandSeq: i % 3 ? null : command.seq, summary: "s".repeat(200), details: { n: i } });
	const size = async (operation: WorkRequest["operation"], payload: Record<string, unknown>) => JSON.stringify(await h.router.request(h.request(operation, payload))).length;
	expect(await size("list", {})).toBeLessThan(60_000);
	expect(await size("list", { filter: "unreported" })).toBeLessThan(60_000);
	expect(await size("list", { filter: "all" })).toBeLessThan(20_000);
	expect(await size("get", { work_id: busy.id })).toBeLessThan(60_000);
});

test("a work notification carries at most the oldest 20 unreported updates and the rest wake main again after the turn (usage leak 6)", async () => {
	const h = setup(30_000, true);
	await h.mainReady;
	const hub = h.hub!;
	const { work, command } = await h.start();
	await h.router.dispatch(work.id);
	for (let i = 0; i < 24; i++) h.store.recordWorkUpdate(work.id, { sourceKey: `many-${i}`, kind: "progress", commandSeq: command.seq, summary: `m${i}`, details: {} });
	const first = h.omo.wait("send_custom_message");
	await hub.notifyWorkUpdates("main");
	await first;
	const wakes = () => h.omo.calls.filter((call) => call.type === "send_custom_message").map((call) => (call.params.details as { update_ids: string[] }).update_ids);
	const pending = h.store.unreportedWorkUpdates("main");
	expect(pending).toHaveLength(24);
	expect(wakes()).toEqual([pending.slice(0, 20).map((u) => u.id)]);
	const listed = await h.router.request(h.request("list", { filter: "unreported" })) as { unreported: { id: string }[] };
	expect(listed.unreported.map((u) => u.id)).toEqual(wakes()[0]!);
	await h.router.request(h.request("publish", { update_ids: wakes()[0], text: "first twenty" }));
	const second = h.omo.wait("send_custom_message", 2);
	hub.onEvent({ type: "agent_settled", sessionId: "main" });
	await second;
	expect(wakes()[1]).toEqual(pending.slice(20).map((u) => u.id));
	await h.router.request(h.request("publish", { update_ids: wakes()[1], text: "last four" }));
	expect(h.store.unreportedWorkUpdates("main")).toEqual([]);
});

test("main still finds the newer delivered permission a replacement report names (usage leak 1, fake-model permission path)", async () => {
	const h = setup();
	const MAINP = main;
	const old = h.store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: MAINP, sourceRequestId: "perm-old", method: "select",
		permission: true, required: true, payload: { title: "Permission", options: ["Allow once", "Deny"] }, bindingState: "unknown" });
	h.store.claimDecision(old.id, { expectedRevision: old.revision, submissionId: crypto.randomUUID(), mode: "request_permission" });
	const fresh = h.store.createDecision({ ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: MAINP, sourceRequestId: "perm-new", method: "select",
		permission: true, required: true, payload: { title: "Permission", detail: "write permission-x.txt", options: ["Allow once", "Deny"] }, bindingState: "live" });
	const submitted = h.store.submitDecision(fresh.id, { expectedRevision: fresh.revision, submissionId: crypto.randomUUID(), mode: "answer",
		response: { value: "Allow once" }, liveBinding: { sourceSessionPath: MAINP, sourceRequestId: "perm-new" } });
	h.store.transitionDecision(submitted.id, submitted.revision, { status: "delivered", reason: "native_permission_receipt" });
	for (const filter of ["active", "unreported"]) {
		const listing = await h.router.request(h.request("list", { filter })) as { decisions: { id: string; permission: boolean; status: string }[] };
		const found = listing.decisions.filter((d) => d.permission === true && d.status === "delivered");
		expect(found.map((d) => d.id)).toEqual([fresh.id]);
		expect(listing.decisions.map((d) => d.id)).toContain(old.id);
	}
});

/**
 * Improvement 470: a real repository with an origin and a work that makes its own worktree, announces its branch with
 * zgw_merge, pushes it into origin/dev, releases the merge turn, reports completed and ends its turn. The worktree
 * collectors of the registry src/main.ts builds then run on every trigger.
 */
async function finishedWorkRig() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-work-worktree-")));
	cleanups.push(() => rmSync(root, { recursive: true, force: true }));
	const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
	const git = async (...args: string[]) => {
		const child = Bun.spawn(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		if (code !== 0) throw new Error(`git ${args.join(" ")} -> ${code}: ${err}`);
		return out;
	};
	const origin = join(root, "origin.git");
	const repo = join(root, "repo");
	const wt = join(root, "wt", "feat-a");
	await git("init", "-q", "--bare", "-b", "dev", origin);
	await git("init", "-q", "-b", "dev", repo);
	writeFileSync(join(repo, "README"), "x\n");
	writeFileSync(join(repo, ".gitignore"), "*.png\nnode_modules/\n");
	await git("-C", repo, "add", ".");
	await git("-C", repo, "commit", "-q", "-m", "base");
	await git("-C", repo, "remote", "add", "origin", origin);
	await git("-C", repo, "push", "-q", "-u", "origin", "dev");
	// The work makes its own worktree and commits there, as work sessions do; node_modules is ignored and not evidence.
	await git("-C", repo, "worktree", "add", "-q", "-b", "feat/a", wt, "origin/dev");
	writeFileSync(join(wt, "change.txt"), "y\n");
	await git("-C", wt, "add", "change.txt");
	await git("-C", wt, "commit", "-q", "-m", "work");
	mkdirSync(join(wt, "node_modules", "dep"), { recursive: true });
	writeFileSync(join(wt, "node_modules", "dep", "index.js"), "ignored\n");
	const audit: AuditLine[] = [];
	const ended: Promise<unknown>[] = [];
	let housekeeping: ReturnType<typeof createHousekeeping> | null = null;
	const h = setup(30_000, false, false, undefined, { onWorkEnded: () => { ended.push(housekeeping!.scan("work_event")); } });
	const unfinishedWorkCwds = () => h.store.listWorks("main").filter((item) => !["completed", "failed", "cancelled"].includes(item.status)).map((item) => item.cwd);
	const deps = {
		gc: {}, orphan: {}, docker: {}, reconcile: {},
		worktree: systemWorktreeDeps({ workRepos: () => [repo], unfinishedWorkCwds }),
		workWorktree: systemWorkWorktreeDeps({ branches: () => h.router.workBranches(), finished: (workId) => h.router.finished(workId),
			forget: (workId, repoDir, branch) => h.router.forgetWorkBranch(workId, repoDir, branch), unfinishedWorkCwds }),
	} as unknown as RegistryDeps;
	const collectors = registry(deps).filter((c) => c.name === "worktree" || c.name === "work-worktree");
	housekeeping = createHousekeeping({ collectors, audit: { append: (line) => { audit.push(line); } }, now: Date.now });
	const started = await h.router.request(h.request("start", { title: "work a", goal: "verify", cwd: repo, instructions: "do work" })) as { work: WorkItem; command: WorkCommand };
	await h.router.dispatch(started.work.id);
	const sessionId = [...h.omo.sessions.values()].find((s) => s.sessionPath === started.work.sessionPath)!.sessionId;
	let call = 0;
	const merge = async (payload: Record<string, unknown>) => {
		const response = await h.http(h.request("merge", { repo: wt, ...payload }, `merge-${++call}`, started.work.sessionPath));
		expect(response.status).toBe(200);
		return await response.json() as Record<string, unknown>;
	};
	// The whole merge turn and the push into the target, then the completion report and the end of the turn.
	const finish = async (o: { push?: boolean; settle?: boolean; kind?: string; beforeReport?: () => void | Promise<void> } = {}) => {
		h.router.onEvent({ type: "agent_start", sessionId });
		await merge({ action: "announce", branch: "feat/a", phase: "preparing" });
		await merge({ action: "announce", branch: "feat/a", phase: "ready" });
		expect((await merge({ action: "claim" })).granted).toBe(true);
		if (o.push !== false) await git("-C", wt, "push", "-q", "origin", "HEAD:dev");
		await merge({ action: "release", outcome: "merged", merged_sha: (await git("-C", wt, "rev-parse", "HEAD")).trim() });
		await o.beforeReport?.();
		const r = report(started.command, started.work.sessionPath, o.kind ?? "completed");
		h.omo.entries.set(sessionId, [r.entry]);
		await h.router.request(h.request("report", { work_id: started.work.id, entry_id: r.entry.id, report: r.entry.data }, "report-1", started.work.sessionPath));
		if (o.settle === false) return;
		h.router.onEvent({ type: "agent_settled", sessionId, reason: "stop" });
		await h.router.reconcile(started.work.id);
		await settled(h.router, started.work.id);
		await Promise.all(ended);
	};
	const scanAll = async () => { for (const trigger of ["start", "work_event", "web_open", "doctor"] as const) await housekeeping!.scan(trigger); };
	const worktrees = async () => (await git("-C", repo, "worktree", "list", "--porcelain")).split("\n").filter((line) => line.startsWith("worktree ")).map((line) => line.slice("worktree ".length));
	return { ...h, root, repo, wt, git, audit, ended, housekeeping: housekeeping!, work: started.work, sessionId, merge, finish, scanAll, worktrees };
}

test("improvement 470: the worktree of a work that merged into origin/dev and finished is removed after its turn ends; the branch stays", async () => {
	const t = await finishedWorkRig();
	await t.finish();
	expect(t.store.getWork(t.work.id)?.status).toBe("completed");
	await t.scanAll();
	expect(existsSync(t.wt)).toBe(false);
	expect(await t.worktrees()).toEqual([t.repo]);
	expect((await t.git("-C", t.repo, "rev-parse", "--verify", "refs/heads/feat/a")).trim()).toMatch(/^[0-9a-f]{40}$/);
	expect(t.ended).toHaveLength(1);
	expect(t.audit.filter((line) => line.verdict === "act").map((line) => [line.collector, line.trigger, line.target, line.method, line.ok])).toEqual([
		["work-worktree", "work_event", t.wt, "git_worktree_remove", true]]);
	expect(t.router.workBranches()).toEqual([]);
	expect(t.errors).toEqual([]);
});

const keptLines = (audit: readonly AuditLine[]) => audit.filter((line) => line.collector === "work-worktree").map((line) => [line.verdict, line.evidence?.why ?? line.method]);

test("improvement 470 (a): a branch not in origin/dev is kept with its reason once, and removed by a later scan after the push", async () => {
	const t = await finishedWorkRig();
	await t.finish({ push: false });
	await t.scanAll();
	expect(existsSync(t.wt)).toBe(true);
	expect(keptLines(t.audit)).toEqual([["keep", "not_merged_into_target"]]);
	await t.git("-C", t.wt, "push", "-q", "origin", "HEAD:dev");
	await t.housekeeping.scan("web_open");
	expect(existsSync(t.wt)).toBe(false);
	expect(keptLines(t.audit)).toEqual([["keep", "not_merged_into_target"], ["act", "git_worktree_remove"]]);
});

test.each([
	["(b) a tracked change", (wt: string) => writeFileSync(join(wt, "change.txt"), "edited\n"), "change.txt", "uncommitted_changes"],
	["(c) a new untracked file", (wt: string) => writeFileSync(join(wt, "notes.txt"), "n\n"), "notes.txt", "untracked_files"],
	["(c) an ignored capture under .omo/evidence", (wt: string) => { mkdirSync(join(wt, ".omo", "evidence", "qa"), { recursive: true }); writeFileSync(join(wt, ".omo", "evidence", "qa", "shot.png"), "png"); },
		join(".omo", "evidence", "qa", "shot.png"), "evidence_or_secrets_present"],
] as const)("improvement 470 %s keeps the worktree and its files", async (_name, change, file, why) => {
	const t = await finishedWorkRig();
	await t.finish({ beforeReport: () => change(t.wt) });
	await t.scanAll();
	expect(existsSync(join(t.wt, file))).toBe(true);
	expect(await t.worktrees()).toEqual([t.repo, t.wt]);
	expect(keptLines(t.audit)).toEqual([["keep", why]]);
});

test("improvement 470 (d): a completed work whose turn still runs keeps the worktree until the turn ends", async () => {
	const running = await finishedWorkRig();
	await running.finish({ settle: false });
	expect(running.store.getWork(running.work.id)?.status).toBe("completed");
	await running.scanAll();
	expect(existsSync(running.wt)).toBe(true);
	expect(running.ended).toEqual([]);
	expect(keptLines(running.audit)).toEqual([["keep", "work_not_finished"]]);
	running.router.onEvent({ type: "agent_settled", sessionId: running.sessionId, reason: "stop" });
	await running.router.reconcile(running.work.id);
	await settled(running.router, running.work.id);
	await Promise.all(running.ended);
	expect(existsSync(running.wt)).toBe(false);
});

test("improvement 470 (d): a work that only reported progress keeps the worktree", async () => {
	const progress = await finishedWorkRig();
	await progress.finish({ kind: "progress" });
	await progress.scanAll();
	expect(existsSync(progress.wt)).toBe(true);
	expect(progress.ended).toEqual([]);
	expect(keptLines(progress.audit)).toEqual([["keep", "work_not_finished"]]);
});

test("improvement 470 (d): another unfinished work that announced the same branch keeps the worktree", async () => {
	const shared = await finishedWorkRig();
	const other = await shared.router.request(shared.request("start", { title: "work b", goal: "verify", cwd: shared.repo, instructions: "continue" })) as { work: WorkItem };
	await shared.router.dispatch(other.work.id);
	const announced = await shared.http(shared.request("merge", { repo: shared.wt, action: "announce", branch: "refs/heads/feat/a", phase: "preparing" }, "merge-b", other.work.sessionPath));
	expect(announced.status).toBe(200);
	await shared.finish();
	await shared.scanAll();
	expect(existsSync(shared.wt)).toBe(true);
	expect(keptLines(shared.audit)).toEqual([["keep", "work_not_finished"]]);
	expect(shared.router.workBranches().map((b) => [b.workId, b.branch])).toEqual([[other.work.id, "feat/a"], [shared.work.id, "feat/a"]]);
});

test("improvement 470 (e): a process inside the worktree keeps it until the process ends", async () => {
	const t = await finishedWorkRig();
	const sleeper = Bun.spawn(["sleep", "60"], { cwd: t.wt, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	cleanups.push(() => sleeper.kill());
	await t.finish();
	expect(existsSync(t.wt)).toBe(true);
	expect(keptLines(t.audit)).toEqual([["keep", "in_use_by_process"]]);
	sleeper.kill();
	await sleeper.exited;
	await t.housekeeping.scan("start");
	expect(existsSync(t.wt)).toBe(false);
});

test("improvement 470: the main checkout and a worktree no work announced are never touched", async () => {
	const t = await finishedWorkRig();
	const own = join(t.root, "own");
	await t.git("-C", t.repo, "worktree", "add", "-q", "-b", "operator/own", own, "origin/dev");
	await t.finish();
	await t.scanAll();
	expect(existsSync(t.wt)).toBe(false);
	expect(await t.worktrees()).toEqual([t.repo, own]);
	expect(existsSync(join(t.repo, "README"))).toBe(true);
	expect(t.audit.filter((line) => line.target === own || line.target === t.repo).filter((line) => line.collector === "work-worktree")).toEqual([]);
});
