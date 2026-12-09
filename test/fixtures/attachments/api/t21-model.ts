export {};
type Message = { readonly role: string; readonly content?: unknown };
const text = (message: Message | undefined): string => {
	if (typeof message?.content === "string") return message.content;
	return Array.isArray(message?.content) ? message.content.filter(part => part?.type === "text").map(part => String(part.text)).join("\n") : "";
};
const chunk = (delta: object, finish_reason: string | null) => `data: ${JSON.stringify({ id: "t21", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
const respond = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const MARKER = "T21_SCRIPT ";

/** Scripted provider: the newest prompt names the tool calls, one per step; the real engine runs each and decides the outcome. */
Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = await request.json() as { messages: readonly Message[] };
		const at = body.messages.map((message, index) => message.role === "user" && text(message).includes(MARKER) ? index : -1).reduce((last, index) => Math.max(last, index), -1);
		const prompt = text(body.messages[at]);
		const calls = JSON.parse(prompt.slice(prompt.indexOf(MARKER) + MARKER.length).split("\n")[0] ?? "[]") as { id: string; name: string; args: unknown }[];
		const next = calls[body.messages.slice(at + 1).filter(message => message.role === "tool").length];
		if (!next) return respond(chunk({ role: "assistant", content: "T21_MODEL_DONE" }, null) + chunk({}, "stop"));
		return respond(chunk({ role: "assistant", tool_calls: [{ index: 0, id: next.id, type: "function", function: { name: next.name, arguments: JSON.stringify(next.args) } }] }, null) + chunk({}, "tool_calls"));
	},
});
console.log("t21 fake model listening");
