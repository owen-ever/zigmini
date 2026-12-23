import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ApprovalsModule from "../../src/approvals.ts";
import type * as HubModule from "../../src/hub.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as WatchModule from "../../src/work-watch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 453 mutation guards. The bridge now learns dialogs from session state reads and sends them as frames; the gateway
// side guarded here: the hub names the engine's waiting requests that have no card, the work watcher alerts main only when
// two state reads in a row show the same request without a card, and interrupting a work ends that work's open dialogs.
export interface Modules {
	readonly hub: typeof HubModule;
	readonly store: typeof StoreModule;
	readonly approvals: typeof ApprovalsModule;
	readonly watch: typeof WatchModule;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "uncardedRequests(owner: ScopedUiOwner, pending: readonly OmoEvent[]): string[] {" },
	{ file: "src/hub.ts", anchor: "cancelScopedDialogs(owner: ScopedUiOwner): void {" },
	{ file: "src/work-watch.ts", anchor: "humanRequests(workId: string, uncarded: readonly string[]): void {" },
	{ file: "src/work-watch.ts", anchor: "// Bug 453: the engine waits on a person's answer", lines: 6 },
];

type Hub = InstanceType<Modules["hub"]["Hub"]>;
type Sent = Record<string, unknown>;
type Event = { type: string; data: Record<string, unknown> };

class Native {
	readonly sent: Sent[] = [];
	async command(type: string, params: Record<string, unknown> = {}): Promise<unknown> {
		if (type === "extension_ui_response") this.sent.push({ type, ...params });
		return {};
	}
	send(record: Sent): void {
		this.sent.push(record);
	}
}

const WORKER = { conv: "main", scope: "work:w1", sessionId: "rpc-worker", sessionPath: "/sessions/work-w1.jsonl" } as const;
const MAIN = { conv: "main", scope: "conv:main", sessionId: "rpc-main", sessionPath: "/sessions/main.jsonl" } as const;
const SELECT = { type: "extension_ui_request", id: "guard-select", method: "select", title: "Git security check: commit refused", options: ["Fix and try again", "Proceed this time"] };
const CONFIRM = { type: "extension_ui_request", id: "other-confirm", method: "confirm", title: "Continue?" };
const QUESTION = { type: "extension_ui_request", id: "ask", method: "question", questions: [{ id: "q", header: "Q", question: "Which?", options: [{ label: "A" }] }] };

