import { test } from "bun:test";
import { join } from "node:path";
import { REDACTION, load } from "./work-chat.guards.ts";

for (const guard of REDACTION) test(`redact: ${guard.name}`, async () => guard.run(await load(join(import.meta.dir, "../../src"))));
