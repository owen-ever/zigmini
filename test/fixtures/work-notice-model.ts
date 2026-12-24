import { appendFileSync } from "node:fs";

// Deterministic provider for the bug 442 contract test and its web QA. With the notice probe extension
// (test/fixtures/notice-probe.ts) loaded:
// - "ZGW_NOTICE_WORK <cwd> <token>": main starts a work (zgw_work_start) whose instructions are "ZGW_NOTICE_WORK_RUN <token>",
//   then answers "ZGW_NOTICE_WORK_STARTED". The work calls zgw_notice_probe with <token> (a real engine ui.notify from the
//   work session), reports kind=completed and answers "ZGW_NOTICE_WORK_DONE".
// - "ZGW_NOTICE_MAIN <token>": main itself calls zgw_notice_probe with <token>, then answers "ZGW_NOTICE_MAIN_DONE".
// Any other turn (for example a work update for main) is answered "ok". Tool call ids stay under 40 characters: a longer id
// does not come back as the tool result's id, and the turn would repeat its call.

const port = Number(process.env.FAKE_MODEL_PORT ?? 18994);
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
const result = (messages: Message[], id: string) => messages.find((message) => message.role === "tool" && message.tool_call_id === id);

function workReply(messages: Message[], envelope: string): string | undefined {
	const command = JSON.parse(envelope.slice("ZGW_WORK_COMMAND ".length)) as {
		command_id: string; command_seq: number; payload: { instructions?: string };
	};
	const run = /^ZGW_NOTICE_WORK_RUN (\S+)$/.exec(command.payload.instructions ?? "");
	if (run === null) return undefined;
	const suffix = command.command_id.replaceAll("-", "");
	if (!result(messages, `wp${suffix}`)) return call(`wp${suffix}`, "zgw_notice_probe", { message: run[1] });
	if (!result(messages, `wr${suffix}`)) {
		return call(`wr${suffix}`, "zgw_work_report", { kind: "completed", scope: "work", command_seq: command.command_seq,
			summary: "Notice probe finished", details: { remaining: [] } });
	}
	return say("ZGW_NOTICE_WORK_DONE");
}

function reply(messages: Message[]): string {
	const userText = text([...messages].reverse().find((message) => message.role === "user"));
	const envelope = userText.split("\n").find((line) => line.startsWith("ZGW_WORK_COMMAND "));
	if (envelope !== undefined) return workReply(messages, envelope) ?? say("ok");
	const start = /ZGW_NOTICE_WORK (\S+) (\S+)/.exec(userText);
	if (start) {
		if (!result(messages, "wn_start")) {
			return call("wn_start", "zgw_work_start", { title: "notice-probe", goal: "send one engine notice", cwd: start[1],
				instructions: `ZGW_NOTICE_WORK_RUN ${start[2]}` });
		}
		return say("ZGW_NOTICE_WORK_STARTED");
	}
	const own = /ZGW_NOTICE_MAIN (\S+)/.exec(userText);
	if (own) {
		if (!result(messages, "wn_main")) return call("wn_main", "zgw_notice_probe", { message: own[1] });
		return say("ZGW_NOTICE_MAIN_DONE");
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
