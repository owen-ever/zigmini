import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./main-thinking.guards.ts";
import * as gateway from "./main-thinking-hub.guards.ts";

const root = join(import.meta.dir, "../..");
const app = await load("", root), modules = await gateway.load(join(root, "src"));
for (const guard of GUARDS) test(guard.name, () => guard.run(app));
for (const guard of gateway.GUARDS) test(guard.name, () => guard.run(modules));
