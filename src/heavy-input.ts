/**
 * Improvement 514 todo 8 (item A): while a heavy command runs, its runner checks every INPUT_CHECK_MS whether the git work
 * tree of its folder changed (HEAD and the `git status` snapshot of src/runtime/tree-state.ts, without `.omo/`). At the
 * first difference it writes `input-changed.json` `{ at }` into its kind slot once and stops checking; the gateway shows
 * that on the card and tells the owning work. Nothing is stopped. Only polling with a timer (no file watcher: fseventsd),
 * only the runner runs git, on its own folder, and a failing git call is skipped: it never ends or fails the run. Each git
 * call that has not answered in GIT_LIMIT_MS is killed and counts as failed, so a git that never answers neither holds the
 * start of the command nor piles up processes, one pair per check. A mark that cannot be written ends the check (one
 * onError), never the run.
 */
import { writeFileSync } from "node:fs";
import { GIT_LIMIT_MS } from "./heavy-turn.ts";
import { replaceFile } from "./runtime/replace-file.ts";
import { git, take } from "./runtime/tree-state.ts";

export const INPUT_CHECK_MS = 30_000;
/** Agent evidence and work state, written while tests run; not input of the command. */
const IGNORED = [".omo"];

/** HEAD plus the snapshot of the work tree that holds `cwd`, as one comparable string; null outside git or when git fails. */
export async function inputState(cwd: string, limitMs = GIT_LIMIT_MS): Promise<string | null> {
	// Both calls are awaited to their end, so a check never returns while one of its git processes still runs.
	const [head, shot] = await Promise.allSettled([git(cwd, ["rev-parse", "-q", "--verify", "HEAD"], limitMs), take(cwd, IGNORED, limitMs)]);
	if (shot.status === "rejected") return null;
	// `rev-parse -q --verify HEAD` ends with 1 in a repository without a commit; any other failure (a git killed at its limit)
	// is no state, or an unread commit id would look like a changed input.
	if (head.status === "rejected" && !String(head.reason).includes("tree_check_git_failed:1:")) return null;
	const commit = head.status === "fulfilled" ? head.value.trim() : "";
	return JSON.stringify([commit, [...shot.value].sort(([a], [b]) => a.localeCompare(b))]);
}

export interface InputWatch {
	/** Settles when the first state is read (or found missing). */
	readonly ready: Promise<void>;
	/** One check now; the timer calls it every interval. */
	check(): Promise<void>;
	stop(): void;
}

export interface WatchOptions {
	readonly intervalMs?: number;
	readonly now?: () => number;
	readonly gitLimitMs?: number;
	/** Told once when the mark cannot be written; the check has stopped then. By default it prints the error. */
	readonly onError?: (error: unknown) => void;
}

/** Watches the input of `cwd` and writes `marker` once at its first change. Outside git it never writes. */
export function watchInput(cwd: string, marker: string, options: WatchOptions = {}): InputWatch {
	const now = options.now ?? Date.now;
	const limitMs = options.gitLimitMs ?? GIT_LIMIT_MS;
	const onError = options.onError ?? ((error: unknown) => console.error(error));
	let base: string | null = null;
	let active = true;
	let running: Promise<void> | null = null;
	const timer = setInterval(() => void check(), options.intervalMs ?? INPUT_CHECK_MS);
	timer.unref();
	const stop = () => {
		active = false;
		clearInterval(timer);
	};
	const ready = inputState(cwd, limitMs).then((state) => { base = state; });
	function check(): Promise<void> {
		running ??= ready.then(async () => {
			if (!active) return;
			const state = await inputState(cwd, limitMs);
			if (!active || state === null) return;
			if (base === null) {
				base = state;
				return;
			}
			if (state === base) return;
			stop();
			const temp = `${marker}.tmp`;
			try {
				writeFileSync(temp, JSON.stringify({ at: new Date(now()).toISOString() }));
				replaceFile(temp, marker);
			} catch (error) {
				onError(error);
			}
		}).finally(() => { running = null; });
		return running;
	}
	return { ready, check, stop };
}
