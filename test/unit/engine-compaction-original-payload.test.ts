import { afterAll, test } from "bun:test";
import { join } from "node:path";
import { BEHAVIOR_GUARDS, GUARDS, load } from "./engine-compaction-original-payload.guards.ts";

const root = join(import.meta.dir, "../..");
const engine = load(join(root, "src"), root);
afterAll(async () => (await engine).lab.cleanup());

for (const guard of GUARDS) test(`357 compaction payload: ${guard.name}`, async () => guard.run(await engine), 30_000);
for (const guard of BEHAVIOR_GUARDS) test(guard.name, async () => guard.run(await engine), 90_000);
