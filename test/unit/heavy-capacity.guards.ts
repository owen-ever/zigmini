import { expect } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as CapacityModule from "../../src/heavy-capacity.ts";
import type { CapacitySample, CapacityState, CpuTimes } from "../../src/heavy-capacity.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 514: how many heavy commands may run at once. Every case is a mutation-watch guard; clocks and samples are given.

export interface Modules {
	readonly capacity: typeof CapacityModule;
}

const FILE = "src/heavy-capacity.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export const DEFAULT_TOTAL", lines: 21 },
	...["ceiling", "memoryShort", "classify", "initialState", "resumeState", "step", "busyShare", "mutationCap", "kindCap", "capacityFile", "writeCapacity", "readCapacity"]
		.map((name) => ({ file: FILE, anchor: `export function ${name}` })),
	{ file: FILE, anchor: "function nextTotal" },
	{ file: FILE, anchor: "export function growsTo" },
];

const G = 1024 ** 3;
const NOW = Date.parse("2026-12-22T00:00:00.000Z");
/** 14 cores and 24 GiB with room for one more slot in every measure. */
const GOOD: CapacitySample = {
	logicalCores: 14, cpu: { idleMs: 0, totalMs: 0 }, memBytes: 24 * G, pressureLevel: 1, availableBytes: 8 * G, swapUsedBytes: 2 * G, diskFreeBytes: 100 * G,
};
const ZERO: CpuTimes = { idleMs: 0, totalMs: 0 };
const state = (total: number, good = 0, swap: readonly number[] = [], cpu: CpuTimes | null = ZERO): CapacityState => ({ total, good, swap, cpu });
/** The counters one second of work on every core after ZERO, with this share of it busy. */
const used = (busy: number): Pick<CapacitySample, "cpu"> => ({ cpu: { idleMs: Math.round((1 - busy) * 1_000), totalMs: 1_000 } });
type Shot = CapacitySample & { readonly busy?: number };

