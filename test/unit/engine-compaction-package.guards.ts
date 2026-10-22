import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type * as Installer from "../../src/engine/install.ts";
import { MANIFEST, packageFixture, PATCHES, ROOT } from "../fixtures/engine-compaction-package.ts";
import { hash } from "../fixtures/engine-install.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

type Modules = { readonly installer: typeof Installer; readonly root: string };
export const mismatches: object[] = [];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "ordered real patches publish revision seven without changing stock", run({ installer, root }) {
		// Given sparse .5 source windows and the five real compaction patches.
		const f = packageFixture(root);
		try {
			// When the existing installer builds the fixture package.
			strictEqual(installer.buildPatched("1.0.0", f.omo, f.patches), "1.0.0-zgw.7");
			// Then both stock and published hashes match their separate contracts.
			installer.verifyHashes(f.stock, f.manifest, "originalSha256");
			installer.verifyHashes(f.candidate, f.manifest, "patchedSha256");
			strictEqual(installer.candidateExecutable(f.candidate), realpathSync(join(f.candidate, "node_modules/omo-ai/bin/omo.js")));
			deepStrictEqual(readdirSync(f.omo).sort(), ["1.0.0", "1.0.0-zgw.7"]);
		} finally { f.clean(); }
	} },
	...(["original", "order", "final"] as const).map((scenario) => ({
		name: `installer rejects ${scenario} mismatch before publication`,
		run({ installer, root }: Modules) {
			// Given one fixture-only defect. No real package is altered.
			const f = packageFixture(root);
			try {
				const first = f.manifest.files[0];
				if (!first) throw new Error("package_fixture_empty");
				switch (scenario) {
					case "original": first.originalSha256 = "0".repeat(64); break;
					case "order": f.manifest.patches.reverse(); break;
					case "final": first.patchedSha256 = "0".repeat(64); break;
				}
				writeFileSync(f.manifestPath, JSON.stringify(f.manifest));
				// When the existing installer is asked to publish the faulty package.
				const expected = scenario === "order" ? /patch_context_mismatch|patch_hunk_offset/ : /engine_hash_mismatch/;
				throws(() => installer.buildPatched("1.0.0", f.omo, f.patches), expected);
				// Then neither a candidate nor a partial directory survives.
				strictEqual(existsSync(f.candidate), false);
				deepStrictEqual(readdirSync(f.omo), ["1.0.0"]);
				mismatches.push({ scenario, rejected: true, published: false, partials: 0, boundary: expected.source });
			} finally { f.clean(); }
		},
	})),
	{ name: "cached candidate is rejected after a full-file hash changes", run({ installer, root }) {
		// Given a valid fixture candidate whose first tracked output is then corrupted.
		const f = packageFixture(root);
		try {
			installer.buildPatched("1.0.0", f.omo, f.patches);
			const first = f.manifest.files[0];
			if (!first) throw new Error("package_fixture_empty");
			writeFileSync(join(f.candidate, first.path), "corrupt\n");
			// When a cached candidate is requested, then its final hash is still enforced.
			throws(() => installer.buildPatched("1.0.0", f.omo, f.patches), /engine_hash_mismatch/);
		} finally { f.clean(); }
	} },
	{ name: "shipping manifest binds complete pristine files to all ordered outputs", run({ root }) {
		// Given independent full-package receipts, not sparse-window digests.
		const receipt: { files: Installer.PatchManifest["files"]; stages: { patch: string; sha256: string }[] } = JSON.parse(readFileSync(join(root, "test/fixtures/engine-compaction-package.hashes.json"), "utf8"));
		const tps: Installer.PatchManifest["files"] = JSON.parse(readFileSync(join(root, "test/fixtures/engine/turn-stats/sources.json"), "utf8"));
		const manifest = JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
		// When the shipping manifest is read, then its revision, chain and hashes agree.
		strictEqual(manifest.revision, 8);
		deepStrictEqual(manifest.patches, [...receipt.stages.map((stage) => stage.patch), "omo-5.1.35-turn-stats.patch"]);
		deepStrictEqual(manifest.patches.slice(-6, -1), PATCHES);
		deepStrictEqual(manifest.files, [...receipt.files, ...tps.map((file) => ({ ...file, path: `node_modules/${file.path}` }))]);
		for (const stage of receipt.stages) {
			strictEqual(hash(readFileSync(join(root, "host/omo-check/patches", stage.patch), "utf8")), stage.sha256);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/install.ts", anchor: 'if (!existsSync(join(root, file.path)) || sha(', lines: 1 },
	{ file: "src/engine/install.ts", anchor: 'verifyHashes(stock, manifest, "originalSha256");', lines: 1 },
	{ file: "src/engine/install.ts", anchor: 'verifyHashes(partial, manifest, "patchedSha256");', lines: 1 },
	{ file: "src/engine/install.ts", anchor: "for (const patch of manifest.patches)", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "const target = engineBuildId(version, manifest.revision);", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "hash-check-deletion", pattern: /verifyHashes\((?:stock|partial), manifest, "(?:originalSha256|patchedSha256)"\);/g, replace: () => "void 0;" },
	{ name: "patch-order-reversal", pattern: /manifest\.patches/g, replace: () => "[...manifest.patches].reverse()" },
	{ name: "revision-reset", pattern: /manifest\.revision/g, replace: () => "1" },
	{ name: "hash-side-swap", pattern: /file\[side\]/g, replace: () => "file.originalSha256" },
];

export const load = async (src: string, root = ROOT): Promise<Modules> => ({
	installer: await import(join(src, "engine/install.ts")), root,
});
