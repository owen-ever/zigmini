import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { type Guard, type MutationOperator, type MutationRegion, RELATIONAL_FLIP } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// Bug 448: the run-resume-repeat patch. A parent's `resume_for_run` released its child, but the answer waited behind the child's
// compaction for longer than the parent waits (30 s), and every retry was refused as `not_held`, so the parent's record of the child
// stayed paused for good. End to end: test/contract/handoff-paused-child.contract.test.ts.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-run-resume-repeat.patch`;
const HOLDS = `${SENPI}/core/run-holds.js`;
const SESSION = `${SENPI}/core/agent-session.js`;
const PROVENANCE = `${SENPI}/core/agent-abort-provenance.js`;

type Release = { released: boolean; reason?: string; otherHoldLive?: boolean; repeated?: boolean; turnId?: string };
/** The real hold ledger (engine-turn-hold.js) and the run holds on it. */
interface Ledger { readonly holds: readonly { readonly kind: string }[]; readonly attended: boolean; start(): void; release(keys: readonly string[], cause: string): void }
type LedgerClass = new (entries: unknown[], unattended: boolean, append: () => void, notify: () => void, emit: () => void) => Ledger;
interface Holds {
	inherit(owner: { parentSessionId: string; parentPauseSeq: number; runRef: { kind: string; id: string } }): unknown;
	stamp(): void;
	releaseInherited(request: Record<string, unknown>): Release;
}
type EndEvent = { aborted?: boolean; abortSource?: string };
/** Who aborted a run, as its `agent_end` says it (agent-abort-provenance.js). */
interface Provenance {
	readonly currentSource: string | undefined;
	begin(source: string): boolean;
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
	readonly resumeForRun: (self: Record<string, unknown>, request: Record<string, unknown>, timer: (run: () => void) => void) => Promise<Release>;
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const holds = await importPlaced(patched, [HOLDS, PROVENANCE]);
	const session = patched.texts.get(SESSION);
	if (session === undefined) throw new Error(`engine_5179_patched_missing:${SESSION}`);
	const start = session.indexOf("    async resumeForRun(request) {");
	const method = session.slice(start, session.indexOf("\n    }\n", start) + "\n    }".length);
	const limit = /const RUN_RESUME_ANSWER_MS = ([\d_]+);/.exec(session)?.[1];
	if (start < 0 || limit === undefined) throw new Error("engine_5179_resume_for_run_missing");
	return {
		RunHolds: holds[HOLDS]!.RunHolds as Modules["RunHolds"],
		Provenance: holds[PROVENANCE]!.AgentAbortProvenance as Modules["Provenance"],
		Ledger: (await import(join(patched.candidate, SENPI, "core/engine-turn-hold.js")) as { EngineTurnHold: LedgerClass }).EngineTurnHold,
		resumeForRun: (self, request, timer) => {
			const compiled = new Function("RUN_RESUME_ANSWER_MS", "setTimeout", "clearTimeout", `return ({\n${method}\n}).resumeForRun;`)(
				Number(limit.replaceAll("_", "")), (run: () => void, ms: number) => { strictEqual(ms > 0 && ms <= 15_000, true, "well under the 30 s the parent waits"); timer(run); }, () => {},
			) as (this: unknown, request: unknown) => Promise<Release>;
			return compiled.call(self, request);
		},
		integrity: () => patched.integrity([HOLDS, SESSION, PROVENANCE, "omo-ai/plugin/extensions/omo-task.js"]),
	};
}

const RUN = { kind: "task", id: "st_child" };

/** A child paused by its parent's Stop number `pause`; `release` is the parent's Resume of that pause. */
function child(m: Modules, pause = 3) {
	const ledger = new m.Ledger([], false, () => {}, () => {}, () => {});
	const holds = new m.RunHolds(ledger);
	const inherit = (parentPauseSeq: number) => { holds.inherit({ parentSessionId: "parent", parentPauseSeq, runRef: RUN }); };
	inherit(pause);
	return { ledger, holds, inherit, release: (over: Record<string, unknown> = {}) => holds.releaseInherited({ parentSessionId: "parent", parentPauseSeq: pause, childSeqCutoff: 1, ...over }) };
}

