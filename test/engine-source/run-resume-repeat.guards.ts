import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 448: the run-resume-repeat patch, engine side. A parent's `resume_for_run` released its child, but the answer waited
// behind the child's compaction for longer than the parent waits (30 s), and every retry was refused as `not_held`, so the
// parent's record of the child stayed paused for good. The guards run the real hold ledger and AgentSession.resumeForRun.
// The OMO side is omo-run-resume-repeat; test/contract/handoff-paused-child.contract.test.ts holds the whole way.
const NAME = "run-resume-repeat";
const PATCH = patchFile("senpi", NAME);
const CORE = "packages/coding-agent/src/core";
const SESSION = CORE + "/agent-session.ts";
const HOLDS = CORE + "/run-holds.ts";
const LEDGER = CORE + "/engine-turn-hold.ts";
const PROVENANCE = CORE + "/agent-abort-provenance.ts";

type Release = { released: boolean; reason?: string; otherHoldLive?: boolean; repeated?: boolean; turnId?: string };
type Request = { readonly parentSessionId: string; readonly parentPauseSeq: number; readonly childSeqCutoff: number };
interface Ledger {
	readonly holds: readonly { readonly kind: string; readonly key: string }[];
	readonly attended: boolean;
	start(): void;
	addHold(kind: string, opts?: { key?: string }): void;
}
type LedgerClass = new (entries: unknown[], unattended: boolean, append: () => void, notify: () => void, emit: () => void) => Ledger;
interface Holds {
	inherit(owner: { parentSessionId: string; parentPauseSeq: number; runRef: { kind: string; id: string } }): { readonly childSeq: number };
	stamp(): void;
	releaseInherited(request: Request): Release;
}
type EndEvent = { aborted?: boolean; abortSource?: string };
/** Who aborted a run, as its `agent_end` says it. */
interface Provenance {
	readonly currentSource: string | undefined;
	join(source: string, isStreaming: boolean): { abortCurrentAgent: boolean; userOwned: boolean };
	beginAgentEnd(messages: readonly unknown[], willRetry: boolean, abortedWithoutSource: boolean): EndEvent;
	endAgentEnd(event: EndEvent): void;
	takeLateUserJoin(): boolean;
	closeAgentEndBoundary(): void;
}
export interface Modules {
	readonly Provenance: new () => Provenance;
	readonly RunHolds: new (ledger: Ledger) => Holds;
	readonly Ledger: LedgerClass;
	readonly resumeForRun: (this: Record<string, unknown>, request: Request) => Promise<Release>;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", NAME, options);
	const modules = await importPlaced(source, [SESSION, HOLDS, LEDGER, PROVENANCE]);
	return {
		Provenance: modules[PROVENANCE]!.AgentAbortProvenance as Modules["Provenance"],
		RunHolds: modules[HOLDS]!.RunHolds as Modules["RunHolds"],
		Ledger: modules[LEDGER]!.EngineTurnHold as LedgerClass,
		resumeForRun: (modules[SESSION]!.AgentSession as { prototype: { resumeForRun: Modules["resumeForRun"] } }).prototype.resumeForRun,
		targets: source.targets,
	};
}

const RUN = { kind: "task", id: "st_child" };
const PAUSE = 3;
const owner = (parentPauseSeq = PAUSE) => ({ parentSessionId: "parent", parentPauseSeq, runRef: RUN });
const quiet = () => {};

/** A child its parent paused; `release` is the parent's Resume of that pause. */
function child(m: Modules) {
	const ledger = new m.Ledger([], false, quiet, quiet, quiet);
	const holds = new m.RunHolds(ledger);
	const { childSeq } = holds.inherit(owner());
	return { ledger, holds, release: (over: Partial<Request> = {}) => holds.releaseInherited({ parentSessionId: "parent", parentPauseSeq: PAUSE, childSeqCutoff: childSeq, ...over }) };
}

