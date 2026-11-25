// Bug 432: the first model (fake-1) is out of its usage limit, so the engine falls back to the next rung of its chain;
// every other model answers. No real model or credentials.
const fallbackChunk = (model: string, delta: unknown, finish: string | null) => `data: ${JSON.stringify({
	id: "thinking-fallback", object: "chat.completion.chunk", created: 0, model,
	choices: [{ index: 0, delta, finish_reason: finish }],
})}\n\n`;
Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT),
	async fetch(request) {
		const body = await request.json() as { model: string };
		if (body.model === "fake-1") {
			return Response.json({ error: { type: "rate_limit_error", message: "You've hit your weekly limit for fake-1 models." } }, { status: 429 });
		}
		const text = `${fallbackChunk(body.model, { role: "assistant", content: "fallback reply" }, null)}${fallbackChunk(body.model, {}, "stop")}data: [DONE]\n\n`;
		return new Response(text, { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("thinking fallback fake model listening");
