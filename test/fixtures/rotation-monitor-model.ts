// A deterministic native tool call, followed by a settled turn. No real model or credentials.
const chunk = (delta: unknown, finish: string | null) => `data: ${JSON.stringify({
	id: "rotation-monitor", object: "chat.completion.chunk", created: 0, model: "fake-1",
	choices: [{ index: 0, delta, finish_reason: finish }],
})}\n\n`;
Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT),
	async fetch(request) {
		const body = await request.json() as { messages: { role: string; content?: unknown; tool_call_id?: string }[] };
		const called = body.messages.some((message) => message.role === "tool" && message.tool_call_id === "rotation-watch");
		const user = [...body.messages].reverse().find((message) => message.role === "user");
		const text = typeof user?.content === "string" ? user.content : Array.isArray(user?.content)
			? user.content.filter((part) => part.type === "text").map((part) => String(part.text)).join("\n") : "";
		const path = /ROTATION_MONITOR (\S+)/.exec(text ?? "")?.[1];
		const response = path && !called
			? chunk({ role: "assistant", tool_calls: [{ index: 0, id: "rotation-watch", type: "function",
				function: { name: "eval", arguments: JSON.stringify({ language: "js", summary: "Register isolated rotation watch",
					code: `print(await tool.monitor(${JSON.stringify({ description: "rotation contract watch", path, event: "modify", persistent: true })}));` }) } }] }, "tool_calls")
			: chunk({ role: "assistant", content: "rotation fixture finished" }, "stop");
		return new Response(`${response}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("rotation monitor fake model listening");
