type Model = { readonly provider: string; readonly id: string; readonly contextWindow: number; readonly maxTokens: number };
type Context = {
	readonly model?: Model;
	getContextUsage(): { readonly tokens: number; readonly contextWindow: number } | undefined;
	getCompactionSettings(): { readonly reserveTokens: number; readonly keepRecentTokens: number };
};
type Api = {
	on(name: "session_start", handler: (event: unknown, ctx: Context) => void): void;
	on(name: "before_provider_request", handler: (event: {
		readonly payload: unknown; readonly streamKind?: "main" | "auxiliary"; readonly model?: Model;
	}) => unknown): void;
	readonly rpc: { handle(name: string, handler: () => unknown): void };
};

/** Observe the real request purpose; tool presence is not a purpose classifier. */
export default function compactionProbe(pi: Api): void {
	let context: Context | undefined;
	pi.on("session_start", (_event, ctx) => { context = ctx; });
	pi.on("before_provider_request", (event) => {
		if (event.model?.provider !== "fake") return;
		if (typeof event.payload !== "object" || event.payload === null) throw new TypeError("fixture_payload_not_object");
		return { ...event.payload, zgw_fixture_stream_kind: event.streamKind };
	});
	pi.rpc.handle("zgw.compaction.geometry", () => {
		if (!context) throw new TypeError("fixture_context_unavailable");
		const model = context.model;
		return { model: model ? { provider: model.provider, id: model.id,
			contextWindow: model.contextWindow, maxTokens: model.maxTokens } : null,
			usage: context.getContextUsage(), settings: context.getCompactionSettings() };
	});
}
