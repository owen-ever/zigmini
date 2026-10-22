import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { hash, installFixture } from "./engine-install.ts";
import { readSources } from "./engine/compaction-intent/sources.ts";

export const PATCHES = ["model", "refusal", "preservation", "intent", "idle"].map((name) => `omo-5.1.35-compaction-${name}.patch`);
export const MANIFEST = "host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json";
export const ROOT = join(import.meta.dir, "../..");

/** Sparse .5 windows exercise real patch ordering, never production full-file hashes. */
export function packageFixture(root = ROOT) {
	const f = installFixture();
	try {
		const original = readSources(root, false, []);
		const current = new Map(original);
		const touched = new Set<string>();
		for (const patch of PATCHES) {
			const text = readFileSync(join(root, "host/omo-check/patches", patch), "utf8");
			writeFileSync(join(f.patches, patch), text);
			for (const [path, output] of applyPatch(text, (path) => {
				const input = current.get(path);
				if (input === undefined) throw new Error(`package_fixture_missing:${path}`);
				return input;
			})) {
				touched.add(path);
				current.set(path, output);
			}
		}
		const files = [...touched].sort().map((path) => {
			const input = original.get(path);
			const output = current.get(path);
			if (input === undefined || output === undefined) throw new Error(`package_fixture_missing:${path}`);
			const file = join(f.stock, "node_modules", path);
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(file, input);
			return { path: `node_modules/${path}`, originalSha256: hash(input), patchedSha256: hash(output) };
		});
		const manifest = { revision: 7, patchRoot: "node_modules", patches: [...PATCHES], files };
		writeFileSync(f.manifestPath, JSON.stringify(manifest));
		return { ...f, manifest, candidate: join(f.omo, "1.0.0-zgw.7") };
	} catch (error) {
		f.clean();
		throw error;
	}
}
