import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { manifestOf } from "../../src/engine/install.ts";
import { FIXTURES, GUARDS, load, PATCH, ROUTER } from "./engine-phantom-attach.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

for (const guard of GUARDS) {
	test(guard.name, async () => {
		await guard.run(await load(join(ROOT, "src"), ROOT));
	});
}

test("the 5.1.35 manifest applies the phantom attach patch last, under revision 4, on top of the revision 3 router", () => {
	const manifest = manifestOf("5.1.35");
	expect(manifest?.revision).toBe(4);
	expect(manifest?.patches.at(-1)).toBe("omo-5.1.35-phantom-attach.patch");
	const before = readFileSync(join(ROOT, FIXTURES, "session-command-router.js"), "utf8");
	const revision3 = applyPatch(readFileSync(join(ROOT, "host/omo-check/patches/omo-5.1.35-question-capability.patch"), "utf8"),
		(path) => readFileSync(join(ROOT, "test/fixtures/engine/question-capability", path.split("/").at(-1)!), "utf8"));
	expect(revision3.get(ROUTER)).toBe(before);
	const changes = applyPatch(readFileSync(join(ROOT, PATCH), "utf8"), () => before);
	expect([...changes.keys()]).toEqual([ROUTER]);
	const entry = manifest?.files.find((file) => file.path === `node_modules/${ROUTER}`);
	expect(entry?.patchedSha256).toBe(sha(changes.get(ROUTER)!));
});
