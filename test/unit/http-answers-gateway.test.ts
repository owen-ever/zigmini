import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { call, type Gateway, startGateway } from "./setup-page-route.guards.ts";

// Bug 456 on a real gateway process: a GET that takes longer than the idle limit gets its answer on both listeners.

let gateway: Gateway | undefined;

beforeAll(async () => {
	gateway = await startGateway(join(import.meta.dir, "http-answers-gateway.ts"));
}, 120_000);

afterAll(async () => {
	await gateway?.stop();
}, 60_000);

test.each(["web", "app"] as const)("a slow GET gets its answer on the %s port", async (listener) => {
	const g = gateway!;
	const reply = await call(g, "GET", "/api/manual?lang=en", listener === "web" ? {}
		: { port: g.appPort, headers: { authorization: `Bearer ${g.phone}`, "user-agent": "zigmini-android/setup-route-test" } });
	expect(reply.status).toBe(200);
	expect(reply.headers["content-language"]).toBe("en");
	expect(Number(reply.headers["content-length"])).toBe(Buffer.byteLength(reply.text));
}, 30_000);
