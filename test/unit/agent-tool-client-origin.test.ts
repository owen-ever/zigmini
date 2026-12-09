import { describe, expect, test } from "bun:test";
import * as decisions from "../../src/decisions.ts";
import * as store from "../../src/store.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import { GUARDS, session } from "./agent-tool-client-origin.guards.ts";
import { withWorld } from "./agent-tool-permissions.guards.ts";

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ tools }));

describe("294 D8: the web editor list GET without an Origin header", () => {
	test("the owner list route answers a browser-shaped same-origin GET (no Origin, Sec-Fetch-Site same-origin)", () => withWorld({ store, decisions, tools }, async (t) => {
		const { clients, signals } = await session({ tools });
		const handle = (headers: Record<string, string>) => tools.agentToolHttp(
			new Request("http://127.0.0.1:8700/api/agents/agent-a/tool-permissions", { method: "GET", headers }),
			{ trusted: true, device: null }, { ledger: t.store.toolPermissions, clients, changed: () => t.service.refresh() });
		const ok = await handle({ ...signals, "sec-fetch-site": "same-origin" });
		expect(ok.status).toBe(200);
		expect(Object.keys(await ok.json() as object).sort()).toEqual(["baseline", "items", "mode", "nextCursor", "pending", "policy"]);
		const crossSite = await handle({ ...signals, "sec-fetch-site": "cross-site" });
		expect([crossSite.status, (await crossSite.json() as { error: string }).error]).toEqual([403, "forbidden_origin"]);
	}));

	test("a mutating owner route without Origin stays refused before any ledger change", () => withWorld({ store, decisions, tools }, async (t) => {
		const { clients, signals } = await session({ tools });
		const before = t.store.toolPermissions.list("agent-a", null).policy;
		const response = await tools.agentToolHttp(
			new Request("http://127.0.0.1:8700/api/agents/agent-a/tool-permissions/revoke-all", {
				method: "POST", headers: { ...signals, "sec-fetch-site": "same-origin" },
				body: JSON.stringify({ operationId: crypto.randomUUID(), expectedPolicyRevision: 0 }),
			}),
			{ trusted: true, device: null }, { ledger: t.store.toolPermissions, clients, changed: () => t.service.refresh() });
		expect([response.status, (await response.json() as { error: string }).error]).toEqual([403, "forbidden_origin"]);
		expect(t.store.toolPermissions.list("agent-a", null).policy).toEqual(before);
	}));
});
