import { test } from "bun:test";
import { join, resolve } from "node:path";
import { GUARDS, load } from "./submission-echo.guards.ts";

const src = join(resolve(import.meta.dir, "../../../.."), "src");

for (const guard of GUARDS) test(guard.name, async () => { await guard.run(await load(src)); });
