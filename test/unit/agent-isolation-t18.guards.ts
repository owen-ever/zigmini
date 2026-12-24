import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ApplyPatch from "../../src/engine/apply-patch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { buildEngineTree, GUARD_TEMPS } from "./agent-isolation-t13.guards.ts";
import { asidePermits } from "../../host/omo-bridge/agent-aside-tool.ts";
import { GATEWAY, setup as asideSetup } from "./agent-tool-aside.guards.ts";
import { LIFECYCLE_GUARDS } from "./work-watch-stall.guards.ts";

// Guards for plan agent-isolation-review-20261114 todo 18 (Stop, cancel and rotation bound to evidence that owned execution stopped).
// GUARDS drive the gateway's own modules (the watcher's cancel judgement and its lifecycle wiring, the router's Stop receipt, the
// store's late-success rule); ENGINE_GUARDS import the engine modules the t18 patch changes with every candidate patch applied to the
// E2 files (the todo 13 loader). The real engine and the real producers are covered by work-stop-evidence.contract.test.ts.
export { GUARD_TEMPS };

const PATCH = "host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch";
const JOBS = "@code-yeongyu/senpi/dist/core/run-background-jobs.js";
const CONTROL = "@code-yeongyu/senpi/dist/modes/rpc/session-control-actions-data.js";
const VALIDATION = "@code-yeongyu/senpi/dist/modes/rpc/pause-command-validation.js";
const INPUT_GATE = "@code-yeongyu/senpi/dist/modes/rpc/automatic-input-gate.js";
const CLASSIFIER = "src/housekeeping/reconcile/work.ts";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work-watch.ts", anchor: "// Usage leak 14: an unknown child count is not zero.", lines: 19 },
	{ file: "src/work-watch.ts", anchor: "export function ownedQuiet(lifecycle: unknown)" },
	{ file: "src/work-watch.ts", anchor: "function stopItems(value: unknown)" },
	{ file: "src/work-watch.ts", anchor: "export function ownedStopReceipt(answer: unknown)" },
	{ file: "src/work-watch.ts", anchor: "function storedStopReceipt(" },
	{ file: "src/work-watch.ts", anchor: "private setLifecycle(workId: string, live: Live" },
	{ file: "src/work-watch.ts", anchor: "\tlifecycle(workId: string, lifecycle: unknown): void {" },
	{ file: "src/work.ts", anchor: "private recordStopReceipt(" },
	{ file: "src/store.ts", anchor: "const lateSuccess = ", lines: 2 },
	{ file: "src/engine/owned-execution.ts", anchor: "export async function stopSession(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\trun(script: string, ms: number, stopped: () => boolean): Promise<AsideRun> {", lines: 3 },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tasync cleanup(agentId: string, reason: string)" },
	// Attempt 2, operator decision q1 (one Stop state): the Hub's owner-Stop marker and its lift; the router's release. The Hub's queue gate,
	// its requester notice and the prompt's lift call need the collaboration lifecycle and a real session: agent-stop-evidence and
	// agent-goal-wake-hub (real Hub and engine) cover them.
	{ file: "src/hub.ts", anchor: "if (agent) this.store.appendEvent(convId, OWNER_STOP,", lines: 1 },
	{ file: "src/hub.ts", anchor: "private ownerStop(convId: string)" },
	{ file: "src/hub.ts", anchor: "\townerStopStands(convId: string): boolean {" },
	{ file: "src/hub.ts", anchor: "private async liftOwnerStop(" },
	// Attempt 4 (verifier F-STRAND): the Stop's cancelled inputs settled as handled, and its call in the Stop path.
	{ file: "src/hub.ts", anchor: "private settleCancelledInputs(convId: string, answer: unknown): void {" },
	{ file: "src/hub.ts", anchor: "this.settleCancelledInputs(convId, answer);", lines: 1 },
	{ file: "src/work.ts", anchor: "function ownerInstruct(command: WorkCommand)" },
	{ file: "src/work.ts", anchor: "function stoppedSince(" },
	{ file: "src/work.ts", anchor: "const lift = !interrupt && ownerInstruct(command)", lines: 1 },
	// Attempt 2, verifier F-D1: a lost cancel closes from an idle read only when that read shows every owned execution ended.
	{ file: "src/work.ts", anchor: "quiet: ownedQuiet(state.lifecycle), stateReadAt, matched", lines: 1 },
	{ file: CLASSIFIER, anchor: "if (latest.kind === \"cancel\" && state?.quiet === false)", lines: 1 },
	{ file: CLASSIFIER, anchor: "if (latest.kind === \"cancel\" && latest.delivery !== \"accepted\" && ((idle", lines: 1 },
];
export const ENGINE_MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function ownedExecutionRegistry() {" },
	{ file: PATCH, anchor: "+    async stopAll() {" },
	{ file: PATCH, anchor: "+    const wholeSession = background === \"session\";", lines: 6 },
	{ file: PATCH, anchor: "+    return { interrupted: true, turnId, background: wholeSession", lines: 1 },
	{ file: PATCH, anchor: "+    if (value.type === \"interrupt\" && value.background !== undefined", lines: 1 },
	// Attempt 2, operator decision q1: a held registered agent refuses input that is not the interactive user's.
	{ file: PATCH, anchor: "+export function stoppedAgentInputRefusal(session, command, interactiveUser) {" },
	// Attempt 3: a session Stop holds and cancels queued inputs before its turn stops.
	{ file: PATCH, anchor: "+    holdForUserStop() {", lines: 4 },
	// Attempt 4: the Stop's answer names the inputs it cancelled.
	{ file: PATCH, anchor: "+    const held = wholeSession && (requestedTurnId", lines: 3 },
];

