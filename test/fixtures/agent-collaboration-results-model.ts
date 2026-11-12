export {};

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
let actors: readonly string[] = [];
const ordinals = new Map<string, number>();
const requests: { actor: number; inputRef: string; ordinal: number; envelope: unknown }[] = [];
const parts = (content: unknown): string[] => typeof content === "string" ? [content] : Array.isArray(content) ?
	content.flatMap(part => record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []) : [];

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__configure") {
			const input: unknown = await request.json();
			if (!record(input) || !Array.isArray(input.actors) || input.actors.length !== 2 || actors.length) return new Response(null, { status: 400 });
			actors = input.actors.filter((id): id is string => typeof id === "string");
			return Response.json({ configured: true });
		}
		if (path === "/__observations") return Response.json({ requests });
		if (path.endsWith("/models")) return Response.json({ data: [{ id: "fake-1" }] });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) throw new TypeError("results_model_input_missing");
		// Route on the latest owner or collaboration input part; engine notices share the user message.
		const text = [...body.messages].reverse().flatMap(message => record(message) && message.role === "user" ? parts(message.content).reverse() : [])
			.find(item => item === "Q08_OWNER_START" || item.startsWith("ZGW_COLLABORATION_INPUT "));
		if (text === undefined) throw new TypeError("results_user_missing");
		let actor: number, inputRef: string, envelope: unknown = null;
		if (text === "Q08_OWNER_START") { actor = 0; inputRef = "owner"; }
		else {
			envelope = JSON.parse(text.slice("ZGW_COLLABORATION_INPUT ".length));
			if (!record(envelope) || typeof envelope.requestId !== "string" || typeof envelope.activationId !== "string") throw new TypeError("results_envelope_invalid");
			const reply = record(envelope.payload) && envelope.payload.direction === "reply";
			actor = reply ? 0 : 1; inputRef = `${envelope.activationId}`;
		}
		const ordinal = ordinals.get(inputRef) ?? 0;
		ordinals.set(inputRef, ordinal + 1);
		requests.push({ actor, inputRef, ordinal, envelope });
		let tool: { name: string; arguments: Readonly<Record<string, unknown>> } | undefined;
		if (inputRef === "owner" && ordinal === 0) tool = { name: "zgw_agent_request", arguments: { agentId: actors[1], kind: "question", text: "Prepare the report." } };
		else if (actor === 1 && ordinal === 0) tool = { name: "write", arguments: { path: "outputs/report.md", content: "Q08 REPORT BODY\n" } };
		else if (actor === 1 && ordinal === 1 && record(envelope)) {
			tool = { name: "zgw_agent_result", arguments: { requestId: envelope.requestId, status: "completed", text: "The report is ready.", outputs: ["outputs/report.md"] } };
		}
		const id = `q08-${actor}-${inputRef.slice(0, 8)}-${ordinal}`;
		const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
			id, object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: reason }],
		})}\n\n`;
		const delta = tool ? { role: "assistant", tool_calls: [{ index: 0, id, type: "function",
			function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } }] } : { role: "assistant", content: "IDLE" };
		return new Response(chunk(delta, null) + chunk({}, tool ? "tool_calls" : "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("results fake model listening");
