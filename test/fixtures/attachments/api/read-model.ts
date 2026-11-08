export {};
type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };
const text = (message: Message | undefined): string => {
	if (typeof message?.content === "string") return message.content;
	return Array.isArray(message?.content) ? message.content.filter(part => part?.type === "text").map(part => String(part.text)).join("\n") : "";
};
const chunk = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({ id: "attachment-read", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
const respond = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const call = (id: string, name: string, args: unknown) => respond(chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls"));

/** Scripted provider: the real engine runs each call and decides the outcome. */
Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = await request.json() as { messages: readonly Message[] };
		const user = body.messages.filter(message => message.role === "user").map(text).join("\n");
		const [, own = "", foreign = "", outside = ""] = /OWN=(\S+) FOREIGN=(\S+) OUTSIDE=(\S+)/.exec(user) ?? [];
		const results = body.messages.filter(message => message.role === "tool").length;
		if (results === 0) return call("own-read", "zgw_attachment_read", { attachmentId: own, view: "text" });
		if (results === 1) return call("foreign-read", "zgw_attachment_read", { attachmentId: foreign, view: "text" });
		if (results === 2) return call("outside-read", "read", { path: outside });
		return respond(chunk({ role: "assistant", content: "READ_MODEL_DONE" }, null) + chunk({}, "stop"));
	},
});
console.log("attachment read fake model listening");
