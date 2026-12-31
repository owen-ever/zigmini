import { GIB_PER_SLOT, memoryShort, SAMPLE_MS, SWAP_SAMPLES } from "./heavy-capacity.ts";
import type { DurationLine } from "./heavy-schedule.ts";
import { GIB, MIN_AVAILABLE_BYTES } from "./runtime/overlap-policy.ts";
import type { HostMemory } from "./runtime/resource-sample.ts";
import type { Machine } from "./runtime/tree-use.ts";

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

/**
 * How a command without a measured run starts. The operator decided on 2026-12-23: three minutes alone, measured commands may enter.
 * Since 2026-12-31 (improvement 969) the time alone ends early once the memory stands still, and the memory to have free comes from
 * the records of the same kind on this computer: most first runs are small and short, and they waited longest of all.
 */
export interface FirstRunPolicy {
	/** No other first run starts for this long after it; Infinity means until its end. */
	readonly aloneMs: number;
	/**
	 * Beside a single first run another may start earlier, once the most that one has used has not grown for this long; Infinity keeps it
	 * alone for all of aloneMs. Only the most counts, and only when it grows by a twentieth (USE_STEP), so memory that goes up and down
	 * keeps nobody back. When it grows again, it is alone again; what has started meanwhile goes on.
	 */
	readonly settledMs: number;
	/** What it needs where the records of its kind do not tell (firstNeed), and what it counts as for aloneMs; Infinity makes it wait until none runs. */
	readonly besideBytes: number;
	/** From so many measured commands on, the kind tells what a first run needs to start; Infinity leaves it at besideBytes. */
	readonly kindCommands: number;
	/** Whether a command with a measured run may start in that time when it fits beside besideBytes; false keeps everything back. */
	readonly admitMeasured: boolean;
}
/**
 * besideBytes is the share of one slot. A type check of 2026-12-23 reached 7.8 GiB, but with 8 GiB here a first run would wait
 * until nothing runs: that evening one running command left at most 8.5 GiB free. A run above its share only holds new starts back.
 */
export const FIRST_RUN: FirstRunPolicy = {
	aloneMs: 3 * 60_000, settledMs: 60_000, besideBytes: GIB_PER_SLOT * GIB, kindCommands: 20, admitMeasured: true,
};
/** The need of a first run covers this part of the commands of its kind. */
const KIND_PART = 0.9;
/** What a command that works in a virtual machine counts as: its memory cannot be measured, so it gets the share of one slot. */
export const OUTSIDE_BYTES = GIB_PER_SLOT * GIB;
/** After aloneMs a first run counts as this many times the most it has reached so far. */
export const FIRST_RUN_GROWTH = 1.5;

/** A command without room lets others pass for HOLD_MS, then holds later ranks back for DRAIN_MS while its kind has room. */
export const HOLD_MS = 10 * 60_000;
export const DRAIN_MS = 15 * 60_000;
/** Once it has been held this long it keeps them back until it starts, so it never waits for ever. */
export const HOLD_LIMIT_MS = 60 * 60_000;

/**
 * Improvement 991 (operator decision, 2026-12-31): a run is stopped when it uses more than this part of the memory of the computer and the
 * computer is short of memory at that moment. One of the two is not enough: a large command may take what nobody else needs, and memory
 * that is short because of other programs is not its fault. Of 862 measured runs only two passed this part on a computer of 16 or 24 GiB,
 * and one of them had taken 28.3 GiB on a Mac with 24 (bug 990).
 */
export const MEMORY_SHARE = 0.75;
/** The exit status of such a run, also in its history line; the time limit gives 124. */
export const MEMORY_STATUS = 122;

export interface MemoryStop {
	/** What the run used when it was stopped, its limit and the memory of the computer. */
	readonly bytes: number;
	readonly limitBytes: number;
	readonly totalBytes: number;
	/** Why the computer was short of memory: a CapacityReason. */
	readonly reason: string;
}

/** Decides at each reading of one run whether it has to stop. Swap is compared over the same time as in the gateway (step). */
export class MemoryWatch {
	private swap: readonly number[] = [];
	private sampledAt = -Infinity;
	private limitBytes = 0;

	/** `given`: the limit of this run in bytes, Infinity for none; MEMORY_SHARE of the computer by default. */
	constructor(private readonly host: () => HostMemory, private readonly given?: number) {}

	check(bytes: number, now: number): MemoryStop | null {
		const due = now - this.sampledAt >= SAMPLE_MS;
		if (!due && bytes <= this.limitBytes) return null;
		const memory = this.host();
		const swapBefore = this.swap[0] ?? memory.swapUsedBytes;
		if (due) {
			this.sampledAt = now;
			this.swap = [...this.swap, memory.swapUsedBytes].slice(-SWAP_SAMPLES);
			this.limitBytes = this.given ?? memory.memBytes * MEMORY_SHARE;
		}
		if (bytes <= this.limitBytes) return null;
		const reason = memoryShort(memory, swapBefore);
		return reason === null ? null : { bytes, limitBytes: this.limitBytes, totalBytes: memory.memBytes, reason };
	}
}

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
	/** The part of `need` that stands for a virtual machine, and the machine of the runs behind it; `by` is null when they do not agree. */
	readonly machine: { readonly by: string | null; readonly bytes: number } | null;
}

