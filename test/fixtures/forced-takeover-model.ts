// Work 6f7ef2d9 fake model for the forced new session contract (test/contract/forced-takeover.contract.test.ts).
// The last user message picks the main session's move (after a handoff, only its "[이번 메시지]" part, since the handoff quotes old turns):
// - "FT_HOLD <id>": the request waits on gate main-<id> (POST /__control/hold/<id> first), then answers "FT_HOLD_DONE <id>";
// - "FT_SPAWN <tag>": one background category child (task, category quick) whose prompt is "FT_CHILD_RUN <tag>", then "FT_SPAWNED <tag>";
// - "FT_BG <marker>": one eval cell that starts a background terminal ("sleep 600; echo <marker>", the test's marker with its run id, bug 684),
//   one detached eval cell, then "FT_BG_STARTED";
// - "FT_TODO": one todo list with an unfinished item ("FT todo item"), then "FT_TODO_SET";
// - "FT_ASK": one non-blocking question (ask_user_question or request_user_input, whichever the session offers), then "FT_ASKED";
// - a takeover message of the gateway ("zgw.session_takeover" content): "FT_TAKEOVER_SEEN";
// - the engine's late result of a task_send that took over 1 s: "FT_SEND_OUTCOME <its text>" (behind the answer to a takeover or completion that came with it);
// - a task completion notice: "FT_COMPLETION_SEEN <task ids>";
// - anything else: "FT_OK".
// A child's first request waits on gate child-<tag> when one is held; it answers "FT_CHILD_DONE <tag>", later turns "FT_CHILD_AGAIN <tag>".
// Every request is one JSON line in FAKE_MODEL_LOG: { role, lastUser, users } (user texts clipped).
import { appendFileSync } from "node:fs";

export {};

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };
type Gate = { entered: ReturnType<typeof Promise.withResolvers<void>>; released: ReturnType<typeof Promise.withResolvers<void>> };

const gates = new Map<string, Gate>();
const logPath = process.env.FAKE_MODEL_LOG;

function text(message: Message | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "ft", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "ft", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const stream = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (content: string) => stream(chunk({ role: "assistant", content }) + chunk({}, "stop"));
const tool = (id: string, name: string, args: unknown) => stream(chunk({ role: "assistant",
	tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }) + chunk({}, "tool_calls"));

async function pass(id: string): Promise<void> {
	const gate = gates.get(id);
	if (!gate) return;
	gate.entered.resolve();
	await gate.released.promise;
}

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const url = new URL(request.url);
		const control = /^\/__control\/(hold|entered|release)\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
		if (control) {
			const [, operation, id] = control as unknown as [string, string, string];
			if (operation === "hold") {
				gates.set(id, { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() });
				return Response.json({ held: id });
			}
			const gate = gates.get(id);
			if (!gate) return Response.json({ error: "gate_missing" }, { status: 404 });
			if (operation === "entered") {
				await gate.entered.promise;
				return Response.json({ entered: id });
			}
			gate.released.resolve();
			return Response.json({ released: id });
		}
		if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { readonly messages?: Message[]; readonly tools?: { function?: { name?: string } }[] };
		const messages = body.messages ?? [];
		if (!body.tools?.length) return answer("<summary>FT summary.</summary>");
		const users = messages.filter((message) => message.role === "user").map(text);
		const last = users.at(-1) ?? "";
		const result = (id: string) => messages.find((message) => message.role === "tool" && message.tool_call_id === id);
		const child = /FT_CHILD_RUN (\w+)/.exec(users.join("\n"));
		if (logPath) appendFileSync(logPath, `${JSON.stringify({ role: child ? "child" : "main", lastUser: last.slice(0, 4000), users: users.map((user) => user.slice(0, 600)) })}\n`);
		if (child) {
			const tag = child[1]!;
			const answered = messages.some((message) => message.role === "assistant");
			if (!answered) {
				await pass(`child-${tag}`);
				return answer(`FT_CHILD_DONE ${tag}`);
			}
			return answer(`FT_CHILD_AGAIN ${tag}`);
		}
		// This turn's input: the last run of user messages (the input plus the reminders the engine adds), before any tool loop of the turn.
		const fresh: string[] = [];
		let i = messages.length - 1;
		while (i >= 0 && messages[i]!.role !== "user") i--;
		for (; i >= 0 && messages[i]!.role === "user"; i--) fresh.unshift(text(messages[i]));
		const latest = fresh.join("\n");
		const sent = /task_send outcome: ([^\n]{1,200})/.exec(latest);
		const outcome = sent ? ` FT_SEND_OUTCOME ${sent[1]}` : "";
		if (latest.includes("\"reattached\"")) return answer(`FT_TAKEOVER_SEEN${outcome}`);
		if (latest.includes("task completion")) return answer(`FT_COMPLETION_SEEN ${[...new Set(latest.match(/st_[0-9a-z]+/g) ?? [])].join(",")}${outcome}`);
		if (outcome) return answer(outcome.trim());
		const input = latest;
		const marker = input.lastIndexOf("[이번 메시지]");
		const current = marker < 0 ? input : input.slice(marker);
		const turn = users.length;
		const hold = /FT_HOLD (\w+)/.exec(current);
		if (hold) {
			await pass(`main-${hold[1]}`);
			return answer(`FT_HOLD_DONE ${hold[1]}`);
		}
		const spawn = /FT_SPAWN (\w+)/.exec(current);
		if (spawn) {
			const id = `ft_task_${turn}`;
			if (!result(id)) return tool(id, "task", { category: "quick", run_in_background: true, prompt: `FT_CHILD_RUN ${spawn[1]}`,
				description: "forced takeover child", task_summary: "forced takeover fixture child" });
			return answer(`FT_SPAWNED ${spawn[1]}`);
		}
		const background = /\bFT_BG (\w+)/.exec(current);
		if (background) {
			const terminal = `ft_bg_${turn}`;
			const cell = `ft_cell_${turn}`;
			if (!result(terminal)) return tool(terminal, "eval", { language: "js", summary: "start a background terminal",
				code: `return await tool.bash({ command: ${JSON.stringify(`sleep 600; echo ${background[1]}`)}, run_in_background: true });` });
			if (!result(cell)) return tool(cell, "eval", { language: "js", summary: "FT detached cell", on_timeout: "detach",
				code: "await new Promise((resolve) => setTimeout(resolve, 600_000)); return \"FT_CELL_END\";" });
			return answer("FT_BG_STARTED");
		}
		if (/\bFT_TODO\b/.test(current)) {
			const id = `ft_todo_${turn}`;
			if (!result(id)) return tool(id, "todo", { op: "init", items: ["FT todo item"] });
			return answer("FT_TODO_SET");
		}
		if (/\bFT_ASK\b/.test(current)) {
			const id = `ft_ask_${turn}`;
			const names = (body.tools ?? []).map((entry) => entry.function?.name);
			const name = names.includes("ask_user_question") ? "ask_user_question" : "request_user_input";
			if (!result(id)) return tool(id, name, { waitForAnswer: false, questions: [{ question: "FT question: which one?", header: "FT pick",
				multiSelect: false, options: [{ label: "A", description: "first" }, { label: "B", description: "second" }] }] });
			return answer("FT_ASKED");
		}
		return answer("FT_OK");
	},
});

console.log("forced takeover fake model listening");
