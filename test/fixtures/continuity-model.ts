import { appendFileSync } from "node:fs";

const gates = new Map<string, {
	entered: ReturnType<typeof Promise.withResolvers<void>>;
	released: ReturnType<typeof Promise.withResolvers<void>>;
	count: number;
}>();
let summaryMode = "normal";
let summaryFailures = 0;
type Message = { role: string; content?: unknown; tool_call_id?: string };
function text(message: Message): string {
	return typeof message.content === "string" ? message.content : Array.isArray(message.content)
		? message.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
}
function stream(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "continuity", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
function answer(content: string): Response {
	return new Response(stream({ role: "assistant", content }) + stream({}, "stop") + usage + "data: [DONE]\n\n",
		{ headers: { "content-type": "text/event-stream" } });
}
function tool(id: string, name: string, args: unknown): Response {
	return new Response(stream({ role: "assistant", tool_calls: [{
		index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) },
	}] }) + stream({}, "tool_calls") + usage + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
}
const usage = `data: ${JSON.stringify({ id: "continuity", object: "chat.completion.chunk", model: "fake-1", choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		const control = /^\/__control\/(hold|entered|release)\/([\w-]+)$/.exec(path);
		if (control) {
			const [, operation, id] = control;
			if (!id) return new Response("missing gate", { status: 400 });
			if (operation === "hold") {
				gates.set(id, { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>(), count: 0 });
				return Response.json({ held: id });
			}
			const gate = gates.get(id);
			if (!gate) return new Response("unknown gate", { status: 404 });
			if (operation === "entered") await gate.entered.promise;
			if (operation === "release") gate.released.resolve();
			return Response.json({ id, operation, count: gate.count });
		}
		if (path.startsWith("/__summary/")) {
			summaryMode = path.slice("/__summary/".length);
			return Response.json({ summaryMode });
		}
		if (path === "/__state") return Response.json({ summaryMode, summaryFailures });
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = await request.json() as { messages?: Message[]; tools?: unknown[] };
		const messages = body.messages ?? [];
		if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG,
			`${JSON.stringify({ at: Date.now(), messages: messages.length, tools: body.tools?.length ?? 0, summaryMode })}\n`);
		// Armed only after the parent is paused and the child's existing request
		// is held. The next provider request is the subscribed compaction action.
		if (summaryMode === "fail") {
			summaryFailures++;
			return Response.json({ error: { message: "fixture summary provider rejected", type: "invalid_request_error" } }, { status: 400 });
		}
		if (summaryMode === "hold") {
			const gate = gates.get("summary");
			if (!gate) return new Response("summary gate missing", { status: 500 });
			gate.count++;
			gate.entered.resolve();
			await gate.released.promise;
		}
		if (!body.tools?.length) return answer("Fixture work is unfinished. Preserve the native todo and child; await explicit input.");
		const latest = [...messages].reverse().find((message) => message.role === "user" &&
			/CONTINUITY_(?:SETUP|CHILD|CONTINUE|EXPLICIT_RETRY)/.test(text(message)));
		const current = latest ? text(latest) : "";
		const child = /CONTINUITY_CHILD ([\w-]+)/.exec(current);
		if (child?.[1]) {
			const gate = gates.get(child[1]);
			if (!gate) return new Response("child gate missing", { status: 500 });
			gate.count++;
			gate.entered.resolve();
			await gate.released.promise;
			return answer(`CONTINUITY_CHILD_DONE ${child[1]}`);
		}
		const setup = /CONTINUITY_SETUP ([\w-]+)/.exec(current);
		if (setup?.[1]) {
			const results = new Set(messages.filter((message) => message.role === "tool").map((message) => message.tool_call_id));
			if (!results.has("continuity_todo")) return tool("continuity_todo", "todo", { op: "init", items: ["Preserve the fixture child until release"] });
			if (!results.has("continuity_goal")) return tool("continuity_goal", "create_goal", { objective: "Keep the fixture child alive until explicit release." });
			if (!results.has("continuity_child")) return tool("continuity_child", "task", {
				subagent_type: "explore", model: "fake/fake-1", run_in_background: true,
				prompt: `CONTINUITY_CHILD ${setup[1]}`, description: "Fixture child preservation",
				task_summary: "Exercise isolated native child preservation",
			});
		}
		return answer("CONTINUITY_PARENT_READY");
	},
});
console.log("fake model listening");
