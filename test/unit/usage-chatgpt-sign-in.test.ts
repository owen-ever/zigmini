import { test } from "bun:test";
import { join } from "node:path";
import { BUG_GUARDS, KEPT_GUARDS, load } from "./usage-chatgpt-sign-in.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = load(join(ROOT, "src"), ROOT);

for (const guard of BUG_GUARDS) test(`usage of a ChatGPT sign-in (bug 763): ${guard.name}`, async () => guard.run(await modules));
for (const guard of KEPT_GUARDS) test(`usage of a ChatGPT sign-in, kept: ${guard.name}`, async () => guard.run(await modules));
