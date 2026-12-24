import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 459: the resume-release-barrier patch. A Stop's Resume releases the holds through EngineTurnHold.releaseAll, which
// raises a barrier until that release's resume turn settles (abandonRelease, rejectInput or finish). A newer Stop during
// that window adds new holds, and its Resume called releaseAll while the barrier was up: nothing was released, yet the
// answer was resumed: true. The patch makes a person's Resume wait for the release in flight, then release the new holds.
// A peer's Resume (unlessStopped, new upstream) must not wait: upstream answers it stopped or not_paused.
const NAME = "resume-release-barrier";
export const PATCH = patchFile("senpi", NAME);
const SESSION = "packages/coding-agent/src/core/agent-session.ts";
const HOLD = "packages/coding-agent/src/core/engine-turn-hold.ts";

type HoldRecord = { readonly kind: string; readonly key: string };
interface Hold {
	addHold(kind: string, opts?: { key?: string; data?: unknown }): void;
	releaseAll(cause: string): Record<string, number>;
	abandonRelease(): void;
	rejectInput(): void;
	finish(): Record<string, number>;
	releaseSettled(): Promise<void>;
	readonly releasing: boolean;
	readonly held: boolean;
	readonly holds: readonly HoldRecord[];
}
type HoldClass = new (entries: unknown[], unattended: boolean, append: (type: string, data: unknown) => void,
	notify: (message: string) => void, emit: (event: { type: string }) => void) => Hold;
type Request = { readonly mode?: string; readonly unlessStopped?: boolean; readonly expectedSeq?: number };
type Answer = { readonly answer: { readonly resumed: boolean }; readonly settled: Promise<void> };
type BeginResume = (this: Record<string, unknown>, request: Request) => Promise<Answer>;
export interface Modules {
	readonly Hold: HoldClass;
	readonly beginResume: BeginResume;
	readonly holdText: string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const modules = await importPlaced(source, [SESSION, HOLD]);
	const { AgentSession } = modules[SESSION] as { AgentSession: { prototype: { beginResume: BeginResume } } };
	return {
		Hold: modules[HOLD]!.EngineTurnHold as HoldClass,
		beginResume: AgentSession.prototype.beginResume,
		holdText: source.read(HOLD),
		targets: source.targets,
	};
}

/** "settled" when `promise` settles before the next macrotask (setImmediate runs after every queued microtask), else "pending". */
const state = (promise: Promise<unknown>) => Promise.race([
	promise.then(() => "settled", () => "settled"),
	new Promise<string>((resolve) => setImmediate(() => resolve("pending"))),
]);
const keys = (hold: Hold) => hold.holds.map((record) => record.key);
const FENCE = { key: "run_fence:task:st_child", data: { runRef: { kind: "task", id: "st_child" } } };

function ledger(Hold: HoldClass): Hold {
	return new Hold([], false, () => {}, () => {}, () => {});
}
/** A Stop as RunHolds.stamp and the run pause controller record it: a session hold, then the child's run fence. */
function stop(hold: Hold, localSeq: number): void {
	hold.addHold("session_hold", { key: `session_hold:${localSeq}`, data: { localSeq } });
	hold.addHold("run_fence", FENCE);
}
/** A release in flight for the first Stop, and the holds of a newer Stop added after it. */
function newerStop(Hold: HoldClass): Hold {
	const hold = ledger(Hold);
	stop(hold, 1);
	hold.releaseAll("resume_session");
	stop(hold, 3);
	return hold;
}

/** A wait loop that never yields (its signal is already settled while the barrier stays up) spins on microtasks forever. */
const SPIN_LIMIT = 100;

