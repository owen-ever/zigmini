// Bug 569 fake model. It shows what git-master skill text a gateway session gets on the two paths the engine rewrites:
// - "GM569_PARENT_READ <skill>": the session reads the git-master SKILL.md with the read tool (omo.js tool_result hook),
//   then answers "GM569_READ_DONE <verdict>" about the read result it got back;
// - "GM569_PARENT_TASK": the session starts one background category child (task, category quick) with
//   load_skills ["git-master"] (omo-task.js skill loader); the child answers "GM569_CHILD_DONE <verdict>" about the
//   <skill name="git-master"> block of its own request.
// The verdict says only whether each marker is there and whether the skill text is byte-equal to the SKILL.md file
// (true/false), never the text. The read result must equal the whole file; the loaded skill must equal the file without
// its front matter, which the engine's skill loader strips from every skill (omo-task.js I6).
import { readFileSync } from "node:fs";

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

function text(message: Message | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "gm569", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "gm569", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const stream = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (content: string) => stream(chunk({ role: "assistant", content }) + chunk({}, "stop"));
const tool = (id: string, name: string, args: unknown) => stream(chunk({ role: "assistant",
	tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }) + chunk({}, "tool_calls"));

function verdict(seen: string, original: string): string {
	return [
		`attribution=${seen.includes("<commit_attribution>")}`,
		`trailer=${seen.includes("sisyphus-dev-ai")}`,
		`footer=${seen.includes("Ultraworked with")}`,
		`prefix=${seen.includes("<git_env_prefix>") || seen.includes("GM569=1")}`,
		`gitmaster=${seen.includes("GIT_MASTER")}`,
		`original=${seen === original}`,
	].join(" ");
}
/** The SKILL.md body the skill loader passes on: front matter and the blank line after it removed, then trimmed. */
function body(file: string): string {
	const text = file.replace(/\r\n?/g, "\n");
	if (!text.startsWith("---\n")) return file;
	const end = text.indexOf("\n---", 4);
	return end < 0 ? file : text.slice(end + 4).replace(/^\n/, "").trim();
}
const SKILL_BLOCK = /<skill name="git-master" location="([^"]+)">\nReferences are relative to [^\n]*\n\n([\s\S]*?)\n<\/skill>/;
function childVerdict(messages: readonly Message[]): string {
	for (const message of messages) {
		const block = SKILL_BLOCK.exec(text(message));
		if (block) return verdict(block[2]!, body(readFileSync(block[1]!, "utf8")));
	}
	return "attribution=false trailer=false footer=false prefix=false gitmaster=false original=missing";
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
		if (!body.tools?.length) return answer("<summary>GM569 summary.</summary>");
		const users = messages.filter((message) => message.role === "user");
		const result = (id: string) => messages.find((message) => message.role === "tool" && message.tool_call_id === id);
		if (users.some((message) => text(message).includes("GM569_CHILD_PROMPT"))) {
			return answer(`GM569_CHILD_DONE ${childVerdict(messages)}`);
		}
		const last = text(users.at(-1));
		const read = /GM569_PARENT_READ (\S+)/.exec(last);
		if (read) {
			const id = `gm569_read_${users.length}`;
			const done = result(id);
			if (!done) return tool(id, "read", { path: read[1] });
			return answer(`GM569_READ_DONE ${verdict(text(done), readFileSync(read[1]!, "utf8"))}`);
		}
		const taskId = `gm569_task_${users.length}`;
		if (last.includes("GM569_PARENT_TASK") && !result(taskId)) {
			return tool(taskId, "task", { category: "quick", run_in_background: true, load_skills: ["git-master"], prompt: "GM569_CHILD_PROMPT",
				description: "Bug 569 child", task_summary: "Bug 569 fixture child" });
		}
		return answer("GM569_PARENT_IDLE");
	},
});

console.log("gm569 fake model listening");