type Turn = { readonly turnId?: string; readonly delivered: Promise<unknown> };
const REQUEST: Request = { parentSessionId: "parent", parentPauseSeq: PAUSE, childSeqCutoff: 1 };
/** A session whose hold book gives `answers` one after the other, and whose resume turn starts when `turn` resolves. */
function session(m: Modules, answers: readonly Release[], over: Record<string, unknown> = {}) {
	const queue = [...answers];
	const turn = Promise.withResolvers<Turn>();
	const warned: string[] = [];
	let starts = 0;
	const self: Record<string, unknown> = {
		_runHolds: { releaseInherited: () => queue.shift() }, _engineTurnHold: { isHeld: () => false, attend: quiet, release: quiet }, externalAdmission: { turnEpoch: 5 },
		_sessionLogger: { warn: (event: string) => { warned.push(event); } }, _startResumeTurn: () => { starts++; return turn.promise; }, ...over,
	};
	return { turn, warned, starts: () => starts, resume: (request = REQUEST) => m.resumeForRun.call(self, request) };
}
const RELEASED: Release = { released: true, otherHoldLive: false };
const REPEATED: Release = { ...RELEASED, repeated: true };
const started = (turnId: string): Turn => ({ turnId, delivered: Promise.resolve(true) });

/** Runs `use` with timers that fire at once or never. A wait that is not well under the parent's 30 s fails. */
async function withTimers<T>(fire: boolean, use: () => Promise<T>): Promise<T> {
	const { setTimeout: set, clearTimeout: clear } = globalThis;
	globalThis.setTimeout = ((run: () => void, ms = 0) => { ok(ms > 0 && ms <= 15_000, `waits ${ms} ms`); if (fire) run(); return 0; }) as unknown as typeof setTimeout;
	globalThis.clearTimeout = quiet;
	try { return await use(); } finally { Object.assign(globalThis, { setTimeout: set, clearTimeout: clear }); }
}
/** The value of `promise`, or a text when nothing that is already due settles it (setImmediate runs after every queued microtask). */
const now = <T>(promise: Promise<T>) => Promise.race([promise, new Promise<string>((resolve) => setImmediate(() => resolve("no answer yet")))]);

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the same release asked again is a release, another parent's or another pause's is not", run(m) {
		const c = child(m);
		deepStrictEqual(c.release(), RELEASED);
		deepStrictEqual(c.release(), REPEATED);
		deepStrictEqual(c.release({ parentPauseSeq: 4 }), { released: false, reason: "not_held" });
		deepStrictEqual(c.release({ parentSessionId: "other" }), { released: false, reason: "not_held" });
	} },
	{ name: "a Stop since the release is never reported as released", run(m) {
		const c = child(m);
		c.release();
		c.holds.stamp();
		deepStrictEqual(c.release(), { released: true, otherHoldLive: true, repeated: true });
		strictEqual(c.ledger.holds.length, 1, "the Stop stays");
	} },
	{ name: "the child answers in time when its resume turn waits behind a compaction, and a repeat joins that turn", async run(m) {
		const c = session(m, [RELEASED, REPEATED]);
		deepStrictEqual(await withTimers(true, () => now(c.resume())), RELEASED, "no turn id: the turn starts later");
		const again = withTimers(false, () => c.resume());
		c.turn.resolve(started("7"));
		deepStrictEqual([await again, c.starts()], [{ ...RELEASED, turnId: "7" }, 1]);
	} },
	{ name: "a repeat after a person resumed the child starts no turn", async run(m) {
		const c = session(m, [REPEATED]);
		deepStrictEqual([await withTimers(false, () => now(c.resume())), c.starts()], [{ ...RELEASED, turnId: "5" }, 0]);
	} },
	{ name: "the parent's Resume frees a child that a new host reopened, or an old one gave up, before anybody came", async run(m) {
		const reopened = (since: (holds: Holds, ledger: Ledger) => void = quiet) => {
			const ledger = new m.Ledger([], true, quiet, quiet, quiet);
			ledger.start();
			ledger.addHold("unattended", { key: "host-drain" });
			const holds = new m.RunHolds(ledger);
			const { childSeq } = holds.inherit(owner());
			since(holds, ledger);
			const c = session(m, [], { _runHolds: holds, _engineTurnHold: ledger });
			c.turn.resolve(started("7"));
			return {
				resume: () => withTimers(false, () => c.resume({ ...REQUEST, childSeqCutoff: childSeq })),
				state: () => [c.starts(), ledger.attended, ledger.holds.map((hold) => hold.key.split(":")[0]).sort()],
			};
		};
		const free = reopened();
		deepStrictEqual([await free.resume(), free.state()], [{ ...RELEASED, turnId: "7" }, [1, true, []]]);
		const stopped = reopened((holds) => holds.stamp());
		deepStrictEqual([await stopped.resume(), stopped.state()], [{ released: true, otherHoldLive: true }, [0, false, ["host-drain", "session_hold", "unattended"]]]);
		const paused = reopened((holds) => { holds.inherit(owner(8)); });
		deepStrictEqual([await paused.resume(), paused.state()], [{ released: false, reason: "stale" }, [0, false, ["host-drain", "inherited_hold", "unattended"]]]);
		const closing = reopened((_holds, ledger) => ledger.addHold("unattended", { key: "closing" }));
		deepStrictEqual([await closing.resume(), closing.state()], [{ released: true, otherHoldLive: true }, [0, true, ["closing"]]], "a child that is being closed starts nothing");
	} },
	{ name: "a hold that is still live, or a turn that did not start, is said", async run(m) {
		const held = session(m, [RELEASED], { _engineTurnHold: { isHeld: () => true, attend: quiet, release: quiet } });
		deepStrictEqual([await withTimers(false, () => held.resume()), held.starts()], [{ released: true, otherHoldLive: true }, 0]);
		const dropped = session(m, [RELEASED]);
		dropped.turn.resolve({ delivered: Promise.resolve(false) });
		deepStrictEqual(await withTimers(false, () => dropped.resume()), { released: true, otherHoldLive: true });
	} },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a first release starts its own turn, and a failed turn is logged", async run(m) {
		const c = session(m, [RELEASED], { _runResumeTurn: Promise.resolve(started("old")) });
		c.turn.resolve(started("8"));
		deepStrictEqual([await withTimers(false, () => c.resume()), c.starts()], [{ ...RELEASED, turnId: "8" }, 1]);
		const failing = session(m, [RELEASED]);
		failing.turn.resolve({ turnId: "9", delivered: Promise.reject(new Error("model")) });
		await withTimers(false, () => failing.resume());
		await new Promise((resolve) => setImmediate(resolve));
		deepStrictEqual(failing.warned, ["run_resume_settle_failed"]);
	} },
	{ name: "a refusal and a Stop start no turn", async run(m) {
		const refused = session(m, [{ released: false, reason: "wrong_parent" }]);
		deepStrictEqual([await refused.resume(), refused.starts()], [{ released: false, reason: "wrong_parent" }, 0]);
		const stopped = session(m, [{ released: true, otherHoldLive: true }]);
		deepStrictEqual([await stopped.resume(), stopped.starts()], [{ released: true, otherHoldLive: true }, 0]);
	} },
	{ name: "a child nobody paused, an older pause and a newer pause are refused", run(m) {
		const never = new m.RunHolds(new m.Ledger([], false, quiet, quiet, quiet));
		deepStrictEqual(never.releaseInherited(REQUEST), { released: false, reason: "not_held" });
		deepStrictEqual(child(m).release({ parentPauseSeq: 2 }), { released: false, reason: "stale" });
		const paused = child(m);
		paused.release();
		paused.holds.inherit(owner(8));
		deepStrictEqual(paused.release(), { released: false, reason: "stale" });
	} },
	// The 5.1.79 patch also kept a Stop that came just after a run's end from marking the next run. Upstream does that now (senpi#5870).
	{ name: "a Stop just after a run ended counts for that run and never for the next one", run(m) {
		const mark = ({ aborted, abortSource }: EndEvent) => [aborted, abortSource];
		/** One run that ends by itself; `during` and `after` are what happens while its agent_end goes out and before its boundary closes. */
		const run = (p: Provenance, during = quiet, after = quiet) => {
			const event = p.beginAgentEnd([], false, false);
			during();
			p.endAgentEnd(event);
			after();
			return event;
		};
		const p = new m.Provenance();
		let joined: unknown, source: unknown;
		const ended = run(p, undefined, () => { joined = p.join("user", false); source = p.currentSource; });
		deepStrictEqual([mark(ended), joined, source, p.takeLateUserJoin()], [[true, "user"], { abortCurrentAgent: false, userOwned: true }, "user", true]);
		p.closeAgentEndBoundary();
		deepStrictEqual([p.currentSource, mark(run(p))], [undefined, [undefined, undefined]], "the next run ended by itself");
		const early = new m.Provenance();
		const first = run(early, () => { early.join("user", false); });
		early.closeAgentEndBoundary();
		deepStrictEqual([mark(first), mark(run(early))], [[true, "user"], [undefined, undefined]]);
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the session's run Resume and its hold book", run: ({ targets }) => deepStrictEqual(targets, [SESSION, HOLDS]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+const RUN_RESUME_ANSWER_MS = 10_000;", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (repeated !== true) this._runResumeTurn = undefined;", lines: 33 },
	{ file: PATCH, anchor: "+\t\tif (refusal) return refusal.reason", lines: 1 },
	{ file: PATCH, anchor: "+\t\tthis.lastRelease = {", lines: 1 },
	{ file: PATCH, anchor: "+\t\tif (last?.parentSessionId !== request.parentSessionId", lines: 7 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "answers-too-late", pattern: /= 10_000;/g, replace: () => "= 40_000;" },
	{ name: "old-turn-kept", pattern: /if \(repeated !== true\)/g, replace: () => "if (repeated === true)" },
	{ name: "not-attended", pattern: /this\._engineTurnHold\.attend\(\);/g, replace: () => "" },
	{ name: "drain-hold-kept", pattern: /\["unattended", HOST_DRAIN_HOLD_KEY\]/g, replace: () => '["unattended"]' },
	{ name: "unattended-hold-kept", pattern: /\["unattended", HOST_DRAIN_HOLD_KEY\]/g, replace: () => "[HOST_DRAIN_HOLD_KEY]" },
	{ name: "live-hold-ignored", pattern: /if \(this\._engineTurnHold\.isHeld\(\)\)/g, replace: () => "if (false)" },
	{ name: "second-turn-for-a-repeat", pattern: /if \(repeated === true && this\._runResumeTurn === undefined\)/g, replace: () => "if (false)" },
	{ name: "repeat-starts-its-own", pattern: /if \(this\._runResumeTurn === undefined\) \{/g, replace: () => "if (true) {" },
	{ name: "dropped-turn-unsaid", pattern: /return started\.turnId === undefined/g, replace: () => "return started.turnId === null" },
	{ name: "repeat-refused", pattern: /refusal\.reason === "not_held" \? this\.repeatedRelease\(request\) : refusal/g, replace: () => "refusal" },
	{ name: "release-forgotten", pattern: /this\.lastRelease = \{[^}]*\};/g, replace: () => "" },
	{ name: "any-parent", pattern: /last\?\.parentSessionId !== request\.parentSessionId/g, replace: () => "last === undefined" },
	{ name: "any-pause", pattern: /last\.parentPauseSeq !== request\.parentPauseSeq/g, replace: () => "false" },
	{ name: "stop-unsaid", pattern: /hold\.kind === "session_hold"/g, replace: () => "false" },
];
