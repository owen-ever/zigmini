import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-collaboration-artifacts.guards.ts";
import { BOUNDARIES } from "./agent-collaboration-artifacts-boundaries.guards.ts";
import { API_GUARDS, load as loadApi } from "./agent-collaboration-artifacts-api.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of [...GUARDS, ...BOUNDARIES]) test(guard.name, () => guard.run(modules));
for (const guard of API_GUARDS) test(guard.name, async () => guard.run(await loadApi(join(import.meta.dir, "../../src"))));
