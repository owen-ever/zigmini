import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { engineSourceFolder } from "./engine-source-checkout.ts";

// Loader of the engine source patch guards (engine 5.1.188 and later). The gateway's engine changes are patches of the
// upstream TypeScript source (host/omo-check/source/<repo>/<name>.patch, in series.json order). A guard replays the
// repository copy of the patches, which the mutation run mutates, on a clone of an unmodified upstream checkout and imports
// the modules under test from that clone, so every module of the engine sees the changed files. Bun runs the TypeScript directly
// and finds the workspace packages through the checkout's tsconfig paths, so a guard needs no engine build.
export type SourceRepo = "senpi" | "omo";
export const SERIES = "host/omo-check/source/series.json";
export const patchFile = (repo: SourceRepo, name: string): string => `host/omo-check/source/${repo}/${name}.patch`;

type ApplyPatch = (diff: string, read: (path: string) => string) => Map<string, string>;
interface Series {
	readonly patches: readonly { readonly repo: SourceRepo; readonly name: string }[];
}

export interface PatchedSource {
	/** A checkout of its own with the replayed text, made at first use. */
	readonly tree: string;
	/** Text of a source file after the replay (the upstream text for a file no patch changed). */
	readonly read: (path: string) => string;
	/** The files the patch itself changes. */
	readonly targets: readonly string[];
	/** Makes another such checkout. */
	readonly checkout: () => string;
}

/** The unmodified upstream checkout of `repo` (engine-source-checkout.ts). */
export function engineSourceTree(repo: SourceRepo): string {
	const tree = join(engineSourceFolder(), repo);
	if (!existsSync(tree)) throw new Error("engine_source_missing: run bun run test:engine-source, or bun test/fixtures/engine-source-checkout.ts first");
	return tree;
}

/** Parts of a package no guard imports. */
const LEFT_OUT = new Set(["node_modules", "test", "tests", "docs", "bench", "examples"]);
const CLONE = /^zgw-engine-source-(\d+)-/;
let swept = false;

/** `bun test` ends without an exit event, so a clone names its process and a later run removes the clones of processes that are gone. */
function removeOrphans(temp: string): void {
	if (swept) return;
	swept = true;
	for (const name of readdirSync(temp)) {
		const pid = CLONE.exec(name)?.[1];
		if (pid === undefined) continue;
		try {
			process.kill(Number(pid), 0);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ESRCH") rmSync(join(temp, name), { recursive: true, force: true });
		}
	}
}

/**
 * Gives `folder` of the clone its node_modules: a folder of links, one per package. A link to the whole folder would bring in the
 * workspace packages of `base`, which no patch changes (bug 782), so those lead to the clone's own. The other packages lead to `base`.
 * Of a `file:` dependency Bun installs a copy, so its folder comes from the manifest.
 */
