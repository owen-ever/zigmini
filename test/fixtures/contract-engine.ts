// Bug 310: the OMO the contract suite runs on when ZGW_OMO_BIN is not set. Built the same way as the CI contract job:
// the stock omo-ai of src/engine/compat.json from the npm registry, patched by host/omo-check/patches when that version
// has a manifest; or, when the manifest names an artifact, the engine zigmini builds itself (installContractArtifact).
// The tree lives in a cache outside the repository, keyed by the version and the manifest hash.
import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { sha256 } from "../../src/engine/artifact.ts";
import { ARTIFACT_RECEIPT, ARTIFACT_VARIABLE, type ArtifactRequest, type ArtifactSource } from "../../src/engine/artifact-install.ts";
import { buildPatched, candidateExecutable, installBuilt, installStock, manifestOf, verifyHashes, type PatchManifest } from "../../src/engine/install.ts";
import { engineBuildId } from "../../src/engine/build-id.ts";

const repository = new URL("../../", import.meta.url).pathname;
const PATCHES = join(repository, "host/omo-check/patches");

// Bug 449: files of a generation folder (see ensureContractEngine) next to its omo/ tree.
const INVENTORY = "inventory.json";
const LAST_USED = "last-used";
const RETIRED = "retired";
const BUILDER = "builder";
/** Bug 449: a generation no link points to, and the cache of another version or manifest, is removed after this long unused. */
export const UNUSED_MS = 3 * 24 * 60 * 60 * 1000;
const LOCK_WAIT_MS = 20 * 60 * 1000;
const LOCK_POLL_MS = 500;

export interface ContractEngineInputs {
	readonly version: string;
	readonly manifestText: string | null;
}

export function contractEngineInputs(root: string): ContractEngineInputs {
	const version = (JSON.parse(readFileSync(join(root, "src/engine/compat.json"), "utf8")) as { omo: string }).omo;
	const manifest = join(root, "host/omo-check/patches", `omo-${version}-gateway-port.manifest.json`);
	return { version, manifestText: existsSync(manifest) ? readFileSync(manifest, "utf8") : null };
}