export interface Modules {
	readonly root: string;
	readonly watch: typeof import("../../src/work-watch.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly targets: typeof import("../../src/agent/aside-targets.ts");
	readonly aside: typeof import("../../host/omo-bridge/agent-aside.ts");
	readonly owned: typeof import("../../src/engine/owned-execution.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly classifier: typeof import("../../src/housekeeping/reconcile/work.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly engine: () => Promise<EngineT18>;
}

type Receipt = { stopped: { kind?: string; id: string }[]; failed: { kind?: string; id: string; reason: string }[] };
interface EngineT18 {
	ownedExecution: { register(sessionId: string, kind: string, stop: () => Promise<Receipt>): () => void; stop(sessionId: string): Promise<Receipt> };
	RunBackgroundJobs: new () => { register(turnId: string, job: { kind: string; id: string; stop(turnId: string): Promise<void> }): () => void;
		stopAll(): Promise<Receipt>; stop(turnId: string): Promise<Receipt> };
	interruptRunningTurn(session: unknown, turnId: string | undefined, stop: () => Promise<void>, background: string | undefined): Promise<Record<string, unknown>>;
	validatePauseCommand(value: Record<string, unknown>): string | undefined;
	stoppedAgentInputRefusal(session: unknown, command: Record<string, unknown>, interactiveUser: boolean): string | undefined;
}

export async function load(_src: string, root: string): Promise<Modules> {
	let engine: Promise<EngineT18> | undefined;
	return {
		root,
		watch: await import(join(root, "src/work-watch.ts")),
		store: await import(join(root, "src/store.ts")),
		work: await import(join(root, "src/work.ts")),
		targets: await import(join(root, "src/agent/aside-targets.ts")),
		aside: await import(join(root, "host/omo-bridge/agent-aside.ts")),
		owned: await import(join(root, "src/engine/owned-execution.ts")),
		client: await import(join(root, "src/omo/client.ts")),
		classifier: await import(join(root, CLASSIFIER)),
		hub: await import(join(root, "src/hub.ts")),
		approvals: await import(join(root, "src/approvals.ts")),
		engine: () => engine ??= (async () => {
			const applier = await import(join(root, "src/engine/apply-patch.ts")) as typeof ApplyPatch;
			const tree = buildEngineTree(root, applier, [JOBS, CONTROL, VALIDATION, INPUT_GATE],
				["@code-yeongyu/senpi/dist/core/thinking-levels.js", "@earendil-works/pi-ai"], "node_modules");
			const jobs = await import(join(tree, JOBS)) as Pick<EngineT18, "ownedExecution" | "RunBackgroundJobs">;
			const control = await import(join(tree, CONTROL)) as Pick<EngineT18, "interruptRunningTurn">;
			const validation = await import(join(tree, VALIDATION)) as Pick<EngineT18, "validatePauseCommand">;
			const gate = await import(join(tree, INPUT_GATE)) as Pick<EngineT18, "stoppedAgentInputRefusal">;
			return { ...jobs, ...control, ...validation, ...gate };
		})(),
	};
}

const T0 = Date.UTC(2026, 10, 27, 12, 0);
const iso = (ms: number) => new Date(ms).toISOString();
type Live = ReturnType<Modules["watch"]["newLive"]>;
function cancelJudge(m: Modules, mode: "interrupt" | "cooperative", updates: unknown[], live: Partial<Live>, now = T0 + 3_600_000) {
	const work = { id: "w", status: "unknown", statusReason: "interrupt_unconfirmed", updatedAt: iso(T0), createdAt: iso(T0) };
	const cancel = { id: "c", seq: 2, kind: "cancel", delivery: "accepted", error: null, payload: { reason: "stop", mode },
		createdAt: iso(T0 + 1000), acceptedAt: iso(T0 + 1000) };
	const base = { ...m.watch.newLive(T0), streaming: false, stoppedAt: T0 + 2000, children: { active: 0, models: [], at: T0 } };
	return m.watch.judge({ work, commands: [cancel], updates, live: { ...base, ...live }, now, ready: true, openDecisions: 0 } as never);
}
const receiptUpdate = (at: number, failed: unknown[] = [], stopped: unknown[] = [{ kind: "bash", id: "bash_1" }]) =>
	({ id: "u", workId: "w", sourceKey: "owned-stop:c", kind: "observation", commandSeq: 2, summary: "owned_stop_received", details: { stopped, failed },
		receivedAt: iso(at), notifiedSessionPath: null, reportedEventSeq: null });
const quietLifecycle = { state: "done", waitingOn: { children: 0, background: [], human: [] } };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "T18 watch: an interrupt cancel closes only on its Stop receipt with no failure and a quiet lifecycle read after it; never on time", run: (m) => {
		const at = T0 + 5000;
		const pending = cancelJudge(m, "interrupt", [], { lifecycle: { quiet: true, at: T0 + 9000 } });
		deepStrictEqual([pending.state, pending.reason], ["unknown", "cancel_receipt_pending"], "no receipt");
		const other = { ...receiptUpdate(at), sourceKey: "watch:error:1" };
		strictEqual(cancelJudge(m, "interrupt", [other], { lifecycle: { quiet: true, at: at + 10 } }).reason, "cancel_receipt_pending", "another observation is no receipt");
		strictEqual(cancelJudge(m, "interrupt", [], { lifecycle: { quiet: true, at: T0 + 9000 } }, T0 + 10 * 86_400_000).state, "unknown", "time alone never closes");
		const failed = cancelJudge(m, "interrupt", [receiptUpdate(at, [{ kind: "eval", id: "cell-1", reason: "blocked" }])], { lifecycle: { quiet: true, at: at + 10 } });
		deepStrictEqual([failed.state, failed.reason], ["broken", "cancel_stop_failed"]);
		deepStrictEqual((failed.evidence?.failed as unknown[]).length, 1);
		const unread = cancelJudge(m, "interrupt", [receiptUpdate(at)], { lifecycle: null });
		deepStrictEqual([unread.state, unread.reason], ["unknown", "cancel_unconfirmed"], "no lifecycle read");
		strictEqual(cancelJudge(m, "interrupt", [receiptUpdate(at)], { lifecycle: { quiet: true, at: at - 1 } }).reason, "cancel_unconfirmed", "a read before the receipt");
		const running = cancelJudge(m, "interrupt", [receiptUpdate(at)], { lifecycle: { quiet: false, at: at + 10 } });
		deepStrictEqual([running.state, running.reason], ["unknown", "cancel_owned_running"]);
		const closed = cancelJudge(m, "interrupt", [receiptUpdate(at)], { lifecycle: { quiet: true, at } });
		deepStrictEqual([closed.state, closed.reason, closed.since], ["cancelled", "cancel_stopped", at]);
		const unknownChildren = cancelJudge(m, "interrupt", [receiptUpdate(at)], { lifecycle: null, children: null });
		deepStrictEqual([unknownChildren.state, unknownChildren.reason], ["unknown", "children_unknown"]);
		strictEqual(cancelJudge(m, "interrupt", [receiptUpdate(at)], { lifecycle: { quiet: true, at: at + 10 }, children: null }).reason, "cancel_stopped",
			"the engine lifecycle counts the child tasks itself");
		strictEqual(cancelJudge(m, "interrupt", [receiptUpdate(at)], { lifecycle: { quiet: false, at: at + 10 }, children: null }).reason, "cancel_owned_running");
	} },
	{ name: "T18 watch: a cooperative cancel closes only on a quiet lifecycle read after its acceptance and the run's stop", run: (m) => {
		strictEqual(cancelJudge(m, "cooperative", [], { lifecycle: { quiet: true, at: T0 + 1999 } }).reason, "cancel_unconfirmed", "a read before the stop");
		strictEqual(cancelJudge(m, "cooperative", [], { lifecycle: { quiet: false, at: T0 + 2000 } }).reason, "cancel_owned_running");
		deepStrictEqual(cancelJudge(m, "cooperative", [], { lifecycle: { quiet: true, at: T0 + 2000 } }).reason, "cancel_stopped");
		strictEqual(cancelJudge(m, "cooperative", [receiptUpdate(T0 + 50_000, [{ kind: "x", id: "y", reason: "z" }])], { lifecycle: { quiet: true, at: T0 + 2000 } }).reason,
			"cancel_stopped", "a cooperative cancel has no Stop receipt to wait for");
	} },
	{ name: "T18 watch: a lifecycle is quiet only with no run, no child task and no live background source; an unreadable one is no evidence", run: (m) => {
		const q = m.watch.ownedQuiet;
		strictEqual(q(quietLifecycle), true);
		strictEqual(q({ state: "waiting_human", waitingOn: { children: 0, background: [] } }), true);
		for (const state of ["running", "waiting_children", "waiting_background"]) strictEqual(q({ state, waitingOn: { children: 0, background: [] } }), false, state);
		strictEqual(q({ state: "done", waitingOn: { children: 1, background: [] } }), false);
		strictEqual(q({ state: "done", waitingOn: { children: 0, background: [{ source: "terminal-monitors", activeCount: 1 }] } }), false);
		strictEqual(q({ state: "done", waitingOn: { children: 0, background: [{ source: "eval", activeCount: 0 }] } }), true);
		strictEqual(q({ state: "done", waitingOn: { children: 0, background: [null] } }), false);
		for (const bad of [undefined, null, {}, { state: "done" }, { state: 1, waitingOn: { children: 0, background: [] } },
			{ state: "done", waitingOn: { background: [] } }, { state: "done", waitingOn: { children: 0 } }]) strictEqual(q(bad), null);
	} },
	{ name: "T18 watch: a Stop receipt keeps every named item; an answer without a readable receipt is one failed item", run: (m) => {
		const r = m.watch.ownedStopReceipt;
		deepStrictEqual(r({ interrupted: true, background: { stopped: [{ kind: "eval", id: "c1", description: "x" }], failed: [{ kind: "terminal", id: "bash_2", reason: "alive" }] } }),
			{ stopped: [{ kind: "eval", id: "c1" }], failed: [{ kind: "terminal", id: "bash_2", reason: "alive" }] });
		deepStrictEqual(r({ background: { stopped: [], failed: [] } }), { stopped: [], failed: [] });
		const unreadable = { stopped: [], failed: [{ kind: "engine", id: "receipt", reason: "stop_receipt_unreadable" }] };
		for (const answer of [undefined, {}, { interrupted: true }, { background: { stopped: [] } }, { background: { stopped: [{ id: "x" }], failed: [] } },
			{ background: { stopped: [], failed: [{ kind: "k" }] } }, { background: { stopped: "x", failed: [] } }]) deepStrictEqual(r(answer), unreadable);
	} },
	{ name: "T18 wiring: the router sends a session Stop, stores its receipt and hands a state read after it to the watcher, which closes the work once", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-t18-guard-"));
		GUARD_TEMPS.push(dir);
		const store = new m.store.Store(dir);
		const MAIN = "/sessions/main.jsonl";
		store.createConversation("main", "main");
		store.setThread("main", MAIN);
		const calls: { type: string; params: Record<string, unknown> }[] = [];
		let lifecycle: unknown = { state: "waiting_background", waitingOn: { children: 0, background: [{ source: "terminal-sessions", activeCount: 1 }] } };
		const { work } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
			requestKey: "start", sourceSessionPath: MAIN, payload: { instructions: "go" } });
		const omo = {
			currentStatus: "ready",
			send() {},
			async command(type: string, params: Record<string, unknown> = {}) {
				calls.push({ type, params });
				if (type === "list_sessions") return { sessions: [{ sessionId: "main", sessionPath: MAIN, status: "open" }] };
				if (type === "open_session") return { sessionId: "s1", state: { isStreaming: false } };
				if (type === "get_entries") return { entries: [], leafId: null };
				if (type === "get_state") return { isStreaming: false, lifecycle };
				if (type === "interrupt") {
					lifecycle = quietLifecycle;
					return { interrupted: false, background: { stopped: [{ kind: "terminal", id: "bash_1" }], failed: [] } };
				}
				if (type === "prompt") return { disposition: "started" };
				return {};
			},
		};
		const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {} });
		const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "full-access", onPublished() {}, onUpdate() {}, onError() {},
			...watcher.routerHooks() });
		try {
			watcher.beginObserving();
			await router.onStatus("ready");
			watcher.resume();
			await router.dispatch(work.id);
			watcher.childTasks(work.id, []);
			// The run looks streaming (its stop frame was never seen): only the state read after the receipt can show it stopped.
			watcher.runtime(work.id, true);
			store.addWorkCommand(work.id, { kind: "cancel", requestKey: "cancel", sourceSessionPath: MAIN, payload: { reason: "stop", mode: "interrupt" } });
			await router.dispatch(work.id);
			const stop = calls.find((call) => call.type === "interrupt");
			deepStrictEqual(stop?.params, { sessionId: "s1", background: "session" });
			strictEqual(calls.some((call) => call.type === "abort"), false);
			const receipt = store["listWorkUpdates"](work.id).find((update) => update.sourceKey.startsWith("owned-stop:"));
			deepStrictEqual(receipt?.details, { stopped: [{ kind: "terminal", id: "bash_1" }], failed: [] });
			strictEqual(receipt?.summary, "owned_stop_received");
			// No explicit evaluate: the quiet state read after the receipt schedules the evaluation that closes the work.
			for (let i = 0; i < 20 && store.getWork(work.id)?.status !== "cancelled"; i++) await new Promise((resolve) => setImmediate(resolve));
			strictEqual(store.getWork(work.id)?.status, "cancelled");
			strictEqual(store["listWorkUpdates"](work.id).filter((update) => update.sourceKey.startsWith("cancel-stopped:")).length, 1);
			watcher.evaluate();
			strictEqual(store["listWorkUpdates"](work.id).filter((update) => update.sourceKey.startsWith("cancel-stopped:")).length, 1);
		} finally {
			watcher.stop();
			router.stop();
			store.close();
		}
	} },
	{ name: "Bug 636: with the router hooks the gateway wires, an interrupt (alone or after a queued cooperative cancel) closes the work from the state read after its Stop receipt, with no later lifecycle event", run: async (m) => {
		// The c1c1b1b8 incident (patch note 636): the run streams, main sends a cooperative cancel that queues, then an interrupt. The engine
		// holds the session (`paused`, nothing owned) and sends no lifecycle event after its receipt, so only the router's state read can close it.
		for (const cooperativeFirst of [false, true]) {
			const dir = mkdtempSync(join(tmpdir(), "zgw-bug636-guard-"));
			GUARD_TEMPS.push(dir);
			const store = new m.store.Store(dir);
			const MAIN = "/sessions/main.jsonl";
			store.createConversation("main", "main");
			store.setThread("main", MAIN);
			let lifecycle: unknown = { state: "running", waitingOn: { children: 0, background: [] } };
			let prompts = 0;
			const { work } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
				requestKey: "start", sourceSessionPath: MAIN, payload: { instructions: "go" } });
			const omo = {
				currentStatus: "ready",
				send() {},
				async command(type: string) {
					if (type === "list_sessions") return { sessions: [{ sessionId: "main", sessionPath: MAIN, status: "open" }] };
					if (type === "open_session") return { sessionId: "s1", state: { isStreaming: false } };
					if (type === "get_entries") return { entries: [], leafId: null };
					if (type === "get_state") return { isStreaming: false, lifecycle };
					if (type === "interrupt") {
						lifecycle = { state: "paused", waitingOn: { children: 0, background: [] } };
						return { interrupted: true, background: { stopped: [{ kind: "turn", id: "t1" }], failed: [] } };
					}
					if (type === "prompt") return { disposition: ++prompts > 1 ? "queued" : "started" };
					return {};
				},
			};
			let closed: () => void = () => {};
			const done = new Promise<void>((resolve) => { closed = resolve; });
			const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {},
				changed() { if (store.getWork(work.id)?.status === "cancelled") closed(); } });
			const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "full-access", onPublished() {}, onUpdate() {}, onError() {},
				...watcher.routerHooks() });
			let timer: ReturnType<typeof setTimeout> | undefined;
			try {
				watcher.beginObserving();
				await router.onStatus("ready");
				watcher.resume();
				await router.dispatch(work.id);
				watcher.childTasks(work.id, []);
				watcher.runtime(work.id, true);
				if (cooperativeFirst) {
					store.addWorkCommand(work.id, { kind: "cancel", requestKey: "cancel-1", sourceSessionPath: MAIN, payload: { reason: "stop", mode: "cooperative" } });
					await router.dispatch(work.id);
				}
				store.addWorkCommand(work.id, { kind: "cancel", requestKey: "cancel-2", sourceSessionPath: MAIN, payload: { reason: "stop", mode: "interrupt" } });
				await router.dispatch(work.id);
				await Promise.race([done, new Promise<never>((_, reject) => {
					timer = setTimeout(() => reject(new Error(`bug 636: not closed (cooperative first: ${cooperativeFirst}; status ${store.getWork(work.id)?.status}; ` +
						`verdict ${watcher.verdict(store.getWork(work.id)!).reason})`)), 5_000);
				})]);
			} finally {
				clearTimeout(timer);
				watcher.stop();
				router.stop();
				store.close();
			}
		}
	} },
	{ name: "T18 engine boundary: an engine without the session Stop gets the old abort and a receipt naming the gap; another refusal is not swallowed", run: async (m) => {
		const calls: string[] = [];
		const refusing = (refusal: Error) => ({ async command(type: string): Promise<never> { calls.push(type); if (type === "interrupt") throw refusal; return {} as never; } });
		const answer = await m.owned.stopSession(refusing(new m.client.OmoCommandError("interrupt", "background must be \"stop\".")), "s", "session");
		deepStrictEqual(calls.splice(0), ["interrupt", "abort"]);
		deepStrictEqual(m.watch.ownedStopReceipt(answer), { stopped: [], failed: [{ kind: "engine", id: "session-stop", reason: m.owned.SESSION_STOP_UNSUPPORTED }] });
		await rejects(m.owned.stopSession(refusing(new m.client.OmoCommandError("interrupt", "unknown_session")), "s", "session"), /unknown_session/);
		await rejects(m.owned.stopSession(refusing(new Error("background must be \"stop\".")), "s", "session"), /background must be/);
		deepStrictEqual(calls.splice(0), ["interrupt", "interrupt"]);
		const receipt = { interrupted: true, background: { stopped: [], failed: [] } };
		const supported = { async command(type: string, params?: Record<string, unknown>): Promise<never> { calls.push(`${type}:${JSON.stringify(params)}`); return receipt as never; } };
		deepStrictEqual(await m.owned.stopSession(supported, "s", "stop"), receipt);
		deepStrictEqual(calls.splice(0), ['interrupt:{"sessionId":"s","background":"stop"}']);
	} },
	{ name: "T18 wiring: a quiet session_lifecycle event alone schedules the evaluation that closes a confirmed cancel", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-t18-guard-"));
		GUARD_TEMPS.push(dir);
		const store = new m.store.Store(dir);
		const MAIN = "/sessions/main.jsonl";
		const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {} });
		try {
			store.createConversation("main", "main");
			store.setThread("main", MAIN);
			const { work, command } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/e.jsonl",
				requestKey: "e", sourceSessionPath: MAIN, payload: { instructions: "go" } });
			store.setWorkCommandDelivery(command.id, "accepted");
			const cancel = store.addWorkCommand(work.id, { kind: "cancel", requestKey: "e-c", sourceSessionPath: MAIN, payload: { reason: "stop", mode: "interrupt" } });
			store.setWorkCommandDelivery(cancel.id, "accepted");
			watcher.beginObserving();
			watcher.resume();
			watcher.childTasks(work.id, []);
			watcher.runtime(work.id, false);
			store.recordWorkUpdate(work.id, { sourceKey: `owned-stop:${cancel.id}`, kind: "observation", commandSeq: cancel.seq, summary: "owned_stop_received",
				details: { stopped: [], failed: [] } });
			for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
			strictEqual(store.getWork(work.id)?.status, "submitted");
			watcher.observe(work.id, { type: "session_lifecycle", lifecycle: quietLifecycle } as never);
			for (let i = 0; i < 20 && store.getWork(work.id)?.status !== "cancelled"; i++) await new Promise((resolve) => setImmediate(resolve));
			strictEqual(store.getWork(work.id)?.status, "cancelled");
		} finally {
			watcher.stop();
			store.close();
		}
	} },
	{ name: "T18 wiring: a session_lifecycle event is the watcher's lifecycle evidence; an unreadable one is ignored", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-t18-guard-"));
		GUARD_TEMPS.push(dir);
		const store = new m.store.Store(dir);
		let now = T0;
		const watcher = new m.watch.WorkWatcher(store, { requestStatus() {}, alerted() {}, changed() {} }, m.watch.DEFAULT_WATCH, () => now);
		try {
			watcher.beginObserving();
			watcher.resume();
			const live = () => (watcher as unknown as { lives: Map<string, Live> }).lives.get("w")?.lifecycle;
			watcher.observe("w", { type: "session_lifecycle", lifecycle: { state: "running", waitingOn: { children: 0, background: [] } } } as never);
			deepStrictEqual(live(), { quiet: false, at: T0, state: "running" });
			now = T0 + 5;
			watcher.observe("w", { type: "session_lifecycle", lifecycle: { state: "x" } } as never);
			deepStrictEqual(live(), { quiet: false, at: T0, state: "running" });
			watcher.lifecycle("w", quietLifecycle);
			deepStrictEqual(live(), { quiet: true, at: T0 + 5, state: "done" });
		} finally {
			watcher.stop();
			store.close();
		}
	} },
	{ name: "T18 store: a success reported on the cancel command never reopens a cancelled work; a failure still may", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-t18-guard-"));
		GUARD_TEMPS.push(dir);
		const store = new m.store.Store(dir);
		const MAIN = "/sessions/main.jsonl";
		try {
			store.createConversation("main", "main");
			store.setThread("main", MAIN);
			const make = (key: string) => {
				const { work, command } = store.createWork({ ownerConv: "main", title: key, goal: "g", cwd: "/w", sessionPath: `/sessions/${key}.jsonl`,
					requestKey: key, sourceSessionPath: MAIN, payload: { instructions: "go" } });
				store.setWorkCommandDelivery(command.id, "accepted");
				const cancel = store.addWorkCommand(work.id, { kind: "cancel", requestKey: `${key}-c`, sourceSessionPath: MAIN, payload: { reason: "stop", mode: "interrupt" } });
				store.setWorkCommandDelivery(cancel.id, "accepted");
				ok(store.closeStoppedCancel(work.id, cancel.seq));
				return { work, cancel };
			};
			const a = make("a");
			store.recordWorkUpdate(a.work.id, { sourceKey: "late", kind: "completed", commandSeq: a.cancel.seq, summary: "done", details: {} });
			strictEqual(store.getWork(a.work.id)?.status, "cancelled");
			const b = make("b");
			store.recordWorkUpdate(b.work.id, { sourceKey: "late-fail", kind: "failed", commandSeq: b.cancel.seq, summary: "failed", details: {} });
			strictEqual(store.getWork(b.work.id)?.status, "failed");
		} finally {
			store.close();
		}
	} },
	{ name: "T18 browser: a user Stop closes every owned tab with a receipt, keeps borrowed tabs, and drops browser scripts not yet started", run: async (m) => {
		const s = asideSetup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const borrowed = s.designate();
		const opened = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://owned.example/a" });
		ok(opened.ok);
		deepStrictEqual(await s.adapter.cleanup("a1", "user_stop"), { stopped: [{ id: String(opened.targetHandle) }], failed: [] });
		ok(s.fake.tabs.has("T1"), "the borrowed tab stays open");
		strictEqual([...s.fake.tabs.values()].filter((tab) => tab.title === "owned").length, 0);
		strictEqual(borrowed.state, "active");
		deepStrictEqual(await s.adapter.cleanup("a1", "user_stop"), { stopped: [], failed: [] });
		// The CLI holds the first script's line until released, so the second read is still waiting in the session queue at the Stop.
		const held = asideSetup(m);
		const target = held.designate();
		const pending: (() => void)[] = [];
		let holding = true;
		const adapter = new m.aside.AsideAdapter({ registry: held.registry, host: "local", gatewayOrigins: [GATEWAY], confirmedAccount: async () => "acct-1",
			authorize: (permission) => asidePermits(["browser.aside.read"], permission), bin: "~/.local/bin/aside", exists: () => true,
			spawn: (bin, argv) => {
				const proc = held.fake.spawn(bin, argv);
				const write = proc.write.bind(proc);
				proc.write = (text: string) => { if (holding) pending.push(() => write(text)); else write(text); };
				return proc;
			} });
		const running = adapter.invoke(held.ctx, { operation: "read", targetHandle: target.handle });
		for (let i = 0; i < 20 && pending.length === 0; i++) await new Promise((resolve) => setImmediate(resolve));
		strictEqual(pending.length, 1, "the first read was written to the CLI");
		const queued = adapter.invoke(held.ctx, { operation: "read", targetHandle: target.handle });
		for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
		deepStrictEqual(await adapter.cleanup("a1", "user_stop"), { stopped: [], failed: [] });
		holding = false;
		for (const release of pending.splice(0)) release();
		strictEqual((await running).ok, true, "a script already written to the CLI runs to its end");
		strictEqual((await queued).ok, false);
		strictEqual(held.fake.calls.filter((call) => call.body === "read").length, 1, "the queued read never reached the CLI");
	} },
	{ name: "T18 q1 wiring: after a Stop the router releases the hold right before main's next own instruct, once; a merge notice or a status request never releases it", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-t18-q1-"));
		GUARD_TEMPS.push(dir);
		const store = new m.store.Store(dir);
		const MAIN = "/sessions/main.jsonl";
		store.createConversation("main", "main");
		store.setThread("main", MAIN);
		const calls: { type: string; params: Record<string, unknown> }[] = [];
		const { work } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: "/w", sessionPath: "/sessions/w.jsonl",
			requestKey: "start", sourceSessionPath: MAIN, payload: { instructions: "go" } });
		const omo = {
			currentStatus: "ready",
			send() {},
			async command(type: string, params: Record<string, unknown> = {}) {
				calls.push({ type, params });
				if (type === "list_sessions") return { sessions: [{ sessionId: "main", sessionPath: MAIN, status: "open" }] };
				if (type === "open_session") return { sessionId: "s1", state: { isStreaming: false } };
				if (type === "get_entries") return { entries: [], leafId: null };
				if (type === "get_state") return { isStreaming: false, lifecycle: quietLifecycle };
				if (type === "interrupt") return { interrupted: false, background: { stopped: [], failed: [] } };
				if (type === "prompt") return { disposition: "started" };
				return {};
			},
		};
		const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "full-access", onPublished() {}, onUpdate() {}, onError() {} });
		const sent = async (request: Parameters<typeof store.addWorkCommand>[1]) => {
			const from = calls.length;
			const command = store.addWorkCommand(work.id, request);
			await router.dispatch(work.id);
			strictEqual(store.getWorkCommand(command.id)?.delivery, "accepted");
			return calls.slice(from).filter((call) => call.type === "resume_session" || call.type === "prompt" || call.type === "interrupt")
				.map((call) => call.type === "resume_session" ? `resume:${String(call.params.sessionId)}:${String(call.params.mode)}` : call.type);
		};
		try {
			await router.onStatus("ready");
			await router.dispatch(work.id);
			deepStrictEqual(await sent({ kind: "instruct", requestKey: "before", sourceSessionPath: MAIN, payload: { instructions: "before the stop" } }), ["prompt"]);
			// A cooperative cancel is no Stop of the session: the next instruct is sent as it is.
			deepStrictEqual(await sent({ kind: "cancel", requestKey: "soft", sourceSessionPath: MAIN, payload: { reason: "stop" } }), ["prompt"]);
			deepStrictEqual(await sent({ kind: "instruct", requestKey: "after-soft", sourceSessionPath: MAIN, payload: { instructions: "go on" } }), ["prompt"]);
			deepStrictEqual(await sent({ kind: "cancel", requestKey: "stop", sourceSessionPath: MAIN, payload: { reason: "stop", mode: "interrupt" } }), ["interrupt"]);
			deepStrictEqual(await sent({ kind: "instruct", requestKey: "merge-notice:k1", sourceSessionPath: MAIN, payload: { notice: "merge", instructions: "merged" } }), ["prompt"]);
			deepStrictEqual(await sent({ kind: "instruct", requestKey: "status", sourceSessionPath: MAIN, payload: { watcher: "status_request", instructions: "status?" } }), ["prompt"]);
			deepStrictEqual(await sent({ kind: "instruct", requestKey: "next", sourceSessionPath: MAIN, payload: { instructions: "go on" } }), ["resume:s1:release", "prompt"]);
			deepStrictEqual(await sent({ kind: "instruct", requestKey: "after", sourceSessionPath: MAIN, payload: { instructions: "and more" } }), ["prompt"]);
		} finally {
			router.stop();
			store.close();
		}
	} },
	{ name: "T18 q1 Hub: an agent's Stop stands until the owner's next message, which lifts it once; main and older messages lift nothing", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-t18-q1hub-"));
		GUARD_TEMPS.push(dir);
		const store = new m.store.Store(dir);
		const calls: { type: string; params: Record<string, unknown> }[] = [];
		const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" }, { cwd: "/w", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "en" }, () => {});
		hub.attachOmo({ currentStatus: "ready", send() {}, async command(type: string, params: Record<string, unknown> = {}) {
			calls.push({ type, params });
			return type === "list_sessions" ? { sessions: [] } : {};
		} } as never);
		const own = hub as unknown as { ownerStopStands(conv: string): boolean; liftOwnerStop(conv: string, session: string, reference: number): Promise<void>;
			ownerStop(conv: string): unknown };
		const resumes = () => calls.filter((call) => call.type === "resume_session").map((call) => [call.params.sessionId, call.params.mode]);
		try {
			await hub.onOmoStatus("ready");
			store.createConversation("cb", "B", "agent-b");
			const before = store.appendEvent("cb", "message.user", { text: "hello" }).seq;
			strictEqual(own.ownerStop("cb"), null);
			strictEqual(own.ownerStopStands("cb"), false);
			// A marker without a readable revision names no owner message (revision 0).
			store.createConversation("cx", "X", "agent-x");
			const bad = store.appendEvent("cx", "agent.owner_stop", {}).seq;
			deepStrictEqual(own.ownerStop("cx"), { seq: bad, revision: 0, lifted: false });
			const text = store.appendEvent("cx", "agent.owner_stop", { owner_input_revision: "7" }).seq;
			deepStrictEqual(own.ownerStop("cx"), { seq: text, revision: 0, lifted: false });
			await hub.interrupt("cb");
			strictEqual(own.ownerStopStands("cb"), true);
			deepStrictEqual(own.ownerStop("cb"), { seq: store.lastSeq("cb", "agent.owner_stop"), revision: before, lifted: false });
			// The Stop is durable: a gateway restarted on the same Store still holds the agent's queued inputs.
			const reopened = new m.store.Store(dir);
			const restarted = new m.hub.Hub(reopened, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
				{ cwd: "/w", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "en" }, () => {});
			strictEqual((restarted as unknown as { ownerStopStands(conv: string): boolean }).ownerStopStands("cb"), true);
			reopened.close();
			await own.liftOwnerStop("cb", "s1", before);
			deepStrictEqual(resumes(), []);
			const next = store.appendEvent("cb", "message.user", { text: "go on" }).seq;
			strictEqual(own.ownerStopStands("cb"), false);
			await own.liftOwnerStop("cb", "s1", next);
			await own.liftOwnerStop("cb", "s1", next);
			deepStrictEqual(resumes(), [["s1", "release"]]);
			strictEqual((own.ownerStop("cb") as { lifted: boolean }).lifted, true);
			await hub.interrupt("cb");
			strictEqual(own.ownerStopStands("cb"), true);
			const again = store.appendEvent("cb", "message.user", { text: "again" }).seq;
			await own.liftOwnerStop("cb", "s1", again);
			deepStrictEqual(resumes(), [["s1", "release"], ["s1", "release"]]);
			store.createConversation("cm", "main");
			await hub.interrupt("cm");
			strictEqual(own.ownerStopStands("cm"), false);
		} finally {
			await hub.onOmoStatus("disconnected");
			store.close();
		}
	} },
	{ name: "T18 F-D1 wiring: the router's state read carries the owned-execution evidence, so a lost cancel over a paused session with a live shell stays open", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-t18-d1-"));
		GUARD_TEMPS.push(dir);
		const store = new m.store.Store(dir);
		const MAIN = "/sessions/main.jsonl";
		store.createConversation("main", "main");
		store.setThread("main", MAIN);
		const paused = (activeCount: number) => ({ state: "paused", waitingOn: { children: 0, background: [{ source: "terminal-sessions", activeCount }], human: [] } });
		let lifecycle: unknown = paused(1);
		const omo = {
			currentStatus: "ready",
			send() {},
			async command(type: string, params: Record<string, unknown> = {}) {
				if (type === "list_sessions") return { sessions: [] };
				if (type === "open_session") return { sessionId: String(params.sessionPath), state: { isStreaming: false, pendingQuestions: [], sessionId: `durable:${String(params.sessionPath)}` } };
				if (type === "get_entries") return { entries: [] };
				if (type === "get_state") return { isStreaming: false, lifecycle };
				if (type === "prompt") return { disposition: "started" };
				return {};
			},
		};
		const router = new m.work.WorkRouter(store, omo as never, { sessionDir: dir, permissionPreset: "read-only", onPublished() {}, onError() {}, children: () => 0,
			audit: { append() {} } });
		const { work } = store.createWork({ ownerConv: "main", title: "t", goal: "g", cwd: dir, sessionPath: join(dir, "w.jsonl"), requestKey: "start",
			sourceSessionPath: MAIN, payload: { instructions: "go" } });
		const own = router as unknown as { reconciliations: Map<string, Promise<void>>; flights: Map<string, Promise<void>> };
		const drain = async () => {
			for (let round = 0; round < 4; round++) {
				await own.reconciliations.get(work.id)?.catch(() => undefined);
				await new Promise((resolve) => setImmediate(resolve));
				await own.flights.get(work.id)?.catch(() => undefined);
			}
		};
		try {
			await router.onStatus("ready");
			await router.dispatch(work.id);
			await drain();
			strictEqual(store["listWorkCommands"](work.id)[0]?.delivery, "accepted");
			const cancel = store.addWorkCommand(work.id, { kind: "cancel", requestKey: "stop", sourceSessionPath: MAIN, payload: { mode: "interrupt" } });
			store.setWorkCommandDelivery(cancel.id, "sending");
			store.setWorkCommandDelivery(cancel.id, "unknown");
			const db = Reflect.get(store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
			db.query("UPDATE work_commands SET created_at = ? WHERE work_id = ?").run(new Date(Date.now() - 60_000).toISOString(), work.id);
			const settle = () => router.onEvent({ sessionId: join(dir, "w.jsonl"), type: "agent_settled", reason: "stop" } as Parameters<typeof router.onEvent>[0]);
			settle();
			await drain();
			strictEqual(store.getWork(work.id)?.status === "cancelled", false);
			lifecycle = paused(0);
			settle();
			await drain();
			deepStrictEqual([store.getWork(work.id)?.status, store.getWork(work.id)?.statusReason], ["cancelled", "reconcile_cancel_unreachable"]);
		} finally {
			router.stop();
			store.close();
		}
	} },
	{ name: "T18 F-STRAND: the inputs a session Stop names as cancelled are settled as handled, exactly those and once; others stay in the turn", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-t18-strand-"));
		GUARD_TEMPS.push(dir);
		const store = new m.store.Store(dir);
		const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" }, { cwd: "/w", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "en" }, () => {});
		const stopAnswer = { interrupted: true, turnId: "1", background: { stopped: [], failed: [] }, cancelledInputs: ["cancelled-2"] };
		hub.attachOmo({ currentStatus: "ready", send() {}, async command(type: string) {
			return type === "list_sessions" ? { sessions: [] } : type === "interrupt" ? stopAnswer : {};
		} } as never);
		const own = hub as unknown as { settleCancelledInputs(conv: string, answer: unknown): void; stopSession(conv: string, session: string, scope: string): Promise<void> };
		try {
			await hub.onOmoStatus("ready");
			store.createConversation("cb", "B", "agent-b");
			const steer = store.appendEvent("cb", "main.input", { origin: "user", input_ref: { message_seq: 1 }, input_id: "cancelled-1" }).seq;
			const kept = store.appendEvent("cb", "main.input", { origin: "user", input_ref: { message_seq: 2 }, input_id: "kept-1" }).seq;
			const turnSeqs = () => (store.mainTurn("cb")?.inputs ?? []).map((input) => input.seq);
			const handled = () => store.eventsAfter("cb", 0, -1).filter((e) => e.type === "main.input.handled").map((e) => e.data);
			own.settleCancelledInputs("cb", { interrupted: true });
			own.settleCancelledInputs("cb", { cancelledInputs: "cancelled-1" });
			deepStrictEqual(turnSeqs(), [steer, kept]);
			own.settleCancelledInputs("cb", { cancelledInputs: ["cancelled-1", 7] });
			deepStrictEqual(turnSeqs(), [kept]);
			deepStrictEqual(handled(), [{ input_seq: steer, reason: "cancelled_by_stop" }]);
			own.settleCancelledInputs("cb", { cancelledInputs: ["cancelled-1"] });
			deepStrictEqual(handled().length, 1);
			// Wiring: the owner's Stop of the agent settles the inputs its answer names.
			const second = store.appendEvent("cb", "main.input", { origin: "user", input_ref: { message_seq: 3 }, input_id: "cancelled-2" }).seq;
			await own.stopSession("cb", "s1", "owner");
			deepStrictEqual(turnSeqs(), [kept]);
			deepStrictEqual(handled().at(-1), { input_seq: second, reason: "cancelled_by_stop" });
		} finally {
			await hub.onOmoStatus("disconnected");
			store.close();
		}
	} },
	{ name: "T18 F-D1: a lost cancel closes from an idle read only when that read shows every owned execution ended; other rows keep their rules", run: ({ classifier: { classify } }) => {
		const read = (quiet: boolean | null) => ({ kind: "readable" as const, waiting: false, quiet, isStreaming: false, stateReadAt: iso(T0 + 60_000) });
		const evidence = (kind: "cancel" | "instruct", quiet: boolean | null, delivery: "unknown" | "accepted" = "unknown") => ({
			status: "running" as const, omoReady: true, evaluatedAfterDispatch: true, session: read(quiet), lifecycle: null, children: 0, openDecisions: 0,
			inFlight: false, blockedBy: null, latest: { id: "c", seq: 2, kind, delivery, error: null, createdAt: iso(T0), acceptedAt: delivery === "accepted" ? iso(T0 + 1000) : null,
				admissionFailed: false, inSession: true, reported: false } });
		deepStrictEqual(classify(evidence("cancel", false)), { kind: "keep", why: "owned_running" });
		strictEqual(classify(evidence("cancel", true)).kind, "close");
		strictEqual((classify(evidence("cancel", true)) as { reason?: string }).reason, "reconcile_cancel_unreachable");
		strictEqual(classify(evidence("cancel", null)).kind, "keep");
		const refused = { ...evidence("cancel", null), session: { kind: "refused" as const, retryable: false, error: "session_file_corrupt" } };
		strictEqual(classify(refused).kind, "close");
		const closedSession = { ...evidence("cancel", null), session: { kind: "unread" as const }, lifecycle: { kind: "closed" as const, reason: "process_exit", at: iso(T0 + 60_000) } };
		strictEqual(classify(closedSession).kind, "close");
		// Bug 475: an accepted instruct over a paused session with live work still asks main (A2), whatever the owned state.
		strictEqual(classify(evidence("instruct", false, "accepted")).kind, "confirm");
	} },
	...LIFECYCLE_GUARDS,
];

