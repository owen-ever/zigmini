import { afterAll, beforeAll, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, type Phones, startPhones } from "../unit/work-chat-phones.guards.ts";

// Improvement 928: which phones reach a work's conversation, by real requests and sockets on both ports of the phones.
let phones: Phones | undefined;
beforeAll(async () => { phones = await startPhones(join(import.meta.dir, "../../src/main.ts")); }, 90_000);
afterAll(async () => { await phones?.stop(); }, 60_000);

for (const guard of GUARDS) test(guard.name, () => guard.run(phones!), 60_000);
