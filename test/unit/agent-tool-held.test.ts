import { expect, test } from "bun:test";
import * as held from "../../host/omo-bridge/agent-aside-tool.ts";
import * as control from "../../host/omo-bridge/agent-control.ts";
import { withAgent } from "../fixtures/agent-control.ts";
import { GUARDS } from "./agent-tool-held.guards.ts";

for (const guard of GUARDS) test(`agent tool held guard: ${guard.name}`, () => guard.run(held));

type ToolsHandler = (data: unknown) => unknown;

test("D1: an agent session registers zgw_aside and offers it only once the Hub applied a policy", async () => withAgent(control, async (f) => {
	// Given: a started agent session (legacy until the Hub pushes a policy).
	expect(f.api.tools.has("zgw_aside")).toBe(true);
	expect(f.api.active).not.toContain("zgw_aside");
	// When: the Hub exposes the first policy revision (a managed agent).
	const tools = f.api.rpcHandlers.get("zgw.agent_tool_tools") as unknown as ToolsHandler;
	expect(tools({ revision: 1, names: [] })).toEqual({ revision: 1, applied: true });
	// Then: zgw_aside is offered, so the engine authority holds or allows it instead of the extension refusing it.
	expect(f.api.active).toContain("zgw_aside");
}));