export const ENGINE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "T18 engine: owned-execution sources answer per session; a source's failure or throw is a failed receipt, never a success", run: async (m) => {
		const e = await m.engine();
		const calls: string[] = [];
		const offA = e.ownedExecution.register("t18-a", "terminal", async () => { calls.push("a-terminal"); return { stopped: [{ id: "bash_1" }], failed: [] }; });
		const offB = e.ownedExecution.register("t18-b", "terminal", async () => { calls.push("b-terminal"); return { stopped: [{ id: "bash_9" }], failed: [] }; });
		const offEval = e.ownedExecution.register("t18-a", "eval", async () => { calls.push("a-eval"); return { stopped: [], failed: [{ id: "cell", reason: "blocked" }] }; });
		const offTask = e.ownedExecution.register("t18-a", "task", async () => { calls.push("a-task"); throw new Error("host gone"); });
		try {
			deepStrictEqual(await e.ownedExecution.stop("t18-a"), {
				stopped: [{ kind: "terminal", id: "bash_1" }],
				failed: [{ kind: "eval", id: "cell", reason: "blocked" }, { kind: "task", id: "task", reason: "host gone" }],
			});
			deepStrictEqual(calls, ["a-terminal", "a-eval", "a-task"], "another session's source is never asked");
			offEval();
			deepStrictEqual((await e.ownedExecution.stop("t18-a")).failed, [{ kind: "task", id: "task", reason: "host gone" }], "one source leaving keeps the others");
			offTask();
			offA();
			// A source registered again after the session's sources were all gone survives a repeated unregister of an old one.
			const offAgain = e.ownedExecution.register("t18-a", "eval", async () => ({ stopped: [{ id: "cell-2" }], failed: [] }));
			offA();
			offEval();
			deepStrictEqual(await e.ownedExecution.stop("t18-a"), { stopped: [{ kind: "eval", id: "cell-2" }], failed: [] });
			offAgain();
			deepStrictEqual(await e.ownedExecution.stop("t18-a"), { stopped: [], failed: [] });
			deepStrictEqual(await e.ownedExecution.stop("t18-b"), { stopped: [{ kind: "terminal", id: "bash_9" }], failed: [] });
		} finally {
			offB();
		}
	} },
	{ name: "T18 engine: stopAll stops the jobs of every turn once, with a receipt each", run: async (m) => {
		const e = await m.engine();
		const jobs = new e.RunBackgroundJobs();
		const stopped: string[] = [];
		const job = (id: string, fail = false) => ({ kind: "bash", id, async stop(turnId: string) { stopped.push(`${turnId}:${id}`); if (fail) throw new Error("still running"); } });
		jobs.register("1", job("a"));
		jobs.register("2", job("b", true));
		const release = jobs.register("2", job("c"));
		release();
		deepStrictEqual(await jobs.stopAll(), { stopped: [{ kind: "bash", id: "a" }], failed: [{ kind: "bash", id: "b", reason: "still running" }] });
		deepStrictEqual(stopped, ["1:a", "2:b"]);
		deepStrictEqual(await jobs.stopAll(), { stopped: [], failed: [] });
	} },
	{ name: "T18 engine: interrupt background session stops the turn first, then every owned execution, also when no turn runs", run: async (m) => {
		const e = await m.engine();
		const order: string[] = [];
		const receipt = { stopped: [{ kind: "eval", id: "c" }], failed: [] };
		const session = (streaming: boolean) => ({
			isStreaming: streaming, retryAttempt: 0, externalAdmission: { turnEpoch: 7 },
			holdForUserStop() { order.push("hold"); return [{ clientMessageId: "queued-1" }, { text: "no client id" }]; },
			async stopOwnedExecution(idle: boolean) { order.push(`owned:${idle}`); return receipt; },
			async stopRunBackgroundJobs(turnId: string) { order.push(`turn:${turnId}`); return { stopped: [], failed: [] }; },
		});
		const stop = async () => { order.push("stop"); };
		deepStrictEqual(await e.interruptRunningTurn(session(false), undefined, stop, "session"), { interrupted: false, background: receipt, cancelledInputs: ["queued-1"] });
		deepStrictEqual(order.splice(0), ["hold", "owned:true"]);
		deepStrictEqual(await e.interruptRunningTurn(session(false), undefined, stop, "stop"), { interrupted: false, background: { stopped: [], failed: [] } });
		deepStrictEqual(await e.interruptRunningTurn(session(false), undefined, stop, undefined), { interrupted: false });
		deepStrictEqual(await e.interruptRunningTurn(session(false), "7", stop, "session"), { interrupted: false, background: { stopped: [], failed: [] }, cancelledInputs: ["queued-1"] });
		deepStrictEqual(order.splice(0), ["hold"]);
		deepStrictEqual(await e.interruptRunningTurn(session(true), undefined, stop, "session"), { interrupted: true, turnId: "7", background: receipt, cancelledInputs: ["queued-1"] });
		// Attempt 3 (verifier F-WORKWAKE/F-STEER): the hold and the cancel of queued inputs come before the turn stops.
		deepStrictEqual(order.splice(0), ["hold", "stop", "owned:false"]);
		deepStrictEqual(await e.interruptRunningTurn(session(true), undefined, stop, "stop"), { interrupted: true, turnId: "7", background: { stopped: [], failed: [] } });
		deepStrictEqual(order.splice(0), ["stop", "turn:7"]);
		deepStrictEqual(await e.interruptRunningTurn(session(true), "6", stop, "session"), { interrupted: false, turnId: "7", background: { stopped: [], failed: [] } });
		deepStrictEqual(order.splice(0), []);
		strictEqual(e.validatePauseCommand({ type: "interrupt", background: "session" }), undefined);
		strictEqual(e.validatePauseCommand({ type: "interrupt", background: "stop" }), undefined);
		ok(e.validatePauseCommand({ type: "interrupt", background: "all" }));
	} },
	{ name: "T18 q1 engine: a held registered agent refuses input that is not the interactive user's; nothing else is refused", run: async (m) => {
		const e = await m.engine();
		const session = (governed: boolean, held: boolean) => ({ hasExternalPermissionAuthority: () => governed, automaticInputHoldLive: () => held });
		ok(e.stoppedAgentInputRefusal(session(true, true), {}, false)?.startsWith("agent_session_stopped"));
		strictEqual(e.stoppedAgentInputRefusal(session(true, true), {}, true), undefined);
		strictEqual(e.stoppedAgentInputRefusal(session(true, true), { expectedTurnId: "3" }, false), undefined);
		strictEqual(e.stoppedAgentInputRefusal(session(false, true), {}, false), undefined);
		strictEqual(e.stoppedAgentInputRefusal(session(true, false), {}, false), undefined);
	} },
];