function linkInstalled(base: string, tree: string, folder: string): void {
	const installed = join(base, folder, "node_modules"), own = join(tree, folder, "node_modules");
	if (!existsSync(installed)) return;
	const { dependencies, devDependencies } = JSON.parse(readFileSync(join(base, folder, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
	const declared = { ...devDependencies, ...dependencies };
	for (const name of readdirSync(installed).flatMap((entry) => entry.startsWith("@") ? readdirSync(join(installed, entry)).map((part) => join(entry, part)) : [entry])) {
		const path = declared[name]?.startsWith("file:") ? join(folder, declared[name].slice(5)) : relative(realpathSync(base), realpathSync(join(installed, name)));
		mkdirSync(dirname(join(own, name)), { recursive: true });
		symlinkSync(join(path.includes("node_modules") ? base : tree, path), join(own, name));
	}
}

/** Clones the packages of `base` (copy on write on APFS), with links to their installed packages, and writes `texts` into the clone. */
function cloneOf(base: string, texts: ReadonlyMap<string, string>): string {
	const temp = realpathSync(tmpdir());
	removeOrphans(temp);
	const tree = mkdtempSync(join(temp, `zgw-engine-source-${process.pid}-`));
	const copyPackages = (folder: string): void => {
		for (const name of readdirSync(join(base, folder))) {
			const path = join(folder, name);
			if (name === "node_modules") continue;
			if (!statSync(join(base, path)).isDirectory()) { mkdirSync(join(tree, folder), { recursive: true }); cpSync(join(base, path), join(tree, path)); continue; }
			if (!existsSync(join(base, path, "package.json"))) { copyPackages(path); continue; }
			mkdirSync(join(tree, path), { recursive: true });
			for (const part of readdirSync(join(base, path))) if (!LEFT_OUT.has(part)) cpSync(join(base, path, part), join(tree, path, part), { recursive: true });
			for (const part of ["test/helpers", "test/support"])
				if (existsSync(join(base, path, part))) cpSync(join(base, path, part), join(tree, path, part), { recursive: true });
			linkInstalled(base, tree, path);
		}
	};
	copyPackages("packages");
	// The shared helpers of upstream's test fixtures; a guard may build its run with such a fixture.
	if (existsSync(join(base, "test-support"))) cpSync(join(base, "test-support"), join(tree, "test-support"), { recursive: true });
	for (const name of readdirSync(base)) if (/^(?:package|tsconfig[^/]*)\.json$/.test(name)) cpSync(join(base, name), join(tree, name));
	linkInstalled(base, tree, ".");
	for (const [path, text] of texts) {
		mkdirSync(dirname(join(tree, path)), { recursive: true });
		writeFileSync(join(tree, path), text);
	}
	return tree;
}

function sourceOf(repo: SourceRepo, texts: ReadonlyMap<string, string>, targets: readonly string[]): PatchedSource {
	const base = engineSourceTree(repo);
	const checkout = () => cloneOf(base, texts);
	let tree: string | undefined;
	return { get tree() { return tree ??= checkout(); }, checkout, targets, read: (path) => texts.get(path) ?? readFileSync(join(base, path), "utf8") };
}

/** The upstream source without any gateway patch, for the guards of a patch that upstream has taken over. */
export const upstreamSource = (repo: SourceRepo): PatchedSource => sourceOf(repo, new Map(), []);

/**
 * Replays the series of `repo` up to and including `name`. `without` stops before `name`: the engine as it is without this
 * patch, on which the patch's behavior guards must fail. A listed patch with no file yet belongs to another lane of the port.
 */
export async function patchedSource(src: string, root: string, repo: SourceRepo, name: string, options: { readonly without?: boolean } = {}): Promise<PatchedSource> {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts")) as { applyPatch: ApplyPatch };
	const series = JSON.parse(readFileSync(join(root, SERIES), "utf8")) as Series;
	const names = series.patches.filter((patch) => patch.repo === repo).map((patch) => patch.name);
	const at = names.indexOf(name);
	if (at < 0) throw new Error(`engine_source_patch_unlisted:${repo}/${name}`);
	const base = engineSourceTree(repo);
	const texts = new Map<string, string>();
	const read = (path: string) => texts.get(path) ?? readFileSync(join(base, path), "utf8");
	for (const entry of names.slice(0, options.without === true ? at : at + 1)) {
		const file = join(root, patchFile(repo, entry));
		if (!existsSync(file)) continue;
		for (const [path, text] of applyPatch(readFileSync(file, "utf8"), read)) texts.set(path, text);
	}
	const own = readFileSync(join(root, patchFile(repo, name)), "utf8");
	return sourceOf(repo, texts, own.split("\n").filter((line) => line.startsWith("+++ b/")).map((line) => line.slice(6)));
}

/** The files each checkout has given out. */
const imported = new Map<string, Set<string>>();

/**
 * Imports `files` from the checkout of `source`. A file that was given out before comes from a fresh checkout, so the caller gets
 * an instance of its own; so does a source whose `read` answers another text than its checkout.
 */
export async function importPlaced(source: PatchedSource, files: readonly string[]): Promise<Record<string, Record<string, unknown>>> {
	const differs = files.filter((path) => source.read(path) !== readFileSync(join(source.tree, path), "utf8"));
	const again = files.some((path) => imported.get(source.tree)?.has(path));
	const tree = differs.length > 0 || again ? source.checkout() : source.tree;
	for (const path of differs) writeFileSync(join(tree, path), source.read(path));
	imported.set(tree, new Set([...imported.get(tree) ?? [], ...files]));
	const modules: Record<string, Record<string, unknown>> = {};
	for (const path of files) modules[path] = await import(join(tree, path));
	return modules;
}
