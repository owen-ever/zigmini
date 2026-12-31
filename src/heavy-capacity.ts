import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Kind } from "./heavy-slots.ts";
import { CRITICAL_PRESSURE, GIB, MAX_SWAP_GROWTH_BYTES, MIN_AVAILABLE_BYTES, NORMAL_PRESSURE } from "./runtime/overlap-policy.ts";
import { replaceFile } from "./runtime/replace-file.ts";

/**
 * Improvement 514: how many heavy commands may run at once on this computer. The gateway samples it, keeps the state of
 * step() and publishes the total in `heavy-slots/.capacity.json`; every command that takes a slot reads that file, so all
 * of them use one total whatever branch they run from (bug 505). Without a fresh file a reader uses DEFAULT_TOTAL. A
 * lower total only holds new starts; it never stops a running command.
 */

/** Used without a fresh capacity file: the fixed total before improvement 514. */
export const DEFAULT_TOTAL = 2;
export const MIN_TOTAL = 1;
/** Operator decision, 2026-12-06. */
export const MAX_TOTAL = 8;
// Estimates from a sample of 2026-12-03: two test slots used 0.94 GB together and a load of 2 to 2.5 each.
export const CORES_PER_SLOT = 3;
export const GIB_PER_SLOT = 4;
export const CRITICAL_AVAILABLE_BYTES = GIB;
// The total grows slowly and shrinks at once, so one quiet moment never starts a burst of commands. The CPU limits are shares of
// real use, not the load average: on 2026-12-22 the load was 13 to 18 on 14 cores while the cores were 36 to 49 percent busy.
export const GROW_BUSY = 0.6;
export const SHRINK_BUSY = 0.9;
export const GROW_SAMPLES = 4;
export const SWAP_SAMPLES = 4;
export const SAMPLE_MS = 15_000;
export const STALE_MS = 60_000;
/** Operator decision, 2026-12-06: under 28 GiB free one command at a time, under 15 GiB no new start. */
export const DISK_ONE_GIB = 28;
export const DISK_BLOCK_GIB = 15;
/** The slot rules this code follows. A copy that reads a higher number is too old for the folder and must not claim. */
export const HEAVY_RULES = 1;

export const CAPACITY_FILE = ".capacity.json";

/** The total grows by one after this long, while the samples are good and a command waits for it. */
export const GROW_MS = GROW_SAMPLES * SAMPLE_MS;

/** The CPU time of all cores since the computer started. */
export interface CpuTimes {
	readonly idleMs: number;
	readonly totalMs: number;
}

export interface CapacitySample {
	readonly logicalCores: number;
	readonly cpu: CpuTimes;
	readonly memBytes: number;
	readonly pressureLevel: number;
	readonly availableBytes: number;
	readonly swapUsedBytes: number;
	readonly diskFreeBytes: number;
}

export interface CapacityState {
	readonly total: number;
	/** Good samples in a row since the last growth. */
	readonly good: number;
	/** Swap use of the last SWAP_SAMPLES samples, oldest first. */
	readonly swap: readonly number[];
	/** The counters of the last sample; null before the first one. */
	readonly cpu: CpuTimes | null;
}

/** `normal` covers both good and middling samples, so the published reason changes only when a limit starts or ends. */
export type CapacityReason = "normal" | "disk_blocked" | "disk_low" | "memory_critical" | "memory_pressure" | "memory_low" | "cpu_busy" | "swap_growth";
type Level = "blocked" | "single" | "bad" | "hold" | "good";
/** Improvement 993: what the computer has too little of for one more slot while nothing asks for fewer. */
export type CapacityLack = "memory" | "cpu";

/** The most slots the cores and the memory of this computer allow. */
export function ceiling(sample: CapacitySample): number {
	const fit = Math.min(Math.floor(sample.logicalCores / CORES_PER_SLOT), Math.floor(sample.memBytes / (GIB_PER_SLOT * GIB)));
	return Math.max(MIN_TOTAL, Math.min(MAX_TOTAL, fit));
}

/** The share of CPU time in use between two samples, or null when there is no time between them. */
export function busyShare(before: CpuTimes | null, now: CpuTimes): number | null {
	if (before === null || now.totalMs <= before.totalMs) return null;
	return 1 - (now.idleMs - before.idleMs) / (now.totalMs - before.totalMs);
}

