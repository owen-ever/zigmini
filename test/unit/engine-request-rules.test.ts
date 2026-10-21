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

test("revision 5 preserves earlier patches and records stock and final hashes for every request rules file", () => {
	const manifest = JSON.parse(readFileSync(join(ROOT, "host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json"), "utf8"));
	const sources: { path: string; originalSha256: string; patchedSha256: string }[] =
		JSON.parse(readFileSync(join(ROOT, FIXTURES, "sources.json"), "utf8"));
	expect(manifest.revision).toBe(5);
	expect(manifest.patches).toEqual([
		"omo-5.1.35-gateway-port.patch", "omo-5.1.35-image-replay.patch", "omo-5.1.35-question-capability.patch",
		"omo-5.1.35-phantom-attach.patch", PATCH.split("/").at(-1),
	]);
	for (const source of sources) {
		const entry = manifest.files.find((file: { path: string }) => file.path === `node_modules/${source.path}`);
		expect(entry).toEqual({ path: `node_modules/${source.path}`, originalSha256: source.originalSha256, patchedSha256: source.patchedSha256 });
	}
});
