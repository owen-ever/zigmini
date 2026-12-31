import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as CapacityModule from "../../src/heavy-capacity.ts";
import type * as QueueModule from "../../src/heavy-queue.ts";
import type { HeavyQueue } from "../../src/heavy-queue.ts";
import type * as ScheduleModule from "../../src/heavy-schedule.ts";
import type { HeavyHolder, HeavySnapshot, HeavyWait } from "../../src/heavy-slots.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 514 todo 13: the one queue view of the slot folder, as the work-status feed and main's order tool read it.
// Fixture slot folders and a given clock; nothing here starts a process.

export interface Modules {
	readonly queue: typeof QueueModule;
	readonly schedule: typeof ScheduleModule;
	readonly capacity: typeof CapacityModule;
}

const FILE = "src/heavy-queue.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "function holderOf(" },
	{ file: FILE, anchor: "export function heavyQueue(" },
];

const MIN = 60_000;
export const NOW = Date.parse("2026-12-22T09:00:00.000Z");
const iso = (time: number) => new Date(time).toISOString();
export const COMMAND = "bun run test:all";

/** A test run of COMMAND that took its slot `ago` minutes before NOW. */
export function holder(pid: number, ago: number, change: Partial<HeavyHolder> = {}): HeavyHolder {
	return { pid, kind: "test", slots: ["test-1", "total-1"], command: COMMAND, startedAt: iso(NOW - ago * MIN), session: null, root: null,
		claimedAt: iso(NOW - ago * MIN), inputChangedAt: null, deadline: null, ...change };
}

/** A test run of COMMAND that asked for a slot `ago` minutes before NOW. */
export function wait(pid: number, ago: number, change: Partial<HeavyWait> = {}): HeavyWait {
	return { pid, kind: "test", command: COMMAND, startedAt: iso(NOW - ago * MIN), session: null, root: null, ...change };
}

/** Two successful runs of `minutes` each, so a command with this key and kind has that estimate. */
export function history(s: Modules["schedule"], dir: string, minutes: number, kind = "test", key = s.commandKey(COMMAND)!): void {
	for (const day of [1, 2]) s.appendDuration(dir, { v: 1, kind, key, ms: minutes * MIN, waitMs: 0, exit: 0, at: iso(NOW - day * 86_400_000) });
}

