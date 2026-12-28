import { existsSync, readFileSync, watch } from "node:fs";
import { basename, dirname, join } from "node:path";

// Deterministic provider for run.ts. It only plays scripts of tool calls that run.ts writes:
// - main: "QC_LIVE_MAIN {key, steps}" in a user message.
// - work: a ZGW_WORK_COMMAND whose instructions are "QC_LIVE_WORK {key, steps}". A recheck command carries no script, so its
//   script is the file <control folder>/<submission id>.json; the reply is held until run.ts writes it.
// A step is {tool, args, gate?}: the call is held until the file "gate" exists. Its call id is qc_<key>_<step number>, so run.ts
// can wait for the end of exactly that call. zgw_work_report gets the command_seq of its command. After its scripts it says "ok".

interface Step { readonly tool: string; readonly args: Record<string, unknown>; readonly gate?: string }
interface Script { readonly key: string; readonly steps: readonly Step[]; readonly control?: string }
interface Message { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string }
interface Command {
	readonly command_seq: number;
	readonly payload: { readonly instructions?: string; readonly decision_operation?: string; readonly submission_id?: string };
}

const HOLD_LIMIT_MS = 30 * 60_000;
const WORK_MARK = "QC_LIVE_WORK ";
const port = Number(process.env.FAKE_MODEL_PORT);

function text(message: Message): string {
	if (typeof message.content === "string") return message.content;
	if (!Array.isArray(message.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
const lines = (messages: readonly Message[], mark: string): string[] => messages.filter((message) => message.role === "user")
	.flatMap((message) => text(message).split("\n")).filter((line) => line.includes(mark)).map((line) => line.slice(line.indexOf(mark) + mark.length));

function chunk(delta: Record<string, unknown>, finish: string | null): string {
	return "data: " + JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] }) + "\n\n";
}
const usage = "data: " + JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }) + "\n\n";
const say = (value: string) => chunk({ role: "assistant", content: value }, null) + chunk({}, "stop");
const call = (id: string, name: string, args: unknown) => chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function",
	function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls");

function fileExists(file: string): Promise<void> {
	return new Promise((resolve, reject) => {
		const done = () => { watcher.close(); clearTimeout(timer); resolve(); };
		const watcher = watch(dirname(file), () => { if (existsSync(file)) done(); });
		const timer = setTimeout(() => { watcher.close(); reject(new Error("gate_not_opened:" + basename(file))); }, HOLD_LIMIT_MS);
		if (existsSync(file)) done();
	});
}

/** The next call of the first script that still has a step without a result, or null. */
async function next(messages: readonly Message[], script: Script, extra: (step: Step) => Record<string, unknown>): Promise<string | null> {
	for (const [index, step] of script.steps.entries()) {
		const id = "qc_" + script.key + "_" + index;
		if (messages.some((message) => message.role === "tool" && message.tool_call_id === id)) continue;
		if (step.gate !== undefined) await fileExists(step.gate);
		return call(id, step.tool, { ...step.args, ...extra(step) });
	}
	return null;
}

async function reply(messages: readonly Message[]): Promise<string> {
	for (const line of lines(messages, "QC_LIVE_MAIN ")) {
		const out = await next(messages, JSON.parse(line) as Script, () => ({}));
		if (out !== null) return out;
	}
	let control: string | undefined;
	for (const line of lines(messages, "ZGW_WORK_COMMAND ")) {
		const command = JSON.parse(line) as Command;
		const { instructions = "", decision_operation: operation, submission_id: submission } = command.payload;
		let script: Script;
		if (instructions.startsWith(WORK_MARK)) {
			script = JSON.parse(instructions.slice(WORK_MARK.length)) as Script;
			control = script.control ?? control;
		} else if (operation === "recheck" && submission !== undefined && control !== undefined) {
			const file = join(control, submission + ".json");
			await fileExists(file);
			script = JSON.parse(readFileSync(file, "utf8")) as Script;
		} else continue;
		const out = await next(messages, script, (step) => step.tool === "zgw_work_report" ? { command_seq: command.command_seq } : {});
		if (out !== null) return out;
	}
	return say("ok");
}

Bun.serve({
	port, hostname: "127.0.0.1", idleTimeout: 0,
	async fetch(req) {
		if (new URL(req.url).pathname !== "/v1/chat/completions") return new Response("not found", { status: 404 });
		const body = await req.json() as { messages?: Message[] };
		return new Response(await reply(body.messages ?? []) + usage + "data: [DONE]\n\n", { headers: { "content-type": "text/event-stream" } });
	},
});
console.log("fake model listening on " + port);
