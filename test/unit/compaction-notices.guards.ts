import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
}

// Machine-consumed categories and recovery actions, not snapshots of message prose.
export const RECOVERY = {
	invalid_model: "settings", auth_missing: "login", auth_expired: "login", quota: "quota",
	org_denied: "account", model_unavailable: "settings", refused: "retry", timeout: "retry",
	incomplete: "retry", empty: "retry", context_budget: "retry", stale: "retry", provider: "retry",
	account_blocked: "account",
} as const;

function data(event: Envelope): Record<string, unknown> {
	if (typeof event.data !== "object" || event.data === null || Array.isArray(event.data)) throw new Error("fixture_data_not_object");
	return Object.fromEntries(Object.entries(event.data));
}

function eventDataAt(events: readonly Envelope[], index: number): Record<string, unknown> {
	const event = events[index];
	if (!event) throw new Error(`fixture_event_missing:${index}`);
	return data(event);
}

export async function withHub(m: Modules, run: (t: {
	hub: InstanceType<Modules["hub"]["Hub"]>;
	store: InstanceType<Modules["store"]["Store"]>;
	events: Envelope[];
	restart(): Promise<void>;
}) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-compact-notice-"));
	const store = new m.store.Store(dir);
	const events: Envelope[] = [];
	let sessionPath = "";
	// Real Hub and Store. Only the RPC transport is replaced, like hub.test.ts.
	const rpc = Object.assign(new m.client.OmoClient("ws://127.0.0.1:1", "fixture", { onEvent() {}, onStatus() {} }), {
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "list_sessions") return { sessions: [] };
			if (type === "open_session") {
				sessionPath = String(params.sessionPath);
				return { sessionId: "rpc-compact", state: { sessionId: "native-compact", isStreaming: false, pendingQuestions: [] } };
			}
			if (type === "get_entries") return { entries: [], leafId: null };
			if (type === "get_commands") return { commands: [] };
			if (type === "get_available_models") return { models: [] };
			if (type === "get_state") return { sessionId: "native-compact", sessionFile: sessionPath,
				isStreaming: false, isCompacting: false, isBashRunning: false, pendingMessageCount: 0,
				pendingQuestions: [], retryAttempt: 0, autoCompactionEnabled: true };
			if (type === "extension_request") return { version: 1, status: "ready", reason: null,
				sessionId: "native-compact", sessionPath };
			return {};
		},
	});
	const create = () => {
		const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
			// These guards pin notices for a run of terminals; bug 224's fresh session after repeated failures has its own guards.
			{ cwd: "/work", sessionDir: join(dir, "sessions"), permissionPreset: "read-only", sttLanguage: "ko",
				rotation: { freshSessionCompactionFailures: Number.POSITIVE_INFINITY } },
			(event) => events.push(event));
		hub.attachOmo(rpc);
		return hub;
	};
	const t = { hub: create(), store, events, async restart() {
		await t.hub.onOmoStatus("disconnected");
		t.hub = create();
		await t.hub.onOmoStatus("ready");
		await t.hub.models();
	} };
	try {
		await t.hub.onOmoStatus("ready");
		await t.hub.models();
		await run(t);
	} finally {
		await t.hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

function emit(hub: InstanceType<Modules["hub"]["Hub"]>, type: string, fields: Record<string, unknown>) {
	return hub.onEvent({ type, sessionId: "rpc-compact", ...fields });
}

export const HUB_GUARDS: readonly Guard<Modules>[] = [
	{ name: "all-structured-failures-use-safe-recovery-actions", run: (m) => withHub(m, async ({ hub, events }) => {
		for (const [failureKind, action] of Object.entries(RECOVERY)) {
			const at = events.length;
			const fields = { reason: "threshold", requestId: `compact-${failureKind}` };
			emit(hub, "compaction_start", fields);
			emit(hub, "compaction_end", { ...fields, accepted: false, aborted: false,
				failure: { kind: failureKind, provider: "PRIVATE_FIXTURE", model: "PRIVATE_FIXTURE" },
				errorMessage: "PRIVATE_FIXTURE", rejectionCause: "PRIVATE_FIXTURE" });
			const batch = events.slice(at);
			deepStrictEqual(batch.map((event) => event.type), ["session.compaction", "notice", "session.compaction", "error"]);
			strictEqual(eventDataAt(batch, 1).kind, "compaction-started");
			strictEqual(eventDataAt(batch, 2).status, "failed");
			strictEqual(eventDataAt(batch, 3).failureKind, failureKind);
			strictEqual(eventDataAt(batch, 3).action, action);
			ok(!JSON.stringify(batch).includes("PRIVATE_FIXTURE"));
		}
	}) },
	{ name: "request-dedup-survives-a-new-hub-and-separates-requests", run: (m) => withHub(m, async (t) => {
		const fields = { reason: "manual", requestId: "compact-dedup" };
		emit(t.hub, "compaction_start", fields);
		emit(t.hub, "compaction_start", fields);
		emit(t.hub, "compaction_end", { ...fields, accepted: true });
		emit(t.hub, "compaction_end", { ...fields, accepted: true });
		await t.restart();
		emit(t.hub, "compaction_start", fields);
		emit(t.hub, "compaction_end", { ...fields, accepted: false });
		const lifecycle = t.events.filter((event) => event.type === "session.compaction");
		deepStrictEqual(lifecycle.map((event) => data(event).status), ["running", "completed"]);
		const notices = t.events.filter((event) => String(data(event).kind).startsWith("compaction-"));
		deepStrictEqual(notices.map((event) => data(event).kind), ["compaction-started", "compaction-completed"]);
		emit(t.hub, "compaction_start", { ...fields, requestId: "compact-next" });
		emit(t.hub, "compaction_end", { ...fields, requestId: "compact-next", aborted: true });
		strictEqual(t.events.filter((event) => data(event).kind === "compaction-cancelled").length, 1);
		strictEqual(t.store.eventsAfter("main", 0, -1).filter((event) => event.type === "notice").length, 4);
	}) },
	{ name: "warmup-never-emits-chat-or-completion-records", run: (m) => withHub(m, async ({ hub, events }) => {
		for (const fields of [{ reason: "speculative" }, { reason: "idle" }, { reason: "extension", blocking: false }]) {
			emit(hub, "compaction_start", { ...fields, requestId: "warm" });
			emit(hub, "compaction_end", { ...fields, requestId: "warm", failure: { kind: "quota" }, errorMessage: "PRIVATE_FIXTURE" });
		}
		deepStrictEqual(events.filter((event) => ["notice", "error", "session.compaction"].includes(event.type)), []);
	}) },
	{ name: "actual-abort-differs-from-failed-extension-and-old-engine", run: (m) => withHub(m, async ({ hub, events }) => {
		const ends: readonly OmoEvent[] = [
			{ type: "compaction_end", aborted: true },
			{ type: "compaction_end", aborted: true, accepted: false, rejectionCause: "cancelled-by-extension", failure: { kind: "refused" } },
			{ type: "compaction_end", errorMessage: "PRIVATE_FIXTURE 429 timeout", rejectionCause: "PRIVATE_FIXTURE" },
			{ type: "compaction_end", accepted: false, failure: { kind: "future-private-kind", provider: "PRIVATE_FIXTURE" } },
			{ type: "compaction_end", aborted: false },
			{ type: "compaction_end", accepted: true },
			{ type: "compaction_end", result: { summary: "public" } },
			{ type: "compaction_end", errorMessage: "PRIVATE_FIXTURE", result: { summary: "public partial result" } },
		];
		for (const [index, event] of ends.entries()) emit(hub, event.type, { ...event, requestId: `terminal-${index}` });
		deepStrictEqual(events.filter((event) => event.type === "session.compaction").map((event) => data(event).status),
			["cancelled", "failed", "failed", "failed", "failed", "completed", "completed", "failed"]);
		deepStrictEqual(events.filter((event) => event.type === "error").map((event) => data(event).failureKind),
			["refused", "provider", "provider", "provider", "provider"]);
		ok(!JSON.stringify(events).includes("PRIVATE_FIXTURE"));
	}) },
];

export const WATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "watcher-restores-compaction-failure-after-reconnect-and-store-reopen", run: (m) => {
		// Given: an actual stored work and two failed blocking compactions in a row (bug 383: one is only a warning).
		const dir = mkdtempSync(join(tmpdir(), "zgw-compact-watch-restart-"));
		let store = new m.store.Store(dir);
		store.createConversation("main", "main");
		const { work, command } = store.createWork({ ownerConv: "main", title: "public", goal: "fixture", cwd: "/work",
			sessionPath: "/sessions/restart.jsonl", requestKey: "fixture-restart", sourceSessionPath: "/sessions/main.jsonl", payload: {} });
		store.setWorkCommandDelivery(command.id, "accepted");
		let now = Date.parse(command.createdAt);
		const open = () => new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {} }, m.watch.DEFAULT_WATCH, () => now);
		let watcher = open();
		try {
			watcher.resume();
			watcher.observe(work.id, { type: "agent_start" });
			watcher.observe(work.id, { type: "compaction_end", requestId: "restart-quota", accepted: false,
				failure: { kind: "quota" }, errorMessage: "PRIVATE_FIXTURE" });
			const failure = { type: "compaction_end", requestId: "restart-refusal", accepted: false,
				failure: { kind: "refused" }, errorMessage: "PRIVATE_FIXTURE" };
			watcher.observe(work.id, failure);
			watcher.observe(work.id, { type: "agent_settled" });
			const before = watcher.verdict(work);
			strictEqual(before.reason, "compaction_failed");
			store.recordWorkUpdate(work.id, { sourceKey: "malformed-compaction-time", kind: "observation", commandSeq: null,
				summary: "public fixture", details: { source: "compaction-watcher", at: 1e100,
					failureKind: "quota", requestId: "malformed-future" } });
			// When: only the connection, watcher instance and stored connection restart.
			watcher.pause();
			watcher.beginObserving();
			watcher.runtime(work.id, false);
			watcher.resume();
			strictEqual(watcher.verdict(work).reason, before.reason);
			watcher.stop();
			store.close();
			store = new m.store.Store(dir);
			watcher = open();
			watcher.beginObserving();
			watcher.runtime(work.id, false);
			watcher.resume();
			now += 1;
			watcher.observe(work.id, failure);
			// Then: the same safe failure and original timestamp survive without duplicate replay.
			deepStrictEqual(watcher.verdict(work), before);
			ok(!JSON.stringify(store["listWorkUpdates"](work.id)).includes("PRIVATE_FIXTURE"));
			// A new run alone does not reduce the context; an applied compaction ends the run of failures.
			watcher.observe(work.id, { type: "agent_start" });
			watcher.observe(work.id, { type: "agent_settled" });
			strictEqual(watcher.verdict(work).reason, "compaction_failed");
			watcher.observe(work.id, { type: "agent_start" });
			watcher.observe(work.id, { type: "compaction_end", requestId: "restart-applied", accepted: true, result: {} });
			watcher.observe(work.id, { type: "agent_settled" });
			strictEqual(watcher.verdict(work).reason, "stopped");
			watcher.stop();
			store.close();
			store = new m.store.Store(dir);
			watcher = open();
			watcher.beginObserving();
			watcher.runtime(work.id, false);
			watcher.resume();
			strictEqual(watcher.verdict(work).reason, "stopped");
		} finally {
			watcher.stop();
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "watcher-keeps-failure-safe-and-new-run-recovers", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-compact-watch-"));
		const store = new m.store.Store(dir);
		store.createConversation("main", "main");
		let now = 0;
		const initialEvaluation = Promise.withResolvers<void>();
		const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() { initialEvaluation.resolve(); } }, m.watch.DEFAULT_WATCH, () => now);
		const { work, command } = store.createWork({ ownerConv: "main", title: "public", goal: "fixture", cwd: "/work",
			sessionPath: "/sessions/fixture.jsonl", requestKey: "fixture-work", sourceSessionPath: "/sessions/main.jsonl", payload: {} });
		store.setWorkCommandDelivery(command.id, "accepted");
		now = Date.parse(command.createdAt);
		try {
			watcher.resume();
			let timer: ReturnType<typeof setTimeout> | undefined;
			try {
				await Promise.race([initialEvaluation.promise, new Promise<never>((_resolve, reject) => {
					timer = setTimeout(() => reject(new Error("initial_watch_evaluation_timeout")), 1000);
				})]);
			} finally { if (timer !== undefined) clearTimeout(timer); }
			const schedule = watcher.schedule.bind(watcher);
			let scheduled = 0;
			watcher.schedule = () => { scheduled += 1; schedule(); };
			watcher.observe(work.id, { type: "compaction_end", accepted: true });
			watcher.observe(work.id, { type: "compaction_end", aborted: true });
			strictEqual(scheduled, 0, "non-failure terminals without a previous error do not schedule a verdict change");
			for (const failureKind of Object.keys(RECOVERY)) {
				watcher.observe(work.id, { type: "agent_start" });
				// An applied compaction ends the previous kind's run; two failures in a row are broken (bug 383).
				watcher.observe(work.id, { type: "compaction_end", requestId: `applied-${failureKind}`, accepted: true, result: {} });
				for (const attempt of [1, 2]) watcher.observe(work.id, { type: "compaction_end", aborted: true, accepted: false,
					requestId: `watch-${failureKind}-${attempt}`, failure: { kind: failureKind, provider: "PRIVATE_FIXTURE" }, errorMessage: "PRIVATE_FIXTURE" });
				const updatesAfterFailure = store["listWorkUpdates"](work.id).length;
				watcher.observe(work.id, { type: "agent_settled" });
				strictEqual(store["listWorkUpdates"](work.id).length, updatesAfterFailure,
					"settling without changing the failure does not persist another compaction observation");
				const verdict = watcher.verdict(work);
				strictEqual(verdict.state, "broken");
				strictEqual(verdict.reason, "compaction_failed");
				ok(!JSON.stringify(verdict).includes("PRIVATE_FIXTURE"));
			}
			watcher.observe(work.id, { type: "agent_start" });
			strictEqual(watcher.verdict(work).state, "running");
			scheduled = 0;
			watcher.observe(work.id, { type: "compaction_end", requestId: "watch-provider-2", failure: { kind: "provider" } });
			watcher.observe(work.id, { type: "compaction_end", aborted: true });
			watcher.observe(work.id, { type: "compaction_end", blocking: false, failure: { kind: "quota" } });
			strictEqual(scheduled, 0, "duplicate, cancelled and nonblocking terminals do not schedule a verdict change");
			watcher.observe(work.id, { type: "compaction_end", requestId: "applied-last", accepted: true, result: {} });
			watcher.observe(work.id, { type: "agent_settled" });
			strictEqual(watcher.verdict(work).reason, "stopped");
		} finally {
			watcher.stop();
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [...HUB_GUARDS, ...WATCH_GUARDS];
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/omo/client.ts", anchor: "export function blockingCompaction" },
	{ file: "src/omo/client.ts", anchor: 'if (event.aborted === true && !structured', lines: 1 },
	{ file: "src/omo/client.ts", anchor: "const failed = structured ||", lines: 2 },
	{ file: "src/hub.ts", anchor: 'if (!blockingCompaction(event) || this.compactionSeen(conv, event, false))', lines: 1 },
	{ file: "src/hub.ts", anchor: 'if (!blockingCompaction(event) || this.compactionSeen(conv, event, true))', lines: 1 },
	{ file: "src/work-watch.ts", anchor: 'if (!blocking || outcome.status !== "failed") return false;', lines: 1 },
	{ file: "src/work-watch.ts", anchor: "if (live.compactionTerminals.has(event.requestId)) return false;", lines: 1 },
	{ file: "src/work-watch.ts", anchor: "if (failureKind) live.compactionFailures = {", lines: 2 },
	{ file: "src/work-watch.ts", anchor: "if (previousFailures !== live.compactionFailures) {", lines: 1 },
	{ file: "src/work-watch.ts", anchor: 'typeof details.at !== "number" || !Number.isFinite(new Date(details.at).getTime())) continue;', lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")), store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")), client: await import(join(src, "omo/client.ts")),
	watch: await import(join(src, "work-watch.ts")),
});
