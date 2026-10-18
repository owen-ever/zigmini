import { test } from "bun:test";
import * as policy from "../../src/runtime/overlap-policy.ts";
import * as resource from "../../src/runtime/resource-sample.ts";
import { POLICY_GUARDS, RESOURCE_GUARDS } from "./overlap-policy.guards.ts";

// All cases are mutation-watch guards, also run against materialized source mutants.
for (const guard of [...POLICY_GUARDS, ...RESOURCE_GUARDS]) {
	test(guard.name, () => guard.run({ policy, resource }));
}
