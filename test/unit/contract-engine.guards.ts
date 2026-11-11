import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as EngineModule from "../fixtures/contract-engine.ts";
import type * as SplitModule from "../../scripts/test-split.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 310 guards: where the contract suite's OMO is built and when test-split builds it. The same guards run against
// the real modules (test/unit) and against mutated copies (test/mutation/contract-engine.test.ts).

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/contract-engine.ts", anchor: "export function contractEngineInputs" },
	{ file: "test/fixtures/contract-engine.ts", anchor: "export function contractEngineDir" },
	{ file: "scripts/test-split.ts", anchor: "export function needsContractEngine" },
];

export interface Modules {
	readonly engine: typeof EngineModule;
	readonly split: typeof SplitModule;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({
	engine: await import(join(root, "test/fixtures/contract-engine.ts")) as Modules["engine"],
	split: await import(join(root, "scripts/test-split.ts")) as Modules["split"],
});

function repo(version: string, manifest: string | null): string {
	const root = mkdtempSync(join(tmpdir(), "zgw-contract-engine-guard-"));
	mkdirSync(join(root, "src/engine"), { recursive: true });
	mkdirSync(join(root, "host/omo-check/patches"), { recursive: true });
	writeFileSync(join(root, "src/engine/compat.json"), JSON.stringify({ omo: version }));
	if (manifest !== null) writeFileSync(join(root, `host/omo-check/patches/omo-${version}-gateway-port.manifest.json`), manifest);
	return root;
}

function inputs(m: Modules, version: string, manifest: string | null): EngineModule.ContractEngineInputs {
	const root = repo(version, manifest);
	try {
		return m.engine.contractEngineInputs(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

const SHA_OF_ABC = "ba7816bf8f01cfea";

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "reads the compat version and its manifest text", run: (m) => {
		deepStrictEqual(inputs(m, "9.8.7", "abc"), { version: "9.8.7", manifestText: "abc" });
		deepStrictEqual(inputs(m, "9.8.7", null), { version: "9.8.7", manifestText: null });
	} },
	{ name: "keys the cache by version and manifest hash under the temp dir", run: (m) => {
		strictEqual(m.engine.contractEngineDir({}, "/t", { version: "1.2.3", manifestText: "abc" }), `/t/zgw-contract-engine/1.2.3-${SHA_OF_ABC}`);
		strictEqual(m.engine.contractEngineDir({ ZGW_CONTRACT_ENGINE_CACHE: "" }, "/t", { version: "1.2.3", manifestText: null }), "/t/zgw-contract-engine/1.2.3-stock");
	} },
	{ name: "an explicit cache folder wins over the temp dir", run: (m) =>
		strictEqual(m.engine.contractEngineDir({ ZGW_CONTRACT_ENGINE_CACHE: "/c" }, "/t", { version: "1.2.3", manifestText: "abc" }), `/c/1.2.3-${SHA_OF_ABC}`) },
	{ name: "test-split builds the engine only for the contract suite without ZGW_OMO_BIN", run: (m) => {
		strictEqual(m.split.needsContractEngine("contract", {}), true);
		strictEqual(m.split.needsContractEngine("contract", { ZGW_OMO_BIN: "" }), true);
		strictEqual(m.split.needsContractEngine("contract", { ZGW_OMO_BIN: "/x/omo" }), false);
		strictEqual(m.split.needsContractEngine("unit", {}), false);
	} },
];
