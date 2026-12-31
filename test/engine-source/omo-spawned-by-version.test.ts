import { expect, test } from "bun:test";
import { AssertionError } from "node:assert/strict";
import { join } from "node:path";
import { assertNameRead } from "../../host/omo-check/source/build.ts";
import { GUARDS, KEPT_GUARDS, load, PATCH_GUARDS } from "./omo-spawned-by-version.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const SRC = join(ROOT, "src");
const patched = load(SRC, ROOT);
const without = load(SRC, ROOT, { without: true });

for (const guard of GUARDS) test(`engine source omo-spawned-by-version: ${guard.name}`, async () => guard.run(await patched), 30_000);
for (const guard of PATCH_GUARDS) {
	test(`engine source omo-spawned-by-version, engine without the patch fails: ${guard.name}`, async () => {
		const modules = await without;
		await expect((async () => guard.run(modules))()).rejects.toBeInstanceOf(AssertionError);
	}, 30_000);
}
for (const guard of KEPT_GUARDS) test(`engine source omo-spawned-by-version, engine without the patch also holds: ${guard.name}`, async () => guard.run(await without), 30_000);

test("engine source omo-spawned-by-version: the engine build goes on with the patch and stops without it", async () => {
	const { tree, built } = await patched;
	await assertNameRead(tree, built);
	await expect(assertNameRead((await without).tree, built)).rejects.toThrow(`engine_build_name_unread:${built}`);
}, 30_000);
