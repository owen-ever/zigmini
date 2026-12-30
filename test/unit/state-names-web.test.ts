import { test } from "bun:test";
import { join } from "node:path";
import * as spec from "./state-names-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = spec.load(join(ROOT, "src"), ROOT);
for (const guard of spec.GUARDS) test(`guard (unmutated) state names: ${guard.name}`, async () => await guard.run(await modules));
