// Bug 310: the OMO the contract suite runs on when ZGW_OMO_BIN is not set. Built the same way as the CI contract job:
// the stock omo-ai of src/engine/compat.json from the npm registry, patched by host/omo-check/patches when that version
// has a manifest. The tree lives in a cache outside the repository, keyed by the version and the manifest hash.
import { readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPatched, candidateExecutable, installStock, manifestOf } from "../../src/engine/install.ts";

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

/** The omo executable of the built engine; reuses a finished build after checking its hashes. */
export async function buildContractEngine(env: Readonly<Record<string, string | undefined>> = process.env): Promise<string> {
	const inputs = contractEngineInputs(repository);
	const omoDir = join(contractEngineDir(env, tmpdir(), inputs), "omo");
	await installStock(inputs.version, omoDir);
	const target = manifestOf(inputs.version, PATCHES) === null ? inputs.version : buildPatched(inputs.version, omoDir, PATCHES);
	candidateExecutable(join(omoDir, target));
	return join(omoDir, target, "node_modules", ".bin", "omo");
}

if (import.meta.main) console.log(`CONTRACT_ENGINE ${(await buildContractEngine()).replace(process.env.HOME ?? "\u0000", "~")}`);
