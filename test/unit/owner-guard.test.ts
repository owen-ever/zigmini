import { test } from "bun:test";
import { join } from "node:path";
import { load, SERVER_GUARDS } from "./owner-guard.guards.ts";

// Plan web-onboarding-login todo 3: the Mac-only rule table (src/owner-guard.ts) and the public owner check it relies on.
const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));

for (const guard of SERVER_GUARDS) test(guard.name, () => guard.run(modules));
