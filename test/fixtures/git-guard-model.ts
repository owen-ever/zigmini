import { appendFileSync } from "node:fs";

// Deterministic provider for the git guard contract test (work 4e1eada5). "ZGW_GIT_GUARD_E2E <id> <repo>" asks for one eval
// cell that runs `git -C <repo> commit -m e2e` through tool.bash (the engine offers bash only inside eval), as a real
// model does; after its result the model answers "ZGW_GIT_GUARD_DONE <id> <kind>". "ZGW_GIT_GUARD_E2E <id> <repo> direct" runs the
// same commit straight from the eval cell (Bun.$ with the engine's environment, no bash tool), the way the engine's own
// memory code runs git: only the session hook sees it (improvement 398).
// The guard's follow-up message to main ("[git guard] ...") is answered with "ZGW_GIT_GUARD_FOLLOWUP".

const port = Number(process.env.FAKE_MODEL_PORT ?? 18994);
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

function reply(messages: Message[]): string {
	const lastUser = [...messages].reverse().find((message) => message.role === "user");
	const userText = text(lastUser);
	if (userText.includes("[git guard]")) return say("ZGW_GIT_GUARD_FOLLOWUP");
	const ask = /ZGW_GIT_GUARD_E2E (\S+) (\S+)( direct)?/.exec(userText);
	if (!ask) return say("ok");
	const callId = `gg_${ask[1]}`;
	const result = messages.find((message) => message.role === "tool" && message.tool_call_id === callId);
	if (!result) {
		const code = ask[3]
			? `const r = await Bun.$\`git -C ${ask[2]} commit -q -m e2e\`.nothrow().quiet(); print("EXIT " + r.exitCode + " " + r.stderr.toString());`
			: `try { const r = await tool.bash({ command: ${JSON.stringify(`git -C ${ask[2]} commit -m e2e`)} }); print("RAN " + JSON.stringify(r)); } catch (e) { print("ERR " + String(e && e.message || e)); }`;
		return chunk({ role: "assistant", tool_calls: [{ index: 0, id: callId, type: "function",
			function: { name: "eval", arguments: JSON.stringify({ language: "js", summary: "git commit", code }) } }] }, null) + chunk({}, "tool_calls");
	}
	const body = text(result);
	const kind = body.includes("GIT_GUARD_BLOCKED") ? "blocked" : body.includes("GIT_GUARD_BYPASS") ? "bypass" : /EXIT [1-9]/.test(body) ? "failed" : "ran";
	return say(`ZGW_GIT_GUARD_DONE ${ask[1]} ${kind}`);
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
