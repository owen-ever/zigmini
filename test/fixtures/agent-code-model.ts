import { appendFileSync } from "node:fs";

export {};
// Scripted local provider for test/contract/agent-code-tools.contract.test.ts (no paid or subscription model is called).
// A user turn `T10_CALL {"id","name","args"}` makes exactly that tool call; the turn's tool result is answered `T10_DONE <id>`.
// Every request is logged with the tool names the engine offered it, so a test sees which schemas reached the model.
type Message = { readonly role: string; readonly content?: unknown };
type Body = { readonly messages: readonly Message[]; readonly tools?: readonly { readonly function?: { readonly name?: string } }[] };
const text = (message: Message | undefined): string => {
	if (typeof message?.content === "string") return message.content;
	return Array.isArray(message?.content) ? message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n") : "";
};
const chunk = (delta: object, finish: string | null) =>
	`data: ${JSON.stringify({ id: "t10", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const respond = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const PREFIX = "T10_CALL ";

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = await request.json() as Body;
		const tools = (body.tools ?? []).map((tool) => tool.function?.name ?? "");
		let at = body.messages.length - 1;
		while (at >= 0 && !(body.messages[at]!.role === "user" && text(body.messages[at]).includes(PREFIX))) at--;
		const line = at < 0 ? undefined : text(body.messages[at]).split("\n").find((entry) => entry.includes(PREFIX));
		const call = line === undefined ? undefined : JSON.parse(line.slice(line.indexOf(PREFIX) + PREFIX.length)) as { id: string; name: string; args: unknown };
		const answered = body.messages.slice(at + 1).some((message) => message.role === "tool");
		const kind = call === undefined ? "other" : answered ? "final" : "call";
		if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({ kind, id: call?.id ?? null, tools })}\n`);
		if (kind === "call") return respond(chunk({ role: "assistant", tool_calls: [{ index: 0, id: call!.id, type: "function",
			function: { name: call!.name, arguments: JSON.stringify(call!.args) } }] }, null) + chunk({}, "tool_calls"));
		return respond(chunk({ role: "assistant", content: kind === "final" ? `T10_DONE ${call!.id}` : "OK" }, null) + chunk({}, "stop"));
	},
});
console.log("t10 code fake model listening");
