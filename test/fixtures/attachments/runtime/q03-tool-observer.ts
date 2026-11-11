interface ToolObserver {
	getActiveTools(): string[];
	getAllTools(): { readonly name: string }[];
	rpc: { handle(name: string, callback: () => unknown): void };
}

export default function q03ToolObserver(pi: ToolObserver): void {
	pi.rpc.handle("q03.tools", () => ({
		active: pi.getActiveTools(),
		registered: pi.getAllTools().map((tool) => tool.name),
	}));
}
