// A real SSE transport with a bounded generation interval. Time is the behavior
// under test here: unit guards separately prove exact arithmetic with a clock.
export {};

const encoder = new TextEncoder();

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function chunk(content: string, finish: string | null, usage = false): string {
	return `data: ${JSON.stringify({
		id: "synthetic-stats-response", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta: { ...(finish === null ? { role: "assistant", content } : {}) }, finish_reason: finish }],
		...(usage ? { usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130, prompt_tokens_details: { cached_tokens: 40 } } } : {}),
	})}\n\n`;
}

Bun.serve({
	port: Number(process.env.FAKE_MODEL_PORT),
	hostname: "127.0.0.1",
	idleTimeout: 0,
	async fetch(request) {
		const url = new URL(request.url);
		if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		if (url.pathname !== "/v1/chat/completions") return new Response("not found", { status: 404 });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) return new Response("invalid request", { status: 400 });
		const latestUser = body.messages.slice().reverse().find((message: unknown) => record(message) && message.role === "user");
		const text = JSON.stringify(latestUser);
		const short = text.includes("STATS_TINY");
		const noUsage = text.includes("STATS_NO_USAGE");
		let timer: ReturnType<typeof setTimeout> | undefined;
		const stream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(encoder.encode(chunk("Synthetic measured ", null)));
				const finish = () => {
					controller.enqueue(encoder.encode(chunk("response.", null) + chunk("", "stop", !noUsage) + "data: [DONE]\n\n"));
					controller.close();
				};
				if (short) finish();
				else timer = setTimeout(finish, 650);
			},
			cancel() {
				if (timer !== undefined) clearTimeout(timer);
			},
		});
		return new Response(stream, { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("fake model listening: turn-stats openai-completions");
