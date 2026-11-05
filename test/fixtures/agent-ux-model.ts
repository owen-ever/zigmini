/** HTTP provider double. Tool results must come from the real isolated engine, never from this model. */
export {};
const requests: unknown[] = [];
const summary = "# Summary\n\nAlpha: 11\nBeta: 22\nGamma: 33\n";
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "agent-ux", object: "chat.completion.chunk", created: 0,
		model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
function answer(delta: unknown, finish: string): Response {
	return new Response(chunk(delta) + chunk({}, finish) + `data: ${JSON.stringify({
		id: "agent-ux", object: "chat.completion.chunk", choices: [],
		usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
	})}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
}
function call(id: string, name: string, args: unknown): Response {
	return answer({ role: "assistant", tool_calls: [{ index: 0, id, type: "function",
		function: { name, arguments: JSON.stringify(args) } }] }, "tool_calls");
}
const server = Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__requests") return Response.json(requests);
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body: { messages: { role: string; content?: unknown; tool_call_id?: string }[] } = await request.json();
		requests.push(body);
		const system = body.messages.filter(row => row.role === "system" || row.role === "developer").map(row => typeof row.content === "string"
			? row.content : JSON.stringify(row.content)).join("\n");
		const block = /<agent-files>([\s\S]*?)<\/agent-files>/.exec(system)?.[1];
		const first = block && /- (source\/[^\n(]+?) \(/.exec(block)?.[1];
		if (!first) return answer({ role: "assistant", content: "QA_NO_FILES" }, "stop");
		const results = body.messages.filter(row => row.role === "tool");
		if (!results.some(row => row.tool_call_id === "ux-read")) return call("ux-read", "read", { path: first });
		if (!results.some(row => row.tool_call_id === "ux-write")) return call("ux-write", "write", { path: "outputs/summary.md", content: summary });
		return answer({ role: "assistant", content: "QA_SUMMARY_DONE: 올린 자료를 정리했습니다." }, "stop");
	},
});
console.log(`fake model listening ${server.port}`);