/** The members beginResume uses; `_resumeOnce` releases as _resumeAfterStop does and records what it found. */
function session(hold: Hold) {
	const calls: { releasing: boolean; before: string[]; left: string[] }[] = [];
	const admitted: string[] = [];
	let waits = 0;
	const watched = new Proxy(hold, {
		get(target, key) {
			if (key === "releaseSettled") return () => {
				if (++waits > SPIN_LIMIT) throw new Error("resume_wait_spins");
				return target.releaseSettled();
			};
			const value: unknown = Reflect.get(target, key, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	const self: Record<string, unknown> = {
		_engineTurnHold: watched,
		_humanInputAdmitted: (kind: string) => { admitted.push(kind); },
		_resumeEffects: new Map(),
		externalAdmission: { beginInput: () => ({ accepted() {}, end() {} }) },
		async _resumeOnce() {
			const releasing = hold.releasing;
			const before = keys(hold);
			hold.releaseAll("resume_session");
			calls.push({ releasing, before, left: keys(hold) });
			return { answer: { resumed: true }, settled: Promise.resolve() };
		},
	};
	return { self, calls, admitted };
}
const NEWER_RELEASED = [{ releasing: false, before: ["session_hold:3", FENCE.key], left: [] }];

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a Resume for a newer Stop waits for the release in flight, then releases the newer holds (aborted resume turn)",
		async run({ Hold, beginResume }) {
			const hold = newerStop(Hold);
			const { self, calls, admitted } = session(hold);
			const resume = beginResume.call(self, {});
			strictEqual(await state(resume), "pending");
			deepStrictEqual(calls, []);
			deepStrictEqual(admitted, ["resume"]);
			// The newer Stop aborted the first resume turn, so its settlement rejects the input and lowers the barrier.
			hold.rejectInput();
			strictEqual(await state(resume), "settled");
			deepStrictEqual(calls, NEWER_RELEASED);
			strictEqual((await resume).answer.resumed, true);
		},
	},
	{
		name: "a Resume for a newer Stop also goes on when the release in flight finishes its delivered turn",
		async run({ Hold, beginResume }) {
			const hold = newerStop(Hold);
			const { self, calls } = session(hold);
			const resume = beginResume.call(self, { mode: "continue" });
			strictEqual(await state(resume), "pending");
			hold.finish();
			strictEqual(await state(resume), "settled");
			deepStrictEqual(calls, NEWER_RELEASED);
		},
	},
	{
		name: "releaseSettled is pending while a release is in flight and settles at each settle point",
		async run({ Hold }) {
			const hold = ledger(Hold);
			strictEqual(typeof hold.releaseSettled, "function");
			strictEqual(await state(hold.releaseSettled()), "settled");
			for (const settle of ["abandonRelease", "rejectInput", "finish"] as const) {
				stop(hold, 10);
				hold.releaseAll("resume_session");
				strictEqual(hold.releasing, true, settle);
				const settled = hold.releaseSettled();
				strictEqual(await state(settled), "pending", settle);
				hold[settle]();
				strictEqual(hold.releasing, false, settle);
				strictEqual(await state(settled), "settled", settle);
				strictEqual(await state(hold.releaseSettled()), "settled", settle);
				// abandonRelease gives the released holds back (unchanged behavior); clear them for the next round.
				hold.releaseAll("resume_session");
				hold.finish();
				deepStrictEqual(keys(hold), [], settle);
			}
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a Resume during a release with no newer hold does not wait (it joins that release)",
		async run({ Hold, beginResume }) {
			const hold = ledger(Hold);
			stop(hold, 1);
			hold.releaseAll("resume_session");
			const { self, calls } = session(hold);
			strictEqual(await state(beginResume.call(self, {})), "settled");
			deepStrictEqual(calls, [{ releasing: true, before: [], left: [] }]);
		},
	},
	{
		name: "a Resume with no release in flight releases at once",
		async run({ Hold, beginResume }) {
			const hold = ledger(Hold);
			stop(hold, 1);
			const { self, calls } = session(hold);
			strictEqual(await state(beginResume.call(self, {})), "settled");
			deepStrictEqual(calls, [{ releasing: false, before: ["session_hold:1", FENCE.key], left: [] }]);
		},
	},
	{
		name: "a peer's Resume (unlessStopped, or of an interrupted run) reaches upstream's own answer without a wait and is no person's input",
		async run({ Hold, beginResume }) {
			for (const request of [{ unlessStopped: true }, { mode: "interrupted", unlessStopped: true, expectedSeq: 1 }, { mode: "interrupted" }]) {
				const { self, calls, admitted } = session(newerStop(Hold));
				strictEqual(await state(beginResume.call(self, request)), "settled", JSON.stringify(request));
				strictEqual(calls.length, 1);
				strictEqual(calls[0]!.releasing, true);
				deepStrictEqual(admitted, []);
			}
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes agent-session.ts and engine-turn-hold.ts only, and every settle point lowers the barrier through lowerBarrier",
		run({ holdText, targets }) {
			deepStrictEqual(targets, [SESSION, HOLD]);
			const count = (code: string) => holdText.split("\n").filter((line) => line.trim() === code).length;
			strictEqual(count("this.releaseBarrier = false;"), 1);
			strictEqual(count("this.lowerBarrier();"), 3);
		},
	},
];

/** Context and removed lines in a region are not mutated: the mutation test keeps the added lines only. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+		if (request.mode !== "interrupted" && !request.unlessStopped) {', lines: 2 },
	{ file: PATCH, anchor: "+			while (this._engineTurnHold.releasing && this._engineTurnHold.held)", lines: 2 },
	{ file: PATCH, anchor: "+		this.barrierLowered = Promise.withResolvers<void>();", lines: 1 },
	{ file: PATCH, anchor: "+		return this.barrierLowered?.promise ?? Promise.resolve();", lines: 1 },
	{ file: PATCH, anchor: "+	private lowerBarrier(): void {", lines: 3 },
	{ file: PATCH, anchor: " 	abandonRelease(): void {", lines: 3 },
	{ file: PATCH, anchor: " 	rejectInput(): void {", lines: 3 },
	{ file: PATCH, anchor: ' 		this.consume("goal");', lines: 4 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
const WAIT = /while \(this\._engineTurnHold\.releasing && this\._engineTurnHold\.held\)/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "person-input-not-announced", pattern: /this\._humanInputAdmitted\("resume"\);/g, replace: () => "" },
	{ name: "wait-skipped", pattern: WAIT, replace: () => "while (false)" },
	{ name: "newer-hold-check-dropped", pattern: WAIT, replace: () => "while (this._engineTurnHold.releasing)" },
	{ name: "wait-replaced-by-break", pattern: /await this\._engineTurnHold\.releaseSettled\(\);/g, replace: () => "break;" },
	{ name: "signal-not-created", pattern: /Promise\.withResolvers<void>\(\)/g, replace: () => "undefined" },
	{ name: "signal-not-returned", pattern: /this\.barrierLowered\?\.promise \?\? /g, replace: () => "" },
	{ name: "signal-not-resolved", pattern: /this\.barrierLowered\?\.resolve\(\);/g, replace: () => "" },
	{ name: "settle-point-skips-signal", pattern: /this\.lowerBarrier\(\);/g, replace: () => "this.releaseBarrier = false;" },
];
