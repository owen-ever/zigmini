import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./head-avatar-web.guards.ts";

// Bug 814: the avatar in the chat header stands still. The cases are in head-avatar-web.guards.ts.
const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
