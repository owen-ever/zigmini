import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 459: the resume-release-barrier patch. A Stop's Resume releases the holds through EngineTurnHold.releaseAll, which
// raises a barrier until that release's resume turn settles (abandonRelease, rejectInput or finish). A newer Stop during
// that window adds new holds, and its Resume used to call releaseAll while the barrier was up: nothing was released, yet
// the answer was resumed: true. The patch makes beginResume wait for the release in flight, then release the new holds.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-resume-release-barrier.patch`;
const HOLD = `${SENPI}/core/engine-turn-hold.js`;
const SESSION = `${SENPI}/core/agent-session.js`;
const WAIT_LINE = "        while (this._engineTurnHold.releasing && this._engineTurnHold.held)";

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
type Answer = { readonly answer: { readonly resumed: boolean }; readonly settled: Promise<void> };
type Proto = { beginResume(this: Record<string, unknown>, request: { effectId?: string }): Promise<Answer> };
export interface Modules {
	readonly Hold: HoldClass;
	readonly proto: Proto;
	readonly integrity: () => void;
}

/**
 * The patched `beginResume` method text, compiled on its own. Importing agent-session.js loads the whole engine graph
 * (seconds in a cold mutation child); the method reads only `this` members, plus a module constant on the effectId
 * branch, which these guards do not take.
 */