export function darwinUserCacheDir(command: readonly string[] = ["getconf", "DARWIN_USER_CACHE_DIR"]): string {
	const result = Bun.spawnSync([...command], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const dir = result.stdout.toString().trim();
	if (result.exitCode !== 0 || dir === "") throw new Error("contract_engine_cache_dir_unknown: getconf DARWIN_USER_CACHE_DIR");
	return dir;
}

/**
 * Bug 449: where the default cache lives. On macOS the user's cache folder in /var/folders (`getconf DARWIN_USER_CACHE_DIR`),
 * not the temp folder next to it: the temp cleaner (dirhelper, daily at 03:35) deletes the files of T/ whose birth and
 * access times are both over 3 days old, and bun installs clones of its package cache that keep those old times, so a cache
 * built the day before lost every file no test had read yet. dirhelper cleans C/ only at a safe boot. The folder is not under
 * the home folder on purpose: the test gateways run with another HOME, so an engine path with the real user name in a test
 * message trips their private-data check. Elsewhere the OS temp dir, as before.
 */
export function defaultCacheRoot(platform: string = process.platform, darwin: () => string = () => darwinUserCacheDir(), temp: () => string = tmpdir): string {
	return platform === "darwin" ? darwin() : temp();
}

/** ZGW_CONTRACT_ENGINE_CACHE, else zgw-contract-engine in defaultCacheRoot(); one folder per compat version and manifest content. */
export function contractEngineDir(env: Readonly<Record<string, string | undefined>>, inputs: ContractEngineInputs): string {
	const key = inputs.manifestText === null ? "stock" : new Bun.CryptoHasher("sha256").update(inputs.manifestText).digest("hex").slice(0, 16);
	return join(env.ZGW_CONTRACT_ENGINE_CACHE || join(defaultCacheRoot(), "zgw-contract-engine"), `${inputs.version}-${key}`);
}

/**
 * Bug 339: the OMO the contract harness and its bridge run on. ZGW_OMO_BIN, else the built engine of the cache folder.
 * The harness used to fall back to an old home path and then to a bare `omo`; the bridge then failed with
 * omo_requester_unavailable (src/engine/rpc-socket.ts realpathSync of a bare name), which hid the cause.
 */
export function contractEngineOmo(env: Readonly<Record<string, string | undefined>>, inputs: ContractEngineInputs,
	exists: (path: string) => boolean = existsSync): string {
	if (env.ZGW_OMO_BIN) return env.ZGW_OMO_BIN;
	const target = inputs.manifestText === null ? inputs.version
		: engineBuildId(inputs.version, (JSON.parse(inputs.manifestText) as { revision?: number }).revision);
	const omo = join(contractEngineDir(env, inputs), "omo", target, "node_modules", ".bin", "omo");
	if (exists(omo)) return omo;
	throw new Error(`omo_under_test_missing: no ZGW_OMO_BIN and no built contract engine at ${omo}; `
		+ "run bun scripts/test-split.ts <suite> or bun test/fixtures/contract-engine.ts first (bug 339)");
}

/** The omo the tests run on in this process (see contractEngineOmo). */
export function omoUnderTest(): string {
	return contractEngineOmo(process.env, contractEngineInputs(repository));
}

/**
 * Bug 471: the engine tree (the folder that holds node_modules/) of the omo under test: the tree of ZGW_OMO_BIN, else the
 * built contract engine (contractEngineOmo). The agent tool contracts clone it. They used to clone an installed engine in the
 * production home (~/.zigmini/omo/5.1.51-zgw.4), so every test:all failed once that copy was gone.
 */
export function contractEngineRoot(env: Readonly<Record<string, string | undefined>> = process.env,
	inputs: ContractEngineInputs = contractEngineInputs(repository), exists: (path: string) => boolean = existsSync): string {
	return dirname(dirname(dirname(contractEngineOmo(env, inputs, exists))));
}

/** The artifact the pinned engine comes from; null while the pin is an npm engine with patches. */
export function artifactPin(inputs: ContractEngineInputs = contractEngineInputs(repository)): ArtifactSource | null {
	return inputs.manifestText === null ? null : (JSON.parse(inputs.manifestText) as PatchManifest).artifact ?? null;
}

/**
 * True when `tree` is the finished install of exactly this artifact: the receipt the installer writes last names it. The packages
 * are not compared, because the launcher may prepare its engine at the first start (see contractEngineReady).
 */
export function isArtifactTree(tree: string, source: ArtifactSource): boolean {
	const receipt = join(tree, ARTIFACT_RECEIPT);
	if (!existsSync(receipt) || !existsSync(join(tree, "engine.json"))) return false;
	const { artifact, engineJson } = JSON.parse(readFileSync(receipt, "utf8")) as { artifact?: unknown; engineJson?: unknown };
	return artifact === source.sha256 && engineJson === sha256(readFileSync(join(tree, "engine.json")));
}

/** Fails unless `tree` is the engine of the pinned manifest: the patched hashes of an npm engine, the receipt of an artifact. */
export function verifyPinnedEngine(tree: string, manifest: PatchManifest | null = manifestOf(contractEngineInputs(repository).version, PATCHES)): void {
	if (manifest === null) throw new Error("contract_engine_manifest_missing");
	if (manifest.artifact === undefined) verifyHashes(tree, manifest, "patchedSha256");
	else if (!isArtifactTree(tree, manifest.artifact)) throw new Error("contract_engine_not_the_pinned_artifact");
}

/** Where a build of the artifact is kept for the tests of this machine, next to the contract engine cache. */
export function keptArtifact(source: ArtifactSource, cacheRoot: string = defaultCacheRoot()): string {
	return join(cacheRoot, "zgw-engine-artifact", `${source.sha256}.tar.gz`);
}

/**
 * Installs the engine zigmini builds itself into `omoDir`. The file comes from ZIGMINI_ENGINE_ARTIFACT, else keptArtifact, else the
 * addresses of the manifest; the installer checks its size and sha256 wherever it comes from.
 */
export async function installContractArtifact(request: Pick<ArtifactRequest, "version" | "revision" | "source" | "omoDir">,
	env: Readonly<Record<string, string | undefined>>, install: (request: ArtifactRequest) => Promise<unknown> = installBuilt, cacheRoot: string = defaultCacheRoot()): Promise<void> {
	const { source } = request;
	const kept = keptArtifact(source, cacheRoot);
	const urls = existsSync(kept) ? [kept, ...source.urls] : source.urls;
	try {
		await install({ ...request, override: env[ARTIFACT_VARIABLE] ?? "", source: { ...source, urls } });
	} catch (error) {
		const cause = error instanceof Error ? error.message : String(error);
		if (!/^engine_(?:artifact_no_address|download_failed)\b/.test(cause)) throw error;
		throw new Error(`contract_engine_artifact_missing: neither ${ARTIFACT_VARIABLE} nor ${kept} nor an address of the manifest gave the file ${source.sha256} (${cause}); `
			+ `build it with bun host/omo-check/source/build.ts --revision ${request.revision} --out <folder> --node <node 24> --npm <npm> --bun <bun 1.5.0> and copy the .tar.gz to that path`, { cause: error });
	}
}

/** Bug 449: every regular file under `root`, relative to `root`. */
export function inventoryOf(root: string): string[] {
	const files: string[] = [];
	const walk = (relative: string): void => {
		for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
			const path = join(relative, entry.name);
			if (entry.isDirectory()) walk(path);
			if (entry.isFile()) files.push(path);
		}
	};
	walk("");
	return files;
}

