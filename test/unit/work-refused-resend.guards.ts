import { deepStrictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { WorkCommand, WorkItem } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 720, the work's side, with the rest of bug 714: a command to a work that the engine refused without taking it goes again by itself,
// once, in its place, and main hears of a command that will not reach the work. Store, Hub, WorkRouter, DecisionService and the merge
// queue are real; only the engine's far side is not. The modules come in as parameters so a mutation run can hand over a mutated copy.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly hub: typeof import("../../src/hub.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly watch: typeof import("../../src/work-watch.ts");
}

export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), hub: await import(join(src, "hub.ts")), work: await import(join(src, "work.ts")),
	decisions: await import(join(src, "decisions.ts")), approvals: await import(join(src, "approvals.ts")),
	client: await import(join(src, "omo/client.ts")), watch: await import(join(src, "work-watch.ts")),
});

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work.ts", anchor: "function userStop(command: WorkCommand)" },
	{ file: "src/work.ts", anchor: "function notTaken(error: unknown, before: string | null)" },
	{ file: "src/work.ts", anchor: "const held = this.bindings.get(workId)?.hold !== undefined;", lines: 3 },
	{ file: "src/work.ts", anchor: "const again = !interrupt && notTaken(error, command.error)", lines: 4 },
	{ file: "src/work.ts", anchor: "private endWaiting(stop: WorkCommand)" },
	{ file: "src/work.ts", anchor: "private holdCommands(workId: string" },
	{ file: "src/work.ts", anchor: "private releaseCommands(workId: string" },
	{ file: "src/work.ts", anchor: "private tellRefused(command: WorkCommand)" },
	{ file: "src/work.ts", anchor: 'if (event.type === "compaction_end" && binding.hold', lines: 1 },
	{ file: "src/work.ts", anchor: "this.alertMain(workId, id, latest.seq, summary", lines: 1 },
	{ file: "src/work.ts", anchor: "private alertMain(workId: string" },
	{ file: "src/store.ts", anchor: 'sending: ["pending", "accepted", "rejected", "unknown"]', lines: 1 },
	{ file: "src/work-watch.ts", anchor: 'const refused = command.delivery === "pending" ? commands.find(', lines: 6 },
];

const MAIN = "/sessions/main.jsonl";
/** How long an event may take that should come. A resend that asks the engine for its state every second fits in. */
const LIMIT_MS = 3_000;

/** The refusals of engine 5.1.188, written out: `error` and `errorCode` of its answer (sources: .omo/evidence/owner-bugs-8e12c85f/720). */
interface Refusal { readonly error: string; readonly code?: string }
const COMPACTING: Refusal = { error: "Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry." };
const HANDED_OVER: Refusal = { error: "The host handed this session off before the prompt's preflight finished. Nothing was recorded; send it again.", code: "handoff_preflight_expired" };
const UNKNOWN_SESSION: Refusal = { error: "unknown_session" };
const COMPACTION_FAILED: Refusal = { error: "Context remains above the compaction threshold because compaction did not complete. Retry the prompt to run compaction again, or start a new session." };

interface Sent { readonly id: string; readonly session: string; readonly taken: boolean }

/** Sessions by path, and what each does with a prompt. `compacting` refuses and shows itself in get_state, as the engine does. */
class Engine {
	readonly currentStatus = "ready";
	readonly protocolInfo = {};
	readonly sent: Sent[] = [];
	/** The update ids main's session was woken with. */
	readonly told: string[] = [];
	readonly sessions = new Map<string, { sessionId: string; sessionPath: string; status: string; role?: string; conv?: string; workId?: string }>([
		["main", { sessionId: "main", sessionPath: MAIN, status: "open", role: "main", conv: "main" }]]);
	readonly compacting = new Set<string>();
	/** What one prompt of a session is answered with instead of being taken; each entry answers one prompt. */
	readonly answers = new Map<string, Error[]>();
	/** Holds the answer to a session's next prompt until it is released. */
	readonly gates = new Map<string, Promise<void>>();
	/** What the next call of a command other than a prompt fails with; each entry fails one call. */
	readonly failing = new Map<string, Error[]>();
	/** Every command the engine was asked, by type, with the session it was for; an open names the session's path. */
	readonly asked: { readonly type: string; readonly session: string }[] = [];
	/** Holds the answer to the next state read. The answer is the state at the time of the question. */
	lookGate: Promise<void> | null = null;
	private serial = 0;
	private readonly waiting: { met: () => boolean; done: (met: boolean) => void }[] = [];

