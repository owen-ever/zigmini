import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoStatus } from "../../src/omo/client.ts";
import type * as StoreModule from "../../src/store.ts";
import type * as WorkModule from "../../src/work.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 704 guard tests: after an update's handoff the gateway opens the works that were going on (and no finished, cancelled or stopped
// one), and a work the overlap deadline cut gets exactly one instruction, also across a gateway restart.

export interface Modules { readonly store: typeof StoreModule; readonly work: typeof WorkModule }

const MAIN = "/sessions/main.jsonl";

class FakeOmo {
	currentStatus: OmoStatus = "ready";
	readonly calls: { type: string; params: Record<string, unknown> }[] = [];
	readonly refused = new Set<string>();
	listsTasks = false;
	streaming = true;
	openGate: Promise<void> | null = null;
	private serial = 0;
	async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		this.calls.push({ type, params });
		if (type === "list_sessions") return { sessions: [] } as T;
		if (type === "get_entries") return { entries: [], leafId: null } as T;
		if (type === "get_state") return { sessionId: `durable-${String(params.sessionId)}`, isStreaming: this.streaming, steering: [], followUp: [], ordered: [] } as T;
		if (type === "prompt") return { disposition: "started" } as T;
		if (type === "extension_request" && this.listsTasks) return { tasks: [] } as T;
		if (type === "open_session") {
			await this.openGate;
			if (this.refused.has(String(params.sessionPath))) throw new Error("open_refused");
			const sessionId = `rpc-${++this.serial}`;
			return { sessionId, state: { sessionId: `durable-${sessionId}`, isStreaming: false, pendingQuestions: [] } } as T;
		}
		return {} as T;
	}
	send(): void {}
	opened(): string[] {
		return this.calls.filter((call) => call.type === "open_session").map((call) => String(call.params.sessionPath));
	}
	prompts(): string[] {
		return this.calls.filter((call) => call.type === "prompt").map((call) => String(call.params.message));
	}
}

/** Lets resolved promises and scheduled dispatches run; no wall-clock wait. */
async function flush(): Promise<void> {
	for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve));
}

async function rig(m: Modules, run: (r: ReturnType<typeof build>) => Promise<void>): Promise<void> {
	const r = build(m);
	try {
		await run(r);
	} finally {
		r.done();
	}
}

function build(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-update-parked-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN);
	const omo = new FakeOmo();
	const errors: string[] = [];
	const unbound: string[] = [];
	const updates: string[] = [];
	const routers: InstanceType<typeof WorkModule.WorkRouter>[] = [];
	/** A gateway process on the same store; the previous one is stopped first. */
	const start = async (options: Partial<WorkModule.WorkRouterOptions> = {}) => {
		routers.at(-1)?.stop();
		const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "read-only",
			onPublished: () => {}, onError: (error: unknown) => errors.push(String(error)), onUnbound: (_owner: unknown, reason: string) => unbound.push(reason),
			onUpdate: (item: { title: string; status: string }) => updates.push(`${item.title} ${item.status}`), ...options } as never);
		routers.push(router);
		return router;
	};
	const work = (name: string) => store.createWork({ ownerConv: "main", title: name, goal: name, cwd: "/work", sessionPath: `/sessions/${name}.jsonl`,
		requestKey: JSON.stringify([MAIN, name]), sourceSessionPath: MAIN, payload: { instructions: name } }).work;
	/** A work whose start command was taken by its session, now in a turn. */
	const running = (name: string) => {
		const item = work(name);
		store.setWorkCommandDelivery(store.workCommandsAfter(item.id, 0)[0]!.id, "accepted", { disposition: "guard" });
		store.observeWork(item.id, "running", "agent_start");
		return item;
	};
	const report = (id: string, kind: "completed" | "waiting" | "cancelled", commandSeq = 1) =>
		store.recordWorkUpdate(id, { sourceKey: `guard:${crypto.randomUUID()}`, kind, commandSeq, summary: kind, details: {} });
	const cancel = (id: string, mode: "cooperative" | "interrupt") => {
		const command = store.addWorkCommand(id, { kind: "cancel", requestKey: `cancel:${id}`, sourceSessionPath: MAIN, payload: { reason: "guard", mode } });
		store.setWorkCommandDelivery(command.id, "accepted", { disposition: "guard" });
		return command;
	};
	const cuts = (id: string) => store.workCommandsAfter(id, 0).filter((command) => (command.payload as { watcher?: string }).watcher === "update_cut");
	const done = () => {
		for (const router of routers) router.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { store, omo, errors, unbound, updates, start, work, running, report, cancel, cuts, done };
}
type Rig = ReturnType<typeof build>;

