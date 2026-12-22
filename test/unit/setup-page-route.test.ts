import { afterAll, beforeAll, test } from "bun:test";
import { join } from "node:path";
import { type Gateway, GUARDS, startGateway } from "./setup-page-route.guards.ts";

// The /setup page and a home with an old Notion setup on a real gateway process (see the guards file).
// One gateway serves every guard; no guard depends on another having run.

let gateway: Gateway | undefined;

beforeAll(async () => {
	gateway = await startGateway(join(import.meta.dir, "../../src/main.ts"));
}, 120_000);

afterAll(async () => {
	await gateway?.stop();
}, 60_000);

// A guard makes up to a dozen curl requests; 30 s is the limit the gateway-backed tests of this suite use for one case.
for (const guard of GUARDS) test(`setup route guard: ${guard.name}`, async () => { await guard.run(gateway!); }, 30_000);
