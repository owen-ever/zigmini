import { strictEqual } from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { omoUnderTest } from "../fixtures/contract-engine.ts";

// Shared loader of the 5.1.79 gateway patch guards that run patched engine modules (settle-order, restart-contract).
// It follows engine-5151-thinking-scope: the repository copy of the patch (the mutation run mutates it) is applied, after
// every earlier manifest patch in manifest order, to the stock files of the built contract test engine; the results are
// written into a fresh folder of that engine (a test cache) and imported there, then the folder is removed.
type Compat = { readonly omo: string; readonly senpi: string };
export const PIN: Compat = JSON.parse(readFileSync(join(import.meta.dir, "../../src/engine/compat.json"), "utf8"));
export const MANIFEST = `host/omo-check/patches/omo-${PIN.omo}-gateway-port.manifest.json`;
export const SENPI = "@code-yeongyu/senpi/dist";
type Manifest = {
	readonly upstream: Compat;
	readonly patches: readonly string[];
	readonly files: readonly { readonly path: string; readonly originalSha256: string; readonly patchedSha256: string }[];
};
type ApplyPatch = (diff: string, read: (path: string) => string) => Map<string, string>;

export interface Patched {
	/** The engine package folder (`.../node_modules`) of the built candidate; placed modules import its other files. */
	readonly candidate: string;
	/** Patched text of every file a manifest patch up to and including this one touched. */
	readonly texts: ReadonlyMap<string, string>;
	/** Binds the patch to the manifest: listed once, its exact targets, and the full replay's hashes for them. */
	readonly integrity: (targets: readonly string[]) => void;
}

const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const targetsOf = (diff: string) => diff.split("\n").filter((line) => line.startsWith("+++ b/")).map((line) => line.slice(6));

export async function patchedEngine(src: string, root: string, patch: string): Promise<Patched> {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts")) as { applyPatch: ApplyPatch };
	const manifest: Manifest = JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
	const own = patch.split("/").at(-1)!;
	const at = manifest.patches.indexOf(own);
	if (at < 0) throw new Error(`engine_5179_patch_unlisted:${own}`);
	const candidate = dirname(dirname(dirname(omoUnderTest())));
	if (!candidate.includes("zgw-contract-engine")) throw new Error("engine_5179_guard_needs_contract_engine");
	const stock = join(dirname(candidate), PIN.omo, "node_modules");
	const replay = (names: readonly string[]) => {
		const texts = new Map<string, string>();
		const read = (path: string) => texts.get(path) ?? readFileSync(join(stock, path), "utf8");
		for (const name of names) {
			const diff = readFileSync(join(root, "host/omo-check/patches", name), "utf8");
			for (const [path, text] of applyPatch(diff, read)) texts.set(path, text);
		}
		return { texts, read };
	};
	const through = at + 1;
	const { texts } = replay(manifest.patches.slice(0, through));
	return {
		candidate: join(candidate, "node_modules"),
		texts,
		integrity: (targets) => {
			strictEqual(manifest.upstream.omo, PIN.omo);
			strictEqual(manifest.patches.filter((name) => name === own).length, 1);
			strictEqual(JSON.stringify(targetsOf(readFileSync(join(root, patch), "utf8")).sort()), JSON.stringify([...targets].sort()));
			const full = replay(manifest.patches);
			for (const target of targets) {
				const file = manifest.files.find((entry) => entry.path === `node_modules/${target}`);
				if (file === undefined) throw new Error(`engine_5179_manifest_unbound:${target}`);
				strictEqual(hash(readFileSync(join(stock, target), "utf8")), file.originalSha256, target);
				strictEqual(hash(full.read(target)), file.patchedSha256, target);
			}
		},
	};
}

/**
 * Writes `files` (package paths in one folder) into a fresh sibling folder of that folder in the candidate and imports
 * them. A fresh folder, because Bun caches a folder listing at its first import. Relative imports between the placed
 * files stay local; every other "./" import points back at the original folder ("../" imports resolve the same).
 */
export async function importPlaced(patched: Patched, files: readonly string[]): Promise<Record<string, Record<string, unknown>>> {
	const folder = dirname(files[0]!);
	const placed = new Set(files.map((path) => path.slice(folder.length + 1)));
	const original = folder.split("/").at(-1)!;
	const target = join(patched.candidate, dirname(folder), `${original}-guard-${crypto.randomUUID()}`);
	mkdirSync(target);
	try {
		const paths = files.map((path) => {
			const text = patched.texts.get(path);
			if (text === undefined) throw new Error(`engine_5179_patched_missing:${path}`);
			const local = join(target, path.slice(folder.length + 1));
			writeFileSync(local, text.replace(/(\bfrom\s*|\bimport\s*\(?\s*)"\.\/([^"]+)"/g,
				(_match, lead: string, name: string) => placed.has(name) ? `${lead}"./${name}"` : `${lead}"../${original}/${name}"`));
			return [path, local] as const;
		});
		const modules: Record<string, Record<string, unknown>> = {};
		for (const [path, local] of paths) modules[path] = await import(local);
		return modules;
	} finally {
		rmSync(target, { recursive: true, force: true });
	}
}

/**
 * Imports the patched task bundle with inner functions exported (`exports` is the export statement), from a short-lived folder beside the
 * original, so its relative and "#" imports resolve the same.
 */
export async function importTaskBundle<T>(patched: Patched, exports: string): Promise<T> {
	const folder = "omo-ai/plugin/extensions";
	const dir = join(patched.candidate, `${folder}-guard-${crypto.randomUUID()}`);
	mkdirSync(dir);
	try {
		writeFileSync(join(dir, "omo-task.js"), `${patched.texts.get(`${folder}/omo-task.js`)!}\n${exports}\n`);
		return await import(join(dir, "omo-task.js")) as T;
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