type MemoryReason = Extract<CapacityReason, "memory_critical" | "memory_pressure" | "memory_low" | "swap_growth">;

/**
 * Why the computer is short of memory, the worst reason first, or null; `swapBefore` is the swap use SWAP_SAMPLES samples ago. The gateway
 * lowers the total by it, and a run that takes most of the memory is stopped by it (improvement 991).
 */
export function memoryShort({ pressureLevel, availableBytes, swapUsedBytes }: Pick<CapacitySample, "pressureLevel" | "availableBytes" | "swapUsedBytes">,
	swapBefore: number): MemoryReason | null {
	if (pressureLevel >= CRITICAL_PRESSURE || availableBytes < CRITICAL_AVAILABLE_BYTES) return "memory_critical";
	if (pressureLevel !== NORMAL_PRESSURE) return "memory_pressure";
	if (availableBytes < MIN_AVAILABLE_BYTES) return "memory_low";
	return swapUsedBytes - swapBefore > MAX_SWAP_GROWTH_BYTES ? "swap_growth" : null;
}

/** What one sample says; `swapBefore` as in memoryShort, `busy` the CPU use since the last sample. */
export function classify(sample: CapacitySample, swapBefore: number, busy: number | null):
	{ readonly level: Level; readonly reason: CapacityReason; readonly lacks?: CapacityLack } {
	const { availableBytes, diskFreeBytes } = sample;
	if (diskFreeBytes < DISK_BLOCK_GIB * GIB) return { level: "blocked", reason: "disk_blocked" };
	if (diskFreeBytes < DISK_ONE_GIB * GIB) return { level: "single", reason: "disk_low" };
	const short = memoryShort(sample, swapBefore);
	if (short === "memory_critical") return { level: "single", reason: short };
	if (busy !== null && busy > SHRINK_BUSY && (short === null || short === "swap_growth")) return { level: "bad", reason: "cpu_busy" };
	if (short !== null) return { level: "bad", reason: short };
	if (availableBytes < MIN_AVAILABLE_BYTES + GIB_PER_SLOT * GIB) return { level: "hold", reason: "normal", lacks: "memory" };
	// The first sample after a start cannot tell the CPU use, so nothing is known to be lacking.
	if (busy === null) return { level: "hold", reason: "normal" };
	return busy < GROW_BUSY ? { level: "good", reason: "normal" } : { level: "hold", reason: "normal", lacks: "cpu" };
}

export function initialState(sample: CapacitySample): CapacityState {
	return { total: Math.min(DEFAULT_TOTAL, ceiling(sample)), good: 0, swap: [], cpu: null };
}

/** The state to go on from after a gateway restart: the total of a file that is still fresh, or null. */
export function resumeState(capacity: Capacity): CapacityState | null {
	return capacity.source === "published" ? { total: capacity.total, good: 0, swap: [], cpu: null } : null;
}

function nextTotal(level: Level, total: number, grow: boolean): number {
	switch (level) {
		case "blocked": return 0;
		case "single": return MIN_TOTAL;
		case "bad": return Math.max(MIN_TOTAL, total - 1);
		case "hold":
		case "good": return Math.max(MIN_TOTAL, grow ? total + 1 : total);
	}
}

export interface CapacityStep {
	readonly state: CapacityState;
	readonly reason: CapacityReason;
	readonly lacks?: CapacityLack;
	readonly busy: number | null;
}

/** One sample every SAMPLE_MS. `demand`: a live waiter cannot start at this total but could at the ceiling. */
export function step(state: CapacityState, sample: CapacitySample, demand: boolean): CapacityStep {
	const busy = busyShare(state.cpu, sample.cpu);
	const { level, reason, lacks } = classify(sample, state.swap[0] ?? sample.swapUsedBytes, busy);
	const good = level === "good" ? state.good + 1 : 0;
	const grow = good >= GROW_SAMPLES && demand;
	return {
		state: {
			total: Math.min(ceiling(sample), nextTotal(level, state.total, grow)),
			good: grow ? 0 : good,
			swap: [...state.swap, sample.swapUsedBytes].slice(-SWAP_SAMPLES),
			cpu: sample.cpu,
		},
		reason,
		lacks,
		busy,
	};
}

/** Operator decision, 2026-12-06: mutation runs take at most half of the total, rounded down; at a total of one, one may run. */
export function mutationCap(total: number): number {
	return total <= 1 ? total : Math.floor(total / 2);
}

