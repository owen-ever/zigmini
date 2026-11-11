import { test } from "bun:test";
import * as storage from "../../src/store.ts";
import { RECOVERY_GUARDS } from "./agent-collaboration-recovery.guards.ts";

const modules: typeof storage = process.env.RECOVERY_MUTATION_SOURCE ? await import(`${process.env.RECOVERY_MUTATION_SOURCE}/store.ts`) : storage;
for (const guard of RECOVERY_GUARDS) test(guard.name, () => guard.run(modules));
