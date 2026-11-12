export {};
type Step = { readonly id: string; readonly tool?: { readonly name: string; readonly arguments: Readonly<Record<string, unknown>> } };
type State = { readonly step: Step; readonly entered: ReturnType<typeof Promise.withResolvers<unknown>>;
	readonly release: ReturnType<typeof Promise.withResolvers<void>> };
const queue: State[] = [], states = new Map<string, State>();
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__plan") {
			const steps: unknown = await request.json();
			if (!Array.isArray(steps)) return new Response(null, { status: 400 });
			for (const step of steps) {
				if (!record(step) || typeof step.id !== "string" || states.has(step.id)) return new Response(null, { status: 400 });
				if (step.tool !== undefined && (!record(step.tool) || typeof step.tool.name !== "string" || !record(step.tool.arguments))) return new Response(null, { status: 400 });
				const parsed: Step = { id: step.id, ...(record(step.tool) && typeof step.tool.name === "string" && record(step.tool.arguments)
					? { tool: { name: step.tool.name, arguments: step.tool.arguments } } : {}) };
				const state = { step: parsed, entered: Promise.withResolvers<unknown>(), release: Promise.withResolvers<void>() };
				states.set(parsed.id, state); queue.push(state);
			}
			return Response.json({ ready: true });
		}
		const control = path.match(/^\/__(entered|release)\/(.+)$/);
		if (control) {
			const state = states.get(control[2] ?? "");
			if (!state) return new Response(null, { status: 404 });
			if (control[1] === "entered") return Response.json(await state.entered.promise);
			state.release.resolve(); return Response.json({ released: true });
		}
		if (path === "/__close") { for (const state of states.values()) state.release.resolve(); return Response.json({ closed: true }); }
		if (path.endsWith("/models")) return Response.json({ data: [{ id: "fake-1" }] });
		const body: unknown = await request.json();
		if (!record(body) || !Array.isArray(body.messages)) return new Response(null, { status: 400 });
		// Inference is a predetermined request queue. Text does not choose a turn or prove consumption.
		const state = queue.shift();
		if (!state) return Response.json({ error: "script_exhausted" }, { status: 400 });
		const last = body.messages.at(-1);
		state.entered.resolve({ id: state.step.id, previousTool: record(last) && last.role === "tool" ? last.content : null });
		if (!state.step.tool) await state.release.promise;
		const chunk = (delta: object, reason: string | null) => `data: ${JSON.stringify({
			id: state.step.id, object: "chat.completion.chunk", created: 0, model: "fake-1",
			choices: [{ index: 0, delta, finish_reason: reason }],
		})}\n\n`;
		const tool = state.step.tool;
		const delta = tool ? { role: "assistant", tool_calls: [{ index: 0, id: `call-${state.step.id}`,
			type: "function", function: { name: tool.name, arguments: JSON.stringify(tool.arguments) } }] } :
			{ role: "assistant", content: "DONE" };
		return new Response(chunk(delta, null) + chunk({}, tool ? "tool_calls" : "stop") + "data: [DONE]\n\n",
			{ headers: { "content-type": "text/event-stream" } });
	},
});
console.log("admission fake model listening");
