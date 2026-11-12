import { test } from "bun:test";
import { GUARDS, load } from "./agent-collaboration-gaps-http.guards.ts";
const modules = await load(process.env.GAPS_HTTP_MUTATION_SOURCE ?? new URL("../../src", import.meta.url).pathname);
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 15000);
