import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkArtifact, sha256, tarGz } from "../../src/engine/artifact.ts";
import { ARTIFACT_RECEIPT } from "../../src/engine/artifact-install.ts";
import series from "../../host/omo-check/source/series.json";
import { artifactPin, contractEngineRoot, inventoryOf } from "../fixtures/contract-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// An installed engine keeps the files of its artifact beside node_modules. Packed again they are the pinned file byte for byte, so every full
// run checks the build users get: no proprietary client, no upstream build mark, the licence texts, and the patches of this checkout.
test("the pinned engine artifact meets every rule and belongs to the patch series", async () => {
	const temp = mkdtempSync(join(tmpdir(), "zgw-engine-artifact-"));
	try {
		const root = contractEngineRoot(), folder = join(temp, "engine");
		const added = new Set([join(root, "node_modules"), join(root, ARTIFACT_RECEIPT)]);
		cpSync(root, folder, { recursive: true, filter: (path) => !added.has(path) });
		const files = new Map(inventoryOf(folder).map((path) => [path, new Uint8Array(readFileSync(join(folder, path)))]));
		expect(sha256(tarGz(files))).toBe(artifactPin()?.sha256 ?? "no artifact is pinned");
		const info = await checkArtifact(folder);
		expect(info.upstream).toEqual({ omo: series.omo, senpi: series.senpi });
		expect(info.sources).toEqual(series.sources);
	} finally {
		removeOwnedTemp(temp);
	}
}, 300_000);
