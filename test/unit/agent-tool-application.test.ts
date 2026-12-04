import { expect, test } from "bun:test";
import * as bridge from "../../host/omo-bridge/agent-tool-permissions.ts";
import * as decisions from "../../src/decisions.ts";
import * as delivery from "../../src/agent/tool-delivery.ts";
import * as tools from "../../src/agent/tool-permissions.ts";
import * as store from "../../src/store.ts";
import { AgentToolInternalApi } from "../../src/hub.ts";
import { GUARDS } from "./agent-tool-application.guards.ts";

const modules = { store, decisions, tools, delivery };
for (const guard of GUARDS) test(`agent tool application guard: ${guard.name}`, () => guard.run(modules));

test("QA-T25-A: no internal route writes a one-step policy ACK for a managed agent session", async () => {
	expect(Object.values(bridge.AGENT_TOOL_ROUTES)).not.toContain("/internal/agent-tools/policy-ack");
	expect(AgentToolInternalApi.route("/internal/agent-tools/policy-ack")).toBe(false);
	const token = "t".repeat(32);
	const api = new AgentToolInternalApi({ store: null as never, resolver: () => null, omoToken: token, changed: () => {}, policy: delivery.enginePolicy });
	const response = await api.handle(new Request("http://127.0.0.1:8700/internal/agent-tools/policy-ack", {
		method: "POST", body: JSON.stringify({ revision: 1 }), headers: { authorization: `Bearer ${token}` } }), true);
	expect([response.status, await response.json()]).toEqual([404, { error: "not_found" }]);
});
