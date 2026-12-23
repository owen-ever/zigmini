import { expect } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as ScheduleModule from "../../src/heavy-schedule.ts";
import type { DurationLine, Waiter, WorkOrder } from "../../src/heavy-schedule.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 514 (with 596): the order of waiting heavy commands and their expected times. Clocks and files are given.

export interface Modules {
	readonly schedule: typeof ScheduleModule;
}

const FILE = "src/heavy-schedule.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export const SHORT_RATIO", lines: 13 },
	...["commandKey", "estimate", "estimateBySize", "rank", "schedule", "readDurations", "compactDurations", "waiterOf", "readRunOrder", "readWorkOrder"]
		.map((name) => ({ file: FILE, anchor: `export function ${name}(` })),
	...["bareCommand", "textKey"].map((name) => ({ file: FILE, anchor: `export function ${name}(` })),
	...["compareBase", "mayPass", "median", "durationOf", "measuredRuns"].map((name) => ({ file: FILE, anchor: `function ${name}(` })),
];

export const MIN = 60_000;
export const NOW = Date.parse("2026-12-22T09:00:00.000Z");
const NO_ORDER: WorkOrder = new Map();
/** Improvement 514 E: the pids that run alone; only a copy from before 514 E has any. */
const NONE_ALONE: ReadonlySet<number> = new Set();
const line = (minutes: number, change: Partial<DurationLine> = {}): DurationLine =>
	({ v: 1, kind: "test", key: `k${minutes}`, ms: minutes * MIN, waitMs: 0, exit: 0, at: "2026-12-21T00:00:00.000Z", ...change });
/** Two successful runs for each length, so a waiter with the key `k<minutes>` has that estimate. */
export const HISTORY: readonly DurationLine[] = [60, 30, 15.1, 15, 5, 4, 3, 1].flatMap((minutes) => [line(minutes), line(minutes)]);

/** A test command that queued `ago` minutes before NOW and is expected to take `minutes` (null: unknown). */
export function waiter(pid: number, ago: number, minutes: number | null, change: Partial<Waiter> = {}): Waiter {
	return { pid, kind: "test", startedAt: NOW - ago * MIN, key: minutes === null ? null : `k${minutes}`, files: null, passedBy: 0, ...change };
}

const pids = (s: Modules["schedule"], waiters: readonly Waiter[], order: WorkOrder = NO_ORDER, now = NOW) =>
	s.rank(waiters, HISTORY, now, order).map((ranked) => ranked.pid);

