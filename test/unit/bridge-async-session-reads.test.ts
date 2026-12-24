import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./bridge-async-session-reads.guards.ts";

// Work 0d5f1d7d: the bridge reads the session the same way with engine 5.1.79 (values) and 5.1.188 (Promises).
for (const guard of GUARDS) {
	test(`work 0d5f1d7d async session reads: ${guard.name}`, async () =>
		guard.run(await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."))), 30_000);
}
