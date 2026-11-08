export {};
type Step = { readonly name: string; readonly arguments: Readonly<Record<string, unknown>> };
let steps: readonly Step[] = [];
let index = 0;
let finished = Promise.withResolvers<readonly unknown[]>();
let release = Promise.withResolvers<void>();
const parked = new Map<string, ReturnType<typeof Promise.withResolvers<void>>>();
const results: unknown[] = [];
function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path.startsWith("/__park/")) { parked.set(path.slice(8), release); return Response.json({ parked: true }); }
		if (path.startsWith("/__unpark/")) { parked.get(path.slice(10))?.resolve(); return Response.json({ released: true }); }
		if (path === "/__release-all") { release.resolve(); for (const hold of parked.values()) hold.resolve(); return Response.json({ released: true }); }
		if (path === "/__plan") {
			const value: unknown = await request.json();
			if (!Array.isArray(value) || !value.every((s): s is Step => record(s) && typeof s.name === "string" && record(s.arguments))) {
				return new Response(null, { status: 400 });
			}
			steps = value; index = 0; results.length = 0;
			finished = Promise.withResolvers(); release = Promise.withResolvers();
			return Response.json({ ready: true });
		}
		if (path === "/__finished") return Response.json(await finished.promise);
		if (path === "/__release") { release.resolve(); return Response.json({ released: true }); }
		if (path.endsWith("/models")) return Response.json({ data: [{ id: "fake-1" }] });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) return new Response(null, { status: 400 });
		const last = body.messages.at(-1);
		if (record(last) && last.role === "tool") results.push(last.content);
		const step = steps[index++];
		if (!step) { finished.resolve([...results]); await release.promise; }
		let args = step?.arguments;
		if (step && JSON.stringify(args).includes("$staged")) {
			const staged = results.flatMap(value => {
				if (typeof value !== "string") return [];
				const parsed: unknown = JSON.parse(value);
				return record(parsed) && typeof parsed.artifactId === "string" ? [parsed.artifactId] : [];
			}).at(-1);
			if (!staged) throw new TypeError("scripted_stage_receipt_missing");
			args = JSON.parse(JSON.stringify(args).replaceAll('"$staged"', JSON.stringify(staged)));
		}
		const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
			id: "collaboration-api", object: "chat.completion.chunk", created: 0, model: "fake-1",
			choices: [{ index: 0, delta, finish_reason: reason }],
		})}\n\n`;
		const delta = step ? { role: "assistant", tool_calls: [{ index: 0, id: `call-api-${index}`,
			type: "function", function: { name: step.name, arguments: JSON.stringify(args) } }] } :
			{ role: "assistant", content: "DONE" };
		return new Response(chunk(delta, null) + chunk({}, step ? "tool_calls" : "stop") + "data: [DONE]\n\n",
			{ headers: { "content-type": "text/event-stream" } });
	},
});
console.log("collaboration API fake model listening");
