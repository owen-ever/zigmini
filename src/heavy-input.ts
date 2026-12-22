/**
 * Improvement 514 todo 8 (item A): while a heavy command runs, its runner checks every INPUT_CHECK_MS whether the git work
 * tree of its folder changed (HEAD and the `git status` snapshot of src/runtime/tree-state.ts, without `.omo/`). At the
 * first difference it writes `input-changed.json` `{ at }` into its kind slot once and stops checking; the gateway shows
 * that on the card and tells the owning work. Nothing is stopped. Only polling with a timer (no file watcher: fseventsd),
 * only the runner runs git, on its own folder, and a failing git call is skipped: it never ends or fails the run.
 */
import { renameSync, writeFileSync } from "node:fs";
import { git, take } from "./runtime/tree-state.ts";

export const INPUT_CHECK_MS = 30_000;
/** Agent evidence and work state, written while tests run; not input of the command. */
const IGNORED = [".omo"];

/** HEAD plus the snapshot of the work tree that holds `cwd`, as one comparable string; null outside git or when git fails. */
export async function inputState(cwd: string): Promise<string | null> {
	try {
		const [head, shot] = await Promise.all([git(cwd, ["rev-parse", "-q", "--verify", "HEAD"]).catch(() => ""), take(cwd, IGNORED)]);
		return JSON.stringify([head.trim(), [...shot].sort(([a], [b]) => a.localeCompare(b))]);
	} catch {
		return null;
	}
}

export interface InputWatch {
	/** Settles when the first state is read (or found missing). */
	readonly ready: Promise<void>;
	/** One check now; the timer calls it every interval. */
	check(): Promise<void>;
	stop(): void;
}

/** Watches the input of `cwd` and writes `marker` once at its first change. Outside git it never writes. */
export function watchInput(cwd: string, marker: string, options: { readonly intervalMs?: number; readonly now?: () => number } = {}): InputWatch {
	const now = options.now ?? Date.now;
	let base: string | null = null;
	let active = true;
	let running: Promise<void> | null = null;
	const timer = setInterval(() => void check(), options.intervalMs ?? INPUT_CHECK_MS);
	timer.unref();
	const stop = () => {
		active = false;
		clearInterval(timer);
	};
	const ready = inputState(cwd).then((state) => { base = state; });
	function check(): Promise<void> {
		running ??= ready.then(async () => {
			if (!active) return;
			const state = await inputState(cwd);
			if (!active || state === null) return;
			if (base === null) {
				base = state;
				return;
			}
			if (state === base) return;
			stop();
			const temp = `${marker}.tmp`;
			writeFileSync(temp, JSON.stringify({ at: new Date(now()).toISOString() }));
			renameSync(temp, marker);
		}).finally(() => { running = null; });
		return running;
	}
	return { ready, check, stop };
}
