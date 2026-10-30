import { test } from "bun:test";
import { GUARDS, load } from "./persona-compaction.guards.ts";

const root = new URL("../..", import.meta.url).pathname;
const modules = await load(new URL("../../src", import.meta.url).pathname, root);
for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
