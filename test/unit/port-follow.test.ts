import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./port-follow.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(`bug ${guard.name}`, () => guard.run(modules));
