import { appendFileSync, existsSync } from "node:fs";

// Deterministic provider for the init-deep work contract test (bugs 426, 429, 430, 784). Main's "ZGW_INIT_DEEP_WORK <repo> <skill>
// <explicit|none> <go>" starts a work in <repo> whose instructions are "ZGW_INIT_DEEP_RUN" with the same words. The work of an
// "explicit" one reads the init-deep skill (an explicit run). The model holds the next reply until the <go> file exists, after its
// first words: the engine sends no event of a new model step before its answer starts. Then an "explicit" work runs one isolated
// child task (a scan chunk in a copy of the repository), and both kinds end their turn. The
// advisor's "Run now" message ("Read the built-in `init-deep` skill ... and follow it.") makes the work read the skill again,
// report kind=completed and answer "ZGW_INIT_DEEP_WORK_DONE <blocked|ran> <accepted|refused ...>".
// Bug 430 run claim (init-deep-run-claim.contract.test.ts): main's "ZGW_INIT_DEEP_START <HOLD|IDLE|LATE> <args>" starts a
// work with the instructions "ZGW_INIT_DEEP_<kind> <args>". A HOLD work reads the skill itself (an explicit run); an IDLE
// work waits for the advisor's Run now message and then reads it (the advisor run). The model holds the next reply of both
// until the <go> file exists (the run is in progress), then writes AGENTS.md and the .omo/init-deep.json snapshot of
// <head> and reports completed. A LATE work reads the skill once and answers "ZGW_INIT_DEEP_LATE_DONE <handover|ran|other>"
// by what that read returned.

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
const RUN = /^Read the built-in `init-deep` skill with the read tool and follow it\.$/m;

async function held(go: string): Promise<void> {
	while (!existsSync(go)) await Bun.sleep(50);
}