/**
 * Bug 449: true when `dir` holds a finished build: every regular file its inventory lists is still a regular file, and
 * the manifest files keep their hashes. Bug 367 checked only omo.js and the manifest hashes, so a tree that lost the
 * Claude SDK executable (or any other file) passed as finished. Sizes are not compared: the omo-ai launcher prepares
 * its engine at the first start (bin/lib/engine-prepare.js rewrites senpi's rpc-mode.js and stamps the tree).
 */
export function contractEngineReady(dir: string, version: string, manifest: PatchManifest | null): boolean {
	let files: string[];
	try {
		files = (JSON.parse(readFileSync(join(dir, INVENTORY), "utf8")) as { files: string[] }).files;
	} catch {
		return false;
	}
	for (const path of files) {
		if (lstatSync(join(dir, "omo", path), { throwIfNoEntry: false })?.isFile() !== true) return false;
	}
	if (manifest === null) return true;
	if (manifest.artifact !== undefined) return isArtifactTree(join(dir, "omo", engineBuildId(version, manifest.revision)), manifest.artifact);
	try {
		verifyHashes(join(dir, "omo", version), manifest, "originalSha256");
		verifyHashes(join(dir, "omo", engineBuildId(version, manifest.revision)), manifest, "patchedSha256");
	} catch {
		return false;
	}
	return true;
}

function processAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

