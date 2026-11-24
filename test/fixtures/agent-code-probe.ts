import { dirname, join } from "node:path";
import { realpathSync } from "node:fs";
import { executionHost, installExecutionHost } from "../../host/omo-bridge/agent-execution.ts";
import { describeTool, registrationOf, type EngineToolInfo } from "../../src/agent/tool-catalog.ts";

/**
 * Local acceptance driver. It selects fixed test-owned LSP server packages (no model or tool argument can choose an executable), reports
 * each engine activation of tools as the RPC event t10.tool_activated, so a test waits for a late MCP registration exactly, and reports
 * the registry's tool keys (t10.registry on request, t10.mcp_inventory on every MCP inventory change): the key of each getAllTools row as
 * agent-control derives it (registrationOf with the engine's published dispatch identity, describeTool), so a test grants the real
 * registration digest the owner's card would carry.
 */
export default function probe(pi: {
	readonly rpc: { emit(name: string, data: unknown): void; handle(name: string, handler: () => unknown): void };
	readonly events: { on(name: string, handler: () => void): void };
	getAllTools(): readonly EngineToolInfo[];
	on(event: "tool_activated", handler: (event: { readonly toolNames: readonly string[] }) => void): void;
}) {
	const ts = process.env.T10_TYPESCRIPT_PACKAGE;
	if (!ts) throw new Error("T10_TYPESCRIPT_PACKAGE is required");
	const tls = realpathSync(new URL("../../node_modules/typescript-language-server/lib/cli.mjs", import.meta.url).pathname);
	installExecutionHost({ ...executionHost(), codeTools: {
		lsp: { command: [process.execPath, tls, "--stdio"], initialization: { tsserver: { path: join(ts, "lib/tsserver.js") } },
			readRoots: [dirname(dirname(tls)), ts], executables: [process.execPath] },
	} });
	pi.on("tool_activated", (event) => pi.rpc.emit("t10.tool_activated", { toolNames: [...event.toolNames] }));
	// The engine's dispatch identity lookups (the t10 patch publishes one per loaded dispatch-metadata.js instance).
	const identity = (parameters: unknown) => [...(globalThis as unknown as Record<symbol, ReadonlySet<(parameters: unknown, input: object) => EngineToolInfo["identity"] | undefined> | undefined>)[
		Symbol.for("zgw.toolDispatchIdentity")] ?? []].map((lookup) => lookup(parameters, {})).find((found) => found !== undefined);
	const tools = () => pi.getAllTools().map((tool) => {
		const found = identity(tool.parameters);
		const meta = registrationOf({ name: tool.name, parameters: tool.parameters ?? null, sourceInfo: tool.sourceInfo ?? null, ...(found ? { identity: found } : {}) });
		return { name: tool.name, key: describeTool(meta).key, parameters: tool.parameters ?? null };
	});
	pi.rpc.handle("t10.registry", () => ({ tools: tools() }));
	pi.events.on("senpi.rpc.mcp_inventory.changed", () => pi.rpc.emit("t10.mcp_inventory", { tools: tools() }));
}
