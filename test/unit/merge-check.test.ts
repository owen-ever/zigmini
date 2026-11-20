import { test } from "bun:test";
import * as classify from "../../src/merge/classify.ts";
import * as cli from "../../src/cli/merge-check.ts";
import * as queue from "../../src/merge/queue.ts";
import { GUARDS } from "./merge-check.guards.ts";

// All cases are mutation-watch guards, also run against materialized source mutants.
for (const guard of GUARDS) {
	test(guard.name, () => guard.run({ classify, cli, queue }), 20_000);
}
