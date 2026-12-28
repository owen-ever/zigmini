// Bugs 845 to 849, live scenario only: one tool that opens a select with its own timeout from the session that calls it, as
// the engine does for a question it had to turn into a select. Never production configuration.

type AskApi = {
	registerTool(tool: {
		name: string; label: string; description: string;
		parameters: Record<string, unknown>;
		execute(toolCallId: string, params: { title: string; options: string[]; timeoutMs: number }, signal: unknown, onUpdate: unknown,
			ctx: { ui: { select(title: string, options: string[], opts?: { timeout?: number }): Promise<string | undefined> } }): Promise<unknown>;
	}): void;
};

export default function (pi: AskApi): void {
	pi.registerTool({
		name: "qc_ask",
		label: "Ask",
		description: "Ask the user to pick one option and wait for the answer until the timeout.",
		parameters: {
			type: "object",
			properties: { title: { type: "string" }, options: { type: "array", items: { type: "string" } }, timeoutMs: { type: "integer" } },
			required: ["title", "options", "timeoutMs"], additionalProperties: false,
		},
		async execute(_id, params, _signal, _update, ctx) {
			const answer = await ctx.ui.select(params.title, params.options, { timeout: params.timeoutMs });
			return { content: [{ type: "text", text: answer === undefined ? "NO_ANSWER" : "ANSWER " + answer }], details: {} };
		},
	});
}