/** Starts a work through the router, so it is bound to a session of the old generation and in a turn. */
async function bound(r: Rig, router: Awaited<ReturnType<Rig["start"]>>, name: string): Promise<{ id: string; sessionId: string }> {
	const item = r.work(name);
	await router.dispatch(item.id);
	const sessionId = String(r.omo.calls.filter((call) => call.type === "prompt").at(-1)!.params.sessionId);
	router.onEvent({ type: "agent_start", sessionId });
	strictEqual(r.store.getWork(item.id)?.status, "running");
	return { id: item.id, sessionId };
}
const cutEvent = (sessionId: string, reason: string) => ({ type: "session_closed", sessionId, reason, cutByUpdate: true });

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "704 works that were going on open after a release; completed, cancelled, stopped and asking works do not",
		run: (m) => rig(m, async (r) => {
			const router = await r.start();
			await router.onStatus("ready");
			r.running("running");
			r.report(r.running("waiting").id, "waiting");
			r.report(r.running("completed").id, "completed");
			const cancelled = r.running("cancelled");
			r.report(cancelled.id, "cancelled", r.cancel(cancelled.id, "cooperative").seq);
			r.cancel(r.running("stopped").id, "interrupt");
			r.cancel(r.running("cancelling").id, "cooperative");
			r.store.observeWork(r.running("idle").id, "unknown", "runtime_not_running");
			await router.reopenReleased(new Set());
			deepStrictEqual(r.omo.opened().sort(), ["/sessions/running.jsonl", "/sessions/waiting.jsonl"]);
			// Bound now: a second release of the same drain opens nothing again.
			await router.reopenReleased(new Set());
			strictEqual(r.omo.opened().length, 2);
			deepStrictEqual(r.errors, []);
		}),
	},
	{
		name: "883 an ended work that the deadline cuts while it answers the user goes on with that answer, and one that has answered does not",
		run: (m) => rig(m, async (r) => {
			const router = await r.start();
			await router.onStatus("ready");
			const cut = async (name: string, answered: boolean) => {
				const { id, sessionId } = await bound(r, router, name);
				r.report(id, "completed");
				const command = r.store.addWorkCommand(id, { kind: "instruct", requestKey: `user:${name}`, sourceSessionPath: MAIN, payload: { instructions: "What came out?", author: "user", ended: "completed" } });
				r.store.setWorkCommandDelivery(command.id, "accepted", { disposition: "guard" });
				// The note that the last turn is over and the session held.
				if (answered) r.store.recordWorkUpdate(id, { sourceKey: `ended-hold:${command.seq}`, kind: "observation", commandSeq: null, summary: "held", details: {} });
				router.onEvent(cutEvent(sessionId, "host_shutdown"));
				return r.cuts(id).map(({ payload }) => (payload as { ended?: string }).ended);
			};
			deepStrictEqual([await cut("answering", false), await cut("answered", true)], [["completed"], []]);
			await flush();
		}),
	},
	{
		name: "754 a work that is quiet because its engine hands it over opens after the release, and the next engine shows whether it stopped",
		run: (m) => rig(m, async (r) => {
			let old = "";
			const router = await r.start({ moving: (sessionId) => sessionId === old });
			await router.onStatus("ready");
			const { id, sessionId } = await bound(r, router, "step");
			old = sessionId;
			r.omo.streaming = false;
			// The turn ended for the move; the engine closes the session only a moment later, and the gateway reads its state in between.
			router.onEvent({ type: "agent_settled", sessionId });
			await flush();
			strictEqual(r.store.getWork(id)?.status, "running");
			router.onEvent({ type: "session_closed", sessionId, reason: "handoff_parked" });
			await router.reopenReleased(new Set());
			deepStrictEqual(r.omo.opened(), ["/sessions/step.jsonl", "/sessions/step.jsonl"]);
			await flush();
			strictEqual(r.store.getWork(id)?.statusReason, "runtime_not_running");
			deepStrictEqual(r.errors, []);
		}),
	},
	{
		name: "704 a work main instructed again after a Stop counts as going on, and a gateway notice after a cancel does not",
		run: (m) => rig(m, async (r) => {
			const router = await r.start();
			await router.onStatus("ready");
			for (const [name, payload] of [["again", { instructions: "go on" }], ["noticed", { instructions: "merge", notice: "merge" }]] as const) {
				const item = r.running(name);
				r.cancel(item.id, "interrupt");
				const command = r.store.addWorkCommand(item.id, { kind: "instruct", requestKey: `next:${item.id}`, sourceSessionPath: MAIN, payload });
				r.store.setWorkCommandDelivery(command.id, "accepted", { disposition: "guard" });
			}
			await router.reopenReleased(new Set());
			deepStrictEqual(r.omo.opened(), ["/sessions/again.jsonl"]);
		}),
	},
	{
		name: "704 an instruction refused while the old engine still held the work goes out once after the release",
		run: async (m) => {
			// The engine's task list is another reason to send; an engine that refuses the list must not leave the instruction behind.
			for (const listsTasks of [true, false]) await rig(m, async (r) => {
				r.omo.listsTasks = listsTasks;
				const router = await r.start();
				const item = r.running("held");
				r.omo.refused.add(item.sessionPath);
				await router.onStatus("ready");
				const next = r.store.addWorkCommand(item.id, { kind: "instruct", requestKey: "next", sourceSessionPath: MAIN, payload: { instructions: "go on" } });
				await router.dispatch(item.id);
				await flush(); // every attempt that was refused has ended, so only the release can send it
				strictEqual(r.store.getWorkCommand(next.id)?.delivery, "pending");
				strictEqual(r.omo.prompts().length, 0);
				r.omo.refused.clear();
				await router.reopenReleased(new Set());
				await flush();
				strictEqual(r.store.getWorkCommand(next.id)?.delivery, "accepted", `listsTasks=${listsTasks}`);
				strictEqual(r.omo.prompts().length, 1);
			});
		},
	},
	{
		name: "704 the works count as open again only after each was asked for its session, and not after the connection is lost",
		run: (m) => rig(m, async (r) => {
			const router = await r.start();
			r.running("one");
			r.running("two");
			const gate = Promise.withResolvers<void>();
			r.omo.openGate = gate.promise;
			strictEqual(router.attached, false);
			const ready = router.onStatus("ready");
			await flush();
			strictEqual(r.omo.opened().length, 1);
			strictEqual(router.attached, false);
			gate.resolve();
			await ready;
			strictEqual(r.omo.opened().length, 2);
			strictEqual(router.attached, true);
			r.omo.currentStatus = "disconnected";
			await router.onStatus("disconnected");
			strictEqual(router.attached, false);
		}),
	},
	{
		name: "704 a work that cannot be opened is logged and does not hold back the others, nor the works a decision waits on",
		run: (m) => rig(m, async (r) => {
			const router = await r.start();
			await router.onStatus("ready");
			const asking = r.work("asking");
			r.store.setWorkCommandDelivery(r.store.workCommandsAfter(asking.id, 0)[0]!.id, "accepted", { disposition: "guard" });
			const [first] = ["first", "second", "third"].map((name) => r.running(name));
			r.omo.refused.add("/sessions/first.jsonl");
			await router.reopenReleased(new Set([asking.id]));
			deepStrictEqual(r.omo.opened().sort(), ["asking", "first", "second", "third"].map((name) => `/sessions/${name}.jsonl`));
			ok(r.errors.some((line) => line.includes(first!.id) && line.includes("open_refused")), JSON.stringify(r.errors));
		}),
	},
	{
		name: "704 a work the deadline cut gets one stored instruction, delivered once on the new engine, whatever closes after it",
		run: (m) => rig(m, async (r) => {
			let router = await r.start();
			await router.onStatus("ready");
			const { id, sessionId } = await bound(r, router, "cut");
			const before = r.omo.prompts().length;
			r.updates.length = 0;
			strictEqual(router.onEvent(cutEvent(sessionId, "host_shutdown")), true);
			deepStrictEqual([r.cuts(id).length, r.unbound, r.updates], [1, ["parked"], ["cut submitted"]]);
			strictEqual(router.onEvent(cutEvent(sessionId, "generation_ended")), false);
			await flush();
			const sent = r.omo.prompts().slice(before);
			strictEqual(sent.length, 1);
			ok(sent[0]!.includes("Do not repeat finished steps") && sent[0]!.includes('"command_seq":2'));
			strictEqual(r.store.getWork(id)?.status, "submitted");
			router = await r.start();
			await router.onStatus("ready");
			await flush();
			strictEqual(r.cuts(id).length, 1);
			strictEqual(r.omo.prompts().length, before + 1);
		}),
	},
	{
		name: "704 a gateway restart before the cut instruction left delivers the stored one once",
		run: (m) => rig(m, async (r) => {
			let router = await r.start();
			await router.onStatus("ready");
			const { id, sessionId } = await bound(r, router, "cut");
			const before = r.omo.prompts().length;
			const gate = Promise.withResolvers<void>();
			r.omo.openGate = gate.promise;
			router.onEvent(cutEvent(sessionId, "generation_ended"));
			await flush();
			strictEqual(r.omo.prompts().length, before);
			router = await r.start();
			r.omo.openGate = null;
			gate.resolve();
			await router.onStatus("ready");
			await flush();
			strictEqual(r.cuts(id).length, 1);
			strictEqual(r.cuts(id)[0]!.delivery, "accepted");
			strictEqual(r.omo.prompts().length, before + 1);
		}),
	},
	{
		name: "704 a cancelled or finished work is not told to go on when the deadline ends its session, and a plain close is still a loss",
		run: (m) => rig(m, async (r) => {
			const router = await r.start();
			await router.onStatus("ready");
			const cancelled = await bound(r, router, "cancelled");
			r.cancel(cancelled.id, "interrupt");
			router.onEvent(cutEvent(cancelled.sessionId, "host_shutdown"));
			const finished = await bound(r, router, "finished");
			r.report(finished.id, "completed");
			router.onEvent(cutEvent(finished.sessionId, "host_shutdown"));
			const lost = await bound(r, router, "lost");
			router.onEvent({ type: "session_closed", sessionId: lost.sessionId, reason: "host_shutdown" });
			for (const [name, event] of [["parked", { type: "session_parked", reason: "idle" }], ["handed", { type: "session_closed", reason: "handoff_parked" }]] as const) {
				const item = await bound(r, router, name);
				router.onEvent({ ...event, sessionId: item.sessionId });
				strictEqual(r.store.getWork(item.id)?.status, "running");
			}
			deepStrictEqual(r.unbound, ["closed", "closed", "closed", "parked", "parked"]);
			for (const item of [cancelled, finished, lost]) deepStrictEqual(r.cuts(item.id), []);
			strictEqual(r.store.getWork(finished.id)?.status, "completed");
			strictEqual(r.store.getWork(lost.id)?.statusReason, "session_closed");
			await flush();
		}),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work.ts", anchor: "\tprivate goesOn(workId: string): boolean {" },
	{ file: "src/work.ts", anchor: "\tasync reopenReleased(waiting: ReadonlySet<string>): Promise<void> {" },
	{ file: "src/work.ts", anchor: "\t\t} else if (state.isStreaming === false && !moving) {", lines: 1 },
	{ file: "src/work.ts", anchor: "\t\t\tthis.attached = false;", lines: 1 },
	{ file: "src/work.ts", anchor: "\t\tthis.attached = true;", lines: 1 },
	{ file: "src/work.ts", anchor: "\tprivate continueCut(workId: string): void {" },
	{ file: "src/work.ts", anchor: "\t\t\tconst cut = event.cutByUpdate === true && this.goesOn(workId);", lines: 3 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")) as Modules["store"],
	work: await import(join(src, "work.ts")) as Modules["work"],
});
