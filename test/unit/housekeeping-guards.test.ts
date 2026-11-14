import { test } from "bun:test";
import { join } from "node:path";
import * as engine from "./housekeeping-engine.guards.ts";
import * as collectors from "./housekeeping-collectors.guards.ts";
import * as reconcileStore from "./reconcile-store.guards.ts";
import * as reconcileWork from "./reconcile-work.guards.ts";
import * as reconcileStall from "./reconcile-stall.guards.ts";

const SRC = join(import.meta.dir, "../../src");

for (const [suite, spec] of Object.entries({ engine, collectors, reconcileStore, reconcileWork, reconcileStall })) {
	const modules = spec.load(SRC, join(SRC, ".."));
	for (const guard of spec.GUARDS as readonly { name: string; run(m: unknown): void | Promise<void> }[]) {
		test(`guard (unmutated) ${suite}: ${guard.name}`, async () => await guard.run(await modules));
	}
}
