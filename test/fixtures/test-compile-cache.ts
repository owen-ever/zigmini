import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Env } from "../../src/runtime/paths.ts";

/**
 * Bug 451: tests start engines, bridges and gateways from folders that exist only for one test (engine clones, mutant
 * copies, temp homes). Bun keys a compile-cache entry by the absolute source path, so those children left entries in the
 * cache they inherited (the bridge's, or $TMPDIR/node-compile-cache) that nothing reads again. test/preload.ts gives the
 * children of each `bun test` process a cache folder of its own and removes it after the process's last test (a global
 * afterAll: `bun test` runs no process "exit" handler), or when the process is stopped by SIGTERM, SIGINT or SIGHUP (a
 * timed-out or cancelled run; the signal is then raised again so the process still ends by it). A `bun test` started by a
 * test keeps its parent's folder and leaves the removal to the parent.
 */
const STOP_SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

export const OWNER_ENV = "ZGW_TEST_COMPILE_CACHE";

/**
 * Bug 572: the time limit of the removal hook. Bun gives a hook registered in the preload its default limit of 5 s; a
 * file's setDefaultTimeout does not reach it. A shared contract run leaves about 49,000 entries (about 700 MiB, roughly
 * 4,000 per engine clone), and removing them took 3.9 to 5.6 s, so the run failed with "(unnamed) a beforeEach/afterEach
 * hook timed out" after all its tests passed. The removal is synchronous, so the limit cannot stop it; it only reports a
 * removal slower than this, which would mean the cache has grown many times over.
 */
export const REMOVAL_LIMIT_MS = 120 * 1000;

export function testCompileCache(env: Env, makeTemp: () => string): { readonly dir: string; readonly owned: boolean } {
	const parent = env[OWNER_ENV];
	if (parent !== undefined && parent !== "" && env.NODE_COMPILE_CACHE === parent) return { dir: parent, owned: false };
	return { dir: makeTemp(), owned: true };
}

export function useTestCompileCache(atEnd: (cleanup: () => void, limitMs: number) => void, env: Record<string, string | undefined> = process.env): void {
	const cache = testCompileCache(env, () => mkdtempSync(join(tmpdir(), "zgw-compile-cache-")));
	env.NODE_COMPILE_CACHE = cache.dir;
	env[OWNER_ENV] = cache.dir;
	if (!cache.owned) return;
	const remove = () => rmSync(cache.dir, { recursive: true, force: true });
	atEnd(remove, REMOVAL_LIMIT_MS);
	for (const signal of STOP_SIGNALS) {
		process.once(signal, () => {
			remove();
			process.kill(process.pid, signal);
		});
	}
}