/** Compilers already use every core, so builds, Android and OMO checks run one at a time. */
export function kindCap(kind: Kind, total: number): number {
	if (kind === "test") return total;
	if (kind === "mutation") return mutationCap(total);
	return Math.min(1, total);
}

export interface CapacityFile {
	readonly v: 1;
	readonly rules: number;
	readonly total: number;
	readonly ceiling: number;
	readonly reason: CapacityReason;
	/** Only below the ceiling, where it says why the total does not grow. Older copies of the tool skip it. */
	readonly lacks?: CapacityLack;
	readonly at: string;
	readonly pid: number;
	/** Rounded figures for people who read the file; nothing decides from them. */
	readonly sample: {
		readonly cores: number; readonly cpuPercent: number | null; readonly pressure: number;
		readonly availableGiB: number; readonly swapGiB: number; readonly diskGiB: number;
	};
}

export function capacityFile({ state, reason, lacks, busy }: CapacityStep, sample: CapacitySample, now: number, pid: number): CapacityFile {
	const tenth = (value: number) => Math.round(value * 10) / 10;
	const most = ceiling(sample);
	return {
		v: 1, rules: HEAVY_RULES, total: state.total, ceiling: most, reason, ...(lacks && state.total < most ? { lacks } : {}), at: new Date(now).toISOString(), pid,
		sample: {
			cores: sample.logicalCores, cpuPercent: busy === null ? null : Math.round(busy * 100), pressure: sample.pressureLevel,
			availableGiB: tenth(sample.availableBytes / GIB), swapGiB: tenth(sample.swapUsedBytes / GIB), diskGiB: tenth(sample.diskFreeBytes / GIB),
		},
	};
}

/** One rename, so a reader never sees half a file. The gateway is the only writer. */
export function writeCapacity(dir: string, file: CapacityFile): void {
	const temp = join(dir, ".capacity.tmp");
	writeFileSync(temp, JSON.stringify(file));
	replaceFile(temp, join(dir, CAPACITY_FILE));
}

export interface Capacity {
	readonly total: number;
	/** The most slots this computer allows, never less than the total; the total itself where the file does not tell. */
	readonly ceiling: number;
	/** A CapacityReason, or the word of a newer gateway; null without a published file. */
	readonly reason: string | null;
	/** A CapacityLack, or the word of a newer gateway; absent while nothing keeps the total from growing and from an older gateway. */
	readonly lacks?: string;
	readonly source: "published" | "default";
	readonly rules: number;
}

const FALLBACK: Capacity = { total: DEFAULT_TOTAL, ceiling: DEFAULT_TOTAL, reason: null, source: "default", rules: HEAVY_RULES };

/** The published total, or DEFAULT_TOTAL when the file is missing, malformed, of another version or not within STALE_MS of `now`. */
export function readCapacity(dir: string, now: number): Capacity {
	let value: Readonly<Partial<Record<"v" | "rules" | "total" | "ceiling" | "reason" | "lacks" | "at", unknown>>>;
	try {
		value = JSON.parse(readFileSync(join(dir, CAPACITY_FILE), "utf8")) ?? {};
	} catch {
		return FALLBACK;
	}
	const { v, rules, total, ceiling: most, reason, lacks, at } = value;
	if (v !== 1 || typeof rules !== "number" || !Number.isInteger(rules) || rules < 1) return FALLBACK;
	if (typeof total !== "number" || !Number.isInteger(total) || total < 0 || total > MAX_TOTAL) return FALLBACK;
	if (typeof reason !== "string" || typeof at !== "string") return FALLBACK;
	const fresh = Math.abs(now - Date.parse(at)) <= STALE_MS;
	const known = typeof most === "number" && Number.isInteger(most) && most >= total && most <= MAX_TOTAL;
	return fresh ? { total, ceiling: known ? most : total, reason, ...(typeof lacks === "string" ? { lacks } : {}), source: "published", rules } : FALLBACK;
}

/**
 * Bug 992: up to which total the slots are expected to come back, one every GROW_MS. While a limit holds the total down or the computer
 * lacks what one more slot takes, nobody knows when that ends, so the total then counts as staying as it is.
 */
export function growsTo({ total, ceiling: most, reason, lacks }: Capacity): number {
	return reason === "normal" && lacks === undefined ? most : total;
}
