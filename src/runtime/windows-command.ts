import { existsSync } from "node:fs";
import { findGitBash } from "../engine/git-bash.ts";
import { isWindows } from "./platform.ts";
import type { WindowsJob } from "./windows-kernel.ts";

export interface StartOptions {
	readonly env: Record<string, string | undefined>;
	readonly stdin: "inherit";
	readonly stdout: "inherit";
	readonly stderr: "inherit";
	readonly detached?: boolean;
}

type Started = Bun.Subprocess<"inherit", "inherit", "inherit">;
const spawn = (command: readonly string[], options: StartOptions): Started => Bun.spawn([...command], { ...options, windowsHide: true });

/** What Windows answers for a command that is no program or batch file of its own: no such file, or a script with a #! line. */
const NOT_A_PROGRAM = new Set(["ENOENT", "EFTYPE"]);

/**
 * Starts a command as the shell it was typed in does. Agents on Windows type in Git Bash, where a script (`./gradlew`) or a tool
 * of Git (`sleep`) is a command too; Windows itself starts neither, so Git Bash starts those. Programs are started directly: Git Bash
 * would rewrite an argument that looks like a path a second time.
 */
export function startCommand(command: readonly string[], options: StartOptions, platform: string = process.platform,
	start: typeof spawn = spawn, bash: () => string | undefined = () => findGitBash(process.env, existsSync)): Started {
	try {
		return start(command, options);
	} catch (error) {
		const shell = isWindows(platform) && NOT_A_PROGRAM.has((error as NodeJS.ErrnoException).code ?? "") ? bash() : undefined;
		if (shell === undefined) throw error;
		return start([shell, "-c", 'exec "$@"', "zigmini", ...command], options);
	}
}

/** Windows ends a process at once; the limit bounds the wait for one that hangs in a driver. */
export const END_LIMIT_MS = 10_000;
const END_POLL_MS = 10;

export interface EndDeps {
	readonly self: number;
	readonly now: () => number;
	readonly sleep: (ms: number) => Promise<void>;
}

/** Ends everything in the job but this process, and again what was started meanwhile, until nothing is left. */
export async function endJob(job: Pick<WindowsJob, "members" | "end">, deps: EndDeps = { self: process.pid, now: Date.now, sleep: (ms) => Bun.sleep(ms) }): Promise<void> {
	const until = deps.now() + END_LIMIT_MS;
	for (;;) {
		const left = job.members().filter((pid) => pid !== deps.self);
		if (left.length === 0 || deps.now() >= until) return;
		for (const pid of left) job.end(pid);
		await deps.sleep(END_POLL_MS);
	}
}
