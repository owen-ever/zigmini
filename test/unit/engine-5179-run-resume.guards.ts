import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 448: a parent's run Resume that met an automatic compaction of the child left the parent's task record paused.
// The child had released its inherited hold, but the compaction parked its resume turn, so the child answered without a
// turn id. The parent read "no turn id" as "another hold is live", kept the record paused, and every later Resume got
// not_held. The guards run the patched parent pieces of omo-task.js (run pause wrappers, the paused-child manager, the
// task_send verdict and the run pause controller) against a child built from the engine's own RunHolds,
// startRunResumeTurn and AgentSession.resumeForRun.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-run-resume-deferred-turn.patch`;
const TASK = "omo-ai/plugin/extensions/omo-task.js";
const PARENT = "parent-session";

type Event = { readonly type: string };
type Outcome = { readonly status: string; readonly finalResponse?: string; readonly stale?: boolean };
type Parts = Record<string, any>;
export interface Modules {
	readonly parts: Parts;
	readonly kit: { readonly RunHolds: any; readonly startRunResumeTurn: any; readonly resumeForRun: (this: any, request: unknown) => Promise<any> };
	readonly integrity: () => void;
}

function piece(text: string, start: string, end: string): string {
	const from = text.indexOf(start);
	const to = text.indexOf(end, from + start.length);
	if (from < 0 || to < 0) throw new Error(`run_resume_piece_missing:${start}`);
	return text.slice(from, to);
}

export function parentParts(text: string): Parts {
	const code = [
		piece(text, "class KG extends Error", "function XG("),
		`const inProcessRunPause=${piece(text, "function(e,t){let{pauseForRun:n,resumeForRun:r,holdInput:i,pauseView:o}=e;", "(t,()=>{let e=Promise.withResolvers(),i=!1,d=t.subscribe(")};`,
		piece(text, "class PQ{", "cP(),db(),xE();"),
		piece(text, "class jQ extends Error", "import{randomUUID as UQ}"),
		piece(text, "function qw(", "var Fw="),
		piece(text, "class Yre{", "function Qre("),
		"return {VG, YG, QG, zQ, qw, JG, Yre, inProcessRunPause};",
	].join("\n");
	class Unsupported extends Error { code = "unsupported"; }
	return new Function("vE", "Kw", "cv", code)(Unsupported, () => { throw new Error("run_resume_kw_unused"); }, () => {});
}

export async function childKit(senpiDist: string): Promise<Modules["kit"]> {
	const { RunHolds } = await import(join(senpiDist, "core/run-holds.js"));
	const { startRunResumeTurn } = await import(join(senpiDist, "core/run-resume-turn.js"));
	const session = readFileSync(join(senpiDist, "core/agent-session.js"), "utf8");
	const method = piece(session, "    async resumeForRun(request) {", "\n    }\n");
	const resumeForRun = new Function(`return (async function ${method.trim().slice("async ".length)}\n})`)();
	return { RunHolds, startRunResumeTurn, resumeForRun };
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const text = patched.texts.get(TASK);
	if (text === undefined) throw new Error("run_resume_omo_task_unpatched");
	return {
		parts: parentParts(text),
		kit: await childKit(join(patched.candidate, SENPI)),
		integrity: () => {
			patched.integrity([TASK]);
			strictEqual(readFileSync(join(root, PATCH), "utf8").split("\n").filter((line) => line === "@@ replace @@").length, 4);
		},
	};
}

class Ledger {
	holds: { kind: string; key: string; data?: Record<string, unknown> }[] = [];
	currentPauseSeq = 0;
	get fences() { return this.holds.filter((hold) => hold.kind === "run_fence"); }
	addHold(kind: string, { key, data }: { key: string; data?: Record<string, unknown> }) {
		this.currentPauseSeq += 1;
		this.holds = [...this.holds.filter((hold) => hold.key !== key), { kind, key, ...(data === undefined ? {} : { data }) }];
	}
	getHold(key: string) { return this.holds.find((hold) => hold.key === key); }
	release(keys: string[]) { this.holds = this.holds.filter((hold) => !keys.includes(hold.key)); }
	isHeld() { return this.holds.length > 0; }
}

