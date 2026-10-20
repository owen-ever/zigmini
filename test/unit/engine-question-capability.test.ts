import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { manifestOf } from "../../src/engine/install.ts";
import { GUARDS, load, PATCH } from "./engine-question-capability.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

for (const guard of GUARDS) {
	test(guard.name, async () => {
		await guard.run(await load(join(ROOT, "src"), ROOT));
	});
}

test("the 5.1.35 manifest applies the question capability patch last, under revision 3, with matching hashes", () => {
	const manifest = manifestOf("5.1.35");
	expect(manifest?.revision).toBe(3);
	expect(manifest?.patches.at(-1)).toBe("omo-5.1.35-question-capability.patch");
	const fixtures = join(ROOT, "test/fixtures/engine/question-capability");
	const changes = applyPatch(readFileSync(join(ROOT, PATCH), "utf8"), (path) => readFileSync(join(fixtures, path.split("/").at(-1)!), "utf8"));
	expect(changes.size).toBe(3);
	for (const [path, patched] of changes) {
		const entry = manifest?.files.find((file) => file.path === `node_modules/${path}`);
		const before = readFileSync(join(fixtures, path.split("/").at(-1)!), "utf8");
		// The fixture is the file after the earlier patches, so its hash is the one the manifest recorded for revision 2.
		expect([sha(before) !== entry?.originalSha256, entry?.patchedSha256]).toEqual([true, sha(patched)]);
	}
});