function inDir(body: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-queue-"));
	try {
		body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** What a client sees of a view: each waiter's place and expected start with its basis, each holder's end with its basis. */
const times = (view: HeavyQueue) => ({
	waiting: view.waiting.map(({ wait: { pid }, position, expectedStart, basis }) => [pid, position, expectedStart, basis]),
	ends: [...view.ends].map(([pid, end]) => [pid, end, view.endBases.get(pid)]),
});

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "911: a recorded exclusive waiter delays only later ranks, unlike a pre-514 E owner", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		mkdirSync(join(dir, "exclusive-wait"));
		writeFileSync(join(dir, "exclusive-wait", "pid"), "22\n");
		const snapshot = { holders: [holder(9, 1)], waiting: [wait(21, 5), wait(22, 3, { kind: "mutation" }), wait(23, 1)], ended: [] };
		const old = q.heavyQueue(dir, snapshot, NOW);
		s.writeRunOrder(join(dir, s.runOrderName(22)), { v: 1, key: null, files: null, passedBy: 0, held: true });
		const current = q.heavyQueue(dir, snapshot, NOW, old);
		expect([old, current].map((view) => view.waiting.map((entry) => entry.expectedStart))).toEqual([[null, null, null], [NOW, null, null]]);
	}) },
	{ name: "911: a drain without the folder changes the cached times behind it only", run: ({ queue: q, schedule: s, capacity: c }) => inDir((dir) => {
		c.writeCapacity(dir, capacityFile(4, "normal", NOW));
		const snapshot = { holders: [holder(9, 1)], waiting: [wait(21, 5), wait(22, 3), wait(23, 1)], ended: [] };
		const file = join(dir, s.runOrderName(22));
		const record = { v: 1, key: null, files: null, passedBy: 0, held: true };
		writeFileSync(file, JSON.stringify(record));
		const before = q.heavyQueue(dir, snapshot, NOW);
		writeFileSync(file, JSON.stringify({ ...record, drain: true }));
		const after = q.heavyQueue(dir, snapshot, NOW + 1, before);
		expect([before, after].map((view) => view.waiting.map((entry) => entry.expectedStart))).toEqual([[NOW, null, NOW], [NOW + 1, null, null]]);
	}) },
	{ name: "911: later ranks wait behind the first one that drains, behind none while its kind is full, and all behind a pre-514 E owner", run: ({ queue: q, schedule: s, capacity: c }) => inDir((dir) => {
		c.writeCapacity(dir, capacityFile(4, "normal", NOW));
		const record = (pid: number, change: object = {}) =>
			writeFileSync(join(dir, s.runOrderName(pid)), JSON.stringify({ v: 1, key: null, files: null, passedBy: 0, held: true, ...change }));
		const waiting = [wait(21, 5, { kind: "android" }), wait(22, 3), wait(23, 1)];
		const barrier = (holders: readonly HeavyHolder[] = []) => q.heavyQueue(dir, { holders, waiting, ended: [] }, NOW).barrier;
		for (const { pid } of waiting) record(pid);
		const seen = [barrier()];
		record(23, { drain: true });
		seen.push(barrier());
		record(21, { drain: true });
		seen.push(barrier());
		const android = holder(9, 1, { kind: "android", slots: ["android-1", "total-1"] });
		seen.push(barrier([android]));
		mkdirSync(join(dir, "exclusive-wait"));
		writeFileSync(join(dir, "exclusive-wait", "pid"), "22\n");
		seen.push(barrier([android]));
		rmSync(join(dir, s.runOrderName(22)));
		seen.push(barrier([android]));
		expect(seen).toEqual([null, 3, 1, 3, 2, 0]);
	}) },
	{ name: "a view of an unchanged slot folder keeps its times while the clock moves", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		history(s, dir, 30);
		const snapshot: HeavySnapshot = { holders: [holder(5, 10)], waiting: [wait(21, 5), wait(22, 3)], ended: [] };
		const first = q.heavyQueue(dir, snapshot, NOW);
		expect(times(first)).toEqual({
			waiting: [[21, 1, NOW, null], [22, 2, NOW + 20 * MIN, { runs: 2 }]],
			ends: [[5, NOW + 20 * MIN, { runs: 2 }]],
		});
		expect(times(q.heavyQueue(dir, snapshot, NOW + 10 * MIN, first))).toEqual(times(first));
		expect(times(q.heavyQueue(dir, snapshot, NOW + 20 * MIN - 1, first))).toEqual(times(first));
	}) },
	{ name: "runs that asked later and have already ended count as overtakes, also when the passed waiter never saw them", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		const short = "bun test test/unit/short.test.ts";
		history(s, dir, 60);
		history(s, dir, 4, "test", s.commandKey(short)!);
		const passed = (count: number) => Array.from({ length: count }, (_, i) => ({
			...wait(31 + i, 8 - i, { command: short }), startedAt: iso(NOW - (8 - i) * MIN), endedAt: iso(NOW - 2 * MIN), exitCode: 0, signal: null, timedOut: false, limitMs: 60 * MIN,
		}));
		const order = (ended: HeavySnapshot["ended"], holders: readonly HeavyHolder[] = []) =>
			q.heavyQueue(dir, { holders, waiting: [wait(21, 10), wait(22, 1, { command: short })], ended }, NOW).waiting.map((item) => [item.wait.pid, item.passedBy]);
		expect(order(passed(3))).toEqual([[22, 0], [21, 3]]);
		expect(order(passed(4))).toEqual([[21, 4], [22, 0]]);
		// The same run seen as a holder and as an end record is one overtake; a run that asked earlier is none.
		const last = passed(3)[2]!;
		expect(order(passed(3), [holder(last.pid, 0, { command: short, startedAt: last.startedAt }), holder(5, 30)])).toEqual([[22, 0], [21, 3]]);
	}) },
	{ name: "an expected end that passes gives one new view, which then stays", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		history(s, dir, 30);
		const snapshot: HeavySnapshot = { holders: [holder(5, 10)], waiting: [wait(21, 5), wait(22, 3)], ended: [] };
		const first = q.heavyQueue(dir, snapshot, NOW);
		const passed = q.heavyQueue(dir, snapshot, NOW + 20 * MIN, first);
		expect(times(passed)).toEqual({
			waiting: [[21, 1, NOW + 20 * MIN, null], [22, 2, NOW + 50 * MIN, { runs: 2 }]],
			ends: [[5, null, null]],
		});
		expect(times(q.heavyQueue(dir, snapshot, NOW + 35 * MIN, passed))).toEqual(times(passed));
	}) },
	{ name: "a changed folder, a reused pid or another total gives a new view at the clock of that change", run: ({ queue: q, schedule: s, capacity: c }) => inDir((dir) => {
		history(s, dir, 30);
		const snapshot: HeavySnapshot = { holders: [holder(5, 10)], waiting: [wait(21, 5)], ended: [] };
		const first = q.heavyQueue(dir, snapshot, NOW);
		const later = NOW + 10 * MIN;
		const startOf = (view: HeavyQueue) => view.waiting[0]!.expectedStart;
		expect(startOf(q.heavyQueue(dir, { ...snapshot, waiting: [wait(21, 5), wait(23, 1)] }, later, first))).toBe(later);
		expect(startOf(q.heavyQueue(dir, { ...snapshot, waiting: [wait(21, 2)] }, later, first))).toBe(later);
		expect(times(q.heavyQueue(dir, { ...snapshot, holders: [holder(5, 5)] }, later, first)).ends).toEqual([[5, NOW + 25 * MIN, { runs: 2 }]]);
		c.writeCapacity(dir, capacityFile(1, "cpu_busy", later));
		const fewer = q.heavyQueue(dir, snapshot, later, first);
		expect([fewer.total, startOf(fewer)]).toEqual([1, NOW + 20 * MIN]);
	}) },
	{ name: "a new reason with the same total keeps the times and shows the new reason", run: ({ queue: q, schedule: s, capacity: c }) => inDir((dir) => {
		history(s, dir, 30);
		const snapshot: HeavySnapshot = { holders: [holder(5, 10)], waiting: [wait(21, 5)], ended: [] };
		const first = q.heavyQueue(dir, snapshot, NOW);
		expect(first.capacity).toEqual({ total: 2, reason: null, source: "default", rules: c.HEAVY_RULES });
		c.writeCapacity(dir, capacityFile(2, "memory_low", NOW + MIN));
		const next = q.heavyQueue(dir, snapshot, NOW + MIN, first);
		expect([next.capacity.reason, next.capacity.source, times(next)]).toEqual(["memory_low", "published", times(first)]);
	}) },
	{ name: "a holder's own order.json gives its estimate by its key's history; without it a mutation run goes by the recent ones", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		history(s, dir, 10, "mutation", "km");
		history(s, dir, 20, "mutation", "other");
		mkdirSync(join(dir, "mutation-1"));
		const order = join(dir, "mutation-1", q.SLOT_ORDER_FILE);
		const run = holder(7, 1, { kind: "mutation", slots: ["mutation-1", "total-1", "total-2"], command: "bun run test:mutation…" });
		const snapshot: HeavySnapshot = { holders: [run], waiting: [], ended: [] };
		expect(times(q.heavyQueue(dir, snapshot, NOW)).ends).toEqual([[7, NOW + 19 * MIN, { recent: 4 }]]);
		// Bug 908: the changed files in the record of an older copy count for nothing.
		for (const files of [3, null]) {
			writeFileSync(order, JSON.stringify({ v: 1, key: "km", files, passedBy: 0 }));
			expect(times(q.heavyQueue(dir, snapshot, NOW)).ends).toEqual([[7, NOW + 9 * MIN, { runs: 2 }]]);
		}
	}) },
	{ name: "a broken order.json counts as absent and the display text stands in", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		history(s, dir, 30);
		mkdirSync(join(dir, "test-1"));
		const snapshot: HeavySnapshot = { holders: [holder(5, 10)], waiting: [], ended: [] };
		for (const text of ["not json", '{"v":1,"key":7,"files":null,"passedBy":0}', '{"v":2,"key":"x","files":null,"passedBy":0}']) {
			writeFileSync(join(dir, "test-1", q.SLOT_ORDER_FILE), text);
			expect([text, times(q.heavyQueue(dir, snapshot, NOW)).ends]).toEqual([text, [[5, NOW + 20 * MIN, { runs: 2 }]]]);
		}
	}) },
	{ name: "guards B: a holder without a readable kind slot has no estimate and the queue view still reads", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		history(s, dir, 30);
		const untold = holder(5, 10, { kind: null, slots: ["total-1"] });
		const noKindSlot = holder(6, 10, { slots: ["total-2"] });
		expect(times(q.heavyQueue(dir, { holders: [untold, noKindSlot], waiting: [], ended: [] }, NOW)).ends).toEqual([[5, null, null], [6, null, null]]);
	}) },
	{ name: "guards B: only the operator's entry of the same request with a priority marks a waiter as put first", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		const waits = [wait(21, 5), wait(22, 4), wait(23, 3), wait(24, 2)];
		const at = (item: HeavyWait) => Date.parse(item.startedAt!);
		s.writeWorkOrder(dir, new Map([[21, { startedAt: at(waits[0]!), createdAt: null, priority: 0 }], [22, { startedAt: at(waits[1]!), createdAt: null, priority: null }],
			[23, { startedAt: at(waits[2]!) + 1, createdAt: null, priority: 0 }]]));
		const view = q.heavyQueue(dir, { holders: [], waiting: waits, ended: [] }, NOW);
		expect(view.waiting.map((item) => [item.wait.pid, item.prioritized]).sort(([a], [b]) => Number(a) - Number(b))).toEqual([[21, true], [22, false], [23, false], [24, false]]);
	}) },
	{ name: "514 E review: an older copy's holder that takes total-2 after the last view goes alone at once, not with the old times", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		s.writeRunOrder(join(dir, s.runOrderName(42)), { v: 1, key: "k42", files: null, passedBy: 0 });
		const first = q.heavyQueue(dir, { holders: [holder(41, 10, { kind: "mutation", slots: ["mutation-1", "total-1"] })], waiting: [wait(42, 5)], ended: [] }, NOW);
		const both = { holders: [holder(41, 10, { kind: "mutation", slots: ["mutation-1", "total-1", "total-2"] })], waiting: [wait(42, 5)], ended: [] };
		expect([times(first).waiting, times(q.heavyQueue(dir, both, NOW + 1_000, first)).waiting]).toEqual([[[42, 1, NOW, null]], [[42, 1, null, null]]]);
	}) },
	{ name: "514 E review: a waiting mutation run without its own record is an older copy's and goes alone; with the record it is this engine's", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		history(s, dir, 30);
		s.writeRunOrder(join(dir, s.runOrderName(53)), { v: 1, key: "k53", files: null, passedBy: 0 });
		const snapshot: HeavySnapshot = { holders: [holder(51, 10)], waiting: [wait(52, 6, { kind: "mutation" }), wait(53, 4)], ended: [] };
		const older = times(q.heavyQueue(dir, snapshot, NOW)).waiting.map(([pid, , start]) => [pid, start]);
		s.writeRunOrder(join(dir, s.runOrderName(52)), { v: 1, key: "k52", files: null, passedBy: 0 });
		const newer = times(q.heavyQueue(dir, snapshot, NOW)).waiting.map(([pid, , start]) => [pid, start]);
		expect([older, newer]).toEqual([[[52, NOW + 20 * MIN], [53, null]], [[52, NOW], [53, NOW + 20 * MIN]]]);
	}) },
	{ name: "improvement 741: a waiter that the memory rule holds back has no expected start, from the moment its record says so", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		history(s, dir, 30);
		const snapshot: HeavySnapshot = { holders: [], waiting: [wait(61, 5), wait(62, 4)], ended: [] };
		const record = (pid: number, held: boolean) => s.writeRunOrder(join(dir, s.runOrderName(pid)), { v: 1, key: s.commandKey(COMMAND), files: null, passedBy: 0, held });
		for (const pid of [61, 62]) record(pid, false);
		const first = q.heavyQueue(dir, snapshot, NOW);
		record(61, true);
		const starts = (view: HeavyQueue) => times(view).waiting.map(([pid, , start]) => [pid, start]);
		expect([starts(first), starts(q.heavyQueue(dir, snapshot, NOW + MIN, first))]).toEqual([[[61, NOW], [62, NOW]], [[61, null], [62, NOW + MIN]]]);
	}) },
	{ name: "an older copy's exclusive waiter waits for an empty pool and holds back the test behind it", run: ({ queue: q, schedule: s }) => inDir((dir) => {
		// Improvement 514 E: only a copy from before 514 E still waits to run alone; its exclusive-wait folder names the waiter.
		mkdirSync(join(dir, "exclusive-wait"));
		writeFileSync(join(dir, "exclusive-wait", "pid"), "31\n");
		history(s, dir, 30);
		history(s, dir, 2, "mutation", "km");
		s.writeRunOrder(join(dir, s.runOrderName(31)), { v: 1, key: "km", files: null, passedBy: 0 });
		const snapshot: HeavySnapshot = { holders: [holder(5, 10)], waiting: [wait(31, 6, { kind: "mutation", command: "bun run test:mutation" }), wait(32, 4)], ended: [] };
		expect(times(q.heavyQueue(dir, snapshot, NOW)).waiting).toEqual([[31, 1, NOW + 20 * MIN, { runs: 2 }], [32, 2, NOW + 22 * MIN, { runs: 2 }]]);
	}) },
];

function capacityFile(total: number, reason: CapacityModule.CapacityReason, at: number): CapacityModule.CapacityFile {
	return { v: 1, rules: 1, total, ceiling: 4, reason, at: iso(at), pid: 1, sample: { cores: 14, cpuPercent: 50, pressure: 1, availableGiB: 10, swapGiB: 0, diskGiB: 100 } };
}

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	queue: await import(join(src, "heavy-queue.ts")),
	schedule: await import(join(src, "heavy-schedule.ts")),
	capacity: await import(join(src, "heavy-capacity.ts")),
});