async function rig(m: Modules, run: (t: { hub: Hub; native: Native; events: Event[] }) => Promise<void> | void) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-dialog-reopen-"));
	const store = new m.store.Store(dir);
	const native = new Native();
	const events: Event[] = [];
	const gate = new m.approvals.DialogGate(60_000);
	const hub = new m.hub.Hub(store, gate, { name: "fake", transcribe: async () => "" },
		{ cwd: dir, sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko" }, (event) => events.push(event as Event));
	hub.attachOmo(native as never);
	await hub.onOmoStatus("ready");
	try {
		await run({ hub, native, events });
	} finally {
		// Work-scope dialogs outlive a disconnect by design; end them so no deadline timer fires after the store closes.
		for (const dialog of gate.list()) gate.cancel(dialog.actionId, "guard_done");
		await hub.onOmoStatus("disconnected");
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const T0 = Date.parse("2026-11-26T00:00:00.000Z");

function watcher(m: Modules) {
	let now = T0;
	const store = { listConversations: () => [], workSignals: () => [], getWork: () => null } as never;
	const hooks = { requestStatus() {}, alerted() {}, changed() {} };
	const w = new m.watch.WorkWatcher(store, hooks, m.watch.DEFAULT_WATCH, () => now);
	w.beginObserving();
	const live = () => (w as unknown as { lives: Map<string, WatchModule.Live> }).lives.get("w");
	return { w, live, tick(ms: number) { now += ms; } };
}

function judgeInput(m: Modules, uncarded: { ids: string[]; since: number } | null, openDecisions: number) {
	const at = new Date(T0).toISOString();
	const live = { ...m.watch.newLive(T0), streaming: true, runStartedAt: T0, runObserved: true, uncardedHuman: uncarded };
	return {
		work: { id: "w", status: "running", statusReason: null, createdAt: at, updatedAt: at, latestCommandSeq: 1 },
		commands: [{ id: "c", workId: "w", seq: 1, kind: "start", delivery: "accepted", createdAt: at, acceptedAt: at, payload: {} }],
		updates: [], openDecisions, live, ready: true, now: T0 + 1000,
	} as never;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "waiting requests of a bound session without a card are named, and carded ones are not", run: (m) => rig(m, (t) => {
		ok(t.hub.bindScopedUiOwner(WORKER));
		t.hub.handleScopedUiRequest(WORKER, { ...SELECT, sessionId: WORKER.sessionId });
		t.hub.handleScopedUiRequest(WORKER, { ...QUESTION, sessionId: WORKER.sessionId });
		deepStrictEqual(t.hub.uncardedRequests(WORKER, [SELECT, CONFIRM, QUESTION]), [CONFIRM.id]);
	}) },
	{ name: "a session the gateway has not bound has no cards, so every waiting request is named", run: (m) => rig(m, (t) => {
		deepStrictEqual(t.hub.uncardedRequests(WORKER, [SELECT, CONFIRM]), [SELECT.id, CONFIRM.id]);
		deepStrictEqual(t.hub.uncardedRequests(WORKER, [{ type: "extension_ui_request", method: "select" }]), []);
	}) },
	{ name: "a card of another scope does not count for this work", run: (m) => rig(m, (t) => {
		ok(t.hub.bindScopedUiOwner(WORKER));
		ok(t.hub.bindScopedUiOwner(MAIN));
		t.hub.handleScopedUiRequest(MAIN, { ...SELECT, sessionId: MAIN.sessionId });
		deepStrictEqual(t.hub.uncardedRequests(WORKER, [SELECT]), [SELECT.id]);
	}) },
	{ name: "interrupting a work ends its open dialogs in the engine and in the inbox, and leaves main's", run: (m) => rig(m, (t) => {
		ok(t.hub.bindScopedUiOwner(WORKER));
		ok(t.hub.bindScopedUiOwner(MAIN));
		t.hub.handleScopedUiRequest(MAIN, { ...SELECT, sessionId: MAIN.sessionId });
		t.hub.handleScopedUiRequest(WORKER, { ...SELECT, sessionId: WORKER.sessionId });
		t.hub.handleScopedUiRequest(WORKER, { ...CONFIRM, sessionId: WORKER.sessionId });
		t.hub.cancelScopedDialogs(WORKER);
		const cancelled = t.events.filter((e) => e.type === "action.resolved" && e.data.by === "cancelled").map((e) => e.data.actionId).sort();
		deepStrictEqual(cancelled, [m.approvals.scopedActionId(WORKER.scope, CONFIRM.id), m.approvals.scopedActionId(WORKER.scope, SELECT.id)].sort());
		deepStrictEqual(t.native.sent.filter((s) => s.cancelled === true).map((s) => [s.id, s.sessionId]).sort(),
			[[CONFIRM.id, WORKER.sessionId], [SELECT.id, WORKER.sessionId]].sort());
		ok(t.hub.answerAction({ actionId: m.approvals.scopedActionId(MAIN.scope, SELECT.id), value: "Fix and try again" }));
	}) },
	{ name: "an interrupt of an owner that is no longer current ends nothing", run: (m) => rig(m, (t) => {
		ok(t.hub.bindScopedUiOwner(WORKER));
		t.hub.handleScopedUiRequest(WORKER, { ...SELECT, sessionId: WORKER.sessionId });
		t.hub.cancelScopedDialogs({ ...WORKER, sessionId: "rpc-stale" });
		strictEqual(t.native.sent.length, 0);
		ok(t.hub.answerAction({ actionId: m.approvals.scopedActionId(WORKER.scope, SELECT.id), value: "Fix and try again" }));
	}) },
	{ name: "one state read without a card is no alert; the same request in the next read is, since the first read", run: (m) => {
		const t = watcher(m);
		t.w.humanRequests("w", ["guard-select"]);
		strictEqual(t.live()?.uncardedHuman, null);
		t.tick(5000);
		t.w.humanRequests("w", ["guard-select", "other"]);
		deepStrictEqual(t.live()?.uncardedHuman, { ids: ["guard-select"], since: T0 });
		t.w.humanRequests("w", []);
		strictEqual(t.live()?.uncardedHuman, null);
		strictEqual(t.live()?.uncardedSeen, null);
	} },
	{ name: "each state read makes the watcher judge the works again, also when nothing is waiting", run: (m) => {
		const t = watcher(m);
		let judged = 0;
		t.w.schedule = () => { judged++; };
		t.w.humanRequests("w", ["guard-select"]);
		t.w.humanRequests("w", ["guard-select"]);
		t.w.humanRequests("w", []);
		strictEqual(judged, 3);
	} },
	{ name: "a different request in the next read starts over", run: (m) => {
		const t = watcher(m);
		t.w.humanRequests("w", ["first"]);
		t.tick(5000);
		t.w.humanRequests("w", ["second"]);
		strictEqual(t.live()?.uncardedHuman, null);
		deepStrictEqual(t.live()?.uncardedSeen, { ids: ["second"], since: T0 + 5000 });
	} },
	{ name: "a waiting request without a card makes the work broken with its request ids", run: (m) => {
		const verdict = m.watch.judge(judgeInput(m, { ids: ["guard-select"], since: T0 + 5 }, 0));
		strictEqual(verdict.state, "broken");
		strictEqual(verdict.reason, "human_request_without_card");
		strictEqual(verdict.since, T0 + 5);
		deepStrictEqual(verdict.evidence?.request_ids, ["guard-select"]);
	} },
	{ name: "an open card or no waiting request keeps the usual verdict", run: (m) => {
		strictEqual(m.watch.judge(judgeInput(m, { ids: ["guard-select"], since: T0 }, 1)).state, "waiting_input");
		strictEqual(m.watch.judge(judgeInput(m, null, 0)).reason, "active");
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")),
	store: await import(join(src, "store.ts")),
	approvals: await import(join(src, "approvals.ts")),
	watch: await import(join(src, "work-watch.ts")),
});