/**
 * A task child. Its resume turn is one triggerTurn send: while a compaction runs, the send returns at once and the turn
 * starts after the compaction (agent-session.js _deliverCustomMessage, the releasedWake branch), as in the incident.
 */
function child(kit: Modules["kit"], options: { compacts: boolean }) {
	const ledger = new Ledger();
	const events = new Set<(event: Event) => void>();
	const parked: (() => void)[] = [];
	let compacting = false;
	let turns = 0;
	const emit = (event: Event) => { for (const listener of [...events]) listener(event); };
	const subscribe = (listener: (event: Event) => void) => { events.add(listener); return () => { events.delete(listener); }; };
	const startTurn = () => { turns += 1; emit({ type: "agent_start" }); };
	const session = {
		_runHolds: new kit.RunHolds(ledger),
		_engineTurnHold: ledger,
		_sessionLogger: { warn() {} },
		_startResumeTurn() {
			compacting = options.compacts;
			if (compacting) emit({ type: "compaction_start" });
			return kit.startRunResumeTurn({
				resumeCause: "stop", heldInputs: () => [], continueInputs: () => [], heldWakes: () => [],
				send: async () => { if (compacting) parked.push(startTurn); else queueMicrotask(startTurn); },
				turnStarted: (until: Promise<unknown>) => new Promise((resolve) => {
					const off = subscribe((event) => { if (event.type === "agent_start") { off(); resolve(String(turns)); } });
					void until.then(() => { off(); resolve(undefined); });
				}),
				idle: async () => {}, current: () => true, consume: () => {}, sendFailed: () => {},
			});
		},
	};
	return {
		ledger, subscribe,
		get turns() { return turns; },
		pause: (owner: unknown) => session._runHolds.inherit(owner),
		resume: (request: unknown) => kit.resumeForRun.call(session, request),
		stop: (localSeq: number) => ledger.addHold("session_hold", { key: `session_hold:${localSeq}`, data: { localSeq } }),
		observe: (parentSessionId: string) => {
			const owner = session._runHolds.inheritedOwner();
			return { held: owner?.parentSessionId === parentSessionId, childSeq: ledger.currentPauseSeq };
		},
		finishCompaction() {
			compacting = false;
			emit({ type: "compaction_end" });
			for (const run of parked.splice(0)) run();
		},
	};
}
type Child = ReturnType<typeof child>;

/** The child's outcome as the parent's handle reports it: the settled outcome of the paused turn until a turn starts. */
function outcomes(c: Child) {
	let current = Promise.resolve<Outcome>({ status: "interrupted", stale: true });
	c.subscribe((event) => {
		if (event.type !== "agent_start") return;
		const turn = Promise.withResolvers<Outcome>();
		current = turn.promise;
		queueMicrotask(() => turn.resolve({ status: "completed", finalResponse: `turn ${c.turns}` }));
	});
	return () => current;
}

/** The RPC answers of the child (run-hold-commands.js) behind the parent's wire wrapper. */
function wire(c: Child) {
	return {
		pauseForRun: async (owner: unknown) => {
			const held = c.pause(owner);
			return "refused" in held ? { refused: "wrong_parent" } : { childSeq: held.childSeq };
		},
		resumeForRun: async (request: unknown) => {
			const answer = await c.resume(request);
			if (!answer.released) return { released: false, reason: answer.reason };
			return { released: true, otherHoldLive: answer.otherHoldLive, ...(answer.turnId === undefined ? {} : { turnId: answer.turnId }) };
		},
		observeHold: async (parentSessionId: string) => c.observe(parentSessionId),
	};
}

/**
 * A host-session or rpc child handle: the run pause port is the YG wrapper over the wire. A turn start nobody claimed is
 * reported as the child resuming on its own (the handle's agent_start branch: `consume() || emitSelfResumed()`).
 */
