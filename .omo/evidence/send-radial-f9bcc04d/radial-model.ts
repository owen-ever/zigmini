// Work f9bcc04d: the fake model behind radial-film.ts. It answers one invented line. While the gate is held (POST /__control/hold) an answer begins
// and stays open until POST /__control/release, so the app shows an answer that is being written.
export {};

type Message = { readonly role: string };
let gate: ReturnType<typeof Promise.withResolvers<void>> | null = null;
const chunk = (delta: unknown, finish: string | null = null) => `data: ${JSON.stringify({ id: "rs", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const usage = `data: ${JSON.stringify({ id: "rs", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__control/hold") { gate = Promise.withResolvers<void>(); return Response.json({ held: true }); }
		if (path === "/__control/release") { gate?.resolve(); gate = null; return Response.json({ held: false }); }
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { readonly messages?: Message[]; readonly tools?: unknown[] };
		const held = body.tools?.length ? gate?.promise : undefined;
		const encoder = new TextEncoder();
		return new Response(new ReadableStream({
			async start(out) {
				out.enqueue(encoder.encode(chunk({ role: "assistant", content: body.tools?.length ? "알겠습니다. 정리해서 " : "<summary>정리</summary>" })));
				await held;
				if (body.tools?.length) out.enqueue(encoder.encode(chunk({ content: "다시 알려 드리겠습니다." })));
				out.enqueue(encoder.encode(`${chunk({}, "stop")}${usage}data: [DONE]\n\n`));
				out.close();
			},
		}), { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("radial fake model listening");
