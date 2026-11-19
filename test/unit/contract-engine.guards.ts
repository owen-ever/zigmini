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
	{ file: "test/fixtures/contract-engine.ts", anchor: "export function staleContractEngine" },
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

// Bug 367: a cached engine tree in the OS temp dir whose files the OS cleaner removed (folders kept).
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
const ENTRY = "node_modules/omo-ai/bin/omo.js";
const FILE = "node_modules/pkg/a.js";
const MANIFEST = { revision: 2, patchRoot: "node_modules", patches: ["p.patch"], files: [{ path: FILE, originalSha256: sha("old\n"), patchedSha256: sha("new\n") }] };

function cache(parts: { stock?: "full" | "pruned"; candidate?: "full" | "pruned" | "tampered" }): { root: string; omo: string } {
	const root = mkdtempSync(join(tmpdir(), "zgw-contract-engine-cache-"));
	const omo = join(root, "omo");
	const tree = (dir: string, state: string, text: string) => {
		mkdirSync(join(dir, "node_modules/omo-ai/bin"), { recursive: true });
		mkdirSync(join(dir, "node_modules/pkg"), { recursive: true });
		if (state === "pruned") return;
		writeFileSync(join(dir, ENTRY), "");
		writeFileSync(join(dir, FILE), state === "tampered" ? "other\n" : text);
	};
	if (parts.stock) tree(join(omo, "1.0.0"), parts.stock, "old\n");
	if (parts.candidate) tree(join(omo, "1.0.0-zgw.2"), parts.candidate, "new\n");
	return { root, omo };
}

function stale(m: Modules, parts: Parameters<typeof cache>[0], manifest: typeof MANIFEST | null = MANIFEST): boolean {
	const { root, omo } = cache(parts);
	try {
		return m.engine.staleContractEngine(omo, "1.0.0", manifest);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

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
	{ name: "bug 367: an absent cache or an intact cache is kept", run: (m) => {
		strictEqual(stale(m, {}), false);
		strictEqual(stale(m, { stock: "full" }), false);
		strictEqual(stale(m, { stock: "full", candidate: "full" }), false);
		strictEqual(stale(m, { stock: "full" }, null), false);
	} },
	{ name: "bug 367: a stock tree whose files the OS cleaner removed is stale", run: (m) => {
		strictEqual(stale(m, { stock: "pruned" }), true);
		strictEqual(stale(m, { stock: "pruned" }, null), true);
		strictEqual(stale(m, { stock: "pruned", candidate: "full" }), true);
	} },
	{ name: "bug 367: a candidate tree with missing or changed patched files is stale", run: (m) => {
		strictEqual(stale(m, { stock: "full", candidate: "pruned" }), true);
		strictEqual(stale(m, { stock: "full", candidate: "tampered" }), true);
	} },
];
