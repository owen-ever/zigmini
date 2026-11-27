// Work card models fake model (work 3b1ff69b). The work session starts one background category child on its first turn;
// the child's first request waits on the gate `child` until the test releases it, so the test sees the child running.
// Every chat request is recorded with the model id the engine sent, so the test can tell which model served the child.
export {};

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

const requests: { kind: string; model: string; tools: string[]; first: string }[] = [];
const child = { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() };

function text(message: Message | undefined): string {
	if (message === undefined) return "";
	return typeof message.content === "string"
		? message.content
		: Array.isArray(message.content) ? message.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
}
function chunk(model: string, delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "wcm", object: "chat.completion.chunk", created: 0, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
function usage(model: string): string {
	return `data: ${JSON.stringify({ id: "wcm", object: "chat.completion.chunk", model, choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
}
const stream = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (model: string, content: string) => stream(`${chunk(model, { role: "assistant", content })}${chunk(model, {}, "stop")}${usage(model)}`);
const tool = (model: string, id: string, name: string, args: unknown) => stream(`${chunk(model, { role: "assistant",
	tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] })}${chunk(model, {}, "tool_calls")}${usage(model)}`);

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__control/entered/child") { await child.entered.promise; return Response.json({ entered: true }); }
		if (path === "/__control/release/child") { child.released.resolve(); return Response.json({ released: true }); }
		if (path === "/__control/requests") return Response.json(requests);
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }, { id: "fake-2" }] });
		const body = (await request.json()) as { readonly model?: string; readonly messages?: Message[]; readonly tools?: { function?: { name?: string } }[]; readonly tool_choice?: string };
		const model = body.model ?? "unknown";
		const messages = body.messages ?? [];
		const first = messages.filter((message) => message.role === "user").map(text).join("\n");
		const results = new Set(messages.filter((message) => message.role === "tool").map((message) => message.tool_call_id));
		const kind = body.tool_choice === "none" || !body.tools?.length ? "plain" : /WCM_SETUP/.test(first) ? "work" : /WCM_CHILD/.test(first) ? "child" : "other";
		requests.push({ kind, model, tools: (body.tools ?? []).map((entry) => entry.function?.name ?? "?"), first: first.slice(0, 200) });
		if (kind === "child") {
			child.entered.resolve();
			await Promise.race([child.released.promise, new Promise((resolve) => request.signal.addEventListener("abort", resolve, { once: true }))]);
			if (request.signal.aborted) return new Response(null, { status: 499 });
			return answer(model, "WCM_CHILD_DONE");
		}
		if (kind === "work" && !results.has("wcm_task")) {
			return tool(model, "wcm_task", "task", { category: "quick", run_in_background: true,
				prompt: "WCM_CHILD", description: "Work card model child", task_summary: "Work card model child" });
		}
		return answer(model, "WCM_READY");
	},
});

console.log("work card child fake model listening");
