import { expect, test } from "bun:test";
import { startHarness } from "./harness.ts";

// Bug 63 mutation guard (test/mutation/harness-mcp-isolation.test.ts). An MCP server that registers its tools after
// the session binds makes OMO abort an in-flight compaction, so the harness must start none: no network MCP, no
// local stdio MCP, at any time in a contract run.
test("contract harness OMO loads no MCP server", async () => {
	const h = await startHarness();
	try {
		const opened = await h.omo.command<{ sessionId: string }>("open_session", { kind: "worker", cwd: h.workDir, auto_title: false });
		const surfaces = await h.omo.command<{ mcpServers: { name: string }[] }>("get_loaded_surfaces", { sessionId: opened.sessionId });
		expect(surfaces.mcpServers).toEqual([]);
	} finally {
		await h.stop();
	}
}, 120_000);
