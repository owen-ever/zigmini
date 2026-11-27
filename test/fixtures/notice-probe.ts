// Bug 442 test-only extension: one tool that makes the real engine send a UI notice (ctx.ui.notify) from the session that
// calls it, the same RPC frame the engine's terminal extension sends for a background command's age. Never production
// configuration.

type NoticeApi = {
	registerTool(tool: {
		name: string; label: string; description: string;
		parameters: Record<string, unknown>;
		execute(toolCallId: string, params: { message: string; level?: string }, signal: unknown, onUpdate: unknown,
			ctx: { ui: { notify(message: string, type?: string): void } }): Promise<unknown>;
	}): void;
};

export default function (pi: NoticeApi): void {
	pi.registerTool({
		name: "zgw_notice_probe",
		label: "Notice probe",
		description: "Send one UI notice with the given text.",
		parameters: {
			type: "object",
			properties: { message: { type: "string" }, level: { type: "string", enum: ["info", "warning", "error"] } },
			required: ["message"], additionalProperties: false,
		},
		async execute(_id, params, _signal, _update, ctx) {
			ctx.ui.notify(params.message, params.level ?? "info");
			return { content: [{ type: "text", text: `NOTIFIED ${params.message}` }], details: {} };
		},
	});
}
