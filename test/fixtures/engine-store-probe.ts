type Tool = { readonly content?: unknown };
type Api = {
	executeTool(name: string, args: unknown, options: { readonly activateInactiveTool: boolean }): Promise<Tool | undefined>;
	readonly rpc: { handle(name: string, handler: (data: { readonly name: string; readonly args: unknown }) => Promise<unknown>): void };
};

/** Runs the engine's own registered thread tool in the session that gets the request, and answers with the text the tool returned. */
export default function engineStoreProbe(pi: Api): void {
	pi.rpc.handle("zgw.store.tool", async ({ name, args }) => {
		const result = await pi.executeTool(name, args, { activateInactiveTool: true });
		const part = Array.isArray(result?.content) ? result.content[0] as { readonly text?: unknown } | undefined : undefined;
		return { text: typeof part?.text === "string" ? part.text : null };
	});
}
