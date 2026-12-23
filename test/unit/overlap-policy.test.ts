import { expect, test } from "bun:test";
import * as policy from "../../src/runtime/overlap-policy.ts";
import * as resource from "../../src/runtime/resource-sample.ts";
import { POLICY_GUARDS, RESOURCE_GUARDS } from "./overlap-policy.guards.ts";

// All cases are mutation-watch guards, also run against materialized source mutants.
for (const guard of [...POLICY_GUARDS, ...RESOURCE_GUARDS]) {
	test(guard.name, () => guard.run({ policy, resource }));
}

test("improvement 514: a measuring command that does not end is killed and counts as failed", async () => {
	const started = performance.now();
	await expect(resource.runResourceCommand(["/bin/sleep", "3"], 100)).rejects.toThrow("resource_command_failed");
	expect(performance.now() - started).toBeLessThan(2_500);
});
