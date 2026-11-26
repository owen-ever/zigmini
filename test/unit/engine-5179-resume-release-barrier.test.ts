import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./engine-5179-resume-release-barrier.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(guard.name, async () => guard.run(await modules), 30_000);
