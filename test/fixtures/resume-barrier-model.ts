// Bug 459 fake model (taken from the bug 448 reproduction, work 05933237). The parent starts one background category child.
// The child reads a file three times; the third answer carries the `usage` tokens set by the test, and its next call waits
// on the gate `child`, so the parent's Stop aborts that call and the usage stays the session's last. A summary request
// waits on the gate `summary`, so a compaction the child starts stays running until the test releases it or a Stop aborts it.
export {};

type Gate = {
	readonly entered: ReturnType<typeof Promise.withResolvers<void>>;
	readonly released: ReturnType<typeof Promise.withResolvers<void>>;
	readonly aborted: ReturnType<typeof Promise.withResolvers<void>>;
	count: number;
};
type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

const gates = new Map<string, Gate>();
let usageTokens = 10;
const requests: string[] = [];

function text(message: Message): string {
	return typeof message.content === "string"
		? message.content
		: Array.isArray(message.content) ? message.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
}
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "resume459", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
function usage(prompt: number): string {
	return `data: ${JSON.stringify({ id: "resume459", object: "chat.completion.chunk", model: "fake-1", choices: [],
		usage: { prompt_tokens: prompt, completion_tokens: 5, total_tokens: prompt + 5 } })}\n\n`;
}
const stream = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (content: string, prompt = 10) => stream(`${chunk({ role: "assistant", content })}${chunk({}, "stop")}${usage(prompt)}`);
const toolBody = (id: string, name: string, args: unknown, prompt: number) => `${chunk({ role: "assistant",
	tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] })}${chunk({}, "tool_calls")}${usage(prompt)}data: [DONE]\n\n`;
const tool = (id: string, name: string, args: unknown, prompt = 10) => stream(toolBody(id, name, args, prompt).slice(0, -"data: [DONE]\n\n".length));
/** A tool-call answer that enters the gate `id` when the client has read all of it. */
function readTool(id: string, name: string, args: unknown, prompt: number, gateId: string): Response {
	const body = new TextEncoder().encode(toolBody(id, name, args, prompt));
	return new Response(new ReadableStream({
		start(controller) { controller.enqueue(body); },
		pull(controller) { controller.close(); gates.get(gateId)?.entered.resolve(); },
	}, { highWaterMark: 1 }), { headers: { "content-type": "text/event-stream" } });
}

function gate(id: string): Gate {
	let found = gates.get(id);
	if (found === undefined) {
		found = { entered: Promise.withResolvers(), released: Promise.withResolvers(), aborted: Promise.withResolvers(), count: 0 };
		gates.set(id, found);
	}
	return found;
}
async function pass(id: string, signal: AbortSignal): Promise<boolean> {
	const g = gates.get(id);
	if (g === undefined) return true;
	g.count += 1;
	g.entered.resolve();
	signal.addEventListener("abort", () => g.aborted.resolve(), { once: true });
	await Promise.race([g.released.promise, g.aborted.promise]);
	return !signal.aborted;
}

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		const passing = /^\/__control\/pass\/([\w-]+)$/.exec(path);
		if (passing) return (await pass(passing[1]!, request.signal)) ? Response.json({ passed: passing[1] }) : new Response(null, { status: 499 });
		const control = /^\/__control\/(hold|entered|release|aborted)\/([\w-]+)$/.exec(path);
		if (control) {
			const [, operation, id] = control;
			if (operation === "hold") { gates.delete(id!); gate(id!); return Response.json({ held: id }); }
			const g = gates.get(id!);
			if (g === undefined) return new Response("unknown gate", { status: 404 });
			if (operation === "entered") await g.entered.promise;
			if (operation === "aborted") await g.aborted.promise;
			if (operation === "release") { g.released.resolve(); gates.delete(id!); }
			return Response.json({ id, operation, count: g.count });
		}
		const tokens = /^\/__control\/usage\/(\d+)$/.exec(path);
		if (tokens) { usageTokens = Number(tokens[1]); return Response.json({ usageTokens }); }
		if (path === "/__control/requests") return Response.json(requests);
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { readonly messages?: Message[]; readonly tools?: unknown[]; readonly tool_choice?: string };
		const messages = body.messages ?? [];
		const kind = body.tool_choice === "none" || !body.tools?.length ? "summary" : /RESUME459_CHILD/.test(text(messages.find((message) => message.role === "user") ?? { role: "user" })) || /RESUME459 child summary/.test(messages.map(text).join("\n")) ? "child" : "parent";
		requests.push(`${new Date().toISOString().slice(11, 23)} ${kind} messages=${messages.length} results=${messages.filter((message) => message.role === "tool").length}${kind !== "summary" ? ` last=${JSON.stringify(text([...messages].reverse().find((message) => message.role === "tool") ?? { role: "tool" }).slice(kind === "parent" ? 150 : 0, kind === "parent" ? 900 : 160))}` : ""}`);
		if (kind === "summary") {
			if (!(await pass("summary", request.signal))) return new Response(null, { status: 499 });
			return answer("<summary>RESUME459 child summary.</summary>");
		}
		const all = messages.map(text).join("\n");
		const childRequest = /RESUME459_CHILD/.test(text(messages.find((message) => message.role === "user") ?? { role: "user" })) || /RESUME459 child summary/.test(all);
		const results = new Set(messages.filter((message) => message.role === "tool").map((message) => message.tool_call_id));
		if (childRequest) {
			// Three reads first, so the context has older turns a compaction can summarize.
			const read = [1, 2, 3].find((index) => !results.has(`resume459_read_${index}`));
			// The third read's answer carries the test's usage; the next call waits on the gate until the parent's Stop.
			if (read !== undefined) return tool(`resume459_read_${read}`, "read", { path: "resume459.txt" }, read === 3 ? usageTokens : 10);
			if (!/RESUME459 child summary/.test(all) && gates.has("child") && !(await pass("child", request.signal))) return new Response(null, { status: 499 });
			return answer("RESUME459_CHILD_DONE");
		}
		if (/RESUME459_SETUP/.test(all) && !results.has("resume459_task")) {
			return tool("resume459_task", "task", { category: "quick", run_in_background: true,
				prompt: "RESUME459_CHILD", description: "Bug 459 child", task_summary: "Bug 459 fixture child" });
		}
		return answer("RESUME459_PARENT_READY");
	},
});

console.log("resume459 fake model listening");
