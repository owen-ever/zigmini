import { expect } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as CapacityModule from "../../src/heavy-capacity.ts";
import type { CapacitySample, CapacityState } from "../../src/heavy-capacity.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 514: how many heavy commands may run at once. Every case is a mutation-watch guard; clocks and samples are given.

export interface Modules {
	readonly capacity: typeof CapacityModule;
}

const FILE = "src/heavy-capacity.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export const DEFAULT_TOTAL", lines: 21 },
	...["ceiling", "classify", "initialState", "resumeState", "step", "mutationCap", "kindCap", "capacityFile", "writeCapacity", "readCapacity"]
		.map((name) => ({ file: FILE, anchor: `export function ${name}` })),
	{ file: FILE, anchor: "function nextTotal" },
];

const G = 1024 ** 3;
const NOW = Date.parse("2026-12-22T00:00:00.000Z");
/** 14 cores and 24 GiB with room for one more slot in every measure. */
const GOOD: CapacitySample = {
	logicalCores: 14, load1: 2, load5: 3, memBytes: 24 * G, pressureLevel: 1, availableBytes: 8 * G, swapUsedBytes: 2 * G, diskFreeBytes: 100 * G,
};
const state = (total: number, good = 0, swap: readonly number[] = []): CapacityState => ({ total, good, swap });

