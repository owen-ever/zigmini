/**
 * 357 work 1 (E1): the engine files of omo-<pin>-compaction-original.patch, loaded from the built contract test engine.
 * The pin is the omo version of src/engine/compat.json (the version the contract engine is built for); the patch, payload
 * patch and manifest names follow it.
 *
 * Input of the patch: the stock <pin> files with every earlier manifest patch applied in manifest order. While the patch is
 * not yet listed in the manifest it comes after the whole chain; once listed, the chain runs up to it (later patches such as
 * the payload patch are not applied). The applier is src/engine/apply-patch.ts of `src`, the patches come from `root`, so a
 * mutation run tests the mutated patch copy. `patches` names the patches applied after the chain, in order (default: this
 * patch only; the E2 payload guards pass [PATCH, PAYLOAD_PATCH]); the chain stops before the first of them. Patch files are
 * read at every load, so a parallel edit of one patch is picked up by the next run.
 *
 * The patched files (and `extras`, unchanged chain files that must bind to them, such as sdk.js) are written into a fresh
 * folder beside dist/core in the contract engine cache (a test cache; the engine under ~/.zigmini is never touched). Bun
 * caches a folder listing at its first import, so every load uses a new folder. A relative import of a placed file keeps
 * pointing at the placed copy; every other relative import is rewritten to the engine's own file.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { contractEngineInputs, omoUnderTest } from "../../contract-engine.ts";

/** The pinned omo version (src/engine/compat.json of this repository). */
export const PIN = contractEngineInputs(join(import.meta.dir, "../../../..")).version;
export const PATCH = `host/omo-check/patches/omo-${PIN}-compaction-original.patch`;
export const PAYLOAD_PATCH = `host/omo-check/patches/omo-${PIN}-compaction-original-payload.patch`;
export const MANIFEST = `host/omo-check/patches/omo-${PIN}-gateway-port.manifest.json`;
export const DIST = "@code-yeongyu/senpi/dist";

export interface Lab {
	/** Absolute path of a dist file (`core/sdk.js`): the placed copy when it was placed, else the engine's file. */
	readonly path: (distPath: string) => string;
	/** dist paths of the files the applied patches changed (declarations included). */
	readonly changed: readonly string[];
	readonly cleanup: () => void;
}

/** The built contract test engine (a test cache): the stock tree and the candidate tree beside it. */
export function engineRoots(): { readonly stock: string; readonly candidate: string } {
	const candidate = dirname(dirname(dirname(omoUnderTest())));
	if (!candidate.includes("zgw-contract-engine")) throw new Error("compaction_original_lab_needs_contract_engine");
	const stock = join(dirname(candidate), PIN);
	if (!existsSync(join(stock, "node_modules", DIST))) throw new Error("compaction_original_lab_stock_missing");
	return { stock, candidate };
}

export function chainBefore(patches: readonly string[], own: string): readonly string[] {
	const at = patches.indexOf(own);
	return at < 0 ? patches : patches.slice(0, at);
}

/**
 * The shipping manifest lists both 357 patches. When any requested patch is listed, all of them must be the manifest entries right
 * after the chain, in manifest order, so a load applies the listed chain up to and including them. None listed (a scratch
 * root with an older manifest) keeps the whole-chain-then-patches order.
 */
export function listedOrderError(manifest: readonly string[], patches: readonly string[]): string | null {
	const names = patches.map((patch) => patch.split("/").at(-1)!);
	if (!names.some((name) => manifest.includes(name))) return null;
	const at = manifest.indexOf(names[0]!);
	return at >= 0 && names.every((name, index) => manifest[at + index] === name) ? null : `compaction_original_lab_order:${names.join(",")}`;
}

/** Every file the patches change, as text of the chain input with the patches applied in order (keys relative to node_modules). */
export async function patchedTexts(src: string, root: string, patches: readonly string[] = [PATCH]): Promise<{ readonly patched: Map<string, string>; readonly read: (path: string) => string }> {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const manifest: { readonly patches: readonly string[] } = JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
	const own = patches[0]!.split("/").at(-1)!;
	const order = listedOrderError(manifest.patches, patches);
	if (order !== null) throw new Error(order);
	const { stock } = engineRoots();
	const texts = new Map<string, string>();
	const read = (path: string) => texts.get(path) ?? readFileSync(join(stock, "node_modules", path), "utf8");
	for (const name of chainBefore(manifest.patches, own)) {
		const patch = readFileSync(join(root, "host/omo-check/patches", name), "utf8");
		for (const [path, text] of applyPatch(patch, read) as Map<string, string>) texts.set(path, text);
	}
	const patched = new Map<string, string>();
	for (const name of patches) {
		for (const [path, text] of applyPatch(readFileSync(join(root, name), "utf8"), read) as Map<string, string>) {
			texts.set(path, text);
			patched.set(path, text);
		}
	}
	return { patched, read };
}

const RELATIVE_IMPORT = /(\bfrom\s*|\bimport\s*\(?\s*)"(\.{1,2}\/[^"]+)"/g;

export async function loadLab(src: string, root: string, extras: readonly string[] = [], patches: readonly string[] = [PATCH]): Promise<Lab> {
	const { patched, read } = await patchedTexts(src, root, patches);
	const prefix = `${DIST}/`;
	const changed = [...patched.keys()].map((path) => {
		if (!path.startsWith(prefix)) throw new Error(`compaction_original_patch_outside_dist:${path}`);
		return path.slice(prefix.length);
	});
	const placed = new Map<string, string>();
	for (const path of changed) if (path.endsWith(".js")) placed.set(path, patched.get(`${prefix}${path}`)!);
	for (const path of extras) if (!placed.has(path)) placed.set(path, read(`${prefix}${path}`));
	const { candidate } = engineRoots();
	const dist = join(candidate, "node_modules", DIST);
	const folder = join(dist, `e1a-guard-${crypto.randomUUID()}`);
	const cleanup = () => rmSync(folder, { recursive: true, force: true });
	process.once("exit", cleanup);
	for (const [path, text] of placed) {
		const target = join(folder, path);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, text.replace(RELATIVE_IMPORT, (match, lead: string, spec: string) => {
			const resolved = posix.normalize(posix.join(posix.dirname(path), spec));
			if (placed.has(resolved)) return match;
			const back = relative(dirname(target), join(dist, resolved)).split("\\").join("/");
			return `${lead}"${back.startsWith(".") ? back : `./${back}`}"`;
		}));
	}
	return { path: (distPath) => placed.has(distPath) ? join(folder, distPath) : join(dist, distPath), changed, cleanup };
}
