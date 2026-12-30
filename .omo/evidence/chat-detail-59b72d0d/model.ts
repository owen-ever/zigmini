// Work 59b72d0d: the fake model of chat-detail-qa.ts (HarnessOptions.modelFixture). It answers the texts of talk.ts the way an agent does: one step
// after the other, then an answer in pieces. Two files in DETAIL_GATES hold it: "tool" keeps a held step running (talk.ts), "answer" keeps the
// answer half written until the file is gone.
import { appendFileSync, existsSync } from "node:fs";
import { isSummaryRequest } from "../../../test/fixtures/summary-request.ts";
import { TALK, type Script } from "./talk.ts";

interface Message { readonly role: string; readonly content?: unknown; readonly tool_calls?: readonly unknown[] }
const textOf = ({ content }: Message): string => typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => typeof part?.text === "string" ? part.text : "").join("\n") : "";
const scripts: readonly Script[] = Object.values(TALK).flatMap(({ main, work, more, short }) => [main, work, more, short]);
const PING = "ZGW_TEST_MAIN_PING ";
const chunk = (delta: object, finish: string | null = null) => `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const usage = `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
let calls = 0;

/** The answer to a request, piece by piece. */
async function* reply(messages: readonly Message[]): AsyncGenerator<string> {
	const last = (is: (text: string) => boolean) => messages.findLastIndex((message) => message.role === "user" && is(textOf(message)));
	const asked = last((text) => scripts.some(({ ask }) => text.includes(ask))), pinged = last((text) => text.includes(PING));
	if (asked < 0 || pinged > asked) {
		yield chunk({ role: "assistant", content: pinged < 0 ? "OK" : textOf(messages[pinged]!).split(PING)[1]! });
		yield chunk({}, "stop");
		return;
	}
	const text = textOf(messages[asked]!), script = scripts.find(({ ask }) => text.includes(ask))!, since = messages.slice(asked + 1);
	// A later notice of the gateway: the text above is answered already.
	if (since.some((message) => message.role === "assistant" && !message.tool_calls?.length && textOf(message).startsWith(script.end.slice(0, 10)))) {
		yield chunk({ role: "assistant", content: "OK" });
		yield chunk({}, "stop");
		return;
	}
	// A work says that the instruction is done before it answers, so the gateway asks it for nothing more.
	const seq = Number(/"command_seq":(\d+)/.exec(text)?.[1]);
	const steps = [...script.steps, ...(seq ? [{ name: "zgw_work_report", args: { kind: "completed", scope: "instruction", command_seq: seq, summary: script.end.split("\n")[0]!, details: {} } }] : [])];
	const next = steps[since.filter((message) => message.role === "tool").length];
	if (next) {
		if (script.say && next === steps[0]) yield chunk({ role: "assistant", content: script.say });
		yield chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${process.pid}_${++calls}`, type: "function", function: { name: next.name, arguments: JSON.stringify(next.args) } }] });
		yield chunk({}, "tool_calls");
		return;
	}
	const words = script.end.split(/(?<= )/);
	for (const [at, word] of words.entries()) {
		yield chunk(at === 0 ? { role: "assistant", content: word } : { content: word });
		await Bun.sleep(12);
		while (at === Math.floor(words.length / 2) && existsSync(`${process.env.DETAIL_GATES}/answer`)) await Bun.sleep(20);
	}
	yield chunk({}, "stop");
}

const port = Number(process.env.FAKE_MODEL_PORT);
Bun.serve({
	port, hostname: "127.0.0.1", idleTimeout: 0,
	async fetch(request) {
		if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		const body = await request.json() as { messages?: Message[]; tools?: { function?: { name?: string } }[]; tool_choice?: string; stream?: boolean };
		const messages = body.messages ?? [];
		if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({ at: Date.now(), toolChoice: body.tool_choice ?? null, stream: body.stream ?? null, count: messages.length, roles: messages.map(({ role }) => role),
			userMessages: messages.filter(({ role }) => role === "user").map(textOf), system: "", customTypes: [], workUpdateNotificationIds: [], tools: (body.tools ?? []).flatMap((tool) => tool.function?.name ?? []) })}\n`);
		const pieces = isSummaryRequest(body.tool_choice, messages) ? (async function* () { yield chunk({ role: "assistant", content: "<summary>The photos are sorted.</summary>" }); yield chunk({}, "stop"); })() : reply(messages);
		return new Response(new ReadableStream({
			async start(controller) {
				const send = (text: string) => controller.enqueue(new TextEncoder().encode(text));
				try {
					for await (const piece of pieces) send(piece);
					send(`${usage}data: [DONE]\n\n`);
					controller.close();
				} catch { /* The engine closed the request. */ }
			},
		}), { headers: { "content-type": "text/event-stream" } });
	},
});
console.log(`fake model listening on ${port}`);
