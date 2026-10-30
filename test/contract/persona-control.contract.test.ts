import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, startQuestionGateway, startQuestionRpc, stopQuestionGateway, type GatewayProcess } from "./question-notifications.harness.ts";

test("trusted persona definition endpoint merges sources and rejects unauthenticated and escaping reads", async () => {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-persona-endpoint-")));
	const port = freePort(), lan = freePort();
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	try {
		// Given: isolated definition files, a real gateway and only a fake RPC peer.
		const root = join(home, "personas");
		mkdirSync(join(root, "fixture/knowledge"), { recursive: true });
		writeFileSync(join(root, "fixture/persona.md"), "---\nname: Fixture\ndescription: Endpoint test\ntools: { web: true }\n---\nROLE_FIXTURE");
		writeFileSync(join(root, "defaults.md"), "---\nmemory: { maxBytes: 12 }\n---\nDEFAULTS_FIXTURE");
		gateway = await startQuestionGateway(home, port, lan, rpc.url);
		const request = (options: { port?: number; method?: string; id?: string; auth?: string; origin?: string } = {}) => fetch(
			`http://127.0.0.1:${options.port ?? port}/internal/persona/${options.id ?? "fixture"}`, {
				method: options.method ?? "GET", signal: AbortSignal.timeout(5_000),
				headers: { authorization: options.auth ?? "Bearer question-contract-token", ...(options.origin ? { origin: options.origin } : {}) },
			});
		// When: query the trusted internal endpoint.
		const response = await request();
		const data = await response.json();
		// Then: the endpoint returns merged definition content, not knowledge files.
		expect(response.status).toBe(200);
		expect(data.fields.memory.maxBytes).toBe(12);
		expect(data.fields.tools.web).toBe(true);
		expect(data.body).toBe("DEFAULTS_FIXTURE\n\nROLE_FIXTURE");
		expect(data.defaultsBody).toBe("DEFAULTS_FIXTURE");
		expect(data.sha).toMatch(/^[a-f0-9]{64}$/);
		expect(Object.keys(data).sort()).toEqual(["body", "defaultsBody", "fields", "origins", "sha"]);
		expect((await request({ auth: "" })).status).toBe(401);
		expect((await request({ auth: "Bearer wrong" })).status).toBe(401);
		expect((await request({ origin: "https://fixture.invalid" })).status).toBe(403);
		expect((await request({ port: lan })).status).toBe(404);
		expect((await request({ method: "POST" })).status).toBe(405);
		expect((await request({ id: "%2e%2e%2foutside" })).status).toBe(400);
		expect((await request({ id: "missing" })).status).toBe(404);
		symlinkSync(home, join(root, "escape"));
		writeFileSync(join(home, "persona.md"), "---\nname: Outside\ndescription: Outside\n---\n");
		expect((await request({ id: "escape" })).status).toBe(400);
		writeFileSync(join(root, "fixture/persona.md"), "broken");
		expect((await request()).status).toBe(400);
	} finally {
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(home, { recursive: true, force: true });
	}
}, 30_000);
