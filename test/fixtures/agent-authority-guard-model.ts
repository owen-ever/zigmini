import { appendFileSync } from "node:fs";

// Deterministic provider for the agent authority guard bridge contract (improvement 474). "ZGW_AUTHORITY_GUARD <id> <path>"
// asks for one write of "ran <id>" to <path>; after its result the model answers "ZGW_AUTHORITY_GUARD_DONE <id>".

const port = Number(process.env.FAKE_MODEL_PORT ?? 18995);
const logPath = process.env.FAKE_MODEL_LOG;
type Message = { role: string; content?: unknown; tool_call_id?: string };

function text(message: Message | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
function chunk(delta: Record<string, unknown>, finish: string | null): string {
	return `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const say = (value: string) => chunk({ role: "assistant", content: value }, null) + chunk({}, "stop");
const call = (id: string, name: string, args: unknown) => chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function",
	function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls");

function reply(messages: Message[]): string {
	const userText = text([...messages].reverse().find((message) => message.role === "user"));
	const ask = /ZGW_AUTHORITY_GUARD (\S+) (\S+)/.exec(userText);
	if (!ask) return say("ok");
	const callId = `ag_${ask[1]}`;
	if (!messages.some((message) => message.role === "tool" && message.tool_call_id === callId)) {
		return call(callId, "write", { path: ask[2], content: `ran ${ask[1]}\n` });
	}
	return say(`ZGW_AUTHORITY_GUARD_DONE ${ask[1]}`);
}

Bun.serve({
	port, hostname: "127.0.0.1", idleTimeout: 0,
	async fetch(req) {
		if (new URL(req.url).pathname !== "/v1/chat/completions") return new Response("not found", { status: 404 });
		const body = await req.json() as { messages?: Message[] };
		const messages = body.messages ?? [];
		if (logPath) appendFileSync(logPath, `${JSON.stringify({ at: Date.now(), count: messages.length, roles: messages.map((m) => m.role) })}\n`);
		return new Response(reply(messages) + usage + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log(`fake model listening on ${port}`);
