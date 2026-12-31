import type { DurationLine, Estimate, Holder } from "./heavy-schedule.ts";
import type { HeavyHolder } from "./heavy-slots.ts";
import { useLoad } from "./heavy-use.ts";
import type { RunUse } from "./runtime/tree-use.ts";

/**
 * Improvement 514 B: the decisions a waiting heavy command makes at each poll. Plain functions of the facts the engine
 * reads (the ranked queue, the holders, the clock); no timer, no loop and no claim here. The order itself comes
 * from rank() in heavy-schedule.ts, the folder view from heavy-queue.ts.
 */

/** A waiter of rank r claims after it has seen a usable slot free for r of these in a row. */
export const RANK_DELAY_MS = 1_000;
/** A backfill run must fit the window with a quarter to spare, because its longest past run is only a past run. */
export const BACKFILL_MARGIN = 1.25;
/** A git call of a waiting or running heavy command that has not answered by then counts as failed (improvement 514 A). */
export const GIT_LIMIT_MS = 10_000;

export interface TurnFacts {
	/** The pids of the live waiters in rank order, this waiter included. */
	readonly order: readonly number[];
	readonly pid: number;
	/** This waiter could start now: a slot is free for it (total and its kind cap), and the memory rule has room for it (bug 967). */
	readonly usable: boolean;
	/** From the previous poll's Turn; null at the first poll. */
	readonly freeSince: number | null;
	/**
	 * The last claim stepped back (a collision): the count starts again, so claimers that collided part by their rank delays
	 * instead of claiming together again.
	 */
	readonly restart?: boolean;
	readonly now: number;
}

export interface Turn {
	/** 0-based; a waiter missing from the order (its marker was not read) counts as last. */
	readonly position: number;
	/** Since when a usable slot has been free without a break; the next poll passes it back. */
	readonly freeSince: number | null;
	readonly claim: boolean;
}

/**
 * Soft priority: a better-ranked waiter that cannot use the slot (kind cap full, dead, an old copy that never ranks)
 * only delays the others by its rank in seconds, so the queue never blocks. A newcomer ranks itself first: with nobody
 * ahead (position 0) it claims at once.
 */
export function turn(facts: TurnFacts): Turn {
	const found = facts.order.indexOf(facts.pid);
	const position = found < 0 ? facts.order.length : found;
	if (!facts.usable) return { position, freeSince: null, claim: false };
	const freeSince = facts.restart === true || facts.freeSince === null || facts.freeSince > facts.now ? facts.now : facts.freeSince;
	return { position, freeSince, claim: facts.now - freeSince >= position * RANK_DELAY_MS };
}

export interface Overtakes {
	/** The runs already looked at, as `<pid>@<request time>`, so a reused pid is a new run. */
	readonly seen: ReadonlySet<string>;
	/** New holders in this call that asked for a slot after this waiter did. */
	readonly count: number;
}

/**
 * The request time of a holder is `startedAt` of its info.json (slotInfo is written before the wait starts; the claim
 * time is `claimedAt`, from run.json). A holder whose info.json is missing or unreadable has no request time and is not
 * counted.
 */
export function overtakes(requestedAt: number, seen: ReadonlySet<string>, holders: readonly Pick<HeavyHolder, "pid" | "startedAt">[]): Overtakes {
	const next = new Set(seen);
	let count = 0;
	for (const { pid, startedAt } of holders) {
		if (startedAt === null) continue;
		const run = `${pid}@${startedAt}`;
		if (next.has(run)) continue;
		next.add(run);
		if (Date.parse(startedAt) > requestedAt) count++;
	}
	return { seen: next, count };
}

/** The longest expected remaining time of the holders; 0 when any of them has no known end. */
function backfillWindow(holders: readonly Pick<Holder, "claimedAt" | "estimate">[], now: number): number {
	let window = 0;
	for (const { claimedAt, estimate } of holders) {
		if (claimedAt === null || estimate === null) return 0;
		window = Math.max(window, claimedAt + estimate.ms - now);
	}
	return window;
}

/**
 * A pre-514 E exclusive waiter keeps all other waiters back. A memory drain keeps only later ranks back while its kind
 * has room (bug 911). Either allows a backfill expected to end before the current holders do. Even a command needing
 * every slot free can then start when the holders end, at the
 * end of the window W. A backfill run is expected to end inside W, so the window never grows past W; W only shrinks
 * as time passes, and at 0 nothing fits. An unknown holder or waiter never backfills, and an overrun only delays the
 * exclusive waiter until that run's own time limit.
 */
export function mayBackfill(estimate: Estimate | null, holders: readonly Pick<Holder, "claimedAt" | "estimate">[], now: number): boolean {
	const window = backfillWindow(holders, now);
	return estimate !== null && window > 0 && estimate.maxMs * BACKFILL_MARGIN <= window;
}

export type GitRunner = (cwd: string, args: readonly string[]) => Promise<{ readonly code: number; readonly stdout: string }>;

/** git in `cwd`; a call still running after GIT_LIMIT_MS is killed. */
export const runGit: GitRunner = async (cwd, args) => {
	const child = Bun.spawn(["git", ...args], { cwd, stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: GIT_LIMIT_MS, killSignal: "SIGKILL", windowsHide: true });
	const [code, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()]);
	return { code, stdout };
};

export interface FinishedRun {
	readonly kind: string;
	readonly key: string | null;
	readonly requestedAt: number;
	readonly claimedAt: number;
	readonly endedAt: number;
	/** The exit status, 128 + n when the command died by its own signal; null for a run stopped from outside: cancel, signal or time limit. */
	readonly exit: number | null;
	/** Improvement 741: the key that compares runs by use, and what the run reached; absent where it could not be measured. */
	readonly cmd?: string | null;
	readonly use?: RunUse | null;
}

/** The exit status written for a run stopped from outside: any failure, so no reader takes its time for an estimate. */
const STOPPED_EXIT = 124;

/**
 * The history line of a finished run; null without a key. The time of a run stopped from outside says nothing, so it gets a
 * line only when it was heavy already.
 */
export function historyLine(run: FinishedRun): DurationLine | null {
	const outside = run.use?.outside ? { out: true as const, ...(run.use.by ? { by: run.use.by } : {}) } : {};
	const use = run.cmd && run.use ? { cmd: run.cmd, mem: run.use.mem, cpu: run.use.cpu, ...outside } : null;
	if (run.key === null || (run.exit === null && (use === null || useLoad(use) <= 1))) return null;
	return {
		v: 1, kind: run.kind, key: run.key, ms: Math.max(0, Math.round(run.endedAt - run.claimedAt)),
		waitMs: Math.max(0, Math.round(run.claimedAt - run.requestedAt)), exit: run.exit ?? STOPPED_EXIT, at: new Date(run.endedAt).toISOString(), ...use,
	};
}
