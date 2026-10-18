type Context = {
	readonly ui: { select(title: string, options: string[]): Promise<string | undefined> };
};
type Api = {
	on(event: string, handler: (event: unknown, context: Context) => void): void;
	readonly rpc: {
		handle(name: string, handler: () => unknown): void;
		emit(name: string, data: unknown): void;
	};
};

/** Leave a real extension UI request live after its launching RPC has settled. */
export default function handoffDialog(pi: Api): void {
	let context: Context | undefined;
	pi.on("session_start", (_event, ctx) => { context = ctx; });
	pi.rpc.handle("zgw.contract.launch_handoff_dialog", () => {
		if (!context) throw new Error("handoff_dialog_context_missing");
		void context.ui.select("Handoff permission UI fixture", ["Allow once", "Deny"]).then(
			(value) => pi.rpc.emit("zgw.contract.handoff_dialog_settled", { value }),
			(error: unknown) => pi.rpc.emit("zgw.contract.handoff_dialog_error", { message: error instanceof Error ? error.message : String(error) }),
		);
		return { launched: true };
	});
}
