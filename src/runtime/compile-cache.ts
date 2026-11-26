import { readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";

/**
 * Bug 451: the engine turns on Bun's on-disk compile cache and publishes its folder in NODE_COMPILE_CACHE, so every process
 * under the engine (work-session shells and the tests they run) writes there too. Bun keys an entry by the absolute source
 * path, so each new worktree or temp folder adds entries that nothing reads again, and neither Bun nor the engine removes
 * any. The bridge gives the engine this gateway-owned folder (an inherited NODE_COMPILE_CACHE wins over the engine's own
 * default) and prunes it: entries unused for longer than maxAgeMs go, then the least recently used go until the folder is
 * within maxBytes. An entry used within inUseMs is never removed, so a process that is loading it keeps it.
 */
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface CacheLimits {
	readonly maxBytes: number;
	readonly maxAgeMs: number;
	readonly inUseMs: number;
}

export const COMPILE_CACHE_LIMITS: CacheLimits = { maxBytes: 2 * 1024 ** 3, maxAgeMs: 7 * DAY_MS, inUseMs: HOUR_MS };
export const COMPILE_CACHE_PRUNE_EVERY_MS = 6 * HOUR_MS;

export function compileCacheDir(home: string): string {
	return join(home, "cache", "node-compile-cache");
}

/** One cache file. usedMs is the later of its access and modification times: Bun reads an entry on a cache hit. */
export interface CacheEntry {
	readonly path: string;
	readonly bytes: number;
	readonly usedMs: number;
}

export function entriesToRemove(entries: readonly CacheEntry[], now: number, limits: CacheLimits): CacheEntry[] {
	const oldestFirst = [...entries].sort((a, b) => a.usedMs - b.usedMs);
	let total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
	const remove: CacheEntry[] = [];
	for (const entry of oldestFirst) {
		const idle = now - entry.usedMs;
		if (idle < limits.inUseMs) break;
		if (idle <= limits.maxAgeMs && total <= limits.maxBytes) break;
		remove.push(entry);
		total -= entry.bytes;
	}
	return remove;
}

const STAT_BATCH = 256;

function missing(error: unknown): boolean {
	return (error as NodeJS.ErrnoException).code === "ENOENT";
}

/** Every file in the cache's Bun-version folders (<dir>/<version>/<hash>). A missing folder has none. */
export async function listCacheEntries(dir: string): Promise<CacheEntry[]> {
	let versions;
	try {
		versions = await readdir(dir, { withFileTypes: true });
	} catch (error) {
		if (missing(error)) return [];
		throw error;
	}
	const files: string[] = [];
	for (const version of versions) {
		if (!version.isDirectory()) continue;
		const folder = join(dir, version.name);
		for (const entry of await readdir(folder, { withFileTypes: true })) if (entry.isFile()) files.push(join(folder, entry.name));
	}
	return await statEntries(files);
}

/** The entries of the files that still exist: another process may remove one between the listing and the stat. */
export async function statEntries(files: readonly string[]): Promise<CacheEntry[]> {
	const entries: CacheEntry[] = [];
	for (let at = 0; at < files.length; at += STAT_BATCH) {
		const batch = await Promise.all(files.slice(at, at + STAT_BATCH).map(async (path) => {
			try {
				const info = await stat(path);
				return { path, bytes: info.size, usedMs: Math.max(info.atimeMs, info.mtimeMs) };
			} catch (error) {
				if (missing(error)) return null;
				throw error;
			}
		}));
		for (const entry of batch) if (entry !== null) entries.push(entry);
	}
	return entries;
}

export interface PruneResult {
	readonly entries: number;
	readonly bytes: number;
	readonly removed: number;
	readonly removedBytes: number;
}

export async function pruneCompileCache(dir: string, now: number, limits: CacheLimits = COMPILE_CACHE_LIMITS): Promise<PruneResult> {
	const entries = await listCacheEntries(dir);
	const remove = entriesToRemove(entries, now, limits);
	await removeFiles(remove.map((entry) => entry.path));
	return {
		entries: entries.length,
		bytes: entries.reduce((sum, entry) => sum + entry.bytes, 0),
		removed: remove.length,
		removedBytes: remove.reduce((sum, entry) => sum + entry.bytes, 0),
	};
}

/** A file another bridge (the other runtime slot) already removed counts as removed. */
export async function removeFiles(paths: readonly string[]): Promise<void> {
	for (const path of paths) {
		try {
			await unlink(path);
		} catch (error) {
			if (!missing(error)) throw error;
		}
	}
}