function inDir(body: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-capacity-"));
	try {
		body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Feeds the samples one by one, each with its busy share (0.2 by default) since the one before, and returns the total after each. */
function totals(c: Modules["capacity"], from: CapacityState, samples: readonly Shot[], demand = true): number[] {
	let current = from;
	return samples.map(({ busy = 0.2, ...sample }) => {
		const { idleMs, totalMs } = current.cpu ?? ZERO;
		current = c.step(current, { ...sample, cpu: { idleMs: idleMs + Math.round((1 - busy) * 1_000), totalMs: totalMs + 1_000 } }, demand).state;
		return current.total;
	});
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the policy constants keep their values", run: ({ capacity: c }) => {
		expect([c.DEFAULT_TOTAL, c.MIN_TOTAL, c.MAX_TOTAL, c.CORES_PER_SLOT, c.GIB_PER_SLOT, c.CRITICAL_AVAILABLE_BYTES, c.GROW_BUSY,
			c.SHRINK_BUSY, c.GROW_SAMPLES, c.SWAP_SAMPLES, c.SAMPLE_MS, c.STALE_MS, c.DISK_ONE_GIB, c.DISK_BLOCK_GIB, c.HEAVY_RULES, c.CAPACITY_FILE, c.GROW_MS])
			.toEqual([2, 1, 8, 3, 4, G, 0.6, 0.9, 4, 4, 15_000, 60_000, 28, 15, 1, ".capacity.json", 60_000]);
	} },
	{ name: "the ceiling follows cores and memory between 1 and 8", run: ({ capacity: c }) => {
		const of = (logicalCores: number, gib: number) => c.ceiling({ ...GOOD, logicalCores, memBytes: gib * G });
		expect([of(14, 24), of(8, 8), of(10, 16), of(32, 128), of(2, 4), of(12, 128), of(64, 12)]).toEqual([4, 2, 3, 8, 1, 4, 3]);
	} },
	{ name: "low disk blocks or limits before anything else is judged", run: ({ capacity: c }) => {
		const at = (diskFreeBytes: number) => c.classify({ ...GOOD, diskFreeBytes, pressureLevel: 4 }, 0, 0.2);
		expect([at(15 * G - 1), at(15 * G), at(28 * G - 1), at(28 * G)]).toEqual([
			{ level: "blocked", reason: "disk_blocked" }, { level: "single", reason: "disk_low" },
			{ level: "single", reason: "disk_low" }, { level: "single", reason: "memory_critical" },
		]);
	} },
	{ name: "critical pressure or under 1 GiB available leaves one slot", run: ({ capacity: c }) => {
		expect(c.classify({ ...GOOD, pressureLevel: 4 }, 0, 0.2)).toEqual({ level: "single", reason: "memory_critical" });
		expect(c.classify({ ...GOOD, availableBytes: G - 1 }, 0, 0.2)).toEqual({ level: "single", reason: "memory_critical" });
		expect(c.classify({ ...GOOD, availableBytes: G }, 0, 0.2)).toEqual({ level: "bad", reason: "memory_low" });
	} },
	{ name: "warning pressure, under 2 GiB, a busy CPU and swap growth are bad", run: ({ capacity: c }) => {
		expect(c.classify({ ...GOOD, pressureLevel: 2 }, 0, 0.2).reason).toBe("memory_pressure");
		expect(c.classify({ ...GOOD, availableBytes: 2 * G - 1 }, 2 * G, 0.2)).toEqual({ level: "bad", reason: "memory_low" });
		expect(c.classify({ ...GOOD, availableBytes: 2 * G }, 2 * G, 0.2)).toEqual({ level: "hold", reason: "normal", lacks: "memory" });
		expect(c.classify(GOOD, 2 * G, 0.901)).toEqual({ level: "bad", reason: "cpu_busy" });
		expect(c.classify(GOOD, 2 * G, 0.9)).toEqual({ level: "hold", reason: "normal", lacks: "cpu" });
		expect(c.classify(GOOD, G - 1, 0.2)).toEqual({ level: "bad", reason: "swap_growth" });
		expect(c.classify(GOOD, G, 0.2)).toEqual({ level: "good", reason: "normal" });
	} },
	{ name: "991: the worst reason for short memory is named, and one that is not short names none", run: ({ capacity: c }) => {
		const why = (change: Partial<CapacitySample>, swapBefore = 2 * G) => c.memoryShort({ ...GOOD, ...change }, swapBefore);
		expect([why({ pressureLevel: 4 }), why({ availableBytes: G - 1 }), why({ availableBytes: G }), why({ pressureLevel: 2, availableBytes: G })])
			.toEqual(["memory_critical", "memory_critical", "memory_low", "memory_pressure"]);
		expect([why({ availableBytes: 2 * G - 1 }), why({ availableBytes: 2 * G }), why({}, G - 1), why({}, G)]).toEqual(["memory_low", null, "swap_growth", null]);
		// A busy CPU is named before growing swap, and after every other reason of the memory.
		expect([c.classify(GOOD, G - 1, 0.95).reason, c.classify({ ...GOOD, availableBytes: G }, 2 * G, 0.95).reason]).toEqual(["cpu_busy", "memory_low"]);
	} },
	{ name: "a sample is good only with room in memory and a known, low CPU use", run: ({ capacity: c }) => {
		const level = (availableBytes: number, busy: number | null) => c.classify({ ...GOOD, availableBytes }, 2 * G, busy).level;
		expect([level(6 * G, 0.2), level(6 * G - 1, 0.2)]).toEqual(["good", "hold"]);
		expect([level(6 * G, 0.599), level(6 * G, 0.6), level(6 * G, null)]).toEqual(["good", "hold", "hold"]);
	} },
	{ name: "993: a middling sample says what one more slot lacks, the memory first, and the first sample after a start blames no CPU", run: ({ capacity: c }) => {
		const lacks = (availableBytes: number, busy: number | null) => c.classify({ ...GOOD, availableBytes }, 2 * G, busy).lacks;
		expect([lacks(6 * G - 1, 0.2), lacks(6 * G - 1, 0.7), lacks(6 * G - 1, null)]).toEqual(["memory", "memory", "memory"]);
		expect([lacks(6 * G, 0.6), lacks(6 * G, 0.599), lacks(6 * G, null)]).toEqual(["cpu", undefined, undefined]);
		// A limit that lowers the total has its own reason.
		expect(c.classify(GOOD, 2 * G, 0.95).lacks).toBeUndefined();
	} },
	{ name: "993: the file says what is lacking only below the ceiling, and while it does the total is not expected to grow", run: ({ capacity: c }) => inDir((dir) => {
		const tight = { ...GOOD, availableBytes: 5 * G, ...used(0.2) };
		const after = (total: number) => {
			const file = c.capacityFile(c.step(state(total), tight, true), tight, NOW, 42);
			c.writeCapacity(dir, file);
			const read = c.readCapacity(dir, NOW);
			return ["lacks" in file, read.total, read.reason, read.lacks, c.growsTo(read)];
		};
		expect([after(3), after(4)]).toEqual([[true, 3, "normal", "memory", 3], [false, 4, "normal", undefined, 4]]);
		const good = c.capacityFile({ state: state(3), reason: "normal", busy: 0.2 }, GOOD, NOW, 42);
		// The word of a newer gateway holds the total too; a value that is no word tells nothing.
		for (const [lacks, most] of [["slots", 3], [7, 4], [null, 4]] as const) {
			writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ ...good, lacks }));
			expect([lacks, c.growsTo(c.readCapacity(dir, NOW))]).toEqual([lacks, most]);
		}
	}) },
	{ name: "the CPU use is the busy share of the time since the last sample", run: ({ capacity: c }) => {
		expect(c.busyShare({ idleMs: 500, totalMs: 1_000 }, { idleMs: 1_250, totalMs: 2_000 })).toBe(0.25);
		expect([c.busyShare(null, ZERO), c.busyShare(ZERO, ZERO), c.busyShare({ idleMs: 0, totalMs: 9 }, ZERO)]).toEqual([null, null, null]);
	} },
	{ name: "the first sample after a start only holds, because its CPU use is not known", run: ({ capacity: c }) => {
		const first = c.step(c.initialState(GOOD), { ...GOOD, ...used(0.2) }, true);
		expect([first.state.good, first.busy, first.state.cpu]).toEqual([0, null, used(0.2).cpu]);
		expect(c.step(first.state, { ...GOOD, cpu: { idleMs: 1_300, totalMs: 2_000 } }, true)).toMatchObject({ busy: 0.5, reason: "normal", state: { good: 1 } });
	} },
	{ name: "the total grows by one after exactly four good samples with a waiter, up to the ceiling", run: ({ capacity: c }) => {
		expect(totals(c, state(2), Array(13).fill(GOOD))).toEqual([2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4]);
	} },
	{ name: "without a waiter good samples never grow the total", run: ({ capacity: c }) => {
		expect(totals(c, state(2), Array(6).fill(GOOD), false)).toEqual([2, 2, 2, 2, 2, 2]);
		expect(c.step(state(2, 6), { ...GOOD, ...used(0.2) }, true).state).toEqual(state(3, 0, [2 * G], used(0.2).cpu));
	} },
	{ name: "one bad sample shrinks at once and restarts the count", run: ({ capacity: c }) => {
		const busy = { ...GOOD, busy: 0.95 };
		expect(totals(c, state(3), [GOOD, GOOD, GOOD, busy, GOOD, GOOD, GOOD, GOOD])).toEqual([3, 3, 3, 2, 2, 2, 2, 3]);
		expect(totals(c, state(2), [busy, busy, busy])).toEqual([1, 1, 1]);
	} },
	{ name: "a middling sample keeps the total and restarts the count", run: ({ capacity: c }) => {
		const middling = { ...GOOD, busy: 0.7 };
		expect(totals(c, state(2), [GOOD, GOOD, GOOD, middling, GOOD, GOOD, GOOD, GOOD])).toEqual([2, 2, 2, 2, 2, 2, 2, 3]);
	} },
	{ name: "critical memory drops to one and low disk to one or none; both recover to at least one", run: ({ capacity: c }) => {
		expect(totals(c, state(4), [{ ...GOOD, pressureLevel: 4 }])).toEqual([1]);
		expect(totals(c, state(4), [{ ...GOOD, diskFreeBytes: 27 * G }])).toEqual([1]);
		expect(totals(c, state(4), [{ ...GOOD, diskFreeBytes: 14 * G }, { ...GOOD, busy: 0.7 }])).toEqual([0, 1]);
		expect(totals(c, state(0), [{ ...GOOD, busy: 0.95 }])).toEqual([1]);
	} },
	{ name: "the total never passes the ceiling of the sample", run: ({ capacity: c }) => {
		expect(totals(c, state(4), [{ ...GOOD, logicalCores: 8, memBytes: 8 * G }])).toEqual([2]);
	} },
	{ name: "swap growth is measured against four samples ago", run: ({ capacity: c }) => {
		const swap = (gib: number) => ({ ...GOOD, busy: 0.7, swapUsedBytes: gib * G });
		expect(totals(c, state(3), [swap(1), swap(1.3), swap(1.6), swap(1.9), swap(2.1), swap(2.2)])).toEqual([3, 3, 3, 3, 2, 2]);
		expect(c.step(state(3, 0, [1, 2, 3, 4]), { ...GOOD, swapUsedBytes: 5 }, false).state.swap).toEqual([2, 3, 4, 5]);
	} },
	{ name: "each step says why", run: ({ capacity: c }) => {
		expect([0.2, 0.7, 0.95].map((busy) => c.step(state(2), { ...GOOD, ...used(busy) }, true).reason).concat(
			c.step(state(2), { ...GOOD, diskFreeBytes: 14 * G }, true).reason)).toEqual(["normal", "normal", "cpu_busy", "disk_blocked"]);
	} },
	{ name: "a fresh start uses two slots or the lower ceiling", run: ({ capacity: c }) => {
		expect(c.initialState(GOOD)).toEqual(state(2, 0, [], null));
		expect(c.initialState({ ...GOOD, logicalCores: 2 })).toEqual(state(1, 0, [], null));
	} },
	{ name: "mutation runs take at most half of the total, and one when the total is one", run: ({ capacity: c }) => {
		expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((total) => c.mutationCap(total))).toEqual([0, 1, 1, 1, 2, 2, 3, 3, 4]);
	} },
	{ name: "tests may fill the total; builds, Android and OMO checks run one at a time", run: ({ capacity: c }) => {
		const caps = (total: number) => (["test", "mutation", "build", "android", "omo-check"] as const).map((kind) => c.kindCap(kind, total));
		expect([caps(0), caps(1), caps(5)]).toEqual([[0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [5, 2, 1, 1, 1]]);
	} },
	{ name: "a written file reads back as published, with rounded figures and no temp file", run: ({ capacity: c }) => inDir((dir) => {
		const sample = { ...GOOD, availableBytes: 7.46 * G };
		c.writeCapacity(dir, c.capacityFile({ state: state(3), reason: "normal", busy: 0.4567 }, sample, NOW, 42));
		expect(readdirSync(dir)).toEqual([".capacity.json"]);
		expect(JSON.parse(readFileSync(join(dir, ".capacity.json"), "utf8"))).toEqual({
			v: 1, rules: 1, total: 3, ceiling: 4, reason: "normal", at: "2026-12-22T00:00:00.000Z", pid: 42,
			sample: { cores: 14, cpuPercent: 46, pressure: 1, availableGiB: 7.5, swapGiB: 2, diskGiB: 100 },
		});
		expect(c.readCapacity(dir, NOW + 60_000)).toEqual({ total: 3, ceiling: 4, reason: "normal", source: "published", rules: 1 });
		expect(c.resumeState(c.readCapacity(dir, NOW))).toEqual(state(3, 0, [], null));
		expect(c.capacityFile({ state: state(3), reason: "normal", busy: null }, sample, NOW, 42).sample.cpuPercent).toBeNull();
		expect(c.capacityFile({ state: state(3), reason: "normal", busy: 0.75 }, sample, NOW, 42).sample.cpuPercent).toBe(75);
	}) },
	{ name: "a missing, stale, future, unknown or malformed file falls back to two slots", run: ({ capacity: c }) => inDir((dir) => {
		const fallback = { total: 2, ceiling: 2, reason: null, source: "default", rules: 1 } as const;
		expect(c.readCapacity(dir, NOW)).toEqual(fallback);
		expect(c.resumeState(c.readCapacity(dir, NOW))).toBeNull();
		const good = c.capacityFile({ state: state(3), reason: "normal", busy: 0.2 }, GOOD, NOW, 42);
		c.writeCapacity(dir, good);
		expect([c.readCapacity(dir, NOW + 60_001), c.readCapacity(dir, NOW - 60_001)]).toEqual([fallback, fallback]);
		const changes: Record<string, unknown>[] = [{ v: 2 }, { rules: 0 }, { rules: "1" }, { rules: 1.5 }, { total: 9 }, { total: -1 }, { total: 1.5 }, { total: "3" }, { reason: 7 }, { at: "soon" }, { at: 5 }];
		for (const change of changes) {
			writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ ...good, ...change }));
			expect([change, c.readCapacity(dir, NOW)]).toEqual([change, fallback]);
		}
		for (const text of ["", "null", "[]", "3", '{"v":1}']) {
			writeFileSync(join(dir, ".capacity.json"), text);
			expect([text, c.readCapacity(dir, NOW)]).toEqual([text, fallback]);
		}
	}) },
	{ name: "992: the total is expected to grow to the ceiling only while no limit holds it down, and a file without a usable ceiling tells of no growth", run: ({ capacity: c }) => inDir((dir) => {
		const good = c.capacityFile({ state: state(2), reason: "normal", busy: 0.2 }, GOOD, NOW, 42);
		const read = (change: object) => {
			writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ ...good, ...change }));
			const capacity = c.readCapacity(dir, NOW);
			return [capacity.total, capacity.ceiling, c.growsTo(capacity)];
		};
		expect([read({}), read({ ceiling: 8 }), read({ ceiling: 2 })]).toEqual([[2, 4, 4], [2, 8, 8], [2, 2, 2]]);
		for (const reason of ["cpu_busy", "memory_low", "swap_growth", "disk_low", "a newer word"]) expect([reason, read({ reason })]).toEqual([reason, [2, 4, 2]]);
		for (const ceiling of [1, 9, 2.5, "4", null, undefined]) expect([ceiling, read({ ceiling })]).toEqual([ceiling, [2, 2, 2]]);
		expect(c.growsTo(c.readCapacity(dir, NOW + 60_001))).toBe(2);
	}) },
	{ name: "a blocked total and newer rules are read as published", run: ({ capacity: c }) => inDir((dir) => {
		const file = c.capacityFile({ state: state(0), reason: "disk_blocked", busy: 0.2 }, GOOD, NOW, 42);
		c.writeCapacity(dir, { ...file, rules: 2 });
		expect(c.readCapacity(dir, NOW)).toEqual({ total: 0, ceiling: 4, reason: "disk_blocked", source: "published", rules: 2 });
		c.writeCapacity(dir, { ...file, total: 8 });
		expect(c.readCapacity(dir, NOW).total).toBe(8);
	}) },
	{ name: "a day of changing samples replays to the expected totals", run: ({ capacity: c }) => {
		const quiet = GOOD, tests = { ...GOOD, busy: 0.65, availableBytes: 5 * G }, crowded = { ...GOOD, busy: 0.97, availableBytes: 3 * G };
		const squeezed = { ...GOOD, pressureLevel: 2, availableBytes: 1.5 * G }, fullDisk = { ...GOOD, diskFreeBytes: 20 * G };
		expect(totals(c, state(2), [quiet, quiet, quiet, quiet, tests, tests, crowded, squeezed, squeezed, tests, quiet, quiet, quiet, quiet, fullDisk, quiet]))
			.toEqual([2, 2, 2, 3, 3, 3, 2, 1, 1, 1, 1, 1, 1, 2, 1, 1]);
	} },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ capacity: await import(`${src}/heavy-capacity.ts`) });