function lockOwnerAlive(lock: string): boolean {
	let owner: string;
	try {
		owner = readFileSync(lock, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		return true;
	}
	return processAlive(Number(owner));
}

function link(from: string, to: string): boolean {
	try {
		linkSync(from, to);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
		throw error;
	}
}

/**
 * Bug 449: one try to take the lock file `lock`. The lock is a hard link of a file that already holds the owner pid, so it
 * never appears empty. A lock whose owner process is gone (a killed build) is taken over.
 */
export function acquireEngineLock(lock: string): boolean {
	const mine = `${lock}.${process.pid}-${crypto.randomUUID()}`;
	writeFileSync(mine, String(process.pid));
	try {
		if (link(mine, lock)) return true;
		if (lockOwnerAlive(lock)) return false;
		rmSync(lock, { force: true });
		return link(mine, lock);
	} finally {
		unlinkSync(mine);
	}
}

export async function withEngineLock<T>(lock: string, run: () => Promise<T>, wait: () => Promise<void> = () => Bun.sleep(LOCK_POLL_MS),
	waitMs = LOCK_WAIT_MS): Promise<T> {
	const deadline = Date.now() + waitMs;
	while (!acquireEngineLock(lock)) {
		if (Date.now() >= deadline) throw new Error(`contract_engine_lock_timeout:${lock}`);
		await wait();
	}
	try {
		return await run();
	} finally {
		unlinkSync(lock);
	}
}

/**
 * Bug 449: makes `dir` a finished engine cache. `dir` is a link to a generation folder next to it (`<dir>.gen-*`). A missing
 * or damaged cache is built by `build` into a new generation, and one rename switches the link, so a run on the old
 * generation keeps its files; the old one is marked retired and removed later (pruneContractEngines). The lock allows one
 * builder per cache across processes; a waiter that finds the cache finished does not build again. Every use stamps last-used.
 */
export async function ensureContractEngine(dir: string, version: string, manifest: PatchManifest | null,
	build: (omoDir: string) => Promise<void>, wait?: () => Promise<void>, waitMs?: number): Promise<void> {
	await withEngineLock(`${dir}.lock`, async () => {
		if (!contractEngineReady(dir, version, manifest)) {
			if (existsSync(dir)) console.log(`CONTRACT_ENGINE damaged cache rebuilt ${dir.replace(process.env.HOME ?? "\u0000", "~")}`);
			publish(dir, await buildGeneration(dir, build));
		}
		writeFileSync(join(dir, LAST_USED), `${new Date().toISOString()}\n`);
	}, wait, waitMs);
}

async function buildGeneration(dir: string, build: (omoDir: string) => Promise<void>): Promise<string> {
	const generation = mkdtempSync(`${dir}.gen-`);
	try {
		writeFileSync(join(generation, BUILDER), String(process.pid));
		await build(join(generation, "omo"));
		writeFileSync(join(generation, INVENTORY), `${JSON.stringify({ files: inventoryOf(join(generation, "omo")) })}\n`);
		return generation;
	} catch (error) {
		rmSync(generation, { recursive: true });
		throw error;
	}
}

/** Points the link `dir` at `generation` with one rename. The previous generation, or a folder of the layout before bug 449, is retired. */
function publish(dir: string, generation: string): void {
	const previous = lstatSync(dir, { throwIfNoEntry: false });
	if (previous?.isSymbolicLink()) retire(join(dirname(dir), readlinkSync(dir)));
	if (previous?.isDirectory()) {
		const legacy = `${dir}.gen-legacy-${process.pid}-${Date.now()}`;
		renameSync(dir, legacy);
		retire(legacy);
	}
	const next = `${dir}.link-${process.pid}`;
	rmSync(next, { force: true });
	symlinkSync(basename(generation), next);
	renameSync(next, dir);
}

function retire(generation: string): void {
	if (existsSync(generation)) writeFileSync(join(generation, RETIRED), `${new Date().toISOString()}\n`);
}

// Bug 775: an entry seen a moment ago can be gone: another run pruned it, or a disk cleaner that takes no lock deleted it.
function unlessGone<T>(read: () => T): T | undefined {
	try {
		return read();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
}

function idleMs(folder: string, now: number): number {
	return now - Math.max(...[LAST_USED, RETIRED, INVENTORY].map((name) => statSync(join(folder, name), { throwIfNoEntry: false })?.mtimeMs ?? 0));
}

function builderAlive(generation: string): boolean {
	const builder = unlessGone(() => readFileSync(join(generation, BUILDER), "utf8"));
	return builder !== undefined && processAlive(Number(builder));
}

/**
 * Bug 449: on macOS the cache is outside the OS temp dir, so nothing else removes old trees. For each cache in `root` whose lock is
 * free: a link unused for UNUSED_MS is removed, and so is a generation no link points to once unused that long, or at once
 * when its build never finished and its builder process is gone.
 */
export function pruneContractEngines(root: string, now = Date.now()): void {
	const keys = new Set<string>();
	// Bug 775: each entry comes with its type, so a name another run removes meanwhile is not looked up again.
	for (const entry of readdirSync(root, { withFileTypes: true })) {
		const at = entry.name.indexOf(".gen-");
		if (at > 0) keys.add(entry.name.slice(0, at));
		if (entry.isSymbolicLink() && !entry.name.includes(".link-")) keys.add(entry.name);
	}
	for (const key of keys) {
		const lock = join(root, `${key}.lock`);
		if (!acquireEngineLock(lock)) continue;
		try {
			// Bug 775: listed under the lock; another run may have changed the cache before this one got it.
			pruneCache(root, key, readdirSync(root), now);
		} finally {
			rmSync(lock, { force: true });
		}
	}
}

function pruneCache(root: string, key: string, names: readonly string[], now: number): void {
	const dir = join(root, key);
	const linked = (): boolean => lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink() === true;
	// Bug 775: `force` accepts only an entry that is already gone, here and below; its marks then read as idle.
	if (linked() && idleMs(dir, now) > UNUSED_MS) rmSync(dir, { force: true });
	const current = linked() ? unlessGone(() => readlinkSync(dir)) : undefined;
	for (const name of names) {
		if (!name.startsWith(`${key}.gen-`) || name === current) continue;
		const generation = join(root, name);
		const finished = existsSync(join(generation, INVENTORY));
		if (finished ? idleMs(generation, now) > UNUSED_MS : !builderAlive(generation)) rmSync(generation, { recursive: true, force: true });
	}
}

/** The omo executable of the built engine; builds a missing or damaged cache (ensureContractEngine), then prunes old ones. */
export async function buildContractEngine(env: Readonly<Record<string, string | undefined>> = process.env): Promise<string> {
	const inputs = contractEngineInputs(repository);
	const dir = contractEngineDir(env, inputs);
	const manifest = manifestOf(inputs.version, PATCHES);
	mkdirSync(dirname(dir), { recursive: true });
	await ensureContractEngine(dir, inputs.version, manifest, async (omoDir) => {
		if (manifest?.artifact !== undefined) {
			return await installContractArtifact({ version: inputs.version, revision: manifest.revision, source: manifest.artifact, omoDir }, env);
		}
		await installStock(inputs.version, omoDir);
		if (manifest !== null) buildPatched(inputs.version, omoDir, PATCHES);
	});
	pruneContractEngines(dirname(dir));
	const omo = contractEngineOmo(env, inputs);
	candidateExecutable(dirname(dirname(dirname(omo))));
	return omo;
}

if (import.meta.main) console.log(`CONTRACT_ENGINE ${(await buildContractEngine()).replace(process.env.HOME ?? "\u0000", "~")}`);
