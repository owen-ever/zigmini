export {};

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
let actors: readonly string[] = [];
let question = "";
const ordinals = new Map<string, number>(), held = new Set<number>();
const allHeld = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
const requests: { actor: number; inputRef: string; ordinal: number; toolNames: string[]; previousToolCallId: unknown }[] = [];
function messageText(value: unknown): string {
	if (typeof value === "string") return value;
	if (!Array.isArray(value)) throw new TypeError("chain_message_missing");
	return value.flatMap(part => record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []).join("\n");
}

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__configure") {
			const input: unknown = await request.json();
			if (!record(input) || !Array.isArray(input.actors) || input.actors.length !== 7 ||
				!input.actors.every((id): id is string => typeof id === "string") || typeof input.question !== "string" || actors.length) {
				return new Response(null, { status: 400 });
			}
			actors = input.actors; question = input.question;
			return Response.json({ configured: true });
		}
		if (path === "/__held") { await allHeld.promise; return Response.json({ held: [...held] }); }
		if (path === "/__release") { release.resolve(); return Response.json({ released: true }); }
		if (path === "/__observations") return Response.json({ requests, held: [...held] });
		if (path.endsWith("/models")) return Response.json({ data: [{ id: "fake-1" }] });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages) || !Array.isArray(body.tools)) throw new TypeError("chain_model_input_missing");
		// The engine adds its own notice messages with the user role; route only on the latest owner or collaboration input.
		const parts = (content: unknown): string[] => typeof content === "string" ? [content] : Array.isArray(content) ?
			content.flatMap(part => record(part) && part.type === "text" && typeof part.text === "string" ? [part.text] : []) : [];
		const text = [...body.messages].reverse().flatMap(message => record(message) && message.role === "user" ? parts(message.content).reverse() : [])
			.find(item => item === "Q09_OWNER_START" || item.startsWith("ZGW_COLLABORATION_INPUT "));
		if (text === undefined) throw new TypeError("chain_user_missing");
		let actor: number, inputRef: string;
		if (text === "Q09_OWNER_START") { actor = 0; inputRef = "owner"; }
		else {
			if (!text.startsWith("ZGW_COLLABORATION_INPUT ")) {
				console.error("chain_envelope_missing", JSON.stringify(text.slice(0, 160)));
				throw new TypeError("chain_envelope_missing");
			}
			const input: unknown = JSON.parse(text.slice("ZGW_COLLABORATION_INPUT ".length));
			if (!record(input) || typeof input.requestId !== "string" || !record(input.payload) || !record(input.payload.actor) ||
				typeof input.payload.actor.id !== "string") throw new TypeError("chain_provenance_missing");
			// Script routing follows actual structured sender provenance, not question text/type.
			const sender = actors.indexOf(input.payload.actor.id);
			if (sender < 0 || sender >= actors.length - 1) throw new TypeError("chain_sender_unexpected");
			actor = sender + 1; inputRef = input.requestId;
		}
		const ordinal = ordinals.get(inputRef) ?? 0;
		ordinals.set(inputRef, ordinal + 1);
		const last = body.messages.at(-1);
		requests.push({ actor, inputRef, ordinal, previousToolCallId: record(last) ? last.tool_call_id : null,
			toolNames: body.tools.flatMap(tool => record(tool) && record(tool.function) && typeof tool.function.name === "string" ? [tool.function.name] : []) });
		const count = actor === 5 ? 2 : 1;
		let tool: { name: string; arguments: Readonly<Record<string, unknown>> } | undefined;
		if (ordinal < count) {
			if (actor === 6) tool = { name: "zgw_agent_requests", arguments: { requestId: inputRef } };
			else {
				const target = actors[actor === 5 && ordinal === 0 ? 0 : actor + 1];
				if (!target) throw new TypeError("chain_target_missing");
				tool = { name: "zgw_agent_request", arguments: { agentId: target, kind: "question", text: question } };
			}
		} else if (ordinal === count) {
			held.add(actor);
			if (held.size === actors.length) allHeld.resolve();
			await release.promise;
		} else throw new TypeError("chain_extra_model_execution");
		const id = `q09-${actor}-${ordinal}`;
		const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
			id, object: "chat.completion.chunk", created: 0, model: "fake-1",
			choices: [{ index: 0, delta, finish_reason: reason }],
		})}\n\n`;
		const delta = tool ? { role: "assistant", tool_calls: [{ index: 0, id, type: "function",
			function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } }] } : { role: "assistant", content: "IDLE" };
		return new Response(chunk(delta, null) + chunk({}, tool ? "tool_calls" : "stop") + "data: [DONE]\n\n",
			{ headers: { "content-type": "text/event-stream" } });
	},
});
console.log("chain fake model listening");
