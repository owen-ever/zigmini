import { test } from "bun:test";
import * as slot from "../../web/qr-slot.js";
import { GUARDS } from "./qr-slot.guards.ts";

for (const guard of GUARDS) test(`qr-slot guard: ${guard.name}`, async () => { await guard.run(slot); });
