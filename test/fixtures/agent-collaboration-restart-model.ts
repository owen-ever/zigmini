export {};

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const OWNER = "Q10_OWNER_START";
const PING = "Q10_OWNER_PING";
const INPUT = "ZGW_COLLABORATION_INPUT ";
type Observation = { actor: "A" | "B"; phase: "owner" | "ping" | "request" | "reply"; key: string; ordinal: number; copies: number; requestId: string | null };
let actors: readonly string[] = [];
const ordinals = new Map<string, number>();
const observations: Observation[] = [];
const waiters: { phase: string; ordinal: number; resolve: () => void }[] = [];
let hold: { phase: string; ordinal: number; released: ReturnType<typeof Promise.withResolvers<void>> } | null = null;
const parts = (content: unknown): string[] => typeof content === "string" ? [content] : Array.isArray(content) ?
	content.flatMap(part => record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []) : [];

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const url = new URL(request.url), path = url.pathname;
		if (path === "/__configure") {
			const input: unknown = await request.json();
			if (!record(input) || !Array.isArray(input.actors) || input.actors.length !== 2 || actors.length) return new Response(null, { status: 400 });
			actors = input.actors.filter((id): id is string => typeof id === "string");
			return Response.json({ configured: true });
		}
		if (path === "/__observations") return Response.json({ observations });
		if (path === "/__wait") {
			// Resolves when the model has received the named phase/ordinal call; the caller bounds the wait.
			const phase = url.searchParams.get("phase") ?? "", ordinal = Number(url.searchParams.get("ordinal"));
			if (!observations.some(o => o.phase === phase && o.ordinal === ordinal)) {
				const seen = Promise.withResolvers<void>();
				waiters.push({ phase, ordinal, resolve: seen.resolve });
				await seen.promise;
			}
			return Response.json({ seen: true });
		}
		if (path === "/__hold") {
			hold = { phase: url.searchParams.get("phase") ?? "", ordinal: Number(url.searchParams.get("ordinal")), released: Promise.withResolvers<void>() };
			return Response.json({ held: true });
		}
		if (path === "/__release") {
			hold?.released.resolve();
			return Response.json({ released: hold !== null });
		}
		if (path.endsWith("/models")) return Response.json({ data: [{ id: "fake-1" }] });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) throw new TypeError("restart_model_input_missing");
		const userParts = body.messages.flatMap(message => record(message) && message.role === "user" ? parts(message.content) : []);
		const text = [...userParts].reverse().find(item => item === OWNER || item === PING || item.startsWith(INPUT));
		if (text === undefined) throw new TypeError("restart_user_missing");
		let actor: Observation["actor"], phase: Observation["phase"], key: string, requestId: string | null = null;
		if (text === OWNER) { actor = "A"; phase = "owner"; key = "owner"; }
		else if (text === PING) { actor = "A"; phase = "ping"; key = `ping-${observations.length}`; }
		else {
			const envelope: unknown = JSON.parse(text.slice(INPUT.length));
			if (!record(envelope) || typeof envelope.activationId !== "string" || typeof envelope.requestId !== "string") throw new TypeError("restart_envelope_invalid");
			const reply = record(envelope.payload) && envelope.payload.direction === "reply";
			actor = reply ? "A" : "B"; phase = reply ? "reply" : "request"; key = envelope.activationId; requestId = envelope.requestId;
		}
		const ordinal = ordinals.get(key) ?? 0;
		ordinals.set(key, ordinal + 1);
		// How many times this exact input reached the native session history: a replay would show it twice.
		const copies = userParts.filter(item => item === text).length;
		observations.push({ actor, phase, key, ordinal, copies, requestId });
		for (const waiter of waiters.splice(0)) {
			if (waiter.phase === phase && waiter.ordinal === ordinal) waiter.resolve();
			else waiters.push(waiter);
		}
		if (hold && hold.phase === phase && hold.ordinal === ordinal) await hold.released.promise;
		let tool: { name: string; arguments: Readonly<Record<string, unknown>> } | undefined;
		if (phase === "owner" && ordinal === 0) tool = { name: "zgw_agent_request", arguments: { agentId: actors[1], kind: "question", text: "Q10 restart question" } };
		else if (phase === "request" && ordinal === 0) tool = { name: "zgw_agent_result", arguments: { requestId, status: "completed", text: "Q10 RESTART RESULT", outputs: [] } };
		const id = `q10-${actor}-${key.slice(0, 8)}-${ordinal}`;
		const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
			id, object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: reason }],
		})}\n\n`;
		const delta = tool ? { role: "assistant", tool_calls: [{ index: 0, id, type: "function",
			function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } }] } : { role: "assistant", content: "IDLE" };
		return new Response(chunk(delta, null) + chunk({}, tool ? "tool_calls" : "stop") + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("restart fake model listening");