function inDir(body: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-schedule-"));
	try {
		body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "guards B: two requests of the same time and work age go by pid", run: ({ schedule: s }) => {
		expect(pids(s, [waiter(9, 5, null), waiter(3, 5, null)])).toEqual([3, 9]);
	} },
	{ name: "guards B: the work order keeps every positive pid, also one that starts with 1, and drops 0 and leading zeros", run: ({ schedule: s }) => inDir((dir) => {
		const entry = { startedAt: new Date(NOW).toISOString(), createdAt: null, priority: 0 };
		writeFileSync(join(dir, s.WORK_ORDER_FILE), JSON.stringify({ v: 1, waiters: { 0: entry, "012": entry, 12: entry, 1: entry } }));
		expect([...s.readWorkOrder(dir).keys()].sort((a, b) => a - b)).toEqual([1, 12]);
	}) },
	{ name: "guards B: a script name in a temp folder tells commands apart, the random part of a mktemp name does not", run: ({ schedule: s }) => {
		const key = (path: string) => s.commandKey(`bun ${path}`);
		expect([key("/tmp/a/b.c") === key("/tmp/q/b.c"), key("/tmp/a/b.c") === key("/tmp/a/d.c"), key("/tmp/run.qwxyz") === key("/tmp/run.abcde")])
			.toEqual([true, false, true]);
	} },
	{ name: "guards B: a history file of exactly the size limit stays; one byte more keeps the last lines", run: ({ schedule: s }) => inDir((dir) => {
		const file = join(dir, s.DURATIONS_FILE);
		const lines = Array.from({ length: 599 }, (_, i) => `${String(i).padEnd(436, "x")}\n`);
		const exact = lines.join("") + `${"y".repeat(s.HISTORY_MAX_BYTES - 599 * 437 - 1)}\n`;
		expect(Buffer.byteLength(exact)).toBe(s.HISTORY_MAX_BYTES);
		writeFileSync(file, exact);
		s.compactDurations(dir);
		const kept = readFileSync(file, "utf8");
		writeFileSync(file, `z${exact}`);
		s.compactDurations(dir);
		expect([kept === exact, readFileSync(file, "utf8").trimEnd().split("\n").length]).toEqual([true, s.HISTORY_KEEP]);
	}) },
	{ name: "the order constants keep their decided values", run: ({ schedule: s }) => {
		expect([s.SHORT_RATIO, s.MAX_OVERTAKES, s.MAX_OVERTAKE_WAIT_MS, s.TIE_WINDOW_MS, s.MS_PER_CHANGED_FILE, s.HISTORY_RUNS, s.MIN_HISTORY_RUNS,
			s.HISTORY_MAX_BYTES, s.HISTORY_KEEP, s.MEASURED_KEEP]).toEqual([0.25, 4, 3_600_000, 1_000, 26_000, 5, 2, 262_144, 500, 500]);
	} },
	{ name: "a command key ignores an alarm wrapper and temp folders, and keeps script names", run: ({ schedule: s }) => {
		const key = s.commandKey("bunx tsc --noEmit");
		expect(key).toMatch(/^[0-9a-f]{16}$/);
		expect(s.commandKey("perl -e alarm shift; exec @ARGV 900 bunx tsc --noEmit")).toBe(key);
		expect(s.commandKey('/usr/bin/perl -e alarm shift; exec @ARGV or die "exec failed" 1500 bunx tsc --noEmit')).toBe(key);
		expect(s.commandKey("bunx tsc")).not.toBe(key);
		const script = s.commandKey("sh /tmp/a1/run.sh --out /var/folders/x/T/q1");
		expect(s.commandKey("sh /private/tmp/b2/c/run.sh --out /private/var/folders/y/T/q2")).toBe(script);
		expect(s.commandKey("sh /tmp/a1/other.sh --out /var/folders/x/T/q1")).not.toBe(script);
		expect(s.commandKey("sh ~/work/tmp/a/run.sh")).not.toBe(s.commandKey("sh ~/work/tmp/b/run.sh"));
	} },
	{ name: "a cut command text has no key", run: ({ schedule: s }) => {
		expect([s.commandKey("bun test test/unit/a.test.ts…"), s.commandKey("bun test … test/unit/a.test.ts") === null]).toEqual([null, false]);
	} },
	{ name: "an estimate is the median of the last five successful runs of the same command", run: ({ schedule: s }) => {
		const runs = [99, 10, 11, 12, 13, 50].map((minutes) => line(minutes, { key: "k" }));
		expect(s.estimate(runs, "test", "k")).toEqual({ ms: 12 * MIN, maxMs: 50 * MIN, basis: { runs: 5 } });
		expect(s.estimate([...runs, line(1, { key: "k", exit: 1 }), line(1, { key: "other" }), line(1, { key: "k", kind: "build" })], "test", "k")!.ms).toBe(12 * MIN);
	} },
	{ name: "two runs give their middle and one run gives no estimate", run: ({ schedule: s }) => {
		const two = [line(10, { key: "k" }), line(20, { key: "k" })];
		expect(s.estimate(two, "test", "k")).toEqual({ ms: 15 * MIN, maxMs: 20 * MIN, basis: { runs: 2 } });
		expect([s.estimate(two.slice(1), "test", "k"), s.estimate(two, "test", null)]).toEqual([null, null]);
	} },
	{ name: "a mutation run is estimated from its changed files, other kinds are not", run: ({ schedule: s }) => {
		expect(s.estimateBySize("mutation", 3)).toEqual({ ms: 78_000, maxMs: 78_000, basis: { files: 3 } });
		expect([s.estimateBySize("mutation", 0), s.estimateBySize("mutation", null), s.estimateBySize("test", 3)]).toEqual([null, null, null]);
	} },
	{ name: "the changed files win over the history; without them the history is used", run: ({ schedule: s }) => {
		const history = [...HISTORY, line(9, { kind: "mutation", key: "m" }), line(9, { kind: "mutation", key: "m" })];
		const of = (files: number | null) => s.rank([waiter(1, 1, null, { kind: "mutation", key: "m", files })], history, NOW, NO_ORDER)[0]!.estimate;
		expect([of(2)!.ms, of(null)!.ms]).toEqual([52_000, 9 * MIN]);
	} },
	{ name: "waiters go in request order when none is significantly shorter", run: ({ schedule: s }) => {
		expect(pids(s, [waiter(1, 5, 4), waiter(2, 20, 4), waiter(3, 10, 5)])).toEqual([2, 3, 1]);
		expect(pids(s, [waiter(1, 5, null), waiter(2, 20, null)])).toEqual([2, 1]);
	} },
	{ name: "the operator's examples: 4 minutes goes before an earlier 60, 30 minutes does not", run: ({ schedule: s }) => {
		expect(pids(s, [waiter(1, 20, 60), waiter(2, 5, 4)])).toEqual([2, 1]);
		expect(pids(s, [waiter(1, 20, 60), waiter(2, 5, 30)])).toEqual([1, 2]);
		expect([pids(s, [waiter(1, 20, 60), waiter(2, 5, 15)]), pids(s, [waiter(1, 20, 60), waiter(2, 5, 15.1)])]).toEqual([[2, 1], [1, 2]]);
	} },
	{ name: "an unknown time neither passes nor is passed", run: ({ schedule: s }) => {
		expect([pids(s, [waiter(1, 20, null), waiter(2, 5, 1)]), pids(s, [waiter(1, 20, 60), waiter(2, 5, null)])]).toEqual([[1, 2], [1, 2]]);
		expect(pids(s, [waiter(1, 30, 60), waiter(2, 20, null), waiter(3, 5, 1)])).toEqual([1, 2, 3]);
	} },
	{ name: "a short command passes every longer one before it until one it may not pass", run: ({ schedule: s }) => {
		expect(pids(s, [waiter(1, 40, 3), waiter(2, 30, 60), waiter(3, 20, 30), waiter(4, 5, 4)])).toEqual([1, 4, 2, 3]);
	} },
	{ name: "five short commands at once: only four go ahead of a long one", run: ({ schedule: s }) => {
		const burst = [2, 3, 4, 5, 6].map((pid) => waiter(pid, 10 - pid, 4));
		expect(pids(s, [waiter(1, 20, 60), ...burst])).toEqual([2, 3, 4, 5, 1, 6]);
	} },
	{ name: "earlier overtakes count toward the same limit", run: ({ schedule: s }) => {
		const burst = [2, 3, 4, 5, 6].map((pid) => waiter(pid, 10 - pid, 4));
		expect(pids(s, [waiter(1, 20, 60, { passedBy: 3 }), ...burst])).toEqual([2, 1, 3, 4, 5, 6]);
		expect(pids(s, [waiter(1, 20, 60, { passedBy: 4 }), ...burst])).toEqual([1, 2, 3, 4, 5, 6]);
	} },
	{ name: "after an hour of waiting a command is passed no more", run: ({ schedule: s }) => {
		const long = waiter(1, 0, 60, { startedAt: NOW - s.MAX_OVERTAKE_WAIT_MS }), short = waiter(2, 5, 1);
		expect([pids(s, [long, short]), pids(s, [long, short], NO_ORDER, NOW - 1)]).toEqual([[1, 2], [2, 1]]);
	} },
	{ name: "requests of one second go by the age of their work, then by time and pid", run: ({ schedule: s }) => {
		const at = (pid: number, ms: number) => waiter(pid, 0, null, { startedAt: NOW - 10_000 + ms });
		const waiters = [at(1, 0), at(2, 500), at(3, 999), at(4, 1_000), at(5, 200), at(6, 200)];
		const order: WorkOrder = new Map(([[1, 300], [2, 100], [3, 200], [4, 1]] as const).map(([pid, createdAt]) =>
			[pid, { startedAt: waiters.find((w) => w.pid === pid)!.startedAt, createdAt, priority: null }]));
		expect(pids(s, waiters, order)).toEqual([2, 3, 1, 5, 6, 4]);
	} },
	{ name: "the operator's order goes first, whatever the length or the limits", run: ({ schedule: s }) => {
		const waiters = [waiter(1, 90, 60, { passedBy: 4 }), waiter(2, 20, 1), waiter(3, 10, 60), waiter(4, 5, 60), waiter(5, 1, 30)];
		const first = (pid: number, priority: number) => [pid, { startedAt: waiters[pid - 1]!.startedAt, createdAt: null, priority }] as const;
		expect(pids(s, waiters, new Map([first(5, 0), first(4, 1), first(3, 1)]))).toEqual([5, 3, 4, 1, 2]);
	} },
	{ name: "an entry of an earlier process with the same pid does not count", run: ({ schedule: s }) => {
		const waiters = [waiter(1, 20, 60), waiter(2, 10, 60)];
		expect(pids(s, waiters, new Map([[2, { startedAt: NOW - 11 * MIN, createdAt: null, priority: 0 }]]))).toEqual([1, 2]);
	} },
	{ name: "waiters start as slots free, each with the run it waits for as its basis", run: ({ schedule: s }) => {
		const holder = { pid: 9, kind: "test", claimedAt: NOW - 50 * MIN, estimate: { ms: 60 * MIN, maxMs: 60 * MIN, basis: { runs: 5 } } };
		const ranked = s.rank([waiter(1, 20, 5), waiter(2, 10, null), waiter(3, 5, 1)], HISTORY, NOW, NO_ORDER);
		expect(s.schedule([holder], ranked, 2, () => 2, NOW, NONE_ALONE)).toEqual({
			ends: new Map([[9, NOW + 10 * MIN]]),
			waiters: [
				{ pid: 1, position: 1, expectedStart: NOW, basis: null },
				{ pid: 2, position: 2, expectedStart: NOW + 5 * MIN, basis: { runs: 2 } },
				{ pid: 3, position: 3, expectedStart: NOW + 10 * MIN, basis: { runs: 5 } },
			],
		});
	} },
	{ name: "a start that needs an unknown end stays unknown", run: ({ schedule: s }) => {
		const unknown = { pid: 9, kind: "test", claimedAt: NOW, estimate: null };
		const old = { pid: 8, kind: "test", claimedAt: null, estimate: { ms: MIN, maxMs: MIN, basis: { runs: 2 } } };
		const late = { pid: 7, kind: "test", claimedAt: NOW - 2 * MIN, estimate: { ms: 2 * MIN, maxMs: 2 * MIN, basis: { runs: 2 } } };
		const result = s.schedule([unknown, old, late], s.rank([waiter(1, 5, 1)], HISTORY, NOW, NO_ORDER), 3, () => 3, NOW, NONE_ALONE);
		expect(result).toEqual({ ends: new Map([[9, null], [8, null], [7, null]]), waiters: [{ pid: 1, position: 1, expectedStart: null, basis: null }] });
	} },
	{ name: "a full kind lets the next waiter use the free slot", run: ({ schedule: s }) => {
		const android = { pid: 9, kind: "android", claimedAt: NOW, estimate: { ms: 4 * MIN, maxMs: 4 * MIN, basis: { runs: 3 } } };
		const ranked = s.rank([waiter(1, 20, null, { kind: "android" }), waiter(2, 10, 60)], HISTORY, NOW, NO_ORDER);
		const cap = (kind: string) => kind === "android" ? 1 : 2;
		expect(s.schedule([android], ranked, 2, cap, NOW, NONE_ALONE).waiters.map((w) => [w.pid, w.expectedStart])).toEqual([[1, NOW + 4 * MIN], [2, NOW]]);
	} },
	{ name: "no start is expected while the total is zero, and holders over a lower total must end first", run: ({ schedule: s }) => {
		const run = (pid: number, minutes: number) => ({ pid, kind: "test", claimedAt: NOW, estimate: { ms: minutes * MIN, maxMs: minutes * MIN, basis: { runs: 2 } } });
		const ranked = s.rank([waiter(1, 5, 1)], HISTORY, NOW, NO_ORDER);
		expect(s.schedule([], ranked, 0, () => 0, NOW, NONE_ALONE).waiters[0]!.expectedStart).toBeNull();
		expect(s.schedule([], s.rank([waiter(1, 5, null, { kind: "mutation", files: 1 })], HISTORY, NOW, NO_ORDER), 0, () => 0, NOW, new Set([1])).waiters[0]!.expectedStart).toBeNull();
		expect(s.schedule([run(8, 3), run(9, 6)], ranked, 1, () => 1, NOW, NONE_ALONE).waiters[0]!.expectedStart).toBe(NOW + 6 * MIN);
	} },
	{ name: "an older copy's exclusive run starts only on an empty pool, runs alone, and holds back the commands behind it", run: ({ schedule: s }) => {
		const test = { pid: 9, kind: "test", claimedAt: NOW - 50 * MIN, estimate: { ms: 60 * MIN, maxMs: 60 * MIN, basis: { runs: 5 } } };
		const ranked = s.rank([waiter(1, 20, null, { kind: "mutation", files: 10 }), waiter(2, 10, 5)], HISTORY, NOW, NO_ORDER);
		expect(s.schedule([test], ranked, 3, () => 3, NOW, new Set([1])).waiters).toEqual([
			{ pid: 1, position: 1, expectedStart: NOW + 10 * MIN, basis: { runs: 5 } },
			{ pid: 2, position: 2, expectedStart: NOW + 10 * MIN + 260_000, basis: { files: 10 } },
		]);
		const mutation = { ...test, kind: "mutation" };
		expect(s.schedule([mutation], s.rank([waiter(2, 10, 5)], HISTORY, NOW, NO_ORDER), 3, () => 3, NOW, new Set([9])).waiters[0]!.expectedStart).toBe(NOW + 10 * MIN);
	} },
	{ name: "an older copy's waiting exclusive run holds back new starts even when it is ranked behind them", run: ({ schedule: s }) => {
		const test = { pid: 9, kind: "test", claimedAt: NOW - 50 * MIN, estimate: { ms: 60 * MIN, maxMs: 60 * MIN, basis: { runs: 5 } } };
		const ranked = s.rank([waiter(2, 20, 5), waiter(1, 10, null, { kind: "mutation", files: 10 })], HISTORY, NOW, NO_ORDER);
		expect(s.schedule([test], ranked, 3, () => 3, NOW, new Set([1])).waiters.map((w) => [w.pid, w.expectedStart])).toEqual([
			[2, NOW + 10 * MIN + 260_000], [1, NOW + 10 * MIN],
		]);
	} },
	{ name: "a mutation run is a normal kind under its cap", run: ({ schedule: s }) => {
		const test = { pid: 9, kind: "test", claimedAt: NOW - 50 * MIN, estimate: { ms: 60 * MIN, maxMs: 60 * MIN, basis: { runs: 5 } } };
		const ranked = s.rank([waiter(1, 20, null, { kind: "mutation", files: 10 }), waiter(3, 15, null, { kind: "mutation", files: 5 }), waiter(2, 10, 5)], HISTORY, NOW, NO_ORDER);
		const cap = (kind: string) => kind === "mutation" ? 1 : 3;
		expect(s.schedule([test], ranked, 3, cap, NOW, NONE_ALONE).waiters.map((w) => [w.pid, w.expectedStart])).toEqual([
			[1, NOW], [3, NOW + 260_000], [2, NOW],
		]);
	} },
	{ name: "history lines read back in order and broken lines are skipped", run: ({ schedule: s }) => inDir((dir) => {
		expect(s.readDurations(dir)).toEqual([]);
		s.appendDuration(dir, line(1));
		writeFileSync(join(dir, s.DURATIONS_FILE), 'not json\n[]\n{"v":2}\n', { flag: "a" });
		for (const change of [{ v: 2 }, { kind: 1 }, { key: null }, { ms: -1 }, { ms: "5" }, { exit: "0" }]) {
			writeFileSync(join(dir, s.DURATIONS_FILE), `${JSON.stringify({ ...line(3), ...change })}\n`, { flag: "a" });
		}
		s.appendDuration(dir, line(2, { files: 7 }));
		expect(s.readDurations(dir)).toEqual([line(1), line(2, { files: 7 })]);
	}) },
	{ name: "a history over its size keeps its last 500 lines, a smaller one stays", run: ({ schedule: s }) => inDir((dir) => {
		s.compactDurations(dir);
		const file = join(dir, s.DURATIONS_FILE);
		const row = (n: number) => `${JSON.stringify(line(1, { waitMs: n })).padEnd(400, " ")}\n`;
		const write = (count: number) => writeFileSync(file, Array.from({ length: count }, (_, n) => row(n)).join(""));
		write(653);
		s.compactDurations(dir);
		expect(s.readDurations(dir)).toHaveLength(653);
		write(654);
		s.compactDurations(dir);
		const kept = s.readDurations(dir);
		expect([kept.length, kept[0]!.waitMs, kept.at(-1)!.waitMs, readdirSync(dir)]).toEqual([500, 154, 653, [s.DURATIONS_FILE]]);
	}) },
	{ name: "improvement 741: measured lines and lines from before them read back, and a line with a broken measurement is skipped", run: ({ schedule: s }) => inDir((dir) => {
		const measured = { cmd: "c", mem: 5, cpu: 0.5 };
		const good = [line(1), line(2, measured), line(3, { ...measured, cpu: 0, out: true })];
		for (const entry of good) s.appendDuration(dir, entry);
		for (const change of [{ cmd: 1 }, { mem: undefined }, { cpu: undefined }, { mem: -1 }, { mem: 1.5 }, { mem: "5" }, { cpu: "1" }, { cpu: -0.1 }, { out: false }]) {
			writeFileSync(join(dir, s.DURATIONS_FILE), `${JSON.stringify({ ...line(4, measured), ...change })}\n`, { flag: "a" });
		}
		expect(s.readDurations(dir)).toEqual(good);
	}) },
	{ name: "improvement 741: a shortened history keeps the heaviest trusted run of each command from before its last lines", run: ({ schedule: s }) => inDir((dir) => {
		const file = join(dir, s.DURATIONS_FILE);
		const at = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
		const old = [
			line(1, { cmd: "first", mem: 1, cpu: 0, at: at(1) }), line(1, { cmd: "a", mem: 10, cpu: 0, at: at(1) }), line(2, { cmd: "a", mem: 30, cpu: 0, at: at(1) }), line(3, { cmd: "a", mem: 20, cpu: 0, at: at(1) }),
			line(4, { cmd: "late", mem: 1, cpu: 0, at: at(7) }), line(5, { cmd: "gone", mem: 1, cpu: 0, at: at(7.01) }), line(15, { cmd: "failed", mem: 1, cpu: 0, at: at(1), exit: 1 }), line(30, { at: at(1) }),
			line(60, { cmd: "same", mem: 7, cpu: 0, at: at(2) }), line(3, { cmd: "b", mem: 1, cpu: 0, at: at(1) }), line(1, { cmd: "same", mem: 7, cpu: 0, at: at(1) }),
		];
		const recent = Array.from({ length: s.HISTORY_KEEP }, (_, n) => line(1, { waitMs: n }));
		writeFileSync(file, [...old, ...recent].map((entry) => `${JSON.stringify(entry).padEnd(600, " ")}\n`).join(""));
		s.compactDurations(dir, NOW);
		expect(s.readDurations(dir)).toEqual([old[0]!, old[2]!, old[4]!, old[9]!, old[10]!, ...recent]);
		const many = Array.from({ length: s.MEASURED_KEEP + 3 }, (_, n) => line(1, { cmd: `c${n}`, mem: 1, cpu: 0, at: at(1) }));
		writeFileSync(file, [...many, ...recent].map((entry) => `${JSON.stringify(entry).padEnd(300, " ")}\n`).join(""));
		s.compactDurations(dir, NOW);
		expect(s.readDurations(dir).slice(0, -s.HISTORY_KEEP).map(({ cmd }) => cmd)).toEqual(many.slice(3).map(({ cmd }) => cmd));
	}) },
	{ name: "improvement 741: a record keeps the memory of its run and whether the waiter is held back", run: ({ schedule: s }) => inDir((dir) => {
		const file = join(dir, s.runOrderName(43));
		const order = { v: 1, key: null, files: null, passedBy: 0 } as const;
		for (const [change, read] of [[{ mem: null, held: true }, { mem: null, held: true }], [{ mem: 5, held: false }, { mem: 5 }], [{ mem: 0 }, { mem: 0 }], [{ held: "yes" }, {}]] as const) {
			writeFileSync(file, JSON.stringify({ ...order, ...change }));
			expect(s.readRunOrder(file)).toEqual({ ...order, ...read });
		}
		writeFileSync(file, JSON.stringify({ ...order, mem: "5" }));
		expect(s.readRunOrder(file)).toBeNull();
	}) },
	{ name: "a waiter's own record reads back and a broken one counts as absent", run: ({ schedule: s }) => inDir((dir) => {
		const file = join(dir, s.runOrderName(42));
		expect([s.runOrderName(42), s.readRunOrder(file)]).toEqual([".wait-42.order.json", null]);
		const order = { v: 1, key: "abc", files: 3, passedBy: 2 } as const;
		s.writeRunOrder(file, order);
		expect([s.readRunOrder(file), readdirSync(dir)]).toEqual([order, [".wait-42.order.json"]]);
		for (const change of [{ v: 2 }, { key: 1 }, { files: -1 }, { files: "3" }, { passedBy: -1 }, { passedBy: 1.5 }, { passedBy: null }]) {
			writeFileSync(file, JSON.stringify({ ...order, ...change }));
			expect([change, s.readRunOrder(file)]).toEqual([change, null]);
		}
		s.writeRunOrder(file, { v: 1, key: null, files: null, passedBy: 0 });
		expect(s.readRunOrder(file)).toEqual({ v: 1, key: null, files: null, passedBy: 0 });
	}) },
	{ name: "the gateway's work order reads back and broken entries are left out", run: ({ schedule: s }) => inDir((dir) => {
		expect(s.readWorkOrder(dir)).toEqual(new Map());
		const order: WorkOrder = new Map([[7, { startedAt: NOW, createdAt: NOW - MIN, priority: 0 }], [8, { startedAt: NOW, createdAt: null, priority: null }]]);
		s.writeWorkOrder(dir, order);
		expect([s.readWorkOrder(dir), readdirSync(dir)]).toEqual([order, [s.WORK_ORDER_FILE]]);
		const good = { startedAt: "2026-12-22T09:00:00.000Z", createdAt: null, priority: null };
		writeFileSync(join(dir, s.WORK_ORDER_FILE), JSON.stringify({ v: 1, waiters: {
			7: good, 0: good, x: good, 8: { ...good, startedAt: "soon" }, 9: { ...good, createdAt: 5 }, 10: { ...good, priority: -1 }, 11: { ...good, priority: "0" }, 12: null,
		} }));
		expect(s.readWorkOrder(dir)).toEqual(new Map([[7, { startedAt: NOW, createdAt: null, priority: null }]]));
		for (const text of ["", "[]", '{"v":2,"waiters":{}}', '{"v":1,"waiters":null}']) {
			writeFileSync(join(dir, s.WORK_ORDER_FILE), text);
			expect([text, s.readWorkOrder(dir)]).toEqual([text, new Map()]);
		}
	}) },
	{ name: "a waiter without its own record is judged by its display text", run: ({ schedule: s }) => {
		const wait = { pid: 5, kind: "test", command: "bunx tsc --noEmit", startedAt: "2026-12-22T09:00:00.000Z" };
		const base = { pid: 5, kind: "test", startedAt: NOW };
		expect(s.waiterOf(wait, null)).toEqual({ ...base, key: s.commandKey("bunx tsc --noEmit"), files: null, passedBy: 0 });
		expect(s.waiterOf(wait, { v: 1, key: "full", files: 2, passedBy: 3 })).toEqual({ ...base, key: "full", files: 2, passedBy: 3 });
		expect(s.waiterOf({ ...wait, command: null, startedAt: null }, null)).toEqual({ ...base, startedAt: Infinity, key: null, files: null, passedBy: 0 });
	} },
	{ name: "a waiter without a request time goes last", run: ({ schedule: s }) => {
		expect(pids(s, [waiter(1, 0, null, { startedAt: Infinity }), waiter(2, 5, null), waiter(3, 0, null, { startedAt: Infinity })])).toEqual([2, 1, 3]);
	} },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ schedule: await import(`${src}/heavy-schedule.ts`) });
