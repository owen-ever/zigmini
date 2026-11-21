// Bug 310: the OMO the contract suite runs on when ZGW_OMO_BIN is not set. Built the same way as the CI contract job:
// the stock omo-ai of src/engine/compat.json from the npm registry, patched by host/omo-check/patches when that version
// has a manifest. The tree lives in a cache outside the repository, keyed by the version and the manifest hash.
import { readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildPatched, candidateExecutable, installStock, manifestOf, verifyHashes, type PatchManifest } from "../../src/engine/install.ts";
import { engineBuildId } from "../../src/engine/build-id.ts";

const repository = new URL("../../", import.meta.url).pathname;
const PATCHES = join(repository, "host/omo-check/patches");

export interface ContractEngineInputs {
	readonly version: string;
	readonly manifestText: string | null;
}

export function contractEngineInputs(root: string): ContractEngineInputs {
	const version = (JSON.parse(readFileSync(join(root, "src/engine/compat.json"), "utf8")) as { omo: string }).omo;
	const manifest = join(root, "host/omo-check/patches", `omo-${version}-gateway-port.manifest.json`);
	return { version, manifestText: existsSync(manifest) ? readFileSync(manifest, "utf8") : null };
}

/** ZGW_CONTRACT_ENGINE_CACHE or the OS temp dir; one folder per compat version and manifest content. */
export function contractEngineDir(env: Readonly<Record<string, string | undefined>>, temp: string, inputs: ContractEngineInputs): string {
	const key = inputs.manifestText === null ? "stock" : new Bun.CryptoHasher("sha256").update(inputs.manifestText).digest("hex").slice(0, 16);
	return join(env.ZGW_CONTRACT_ENGINE_CACHE || join(temp, "zgw-contract-engine"), `${inputs.version}-${key}`);
}

/**
 * Bug 339: the OMO the contract harness and its bridge run on. ZGW_OMO_BIN, else the built engine of the cache folder.
 * The harness used to fall back to an old home path and then to a bare `omo`; the bridge then failed with
 * omo_requester_unavailable (src/engine/rpc-socket.ts realpathSync of a bare name), which hid the cause.
 */
export function contractEngineOmo(env: Readonly<Record<string, string | undefined>>, temp: string, inputs: ContractEngineInputs,
	exists: (path: string) => boolean = existsSync): string {
	if (env.ZGW_OMO_BIN) return env.ZGW_OMO_BIN;
	const target = inputs.manifestText === null ? inputs.version
		: engineBuildId(inputs.version, (JSON.parse(inputs.manifestText) as { revision?: number }).revision);
	const omo = join(contractEngineDir(env, temp, inputs), "omo", target, "node_modules", ".bin", "omo");
	if (exists(omo)) return omo;
	throw new Error(`omo_under_test_missing: no ZGW_OMO_BIN and no built contract engine at ${omo}; `
		+ "run bun scripts/test-split.ts <suite> or bun test/fixtures/contract-engine.ts first (bug 339)");
}

/** The omo the tests run on in this process (see contractEngineOmo). */
export function omoUnderTest(): string {
	return contractEngineOmo(process.env, tmpdir(), contractEngineInputs(repository));
}

/**
 * Agent isolation plan, engine baseline E2: the engine root the agent isolation tests use when AGENT_TOOL_ENGINE_SOURCE is unset,
 * i.e. the root of ZGW_OMO_BIN, else of the built contract engine of the pin (scripts/test-split.ts and scripts/mutation-run.ts build
 * it and set ZGW_OMO_BIN). Not checked for existence here, so importing a test module never fails; the clone's hash check refuses a
 * missing or other engine.
 */
export function contractEngineRoot(env: Readonly<Record<string, string | undefined>> = process.env): string {
	return dirname(dirname(dirname(contractEngineOmo(env, tmpdir(), contractEngineInputs(repository), () => true))));
}

/**
 * Bug 367: the cache lives in the OS temp dir, and the macOS temp cleaner deletes old files there but keeps the folders.
 * installStock and buildPatched take an existing folder as a finished tree, so a pruned cache failed every run with
 * engine_hash_mismatch. True when an existing tree lost its entry file or no longer matches the manifest hashes.
 */
export function staleContractEngine(omoDir: string, version: string, manifest: PatchManifest | null): boolean {
	const stock = join(omoDir, version);
	if (!existsSync(stock)) return false;
	if (!existsSync(join(stock, "node_modules/omo-ai/bin/omo.js"))) return true;
	if (manifest === null) return false;
	const candidate = join(omoDir, engineBuildId(version, manifest.revision));
	try {
		verifyHashes(stock, manifest, "originalSha256");
		if (existsSync(candidate)) verifyHashes(candidate, manifest, "patchedSha256");
		return false;
	} catch {
		return true;
	}
}

/** The omo executable of the built engine; reuses a finished build after checking its hashes, rebuilds a stale one. */
export async function buildContractEngine(env: Readonly<Record<string, string | undefined>> = process.env): Promise<string> {
	const inputs = contractEngineInputs(repository);
	const cache = contractEngineDir(env, tmpdir(), inputs);
	const omoDir = join(cache, "omo");
	const manifest = manifestOf(inputs.version, PATCHES);
	if (staleContractEngine(omoDir, inputs.version, manifest)) {
		console.log(`CONTRACT_ENGINE stale cache rebuilt ${cache.replace(process.env.HOME ?? "\u0000", "~")}`);
		rmSync(cache, { recursive: true, force: true });
	}
	await installStock(inputs.version, omoDir);
	const target = manifest === null ? inputs.version : buildPatched(inputs.version, omoDir, PATCHES);
	candidateExecutable(join(omoDir, target));
	return join(omoDir, target, "node_modules", ".bin", "omo");
}

if (import.meta.main) console.log(`CONTRACT_ENGINE ${(await buildContractEngine()).replace(process.env.HOME ?? "\u0000", "~")}`);