function rpcHandle(m: Modules, c: Child) {
	const waitForOutcome = outcomes(c);
	const claims = m.parts.QG();
	const handle = { task_id: "st_1", subscribe: c.subscribe, waitForOutcome, selfResumed: 0,
		runPause: m.parts.YG({ taskId: "st_1", claimNextTurn: claims.claim, currentOutcome: waitForOutcome, control: () => wire(c) }) };
	c.subscribe((event) => { if (event.type === "agent_start" && !claims.consume()) handle.selfResumed += 1; });
	return handle;
}

/**
 * An in-process child handle: the run pause port is the in-process wrapper with its own next-turn outcome tracker. The
 * handle's waitForOutcome is the last prompt's outcome (JV: waitForIdle), which a resume turn does not replace.
 */
function inProcessHandle(m: Modules, c: Child) {
	const waitForOutcome = outcomes(c);
	const lastPrompt = Promise.resolve<Outcome>({ status: "interrupted", stale: true });
	const tracker = () => {
		const outcome = Promise.withResolvers<Outcome>();
		const off = c.subscribe((event) => { if (event.type === "agent_start") { off(); void waitForOutcome().then(outcome.resolve); } });
		return { outcome: outcome.promise, cancel: off };
	};
	const session = { pauseForRun: c.pause, resumeForRun: c.resume, holdInput: () => {},
		get pauseView() { return { pauseSeq: c.ledger.currentPauseSeq, records: c.ledger.holds.map((hold) => ({ kind: hold.kind, key: hold.key, ...hold.data })) }; } };
	return { task_id: "st_1", subscribe: c.subscribe, waitForOutcome: () => lastPrompt, selfResumed: 0, runPause: m.parts.inProcessRunPause(session, tracker) };
}

function parent(m: Modules, handle: Record<string, unknown>, seq = 11) {
	const records = new Map<string, any>([["st_1", {
		task_id: "st_1", status: "paused", residency_state: "resident", execution_mode: "host-session", parent_session_id: PARENT,
		model: "fake", notification: { run_epoch: 1 }, run_pause: { parent_session_id: PARENT, parent_pause_seq: seq, run_ref: { kind: "task", id: "st_1" } },
	}]]);
	const live = new Map<string, unknown>();
	const tracked: { outcome?: Promise<Outcome> }[] = [];
	const manager = m.parts.zQ({
		store: {
			load: (id: string) => records.get(id) ?? null,
			mutate: (id: string, change: (record: any) => any) => { records.set(id, change(records.get(id))); },
			transition: (id: string, event: { type: string }) => {
				const record = records.get(id);
				if (event.type !== "unpause" || record.status !== "paused") return { applied: false };
				records.set(id, { ...record, status: "running" });
				return { applied: true };
			},
			appendEvent: () => {},
		},
		concurrency: { park: () => undefined, unpark: async () => {}, suspendUnpark: () => {}, leaseState: () => "held", withdraw: () => {}, releaseTask: () => {} },
		child: m.parts.VG, now: () => 0,
		liveHandle: (id: string) => live.get(id),
		restore: async (record: { task_id: string }) => { live.set(record.task_id, handle); return handle; },
		track: (_id: string, _handle: unknown, _model: string, _epoch: number, result: { outcome?: Promise<Outcome> }) => { tracked.push(result); },
	});
	const record = () => records.get("st_1");
	const verdict = () => m.parts.qw(record().status, record().residency_state, "process", false, record().execution_mode, undefined, () => true);
	return { manager, record, verdict, tracked };
}

const resume = (seq: number, cutoff = 0) => ({ parentSessionId: PARENT, parentPauseSeq: seq, resumeId: `parent-resume:${seq}`,
	runRef: { kind: "task", id: "st_1" }, childSeqCutoff: cutoff });
const settled = <T>(promise: Promise<T>) => Promise.race([promise, Promise.resolve().then(() => Promise.resolve()).then(() => "pending" as const)]);

