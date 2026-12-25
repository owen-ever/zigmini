import { expect, test } from "bun:test";
import { AssertionError } from "node:assert/strict";
import { join } from "node:path";
import { DEVICE_ID_GUARD, GUARDS, KEPT_GUARDS, load, PATCH_GUARDS } from "./rpc-login.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const SRC = join(ROOT, "src");
const patched = load(SRC, ROOT);
const without = load(SRC, ROOT, { without: true });

for (const guard of GUARDS) test("engine source rpc-login: " + guard.name, async () => guard.run(await patched), 60_000);
for (const guard of PATCH_GUARDS) {
	test("engine source rpc-login, engine without the patch fails: " + guard.name, async () => {
		const modules = await without;
		await expect((async () => guard.run(modules))()).rejects.toBeInstanceOf(AssertionError);
	}, 60_000);
}
for (const guard of KEPT_GUARDS) test("engine source rpc-login, engine without the patch also holds: " + guard.name, async () => guard.run(await without), 60_000);
// Upstream took over the device ID of a ChatGPT login: it holds on the engine as released, without any gateway patch.
test("engine source rpc-login, upstream engine without any patch: " + DEVICE_ID_GUARD.name, async () => DEVICE_ID_GUARD.run(await load(SRC, ROOT, { stock: true })), 60_000);
