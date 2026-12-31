import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS } from "./update-package-swap.guards.ts";

// Each guard copies src/ twice and starts one or two Bun processes, which takes longer than Bun's 5 s on a busy computer.
for (const guard of GUARDS) test(`update-package-swap guard: ${guard.name}`, () => guard.run({ src: join(import.meta.dir, "../../src") }), 60_000);