function inDir(body: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-capacity-"));
	try {
		body(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Feeds the samples one by one and returns the total after each. */
function totals(c: Modules["capacity"], from: CapacityState, samples: readonly CapacitySample[], demand = true): number[] {
	let current = from;
	return samples.map((sample) => {
		current = c.step(current, sample, demand).state;
		return current.total;
	});
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the policy constants keep their values", run: ({ capacity: c }) => {
		expect([c.DEFAULT_TOTAL, c.MIN_TOTAL, c.MAX_TOTAL, c.CORES_PER_SLOT, c.GIB_PER_SLOT, c.CRITICAL_AVAILABLE_BYTES, c.GROW_LOAD, c.GROW_LOAD5,
			c.SHRINK_LOAD, c.GROW_SAMPLES, c.SWAP_SAMPLES, c.SAMPLE_MS, c.STALE_MS, c.DISK_ONE_GIB, c.DISK_BLOCK_GIB, c.HEAVY_RULES, c.CAPACITY_FILE])
			.toEqual([2, 1, 8, 3, 4, G, 0.6, 0.75, 0.9, 4, 4, 15_000, 60_000, 28, 15, 1, ".capacity.json"]);
	} },
	{ name: "the ceiling follows cores and memory between 1 and 8", run: ({ capacity: c }) => {
		const of = (logicalCores: number, gib: number) => c.ceiling({ ...GOOD, logicalCores, memBytes: gib * G });
		expect([of(14, 24), of(8, 8), of(10, 16), of(32, 128), of(2, 4), of(12, 128), of(64, 12)]).toEqual([4, 2, 3, 8, 1, 4, 3]);
	} },
	{ name: "low disk blocks or limits before anything else is judged", run: ({ capacity: c }) => {
		const at = (diskFreeBytes: number) => c.classify({ ...GOOD, diskFreeBytes, pressureLevel: 4 }, 0);
		expect([at(15 * G - 1), at(15 * G), at(28 * G - 1), at(28 * G)]).toEqual([
			{ level: "blocked", reason: "disk_blocked" }, { level: "single", reason: "disk_low" },
			{ level: "single", reason: "disk_low" }, { level: "single", reason: "memory_critical" },
		]);
	} },
	{ name: "critical pressure or under 1 GiB available leaves one slot", run: ({ capacity: c }) => {
		expect(c.classify({ ...GOOD, pressureLevel: 4 }, 0)).toEqual({ level: "single", reason: "memory_critical" });
		expect(c.classify({ ...GOOD, availableBytes: G - 1 }, 0)).toEqual({ level: "single", reason: "memory_critical" });
		expect(c.classify({ ...GOOD, availableBytes: G }, 0)).toEqual({ level: "bad", reason: "memory_low" });
	} },
	{ name: "warning pressure, under 2 GiB, a busy CPU and swap growth are bad", run: ({ capacity: c }) => {
		expect(c.classify({ ...GOOD, pressureLevel: 2 }, 0).reason).toBe("memory_pressure");
		expect(c.classify({ ...GOOD, availableBytes: 2 * G - 1 }, 2 * G)).toEqual({ level: "bad", reason: "memory_low" });
		expect(c.classify({ ...GOOD, availableBytes: 2 * G }, 2 * G)).toEqual({ level: "hold", reason: "normal" });
		expect(c.classify({ ...GOOD, logicalCores: 10, load1: 9.01 }, 2 * G)).toEqual({ level: "bad", reason: "cpu_busy" });
		expect(c.classify({ ...GOOD, logicalCores: 10, load1: 9 }, 2 * G)).toEqual({ level: "hold", reason: "normal" });
		expect(c.classify(GOOD, G - 1)).toEqual({ level: "bad", reason: "swap_growth" });
		expect(c.classify(GOOD, G)).toEqual({ level: "good", reason: "normal" });
	} },
	{ name: "a sample is good only with room in memory and both loads", run: ({ capacity: c }) => {
		const level = (change: Partial<CapacitySample>) => c.classify({ ...GOOD, logicalCores: 10, ...change }, 2 * G).level;
		expect([level({ availableBytes: 6 * G }), level({ availableBytes: 6 * G - 1 })]).toEqual(["good", "hold"]);
		expect([level({ load1: 5.99 }), level({ load1: 6 })]).toEqual(["good", "hold"]);
		expect([level({ load5: 7.49 }), level({ load5: 7.5 })]).toEqual(["good", "hold"]);
	} },
	{ name: "the total grows by one after exactly four good samples with a waiter, up to the ceiling", run: ({ capacity: c }) => {
		expect(totals(c, state(2), Array(13).fill(GOOD))).toEqual([2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4]);
	} },
	{ name: "without a waiter good samples never grow the total", run: ({ capacity: c }) => {
		expect(totals(c, state(2), Array(6).fill(GOOD), false)).toEqual([2, 2, 2, 2, 2, 2]);
		expect(c.step(state(2, 6), GOOD, true).state).toEqual(state(3, 0, [2 * G]));
	} },
	{ name: "one bad sample shrinks at once and restarts the count", run: ({ capacity: c }) => {
		const busy = { ...GOOD, load1: 13 };
		expect(totals(c, state(3), [GOOD, GOOD, GOOD, busy, GOOD, GOOD, GOOD, GOOD])).toEqual([3, 3, 3, 2, 2, 2, 2, 3]);
		expect(totals(c, state(2), [busy, busy, busy])).toEqual([1, 1, 1]);
	} },
	{ name: "a middling sample keeps the total and restarts the count", run: ({ capacity: c }) => {
		const middling = { ...GOOD, load1: 10 };
		expect(totals(c, state(2), [GOOD, GOOD, GOOD, middling, GOOD, GOOD, GOOD, GOOD])).toEqual([2, 2, 2, 2, 2, 2, 2, 3]);
	} },
	{ name: "critical memory drops to one and low disk to one or none; both recover to at least one", run: ({ capacity: c }) => {
		expect(totals(c, state(4), [{ ...GOOD, pressureLevel: 4 }])).toEqual([1]);
		expect(totals(c, state(4), [{ ...GOOD, diskFreeBytes: 27 * G }])).toEqual([1]);
		expect(totals(c, state(4), [{ ...GOOD, diskFreeBytes: 14 * G }, { ...GOOD, load1: 10 }])).toEqual([0, 1]);
		expect(totals(c, state(0), [{ ...GOOD, load1: 13 }])).toEqual([1]);
	} },
	{ name: "the total never passes the ceiling of the sample", run: ({ capacity: c }) => {
		expect(totals(c, state(4), [{ ...GOOD, logicalCores: 8, memBytes: 8 * G, load1: 5 }])).toEqual([2]);
	} },
	{ name: "swap growth is measured against four samples ago", run: ({ capacity: c }) => {
		const swap = (gib: number) => ({ ...GOOD, load1: 10, swapUsedBytes: gib * G });
		expect(totals(c, state(3), [swap(1), swap(1.3), swap(1.6), swap(1.9), swap(2.1), swap(2.2)])).toEqual([3, 3, 3, 3, 2, 2]);
		expect(c.step(state(3, 0, [1, 2, 3, 4]), { ...GOOD, swapUsedBytes: 5 }, false).state.swap).toEqual([2, 3, 4, 5]);
	} },
	{ name: "each step says why", run: ({ capacity: c }) => {
		expect([c.step(state(2), GOOD, true).reason, c.step(state(2), { ...GOOD, load1: 10 }, true).reason, c.step(state(2), { ...GOOD, load1: 13 }, true).reason,
			c.step(state(2), { ...GOOD, diskFreeBytes: 14 * G }, true).reason]).toEqual(["normal", "normal", "cpu_busy", "disk_blocked"]);
	} },
	{ name: "a fresh start uses two slots or the lower ceiling", run: ({ capacity: c }) => {
		expect(c.initialState(GOOD)).toEqual(state(2));
		expect(c.initialState({ ...GOOD, logicalCores: 2 })).toEqual(state(1));
	} },
	{ name: "mutation runs take at most half of the total, and one when the total is one", run: ({ capacity: c }) => {
		expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map((total) => c.mutationCap(total))).toEqual([0, 1, 1, 1, 2, 2, 3, 3, 4]);
	} },
	{ name: "tests may fill the total; builds, Android and OMO checks run one at a time", run: ({ capacity: c }) => {
		const caps = (total: number) => (["test", "mutation", "build", "android", "omo-check"] as const).map((kind) => c.kindCap(kind, total));
		expect([caps(0), caps(1), caps(5)]).toEqual([[0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [5, 2, 1, 1, 1]]);
	} },
	{ name: "a written file reads back as published, with rounded figures and no temp file", run: ({ capacity: c }) => inDir((dir) => {
		const sample = { ...GOOD, load1: 2.345, availableBytes: 7.46 * G };
		c.writeCapacity(dir, c.capacityFile(state(3), "normal", sample, NOW, 42));
		expect(readdirSync(dir)).toEqual([".capacity.json"]);
		expect(JSON.parse(readFileSync(join(dir, ".capacity.json"), "utf8"))).toEqual({
			v: 1, rules: 1, total: 3, ceiling: 4, reason: "normal", at: "2026-12-22T00:00:00.000Z", pid: 42,
			sample: { cores: 14, load1: 2.3, load5: 3, pressure: 1, availableGiB: 7.5, swapGiB: 2, diskGiB: 100 },
		});
		expect(c.readCapacity(dir, NOW + 60_000)).toEqual({ total: 3, reason: "normal", source: "published", rules: 1 });
		expect(c.resumeState(c.readCapacity(dir, NOW))).toEqual(state(3));
	}) },
	{ name: "a missing, stale, future, unknown or malformed file falls back to two slots", run: ({ capacity: c }) => inDir((dir) => {
		const fallback = { total: 2, reason: null, source: "default", rules: 1 } as const;
		expect(c.readCapacity(dir, NOW)).toEqual(fallback);
		expect(c.resumeState(c.readCapacity(dir, NOW))).toBeNull();
		const good = c.capacityFile(state(3), "normal", GOOD, NOW, 42);
		c.writeCapacity(dir, good);
		expect([c.readCapacity(dir, NOW + 60_001), c.readCapacity(dir, NOW - 60_001)]).toEqual([fallback, fallback]);
		const changes: Record<string, unknown>[] = [{ v: 2 }, { rules: 0 }, { rules: "1" }, { total: 9 }, { total: -1 }, { total: 1.5 }, { total: "3" }, { reason: 7 }, { at: "soon" }, { at: 5 }];
		for (const change of changes) {
			writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ ...good, ...change }));
			expect([change, c.readCapacity(dir, NOW)]).toEqual([change, fallback]);
		}
		for (const text of ["", "null", "[]", "3", '{"v":1}']) {
			writeFileSync(join(dir, ".capacity.json"), text);
			expect([text, c.readCapacity(dir, NOW)]).toEqual([text, fallback]);
		}
	}) },
	{ name: "a blocked total and newer rules are read as published", run: ({ capacity: c }) => inDir((dir) => {
		const file = c.capacityFile(state(0), "disk_blocked", GOOD, NOW, 42);
		c.writeCapacity(dir, { ...file, rules: 2 });
		expect(c.readCapacity(dir, NOW)).toEqual({ total: 0, reason: "disk_blocked", source: "published", rules: 2 });
		c.writeCapacity(dir, { ...file, total: 8 });
		expect(c.readCapacity(dir, NOW).total).toBe(8);
	}) },
	{ name: "a day of changing samples replays to the expected totals", run: ({ capacity: c }) => {
		const quiet = GOOD, tests = { ...GOOD, load1: 9, load5: 8, availableBytes: 5 * G }, crowded = { ...GOOD, load1: 13.5, availableBytes: 3 * G };
		const squeezed = { ...GOOD, pressureLevel: 2, availableBytes: 1.5 * G }, fullDisk = { ...GOOD, diskFreeBytes: 20 * G };
		expect(totals(c, c.initialState(GOOD), [quiet, quiet, quiet, quiet, tests, tests, crowded, squeezed, squeezed, tests, quiet, quiet, quiet, quiet, fullDisk, quiet]))
			.toEqual([2, 2, 2, 3, 3, 3, 2, 1, 1, 1, 1, 1, 1, 2, 1, 1]);
	} },
];

/** Imports the module the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ capacity: await import(`${src}/heavy-capacity.ts`) });
