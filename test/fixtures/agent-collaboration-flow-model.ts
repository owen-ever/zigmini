export {};

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
let actors: readonly string[] = [];
const ordinals = new Map<string, number>();
const requests: { actor: number; phase: string; ordinal: number; payloadText: string | null }[] = [];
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
		if (!record(body) || !Array.isArray(body.messages)) throw new TypeError("flow_model_input_missing");
		// Engine notices share the user message; route only on the latest owner or collaboration input part.
		const text = [...body.messages].reverse().flatMap(message => record(message) && message.role === "user" ? parts(message.content).reverse() : [])
			.find(item => item === "Q06_OWNER_START" || item.startsWith("ZGW_COLLABORATION_INPUT "));
		if (text === undefined) throw new TypeError("flow_user_missing");
		let actor: number, phase: string, key: string, payloadText: string | null = null, requestId: string | null = null;
		if (text === "Q06_OWNER_START") { actor = 0; phase = "owner"; key = "owner"; }
		else {
			const envelope: unknown = JSON.parse(text.slice("ZGW_COLLABORATION_INPUT ".length));
			if (!record(envelope) || typeof envelope.activationId !== "string" || typeof envelope.requestId !== "string") throw new TypeError("flow_envelope_invalid");
			const payload = record(envelope.payload) ? envelope.payload : {};
			payloadText = typeof payload.text === "string" ? payload.text : null;
			requestId = envelope.requestId; key = envelope.activationId;
			if (payload.direction === "reply") { actor = 0; phase = "reply"; }
			else if (payloadText?.startsWith("ZGW_DECISION_COMMAND ")) { actor = 1; phase = "answer"; }
			else { actor = 1; phase = "request"; }
		}
		const ordinal = ordinals.get(key) ?? 0;
		ordinals.set(key, ordinal + 1);
		requests.push({ actor, phase, ordinal, payloadText });
		let tool: { name: string; arguments: Readonly<Record<string, unknown>> } | undefined;
		if (phase === "owner" && ordinal === 0) tool = { name: "zgw_agent_request", arguments: { agentId: actors[1], kind: "question", text: "Which detail does the owner want?" } };
		else if (phase === "request" && ordinal === 0) tool = { name: "ask_user_question", arguments: { waitForAnswer: true,
			questions: [{ header: "Detail", question: "Which detail?", multiSelect: false, options: [{ label: "Short" }, { label: "Long" }] }] } };
		else if (phase === "answer" && ordinal === 0) {
			const selected = payloadText?.includes("Short") ? "Short" : "Unknown";
			tool = { name: "write", arguments: { path: "outputs/answer.md", content: `Q06 OWNER CHOSE ${selected}\n` } };
		} else if (phase === "answer" && ordinal === 1) tool = { name: "zgw_agent_result", arguments: { requestId, status: "completed", text: "The owner chose.", outputs: ["outputs/answer.md"] } };
		const id = `q06-${actor}-${key.slice(0, 8)}-${ordinal}`;
		const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
			id, object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: reason }],
		})}\n\n`;
		const delta = tool ? { role: "assistant", tool_calls: [{ index: 0, id, type: "function",
			function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } }] } : { role: "assistant", content: "IDLE" };
		return new Response(chunk(delta, null) + chunk({}, tool ? "tool_calls" : "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("flow fake model listening");
