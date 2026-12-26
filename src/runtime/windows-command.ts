import { existsSync } from "node:fs";
import { findGitBash } from "../engine/git-bash.ts";
import { isWindows } from "./platform.ts";
import { walk, windowsReader } from "./tree-use.ts";
import { type WindowsJob, type WindowsKernel, windowsKernel } from "./windows-kernel.ts";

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

const END_DEPS: EndDeps = { self: process.pid, now: Date.now, sleep: (ms) => Bun.sleep(ms) };

/** Ends everything in the job but this process, and again what was started meanwhile, until nothing is left. */
export async function endJob(job: Pick<WindowsJob, "members" | "end">, deps: EndDeps = END_DEPS): Promise<void> {
	const until = deps.now() + END_LIMIT_MS;
	for (;;) {
		const left = job.members().filter((pid) => pid !== deps.self);
		if (left.length === 0 || deps.now() >= until) return;
		for (const pid of left) job.end(pid);
		await deps.sleep(END_POLL_MS);
	}
}

/** A command in a terminal that this process owns. Closing the terminal ends only the programs attached to it; this holds the detached ones too. */
export interface HeldCommand {
	/** Holds the process that was just started, and what it started meanwhile: Git's bash.exe is a starter that starts the real one at once. */
	take(pid: number): void;
	/** Resolves when every program is gone. For `graceMs` they may leave by themselves; the shortest time that was given counts. */
	end(graceMs: number): Promise<void>;
	/** The command ended by itself: what it left running goes on. */
	release(): void;
}

/** Until it is released, the command also ends with this process. */
export function holdCommand(kernel: WindowsKernel = windowsKernel(), deps: EndDeps = END_DEPS): HeldCommand {
	const job = kernel.newJob();
	let until = Infinity;
	let ending: Promise<void> | null = null;
	const finish = async () => {
		while (job.members().length > 0 && deps.now() < until) await deps.sleep(END_POLL_MS);
		await endJob(job, deps);
		job.close();
	};
	return {
		take(pid) {
			const tried = new Set<number>();
			for (let outside = [pid]; outside.length > 0;) {
				for (const each of outside) {
					tried.add(each);
					job.add(each);
				}
				const reader = windowsReader(kernel);
				const below: number[] = [];
				walk(reader, reader.children(pid), (child) => {
					below.push(child);
					return true;
				});
				const inside = new Set(job.members());
				outside = below.filter((child) => !inside.has(child) && !tried.has(child));
			}
		},
		end(graceMs) {
			until = Math.min(until, deps.now() + graceMs);
			return ending ??= finish();
		},
		release() {
			job.release();
			job.close();
		},
	};
}
