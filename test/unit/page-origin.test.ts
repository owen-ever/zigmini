import { afterAll, beforeAll, test } from "bun:test";
import { join } from "node:path";
import * as pages from "../../src/page-origin.ts";
import { GUARDS as GATEWAY_GUARDS } from "./page-origin-gateway.guards.ts";
import { GUARDS } from "./page-origin.guards.ts";
import { type Gateway, startGateway } from "./setup-page-route.guards.ts";

for (const guard of GUARDS) test(`page origin guard: ${guard.name}`, () => guard.run(pages));

let gateway: Gateway | undefined;

beforeAll(async () => {
	gateway = await startGateway(join(import.meta.dir, "../../src/main.ts"));
}, 120_000);

afterAll(async () => {
	await gateway?.stop();
}, 60_000);

for (const guard of GATEWAY_GUARDS) test(`page origin on a real gateway: ${guard.name}`, () => guard.run(gateway!), 60_000);
