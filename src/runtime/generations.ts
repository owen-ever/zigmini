import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { moveFolder } from "./move-folder.ts";
import { platformPath } from "./platform.ts";

/**
 * Improvement 77: a generation snapshot is a copy of the installed package that one slot bridge runs from. `bun add -g`
 * rewrites the installed package in place, and the bridge hands its own folder to OMO as the extension path, so a
 * bridge that ran from the installed package would load the next version's code under a running generation.
 * A snapshot is named `<version>-<first 12 hex of a content hash>` and is complete only with its `.complete` marker.
 */

// Everything a bridge process reads at runtime: assets/ carries the permission notice the consent check loads.
export const SNAPSHOT_ENTRIES = ["package.json", "bin", "src", "host", "assets"] as const;
export const COMPLETE_MARKER = ".complete";

function files(root: string, entry: string): string[] {
	const path = join(root, entry);
	if (!existsSync(path)) return [];
	if (!statSync(path).isDirectory()) return [entry];
	const out: string[] = [];
	for (const name of readdirSync(path).sort()) {
		if (name === "node_modules" || name === "__pycache__") continue;
		out.push(...files(root, join(entry, name)));
	}
	return out;
}

export function snapshotDigest(packageRoot: string): string {
	const hash = createHash("sha256");
	for (const entry of SNAPSHOT_ENTRIES) {
		for (const file of files(packageRoot, entry)) {
			hash.update(file).update("\0").update(readFileSync(join(packageRoot, file))).update("\0");
		}
	}
	return hash.digest("hex");
}

export function snapshotName(version: string, digest: string): string {
	return `${version}-${digest.slice(0, 12)}`;
}

export function isComplete(dir: string): boolean {
	return existsSync(join(dir, COMPLETE_MARKER));
}

/** One removal rule for snapshot folders: whole trees, and a missing path is not an error. */
function removeTree(path: string): void {
	rmSync(path, { recursive: true, force: true });
}

export function createSnapshot(packageRoot: string, generationsDir: string, version: string, platform: string = process.platform): { readonly name: string; readonly dir: string } {
	const name = snapshotName(version, snapshotDigest(packageRoot));
	const dir = join(generationsDir, name);
	if (isComplete(dir)) return { name, dir };
	mkdirSync(generationsDir, { recursive: true, mode: 0o700 });
	removeTree(dir);
	const partial = join(generationsDir, `.${name}-${crypto.randomUUID()}`);
	// Improvement 700: Windows relative paths use backslashes, so a split on "/" would copy node_modules into the snapshot.
	const path = platformPath(platform);
	try {
		for (const entry of SNAPSHOT_ENTRIES) {
			const from = join(packageRoot, entry);
			if (!existsSync(from)) continue;
			cpSync(from, join(partial, entry), { recursive: true, filter: (source) => !path.relative(packageRoot, source).split(path.sep).some((part) => part === "node_modules" || part === "__pycache__") });
		}
		writeFileSync(join(partial, COMPLETE_MARKER), `${version}\n`);
		moveFolder(partial, dir, undefined, platform);
	} finally {
		removeTree(partial);
	}
	return { name, dir };
}

export function pruneSnapshots(generationsDir: string, keep: ReadonlySet<string>): string[] {
	if (!existsSync(generationsDir)) return [];
	const removed: string[] = [];
	for (const name of readdirSync(generationsDir)) {
		if (keep.has(name)) continue;
		removeTree(join(generationsDir, name));
		removed.push(name);
	}
	return removed;
}
