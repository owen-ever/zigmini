import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./bootstrap-page-web.guards.ts";

// The setup page of `zigmini setup` (web/onboarding-bootstrap). Its rules are the guards of bootstrap-page-web.guards.ts, which
// test/mutation/bootstrap-page-web.test.ts runs against mutated copies of the page's script.

const files = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`bootstrap-page guard: ${guard.name}`, async () => { await guard.run(files); });
