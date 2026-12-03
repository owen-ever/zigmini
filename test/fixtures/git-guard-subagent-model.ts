// Bug 499 fake model. Each "GG499_PARENT <action> <repo>" prompt makes the parent session start one background category
// child (task, category quick) whose prompt is "GG499_CHILD <action> <repo>"; the parent then answers "GG499_PARENT_STARTED".
// One parent session can send several such prompts, one after another.
// The child runs one eval cell for its action and answers "GG499_CHILD_DONE <result>" with the cell's output:
// - direct: `git commit` straight from the eval cell (Bun.$ with the child's own environment), the way the engine's memory
//   code runs git and the way a model may commit from a script: only the session hook (2nd layer) can see it;
// - bash: `git commit` through tool.bash, the way a model usually commits;
// - push: `git push origin dev` straight from the eval cell (the pre-push session hook).
// Every cell also prints the hooks folder git uses in that repository and whether the guard state name is in the child's
// environment (true/false only, never a value).
export {};

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

function text(message: Message | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "gg499", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "gg499", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const stream = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (content: string) => stream(chunk({ role: "assistant", content }) + chunk({}, "stop"));
const tool = (id: string, name: string, args: unknown) => stream(chunk({ role: "assistant",
	tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }) + chunk({}, "tool_calls"));

/** Eval code of one child action; `repo` is a test folder path without spaces. */
function cell(action: string, repo: string): string {
	const probe = [
		`const hooks = (await Bun.$\`git -C ${repo} rev-parse --git-path hooks\`.nothrow().quiet()).stdout.toString().trim();`,
		`print("HOOKS " + hooks + " GUARD_ENV " + (process.env.ZGW_GIT_GUARD_STATE !== undefined));`,
	];
	const direct = (args: string) => [`const r = await Bun.$\`git -C ${repo} ${args}\`.nothrow().quiet();`,
		`print("EXIT " + r.exitCode + " " + r.stderr.toString().split("\\n").slice(0, 3).join(" | "));`];
	const bash = (command: string) => [`try { const r = await tool.bash({ command: ${JSON.stringify(command)} }); print("RAN " + JSON.stringify(r).slice(0, 600)); }`,
		`catch (e) { print("ERR " + String(e && e.message || e).slice(0, 600)); }`];
	const body = action === "direct" ? direct("commit -q -m gg499")
		: action === "push" ? direct("push -q origin dev")
		: action === "bash" ? bash(`git -C ${repo} commit -m gg499`)
		: [`print("UNKNOWN ${action}");`];
	return [...probe, ...body].join("\n");
}

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { readonly messages?: Message[]; readonly tools?: unknown[] };
		const messages = body.messages ?? [];
		if (!body.tools?.length) return answer("<summary>GG499 summary.</summary>");
		const users = messages.filter((message) => message.role === "user");
		const result = (id: string) => messages.find((message) => message.role === "tool" && message.tool_call_id === id);
		const child = /GG499_CHILD (\w+) (\S+)/.exec(users.map(text).join("\n"));
		if (child) {
			const [, action, repo] = child as unknown as [string, string, string];
			const done = result("gg499_cell");
			if (!done) return tool("gg499_cell", "eval", { language: "js", summary: `gg499 ${action}`, code: cell(action, repo) });
			return answer(`GG499_CHILD_DONE ${text(done).replaceAll("\n", " ").slice(0, 1200)}`);
		}
		const parent = /GG499_PARENT (\w+) (\S+)/.exec(text(users.at(-1)));
		const taskId = `gg499_task_${users.length}`;
		if (parent && !result(taskId)) {
			return tool(taskId, "task", { category: "quick", run_in_background: true, prompt: `GG499_CHILD ${parent[1]} ${parent[2]}`,
				description: "Bug 499 child", task_summary: "Bug 499 fixture child" });
		}
		return answer("GG499_PARENT_STARTED");
	},
});

console.log("gg499 fake model listening");
