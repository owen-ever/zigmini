import { expect, test } from "bun:test";
import * as modules from "../../src/runtime/gateway-url.ts";
import { withoutProductionInstall } from "../fixtures/production-env.ts";
import { startRefusingGateway } from "../fixtures/refusing-gateway.ts";
import { GUARDS } from "./gateway-url.guards.ts";

for (const guard of GUARDS) test(`bug 756: ${guard.name}`, () => guard.run(modules));

test("bug 756: a test process and its children never have the address of the installed gateway", () => {
	expect(modules.gatewayUrl()).toBe("http://127.0.0.1:9");
	expect(withoutProductionInstall({ PATH: "/bin", ZGW_PORT: "8700", ZGW_WORK_URL: "http://127.0.0.1:8700" })).toEqual({ PATH: "/bin", LANG: "en_US.UTF-8" });
});

test("bug 756: the gateway of a test engine without one refuses reads and fails the test on a write", async () => {
	const reads = startRefusingGateway();
	expect((await fetch(`${reads.url}/api/profile`)).status).toBe(503);
	await reads.close();
	const writes = startRefusingGateway();
	expect((await fetch(`${writes.url}/internal/work`, { method: "POST", body: "{}" })).status).toBe(503);
	await expect(writes.close()).rejects.toThrow("test_engine_wrote_to_gateway: POST /internal/work");
});
