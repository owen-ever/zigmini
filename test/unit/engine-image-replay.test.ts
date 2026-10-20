import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { manifestOf } from "../../src/engine/install.ts";
import { FILE, GUARDS, load, PATCH } from "./engine-image-replay.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

for (const guard of GUARDS) {
	test(guard.name, async () => {
		await guard.run(await load(join(ROOT, "src"), ROOT));
	});
}

test("the 5.1.35 manifest lists the image replay patch under a new engine revision with matching hashes", () => {
	const manifest = manifestOf("5.1.35");
	expect(manifest?.revision).toBeGreaterThanOrEqual(2);
	expect(manifest?.patches).toContain("omo-5.1.35-image-replay.patch");
	const entry = manifest?.files.find((file) => file.path === `node_modules/${FILE}`);
	const pristine = readFileSync(join(ROOT, "test/fixtures/engine/cold-seed-images.pristine.js"), "utf8");
	const patched = applyPatch(readFileSync(join(ROOT, PATCH), "utf8"), () => pristine).get(FILE) ?? "";
	expect([entry?.originalSha256, entry?.patchedSha256]).toEqual([sha(pristine), sha(patched)]);
});
