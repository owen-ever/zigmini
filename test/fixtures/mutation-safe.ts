import { realpathSync, rmSync, statSync } from "node:fs";

// Bug 137: the only code that removes runner temp dirs, kept out of every mutation region so a mutant of the runners
// (test/fixtures/mutation.ts, scripts/mutation-run.ts) cannot point it at a system path. A mutant once removed the bun binary.

const TEMP_ROOT = /^(?:\/private)?(?:\/tmp|\/var\/folders)\//;
const TEMP_NAME = /\/zgw-mutant-[^/]+$/;

/** Removes a runner temp dir: its real path must be a dir named zgw-mutant-* under /tmp or /var/folders. Missing is fine. */
export function removeTemp(path: string): void {
	let real: string;
	try {
		real = realpathSync(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT" && TEMP_ROOT.test(path) && TEMP_NAME.test(path)) return;
		throw new Error(`mutation_temp_refused:${path}`);
	}
	if (!TEMP_ROOT.test(real) || !TEMP_NAME.test(real) || !statSync(real).isDirectory()) throw new Error(`mutation_temp_refused:${path}`);
	rmSync(real, { recursive: true, force: true });
}

/**
 * Bug 133: SIGKILLs every other process whose command line names a path inside the runner temp dir `dir` (zgw-mutant-*
 * under /tmp or /var/folders). It catches what a tree walk cannot: a descendant that became an orphan (parent 1) in its own
 * group before its ancestors were killed. macOS shows /var and /tmp paths with or without /private, so both forms count.
 */
export async function reapTree(dir: string): Promise<void> {
	if (!TEMP_ROOT.test(dir) || !TEMP_NAME.test(dir)) throw new Error(`mutation_reap_refused:${dir}`);
	const bare = dir.replace(/^\/private/, "");
	const names = [`${bare}/`, `/private${bare}/`];
	for (const line of (await Bun.$`/bin/ps -axo pid=,command=`.quiet().text()).split("\n")) {
		const match = /^\s*(\d+)\s(.*)$/.exec(line);
		if (!match || Number(match[1]) === process.pid || !names.some((name) => match[2]!.includes(name))) continue;
		try {
			process.kill(Number(match[1]), "SIGKILL");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
}

/** The bun the runners start: ZGW_MUTATION_BUN (a sandbox link set by the runner's own mutation suite), else this bun. */
export function bunPath(): string {
	return process.env.ZGW_MUTATION_BUN ?? process.execPath;
}
