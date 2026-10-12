import { test } from "bun:test";
import { GUARDS, REPO_SCRIPT } from "./android-build-lock.guards.ts";

for (const guard of GUARDS) test(`bug 53: ${guard.name}`, () => guard.run(REPO_SCRIPT), 30_000);
