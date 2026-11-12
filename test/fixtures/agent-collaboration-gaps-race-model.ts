export {};

// Fake model for test/contract/agent-collaboration-gaps-race.contract.test.ts. Actor 0 is A, actor 1 is B. A model call
// can be held at a named point until the test releases it, so the test, not timing, decides the interleaving.
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const OWNER = ["GAP_Q08_A_START", "GAP_Q08_B_ROOT", "GAP_Q11_START", "GAP_STEER_START", "GAP_STEER_NOW"];
let actors: readonly string[] = [];
let mode = "";
const ordinals = new Map<string, number>(), requestsSeen = new Map<string, number>();
type Gate = ReturnType<typeof Promise.withResolvers<void>>;
const holds = new Map<string, Gate>(), reached = new Map<string, Gate>();
const requests: { actor: number; inputRef: string; ordinal: number; requestId: string | null; direction: string | null; held: string | null }[] = [];
const gate = (map: Map<string, Gate>, name: string) => {
	const existing = map.get(name);
	if (existing) return existing;
	const created = Promise.withResolvers<void>();
	map.set(name, created);
	return created;
};
const parts = (content: unknown): string[] => typeof content === "string" ? [content] : Array.isArray(content) ?
	content.flatMap(part => record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []) : [];

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const url = new URL(request.url), path = url.pathname, name = url.searchParams.get("name") ?? "";
		if (path === "/__configure") {
			const input: unknown = await request.json();
			if (!record(input) || !Array.isArray(input.actors) || input.actors.length !== 2 || typeof input.mode !== "string" || actors.length) return new Response(null, { status: 400 });
			actors = input.actors.filter((id): id is string => typeof id === "string");
			mode = input.mode;
			return Response.json({ configured: true });
		}
		if (path === "/__reached") { await gate(reached, name).promise; return Response.json({ reached: name }); }
		if (path === "/__release") { gate(holds, name).resolve(); return Response.json({ released: name }); }
		if (path === "/__observations") return Response.json({ requests });
		if (path.endsWith("/models")) return Response.json({ data: [{ id: "fake-1" }] });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) throw new TypeError("gaps_model_input_missing");
		// Route on the latest owner marker or collaboration input; engine notices share the user role.
		const text = [...body.messages].reverse().flatMap(message => record(message) && message.role === "user" ? parts(message.content).reverse() : [])
			.find(item => OWNER.includes(item) || item.startsWith("ZGW_COLLABORATION_INPUT "));
		if (text === undefined) throw new TypeError("gaps_user_missing");
		let actor: number, inputRef: string, requestId: string | null = null, direction: string | null = null;
		if (OWNER.includes(text)) {
			actor = text === "GAP_Q08_B_ROOT" || text === "GAP_STEER_NOW" ? 1 : 0;
			inputRef = text;
		} else {
			const envelope: unknown = JSON.parse(text.slice("ZGW_COLLABORATION_INPUT ".length));
			if (!record(envelope) || typeof envelope.requestId !== "string" || typeof envelope.activationId !== "string" || !record(envelope.payload)) throw new TypeError("gaps_envelope_invalid");
			requestId = envelope.requestId;
			direction = envelope.payload.direction === "reply" ? "reply" : "request";
			if (direction === "request") {
				const sender = record(envelope.payload.actor) ? actors.indexOf(String(envelope.payload.actor.id)) : -1;
				if (sender < 0) throw new TypeError("gaps_sender_unknown");
				actor = 1 - sender;
				requestsSeen.set(requestId, actor);
			} else {
				// A reply goes back to the requester: the other actor of the one that received the request.
				const recipient = requestsSeen.get(requestId);
				if (recipient === undefined) throw new TypeError("gaps_reply_unknown");
				actor = 1 - recipient;
			}
			inputRef = envelope.activationId;
		}
		const ordinal = ordinals.get(inputRef) ?? 0;
		ordinals.set(inputRef, ordinal + 1);
		let tool: { name: string; arguments: Readonly<Record<string, unknown>> } | undefined, held: string | null = null;
		const ask = (target: number, question: string) => ({ name: "zgw_agent_request", arguments: { agentId: actors[target], kind: "question", text: question } });
		if (inputRef === "GAP_Q08_A_START" || inputRef === "GAP_Q11_START" || inputRef === "GAP_STEER_START") {
			if (ordinal === 0) tool = ask(1, `${mode} question for B`);
			else if (mode === "q08") held = "a-after-request";
		} else if (inputRef === "GAP_Q08_B_ROOT") {
			if (ordinal === 0) tool = ask(0, "Independent question for A");
		} else if (direction === "request" && requestId) {
			const answer = { name: "zgw_agent_result", arguments: { requestId, status: "completed", text: `${actor === 1 ? "B" : "A"} answer`, outputs: [] } };
			if (mode === "q08" && ordinal === 0) tool = answer;
			else if (mode === "q11" && ordinal === 0) tool = { ...answer, arguments: { ...answer.arguments, text: "late racing result" } };
			else if (mode === "q11" && ordinal === 1) held = "b-after-result";
			else if (mode === "steer" && ordinal === 0) held = "b-running";
		}
		requests.push({ actor, inputRef, ordinal, requestId, direction, held });
		if (held) {
			gate(reached, held).resolve();
			await gate(holds, held).promise;
		}
		const id = `gap-${actor}-${inputRef.slice(0, 8)}-${ordinal}`;
		const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
			id, object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: reason }],
		})}\n\n`;
		const delta = tool ? { role: "assistant", tool_calls: [{ index: 0, id, type: "function",
			function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } }] } : { role: "assistant", content: "IDLE" };
		return new Response(chunk(delta, null) + chunk({}, tool ? "tool_calls" : "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("gaps race fake model listening");
