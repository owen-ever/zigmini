import { test } from "bun:test";
import { join } from "node:path";
import * as spec from "./work-model-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = spec.load(join(ROOT, "src"), ROOT);
for (const guard of spec.GUARDS) test(`guard (unmutated) work model web: ${guard.name}`, async () => await guard.run(await modules));
