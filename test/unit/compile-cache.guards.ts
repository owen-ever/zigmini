import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 451 (the bridge-owned compile cache and its pruning, and the per-test-process cache of
// test/preload.ts). They take the modules as a parameter so the mutation run can execute them against a mutated copy.

export interface Modules {
	readonly cache: typeof import("../../src/runtime/compile-cache.ts");
	readonly test: typeof import("../fixtures/test-compile-cache.ts");
}

const NOW = 1_000_000_000;
const LIMITS = { maxBytes: 1000, maxAgeMs: 100, inUseMs: 10 };
const entry = (name: string, idleMs: number, bytes = 10) => ({ path: `/c/v/${name}`, bytes, usedMs: NOW - idleMs });
const names = (entries: readonly { path: string }[]) => entries.map((item) => item.path.slice("/c/v/".length));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the cache folder and limits are the gateway-owned ones", run: (m) => {
		strictEqual(m.cache.compileCacheDir("/h/.zigmini"), "/h/.zigmini/cache/node-compile-cache");
		deepStrictEqual(m.cache.COMPILE_CACHE_LIMITS, { maxBytes: 2 * 1024 ** 3, maxAgeMs: 7 * 24 * 3_600_000, inUseMs: 3_600_000 });
		strictEqual(m.cache.COMPILE_CACHE_PRUNE_EVERY_MS, 6 * 3_600_000);
	} },
	{ name: "entries unused past the age limit go even when the cache is under the size cap", run: (m) => {
		const remove = m.cache.entriesToRemove([entry("fresh", 50), entry("edge", 100), entry("old", 101), entry("older", 500)], NOW, LIMITS);
		deepStrictEqual(names(remove), ["older", "old"]);
		deepStrictEqual(m.cache.entriesToRemove([], NOW, LIMITS), []);
	} },
	{ name: "over the size cap the least recently used go until the total fits", run: (m) => {
		const entries = [entry("c", 30, 100), entry("a", 50, 100), entry("d", 20, 100), entry("b", 40, 100)];
		deepStrictEqual(names(m.cache.entriesToRemove(entries, NOW, { ...LIMITS, maxBytes: 250 })), ["a", "b"]);
		deepStrictEqual(names(m.cache.entriesToRemove(entries, NOW, { ...LIMITS, maxBytes: 300 })), ["a"]);
		deepStrictEqual(names(m.cache.entriesToRemove(entries, NOW, { ...LIMITS, maxBytes: 400 })), []);
		deepStrictEqual(names(m.cache.entriesToRemove(entries, NOW, { ...LIMITS, maxBytes: 399 })), ["a"]);
	} },
	{ name: "an entry used within the in-use window stays even past the cap and the age limit", run: (m) => {
		const limits = { maxBytes: 0, maxAgeMs: 0, inUseMs: 10 };
		deepStrictEqual(names(m.cache.entriesToRemove([entry("busy", 9), entry("idle", 10), entry("now", 0)], NOW, limits)), ["idle"]);
		deepStrictEqual(names(m.cache.entriesToRemove([entry("busy", 9, 5000)], NOW, LIMITS)), []);
	} },
	{ name: "pruning reads only Bun's version folders, removes the picked files and counts what it saw", run: async (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-compile-cache-guard-"));
		try {
			const cache = join(root, "node-compile-cache");
			deepStrictEqual(await m.cache.pruneCompileCache(cache, Date.now(), LIMITS), { entries: 0, bytes: 0, removed: 0, removedBytes: 0 });
			mkdirSync(join(cache, "v1"), { recursive: true });
			mkdirSync(join(cache, "v2"));
			const now = Date.now();
			const file = (path: string, bytes: number, idleMs: number) => {
				writeFileSync(join(cache, path), "x".repeat(bytes));
				const at = (now - idleMs) / 1000;
				utimesSync(join(cache, path), at, at);
			};
			file("v1/old", 7, 10 * 24 * 3_600_000);
			file("v1/fresh", 3, 0);
			file("v2/aged", 5, 200_000);
			file("stray", 11, 10 * 24 * 3_600_000);
			const limits = { maxBytes: 1000, maxAgeMs: 100_000, inUseMs: 1000 };
			deepStrictEqual(await m.cache.pruneCompileCache(cache, now, limits), { entries: 3, bytes: 15, removed: 2, removedBytes: 12 });
			deepStrictEqual(["v1/old", "v1/fresh", "v2/aged", "stray"].map((path) => existsSync(join(cache, path))), [false, true, false, true]);
			const left = await m.cache.listCacheEntries(cache);
			deepStrictEqual(left.map((item) => [item.path, item.bytes]), [[join(cache, "v1/fresh"), 3]]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "a file gone before its stat or its removal is skipped, and any other file error stops the prune", run: async (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-compile-cache-guard-"));
		try {
			const kept = join(root, "kept");
			const gone = join(root, "gone");
			writeFileSync(kept, "abc");
			const notFolder = join(kept, "child");
			deepStrictEqual((await m.cache.statEntries([gone, kept])).map((item) => [item.path, item.bytes]), [[kept, 3]]);
			await rejects(m.cache.statEntries([kept, notFolder]), { code: "ENOTDIR" });
			await m.cache.removeFiles([gone]);
			await rejects(m.cache.removeFiles([notFolder]), { code: "ENOTDIR" });
			await m.cache.removeFiles([gone, kept]);
			strictEqual(existsSync(kept), false);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "a test process owns a new cache unless its parent test process already gave it one", run: (m) => {
		let made = 0;
		const make = () => `/t/zgw-compile-cache-${++made}`;
		const owner = m.test.OWNER_ENV;
		strictEqual(owner, "ZGW_TEST_COMPILE_CACHE");
		deepStrictEqual(m.test.testCompileCache({ [owner]: "/t/p", NODE_COMPILE_CACHE: "/t/p" }, make), { dir: "/t/p", owned: false });
		strictEqual(made, 0);
		deepStrictEqual(m.test.testCompileCache({ [owner]: "/t/p", NODE_COMPILE_CACHE: "/h/.zigmini/cache/node-compile-cache" }, make),
			{ dir: "/t/zgw-compile-cache-1", owned: true });
		deepStrictEqual(m.test.testCompileCache({ NODE_COMPILE_CACHE: "/var/T/node-compile-cache" }, make), { dir: "/t/zgw-compile-cache-2", owned: true });
		deepStrictEqual(m.test.testCompileCache({ [owner]: "", NODE_COMPILE_CACHE: "" }, make), { dir: "/t/zgw-compile-cache-3", owned: true });
		deepStrictEqual(m.test.testCompileCache({}, make), { dir: "/t/zgw-compile-cache-4", owned: true });
	} },
	{ name: "bug 572: the cache removal is registered with its own time limit, not Bun's 5 s hook default", run: (m) => {
		strictEqual(m.test.REMOVAL_LIMIT_MS, 120_000);
		const signals = ["SIGTERM", "SIGINT", "SIGHUP"] as const;
		const before = new Map(signals.map((signal) => [signal, process.listeners(signal)]));
		const registered: { cleanup: () => void; limitMs: number }[] = [];
		const env: Record<string, string | undefined> = {};
		try {
			m.test.useTestCompileCache((cleanup, limitMs) => registered.push({ cleanup, limitMs }), env);
			strictEqual(registered.length, 1);
			strictEqual(registered[0]!.limitMs, 120_000);
			const dir = env.NODE_COMPILE_CACHE!;
			strictEqual(env[m.test.OWNER_ENV], dir);
			strictEqual(existsSync(dir), true);
			registered[0]!.cleanup();
			strictEqual(existsSync(dir), false);
			// A stop signal after the hook runs the removal again; a folder already gone is no error.
			registered[0]!.cleanup();
		} finally {
			// The guard runs inside a test process: drop the stop-signal handlers this call added, so only the preload's own stay.
			for (const signal of signals) for (const listener of process.listeners(signal)) if (!before.get(signal)!.includes(listener)) process.removeListener(signal, listener);
			if (env.NODE_COMPILE_CACHE) rmSync(env.NODE_COMPILE_CACHE, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/compile-cache.ts", anchor: "export const COMPILE_CACHE_LIMITS", lines: 2 },
	{ file: "src/runtime/compile-cache.ts", anchor: "export function compileCacheDir" },
	{ file: "src/runtime/compile-cache.ts", anchor: "export function entriesToRemove" },
	{ file: "src/runtime/compile-cache.ts", anchor: "export async function listCacheEntries" },
	{ file: "src/runtime/compile-cache.ts", anchor: "export async function statEntries" },
	{ file: "src/runtime/compile-cache.ts", anchor: "export async function pruneCompileCache" },
	{ file: "src/runtime/compile-cache.ts", anchor: "export async function removeFiles" },
	{ file: "test/fixtures/test-compile-cache.ts", anchor: "export const OWNER_ENV", lines: 1 },
	{ file: "test/fixtures/test-compile-cache.ts", anchor: "export const REMOVAL_LIMIT_MS", lines: 1 },
	// The registration only; the stop-signal handlers after it are covered by the SIGTERM test of compile-cache.test.ts.
	{ file: "test/fixtures/test-compile-cache.ts", anchor: "export function useTestCompileCache", lines: 7 },
	{ file: "test/fixtures/test-compile-cache.ts", anchor: "export function testCompileCache" },
];

/** Imports the modules from a mutant tree (runMutant copies src/ and test/fixtures/test-compile-cache.ts into it). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	cache: await import(join(src, "runtime", "compile-cache.ts")) as Modules["cache"],
	test: await import(join(root, "test", "fixtures", "test-compile-cache.ts")) as Modules["test"],
});
