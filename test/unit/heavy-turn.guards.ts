import { expect } from "bun:test";
import type * as TurnModule from "../../src/heavy-turn.ts";
import type { GitRunner } from "../../src/heavy-turn.ts";
import type { Estimate } from "../../src/heavy-schedule.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 514 B: whose turn it is in the heavy-slot queue. Clocks, pids and git answers are given.

export interface Modules {
	readonly turn: typeof TurnModule;
}

const FILE = "src/heavy-turn.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export const RANK_DELAY_MS", lines: 2 },
	{ file: FILE, anchor: "export const GIT_LIMIT_MS", lines: 1 },
	...["turn", "overtakes", "mayBackfill", "changedFiles", "historyLine"].map((name) => ({ file: FILE, anchor: `export ${name === "changedFiles" ? "async " : ""}function ${name}(` })),
	{ file: FILE, anchor: "function backfillWindow(" },
];

export const NOW = Date.parse("2026-12-22T09:00:00.000Z");
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const known = (minutes: number, maxMinutes = minutes): Estimate => ({ ms: minutes * MIN, maxMs: maxMinutes * MIN, basis: { runs: 2 } });

/** A git that answers from a table of argument lines; every call must ask for no optional locks. */
function fakeGit(answers: Readonly<Record<string, string | null>>, calls: string[] = []): GitRunner {
	return async (cwd, args) => {
		expect([cwd, args[0]]).toEqual(["/repo", "--no-optional-locks"]);
		const line = args.slice(1).join(" ");
		calls.push(line);
		const answer = answers[line];
		return answer === undefined || answer === null ? { code: 128, stdout: "" } : { code: 0, stdout: answer };
	};
}
const TREE = { "rev-parse --is-inside-work-tree": "true\n" };
const DIFF = (base: string) => `diff --name-only --no-renames -z ${base} -- :/`;
const UNTRACKED = "ls-files --others --exclude-standard -z -- :/";

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "guards B: a run of no time backfills only inside a known window of the holders, even one of 1 ms", run: ({ turn: t }) => {
		const unknown = { claimedAt: NOW, estimate: null };
		const endsIn1ms = { claimedAt: NOW - 60 * MIN + 1, estimate: known(60) };
		expect([t.mayBackfill(known(0), [unknown], NOW), t.mayBackfill(known(0), [endsIn1ms], NOW)]).toEqual([false, true]);
	} },
	{ name: "the queue constants keep their decided values", run: ({ turn: t }) => {
		expect([t.RANK_DELAY_MS, t.BACKFILL_MARGIN]).toEqual([1_000, 1.25]);
	} },
	{ name: "the first in line claims as soon as it sees a usable slot", run: ({ turn: t }) => {
		expect(t.turn({ order: [7, 8], pid: 7, usable: true, freeSince: null, now: NOW })).toEqual({ position: 0, freeSince: NOW, claim: true });
	} },
	{ name: "rank r claims only after a slot was free for r seconds in a row", run: ({ turn: t }) => {
		const at = (freeSince: number) => t.turn({ order: [1, 2, 3], pid: 3, usable: true, freeSince, now: NOW });
		expect([at(NOW - 1_999), at(NOW - 2_000)]).toEqual([
			{ position: 2, freeSince: NOW - 1_999, claim: false }, { position: 2, freeSince: NOW - 2_000, claim: true },
		]);
	} },
	{ name: "a busy moment restarts the count", run: ({ turn: t }) => {
		const busy = t.turn({ order: [1, 2], pid: 2, usable: false, freeSince: NOW - 5_000, now: NOW });
		expect(busy).toEqual({ position: 1, freeSince: null, claim: false });
		expect(t.turn({ order: [1, 2], pid: 2, usable: true, freeSince: busy.freeSince, now: NOW + 500 })).toEqual({ position: 1, freeSince: NOW + 500, claim: false });
	} },
	{ name: "a waiter missing from the order goes last; a clock that went back restarts the count", run: ({ turn: t }) => {
		expect(t.turn({ order: [1, 2], pid: 9, usable: true, freeSince: NOW - 2_000, now: NOW })).toEqual({ position: 2, freeSince: NOW - 2_000, claim: true });
		expect(t.turn({ order: [1, 9], pid: 9, usable: true, freeSince: NOW + 60_000, now: NOW })).toEqual({ position: 1, freeSince: NOW, claim: false });
	} },
	{ name: "a claim that stepped back restarts the count: the first in line claims at once, the second waits its second", run: ({ turn: t }) => {
		const after = (pid: number, restart: boolean) => t.turn({ order: [1, 2], pid, usable: true, freeSince: NOW - 5_000, restart, now: NOW });
		expect([after(1, true), after(2, true), after(2, false).claim]).toEqual([
			{ position: 0, freeSince: NOW, claim: true }, { position: 1, freeSince: NOW, claim: false }, true,
		]);
	} },
	{ name: "changed files: a git call that does not answer in time counts as failed", run: async ({ turn: t }) => {
		const silent: GitRunner = () => new Promise(() => {});
		const started = performance.now();
		expect(await t.changedFiles("/repo", silent, 50)).toBeNull();
		expect(performance.now() - started).toBeLessThan(2_000);
		expect(t.GIT_LIMIT_MS).toBe(10_000);
	} },
	{ name: "each new holder that asked after me counts once; earlier and unknown requests do not", run: ({ turn: t }) => {
		const first = t.overtakes(NOW, new Set(), [
			{ pid: 1, startedAt: iso(NOW + 1) }, { pid: 2, startedAt: iso(NOW - 1) }, { pid: 3, startedAt: iso(NOW) }, { pid: 4, startedAt: null },
		]);
		expect(first.count).toBe(1);
		const again = t.overtakes(NOW, first.seen, [{ pid: 1, startedAt: iso(NOW + 1) }, { pid: 5, startedAt: iso(NOW + 9) }]);
		expect(again.count).toBe(1);
		expect(t.overtakes(NOW, again.seen, [{ pid: 1, startedAt: iso(NOW + 1) }, { pid: 5, startedAt: iso(NOW + 9) }]).count).toBe(0);
	} },
	{ name: "a reused pid is a new run", run: ({ turn: t }) => {
		const once = t.overtakes(NOW, new Set(), [{ pid: 1, startedAt: iso(NOW + 1) }]);
		expect(t.overtakes(NOW, once.seen, [{ pid: 1, startedAt: iso(NOW + 2) }]).count).toBe(1);
	} },
	{ name: "a waiter backfills when 1.25 x its longest run fits the longest remaining time", run: ({ turn: t }) => {
		const holders = [{ claimedAt: NOW - 10 * MIN, estimate: known(30) }, { claimedAt: NOW - 50 * MIN, estimate: known(40) }];
		expect([t.mayBackfill(known(10, 16), holders, NOW), t.mayBackfill(known(10, 16.01), holders, NOW)]).toEqual([true, false]);
	} },
	{ name: "a holder past its estimate counts as zero, not as unknown", run: ({ turn: t }) => {
		const holders = [{ claimedAt: NOW - 90 * MIN, estimate: known(30) }, { claimedAt: NOW, estimate: known(8) }];
		expect([t.mayBackfill(known(6.4), holders, NOW), t.mayBackfill(known(6.5), holders, NOW)]).toEqual([true, false]);
	} },
	{ name: "an unknown holder, an unknown waiter or an empty window never backfills", run: ({ turn: t }) => {
		const long = { claimedAt: NOW, estimate: known(60) };
		expect([
			t.mayBackfill(known(1), [long, { claimedAt: NOW, estimate: null }], NOW),
			t.mayBackfill(known(1), [long, { claimedAt: null, estimate: known(60) }], NOW),
			t.mayBackfill(null, [long], NOW),
			t.mayBackfill(known(0), [], NOW),
			t.mayBackfill(known(0), [{ claimedAt: NOW - 60 * MIN, estimate: known(60) }], NOW),
		]).toEqual([false, false, false, false, false]);
	} },
	{ name: "changed files: committed since the merge base with origin/dev and uncommitted, each once", run: async ({ turn: t }) => {
		const calls: string[] = [];
		const git = fakeGit({
			...TREE, "rev-parse --verify --quiet origin/dev^{commit}": "d\n", "merge-base HEAD origin/dev": "abc\n",
			[DIFF("abc")]: "a.ts\0b.ts\0", [UNTRACKED]: "b.ts\0c.ts\0",
		}, calls);
		expect(await t.changedFiles("/repo", git)).toBe(3);
		expect(calls.some((call) => call.includes("origin/HEAD"))).toBe(false);
	} },
	{ name: "changed files: origin/HEAD without origin/dev, and only uncommitted files without both", run: async ({ turn: t }) => {
		const head = fakeGit({
			...TREE, "rev-parse --verify --quiet origin/HEAD^{commit}": "h\n", "merge-base HEAD origin/HEAD": "def\n", [DIFF("def")]: "x\0", [UNTRACKED]: "",
		});
		const none = fakeGit({ ...TREE, [DIFF("HEAD")]: "x\0y\0", [UNTRACKED]: "z\0" });
		expect([await t.changedFiles("/repo", head), await t.changedFiles("/repo", none)]).toEqual([1, 3]);
	} },
	{ name: "changed files: null outside a git tree or when a git call fails", run: async ({ turn: t }) => {
		const answers = { ...TREE, "rev-parse --verify --quiet origin/dev^{commit}": "d\n", "merge-base HEAD origin/dev": "abc\n", [DIFF("abc")]: "a\0", [UNTRACKED]: "" };
		const without = (line: string) => fakeGit({ ...answers, [line]: null });
		expect(await Promise.all([
			t.changedFiles("/repo", fakeGit({ ...answers, "rev-parse --is-inside-work-tree": "false\n" })),
			t.changedFiles("/repo", without("rev-parse --is-inside-work-tree")),
			t.changedFiles("/repo", without("merge-base HEAD origin/dev")),
			t.changedFiles("/repo", without(DIFF("abc"))),
			t.changedFiles("/repo", without(UNTRACKED)),
			t.changedFiles("/repo", fakeGit(answers)),
		])).toEqual([null, null, null, null, null, 1]);
	} },
	{ name: "a finished run gives a history line with its times, exit and files", run: ({ turn: t }) => {
		const run = { kind: "test", key: "k1", requestedAt: NOW - 5_000, claimedAt: NOW - 3_000, endedAt: NOW, files: 4, exit: 3 } as const;
		expect(t.historyLine(run)).toEqual({ v: 1, kind: "test", key: "k1", ms: 3_000, waitMs: 2_000, exit: 3, at: iso(NOW), files: 4 });
		expect(t.historyLine({ ...run, files: null, exit: 0 })).toEqual({ v: 1, kind: "test", key: "k1", ms: 3_000, waitMs: 2_000, exit: 0, at: iso(NOW) });
	} },
	{ name: "a stopped run or a command without a key gives no history line; a clock step never gives a negative time", run: ({ turn: t }) => {
		const run = { kind: "test", key: "k1", requestedAt: NOW, claimedAt: NOW, endedAt: NOW, files: null, exit: 0 } as const;
		expect([t.historyLine({ ...run, exit: null }), t.historyLine({ ...run, key: null })]).toEqual([null, null]);
		expect(t.historyLine({ ...run, requestedAt: NOW + 10, endedAt: NOW - 10 })).toMatchObject({ ms: 0, waitMs: 0 });
	} },
	{ name: "improvement 741: a measured run keeps its memory and CPU beside its times, and nothing else without its key or its use", run: ({ turn: t }) => {
		const run = { kind: "test", key: "k1", requestedAt: NOW, claimedAt: NOW, endedAt: NOW, files: 2, exit: 1, cmd: "c1", use: { mem: 5, cpu: 0.4, outside: false } } as const;
		const plain = { v: 1, kind: "test", key: "k1", ms: 0, waitMs: 0, exit: 1, at: iso(NOW), files: 2 };
		expect(t.historyLine(run)).toEqual({ ...plain, cmd: "c1", mem: 5, cpu: 0.4 } as never);
		expect(t.historyLine({ ...run, use: { mem: 5, cpu: 0.4, outside: true } })).toEqual({ ...plain, cmd: "c1", mem: 5, cpu: 0.4, out: true } as never);
		expect([t.historyLine({ ...run, cmd: null }), t.historyLine({ ...run, use: null })]).toEqual([plain, plain] as never);
	} },
	{ name: "improvement 741: a stopped run leaves a line only when it was heavy already, and as a failure", run: ({ turn: t }) => {
		const stopped = (mem: number, key: string | null = "k1") => t.historyLine({ kind: "test", key, requestedAt: NOW, claimedAt: NOW, endedAt: NOW, files: null, exit: null, cmd: "c1", use: { mem, cpu: 1, outside: false } });
		expect([stopped(1024 ** 3), stopped(1024 ** 3 + 1)?.exit, stopped(1024 ** 3 + 1)?.mem, stopped(1024 ** 3 + 1, null)]).toEqual([null, 124, 1024 ** 3 + 1, null]);
	} },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ turn: await import(`${src}/heavy-turn.ts`) });
