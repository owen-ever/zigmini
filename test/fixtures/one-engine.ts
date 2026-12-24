import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";

const PACKAGE = "@earendil-works/pi-agent-core";
const CORE = "@code-yeongyu/senpi";
type Exports = Readonly<Record<string, unknown>>;
/** The modules of this process by their path; a removed file keeps its entry. */
export type Loaded = Readonly<Record<string, { readonly exports?: unknown } | undefined>>;

/** The file of the engine package in the tree of an omo (<tree>/node_modules/.bin/omo), or null when there is none. */
export function packageOf(omo: string | undefined): string | null {
	if (!omo) return null;
	const file = join(dirname(dirname(omo)), PACKAGE, "dist/index.js");
	return existsSync(file) ? realpathSync(file) : null;
}

/**
 * The core packages of the bundled engines (5.1.188) at `roots`. A copy in an agent folder counts as the install it was made
 * from (senpi runtime-snapshot/marker.ts).
 */
export function bundledCores(roots: readonly string[]): ReadonlySet<string> {
	return new Set(roots.map((root) => {
		const marker = join(root, "runtime-snapshot.json");
		return existsSync(marker) ? (JSON.parse(readFileSync(marker, "utf8")) as { readonly installPackageDir: string }).installPackageDir : root;
	}));
}

/**
 * The package folders of the bundled engines in this process that `registered` comes from: those with a loaded file that exports one of its
 * functions. Not every loaded engine counts: a test may load an engine, even a changed copy of it, without registering its packages.
 */
export function bundleOwners(registered: Exports, loaded: Loaded): ReadonlySet<string> {
	const wanted = new Set(Object.values(registered).filter((value) => typeof value === "function"));
	const owners = new Set<string>();
	for (const [path, module] of Object.entries(loaded)) {
		const at = path.indexOf("/dist/bundle/");
		if (at < 0 || owners.has(path.slice(0, at)) || typeof module?.exports !== "object" || module.exports === null) continue;
		if (Object.values(module.exports).some((value) => wanted.has(value))) owners.add(path.slice(0, at));
	}
	return owners;
}

/**
 * Whether `path` is the copy that the bundled engine installed at `core` made of itself. A test may remove its folders, and the marker
 * with them, before the check runs; the name of the copy still ends with the hash of the install path (senpi runtime-snapshot/enter.ts).
 */
export function copyOf(core: string, path: string): boolean {
	return existsSync(core) && basename(path).endsWith(`-${createHash("sha256").update(realpathSync(core)).digest("hex").slice(0, 12)}`);
}

/**
 * Bug 715: an engine that loads an extension registers its own packages (PACKAGE and others) by name with Bun.plugin, and Bun keeps
 * that for the whole process. Modules of the engine under test that load later then get the packages of the other engine and fail on a
 * name it does not export. Whether a test met this depended on the files that ran before it. This check runs after every test and fails
 * the one that registered another engine than `file` belongs to; that test needs a process of its own (isolated-contract.ts).
 * Bun.plugin itself cannot be wrapped: it is a read-only property.
 */
export function engineCheck(file: string, load: (specifier: string) => Promise<Exports>,
	loaded: () => Loaded = () => createRequire(import.meta.url).cache): () => Promise<void> {
	const core = join(dirname(file), "../../..", CORE);
	let reported = false;
	return async () => {
		if (reported) return;
		// The bare name resolves only when an engine registered it: this repository does not have the package.
		const registered = await load(PACKAGE).catch(() => null);
		if (registered === null) return;
		// A bundled engine has PACKAGE inside its own files, so what it registers never is what `file` exports.
		const cores = bundledCores([...bundleOwners(registered, loaded())]);
		if (cores.size > 0 && [...cores].every((path) => path === core || copyOf(core, path))) return;
		const own = await load(file);
		if (Object.keys(own).every((name) => own[name] === registered[name])) return;
		reported = true;
		const engine = basename(file.slice(0, file.indexOf("/node_modules/")));
		throw new Error(`another_engine_in_test_process: this test registered the modules of another engine than ${engine}; run its file with isolatedContract (bug 715)`);
	};
}
