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

/** The bun the runners start: ZGW_MUTATION_BUN (a sandbox link set by the runner's own mutation suite), else this bun. */
export function bunPath(): string {
	return process.env.ZGW_MUTATION_BUN ?? process.execPath;
}