/** `send` gives out the start of a reply that is held; the rest is returned. */
async function reply(messages: Message[], send: (part: string) => void): Promise<string> {
	const users = messages.filter((message) => message.role === "user").map(text);
	const last = users.at(-1) ?? "";
	const result = (id: string) => messages.find((message) => message.role === "tool" && message.tool_call_id === id);
	if (last.includes("ZGW_INIT_DEEP_CHILD")) return say("ZGW_INIT_DEEP_CHILD_DONE");
	const envelope = users.flatMap((value) => value.split("\n")).filter((line) => line.startsWith("ZGW_WORK_COMMAND ")).at(-1);
	const command = envelope === undefined ? undefined : JSON.parse(envelope.slice("ZGW_WORK_COMMAND ".length)) as
		{ command_seq: number; payload: { instructions?: string } };
	const claim = /^ZGW_INIT_DEEP_(HOLD|IDLE|LATE) (.+)$/.exec(command?.payload.instructions ?? "");
	if (claim && command) {
		const [repo, skill, go, head] = claim[2]!.split(" ");
		const p = claim[1]!.toLowerCase();
		if (claim[1] === "IDLE" && !RUN.test(last)) return say("ZGW_INIT_DEEP_IDLE_READY");
		if (!result(`${p}_r`)) return call(`${p}_r`, "read", { path: skill });
		const read = text(result(`${p}_r`));
		if (claim[1] === "LATE") {
			const verdict = read.includes("init-deep already finished") ? "handover" : read.includes("# init-deep") || read.includes("Phase 5") ? "ran" : "other";
			if (!result("late_rep")) return call("late_rep", "zgw_work_report", { kind: "completed", scope: "work", command_seq: command.command_seq,
				summary: "late init-deep fixture finished", details: { read: verdict, remaining: [] } });
			return say(`ZGW_INIT_DEEP_LATE_DONE ${verdict} ${verdict === "other" ? read.slice(0, 300) : ""}`);
		}
		if (!result(`${p}_w1`)) {
			await held(go!);
			return call(`${p}_w1`, "write", { path: `${repo}/AGENTS.md`, content: "# fixture\n" });
		}
		if (!result(`${p}_w2`)) return call(`${p}_w2`, "write", { path: `${repo}/.omo/init-deep.json`,
			content: JSON.stringify({ commitSha: head, fileCount: 8, loc: 8, timestamp: Date.now(), mode: "local" }) });
		if (!result(`${p}_rep`)) return call(`${p}_rep`, "zgw_work_report", { kind: "completed", scope: "work", command_seq: command.command_seq,
			summary: "init-deep fixture run finished", details: { snapshot: !/error/i.test(text(result(`${p}_w2`))), remaining: [] } });
		return say(`ZGW_INIT_DEEP_${claim[1]}_DONE`);
	}
	// The message names no path (engine 5.1.188): a real model has it from its list of skills, this one from its instructions.
	const work = /^ZGW_INIT_DEEP_RUN (\S+) (\S+) (explicit|none) (\S+)$/.exec(command?.payload.instructions ?? "");
	if (work && command && RUN.test(last)) {
		if (!result("idr2")) return call("idr2", "read", { path: work[2] });
		const blocked = /Do not start init-deep again/.test(text(result("idr2")));
		if (!result("idrep")) return call("idrep", "zgw_work_report", { kind: "completed", scope: "work", command_seq: command.command_seq,
			summary: "init-deep fixture finished", details: { second_read: blocked ? "blocked" : "ran", remaining: [] } });
		const accepted = !/"error"|required_decisions_pending/.test(text(result("idrep")));
		return say(`ZGW_INIT_DEEP_WORK_DONE ${blocked ? "blocked" : "ran"} ${accepted ? "accepted" : `refused ${text(result("idrep")).slice(0, 300)}`}`);
	}
	if (work && last.includes("ZGW_WORK_COMMAND ")) {
		const explicit = work[3] === "explicit";
		if (explicit && !result("idr1")) return call("idr1", "read", { path: work[2] });
		if (!existsSync(work[4]!)) {
			send(chunk({ role: "assistant", content: "Working. " }, null));
			await held(work[4]!);
		}
		if (!explicit) return say("ZGW_INIT_DEEP_FIRST_DONE no-run");
		if (!result("idc")) return call("idc", "task", { subagent_type: "explore", run_in_background: false, isolated: true,
			name: "scan-c1", prompt: "ZGW_INIT_DEEP_CHILD", description: "Scan chunk c1", task_summary: "Scan chunk c1 of the fixture repository" });
		return say(`ZGW_INIT_DEEP_FIRST_DONE ${text(result("idc")).includes("ZGW_INIT_DEEP_CHILD_DONE") ? "child-done" : `child-failed ${text(result("idc")).slice(0, 300)}`}`);
	}
	const begin = /ZGW_INIT_DEEP_START (HOLD|IDLE|LATE) (\S+) (.+)$/m.exec(last);
	if (begin) {
		const id = `start_${begin[1]!.toLowerCase()}`;
		if (!result(id)) return call(id, "zgw_work_start", { title: `init-deep-${begin[1]!.toLowerCase()}`, goal: "run init-deep", cwd: begin[2],
			instructions: `ZGW_INIT_DEEP_${begin[1]} ${begin[2]} ${begin[3]}` });
		return say(`ZGW_INIT_DEEP_${begin[1]}_STARTED`);
	}
	const start = /ZGW_INIT_DEEP_WORK (\S+) (\S+) (\S+) (\S+)/.exec(last);
	if (start) {
		if (!result("id_start")) return call("id_start", "zgw_work_start", { title: "init-deep-work", goal: "run init-deep", cwd: start[1],
			instructions: `ZGW_INIT_DEEP_RUN ${start.slice(1, 5).join(" ")}` });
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
		const encoder = new TextEncoder();
		return new Response(new ReadableStream({
			async start(controller) {
				const send = (part: string) => controller.enqueue(encoder.encode(part));
				send(await reply(messages, send) + usage + "data: [DONE]\n\n");
				controller.close();
			},
		}), { headers: { "content-type": "text/event-stream" } });
	},
});
console.log(`fake model listening on ${port}`);