	constructor(private readonly m: Modules) {}

	get CommandError() { return this.m.client.OmoCommandError; }

	refusal({ error, code }: Refusal): Error { return new this.m.client.OmoCommandError("prompt", error, undefined, code); }
	send(): void {}
	command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
		return this.answer(type, params).finally(() => this.changed()) as Promise<T>;
	}

	/** Whether `met` became true; asked after each command the engine answered and each `changed`. */
	when(met: () => boolean): Promise<boolean> {
		if (met()) return Promise.resolve(true);
		return new Promise((resolve) => {
			const waiter = { met, done: (value: boolean) => { clearTimeout(timer); this.waiting.splice(this.waiting.indexOf(waiter), 1); resolve(value); } };
			const timer = setTimeout(() => waiter.done(met()), LIMIT_MS);
			this.waiting.push(waiter);
		});
	}
	changed(): void { for (const waiter of [...this.waiting]) if (waiter.met()) waiter.done(true); }

	private async answer(type: string, params: Record<string, unknown>): Promise<unknown> {
		const sessionId = String(params.sessionId);
		const session = this.sessions.get(sessionId);
		this.asked.push({ type, session: String(params.sessionId ?? params.sessionPath) });
		const failure = this.failing.get(type)?.shift();
		if (failure) throw failure;
		if (type === "get_state" && this.lookGate !== null) {
			const gate = this.lookGate, state = session && this.state(sessionId);
			this.lookGate = null;
			this.changed();
			await gate;
			if (state) return state;
		}
		if (type === "list_sessions") return { sessions: [...this.sessions.values()].map((one) => ({ ...one, durableSessionId: `durable-${one.sessionPath}` })) };
		if (type === "open_session") {
			const path = String(params.sessionPath), context = params.context as Record<string, string>;
			const open = [...this.sessions.values()].find((one) => one.sessionPath === path);
			const id = open?.sessionId ?? `worker-${++this.serial}`;
			this.sessions.set(id, { sessionId: id, sessionPath: path, status: "open", role: context.zgw_role, conv: context.zgw_conv, workId: context.zgw_work });
			return { sessionId: id, attached: open !== undefined, state: this.state(id) };
		}
		if (params.sessionId !== undefined && session === undefined) throw new this.m.client.OmoCommandError(type, "unknown_session");
		if (type === "extension_request" && params.name === "zgw.work_identity") return session;
		if (type === "extension_request" && params.name === "zgw.continuity_readiness") {
			return { version: 1, status: "ready", sessionId: `durable-${session!.sessionPath}`, sessionPath: session!.sessionPath };
		}
		if (type === "get_state") return this.state(sessionId);
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "send_custom_message" && sessionId === "main") this.told.push(...(params.details as { update_ids: string[] }).update_ids);
		if (type !== "prompt") return {};
		const refused = this.answers.get(sessionId)?.shift() ?? (this.compacting.has(sessionId) ? this.refusal(COMPACTING) : null);
		const gate = this.gates.get(sessionId);
		this.gates.delete(sessionId);
		this.sent.push({ id: String(params.clientInputId), session: sessionId, taken: refused === null });
		this.changed();
		await gate;
		if (refused !== null) throw refused;
		return { disposition: "started" };
	}

	private state(sessionId: string): Record<string, unknown> {
		const sessionPath = this.sessions.get(sessionId)!.sessionPath;
		return { sessionId: `durable-${sessionPath}`, sessionFile: sessionPath, steering: [], followUp: [], ordered: [], isStreaming: false,
			isCompacting: this.compacting.has(sessionId), isBashRunning: false, pendingMessageCount: 0, retryAttempt: 0, thinkingLevel: "high", pendingQuestions: [] };
	}
}

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-refused-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN);
	const engine = new Engine(m);
	const errors: unknown[] = [];
	/** Sub tasks that run in a work's session; with one, the gateway does not judge the work yet. */
	const children = new Map<string, number>();
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
	hub.attachOmo(engine as never);
	const audits: unknown[] = [];
	/** Read by the router at each use, so a test sets them for the commands that follow. */
	const limits: { ackTimeoutMs?: number; holdCheckMs?: number } = {};
	const startRouter = () => new m.work.WorkRouter(store, engine as never, {
		sessionDir: "/sessions", permissionPreset: "read-only",
		get ackTimeoutMs() { return limits.ackTimeoutMs; },
		get holdCheckMs() { return limits.holdCheckMs; },
		audit: { append: (line: unknown) => { audits.push(line); } } as never,
		onPublished: (event) => hub.publishStored(event),
		onUpdate: (work) => { void hub.notifyWorkUpdates(work.ownerConv); engine.changed(); },
		onError: (error) => errors.push(error),
		onDecisionsChanged: () => decisions.refresh(),
		children: (workId) => children.get(workId) ?? 0,
		mergeGit: { repoOf: async () => "/repo/.git", branchChanges: async () => ({ files: ["src/a.ts"], code: ["src/a.ts"] }) },
	});
	let router = startRouter();
	const decisions = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => decision.bindingState === "live" && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: () => true,
		dispatchWork: (workId) => router.dispatch(workId),
		dispatchMain: async () => {},
		reconcile: async () => {},
	}, () => {});
	let key = 0;
	const request = (operation: Parameters<typeof router.request>[0]["operation"], payload: Record<string, unknown>, from = MAIN) =>
		router.request({ operation, payload, sourceSessionPath: from, requestKey: JSON.stringify([from, `call-${++key}`]) });
	const delivery = (id: string) => store.getWorkCommand(id)?.delivery;
	const sends = (id: string) => engine.sent.filter((one) => one.id === id);
	const settled = (id: string) => engine.when(() => !["pending", "sending"].includes(delivery(id) ?? ""));
	return {
		store, engine, decisions, errors, audits, limits, children, delivery, sends, settled, request,
		get router() { return router; },
		/** The gateway starts again: a new router on the same store, with the engine's sessions as they were. */
		async restart(): Promise<void> {
			router.stop();
			router = startRouter();
			await router.onStatus("ready");
		},
		async cancel(work: WorkItem, mode: "interrupt" | "cooperative"): Promise<WorkCommand> {
			return (await request("cancel", { work_id: work.id, reason: "stop", mode }) as { command: WorkCommand }).command;
		},
		/** The alerts main got about a work: the command each is about, and whether it asks for the operator. */
		alerts: (work: WorkItem) => store["listWorkUpdates"](work.id).filter((update) => update.kind === "failed")
			.map((update) => [update.commandSeq, (update.details as { requiresUserAction?: unknown }).requiresUserAction]),
		asks: (type: string, session?: string) => engine.asked.filter((one) => one.type === type && (session === undefined || one.session === session)).length,
		async open(): Promise<void> {
			await hub.onOmoStatus("ready");
			await router.onStatus("ready");
		},
		/** A work whose start command was taken, and the engine's session of it. */
		async work(): Promise<{ work: WorkItem; sessionId: string }> {
			const { work, command } = await request("start", { title: "work", goal: "verify", cwd: "/work", instructions: "do work" }) as { work: WorkItem; command: WorkCommand };
			await router.dispatch(work.id);
			deepStrictEqual([delivery(command.id), errors], ["accepted", []], "rig: the start command was taken");
			return { work, sessionId: sends(command.id)[0]!.session };
		},
		async instruct(work: WorkItem, more: Record<string, unknown> = {}): Promise<WorkCommand> {
			return (await request("send", { work_id: work.id, instructions: "next step", ...more }) as { command: WorkCommand }).command;
		},
		/** The engine has answered the command's first send, and the router has recorded that answer. */
		async refusedOnce(work: WorkItem, id: string): Promise<void> {
			deepStrictEqual(await engine.when(() => sends(id).length > 0), true, "rig: the command was sent");
			await router.dispatch(work.id);
			deepStrictEqual(sends(id).map((one) => one.taken), [false], "rig: the engine refused the first send");
		},
		endCompaction(sessionId: string): void {
			engine.compacting.delete(sessionId);
			router.onEvent({ type: "compaction_end", sessionId, reason: "manual", accepted: true, result: {} } as OmoEvent);
		},
		/** The session leaves this engine, as in an update; the next open gets another one. */
		leave(sessionId: string): void {
			engine.sessions.delete(sessionId);
			router.onEvent({ type: "session_closed", sessionId, reason: "handoff_parked" } as OmoEvent);
		},
		/** The seqs of the commands main was told about in its own session. */
		toldSeqs: () => engine.told.map((id) => store.getWorkUpdate(id)?.commandSeq),
		async close(): Promise<void> {
			router.stop();
			decisions.stop();
			await hub.onOmoStatus("disconnected");
			store.close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}
type Rig = ReturnType<typeof rig>;

/** Lets everything run that is due now: the router's scheduled dispatches and the engine's answers to them. */
async function turns(): Promise<void> {
	for (let turn = 0; turn < 8; turn++) await new Promise((resolve) => setImmediate(resolve));
}

async function withRig(m: Modules, run: (t: Rig) => Promise<void>): Promise<void> {
	const t = rig(m);
	try {
		await t.open();
		await run(t);
	} finally {
		await t.close();
	}
}

/** What became of a refused command: how it stood after the refusal, which sends the engine took, and how it stands now. */
const WAITED_THEN_TAKEN = { afterRefusal: "pending", saysWhy: true, taken: [false, true], now: "accepted" };
async function outcome(t: Rig, work: WorkItem, id: string, over: () => void) {
	await t.refusedOnce(work, id);
	const after = t.store.getWorkCommand(id)!;
	over();
	await t.engine.when(() => t.delivery(id) === "accepted");
	return { afterRefusal: after.delivery, saysWhy: after.error !== null, taken: t.sends(id).map((one) => one.taken), now: t.delivery(id) };
}

/** A merge notice for `work`: another work of the same repository announces its final test. */
async function mergeNotice(t: Rig, work: WorkItem, before: () => void): Promise<WorkCommand> {
	const other = await t.work();
	await t.request("merge", { action: "announce", branch: "feat/a", phase: "preparing" }, work.sessionPath);
	before();
	await t.request("merge", { action: "announce", branch: "feat/b", phase: "final_test", tested_sha: "b1" }, other.work.sessionPath);
	const notice = t.store.latestWorkCommand(work.id)!;
	deepStrictEqual((notice.payload as { notice?: unknown }).notice, "merge", "rig: the merge notice was stored");
	return notice;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "(a) an instruction refused during a compaction waits, says why, and goes once when the compaction ends", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.compacting.add(sessionId);
		const command = await t.instruct(work);
		deepStrictEqual(await outcome(t, work, command.id, () => t.endCompaction(sessionId)), WAITED_THEN_TAKEN);
	}) },
	{ name: "(a) a later instruction does not overtake one that was refused during a compaction", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.compacting.add(sessionId);
		const gate = Promise.withResolvers<void>();
		t.engine.gates.set(sessionId, gate.promise);
		const first = await t.instruct(work);
		deepStrictEqual(await t.engine.when(() => t.sends(first.id).length === 1), true, "rig: the first one is on its way");
		const second = await t.instruct(work);
		// The compaction ends before the refusal arrives, so the engine takes whatever comes next.
		t.endCompaction(sessionId);
		gate.resolve();
		await t.engine.when(() => t.delivery(first.id) === "accepted" && t.delivery(second.id) === "accepted");
		const name = new Map([[first.id, "first"], [second.id, "second"]]);
		deepStrictEqual(t.engine.sent.filter((one) => one.taken && name.has(one.id)).map((one) => name.get(one.id)), ["first", "second"]);
	}) },
	{ name: "(b) a merge notice refused during a compaction waits and goes once when the compaction ends", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		const notice = await mergeNotice(t, work, () => t.engine.compacting.add(sessionId));
		deepStrictEqual(await outcome(t, work, notice.id, () => t.endCompaction(sessionId)), WAITED_THEN_TAKEN);
	}) },
	{ name: "(b) the operator's answer to a work's question refused during a compaction waits and goes once when the compaction ends", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		const scope = `work:${work.id}`;
		const asked = t.decisions.observe({ conv: "main", scope, sessionPath: work.sessionPath }, {
			actionId: `${scope}::q1`, sourceRequestId: "q1", method: "question", permission: false, deadlineAt: null,
			payload: { title: "Install", detail: "", options: [], questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }, { label: "No" }] }] },
		})!;
		deepStrictEqual(t.decisions.releaseWorkWait(asked.id), true, "rig: the question no longer holds a turn");
		t.engine.compacting.add(sessionId);
		t.decisions.answer(asked.id, { expectedRevision: t.decisions.get(asked.id).revision, submissionId: crypto.randomUUID(), mode: "resume",
			response: { answers: { install: { selected: ["Yes"] } } } });
		const command = t.store.latestWorkCommand(work.id)!;
		deepStrictEqual((command.payload as { decision_id?: unknown }).decision_id, asked.id, "rig: the answer goes as a command");
		deepStrictEqual(await outcome(t, work, command.id, () => t.endCompaction(sessionId)), WAITED_THEN_TAKEN);
	}) },
	{ name: "(c) main hears of an instruction refused for good while a sub task of the work still runs", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.children.set(work.id, 1);
		t.engine.answers.set(sessionId, [t.engine.refusal(COMPACTION_FAILED)]);
		const command = await t.instruct(work);
		await t.refusedOnce(work, command.id);
		await t.engine.when(() => t.engine.told.length > 0);
		deepStrictEqual({ delivery: t.delivery(command.id), told: t.toldSeqs() }, { delivery: "rejected", told: [command.seq] });
	}) },
	{ name: "(c) main hears of an instruction refused for good although a newer one was taken", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.answers.set(sessionId, [t.engine.refusal(COMPACTION_FAILED)]);
		const gate = Promise.withResolvers<void>();
		t.engine.gates.set(sessionId, gate.promise);
		const lost = await t.instruct(work);
		deepStrictEqual(await t.engine.when(() => t.sends(lost.id).length === 1), true, "rig: the first one is on its way");
		const newer = await t.instruct(work);
		gate.resolve();
		await t.settled(newer.id);
		await t.engine.when(() => t.engine.told.length > 0);
		deepStrictEqual({ lost: t.delivery(lost.id), newer: t.delivery(newer.id), told: t.toldSeqs() }, { lost: "rejected", newer: "accepted", told: [lost.seq] });
	}) },
	{ name: "(c) main hears of its no-report instruction refused for good", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.answers.set(sessionId, [t.engine.refusal(COMPACTION_FAILED)]);
		const command = await t.instruct(work, { no_report: true });
		await t.refusedOnce(work, command.id);
		await t.engine.when(() => t.engine.told.length > 0);
		deepStrictEqual({ delivery: t.delivery(command.id), told: t.toldSeqs() }, { delivery: "rejected", told: [command.seq] });
	}) },
	...([["(d) an instruction refused by an engine that hands the session over", HANDED_OVER],
		["(e) an instruction refused with unknown_session at the moment of an update", UNKNOWN_SESSION]] as const).map(([name, refusal]): Guard<Modules> => ({
		name: `${name} goes once to the next session`, run: (m) => withRig(m, async (t) => {
			const { work, sessionId } = await t.work();
			t.engine.answers.set(sessionId, [t.engine.refusal(refusal)]);
			const command = await t.instruct(work);
			deepStrictEqual(await outcome(t, work, command.id, () => t.leave(sessionId)), WAITED_THEN_TAKEN);
			deepStrictEqual(new Set(t.sends(command.id).map((one) => one.session)).size, 2, "the second send went to another session");
		}),
	})),
	{ name: "the end of the compaction lets a waiting instruction go at once; another event of the session does not", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.limits.holdCheckMs = 60_000;
		t.engine.compacting.add(sessionId);
		const command = await t.instruct(work);
		await t.refusedOnce(work, command.id);
		const looks = t.asks("get_state", sessionId);
		t.router.onEvent({ type: "message_update", sessionId } as OmoEvent);
		await turns();
		deepStrictEqual(t.sends(command.id).length, 1, "another event lets nothing go");
		t.endCompaction(sessionId);
		await t.engine.when(() => t.delivery(command.id) === "accepted");
		deepStrictEqual([t.sends(command.id).map((one) => one.taken), t.asks("get_state", sessionId) - looks], [[false, true], 0]);
	}) },
	{ name: "without the end event the engine's state decides: no answer and a running compaction keep the instruction waiting", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.limits.holdCheckMs = 20;
		t.engine.compacting.add(sessionId);
		t.engine.failing.set("get_state", [new Error("omo_not_connected")]);
		const command = await t.instruct(work);
		await t.refusedOnce(work, command.id);
		const looks = t.asks("get_state", sessionId);
		deepStrictEqual(await t.engine.when(() => t.asks("get_state", sessionId) >= looks + 3), true, "it goes on asking");
		await turns();
		deepStrictEqual([t.delivery(command.id), t.sends(command.id).length], ["pending", 1]);
		t.engine.compacting.delete(sessionId);
		await t.engine.when(() => t.delivery(command.id) === "accepted");
		deepStrictEqual(t.sends(command.id).map((one) => one.taken), [false, true]);
	}) },
	{ name: "an old look at the engine's state does not end the wait for a second compaction", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.limits.holdCheckMs = 300;
		t.engine.compacting.add(sessionId);
		const command = await t.instruct(work);
		await t.refusedOnce(work, command.id);
		const gate = Promise.withResolvers<void>();
		t.engine.compacting.delete(sessionId);
		t.engine.lookGate = gate.promise;
		deepStrictEqual(await t.engine.when(() => t.engine.lookGate === null), true, "rig: the look saw no compaction");
		t.limits.holdCheckMs = 60_000;
		t.endCompaction(sessionId);
		t.engine.compacting.add(sessionId);
		await t.engine.when(() => t.sends(command.id).length === 2);
		await t.router.dispatch(work.id);
		gate.resolve();
		await turns();
		deepStrictEqual([t.delivery(command.id), t.sends(command.id).map((one) => one.taken)], ["pending", [false, false]]);
		t.endCompaction(sessionId);
		await t.engine.when(() => t.delivery(command.id) === "accepted");
		deepStrictEqual(t.sends(command.id).map((one) => one.taken), [false, false, true]);
	}) },
	{ name: "a session the engine no longer has is opened again although no event said that it closed", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.limits.holdCheckMs = 20;
		t.engine.sessions.delete(sessionId);
		const command = await t.instruct(work);
		await t.engine.when(() => t.delivery(command.id) === "accepted");
		deepStrictEqual([t.sends(command.id).map((one) => one.taken), t.sends(command.id)[0]?.session === sessionId, t.asks("open_session", work.sessionPath)], [[true], false, 2]);
	}) },
	{ name: "a state read the engine refuses for another reason ends the wait, but the session stays the work's", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.limits.holdCheckMs = 20;
		t.engine.answers.set(sessionId, [t.engine.refusal(COMPACTING)]);
		t.engine.failing.set("get_state", [new t.engine.CommandError("get_state", "session_output_overflow")]);
		const command = await t.instruct(work);
		await t.engine.when(() => t.delivery(command.id) === "accepted");
		deepStrictEqual([t.sends(command.id).map((one) => [one.session, one.taken]), t.asks("open_session", work.sessionPath)],
			[[[sessionId, false], [sessionId, true]], 1]);
	}) },
	{ name: "a command goes again once for a session the engine does not have; refused so again, it is final and main hears of it", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.limits.holdCheckMs = 20;
		const before = t.asks("prompt");
		t.engine.sessions.delete(sessionId);
		t.engine.failing.set("prompt", [t.engine.refusal(UNKNOWN_SESSION), t.engine.refusal(UNKNOWN_SESSION)]);
		const command = await t.instruct(work);
		await t.settled(command.id);
		await turns();
		deepStrictEqual([t.delivery(command.id), t.asks("prompt") - before, t.asks("open_session", work.sessionPath), t.alerts(work)], ["rejected", 2, 2, [[command.seq, false]]]);
	}) },
	{ name: "a look at the old session does not end the new one", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.limits.holdCheckMs = 300;
		const gate = Promise.withResolvers<void>();
		t.engine.sessions.delete(sessionId);
		t.engine.lookGate = gate.promise;
		const command = await t.instruct(work);
		deepStrictEqual(await t.engine.when(() => t.engine.lookGate === null), true, "rig: the look found no session");
		t.leave(sessionId);
		await t.engine.when(() => t.delivery(command.id) === "accepted");
		gate.resolve();
		await turns();
		const next = await t.instruct(work);
		await t.engine.when(() => t.delivery(next.id) === "accepted");
		deepStrictEqual([t.delivery(next.id), t.asks("open_session", work.sessionPath)], ["accepted", 2]);
	}) },
	{ name: "a Stop goes at once and ends the instructions waiting before it; a later one still goes after the compaction", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.compacting.add(sessionId);
		const waiting = await t.instruct(work);
		await t.refusedOnce(work, waiting.id);
		const [stop, later] = await Promise.all([t.cancel(work, "interrupt"), t.instruct(work)]);
		await t.engine.when(() => t.delivery(stop.id) === "accepted");
		await turns();
		deepStrictEqual([t.delivery(waiting.id), t.delivery(stop.id), t.delivery(later.id), t.asks("interrupt")], ["superseded", "accepted", "pending", 1]);
		t.endCompaction(sessionId);
		await t.engine.when(() => t.delivery(later.id) === "accepted");
		await turns();
		deepStrictEqual([t.delivery(later.id), t.sends(waiting.id).length, t.delivery(waiting.id)], ["accepted", 1, "superseded"]);
	}) },
	{ name: "a Stop the engine refuses is not sent again, and main hears of it", run: (m) => withRig(m, async (t) => {
		const { work } = await t.work();
		t.engine.failing.set("interrupt", [new t.engine.CommandError("interrupt", "unknown_session")]);
		const stop = await t.cancel(work, "interrupt");
		await t.settled(stop.id);
		await t.router.dispatch(work.id);
		deepStrictEqual([t.delivery(stop.id), t.asks("interrupt"), t.alerts(work)], ["rejected", 1, [[stop.seq, false]]]);
	}) },
	{ name: "a cooperative cancel is a prompt too: it waits, and goes after the instruction before it", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.compacting.add(sessionId);
		const waiting = await t.instruct(work);
		await t.refusedOnce(work, waiting.id);
		const cancel = await t.cancel(work, "cooperative");
		await turns();
		deepStrictEqual([t.delivery(cancel.id), t.sends(cancel.id).length, t.delivery(waiting.id)], ["pending", 0, "pending"]);
		t.endCompaction(sessionId);
		await t.engine.when(() => t.delivery(cancel.id) === "accepted");
		deepStrictEqual(t.engine.sent.filter((one) => one.taken).slice(1).map((one) => one.id), [waiting.id, cancel.id]);
	}) },
	{ name: "an instruction that replaces a waiting one waits in its stead, and only it goes", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.compacting.add(sessionId);
		const waiting = await t.instruct(work);
		await t.refusedOnce(work, waiting.id);
		const newer = await t.instruct(work, { supersedes_command_id: waiting.id });
		await turns();
		deepStrictEqual([t.delivery(waiting.id), t.delivery(newer.id), t.sends(newer.id).length], ["superseded", "pending", 0]);
		t.endCompaction(sessionId);
		await t.engine.when(() => t.delivery(newer.id) === "accepted");
		deepStrictEqual([t.sends(waiting.id).length, t.sends(newer.id).map((one) => one.taken)], [1, [true]]);
	}) },
	{ name: "a waiting instruction outlives a gateway restart and goes once", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.compacting.add(sessionId);
		const command = await t.instruct(work);
		await t.refusedOnce(work, command.id);
		await t.restart();
		await t.engine.when(() => t.sends(command.id).length === 2);
		await t.router.dispatch(work.id);
		t.endCompaction(sessionId);
		await t.engine.when(() => t.delivery(command.id) === "accepted");
		await turns();
		deepStrictEqual(t.sends(command.id).map((one) => one.taken), [false, false, true]);
	}) },
	{ name: "a waiting merge notice holds a completed report back only until the compaction ends", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		const notice = await mergeNotice(t, work, () => t.engine.compacting.add(sessionId));
		await t.refusedOnce(work, notice.id);
		const report = () => t.store.recordWorkUpdate(work.id, { sourceKey: "done", kind: "completed", commandSeq: 1, summary: "done", details: {} });
		throws(report, (error) => (error as { code?: unknown }).code === "unresolved_work_commands");
		t.endCompaction(sessionId);
		await t.engine.when(() => t.delivery(notice.id) === "accepted");
		report();
		deepStrictEqual(t.store.getWork(work.id)?.status, "completed");
	}) },
	{ name: "a refusal that comes after the answer time is final, and main hears of it", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.limits.ackTimeoutMs = 20;
		t.engine.answers.set(sessionId, [t.engine.refusal(COMPACTING)]);
		const gate = Promise.withResolvers<void>();
		t.engine.gates.set(sessionId, gate.promise);
		const command = await t.instruct(work);
		deepStrictEqual(await t.engine.when(() => t.delivery(command.id) === "unknown"), true, "rig: no answer in time");
		gate.resolve();
		await t.engine.when(() => t.delivery(command.id) !== "unknown");
		await turns();
		deepStrictEqual([t.delivery(command.id), t.sends(command.id).length, t.alerts(work)], ["rejected", 1, [[command.seq, false]]]);
	}) },
	{ name: "only the proven refusals go again; each other one is final with one alert, however often the work is judged", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		const told: unknown[] = [];
		for (const error of ["session_closing", "host_draining", `${COMPACTING.error} Later.`]) {
			t.engine.answers.set(sessionId, [t.engine.refusal({ error })]);
			const command = await t.instruct(work);
			await t.settled(command.id);
			await t.router.reconcile(work.id);
			await t.router.dispatch(work.id);
			told.push([command.seq, false]);
			deepStrictEqual([t.delivery(command.id), t.sends(command.id).length, t.alerts(work)], ["rejected", 1, told], error);
		}
		deepStrictEqual(t.audits.map((line) => [(line as { verdict: string }).verdict, (line as { ok: boolean }).ok]), told.map(() => ["confirm", true]));
	}) },
	{ name: "the card says that a command waits for the compaction only while it does", run: (m) => {
		const at = new Date(0).toISOString();
		const judged = (commands: readonly (readonly [delivery: string, error: string | null])[], now = 1) => m.watch.judge({
			work: { id: "w", status: "submitted", statusReason: null, updatedAt: at, createdAt: at },
			commands: commands.map(([delivery, error], index) => ({ id: `c${index}`, seq: index + 1, kind: "instruct", delivery, error, payload: {}, createdAt: at, acceptedAt: at })),
			updates: [], live: { ...m.watch.newLive(0), streaming: false, stoppedAt: 0 }, now, ready: true, openDecisions: 0,
		} as never);
		const waits = ["pending", COMPACTING.error] as const;
		deepStrictEqual([[waits], [waits, ["pending", null] as const], [["sending", COMPACTING.error] as const], [["sending", COMPACTING.error] as const, ["pending", null] as const],
			[["pending", null] as const], [["pending", "host_draining"] as const], [waits, ["accepted", null] as const]].map((commands) => judged(commands).reason),
			["compaction_running", "compaction_running", "command_sending", "command_sending", "command_sending", "command_admission_failed", "stopped"]);
		const late = m.watch.DEFAULT_WATCH.reportResponseMs;
		deepStrictEqual([late - 1, late].map((now) => judged([waits], now)).map(({ state, action }) => [state, action]), [["waiting", undefined], ["waiting", "wake_main"]]);
	} },
	{ name: "main is told once of a compaction that does not end, and the card goes on waiting", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.compacting.add(sessionId);
		const command = await t.instruct(work);
		await t.refusedOnce(work, command.id);
		const watcher = new m.watch.WorkWatcher(t.store, { requestStatus() {}, alerted() {}, changed() {}, sessionActivityAt: () => null }, { ...m.watch.DEFAULT_WATCH, reportResponseMs: 0 });
		try {
			watcher.beginObserving();
			watcher.resume();
			watcher.evaluate();
			watcher.evaluate();
			deepStrictEqual([watcher.verdict(t.store.getWork(work.id)!).state, t.alerts(work).map(([seq]) => seq)], ["waiting", [command.seq]]);
		} finally {
			watcher.stop();
		}
	}) },
];

