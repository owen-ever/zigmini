import type { DurationLine, Estimate, Holder } from "./heavy-schedule.ts";
import type { HeavyHolder } from "./heavy-slots.ts";
import { useLoad } from "./heavy-use.ts";
import type { RunUse } from "./runtime/tree-use.ts";

/**
 * Improvement 514 B: the decisions a waiting heavy command makes at each poll. Plain functions of the facts the engine
 * reads (the ranked queue, the holders, the clock, git); no timer, no loop and no claim here. The order itself comes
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
	/** A slot is free now that this waiter could use (total and its kind cap). */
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
 * An exclusive waiter (the exclusive-wait folder) is a mutation run of a copy from before improvement 514 E or a command
 * that the memory rule holds back (improvement 741, drains() in heavy-use.ts). While it waits, another waiter may start only when it is expected to end before the current
 * holders do. The exclusive waiter cannot starve: it needs every slot free, which happens when the holders end, at the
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

const BASE_REFS = ["origin/dev", "origin/HEAD"] as const;

/**
 * The change size of a mutation run (task-4-values.md): files that differ from the merge base with origin/dev (else
 * origin/HEAD, else HEAD), committed and uncommitted, plus untracked files, each once. A rename counts as both paths,
 * as in scripts/mutation-select.ts, whose runs set MS_PER_CHANGED_FILE. Null outside a git tree or when git fails.
 * No call takes a git lock, so a waiter never blocks the work in its own tree, and a call that has not answered in
 * `limitMs` or could not start counts as failed, so the size never holds a command.
 */
export async function changedFiles(cwd: string, run: GitRunner = runGit, limitMs = GIT_LIMIT_MS): Promise<number | null> {
	const git = async (...args: string[]) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), limitMs); });
		try {
			const result = await Promise.race([run(cwd, ["--no-optional-locks", ...args]).catch(() => null), late]);
			return result !== null && result.code === 0 ? result.stdout : null;
		} finally {
			clearTimeout(timer);
		}
	};
	if ((await git("rev-parse", "--is-inside-work-tree"))?.trim() !== "true") return null;
	let base = "HEAD";
	for (const ref of BASE_REFS) {
		if (await git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`) === null) continue;
		const mergeBase = await git("merge-base", "HEAD", ref);
		if (mergeBase === null) return null;
		base = mergeBase.trim();
		break;
	}
	const tracked = await git("diff", "--name-only", "--no-renames", "-z", base, "--", ":/");
	const untracked = await git("ls-files", "--others", "--exclude-standard", "-z", "--", ":/");
	if (tracked === null || untracked === null) return null;
	return new Set(`${tracked}${untracked}`.split("\0").filter(Boolean)).size;
}

export interface FinishedRun {
	readonly kind: string;
	readonly key: string | null;
	readonly requestedAt: number;
	readonly claimedAt: number;
	readonly endedAt: number;
	readonly files: number | null;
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
	const use = run.cmd && run.use ? { cmd: run.cmd, mem: run.use.mem, cpu: run.use.cpu, ...(run.use.outside ? { out: true as const } : {}) } : null;
	if (run.key === null || (run.exit === null && (use === null || useLoad(use) <= 1))) return null;
	const line: DurationLine = {
		v: 1, kind: run.kind, key: run.key, ms: Math.max(0, Math.round(run.endedAt - run.claimedAt)),
		waitMs: Math.max(0, Math.round(run.claimedAt - run.requestedAt)), exit: run.exit ?? STOPPED_EXIT, at: new Date(run.endedAt).toISOString(), ...use,
	};
	return run.files === null ? line : { ...line, files: run.files };
}