/** The deferred-turn case for one handle kind: Resume answers, the record runs, task_send steers, the next turn is tracked. */
async function deferredTurn(m: Modules, kind: "rpc" | "in-process") {
	const c = child(m.kit, { compacts: true });
	const handle = kind === "rpc" ? rpcHandle(m, c) : inProcessHandle(m, c);
	const p = parent(m, handle);
	const answer = await p.manager.resumePausedTask("st_1", resume(11));
	deepStrictEqual(answer, { turnId: undefined });
	deepStrictEqual(c.ledger.holds, []);
	strictEqual(p.record().status, "running");
	strictEqual(p.verdict(), "steer");
	strictEqual(p.tracked.length, 1);
	const outcome = p.tracked[0]!.outcome;
	ok(outcome !== undefined, "the deferred turn's outcome is tracked");
	strictEqual(await settled(outcome), "pending", "the paused turn's settled outcome is not taken for the deferred turn");
	c.finishCompaction();
	deepStrictEqual(await outcome, { status: "completed", finalResponse: "turn 1" });
	strictEqual(c.turns, 1);
	strictEqual(handle.selfResumed, 0, "the deferred turn is the Resume's turn, not the child resuming on its own");
}

async function plainTurn(m: Modules, kind: "rpc" | "in-process") {
	const c = child(m.kit, { compacts: false });
	const p = parent(m, kind === "rpc" ? rpcHandle(m, c) : inProcessHandle(m, c));
	deepStrictEqual(await p.manager.resumePausedTask("st_1", resume(11)), { turnId: "1" });
	strictEqual(p.record().status, "running");
	strictEqual(p.verdict(), "steer");
	deepStrictEqual(await p.tracked[0]!.outcome, { status: "completed", finalResponse: "turn 1" });
}

/** The child keeps a person's Stop (a direct hold after the parent's cutoff): the parent's record stays paused. */
async function otherHold(m: Modules, kind: "rpc" | "in-process") {
	const c = child(m.kit, { compacts: false });
	const handle = kind === "rpc" ? rpcHandle(m, c) : inProcessHandle(m, c);
	const p = parent(m, handle);
	c.pause({ parentSessionId: PARENT, parentPauseSeq: 11, runRef: { kind: "task", id: "st_1" } });
	c.stop(5);
	const direct = await (handle.runPause as any).resumeForRun({ parentSessionId: PARENT, parentPauseSeq: 11, resumeId: "r", childSeqCutoff: 1 });
	deepStrictEqual(direct, { released: true, otherHoldLive: true });
	c.pause({ parentSessionId: PARENT, parentPauseSeq: 11, runRef: { kind: "task", id: "st_1" } });
	deepStrictEqual(await p.manager.resumePausedTask("st_1", { ...resume(11), resumeId: "parent-resume:11b" }), { otherHoldLive: true });
	strictEqual(p.record().status, "paused");
	strictEqual(p.tracked.length, 0);
	strictEqual(c.turns, 0);
}

async function refused(m: Modules, kind: "rpc" | "in-process") {
	const c = child(m.kit, { compacts: false });
	const handle = kind === "rpc" ? rpcHandle(m, c) : inProcessHandle(m, c);
	const direct = await (handle.runPause as any).resumeForRun({ parentSessionId: PARENT, parentPauseSeq: 11, resumeId: "r", childSeqCutoff: 0 });
	deepStrictEqual(direct, { released: false, reason: "not_held" });
	await rejects(m.parts.VG.resumeTurn(handle, resume(11)), /refused the run Resume: not_held/);
}

