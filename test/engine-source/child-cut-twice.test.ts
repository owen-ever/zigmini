import { expect, test } from "bun:test";
import { AssertionError } from "node:assert/strict";
import { join } from "node:path";
import { type FaultGuard, GUARDS, KEEP_GUARDS, load, type Modules, PATCH_GUARDS, REPRODUCTION } from "./child-cut-twice.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const SRC = join(ROOT, "src");
// Loaded by the first test that needs it, so the reproduction runs before the patch file exists.
const engines = new Map<string, Promise<Modules>>();
function engine(kind: "patched" | "without" | "stock"): Promise<Modules> {
	const loaded = engines.get(kind) ?? load(SRC, ROOT, kind);
	engines.set(kind, loaded);
	return loaded;
}

/** The guard fails on the engine, and with the wrong outcome it names: an import or setup error does not count. */
async function showsFault(guard: FaultGuard, modules: Modules): Promise<void> {
	const error: unknown = await (async () => guard.run(modules))().then(() => undefined, (reason: unknown) => reason);
	expect(error).toBeInstanceOf(AssertionError);
	expect((error as AssertionError).actual).toEqual(guard.fault);
}

for (const guard of REPRODUCTION) test(`engine source child-cut-twice, unmodified engine shows the fault: ${guard.name}`, async () => showsFault(guard, await engine("stock")), 30_000);
for (const guard of GUARDS) test(`engine source child-cut-twice: ${guard.name}`, async () => guard.run(await engine("patched")), 30_000);
for (const guard of PATCH_GUARDS) test(`engine source child-cut-twice, engine without the patch fails: ${guard.name}`, async () => showsFault(guard, await engine("without")), 30_000);
for (const guard of KEEP_GUARDS) test(`engine source child-cut-twice, engine without the patch also holds: ${guard.name}`, async () => guard.run(await engine("without")), 30_000);
