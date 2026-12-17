import { test } from "bun:test";
import { join } from "node:path";
import * as spec from "./scheduled-runs.guards.ts";

// Improvement 477: test:all runs every scheduled-run mutation guard once against the real source (the mutation suite
// runs them against mutants only before a dev merge).
const SETS = {
	TIME_GUARDS: spec.TIME_GUARDS, SCRIPT_GUARDS: spec.SCRIPT_GUARDS, STORE_GUARDS: spec.STORE_GUARDS,
	LOOP_GUARDS: spec.LOOP_GUARDS, API_GUARDS: spec.API_GUARDS, PROPOSAL_GUARDS: spec.PROPOSAL_GUARDS,
};
const modules = spec.load(join(import.meta.dir, "../../src"));
for (const [set, guards] of Object.entries(SETS)) {
	for (const guard of guards) test(`guard (unmutated) scheduled runs ${set}: ${guard.name}`, async () => await guard.run(await modules), 30_000);
}
