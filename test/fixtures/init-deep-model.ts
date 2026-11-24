import { appendFileSync } from "node:fs";

// Deterministic provider for the init-deep work contract test (bugs 426, 429, 430). Main's "ZGW_INIT_DEEP_WORK <repo> <skill>"
// starts a work in <repo> whose instructions are "ZGW_INIT_DEEP_RUN <repo> <skill>". The work reads the init-deep skill (an
// explicit run), then runs one isolated child task (a scan chunk in a copy of the repository) and ends its turn. The
// advisor's "Run now" message ("Read the init-deep skill at ... and follow it.") makes the work read the skill again,
// report kind=completed and answer "ZGW_INIT_DEEP_WORK_DONE <blocked|ran> <accepted|refused ...>".

const port = Number(process.env.FAKE_MODEL_PORT ?? 18995);
const logPath = process.env.FAKE_MODEL_LOG;
type Message = { role: string; content?: unknown; tool_call_id?: string };

function text(message: Message | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
function chunk(delta: Record<string, unknown>, finish: string | null): string {
	return `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const say = (value: string) => chunk({ role: "assistant", content: value }, null) + chunk({}, "stop");
const call = (id: string, name: string, args: unknown) => chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function",
	function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls");
const RUN = /^Read the init-deep skill at (.+)\/init-deep\/SKILL\.md with the read tool and follow it\.$/m;

function reply(messages: Message[]): string {
	const users = messages.filter((message) => message.role === "user").map(text);
	const last = users.at(-1) ?? "";
	const result = (id: string) => messages.find((message) => message.role === "tool" && message.tool_call_id === id);
	if (last.includes("ZGW_INIT_DEEP_CHILD")) return say("ZGW_INIT_DEEP_CHILD_DONE");
	const envelope = users.flatMap((value) => value.split("\n")).filter((line) => line.startsWith("ZGW_WORK_COMMAND ")).at(-1);
	const command = envelope === undefined ? undefined : JSON.parse(envelope.slice("ZGW_WORK_COMMAND ".length)) as
		{ command_seq: number; payload: { instructions?: string } };
	const run = RUN.exec(last);
	if (run && command) {
		if (!result("idr2")) return call("idr2", "read", { path: `${run[1]}/init-deep/SKILL.md` });
		const blocked = /Do not start init-deep again/.test(text(result("idr2")));
		if (!result("idrep")) return call("idrep", "zgw_work_report", { kind: "completed", command_seq: command.command_seq,
			summary: "init-deep fixture finished", details: { second_read: blocked ? "blocked" : "ran", remaining: [] } });
		const accepted = !/"error"|required_decisions_pending/.test(text(result("idrep")));
		return say(`ZGW_INIT_DEEP_WORK_DONE ${blocked ? "blocked" : "ran"} ${accepted ? "accepted" : `refused ${text(result("idrep")).slice(0, 300)}`}`);
	}
	const work = /^ZGW_INIT_DEEP_RUN (\S+) (\S+)$/.exec(command?.payload.instructions ?? "");
	if (work && last.includes("ZGW_WORK_COMMAND ")) {
		if (!result("idr1")) return call("idr1", "read", { path: work[2] });
		if (!result("idc")) return call("idc", "task", { subagent_type: "explore", model: "fake/fake-1", run_in_background: false, isolated: true,
			name: "scan-c1", prompt: "ZGW_INIT_DEEP_CHILD", description: "Scan chunk c1", task_summary: "Scan chunk c1 of the fixture repository" });
		return say(`ZGW_INIT_DEEP_EXPLICIT_DONE ${text(result("idc")).includes("ZGW_INIT_DEEP_CHILD_DONE") ? "child-done" : `child-failed ${text(result("idc")).slice(0, 300)}`}`);
	}
	const start = /ZGW_INIT_DEEP_WORK (\S+) (\S+)/.exec(last);
	if (start) {
		if (!result("id_start")) return call("id_start", "zgw_work_start", { title: "init-deep-work", goal: "run init-deep", cwd: start[1],
			instructions: `ZGW_INIT_DEEP_RUN ${start[1]} ${start[2]}` });
		return say("ZGW_INIT_DEEP_WORK_STARTED");
	}
	return say("ok");
}

Bun.serve({
	port, hostname: "127.0.0.1", idleTimeout: 0,
	async fetch(req) {
		if (new URL(req.url).pathname !== "/v1/chat/completions") return new Response("not found", { status: 404 });
		const body = await req.json() as { messages?: Message[] };
		const messages = body.messages ?? [];
		if (logPath) appendFileSync(logPath, `${JSON.stringify({ at: Date.now(), count: messages.length, roles: messages.map((m) => m.role) })}\n`);
		return new Response(reply(messages) + usage + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log(`fake model listening on ${port}`);
