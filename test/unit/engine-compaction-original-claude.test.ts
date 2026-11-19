import { afterAll, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./engine-compaction-original-claude.guards.ts";

const root = join(import.meta.dir, "../..");
const engine = load(join(root, "src"), root);
afterAll(async () => (await engine).close());

for (const guard of GUARDS) test(guard.name, async () => guard.run(await engine), 60_000);
