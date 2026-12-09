import { test } from "bun:test";
import { join } from "node:path";
import { load, WEB_GUARDS } from "./owner-guard.guards.ts";

// Plan web-onboarding-login todo 3: the update consent card, the schema "Continue" and the access form of web/app.js send the owner
// proof the Mac-only rule asks for (driven with a fake fetch).
const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));

for (const guard of WEB_GUARDS) test(guard.name, () => guard.run(modules));
