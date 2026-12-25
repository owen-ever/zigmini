import { expect, test } from "bun:test";
import { AssertionError } from "node:assert/strict";
import { join } from "node:path";
import { BEHAVIOR_GUARDS, KEPT_GUARDS, load, loadStock, PATCH_GUARDS, TAKEN_OVER_GUARD } from "./rpc-port.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const SRC = join(ROOT, "src");
const patched = load(SRC, ROOT);
const without = load(SRC, ROOT, { without: true });

for (const guard of BEHAVIOR_GUARDS) test(`engine source rpc-port: ${guard.name}`, async () => guard.run(await patched), 60_000);
for (const guard of PATCH_GUARDS) {
	test(`engine source rpc-port, engine without the patch fails: ${guard.name}`, async () => {
		const modules = await without;
		await expect((async () => guard.run(modules))()).rejects.toBeInstanceOf(AssertionError);
	}, 60_000);
}
for (const guard of KEPT_GUARDS) test(`engine source rpc-port, engine without the patch also holds: ${guard.name}`, async () => guard.run(await without), 60_000);
test(`engine source rpc-port, upstream already does it: ${TAKEN_OVER_GUARD.name}`, async () => TAKEN_OVER_GUARD.run(await loadStock(SRC, ROOT)), 60_000);