function beginResumeOf(session: string): Proto["beginResume"] {
	const start = session.indexOf("    async beginResume(request) {");
	if (start < 0) throw new Error("engine_5179_begin_resume_missing");
	const method = session.slice(start, session.indexOf("\n    }\n", start) + "\n    }".length);
	return new Function(`return ({\n${method}\n}).beginResume;`)() as Proto["beginResume"];
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const modules = await importPlaced(patched, [HOLD]);
	const session = patched.texts.get(SESSION);
	if (session === undefined) throw new Error(`engine_5179_patched_missing:${SESSION}`);
	return {
		Hold: modules[HOLD]!.EngineTurnHold as HoldClass,
		proto: { beginResume: beginResumeOf(session) },
		integrity: () => {
			patched.integrity([SESSION, HOLD]);
			const start = session.indexOf("    async beginResume(request) {");
			const body = session.slice(start, session.indexOf("\n    }\n", start));
			strictEqual(body.split("\n").filter((line) => line === WAIT_LINE).length, 1);
			ok(body.indexOf(WAIT_LINE) < body.indexOf("const replayed"));
			ok(body.indexOf(WAIT_LINE) < body.indexOf("this.externalAdmission.beginInput()"));
			const hold = patched.texts.get(HOLD)!;
			// Only the constructor and lowerBarrier set the barrier down; every settle point goes through lowerBarrier.
			strictEqual(hold.split("\n").filter((line) => line.trim() === "this.releaseBarrier = false;").length, 2);
			strictEqual(hold.split("\n").filter((line) => line.trim() === "this.lowerBarrier();").length, 3);
		},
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

/** A wait loop that never yields (its signal is already settled while the barrier stays up) spins on microtasks forever. */
const SPIN_LIMIT = 100;

/** The members beginResume uses; `_resumeOnce` releases like _resumeAfterStop does and records what it found. */
function session(hold: Hold) {
	const calls: { releasing: boolean; before: string[]; left: string[] }[] = [];
	let waits = 0;
	const watched = new Proxy(hold, {
		get(target, key) {
			if (key === "releaseSettled") return () => {
				if (++waits > SPIN_LIMIT) throw new Error("resume_wait_spins");
				return target.releaseSettled();
			};
			const value = Reflect.get(target, key, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	});
	const self: Record<string, unknown> = {
		_engineTurnHold: watched,
		_humanInputAdmitted() {},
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
	return { self, calls };
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 a Resume for a newer Stop waits for the release in flight, then releases the newer holds (aborted resume turn)",
		async run({ Hold, proto }) {
			const hold = ledger(Hold);
			stop(hold, 1);
			hold.releaseAll("resume_session");
			stop(hold, 3);
			const { self, calls } = session(hold);
			const resume = proto.beginResume.call(self, {});
			strictEqual(await state(resume), "pending");
			deepStrictEqual(calls, []);
			// The newer Stop aborted the first resume turn, so its settlement rejects the input and lowers the barrier.
			hold.rejectInput();
			strictEqual(await state(resume), "settled");
			deepStrictEqual(calls, [{ releasing: false, before: ["session_hold:3", FENCE.key], left: [] }]);
			strictEqual((await resume).answer.resumed, true);
		},
	},
	{
		name: "5179 a Resume for a newer Stop also goes on when the release in flight finishes its delivered turn",
		async run({ Hold, proto }) {
			const hold = ledger(Hold);
			stop(hold, 1);
			hold.releaseAll("resume_session");
			stop(hold, 3);
			const { self, calls } = session(hold);
			const resume = proto.beginResume.call(self, {});
			strictEqual(await state(resume), "pending");
			hold.finish();
			strictEqual(await state(resume), "settled");
			deepStrictEqual(calls, [{ releasing: false, before: ["session_hold:3", FENCE.key], left: [] }]);
		},
	},
	{
		name: "5179 a Resume during a release with no newer hold does not wait (it joins that release as before)",
		async run({ Hold, proto }) {
			const hold = ledger(Hold);
			stop(hold, 1);
			hold.releaseAll("resume_session");
			const { self, calls } = session(hold);
			strictEqual(await state(proto.beginResume.call(self, {})), "settled");
			deepStrictEqual(calls, [{ releasing: true, before: [], left: [] }]);
		},
	},
	{
		name: "5179 a Resume with no release in flight releases at once",
		async run({ Hold, proto }) {
			const hold = ledger(Hold);
			stop(hold, 1);
			const { self, calls } = session(hold);
			strictEqual(await state(proto.beginResume.call(self, {})), "settled");
			deepStrictEqual(calls, [{ releasing: false, before: ["session_hold:1", FENCE.key], left: [] }]);
		},
	},
	{
		name: "5179 releaseSettled is pending while a release is in flight and settles at each settle point",
		async run({ Hold }) {
			const hold = ledger(Hold);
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
				// abandonRelease gives the released holds back (unchanged behaviour); clear them for the next round.
				hold.releaseAll("resume_session");
				hold.finish();
				deepStrictEqual(keys(hold), [], settle);
			}
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 resume-release-barrier patch binds agent-session.js and engine-turn-hold.js", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: `+${WAIT_LINE}`, lines: 2 },
	{ file: PATCH, anchor: "+        this.barrierLowered = Promise.withResolvers();", lines: 1 },
	{ file: PATCH, anchor: "+    lowerBarrier() {", lines: 4 },
	{ file: PATCH, anchor: "     abandonRelease() {", lines: 3 },
	{ file: PATCH, anchor: "     rejectInput() {", lines: 3 },
	{ file: PATCH, anchor: "         this.consume(\"goal\");", lines: 4 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
const WAIT = /^\+ {8}while \(this\._engineTurnHold\.releasing && this\._engineTurnHold\.held\)$/g;
const LOWER_CALL = /^\+ {8}this\.lowerBarrier\(\);$/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "wait-skipped", pattern: WAIT, replace: () => "+        while (false)" },
	{ name: "newer-hold-check-dropped", pattern: WAIT, replace: () => "+        while (this._engineTurnHold.releasing)" },
	{ name: "wait-replaced-by-break", pattern: /^\+ {12}await this\._engineTurnHold\.releaseSettled\(\);$/g, replace: () => "+            break;" },
	{ name: "signal-not-created", pattern: /^\+ {8}this\.barrierLowered = Promise\.withResolvers\(\);$/g, replace: () => "+        this.barrierLowered = undefined;" },
	{ name: "signal-not-resolved", pattern: /^\+ {8}this\.barrierLowered\?\.resolve\(\);$/g, replace: () => "+" },
	{ name: "barrier-kept-up", pattern: /^\+ {8}this\.releaseBarrier = false;$/g, replace: () => "+        this.releaseBarrier = true;" },
	{ name: "settle-point-skips-signal", pattern: LOWER_CALL, replace: () => "+        this.releaseBarrier = false;" },
];
