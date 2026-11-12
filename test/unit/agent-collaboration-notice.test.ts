import { test } from "bun:test";
import { GUARDS, load } from "./agent-collaboration-notice.guards.ts";
const modules = await load(process.env.NOTICE_MUTATION_ROOT ?? new URL("../..", import.meta.url).pathname);
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 30000);
