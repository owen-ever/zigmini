import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GROW_MS } from "./heavy-capacity.ts";
import { HEAVY_LIMIT_MS, type HeavyWait, isKind, isoTime } from "./heavy-slots.ts";
import { USE_TRUST_MS, useLoad } from "./heavy-use.ts";
import { capLines, replaceFile } from "./runtime/replace-file.ts";

/**
 * Improvement 514 (with 596): the order in which waiting heavy commands get a free slot, and when each is expected to
 * start and end. Every waiter and the gateway compute the same order from the same files in the slot folder:
 *
 *   1. commands the operator put first (the gateway's `.work-order.json`),
 *   2. request order; requests of the same second go by the age of the work that owns them,
 *   3. but a significantly shorter command goes ahead, until the longer one has been passed MAX_OVERTAKES times or has
 *      waited MAX_OVERTAKE_WAIT_MS, so a long command is never held back for ever.
 *
 * A time that is not known never moves a command, and is shown as unknown instead of a guess. The values below and their
 * evidence are in .omo/evidence/heavy-slots-514/task-4-values.md.
 */

/** A command is significantly shorter at this share of the other's time. The operator: 4 of 60 minutes is, 30 of 60 is not. */
export const SHORT_RATIO = 0.25;
/** With SHORT_RATIO, overtakes delay a command by at most its own expected time. */
export const MAX_OVERTAKES = 4;
/** Two full test runs free a slot about every 41 minutes, so a shorter time would end overtaking before a slot is free. */
export const MAX_OVERTAKE_WAIT_MS = 60 * 60_000;
/** Compared as whole seconds: a difference between two times is not transitive, and waiters would not agree on one order. */
export const TIE_WINDOW_MS = 1_000;
/** Bug 908: the successful mutation runs, of any command, that stand in for a mutation command without a run of its own. */
export const RECENT_RUNS = 20;
export const HISTORY_RUNS = 5;
export const MIN_HISTORY_RUNS = 2;
export const HISTORY_MAX_BYTES = 256 * 1024;
export const HISTORY_KEEP = 500;
/** Measured commands kept from before the last HISTORY_KEEP lines, one line each. */
export const MEASURED_KEEP = 500;

export const DURATIONS_FILE = ".durations.jsonl";
export const WORK_ORDER_FILE = ".work-order.json";

/** One finished run, a line of DURATIONS_FILE. `ms` counts from the claim of the slot, `waitMs` from the request to the claim. */
export interface DurationLine {
	readonly v: 1;
	readonly kind: string;
	readonly key: string;
	readonly ms: number;
	readonly waitMs: number;
	readonly exit: number;
	readonly at: string;
	/**
	 * Improvement 741: the most memory (bytes) and CPU (cores) of the run with its child processes, under the key that
	 * compares runs by use (src/heavy-command.ts), all three together. `out`: the work ran in a virtual machine. Older lines and
	 * runs that could not be measured have none of them; older copies of the tool skip these fields.
	 */
	readonly cmd?: string;
	readonly mem?: number;
	readonly cpu?: number;
	readonly out?: true;
	/** Bug 910: whose virtual machine that was (RunUse.by). */
	readonly by?: string;
}

/** What an expected time rests on: past runs of the same command, or the recent mutation runs of any command. */
export type Basis = { readonly runs: number } | { readonly recent: number };

export interface Estimate {
	readonly ms: number;
	readonly maxMs: number;
	readonly basis: Basis;
}

/** A waiting command. Times are in ms; `startedAt` is when it asked for a slot, Infinity when that is not known. */
export interface Waiter {
	readonly pid: number;
	readonly kind: string;
	readonly startedAt: number;
	readonly key: string | null;
	readonly passedBy: number;
}

export interface Ranked extends Waiter {
	readonly estimate: Estimate | null;
}

