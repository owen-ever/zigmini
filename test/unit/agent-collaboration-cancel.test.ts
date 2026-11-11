import { test } from "bun:test";
import * as storage from "../../src/store.ts";
import { CANCEL_GUARDS } from "./agent-collaboration-cancel.guards.ts";

const modules: typeof storage = process.env.CANCEL_MUTATION_SOURCE ? await import(`${process.env.CANCEL_MUTATION_SOURCE}/store.ts`) : storage;
for (const guard of CANCEL_GUARDS) test(guard.name, () => guard.run(modules));