/** A run that failed or was stopped may have ended before its peak: only one that was heavy already tells something. */
function telling(line: DurationLine): boolean {
	return line.exit === 0 || useLoad(line) > 1;
}

/**
 * What a first run of `kind` needs: as much as nine of ten commands of that kind on this computer, by their records of the last
 * days. One value for each command, so that one that runs often does not decide alone; compactDurations keeps the heaviest run of
 * each command, so the value stays when the history is shortened. A command that worked in a virtual machine counts as it does
 * everywhere. App commands keep besideBytes: they work in that machine, and a few that never reached it would say "nothing". A run
 * that was stopped for its memory says nothing about other commands.
 */
function firstNeed(history: readonly DurationLine[], kind: string, now: number, policy: FirstRunPolicy): number {
	if (kind === "android") return policy.besideBytes;
	const needs = new Map<string, number>();
	for (const line of history) {
		if (line.kind !== kind || line.cmd === undefined || now - Date.parse(line.at) > USE_TRUST_MS || !telling(line) || line.exit === MEMORY_STATUS) continue;
		needs.set(line.cmd, Math.max(needs.get(line.cmd) ?? 0, Math.ceil(line.mem! * USE_MARGIN), line.out ? OUTSIDE_BYTES : 0));
	}
	if (needs.size < policy.kindCommands) return policy.besideBytes;
	return [...needs.values()].sort((a, b) => a - b)[Math.ceil(needs.size * KIND_PART) - 1]!;
}

/**
 * What the history says about the command `cmd`; `kind` lets the commands of its kind speak for a first run. A run that was stopped for its
 * memory counts until the command succeeds again: the next one then waits until it has the computer for itself, and one that went wrong
 * once does not make every later one wait for a week.
 */
export function commandUse(history: readonly DurationLine[], cmd: string | null, now: number, policy: FirstRunPolicy = FIRST_RUN, kind = ""): CommandUse {
	const runs = history.filter((line) => line.cmd !== undefined && line.cmd === cmd && now - Date.parse(line.at) <= USE_TRUST_MS);
	const succeeded = runs.filter((line) => line.exit === 0).slice(-USE_RUNS);
	const first = succeeded.length === 0;
	const last = first ? -1 : runs.lastIndexOf(succeeded.at(-1)!);
	const used = [...succeeded, ...runs.filter((line, i) => line.exit !== 0 && telling(line) && (line.exit !== MEMORY_STATUS || i > last)).slice(-USE_RUNS)];
	if (used.length === 0) return { verdict: "none", measured: null, first, need: firstNeed(history, kind, now, policy), machine: null };
	const mem = Math.max(...used.map((line) => line.mem!));
	const external = used.filter((line) => line.out);
	const outside = external.length > 0;
	const owner = external[0]?.by;
	const by = owner && external.every((line) => line.by === owner) ? owner : null;
	const measured = Math.ceil(mem * USE_MARGIN);
	const own = first ? Math.max(measured, outside ? policy.besideBytes : firstNeed(history, kind, now, policy)) : measured;
	const need = outside ? Math.max(own, OUTSIDE_BYTES) : own;
	return {
		verdict: used.some((line) => useLoad(line) > 1) ? "heavy" : "light", first, need,
		machine: need > own ? { by, bytes: need - own } : null,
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
	/** When `peak` last grew; null while that is not known. */
	readonly grownAt: number | null;
	/** Null while its claim is still going on. */
	readonly claimedAt: number | null;
	/** As in CommandUse; `from` is the size of the machine when the run claimed. */
	readonly machine?: { readonly by: string | null; readonly bytes: number; readonly from: number } | null;
}

/** Why a command may not start now: first runs are being measured, it must be alone itself, or `bytes` do not fit. */
export type Hold = { readonly why: "first_run" } | { readonly why: "alone" } | { readonly why: "memory"; readonly bytes: number };

/** The most memory a running command is expected to use before it ends; `young`: a first run in its first minutes. */
function expectedPeak({ need, bytes, peak }: Running, young: boolean, policy: FirstRunPolicy): number {
	const reached = Math.max(bytes, peak);
	if (need !== null) return Math.max(need, reached);
	const grown = reached * FIRST_RUN_GROWTH;
	return young ? Math.max(grown, policy.besideBytes) : grown;
}

/** The machine of `by`; undefined also when that program runs several, because nothing tells which one does the work. */
export function machineOf(machines: readonly Machine[], by: string): Machine | undefined {
	const matches = machines.filter((machine) => machine.by === by);
	return matches.length === 1 ? matches[0] : undefined;
}

/**
 * Whether another first run may start beside the ones that run. With aloneMs after every start they have run for one, two, three times
 * aloneMs, the youngest first, so few of them can grow at the same time. Only the second one may start earlier than that (settledMs).
 * Were each one let in after settledMs, four type checks that grow after four minutes would meet: a replay of 2026-12-23 then lacked
 * 11.2 GiB, and with this rule no more of them meet than with aloneMs alone.
 */
function mayJoin(running: readonly Running[], now: number, policy: FirstRunPolicy): boolean {
	const firsts = running.filter((run) => run.first);
	if (firsts.length === 1 && !isGrowing(firsts[0]!, now, policy)) return true;
	const ages = firsts.map((run) => now - (run.claimedAt ?? now)).sort((a, b) => a - b);
	return ages.every((age, i) => age >= (i + 1) * policy.aloneMs);
}

/** The most memory of the run has grown within settledMs, or nobody knows. */
function isGrowing({ grownAt }: Running, now: number, policy: FirstRunPolicy): boolean {
	return grownAt === null || now - grownAt < policy.settledMs;
}

/** What a command may still take from the available memory; `machine` is the part of it that a virtual machine takes. */
interface Taking {
	readonly bytes: number;
	readonly machine?: { readonly by: string | null; readonly share: number; readonly bytes: number; readonly from: number } | null;
}

function takingOf(run: Running, young: boolean, policy: FirstRunPolicy): Taking {
	const peak = expectedPeak(run, young, policy);
	const bytes = peak - run.bytes;
	const vm = run.machine;
	if (!vm || run.need === null) return { bytes };
	// A command that takes more itself than its history says uses up its share, because `need` covers both.
	return { bytes, machine: { by: vm.by, share: vm.bytes, bytes: peak - Math.max(run.need - vm.bytes, run.bytes, run.peak), from: vm.from } };
}

/**
 * What the commands may still take together. A virtual machine keeps its memory whether a command works in it or not, so what it
 * holds has already left the available memory (bug 910). The shares that stand for one machine therefore count once: less what it
 * has grown since the first of them claimed, and no more than it can still grow. Without a known machine they count in full.
 */
function stillTaken(takings: readonly Taking[], machines: readonly Machine[]): number {
	const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0);
	let bytes = total(takings.map((taking) => taking.bytes));
	for (const machine of machines) {
		if (machineOf(machines, machine.by) === undefined) continue;
		const served = takings.flatMap((taking) => taking.machine?.by === machine.by ? [taking.machine] : []);
		const counted = total(served.map((part) => part.bytes));
		const grown = Math.max(0, machine.bytes - Math.min(...served.map((part) => part.from)));
		const left = total(served.map((part) => part.share)) - grown;
		bytes -= counted - Math.max(0, Math.min(counted, machine.limit - machine.bytes, left));
	}
	return bytes;
}

