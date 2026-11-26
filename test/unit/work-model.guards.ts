import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import type { WorkModelReason } from "../../src/store.ts";

// Improvement 349 (work 5e0ea718): every work records the model the engine applied to its session, one row per change.
// These guards run unmutated in test:all (work-model.test.ts) and against seeded mutants in test/mutation/work-model.test.ts.

export interface Modules {
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly status: typeof import("../../src/work-status.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "recordWorkModel(workId: string, model: WorkModel)", lines: 9 },
	{ file: "src/store.ts", anchor: "workModels(workId: string, limit?: number)", lines: 7 },
	{ file: "src/store.ts", anchor: "currentWorkModels(): Map<string, WorkModel>", lines: 5 },
	{ file: "src/work.ts", anchor: "function appliedModel(", lines: 5 },
	{ file: "src/work.ts", anchor: "export function modelChangeOf(", lines: 14 },
	{ file: "src/work.ts", anchor: "private modelRead(workId: string)", lines: 6 },
	{ file: "src/work.ts", anchor: "private observeModel(", lines: 15 },
	{ file: "src/work.ts", anchor: "// Improvement 349: the engine applied a model switch.", lines: 4 },
	{ file: "src/work.ts", anchor: "const starting = this.store.listWorkCommands(work.id)", lines: 1 },
	{ file: "src/work-status.ts", anchor: "export function workModelView(", lines: 8 },
	{ file: "src/work-status.ts", anchor: "const model = p.models.get(work.id);", lines: 8 },
];

const MAIN = "/sessions/main.jsonl";
const SESSION = "work-session";
const P = "fixture-provider";

type State = { model?: unknown; thinkingLevel?: unknown; isStreaming?: boolean };
interface Pending { readonly resolve: (state: State) => void }

function deferredState(): { promise: Promise<State>; pending: Pending } {
	let resolve!: (state: State) => void;
	const promise = new Promise<State>((r) => { resolve = r; });
	return { promise, pending: { resolve } };
}

/** One event loop turn: every already-resolved promise chain has run. Not a time wait. */
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

async function withRouter(m: Modules, run: (t: {
	store: InstanceType<Modules["store"]["Store"]>;
	router: InstanceType<Modules["work"]["WorkRouter"]>;
	/** The state the fake engine answers with (open_session and get_state). */
	state: State;
	/** When set, get_state answers wait here until the guard resolves them, in any order. */
	held: Pending[] | null;
	/** The session entries the fake engine lists (get_entries). */
	entries: unknown[];
	changed: string[];
	work: (accepted?: boolean) => string;
	event: (event: Record<string, unknown>) => void;
}) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-model-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN);
	const t = {
		state: { model: { provider: P, id: "model-a" }, thinkingLevel: "high", isStreaming: false } as State,
		held: null as Pending[] | null,
		entries: [] as unknown[],
		changed: [] as string[],
	};
	const omo = {
		currentStatus: "ready",
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "extension_request" && params.name === "zgw.work_identity") return { role: "main", conv: "main", sessionPath: MAIN };
			if (type === "open_session") return { sessionId: SESSION, state: { ...t.state } };
			if (type === "get_state") {
				if (t.held) {
					const { promise, pending } = deferredState();
					t.held.push(pending);
					return promise;
				}
				return { ...t.state };
			}
			if (type === "get_entries") return { entries: t.entries };
			if (type === "list_sessions") return { sessions: [{ sessionId: "main", sessionPath: MAIN, status: "open" }] };
			return {};
		},
		send() {},
	};
	const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {}, onError() {},
		onModelChanged: (work) => { t.changed.push(work.id); } });
	let key = 0;
	try {
		await router.onStatus("ready");
		await run(Object.assign(t, {
			store, router,
			work: (accepted = false) => {
				const { work, command } = store.createWork({ ownerConv: "main", title: "w", goal: "g", cwd: "/work", sessionPath: `/sessions/m-${++key}.jsonl`,
					requestKey: `m-${key}`, sourceSessionPath: MAIN, payload: { instructions: "i" } });
				if (accepted) store.setWorkCommandDelivery(command.id, "accepted");
				return work.id;
			},
			event: (event: Record<string, unknown>) => { router.onEvent({ ...event, sessionId: SESSION } as never); },
		}));
	} finally {
		router.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

const row = (provider: string, modelId: string, thinkingLevel: string | null, reason: WorkModelReason | null, at: string) => ({ provider, modelId, thinkingLevel, reason, at });
const pick = (rows: readonly { provider: string; modelId: string; thinkingLevel: string | null; reason: string | null }[]) =>
	rows.map(({ provider, modelId, thinkingLevel, reason }) => [provider, modelId, thinkingLevel, reason]);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-store-keeps-one-row-per-actual-change-oldest-first", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-work-model-store-"));
		const store = new m.store.Store(dir);
		try {
			store.createConversation("main", "main");
			const a = store.createWork({ ownerConv: "main", title: "a", goal: "g", cwd: "/w", sessionPath: "/s/a.jsonl", requestKey: "a", sourceSessionPath: MAIN, payload: {} }).work.id;
			const b = store.createWork({ ownerConv: "main", title: "b", goal: "g", cwd: "/w", sessionPath: "/s/b.jsonl", requestKey: "b", sourceSessionPath: MAIN, payload: {} }).work.id;
			deepStrictEqual(store.workModels(a), [], "no record yet");
			strictEqual(store.currentWorkModel(a), null);
			ok(store.recordWorkModel(a, row(P, "m1", "high", "start", "2026-11-27T00:00:00.000Z")), "first row");
			strictEqual(store.recordWorkModel(a, row(P, "m1", "high", "changed", "2026-11-27T00:01:00.000Z")), null, "same values add nothing");
			ok(store.recordWorkModel(a, row(P, "m1", "low", "changed", "2026-11-27T00:02:00.000Z")), "a thinking change is a change");
			ok(store.recordWorkModel(a, row("other", "m1", "low", null, "2026-11-27T00:03:00.000Z")), "a provider change is a change");
			ok(store.recordWorkModel(a, row("other", "m2", "low", "fallback", "2026-11-27T00:04:00.000Z")), "a model change is a change");
			ok(store.recordWorkModel(b, row(P, "m9", null, "start", "2026-11-27T00:05:00.000Z")));
			deepStrictEqual(pick(store.workModels(a)), [[P, "m1", "high", "start"], [P, "m1", "low", "changed"], ["other", "m1", "low", null], ["other", "m2", "low", "fallback"]]);
			deepStrictEqual(pick(store.workModels(a, 2)), [["other", "m1", "low", null], ["other", "m2", "low", "fallback"]], "the newest two, oldest first");
			deepStrictEqual(store.workModels(a, 1)[0], row("other", "m2", "low", "fallback", "2026-11-27T00:04:00.000Z"), "rows carry only the model fields");
			deepStrictEqual(store.currentWorkModel(a), row("other", "m2", "low", "fallback", "2026-11-27T00:04:00.000Z"));
			const current = store.currentWorkModels();
			deepStrictEqual([...current.keys()].sort(), [a, b].sort());
			deepStrictEqual(current.get(b), row(P, "m9", null, "start", "2026-11-27T00:05:00.000Z"));
			deepStrictEqual(current.get(a), store.currentWorkModel(a));
		} finally {
			store.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "an-existing-database-without-the-model-table-opens-and-old-works-have-no-record", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-work-model-migrate-"));
		try {
			const first = new m.store.Store(dir);
			first.createConversation("main", "main");
			const old = first.createWork({ ownerConv: "main", title: "old", goal: "g", cwd: "/w", sessionPath: "/s/o.jsonl", requestKey: "o", sourceSessionPath: MAIN, payload: {} }).work.id;
			first.close();
			// The database of a gateway before improvement 349: the same schema without the model table.
			const raw = new Database(join(dir, "gateway.sqlite"));
			raw.exec("DROP INDEX work_models_by_work; DROP TABLE work_models;");
			raw.close();
			const store = new m.store.Store(dir);
			try {
				strictEqual(store.getWork(old)?.title, "old", "the old work survives the upgrade");
				deepStrictEqual(store.workModels(old), []);
				deepStrictEqual(m.status.workModelHistory(store, old), []);
				ok(store.recordWorkModel(old, row(P, "m1", "high", null, "2026-11-27T00:00:00.000Z")), "the upgraded table takes rows");
			} finally {
				store.close();
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "the-start-open-records-the-applied-model-once-and-reconciles-add-nothing", run: (m) => withRouter(m, async (t) => {
		const id = t.work();
		await t.router.dispatch(id);
		deepStrictEqual(pick(t.store.workModels(id)), [[P, "model-a", "high", "start"]], "the start open's state, not the model setting");
		ok(!Number.isNaN(Date.parse(t.store.workModels(id)[0]!.at)), "an ISO time");
		deepStrictEqual(t.changed, [id]);
		await t.router.reconcile(id);
		await t.router.reconcile(id);
		strictEqual(t.store.workModels(id).length, 1, "the same state read again keeps one row");
		deepStrictEqual(t.changed, [id], "no change, no refresh");
		t.state = { ...t.state, thinkingLevel: "medium" };
		await t.router.reconcile(id);
		deepStrictEqual(pick(t.store.workModels(id)), [[P, "model-a", "high", "start"], [P, "model-a", "medium", null]], "a change the engine left no entry for has no reason");
		deepStrictEqual(t.changed, [id, id]);
	}) },
	{ name: "a-session-reopened-for-a-sent-work-is-not-its-start", run: (m) => withRouter(m, async (t) => {
		const id = t.work(true);
		await t.router.reconcile(id);
		deepStrictEqual(pick(t.store.workModels(id)), [[P, "model-a", "high", null]], "the first row of a running work is observed, not started");
	}) },
	{ name: "an-applied-engine-switch-records-its-model-and-reason-at-once", run: (m) => withRouter(m, async (t) => {
		const id = t.work();
		await t.router.dispatch(id);
		const switched = (model: string, thinkingLevel: string, extra: Record<string, unknown>) =>
			t.event({ type: "model_changed", model: { provider: P, id: model, api: "x" }, thinkingLevel, ...extra });
		switched("model-b", "low", { source: "fallback", origin: { source: "fallback" } });
		deepStrictEqual(pick(t.store.workModels(id)), [[P, "model-a", "high", "start"], [P, "model-b", "low", "fallback"]], "the event's own model and level, at once");
		deepStrictEqual(t.changed, [id, id]);
		switched("model-a", "high", { source: "fallback-revert" });
		switched("model-c", "high", { origin: { source: "extension" } });
		switched("model-c", "high", { source: "fallback" });
		deepStrictEqual(pick(t.store.workModels(id).slice(2)), [[P, "model-a", "high", "fallback_revert"], [P, "model-c", "high", "changed"]], "a repeat adds nothing");
		t.event({ type: "thinking_level_changed", level: "xhigh" });
		t.event({ type: "model_change", id: "not-an-event", provider: P, modelId: "model-z" });
		t.event({ type: "model_changed", model: { provider: P }, thinkingLevel: "high" });
		await turn();
		strictEqual(t.store.workModels(id).length, 4, "a thinking event (it can precede a refused switch), an entry and a model without id record nothing");
		t.state = { model: { provider: P, id: "model-c" }, thinkingLevel: "xhigh" };
		const entryAt = "2026-01-01T00:00:00.000Z";
		ok(t.store.recordWorkModel(id, row(P, "model-c", "low", "changed", entryAt)), "a last row at a fixed time");
		t.entries = [{ type: "thinking_level_change", id: "e1", timestamp: entryAt, thinkingLevel: "xhigh" }];
		await t.router.reconcile(id);
		deepStrictEqual(t.store.currentWorkModel(id), row(P, "model-c", "xhigh", "changed", entryAt), "the next reconcile records it with the entry's time (as old as the last row is allowed)");
		t.state = { model: { provider: P, id: "model-d" }, thinkingLevel: "xhigh" };
		t.entries = [{ type: "model_change", id: "e2", timestamp: "2999-01-01T00:00:00.000Z", provider: P, modelId: "model-d", reason: "fallback" }];
		await t.router.reconcile(id);
		const last = t.store.currentWorkModel(id)!;
		deepStrictEqual([last.modelId, last.reason], ["model-d", "fallback"], "a session entry gives the reason");
		ok(last.at !== "2999-01-01T00:00:00.000Z" && last.at >= entryAt, "a future entry time is not trusted; the read time is used");
		t.state = { model: { provider: P, id: "model-e" }, thinkingLevel: "xhigh" };
		t.entries = [{ type: "model_change", id: "e3", timestamp: "2000-01-01T00:00:00.000Z", provider: P, modelId: "model-e" }];
		await t.router.reconcile(id);
		const after = t.store.currentWorkModel(id)!.at;
		ok(after !== "2000-01-01T00:00:00.000Z" && after >= last.at, "an entry older than the last row does not move the row back in time");
	}) },
	{ name: "a-reconcile-answer-older-than-an-applied-switch-is-stale-and-records-nothing", run: (m) => withRouter(m, async (t) => {
		const id = t.work();
		await t.router.dispatch(id);
		t.held = [];
		const reconciled = t.router.reconcile(id);
		await turn();
		strictEqual(t.held.length, 1, "the reconcile read is in flight");
		t.event({ type: "model_changed", model: { provider: P, id: "model-c" }, thinkingLevel: "high", source: "fallback" });
		t.held[0]!.resolve({ model: { provider: P, id: "model-b" }, thinkingLevel: "high", isStreaming: false });
		await reconciled;
		deepStrictEqual(pick(t.store.workModels(id)), [[P, "model-a", "high", "start"], [P, "model-c", "high", "fallback"]], "the late older answer is dropped");
		t.held = null;
		t.state = { model: { provider: P, id: "model-c" }, thinkingLevel: "high" };
		await t.router.reconcile(id);
		strictEqual(t.store.workModels(id).length, 2, "a newer read of the same state adds nothing");
	}) },
	{ name: "a-state-without-a-model-records-nothing-and-the-board-shows-no-model", run: (m) => withRouter(m, async (t) => {
		t.state = { thinkingLevel: "high" };
		const id = t.work();
		await t.router.dispatch(id);
		t.state = { model: { provider: P, id: "" }, thinkingLevel: "high" };
		await t.router.reconcile(id);
		t.state = { model: { provider: "", id: "model-a" }, thinkingLevel: "high" };
		await t.router.reconcile(id);
		t.state = { model: { provider: 7, id: "model-a" }, thinkingLevel: "high" };
		await t.router.reconcile(id);
		deepStrictEqual(t.store.workModels(id), [], "no model is guessed");
		strictEqual(m.work.modelChangeOf([]), null, "no change records: no reason");
		strictEqual(m.work.modelChangeOf([{ type: "message", timestamp: "2026-11-27T00:00:00.000Z" }, "x", null]), null, "only change records give a reason");
		const judge = { verdict: () => ({ state: "running" as const, since: 0 }) };
		const items = m.status.projectWorkStatus(t.store, { activity: () => ({ state: "idle" }) as never }, judge as never);
		const card = items.find((item) => item.id === id);
		ok(card && !("model" in card), "a work without a record carries no model");
		strictEqual(card?.reported, 0, "the model does not change the card's other fields");
		t.state = { model: { provider: P, id: "model-a" }, thinkingLevel: 3 };
		await t.router.reconcile(id);
		deepStrictEqual(pick(t.store.workModels(id)), [[P, "model-a", null, null]], "a level that is not text is unknown");
		const after = m.status.projectWorkStatus(t.store, { activity: () => ({ state: "idle" }) as never }, judge as never).find((item) => item.id === id);
		deepStrictEqual(after?.model, { provider: P, id: "model-a", thinkingLevel: null, at: t.store.workModels(id)[0]!.at });
	}) },
	{ name: "a-switch-before-any-row-is-not-the-works-start", run: (m) => withRouter(m, async (t) => {
		t.state = { thinkingLevel: "high" };
		const id = t.work();
		await t.router.dispatch(id);
		deepStrictEqual(t.store.workModels(id), [], "the start open named no model");
		t.event({ type: "model_changed", model: { provider: P, id: "model-z" }, thinkingLevel: "low", source: "fallback" });
		deepStrictEqual(pick(t.store.workModels(id)), [[P, "model-z", "low", "fallback"]], "the event's reason, never start");
	}) },
	{ name: "the-main-tool-rows-and-get-name-the-model-and-the-history-route-lists-it", run: (m) => withRouter(m, async (t) => {
		const none = t.work(true);
		const id = t.work();
		await t.router.dispatch(id);
		t.state = { model: { provider: P, id: "model-b" }, thinkingLevel: "low" };
		await t.router.reconcile(id);
		const call = async (operation: "list" | "get", payload: Record<string, unknown>) =>
			await t.router.request({ operation, payload, sourceSessionPath: MAIN, requestKey: JSON.stringify([MAIN, operation, payload]) }) as Record<string, unknown>;
		const rows = (await call("list", { filter: "all" })).works as { id: string; model: unknown }[];
		deepStrictEqual(rows.find((r) => r.id === none)?.model, null, "no record: null");
		deepStrictEqual(rows.find((r) => r.id === id)?.model, { provider: P, model_id: "model-b", thinking_level: "low" }, "the current model");
		const got = await call("get", { work_id: id });
		deepStrictEqual(pick(got.models as never), [[P, "model-a", "high", "start"], [P, "model-b", "low", null]]);
		deepStrictEqual(m.status.workModelHistory(t.store, none), []);
		const history = m.status.workModelHistory(t.store, id);
		deepStrictEqual(history.map(({ provider, id: model, thinkingLevel, reason }) => [provider, model, thinkingLevel, reason]),
			[[P, "model-a", "high", "start"], [P, "model-b", "low", null]]);
		deepStrictEqual(Object.keys(history[0]!).sort(), ["at", "id", "provider", "reason", "thinkingLevel"]);
		strictEqual(history[1]!.at, t.store.currentWorkModel(id)!.at);
	}) },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")),
	store: await import(join(src, "store.ts")),
	status: await import(join(src, "work-status.ts")),
});