async function lostRetry(m: Modules) {
	let participant: Record<string, unknown> = { key: "st_1", taskId: "st_1", kind: "task", runRef: { kind: "task", id: "st_1" }, runEpoch: 1,
		state: "lost", lostReason: "resume failed: first cause", ackSeq: 14, observedChildSeq: 0 };
	const registry = {
		barrier: { state: () => ({ kind: "open" }) },
		load: () => ({ parentSessionId: PARENT, pauseSeq: 14, phase: "resumed", participants: { st_1: participant }, resume: { resumeId: "parent-resume:14" } }),
		orderedAdmissions: () => [participant],
		update: (_parent: string, seq: number, key: string, change: Record<string, unknown>) => {
			if (seq !== 14 || key !== "st_1") return false;
			participant = { ...participant, ...change };
			return true;
		},
	};
	const effects = { resume: async () => { throw new Error("child st_1 refused the run Resume: not_held"); }, observeHold: async () => undefined };
	const controller = new m.parts.Yre(registry, effects);
	const failures = await controller.retryLost(PARENT, 14);
	deepStrictEqual(failures, [{ key: "st_1", reason: "resume failed: child st_1 refused the run Resume: not_held" }]);
	strictEqual(participant.state, "lost");
	strictEqual(participant.lostReason, "resume failed: first cause");
	participant = { ...participant, lostReason: undefined };
	await controller.retryLost(PARENT, 14);
	strictEqual(participant.lostReason, "resume failed: child st_1 refused the run Resume: not_held");
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "448 a run Resume that meets the child's compaction unpauses the record and tracks the deferred turn (rpc child)", run: (m) => deferredTurn(m, "rpc") },
	{ name: "448 a run Resume that meets the child's compaction unpauses the record and tracks the deferred turn (in-process child)", run: (m) => deferredTurn(m, "in-process") },
	{ name: "448 a plain run Resume still unpauses with the started turn (rpc child)", run: (m) => plainTurn(m, "rpc") },
	{ name: "448 a plain run Resume still unpauses with the started turn (in-process child)", run: (m) => plainTurn(m, "in-process") },
	{ name: "448 a child that keeps a person's Stop keeps the record paused (rpc child)", run: (m) => otherHold(m, "rpc") },
	{ name: "448 a child that keeps a person's Stop keeps the record paused (in-process child)", run: (m) => otherHold(m, "in-process") },
	{ name: "448 a child that holds nothing still refuses the run Resume (rpc child)", run: (m) => refused(m, "rpc") },
	{ name: "448 a child that holds nothing still refuses the run Resume (in-process child)", run: (m) => refused(m, "in-process") },
	{ name: "448 a failed retry keeps the first lost reason", run: lostRetry },
];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 run-resume patch binds omo-task.js with four replace blocks", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+return i.released?", lines: 1 },
	{ file: PATCH, anchor: "+return t.released?", lines: 1 },
	{ file: PATCH, anchor: "+async resumeTurn(e,t){", lines: 1 },
	{ file: PATCH, anchor: "+this.registry.update(e,t,r.key,{state:\"lost\"", lines: 1 },
];
const swap = (name: string, from: string, to: string): MutationOperator => ({ name, pattern: new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), replace: () => to });
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	swap("rpc-no-turn-lumped-again", "!0===i.otherHoldLive?(r(),", "!0===i.otherHoldLive||void 0===i.turnId?(r(),"),
	swap("rpc-other-hold-ignored", "!0===i.otherHoldLive?", "!1?"),
	swap("rpc-deferred-marked-held", "{released:!0,turnDeferred:!0}", "{released:!0,otherHoldLive:!0}"),
	swap("rpc-deferred-claim-released", "void 0===i.turnId?{released:!0,turnDeferred:!0}", "void 0===i.turnId?(r(),{released:!0,turnDeferred:!0})"),
	swap("in-process-no-turn-lumped-again", "!0===t.otherHoldLive?", "!0===t.otherHoldLive||void 0===t.turnId?"),
	swap("in-process-other-hold-ignored", "!0===t.otherHoldLive?", "!1?"),
	swap("in-process-deferred-outcome-dropped", "{released:!0,turnId:t.turnId,outcome:i.outcome}", "{released:!0,turnId:t.turnId}"),
	swap("deferred-branch-dropped", "return!0===n.turnDeferred&&void 0===n.outcome?", "return!1?"),
	swap("refusal-after-deferred", "if(!n.released)throw zgwOff?.(),new JG(e.task_id,n.reason);", ""),
	swap("deferred-outcome-taken-now", "outcome:zgwStarted.promise.then(()=>e.waitForOutcome())", "outcome:e.waitForOutcome()"),
	swap("deferred-start-any-event", "\"agent_start\"===e.type&&", ""),
	swap("first-lost-reason-overwritten", "lostReason:r.lostReason??i", "lostReason:i"),
];
