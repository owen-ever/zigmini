import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS } from "./android-mutation-evidence.guards.ts";

const REPO_SCRIPT = join(import.meta.dir, "../../android/build.sh");

for (const guard of GUARDS) test(`bug 610: ${guard.name}`, () => guard.run(REPO_SCRIPT), 30_000);
