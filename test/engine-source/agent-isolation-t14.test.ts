import { afterAll, expect, test } from "bun:test";
import { AssertionError } from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { GUARD_TEMPS, GUARDS, KEPT_GUARDS, load, PATCH_GUARDS } from "./agent-isolation-t14.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const SRC = join(ROOT, "src");
const patched = load(SRC, ROOT);
const without = load(SRC, ROOT, { without: true });

afterAll(() => { for (const dir of GUARD_TEMPS) rmSync(dir, { recursive: true, force: true }); });

for (const guard of GUARDS) test(`engine source agent-isolation-t14: ${guard.name}`, async () => guard.run(await patched), 60_000);
for (const guard of PATCH_GUARDS) {
	test(`engine source agent-isolation-t14, engine without the patch fails: ${guard.name}`, async () => {
		const modules = await without;
		await expect((async () => guard.run(modules))()).rejects.toBeInstanceOf(AssertionError);
	}, 60_000);
}
for (const guard of KEPT_GUARDS) test(`engine source agent-isolation-t14, engine without the patch also holds: ${guard.name}`, async () => guard.run(await without), 60_000);
