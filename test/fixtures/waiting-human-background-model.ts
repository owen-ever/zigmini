// Bug 475 fake model. A user message `BUG475 <mode> <pid file>` runs one scripted turn:
//   1. ask_user_question (mode `answered`: waits for the answer; mode `open`: does not wait, so the question stays open),
//   2. eval that starts a terminal monitor (tool.monitor, as in the incident): its command writes its pid to <pid file> and
//      sleeps, so the monitor stays live and the test can end it,
//   3. a final text that is not a question.
// The engine then ends the run in waiting_human (the run called ask_user_question) while the background job is live.
export {};

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

function text(message: Message): string {
	return typeof message.content === "string"
		? message.content
		: Array.isArray(message.content) ? message.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
}
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "bug475", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "bug475", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const sse = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (content: string) => sse(chunk({ role: "assistant", content }) + chunk({}, "stop"));
const tool = (id: string, name: string, args: unknown) =>
	sse(chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }) + chunk({}, "tool_calls"));

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { messages?: Message[]; tools?: { function?: { name?: string } }[] };
		const messages = body.messages ?? [];
		const offered = (body.tools ?? []).map((t) => t.function?.name);
		if (offered.length === 0) return answer("<summary>Bug 475 fixture.</summary>");
		const latest = [...messages].reverse().find((m) => m.role === "user" && text(m).includes("BUG475 "));
		const script = latest ? /BUG475 (answered|open) (\S+)/.exec(text(latest)) : null;
		if (!script) return answer("BUG475_NO_SCRIPT");
		const [, mode, pidFile] = script;
		const done = new Set(messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id));
		if (!done.has("bug475_ask")) {
			return tool("bug475_ask", "ask_user_question", {
				waitForAnswer: mode === "answered",
				questions: [{ header: "Mode", question: "Which mode?", multiSelect: false, options: [{ label: "A" }, { label: "B" }] }],
			});
		}
		if (!done.has("bug475_job")) {
			if (!offered.includes("eval")) return answer(`BUG475_NO_EVAL ${offered.join(",")}`);
			const command = `echo $$ > '${pidFile}'; exec sleep 600`;
			return tool("bug475_job", "eval", { language: "js", summary: "Start the bug 475 job monitor",
				code: `return await tool.monitor(${JSON.stringify({ description: "bug 475 job", command, filter: "^BUG475_NEVER$" })});` });
		}
		return answer("BUG475_WATCHING the background job.");
	},
});

console.log("bug 475 fake model listening");