/** What a run publishes about itself beside its wait marker, whose fixed keys older gateways check. */
export interface RunOrder {
	readonly v: 1;
	readonly key: string | null;
	/** Read by nobody since bug 908, but written: an older copy of the tool refuses a record without this key. */
	readonly files: null;
	readonly passedBy: number;
	/** Improvement 741: the memory to keep for the run; null for a first run. A copy that does not measure writes none. */
	readonly mem?: number | null;
	/** Bug 910: the part of `mem` that stands for a virtual machine, whose it is, and its size at the claim. Older copies count `mem` in full. */
	readonly vm?: { readonly by: string; readonly bytes: number; readonly from: number };
	/** Improvement 741: the waiter is held back by the memory rule, so a free slot says nothing about its start. */
	readonly held?: boolean;
	/** Bug 911: while due and below its kind cap, this waiter holds back later ranks. */
	readonly drain?: true;
}

export interface WorkEntry {
	/** The waiter's request time: an entry counts only for the same request, so a reused pid never matches. */
	readonly startedAt: number;
	/** When the owning work was created; a sub-task has the time of its root work. */
	readonly createdAt: number | null;
	/** The operator's order, 0 first; null for every other command. */
	readonly priority: number | null;
}

/** The gateway's facts about the waiting commands, by pid. */
export type WorkOrder = ReadonlyMap<number, WorkEntry>;

export const ALARM_WRAPPER = /^(?:\S*\/)?perl -e alarm shift; exec @ARGV.*? \d+ /;
/** The temp folders of macOS and Windows, there also below the home folder that commandText writes as `~`. */
export const TEMP_FOLDER = String.raw`(?:(?:/private)?/(?:tmp|var/folders)|(?:~|[a-z]:(?:[\\/][^\\/\s]+)*?)[\\/]AppData[\\/]Local[\\/]Temp|[a-z]:[\\/]Windows[\\/]Temp)[\\/]`;
const TEMP_PATH = new RegExp(String.raw`(?<=^|[\s=:'"])${TEMP_FOLDER}\S*`, "gi");

/**
 * The alarm wrapper and temp folders are left out, a file name inside a temp folder is kept. An ending of more than four
 * letters is no file name: it may be the random part of a mktemp name. A script that the command runs does not get here with its
 * path: scriptText (src/heavy-command.ts) names it by its content.
 */
export function bareCommand(text: string): string {
	return text.replace(ALARM_WRAPPER, "").replace(TEMP_PATH, (path) => `<tmp>${/[\\/][^\\/]+\.[a-z]{1,4}$/.exec(path)?.[0].replace("\\", "/") ?? ""}`);
}

