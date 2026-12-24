import { expect, test } from "bun:test";
import { AssertionError } from "node:assert/strict";
import { join } from "node:path";
import { GUARDS, KEPT_GUARDS, load, PATCH_GUARDS } from "./compaction-original-payload.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const SRC = join(ROOT, "src");
const patched = load(SRC, ROOT);
const without = load(SRC, ROOT, { without: true });

for (const guard of GUARDS) test(`engine source compaction-original-payload: ${guard.name}`, async () => guard.run(await patched), 30_000);
for (const guard of PATCH_GUARDS) {
	test(`engine source compaction-original-payload, engine without the patch fails: ${guard.name}`, async () => {
		const modules = await without;
		await expect((async () => guard.run(modules))()).rejects.toBeInstanceOf(AssertionError);
	}, 30_000);
}
for (const guard of KEPT_GUARDS) test(`engine source compaction-original-payload, engine without the patch also holds: ${guard.name}`, async () => guard.run(await without), 30_000);
