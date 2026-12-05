import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./empty-main-model.guards.ts";

for (const guard of GUARDS) {
	test(`bug 412: ${guard.name}`, async () => guard.run(await load(join(import.meta.dir, "../../src"))));
}
