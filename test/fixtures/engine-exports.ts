import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

/**
 * The engine we build ships senpi as one bundle split into chunks, without the single files of its source. The chunks export their
 * functions and classes under the names of the source, so a test that runs engine code in its own process takes them by name, from
 * the engine it really runs. `dist` is that package's dist folder.
 */
const files = new Map<string, Map<string, string>>();

/** The chunks of the engine process. session-worker.js is a second, closed bundle for worker threads. */
const chunksOf = (dist: string) => readdirSync(join(dist, "bundle/chunks")).filter((name) => name.endsWith(".js") && name !== "session-worker.js").map((name) => join(dist, "bundle/chunks", name));

function exportsOf(dist: string): Map<string, string> {
	const known = files.get(dist);
	if (known !== undefined) return known;
	const found = new Map<string, string>();
	for (const file of chunksOf(dist)) {
		for (const [, list] of readFileSync(file, "utf8").matchAll(/export\s*\{([^}]*)\}/g)) {
			for (const item of list!.split(",")) found.set(item.trim().split(/\s+as\s+/).at(-1)!, file);
		}
	}
	files.set(dist, found);
	return found;
}

const CHUNKS = "/dist/bundle/chunks/";

/**
 * The dist folder this process runs from. An engine started from `dist` goes on, in the same process, from a snapshot of its package in
 * its agent folder (senpi src/runtime-snapshot/enter.ts), so code a test loads into it finds the engine's own instances only there:
 * the files of `dist` would be second copies that the engine never asks.
 */
function runningDist(dist: string): string {
	const roots = new Set(Object.keys(createRequire(import.meta.url).cache).filter((path) => path.includes(CHUNKS)).map((path) => path.slice(0, path.indexOf(CHUNKS))));
	const snapshots = [...roots].filter((root) => existsSync(join(root, "runtime-snapshot.json")));
	if (snapshots.length > 1) throw new Error(`engine_snapshots: ${snapshots.length}`);
	return snapshots.length === 0 ? dist : join(snapshots[0]!, "dist");
}

/** The file that exports `name`, for code that has to load it in another process. */
export function engineExportFile(dist: string, name: string): string {
	const file = exportsOf(dist).get(name);
	if (file === undefined) throw new Error(`engine_export_missing: ${name}`);
	return file;
}

/**
 * Only for a copy of the engine that a test made for itself, before it loads any of it: adds an export for names that only their own
 * chunk uses. The code of the chunk stays as it was built.
 */
export function exposeEngineNames(dist: string, ...names: string[]): void {
	for (const name of names.filter((name) => !exportsOf(dist).has(name))) {
		const declares = new RegExp(`(?:function|class)\\s+${name}\\b|(?:\\b(?:var|let|const)\\s+|[,;])${name}=`);
		const declaring = chunksOf(dist).filter((file) => declares.test(readFileSync(file, "utf8")));
		if (declaring.length !== 1) throw new Error(`engine_name_not_in_one_chunk: ${name} in ${declaring.length}`);
		appendFileSync(declaring[0]!, `\nexport{${name}};\n`);
	}
	files.delete(dist);
}

/** The engine's own module instances, also from an extension: the engine loads those through jiti, whose import() would make second copies. */
const nativeImport = new Function("path", "return import(path)") as (path: string) => Promise<Record<string, unknown>>;

// The names are the engine's own; its types are not part of the pack this repository installs.
export async function engineExports(dist: string, ...names: string[]): Promise<Record<string, any>> {
	const own = runningDist(dist);
	return Object.fromEntries(await Promise.all(names.map(async (name) => [name, (await nativeImport(engineExportFile(own, name)))[name]])));
}
