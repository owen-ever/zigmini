interface Q03ToolEvent { readonly toolName: string }
interface Q03ToolGuardApi {
	on(event: "tool_call", handler: (event: Q03ToolEvent) => { block: true; reason: string } | undefined): void;
	rpc: { handle(name: string, handler: () => unknown): void };
}

export default function q03ToolGuard(pi: Q03ToolGuardApi): void {
	pi.rpc.handle("q03.tool-guard", () => ({ allowed: "zgw_attachment_read" }));
	pi.on("tool_call", (event) => event.toolName === "zgw_attachment_read"
		? undefined
		: { block: true, reason: "q03_tool_restricted" });
}
