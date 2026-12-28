// Work 3733c3bb fake model for the cleanup notice contract (test/contract/update-cleanup.contract.test.ts).
// The newest user messages pick the move:
// - "UC_REMEMBER <sentence>": writes the sentence into main's memory (system/watch.md) with the memory tool, then "UC_SAVED";
// - the gateway's cleanup notice: deletes that memory with the memory tool, then "UC_TIDIED". POST /__control/notice/fail answers the
//   next notice with an error instead, and /__control/notice/hold keeps it waiting until /__control/release (GET /__control/entered);
// - "UC_SAY <word>": "UC_SAID <word>"; anything else: "UC_OK".
// Every request is one JSON line in FAKE_MODEL_LOG: { notice } holds the notice's text when the request answers one.
import { appendFileSync } from "node:fs";

export {};

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

let mode: "tidy" | "fail" | "hold" = "tidy";
let entered = Promise.withResolvers<void>();
let released = Promise.withResolvers<void>();

function text(message: Message | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "uc", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "uc", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const stream = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (content: string) => stream(chunk({ role: "assistant", content }) + chunk({}, "stop"));
const memory = (id: string, args: unknown) => stream(chunk({ role: "assistant",
	tool_calls: [{ index: 0, id, type: "function", function: { name: "memory", arguments: JSON.stringify(args) } }] }) + chunk({}, "tool_calls"));

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const url = new URL(request.url);
		const wanted = /^\/__control\/notice\/(tidy|fail|hold)$/.exec(url.pathname)?.[1];
		if (wanted) {
			mode = wanted as typeof mode;
			entered = Promise.withResolvers<void>();
			released = Promise.withResolvers<void>();
			return Response.json({ mode });
		}
		if (url.pathname === "/__control/entered") {
			await entered.promise;
			return Response.json({ entered: true });
		}
		if (url.pathname === "/__control/release") {
			released.resolve();
			return Response.json({ released: true });
		}
		if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const { messages = [], tools } = (await request.json()) as { readonly messages?: Message[]; readonly tools?: unknown[] };
		if (!tools?.length) return answer("<summary>UC summary.</summary>");
		const fresh: string[] = [];
		let i = messages.length - 1;
		while (i >= 0 && messages[i]!.role !== "user") i--;
		for (; i >= 0 && messages[i]!.role === "user"; i--) fresh.unshift(text(messages[i]));
		const latest = fresh.join("\n");
		// The engine leaves a failed answer out of the next request and joins the notice with the owner's next message: the later one is asked now.
		const noticeAt = latest.lastIndexOf('{"notification_id"');
		const notice = noticeAt > latest.search(/UC_(?:SAY|REMEMBER) (?![\s\S]*UC_(?:SAY|REMEMBER) )/) ? latest.slice(noticeAt).split("\n")[0]! : null;
		if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({ notice })}\n`);
		const id = `uc_${messages.filter((message) => message.role === "user").length}`;
		const done = messages.some((message) => message.role === "tool" && message.tool_call_id === id);
		if (notice !== null) {
			const now = mode;
			if (now === "fail") {
				mode = "tidy";
				return Response.json({ error: { message: "uc refused", type: "invalid_request_error" } }, { status: 400 });
			}
			if (now === "hold" && !done) {
				entered.resolve();
				await released.promise;
			}
			return done ? answer("UC_TIDIED") : memory(id, { command: "delete", file_path: "system/watch.md", reason: "the gateway watches works now" });
		}
		const sentence = /UC_REMEMBER ([^\n]+)/.exec(latest)?.[1];
		if (sentence) {
			return done ? answer("UC_SAVED") : memory(id, { command: "create", file_path: "system/watch.md", description: "Long works", file_text: `${sentence}\n`,
				reason: "contract", source: "agent" });
		}
		const word = /UC_SAY (\w+)/.exec(latest)?.[1];
		return answer(word ? `UC_SAID ${word}` : "UC_OK");
	},
});

console.log("update cleanup fake model listening");
