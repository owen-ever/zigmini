import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, KEPT_GUARDS, load } from "./work-admission-resend.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`bug 791, a refused open is tried again: ${guard.name}`, () => guard.run(modules));
for (const guard of KEPT_GUARDS) test(`bug 791, kept: ${guard.name}`, () => guard.run(modules));