export function textKey(text: string | Uint8Array): string {
	return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** The same command gets the same key in every run. A text that was cut for display (it ends with "…") has no key, because two commands may share its start. */
export function commandKey(text: string): string | null {
	return text.endsWith("…") ? null : textKey(bareCommand(text));
}

function median(sorted: readonly number[]): number {
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * The median of the last HISTORY_RUNS successful runs of one command, or null with fewer than MIN_HISTORY_RUNS. One run is
 * enough for a mutation command: most run once or twice, and that run tells more than the runs of other commands (bug 908).
 */
export function estimate(history: readonly DurationLine[], kind: string, key: string | null): Estimate | null {
	const runs = history.filter((line) => line.key === key && line.kind === kind && line.exit === 0).slice(-HISTORY_RUNS).map((line) => line.ms).sort((a, b) => a - b);
	return runs.length < (kind === "mutation" ? 1 : MIN_HISTORY_RUNS) ? null : { ms: median(runs), maxMs: runs.at(-1)!, basis: { runs: runs.length } };
}

/**
 * Bug 908: a mutation command without a run of its own is expected to take as long as the recent mutation runs of any
 * command. The 90th percentile (nearest rank) and not the median, because a guess that is too short would let a long run go
 * first. The history does not tell projects apart, so their runs mix here; a wrong guess is bounded by the limit of the kind
 * and by MAX_OVERTAKES.
 */
function recentMutations(history: readonly DurationLine[]): Estimate | null {
	const runs = history.filter((line) => line.kind === "mutation" && line.exit === 0).slice(-RECENT_RUNS).map((line) => line.ms).sort((a, b) => a - b);
	return runs.length < MIN_HISTORY_RUNS ? null : { ms: runs[Math.ceil(runs.length * 0.9) - 1]!, maxMs: runs.at(-1)!, basis: { recent: runs.length } };
}

/**
 * The expected time of one command, waiting or running: by its past runs, else for a mutation run by the recent ones of any
 * command, else unknown. Never longer than the limit of its kind, because the tool ends the run then.
 */
export function commandEstimate(history: readonly DurationLine[], { kind, key }: Pick<Waiter, "kind" | "key">): Estimate | null {
	const expected = estimate(history, kind, key) ?? (kind === "mutation" ? recentMutations(history) : null);
	const limit = isKind(kind) ? HEAVY_LIMIT_MS[kind] : Infinity;
	return expected && { ...expected, ms: Math.min(expected.ms, limit), maxMs: Math.min(expected.maxMs, limit) };
}

type Placed = Ranked & Pick<WorkEntry, "createdAt" | "priority">;

function compare(a: number, b: number): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function compareBase(a: Placed, b: Placed): number {
	return compare(Math.floor(a.startedAt / TIE_WINDOW_MS), Math.floor(b.startedAt / TIE_WINDOW_MS)) ||
		compare(a.createdAt ?? Infinity, b.createdAt ?? Infinity) || compare(a.startedAt, b.startedAt) || compare(a.pid, b.pid);
}

/** `moves`: how many commands already went ahead of `long` in this pass; no sidecar counts them yet. */
function mayPass(short: Ranked, long: Ranked, moves: number, now: number): boolean {
	if (!short.estimate || !long.estimate) return false;
	return short.estimate.ms <= SHORT_RATIO * long.estimate.ms && long.passedBy + moves < MAX_OVERTAKES && now - long.startedAt < MAX_OVERTAKE_WAIT_MS;
}

/** The waiters in the order in which they get a free slot. */
export function rank(waiters: readonly Waiter[], history: readonly DurationLine[], now: number, workOrder: WorkOrder): Ranked[] {
	const placed = waiters.map((waiter): Placed => {
		const entry = workOrder.get(waiter.pid);
		const known = entry?.startedAt === waiter.startedAt ? entry : undefined;
		return {
			...waiter, createdAt: known?.createdAt ?? null, priority: known?.priority ?? null,
			estimate: commandEstimate(history, waiter),
		};
	});
	const first = placed.filter((waiter) => waiter.priority !== null).sort((a, b) => compare(a.priority!, b.priority!) || compareBase(a, b));
	const rest: Placed[] = [];
	const moves = new Map<number, number>();
	for (const waiter of placed.filter((candidate) => candidate.priority === null).sort(compareBase)) {
		let at = rest.length;
		for (let long = rest[at - 1]; long && mayPass(waiter, long, moves.get(long.pid) ?? 0, now); long = rest[at - 1]) {
			moves.set(long.pid, (moves.get(long.pid) ?? 0) + 1);
			at--;
		}
		rest.splice(at, 0, waiter);
	}
	return [...first, ...rest].map(({ createdAt: _created, priority: _priority, ...waiter }) => waiter);
}

/** A running command; `claimedAt` is null for a holder of an older copy of the tool. */
export interface Holder {
	readonly pid: number;
	readonly kind: string | null;
	readonly claimedAt: number | null;
	readonly estimate: Estimate | null;
}

export interface Schedule {
	/** When each running command is expected to end; null when that is not known or already past. */
	readonly ends: ReadonlyMap<number, number | null>;
	readonly waiters: readonly {
		readonly pid: number;
		readonly position: number;
		readonly expectedStart: number | null;
		/** The basis of the run whose end frees the slot; null for a start now, at a new slot or an unknown start. */
		readonly basis: Basis | null;
	}[];
	/** When the first new slot is counted on; null when the times count on none. */
	readonly growsAt: number | null;
}

/**
 * Plays the ranked waiters forward against `total` slots and the kind caps; every kind runs under its cap (improvement
 * 514 E). `alone` names the pids of a copy from before 514 E that run alone: its exclusive mutation run, which no other
 * command may join, and its exclusive waiter, which starts only when no command runs and keeps the others out while it
 * waits. For a memory drain we also plan for an empty pool, since we cannot predict free memory. Only later ranks
 * wait for it (bug 911); unlike an old exclusive run it cannot delay an earlier rank. The slots grow from `total` to `most`, one
 * every GROW_MS from now on (bug 992): after a cut the times would else count on fewer slots than there will be in a few minutes.
 */
export function schedule(holders: readonly Holder[], ranked: readonly Ranked[], total: number, cap: (kind: string, slots: number) => number, now: number,
	alone: ReadonlySet<number>, draining: ReadonlySet<number> = new Set(), most = total): Schedule {
	const ends = new Map(holders.map(({ pid, claimedAt, estimate: expected }) => {
		const end = claimedAt === null || !expected ? null : claimedAt + expected.ms;
		return [pid, end !== null && end > now ? end : null] as const;
	}));
	let running = holders.map(({ pid, kind, estimate: expected }) => ({ pid, kind, end: ends.get(pid) ?? null, basis: expected?.basis ?? null }));
	let remaining = [...ranked];
	const starts = new Map<number, { readonly at: number; readonly basis: Basis | null }>();
	let slots = total;
	for (let time = now, basis: Basis | null = null; ;) {
		for (const waiter of remaining) {
			if (running.length >= slots || running.some((run) => alone.has(run.pid) || draining.has(run.pid))) break;
			if (!alone.has(waiter.pid) && remaining.some((other) => alone.has(other.pid) && !starts.has(other.pid))) continue;
			if (running.filter((run) => run.kind === waiter.kind).length >= cap(waiter.kind, slots)) continue;
			if ((alone.has(waiter.pid) || draining.has(waiter.pid)) && running.length > 0) break;
			starts.set(waiter.pid, { at: time, basis });
			running.push({ pid: waiter.pid, kind: waiter.kind, end: waiter.estimate && time + waiter.estimate.ms, basis: waiter.estimate?.basis ?? null });
		}
		remaining = remaining.filter((waiter) => !starts.has(waiter.pid));
		const next = running.filter((run) => run.end !== null).sort((a, b) => a.end! - b.end!)[0];
		const grows = slots < most ? now + (slots - total + 1) * GROW_MS : Infinity;
		if (remaining.length === 0 || (!next && grows === Infinity)) break;
		if (!next || grows < next.end!) {
			time = grows;
			basis = null;
			slots++;
			continue;
		}
		time = next.end!;
		basis = next.basis;
		running = running.filter((run) => run.end === null || run.end > time);
	}
	return {
		ends,
		waiters: ranked.map(({ pid }, index) => ({ pid, position: index + 1, expectedStart: starts.get(pid)?.at ?? null, basis: starts.get(pid)?.basis ?? null })),
		growsAt: slots > total ? now + GROW_MS : null,
	};
}

/** One write call in append mode, so runs that end at the same time never mix their lines. */
export function appendDuration(dir: string, line: DurationLine): void {
	appendFileSync(join(dir, DURATIONS_FILE), `${JSON.stringify(line)}\n`);
}

function isCount(value: unknown): value is number {
	return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function record(text: string): Record<string, unknown> | null {
	try {
		const value: unknown = JSON.parse(text);
		return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
	} catch {
		return null;
	}
}

function readText(path: string): string {
	try {
		return readFileSync(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return "";
		throw error;
	}
}

function durationOf(text: string): DurationLine | null {
	const line = record(text);
	if (!line || line.v !== 1 || typeof line.kind !== "string" || typeof line.key !== "string" || typeof line.at !== "string") return null;
	if (!isCount(line.ms) || !isCount(line.waitMs) || !isCount(line.exit)) return null;
	if (line.cmd !== undefined && (typeof line.cmd !== "string" || !isCount(line.mem) || typeof line.cpu !== "number" || line.cpu < 0)) return null;
	if (line.out !== undefined && line.out !== true) return null;
	if (line.by !== undefined && typeof line.by !== "string") return null;
	return line as unknown as DurationLine;
}

/** The finished runs, oldest first. A line that cannot be read is skipped: it only makes an estimate less exact. */
export function readDurations(dir: string): DurationLine[] {
	return readText(join(dir, DURATIONS_FILE)).split("\n").flatMap((text) => durationOf(text) ?? []);
}

/** Of older lines the heaviest measured run of each command, so a command that runs rarely keeps its record while it is trusted. */
function measuredRuns(lines: readonly string[], now: number): string[] {
	const kept = new Map<string, { readonly text: string; readonly load: number }>();
	for (const text of lines) {
		const line = durationOf(text);
		if (line?.cmd === undefined || line.exit !== 0 || now - Date.parse(line.at) > USE_TRUST_MS) continue;
		const load = useLoad(line);
		if ((kept.get(line.cmd)?.load ?? 0) > load) continue;
		kept.delete(line.cmd);
		kept.set(line.cmd, { text, load });
	}
	return [...kept.values()].map(({ text }) => text).slice(-MEASURED_KEEP);
}

/**
 * Shortens a file over HISTORY_MAX_BYTES to its last HISTORY_KEEP lines and measuredRuns of the lines before them. The
 * gateway calls it, and `zigmini heavy` where the switch is off; a line added meanwhile may be lost.
 */
export function compactDurations(dir: string, now: number = Date.now()): void {
	capLines(join(dir, DURATIONS_FILE), join(dir, ".durations.tmp"), HISTORY_MAX_BYTES,
		(lines) => [...measuredRuns(lines.slice(0, -HISTORY_KEEP), now), ...lines.slice(-HISTORY_KEEP)]);
}

export function runOrderName(pid: number): string {
	return `.wait-${pid}.order.json`;
}

/** Publishes the record in one rename. */
export function writeRunOrder(path: string, order: RunOrder): void {
	const temp = path.replace(/\.json$/, ".tmp");
	writeFileSync(temp, JSON.stringify(order));
	replaceFile(temp, path);
}

export function readRunOrder(path: string): RunOrder | null {
	const value = record(readText(path));
	if (!value || value.v !== 1 || !isCount(value.passedBy)) return null;
	const { key, passedBy, mem, held, vm } = value;
	if ((key !== null && typeof key !== "string") || (mem !== undefined && mem !== null && !isCount(mem))) return null;
	const order = { v: 1, key, files: null, passedBy, ...(mem === undefined ? {} : { mem }), ...(held === true ? { held } : {}),
		...(value.drain === true ? { drain: true as const } : {}) } as const;
	const { by, bytes, from } = (vm && typeof vm === "object" ? vm : {}) as Partial<Record<"by" | "bytes" | "from", unknown>>;
	return typeof by === "string" && isCount(bytes) && isCount(from) && isCount(mem) && bytes <= mem ? { ...order, vm: { by, bytes, from } } : order;
}

/** A live wait marker with the waiter's own record; an older copy of the tool writes none, so its display text stands in. */
export function waiterOf(wait: Pick<HeavyWait, "pid" | "command" | "startedAt"> & { readonly kind: string }, order: RunOrder | null): Waiter {
	return {
		pid: wait.pid, kind: wait.kind, startedAt: wait.startedAt === null ? Infinity : Date.parse(wait.startedAt),
		key: order ? order.key : wait.command === null ? null : commandKey(wait.command), passedBy: order?.passedBy ?? 0,
	};
}

/** Publishes the gateway's facts in one rename; the gateway is the only writer. */
export function writeWorkOrder(dir: string, order: WorkOrder): void {
	const iso = (time: number | null) => time === null ? null : new Date(time).toISOString();
	const waiters = Object.fromEntries([...order].map(([pid, { startedAt, createdAt, priority }]) => [pid, { startedAt: iso(startedAt), createdAt: iso(createdAt), priority }]));
	const temp = join(dir, ".work-order.tmp");
	writeFileSync(temp, JSON.stringify({ v: 1, waiters }));
	replaceFile(temp, join(dir, WORK_ORDER_FILE));
}

/** The gateway's facts; without a readable file every waiter goes by its request time alone. */
export function readWorkOrder(dir: string): WorkOrder {
	const value = record(readText(join(dir, WORK_ORDER_FILE)));
	const order = new Map<number, WorkEntry>();
	if (!value || value.v !== 1 || !value.waiters || typeof value.waiters !== "object") return order;
	for (const [pid, entry] of Object.entries(value.waiters as Record<string, Partial<Record<keyof WorkEntry, unknown>> | null>)) {
		const startedAt = isoTime(entry?.startedAt);
		if (!/^[1-9]\d*$/.test(pid) || !entry || startedAt === null) continue;
		const { createdAt, priority } = entry;
		if ((createdAt !== null && isoTime(createdAt) === null) || (priority !== null && !isCount(priority))) continue;
		order.set(Number(pid), { startedAt: Date.parse(startedAt), createdAt: createdAt === null ? null : Date.parse(createdAt as string), priority });
	}
	return order;
}
