import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, load, PATCH, FIXTURES } from "./engine-request-rules.guards.ts";

const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) {
	test(guard.name, async () => {
		await guard.run(await load(join(ROOT, "src"), ROOT));
	});
}

test("current revision preserves the request-rules prefix and its full-file hash provenance", () => {
	const manifest = JSON.parse(readFileSync(join(ROOT, "host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json"), "utf8"));
	const sources: { path: string; originalSha256: string; patchedSha256: string }[] =
		JSON.parse(readFileSync(join(ROOT, FIXTURES, "sources.json"), "utf8"));
	const receipt = JSON.parse(readFileSync(join(ROOT, "test/fixtures/engine-compaction-package.hashes.json"), "utf8"));
	expect(manifest.revision).toBe(7);
	expect(manifest.patches.slice(0, 5)).toEqual([
		"omo-5.1.35-gateway-port.patch", "omo-5.1.35-image-replay.patch", "omo-5.1.35-question-capability.patch",
		"omo-5.1.35-phantom-attach.patch", PATCH.split("/").at(-1),
	]);
	for (const source of sources) {
		const entry = manifest.files.find((file: { path: string }) => file.path === `node_modules/${source.path}`);
		const path = `node_modules/${source.path}`;
		expect(entry?.originalSha256).toBe(source.originalSha256);
		expect(receipt.baselineFiles.find((file: { path: string }) => file.path === path)?.previous).toBe(source.patchedSha256);
		expect(entry).toEqual(receipt.files.find((file: { path: string }) => file.path === path));
	}
});
