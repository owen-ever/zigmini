import { expect, test } from "bun:test";
import * as held from "../../host/omo-bridge/agent-aside-tool.ts";
import * as control from "../../host/omo-bridge/agent-control.ts";
import { withAgent } from "../fixtures/agent-control.ts";
import { GUARDS } from "./agent-tool-held.guards.ts";

for (const guard of GUARDS) test(`agent tool held guard: ${guard.name}`, () => guard.run(held));

type ToolsHandler = (data: unknown) => unknown;

test("D1: an agent session without any policy already offers zgw_aside and the permission tools, so a first call can ask", async () => withAgent(control, async (f) => {
	// Given: a started legacy agent session; the Hub has pushed no policy (revision 0).
	for (const name of ["zgw_aside", "zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"]) expect(f.api.tools.has(name)).toBe(true);
	// Then: they are offered before any policy, so the call reaches the authority (a card) instead of the extension refusal.
	expect(f.api.active).toEqual(expect.arrayContaining(["zgw_aside", "zgw_tool_catalog", "zgw_tool_request", "zgw_tool_status"]));
	// A legacy session keeps its web tools behind its web setting.
	expect(f.api.active).not.toContain("webfetch");
	// When: the Hub exposes a policy revision, the offer stays.
	const tools = f.api.rpcHandlers.get("zgw.agent_tool_tools") as unknown as ToolsHandler;
	expect(tools({ revision: 1, names: [] })).toEqual({ revision: 1, applied: true });
	expect(f.api.active).toContain("zgw_aside");
}));
