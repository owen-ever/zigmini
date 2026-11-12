import { test } from "bun:test";
import * as storage from "../../src/store.ts";
import { RESULT_GUARDS } from "./agent-collaboration-results.guards.ts";

const modules: typeof storage = process.env.RESULTS_MUTATION_SOURCE ? await import(`${process.env.RESULTS_MUTATION_SOURCE}/store.ts`) : storage;
for (const guard of RESULT_GUARDS) test(guard.name, () => guard.run(modules));
