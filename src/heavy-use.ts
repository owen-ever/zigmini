import { GIB_PER_SLOT } from "./heavy-capacity.ts";
import type { DurationLine } from "./heavy-schedule.ts";
import { GIB, MIN_AVAILABLE_BYTES } from "./runtime/overlap-policy.ts";

/**
 * Improvement 741: what the measured runs of a command say about the next one. The history (heavy-schedule.ts) keeps the
 * most memory and CPU each run reached; here they become the answer of `heavy check`, the memory a command needs, and the
 * decision whether it may start beside the commands that run now. Plain functions of facts the engine reads.
 *
 * Why: on 2026-12-23 six type checks started at once and took 35 GB on a 24 GB Mac. The slot count follows the state of the
 * Mac at that moment, and nobody knew what the commands were about to take.
 */

/** A command is light up to both limits (operator decision, 2026-12-23). A light command may run outside a heavy slot. */
export const LIGHT_BYTES = GIB;
export const LIGHT_CORES = 2;

/** Code grows and its commands with it, so an old measurement ends, the largest of the last runs counts, and a margin is added. */
export const USE_TRUST_MS = 7 * 24 * 60 * 60_000;
export const USE_RUNS = 5;
export const USE_MARGIN = 1.25;

/** How a command without a measured run starts (operator decision, 2026-12-23: three minutes alone, measured commands may enter). */
export interface FirstRunPolicy {
	/** No other first run starts for this long after it; Infinity means until its end. */
	readonly aloneMs: number;
	/** It starts beside running commands only with this much memory for itself; Infinity makes it wait until none runs. */
	readonly besideBytes: number;
	/** Whether a command with a measured run may start in that time when it fits beside besideBytes; false keeps everything back. */
	readonly admitMeasured: boolean;
}
/**
 * besideBytes is the share of one slot. A type check of 2026-12-23 reached 7.8 GiB, but with 8 GiB here a first run would wait
 * until nothing runs: that evening one running command left at most 8.5 GiB free. A run above its share only holds new starts back.
 */
export const FIRST_RUN: FirstRunPolicy = { aloneMs: 3 * 60_000, besideBytes: GIB_PER_SLOT * GIB, admitMeasured: true };
/** What a command that works in a virtual machine counts as: its memory cannot be measured, so it gets the share of one slot. */
export const OUTSIDE_BYTES = GIB_PER_SLOT * GIB;
/** After aloneMs a first run counts as this many times the most it has reached so far. */
export const FIRST_RUN_GROWTH = 1.5;

/** A command without room lets others pass for HOLD_MS, then keeps new starts back for DRAIN_MS, and so on. */
export const HOLD_MS = 10 * 60_000;
export const DRAIN_MS = 15 * 60_000;
/** Once it has been held this long it keeps them back until it starts, so it never waits for ever. */
export const HOLD_LIMIT_MS = 60 * 60_000;

/** How heavy a measured run was: up to 1 is light. Work done in a virtual machine cannot be measured, so it never is. */
export function useLoad({ mem = 0, cpu = 0, out }: Pick<DurationLine, "mem" | "cpu" | "out">): number {
	return out ? Infinity : Math.max(mem / LIGHT_BYTES, cpu / LIGHT_CORES);
}

export interface CommandUse {
	readonly verdict: "light" | "heavy" | "none";
	/** The largest measured values and the last time they were measured; null without a record. */
	readonly measured: { readonly mem: number; readonly cpu: number; readonly at: string; readonly runs: number; readonly outside: boolean } | null;
	/** True until a run of the command succeeded and was measured. */
	readonly first: boolean;
	/** The memory to have free for it. */
	readonly need: number;
}

/**
 * What the history says about the command `cmd`. A run that failed or was stopped may have ended before its peak: it never
 * makes a command light, but one that was heavy already shows that the command is.
 */
export function commandUse(history: readonly DurationLine[], cmd: string | null, now: number, policy: FirstRunPolicy = FIRST_RUN): CommandUse {
	const runs = history.filter((line) => line.cmd !== undefined && line.cmd === cmd && now - Date.parse(line.at) <= USE_TRUST_MS);
	const succeeded = runs.filter((line) => line.exit === 0).slice(-USE_RUNS);
	const used = [...succeeded, ...runs.filter((line) => line.exit !== 0 && useLoad(line) > 1).slice(-USE_RUNS)];
	const first = succeeded.length === 0;
	if (used.length === 0) return { verdict: "none", measured: null, first, need: policy.besideBytes };
	const mem = Math.max(...used.map((line) => line.mem!));
	const outside = used.some((line) => line.out === true);
	const needs = [Math.ceil(mem * USE_MARGIN)];
	if (outside) needs.push(OUTSIDE_BYTES);
	if (first) needs.push(policy.besideBytes);
	return {
		verdict: used.some((line) => useLoad(line) > 1) ? "heavy" : "light", first, need: Math.max(...needs),
		measured: { mem, cpu: Math.max(...used.map((line) => line.cpu!)), at: used.map((line) => line.at).sort().at(-1)!, runs: used.length, outside },
	};
}

/** A running command as the memory rule sees it. */
export interface Running {
	/** It has no measured run yet. */
	readonly first: boolean;
	/** What its history says it needs; null for a first run and for a run of an older copy of the tool. */
	readonly need: number | null;
	/** In use now, and the most since it started. */
	readonly bytes: number;
	readonly peak: number;
	/** Null while its claim is still going on. */
	readonly claimedAt: number | null;
}

/** Why a command may not start now: a first run is alone, it must be alone itself, or `bytes` do not fit. */
export type Hold = { readonly why: "first_run" } | { readonly why: "alone" } | { readonly why: "memory"; readonly bytes: number };

/** The most memory a running command is expected to use before it ends; `alone`: a first run in its first minutes. */
function expectedPeak({ need, bytes, peak }: Running, alone: boolean, policy: FirstRunPolicy): number {
	const reached = Math.max(bytes, peak);
	if (need !== null) return Math.max(need, reached);
	const grown = reached * FIRST_RUN_GROWTH;
	return alone ? Math.max(grown, policy.besideBytes) : grown;
}

/**
 * Null when a command may start beside `running`: what it needs fits into the available memory after what those commands may
 * still take and MIN_AVAILABLE_BYTES. While one of them uses more than it was counted with and more than the share of a first
 * run, nothing starts, however much is free. With nothing running a command always may start, whatever its size.
 */
export function holdOf({ first, need }: Pick<CommandUse, "first" | "need">, running: readonly Running[], available: number, now: number, policy: FirstRunPolicy = FIRST_RUN): Hold | null {
	if (running.length === 0) return null;
	const isAlone = (run: Running) => run.first && (run.claimedAt === null || now - run.claimedAt < policy.aloneMs);
	if (running.some(isAlone) && (first || !policy.admitMeasured)) return { why: "first_run" };
	const over = running.some(({ bytes, need: counted }) => bytes > policy.besideBytes && (counted === null || bytes > counted));
	const growth = running.reduce((sum, run) => sum + expectedPeak(run, isAlone(run), policy) - run.bytes, 0);
	if (!over && need <= available - growth - MIN_AVAILABLE_BYTES) return null;
	return need === Infinity ? { why: "alone" } : { why: "memory", bytes: need };
}

/** Whether a command held back since `heldSince` keeps new starts back now. */
export function drains(heldSince: number, now: number): boolean {
	const held = now - heldSince;
	return held >= HOLD_LIMIT_MS || held % (HOLD_MS + DRAIN_MS) >= HOLD_MS;
}