function session(answers: readonly Release[], over: Record<string, unknown> = {}) {
	const queue = [...answers];
	const turn = Promise.withResolvers<{ turnId?: string; delivered: Promise<void> }>();
	let starts = 0;
	const self: Record<string, unknown> = {
		_runHolds: { releaseInherited: () => queue.shift() }, _engineTurnHold: { isHeld: () => false, attend() {}, release() {} }, externalAdmission: { turnEpoch: 5 }, _sessionLogger: { warn() {} },
		_startResumeTurn: () => { starts++; return turn.promise; }, ...over,
	};
	return { self, turn, starts: () => starts };
}
const NEVER = () => {};
const AT_ONCE = (run: () => void) => run();

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "448 the same release asked again is a release, another parent's or another pause's is not", run(m) {
		const c = child(m);
		deepStrictEqual(c.release(), { released: true, otherHoldLive: false });
		deepStrictEqual(c.release(), { released: true, otherHoldLive: false, repeated: true });
		deepStrictEqual(c.release({ parentPauseSeq: 4 }), { released: false, reason: "not_held" });
		deepStrictEqual(c.release({ parentSessionId: "other" }), { released: false, reason: "not_held" });
		deepStrictEqual(child(m).release({ parentPauseSeq: 2 }), { released: false, reason: "stale" });
		const never = new m.RunHolds(new m.Ledger([], false, () => {}, () => {}, () => {}));
		deepStrictEqual(never.releaseInherited({ parentSessionId: "parent", parentPauseSeq: 3, childSeqCutoff: 1 }), { released: false, reason: "not_held" }, "nothing was released before");
	} },
	{ name: "448 a Stop or a new pause since the release is never reported as released", run(m) {
		const stopped = child(m);
		stopped.release();
		stopped.holds.stamp();
		deepStrictEqual(stopped.release(), { released: true, otherHoldLive: true, repeated: true });
		strictEqual(stopped.ledger.holds.length, 1, "the Stop stays");
		const paused = child(m);
		paused.release();
		paused.inherit(8);
		deepStrictEqual(paused.release(), { released: false, reason: "stale" }, "a newer pause of the same parent");
	} },
	{ name: "448 the child answers in time when its resume turn waits behind a compaction, and a repeat joins that turn", async run(m) {
		const c = session([{ released: true, otherHoldLive: false }, { released: true, otherHoldLive: false, repeated: true }]);
		deepStrictEqual(await m.resumeForRun(c.self, {}, AT_ONCE), { released: true, otherHoldLive: false }, "no turn id: the turn starts later");
		const again = m.resumeForRun(c.self, {}, NEVER);
		c.turn.resolve({ turnId: "7", delivered: Promise.resolve() });
		deepStrictEqual([await again, c.starts()], [{ released: true, otherHoldLive: false, turnId: "7" }, 1]);
	} },
	{ name: "448 a new release starts its own turn, a repeat after a person's resume starts none", async run(m) {
		const c = session([{ released: true, otherHoldLive: false }], { _runResumeTurn: Promise.resolve({ turnId: "old", delivered: Promise.resolve() }) });
		c.turn.resolve({ turnId: "8", delivered: Promise.resolve() });
		deepStrictEqual([await m.resumeForRun(c.self, {}, NEVER), c.starts()], [{ released: true, otherHoldLive: false, turnId: "8" }, 1]);
		const warned: string[] = [];
		const failing = session([{ released: true, otherHoldLive: false }], { _sessionLogger: { warn: (event: string) => { warned.push(event); } } });
		failing.turn.resolve({ turnId: "9", delivered: Promise.reject(new Error("model")) });
		await m.resumeForRun(failing.self, {}, NEVER);
		await new Promise((resolve) => setImmediate(resolve));
		deepStrictEqual(warned, ["run_resume_settle_failed"], "a failed resume turn is logged, never unhandled");
		const person = session([{ released: true, otherHoldLive: false, repeated: true }]);
		deepStrictEqual([await m.resumeForRun(person.self, {}, NEVER), person.starts()], [{ released: true, otherHoldLive: false, turnId: "5" }, 0]);
	} },
	{ name: "448 the parent's Resume frees a child that a new host reopened before anybody came, and a Stop or a newer pause still holds it", async run(m) {
		const reopened = (since: (holds: Holds) => void = () => {}) => {
			const ledger = new m.Ledger([], true, () => {}, () => {}, () => {});
			ledger.start();
			const holds = new m.RunHolds(ledger);
			holds.inherit({ parentSessionId: "parent", parentPauseSeq: 3, runRef: RUN });
			since(holds);
			const c = session([], { _runHolds: holds, _engineTurnHold: ledger });
			c.turn.resolve({ turnId: "7", delivered: Promise.resolve() });
			const resume = () => m.resumeForRun(c.self, { parentSessionId: "parent", parentPauseSeq: 3, childSeqCutoff: 2 }, NEVER);
			return { resume, state: () => [c.starts(), ledger.attended, ledger.holds.map((hold) => hold.kind).sort()] };
		};
		const free = reopened();
		deepStrictEqual([await free.resume(), free.state()], [{ released: true, otherHoldLive: false, turnId: "7" }, [1, true, []]]);
		const stopped = reopened((holds) => holds.stamp());
		deepStrictEqual([await stopped.resume(), stopped.state()], [{ released: true, otherHoldLive: true }, [0, false, ["session_hold", "unattended"]]]);
		const paused = reopened((holds) => { holds.inherit({ parentSessionId: "parent", parentPauseSeq: 8, runRef: RUN }); });
		deepStrictEqual([await paused.resume(), paused.state()], [{ released: false, reason: "stale" }, [0, false, ["inherited_hold", "unattended"]]]);
	} },
	{ name: "448 a Stop just after a run ended counts for that run and never for the next one", run(m) {
		const mark = ({ aborted, abortSource }: EndEvent) => [aborted, abortSource];
		/** One run that ends by itself; `during` and `after` are what happens while its agent_end goes out and before its boundary closes. */
		const run = (p: Provenance, during = () => {}, after = () => {}) => {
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
		deepStrictEqual([mark(run(early, () => { early.join("user", false); })), mark(run(early))], [[true, "user"], [undefined, undefined]]);
		// The next run is already being ended by the system when the Stop comes: that run is the user's, too.
		const both = new m.Provenance();
		run(both, undefined, () => { both.join("system", true); both.join("user", true); });
		both.closeAgentEndBoundary();
		deepStrictEqual(mark(run(both)), [true, "user"]);
	} },
	{ name: "448 a refusal and a live hold start no turn and say so", async run(m) {
		const refused = session([{ released: false, reason: "wrong_parent" }]);
		deepStrictEqual([await m.resumeForRun(refused.self, {}, NEVER), refused.starts()], [{ released: false, reason: "wrong_parent" }, 0]);
		const stopped = session([{ released: true, otherHoldLive: true, repeated: true }]);
		deepStrictEqual([await m.resumeForRun(stopped.self, {}, NEVER), stopped.starts()], [{ released: true, otherHoldLive: true }, 0]);
		const held = session([{ released: true, otherHoldLive: false }], { _engineTurnHold: { isHeld: () => true, attend() {}, release() {} } });
		deepStrictEqual([await m.resumeForRun(held.self, {}, NEVER), held.starts()], [{ released: true, otherHoldLive: true }, 0]);
		const dropped = session([{ released: true, otherHoldLive: false }]);
		dropped.turn.resolve({ delivered: Promise.resolve() });
		deepStrictEqual(await m.resumeForRun(dropped.self, {}, NEVER), { released: true, otherHoldLive: true }, "the turn did not start");
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "448 the patch and the manifest name the same files and hashes", run: (m) => m.integrity() },
	...BEHAVIOR_GUARDS,
];

/** The added lines of agent-abort-provenance.js, run-holds.js and resumeForRun; the omo-task.js lines are bundled code the contract test runs. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "--- a/@code-yeongyu/senpi/dist/core/agent-abort-provenance.js", lines: 14 },
	{ file: PATCH, anchor: "--- a/@code-yeongyu/senpi/dist/core/agent-session.js", lines: 85 },
];

/** The default operators, and a dropped statement: apply-patch checks the line counts of a hunk, so an added line is only emptied. */
export const MUTATION_OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP, {
	name: "statement-dropped", pattern: /^\+ +(?!return|const|let)[\w.$?]+(?: = .+|\(.*\));$/g, replace: (match) => match.replace(/^(\+ +).*$/, "$1;"),
}];
/** Only added code is under test: a changed context line stops the patch from applying, a comment changes nothing. */
export const isCode = (line: string) => line.startsWith("+") && !/^\+\s*(?:\/\/|\*|\/\*)/.test(line);
