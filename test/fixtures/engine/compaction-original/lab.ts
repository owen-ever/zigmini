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
 * folder beside dist/core of the lab engine (labEngine): the contract engine cache (a test cache), or a private clone of
 * any other engine under test, so an installed engine (check-omo's candidate under its home) is never written. Bun
 * caches a folder listing at its first import, so every load uses a new folder. A relative import of a placed file keeps
 * pointing at the placed copy; every other relative import is rewritten to the engine's own file.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, relative } from "node:path";
import { engineBuildId } from "../../../../src/engine/build-id.ts";
import { contractEngineDir, contractEngineInputs, contractEngineRoot } from "../../contract-engine.ts";
import { removeOwnedTemp } from "../../owned-temp.ts";

type Env = Readonly<Record<string, string | undefined>>;
const INPUTS = contractEngineInputs(join(import.meta.dir, "../../../.."));
/** The pinned omo version (src/engine/compat.json of this repository). */
export const PIN = INPUTS.version;
/** The candidate folder the installer publishes for the pinned manifest (null: the pin has no manifest, so no lab). */
const BUILD = INPUTS.manifestText === null ? null : engineBuildId(PIN, (JSON.parse(INPUTS.manifestText) as { revision?: number }).revision);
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

/**
 * The engine under test (contractEngineRoot: ZGW_OMO_BIN, else the built contract engine) and the stock tree beside it.
 * src/engine/install.ts publishes both as `<omo dir>/<PIN>` and `<omo dir>/<BUILD>`, in the contract engine cache and in
 * check-omo's home alike. Bug 418: this used to accept only a path naming zgw-contract-engine, so every lab guard failed
 * inside check-omo. The candidate must be the pinned build (any other engine lacks the patches the lab replays).
 */
export function engineRoots(env: Env = process.env): { readonly stock: string; readonly candidate: string } {
	const candidate = realpathSync(contractEngineRoot(env, INPUTS));
	if (basename(candidate) !== BUILD) throw new Error(`compaction_original_lab_candidate_not_pinned_build:${basename(candidate)}`);
	const stock = join(dirname(candidate), PIN);
	if (!existsSync(join(stock, "node_modules", DIST))) throw new Error("compaction_original_lab_stock_missing");
	return { stock, candidate };
}

/** The candidate of the built contract engine cache, resolved; null when that cache has no candidate. */
function cacheCandidate(env: Env): string | null {
	const path = join(contractEngineDir(env, INPUTS), "omo", BUILD ?? PIN);
	return existsSync(path) ? realpathSync(path) : null;
}

async function cloneEngine(temp: string, source: string): Promise<string> {
	const { buildEngineClone, SHIPPED_MANIFEST } = await import("../../agent-tool-engine.ts");
	// Todo 30: the engine under test is a build of the shipped manifest (with the agent isolation patches); nothing is added.
	return buildEngineClone(temp, source, undefined, null, SHIPPED_MANIFEST);
}

export interface LabEngine {
	/** The engine tree the lab writes its guard folders into. */
	readonly root: string;
	/** Ends this use; the last use of a clone removes it. Calling it again does nothing. */
	readonly release: () => void;
}

const clones = new Map<string, { readonly temp: string; readonly root: Promise<string>; users: number }>();

/**
 * Bug 418: the engine tree loadLab writes its guard folders into. The built contract engine is a test cache, so the lab
 * writes into it. Any other engine under test, such as check-omo's candidate in its home, is only read: the lab writes
 * into an APFS clone of it (buildEngineClone verifies every manifest patched hash) that its concurrent loads share and
 * the last release removes. bun test fires no process exit event, so the removal cannot wait for exit.
 */
export async function acquireLabEngine(env: Env = process.env, clone: (temp: string, source: string) => Promise<string> = cloneEngine): Promise<LabEngine> {
	const { candidate } = engineRoots(env);
	if (candidate === cacheCandidate(env)) return { root: candidate, release: () => {} };
	let entry = clones.get(candidate);
	if (entry === undefined) {
		const temp = mkdtempSync(join(tmpdir(), "zgw357-lab-"));
		entry = { temp, root: clone(temp, candidate), users: 0 };
		clones.set(candidate, entry);
	}
	entry.users++;
	const held = entry;
	let released = false;
	const release = () => {
		if (released) return;
		released = true;
		if (--held.users > 0) return;
		clones.delete(candidate);
		removeOwnedTemp(held.temp);
	};
	try {
		return { root: await held.root, release };
	} catch (error) {
		release();
		throw error;
	}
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
export async function patchedTexts(src: string, root: string, patches: readonly string[] = [PATCH], env: Env = process.env): Promise<{ readonly patched: Map<string, string>; readonly read: (path: string) => string }> {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const manifest: { readonly patches: readonly string[] } = JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
	const own = patches[0]!.split("/").at(-1)!;
	const order = listedOrderError(manifest.patches, patches);
	if (order !== null) throw new Error(order);
	const { stock } = engineRoots(env);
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

export async function loadLab(src: string, root: string, extras: readonly string[] = [], patches: readonly string[] = [PATCH], env: Env = process.env): Promise<Lab> {
	const { patched, read } = await patchedTexts(src, root, patches, env);
	const prefix = `${DIST}/`;
	const changed = [...patched.keys()].map((path) => {
		if (!path.startsWith(prefix)) throw new Error(`compaction_original_patch_outside_dist:${path}`);
		return path.slice(prefix.length);
	});
	const placed = new Map<string, string>();
	for (const path of changed) if (path.endsWith(".js")) placed.set(path, patched.get(`${prefix}${path}`)!);
	for (const path of extras) if (!placed.has(path)) placed.set(path, read(`${prefix}${path}`));
	const engine = await acquireLabEngine(env);
	const dist = join(engine.root, "node_modules", DIST);
	const folder = join(dist, `e1a-guard-${crypto.randomUUID()}`);
	const cleanup = () => {
		rmSync(folder, { recursive: true, force: true });
		engine.release();
	};
	process.once("exit", cleanup);
	try {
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
	} catch (error) {
		cleanup();
		throw error;
	}
	return { path: (distPath) => placed.has(distPath) ? join(folder, distPath) : join(dist, distPath), changed, cleanup };
}