/** What a fix must not weaken; these hold on the tree with the bug too. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "main still hears once of a work that took its command and stopped without a report, and that alert asks for the operator", run: (m) => withRig(m, async (t) => {
		const { work } = await t.work();
		const taken = Date.parse(t.store.latestWorkCommand(work.id)!.acceptedAt!);
		while (Date.now() <= taken); // The state read must be later than the acceptance, by the clock's one millisecond.
		await t.router.reconcile(work.id);
		await t.router.dispatch(work.id);
		await t.router.dispatch(work.id);
		await t.engine.when(() => t.engine.told.length > 0);
		deepStrictEqual([t.alerts(work), t.toldSeqs()], [[[1, true]], [1]]);
		deepStrictEqual(t.engine.told.map((id) => (t.store.getWorkUpdate(id)?.details as { reconcile?: unknown }).reconcile), [true]);
	}) },
	{ name: "a command whose delivery is unknown is never sent again and holds the later ones", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.answers.set(sessionId, [new Error("omo_disconnected")]);
		const gate = Promise.withResolvers<void>();
		t.engine.gates.set(sessionId, gate.promise);
		const lost = await t.instruct(work);
		deepStrictEqual(await t.engine.when(() => t.sends(lost.id).length === 1), true, "rig: the first one is on its way");
		const later = await t.instruct(work);
		gate.resolve();
		await t.settled(lost.id);
		t.endCompaction(sessionId);
		await t.router.dispatch(work.id);
		await t.router.dispatch(work.id);
		deepStrictEqual([t.delivery(lost.id), t.sends(lost.id).length, t.delivery(later.id), t.sends(later.id).length], ["unknown", 1, "pending", 0]);
	}) },
	{ name: "a refusal that waiting does not cure stays final, is not sent again, and main hears of it", run: (m) => withRig(m, async (t) => {
		const { work, sessionId } = await t.work();
		t.engine.answers.set(sessionId, [t.engine.refusal(COMPACTION_FAILED)]);
		const command = await t.instruct(work);
		await t.refusedOnce(work, command.id);
		await t.engine.when(() => t.engine.told.length > 0);
		t.endCompaction(sessionId);
		await t.router.dispatch(work.id);
		deepStrictEqual({ delivery: t.delivery(command.id), sends: t.sends(command.id).length, told: t.toldSeqs() }, { delivery: "rejected", sends: 1, told: [command.seq] });
	}) },
];
