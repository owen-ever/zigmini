import { test } from "bun:test";
import { join } from "node:path";
import { load } from "../fixtures/attachments/api/world.ts";
import { GUARDS } from "./attachment-admission.guards.ts";

for (const guard of GUARDS) test(guard.name, async () => guard.run(await load(join(import.meta.dir, "../../src"))), 20_000);
