// Fake model for the sub-task rule contract. The test sends a parent session "SUBRULES_PARENT <id> <base64 JSON {name, args}>";
// the parent makes exactly that tool call once and then answers. A sub-task is recognized by "SUBRULES_CHILD <id>" in its
// prompt, or "SUBRULES_LATER <id>" in a later message. Every sub-task request is kept under its newest id. A sub-task whose
// prompt also holds a SUBRULES_PARENT part after its own mark makes that call too; any other only answers. The answer to a sub-task whose id starts
// with "hold-" never comes; when the engine gives the request up, that is kept under "gone/<id>".
// "after/<id>" is what each request holds behind the result of that parent call.
export {};

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };

function latch() {
	const seen: string[] = [];
	return { seen, first: Promise.withResolvers<void>() };
}
const latches = new Map<string, ReturnType<typeof latch>>();
function at(key: string): ReturnType<typeof latch> {
	const found = latches.get(key) ?? latch();
	latches.set(key, found);
	return found;
}
function keep(key: string, value: string): void {
	at(key).seen.push(value);
	at(key).first.resolve();
}

function text(message: Message | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}
function chunk(delta: unknown, finish: string | null = null): string {
	return `data: ${JSON.stringify({ id: "subrules", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const usage = `data: ${JSON.stringify({ id: "subrules", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
const stream = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const answer = (content: string) => stream(chunk({ role: "assistant", content }) + chunk({}, "stop"));

Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.FAKE_MODEL_PORT),
	idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		// Answers once the first request of that sub-task, or the result of that parent call, is here, or a held request was given up.
		const control = /^\/__control\/((?:child|result|gone|after)\/[a-z0-9-]+)$/.exec(path);
		if (control) {
			const entry = at(control[1]!);
			await entry.first.promise;
			return Response.json(entry.seen);
		}
		if (path === "/__control/ids") return Response.json([...latches].filter(([, entry]) => entry.seen.length > 0).map(([key]) => key));
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = (await request.json()) as { readonly messages?: Message[]; readonly tools?: unknown[] };
		if (!body.tools?.length) return answer("<summary>Sub-task rule fixture.</summary>");
		const messages = body.messages ?? [];
		const users = messages.filter((message) => message.role === "user").map(text);
		const all = users.join("\n");
		// A parent may read about its sub-tasks in a notice, so the first mark decides whose session this is.
		if (/SUBRULES_(PARENT|CHILD) /.exec(all)?.[1] === "CHILD") {
			const id = [...all.matchAll(/SUBRULES_(?:CHILD|LATER) ([a-z0-9-]+)/g)].at(-1)![1]!;
			keep(`child/${id}`, all);
			if (id.startsWith("hold-")) {
				await new Promise<void>((resolve) => request.signal.addEventListener("abort", () => resolve(), { once: true }));
				keep(`gone/${id}`, "");
				return answer("");
			}
		}
		const parent = [...all.matchAll(/SUBRULES_PARENT ([a-z0-9-]+) (\S+)/g)].at(-1);
		if (parent) {
			const [, id, call] = parent as unknown as [string, string, string];
			const callId = `subrules_${id.replaceAll("-", "_")}`;
			const result = messages.find((message) => message.role === "tool" && message.tool_call_id === callId);
			if (result) {
				keep(`result/${id}`, text(result));
				keep(`after/${id}`, messages.slice(messages.indexOf(result) + 1).map(text).join("\n"));
				return answer("SUBRULES_READY");
			}
			const { name, args } = JSON.parse(Buffer.from(call, "base64").toString("utf8")) as { name: string; args: unknown };
			return stream(chunk({ role: "assistant", tool_calls: [{ index: 0, id: callId, type: "function", function: { name, arguments: JSON.stringify(args) } }] }) + chunk({}, "tool_calls"));
		}
		return answer("Fixture sub-task answered.");
	},
});

console.log("fake model listening: sub-task rules");