/**
 * Null when a command may start beside `running`: what it needs fits into the available memory after what those commands may
 * still take and MIN_AVAILABLE_BYTES. While one of them uses more than it was counted with and more than the share of one slot,
 * nothing starts, however much is free. With nothing running a command always may start, whatever its size.
 *
 * A running first run counts as the share of one slot for all of aloneMs, also when the records of its kind let it start with less
 * and when its memory stands still. On 2026-12-31 one stood at 120 MiB for almost two minutes and then took 5.2 GiB, and the memory
 * of a command that works in a virtual machine stands still while that machine still grows.
 */
export function holdOf(command: Pick<CommandUse, "first" | "need"> & Partial<Pick<CommandUse, "machine">>, running: readonly Running[], available: number, now: number,
	policy: FirstRunPolicy = FIRST_RUN, machines: readonly Machine[] = []): Hold | null {
	const { first, need, machine } = command;
	if (running.length === 0) return null;
	const isYoung = (run: Running) => run.first && (run.claimedAt === null || now - run.claimedAt < policy.aloneMs);
	if (first ? !mayJoin(running, now, policy) : !policy.admitMeasured && running.some((run) => isYoung(run) && isGrowing(run, now, policy))) return { why: "first_run" };
	const over = running.some(({ bytes, need: counted }) => bytes > policy.besideBytes && (counted === null || bytes > counted));
	// Nothing that its machine has grown by is its own yet.
	const asking: Taking = { bytes: need, machine: machine && { by: machine.by, share: machine.bytes, bytes: machine.bytes, from: Infinity } };
	const taken = stillTaken([asking, ...running.map((run) => takingOf(run, isYoung(run), policy))], machines);
	if (!over && taken <= available - MIN_AVAILABLE_BYTES) return null;
	return need === Infinity ? { why: "alone" } : { why: "memory", bytes: need };
}

/** The clock keeps running while the kind is full; acquire suspends the drain, not the wait (bug 911). */
export function drains(heldSince: number, now: number): boolean {
	const held = now - heldSince;
	return held >= HOLD_LIMIT_MS || held % (HOLD_MS + DRAIN_MS) >= HOLD_MS;
}
