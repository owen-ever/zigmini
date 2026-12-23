// Bug 448 fake model. The parent starts one background category child per name in `RESUME448_SETUP:<names>`. A child reads three times,
// then runs a foreground call that blocks on the gate `tool-<name>`; for `high` that answer carries the usage the test sets, so the turn after
// the parent's pause waits behind a compaction. A summary request waits on the gate `summary`, a last answer enters `final-<name>`. After
// `think/<name>` that child's request behind the three reads waits on the gate `think-<name>`: it is thinking and has run no foreground call.
type Gate = {
	readonly entered: ReturnType<typeof Promise.withResolvers<void>>;
	readonly released: ReturnType<typeof Promise.withResolvers<void>>;
	waiting: number;
};
type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

const PORT = Number(process.env.FAKE_MODEL_PORT);
const gates = new Map<string, Gate>();
let highUsage = 10;
/** The request after the blocked call is refused as too long: the engine then compacts between two runs of the same turn. */
let overflow = false;
const thinking = new Set<string>();

const text = (message: Message): string => typeof message.content === "string"
	? message.content
	: Array.isArray(message.content) ? message.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
const event = (data: Record<string, unknown>) => `data: ${JSON.stringify({ id: "handoff448", object: "chat.completion.chunk", created: 0, model: "fake-1", ...data })}\n\n`;
const reply = (delta: Record<string, unknown>, finish: string, prompt = 10) => new Response(
	event({ choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] }) + event({ choices: [{ index: 0, delta: {}, finish_reason: finish }] })
	+ event({ choices: [], usage: { prompt_tokens: prompt, completion_tokens: 5, total_tokens: prompt + 5 } }) + "data: [DONE]\n\n",
	{ headers: { "content-type": "text/event-stream" } });
const answer = (content: string) => reply({ content }, "stop");
type Call = { readonly id: string; readonly name: string; readonly args: Record<string, unknown> };
const call = (calls: readonly Call[], prompt?: number) => reply({ tool_calls: calls.map(({ id, name, args }, index) =>
	({ index, id, type: "function", function: { name, arguments: JSON.stringify(args) } })) }, "tool_calls", prompt);

function gate(id: string): Gate {
	const found = gates.get(id) ?? { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>(), waiting: 0 };
	gates.set(id, found);
	return found;
}
/** Waits on the gate; false when the client went away first. */
async function pass(id: string, signal: AbortSignal): Promise<boolean> {
	const g = gate(id);
	const aborted = Promise.withResolvers<void>();
	signal.addEventListener("abort", () => aborted.resolve(), { once: true });
	g.waiting += 1;
	g.entered.resolve();
	await Promise.race([g.released.promise, aborted.promise]);
	g.waiting -= 1;
	return !signal.aborted;
}

Bun.serve({
	hostname: "127.0.0.1",
	port: PORT,
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		const control = /^\/__control\/(rearm|entered|release|pass|usage|overflow|think)\/([\w-]+)$/.exec(path);
		if (control) {
			const [, operation, id] = control as unknown as [string, string, string];
			if (operation === "usage") highUsage = Number(id);
			if (operation === "overflow") overflow = true;
			if (operation === "think") thinking.add(id);
			if (operation === "rearm") gates.delete(id);
			if (operation === "entered") await gate(id).entered.promise;
			if (operation === "release") gate(id).released.resolve();
			if (operation === "pass") await pass(id, request.signal);
			return Response.json({ waiting: gates.get(id)?.waiting ?? 0 });
		}
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { readonly messages?: Message[]; readonly tools?: unknown[]; readonly tool_choice?: string };
		const messages = body.messages ?? [];
		const all = messages.map(text).join("\n");
		const results = new Set(messages.filter((message) => message.role === "tool").map((message) => message.tool_call_id));
		const child = /RESUME448_CHILD_([a-z]+)/.exec(all)?.[1];
		if (body.tool_choice === "none" || !body.tools?.length) {
			return (await pass("summary", request.signal)) ? answer(`<summary>RESUME448_CHILD_${child} RESUME448_COMPACTED</summary>`) : new Response(null, { status: 499 });
		}
		const setup = /RESUME448_SETUP:([a-z,]+)/.exec(all);
		if (setup === null && child !== undefined) {
			if (!all.includes("RESUME448_COMPACTED")) {
				// Three reads first, so the context has older turns a compaction can summarize.
				const read = [1, 2, 3].find((index) => !results.has(`read_${index}`));
				if (read !== undefined) return call([{ id: `read_${read}`, name: "read", args: { path: "resume448.txt" } }]);
				if (thinking.has(child) && !(await pass(`think-${child}`, request.signal))) return new Response(null, { status: 499 });
				if (!results.has("blocked")) {
					const command = `curl -s -X POST http://127.0.0.1:${PORT}/__control/pass/tool-${child}`;
					return call([{ id: "blocked", name: "eval", args: { language: "js", summary: "blocked call", on_timeout: "error", timeout: 280,
						code: `await tool.bash({ command: ${JSON.stringify(command)}, timeout: 280 })` } }], child === "high" ? highUsage : 10);
				}
				if (overflow) return Response.json({ error: { type: "invalid_request_error", code: "context_length_exceeded",
					message: "This model's maximum context length is 64000 tokens. However, your messages resulted in 70000 tokens." } }, { status: 400 });
			}
			gate(`final-${child}`).entered.resolve();
			return answer(`RESUME448_DONE_${child}`);
		}
		const missing = (setup?.[1]?.split(",") ?? []).filter((name) => !results.has(`task_${name}`));
		if (missing.length > 0) return call(missing.map((name) => ({ id: `task_${name}`, name: "task", args: { category: "quick", run_in_background: true,
			prompt: `RESUME448_CHILD_${name}`, description: `Bug 448 child ${name}`, task_summary: `Bug 448 child ${name}` } })));
		const send = [...all.matchAll(/RESUME448_SEND:(st_\w+)/g)].find(([, id]) => !results.has(`send_${id}`));
		if (send !== undefined) return call([{ id: `send_${send[1]}`, name: "task_send", args: { to: send[1], message: "bug 448 check" } }]);
		return answer("RESUME448_PARENT_READY");
	},
});

export {};

console.log("handoff448 fake model listening");
