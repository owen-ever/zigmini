// Agent isolation todo 18 fake model. A user message `WSTOP <case> <dir> WSTOP_END` runs one scripted turn of a work session:
//   1. eval that starts a background shell and a command watch (tool.bash run_in_background, tool.monitor); each writes its pid
//      to <dir>/bg.pid and <dir>/mon.pid and sleeps, so both stay live until something stops them,
//   2. eval that detaches (the engine runs with a one second foreground window): case `hold` and `idle` sleep in the cell, case
//      `block` blocks the JavaScript worker in a synchronous child (its pid in <dir>/block.pid), which an interrupt cannot end,
//   case `time` first runs a child task that finishes at once, case `task` first starts a background child task that holds its model
//   request until the test releases it (GET /__control/entered/child-<dir name> resolves once it waits),
//   3. case `hold`: the next model request is held until the test releases it (a turn still running when the Stop comes);
//      the other cases answer with a final text (the turn ends with its background work live).
// GET /__control/entered/<dir name> resolves once the held request arrived; POST /__control/release releases every held request.
import { appendFileSync } from "node:fs";

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

function text(message: Message): string {
	return typeof message.content === "string"
		? message.content
		: Array.isArray(message.content) ? message.content.filter((part) => part?.type === "text").map((part) => part.text).join("\n") : "";
}
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "t18", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "t18", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const sse = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (content: string) => sse(chunk({ role: "assistant", content }) + chunk({}, "stop"));
const tool = (id: string, name: string, args: unknown) =>
	sse(chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }) + chunk({}, "tool_calls"));

type Gate = ReturnType<typeof Promise.withResolvers<void>>;
const entered = new Map<string, Gate>();
const gate = (name: string): Gate => {
	let slot = entered.get(name);
	if (!slot) {
		slot = Promise.withResolvers<void>();
		entered.set(name, slot);
	}
	return slot;
};
let release = Promise.withResolvers<void>();

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path.startsWith("/__control/entered/")) {
			await gate(decodeURIComponent(path.slice("/__control/entered/".length))).promise;
			return Response.json({ entered: true });
		}
		if (path === "/__control/release") {
			release.resolve();
			release = Promise.withResolvers<void>();
			return Response.json({ released: true });
		}
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { messages?: Message[]; tools?: { function?: { name?: string } }[] };
		const messages = body.messages ?? [];
		const offered = (body.tools ?? []).map((t) => t.function?.name);
		if (offered.length === 0) return answer("<summary>Todo 18 fixture.</summary>");
		// A later instruct to a stopped work (`WSTOP_AGAIN <name>`) answers once and logs that it reached the model. The turn's new input is
		// every user message after the last assistant message (held notices of the Stop come into the same turn).
		const since = messages.slice(messages.map((m) => m.role).lastIndexOf("assistant") + 1).filter((m) => m.role === "user");
		const again = since.map((m) => /WSTOP_AGAIN ([\w-]+)/.exec(text(m))).find((match) => match !== null) ?? null;
		if (again) {
			if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({ t18: again[1], mode: "again" })}\n`);
			return answer(`WSTOP_AGAIN_DONE ${again[1]}`);
		}
		const latest = [...messages].reverse().find((m) => m.role === "user" && text(m).includes("WSTOP "));
		const script = latest ? /WSTOP (hold|idle|block|time|task) (\S+?) WSTOP_END/.exec(text(latest)) : null;
		if (!script) {
			const child = [...messages].reverse().find((m) => m.role === "user" && text(m).includes("WSTOP_CHILD "));
			const childScript = child ? /WSTOP_CHILD (\S+) (hold|quick)/.exec(text(child)) : null;
			if (childScript) {
				if (childScript[2] === "hold") {
					gate(`child-${childScript[1]}`).resolve();
					await Promise.race([release.promise, new Promise((resolve) => request.signal.addEventListener("abort", resolve, { once: true }))]);
					if (request.signal.aborted) return new Response(null, { status: 499 });
				}
				return answer("WSTOP_CHILD_DONE");
			}
			return answer("WSTOP_DONE");
		}
		const [, mode, dir] = script as unknown as [string, string, string];
		// In a stopped `hold` work, a turn whose new input is only engine notices (the exit notices its Stop held, delivered once the Stop
		// is lifted) is answered at once instead of being held again.
		if (mode === "hold" && since.length > 0 && !since.some((m) => /WSTOP[ _]/.test(text(m)))) {
			if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({ t18: dir.split("/").at(-1) ?? dir, mode: "noted" })}\n`);
			return answer("WSTOP_NOTED");
		}
		const name = dir.split("/").at(-1) ?? dir;
		const done = new Set(messages.filter((m) => m.role === "tool").map((m) => m.tool_call_id));
		const last = [...messages].reverse().find((m) => m.role === "tool");
		if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({ t18: name, mode, done: [...done], eval: offered.includes("eval"), last: last ? text(last).slice(0, 300) : null })}\n`);
		if (!offered.includes("eval")) return answer(`WSTOP_NO_EVAL ${offered.join(",")}`);
		if ((mode === "time" || mode === "task") && !done.has(`t18_task_${name}`)) {
			return tool(`t18_task_${name}`, "task", { category: "quick", run_in_background: mode === "task", prompt: `WSTOP_CHILD ${name} ${mode === "task" ? "hold" : "quick"}`,
				description: "Todo 18 child", task_summary: "Todo 18 child" });
		}
		if (!done.has(`t18_jobs_${name}`)) {
			const code = [
				`const bg = await tool.bash({ command: ${JSON.stringify(`echo $$ > '${dir}/bg.pid'; exec sleep 600`)}, run_in_background: true });`,
				`const mon = await tool.monitor({ description: "t18 watch", command: ${JSON.stringify(`echo $$ > '${dir}/mon.pid'; exec sleep 600`)}, filter: "^T18_NEVER$" });`,
				"return JSON.stringify({ bg, mon }).slice(0, 400);",
			].join("\n");
			return tool(`t18_jobs_${name}`, "eval", { language: "js", summary: "Start the todo 18 jobs", code });
		}
		if (!done.has(`t18_cell_${name}`)) {
			const code = mode === "block"
				? `Bun.spawnSync(["sh", "-c", ${JSON.stringify(`echo $$ > '${dir}/block.pid'; exec sleep 600`)}]); return "unblocked";`
				: "await Bun.sleep(600000); return \"woke\";";
			return tool(`t18_cell_${name}`, "eval", { language: "js", summary: "Todo 18 detached cell", code, on_timeout: "detach" });
		}
		if (mode === "hold") {
			gate(name).resolve();
			await release.promise;
			return answer("WSTOP_RELEASED");
		}
		return answer("WSTOP_RUNNING the background work.");
	},
});

console.log("todo 18 fake model listening");
