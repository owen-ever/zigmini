import { test } from "bun:test";
import { join } from "node:path";
import * as spec from "./bug-fix-schedule.guards.ts";

const SRC = join(import.meta.dir, "../../src");
const modules = spec.load(SRC, join(SRC, ".."));
for (const guard of spec.GUARDS) test(`guard (unmutated) bug-fix schedule: ${guard.name}`, async () => await guard.run(await modules));
