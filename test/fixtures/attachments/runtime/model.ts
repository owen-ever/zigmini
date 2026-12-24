// Scripted remote model. Only the provider reply is scripted: what the model "read" is whatever the real tool returned,
// and it is logged here from the actual outbound request, so a canned final answer can never count as a read.
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import { isSummaryRequest } from "../../summary-request.ts";

const port = Number(process.env.FAKE_MODEL_PORT);
const logPath = process.env.FAKE_MODEL_LOG;
const MARKER = "T11_SCRIPT ";
export const FINAL = "T11_TURN_END";

type Part = Record<string, unknown>;
interface Message { role: string; text: string; toolCallId?: string; toolName?: string }
interface Op { id?: string; view?: "text" | "pages" }
interface Script { reads?: Op[]; hold?: string; calls?: { name: string; args: unknown }[] }

type Held = ReturnType<typeof Promise.withResolvers<void>>;
const gates = new Map<string, { entered: Held; released: Held }>();
const gate = (id: string) => {
	const known = gates.get(id);
	if (known) return known;
	const made = { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() };
	gates.set(id, made);
	return made;
};
const sha = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");

/** Bytes are replaced by their digest and size so the log proves what left the engine without storing the payload. */
function digestBytes(value: unknown): unknown {
	if (typeof value === "string") {
		const inline = /^data:([a-z]+\/[a-z0-9.+-]+);base64,(.*)$/s.exec(value);
		if (inline) {
			const bytes = Buffer.from(inline[2] ?? "", "base64");
			return { inlineMime: inline[1], sha256: sha(bytes), bytes: bytes.length };
		}
		return value;
	}
	if (Array.isArray(value)) return value.map(digestBytes);
	if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, digestBytes(v)]));
	return value;
}
function partsText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return (content as Part[]).filter(part => typeof part.text === "string").map(part => String(part.text)).join("\n");
}
function normalized(body: Record<string, unknown>): Message[] {
	if (Array.isArray(body.messages)) return (body.messages as Part[]).map(m => ({ role: String(m.role), text: partsText(m.content), ...(m.tool_call_id ? { toolCallId: String(m.tool_call_id) } : {}) }));
	return ((body.input ?? []) as Part[]).flatMap<Message>(item => {
		if (item.type === "function_call_output") return [{ role: "tool", text: partsText(item.output), toolCallId: String(item.call_id) }];
		if (item.role) return [{ role: String(item.role), text: partsText(item.content) }];
		return [];
	});
}
function chatStream(calls: { id: string; name: string; args: unknown }[], text: string): string {
	const chunk = (delta: Part, finish: string | null) => `data: ${JSON.stringify({ id: "t11", object: "chat.completion.chunk", created: 0, model: "fixture", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
	const usage = `data: ${JSON.stringify({ id: "t11", object: "chat.completion.chunk", created: 0, model: "fixture", choices: [], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\n`;
	const reply = calls.length
		? chunk({ role: "assistant", tool_calls: calls.map((call, index) => ({ index, id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } })) }, null) + chunk({}, "tool_calls")
		: chunk({ role: "assistant", content: text }, null) + chunk({}, "stop");
	return `${reply}${usage}data: [DONE]\n\n`;
}
function responsesStream(calls: { id: string; name: string; args: unknown }[], text: string): string {
	const output = calls.length
		? calls.map(call => ({ type: "function_call", id: `fc_${call.id}`, call_id: call.id, name: call.name, arguments: JSON.stringify(call.args), status: "completed" }))
		: [{ type: "message", id: "msg_t11", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }];
	const events = [
		...output.flatMap((item, index) => [{ type: "response.output_item.added", output_index: index, item }, { type: "response.output_item.done", output_index: index, item }]),
		{ type: "response.completed", response: { id: "resp_t11", status: "completed", output, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
	];
	return events.map(event => `data: ${JSON.stringify(event)}\n\n`).join("");
}
/** The next read follows the cursor the real tool returned; a failed read simply moves on to the next planned read. */
function nextCall(messages: Message[], markerAt: number, script: Script) {
	const header = messages[markerAt]?.text ?? "";
	const listed = /\[첨부 문서:[^\n]*\n(\[.*\])\n/.exec(header);
	const attached: { attachmentId: string }[] = listed ? JSON.parse(listed[1] ?? "[]") : [];
	const planned: Op[] = script.reads ?? attached.map(row => ({ id: row.attachmentId }));
	const ops: Required<Op>[] = planned.map((op, index) => ({ id: op.id ?? attached[index]?.attachmentId ?? "", view: op.view ?? "text" }));
	const results = messages.slice(markerAt + 1).filter(message => message.role === "tool");
	let index = 0;
	let cursor: string | undefined;
	for (const result of results) {
		cursor = /"nextCursor":"([^"]+)"/.exec(result.text.split("\n")[0] ?? "")?.[1];
		if (cursor === undefined) index += 1;
	}
	const op = ops[index];
	if (!op) return null;
	return { id: `t11_${markerAt}_${results.length}`, name: "zgw_attachment_read", args: { attachmentId: op.id, view: op.view, ...(cursor ? { cursor } : {}) } };
}

Bun.serve({
	port, hostname: "127.0.0.1", idleTimeout: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const control = /^\/__control\/(entered|release)\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
		if (control) {
			const held = gate(control[2] ?? "");
			if (control[1] === "entered") await held.entered.promise; else held.released.resolve();
			return Response.json({ ok: true });
		}
		if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [] });
		const body = await req.json() as Record<string, unknown>;
		if (logPath) appendFileSync(logPath, `${JSON.stringify({ at: Date.now(), path: url.pathname, body: digestBytes(body) })}\n`);
		const responses = url.pathname.endsWith("/responses");
		if (isSummaryRequest(body.tool_choice, normalized(body))) {
			const summary = "<task-intent>Continue the isolated fixture.</task-intent><summary>Isolated fixture summary without document bytes.</summary>";
			return new Response(responses ? responsesStream([], summary) : chatStream([], summary), { headers: { "content-type": "text/event-stream" } });
		}
		const stream = (calls: { id: string; name: string; args: unknown }[], text: string) => new Response(responses ? responsesStream(calls, text) : chatStream(calls, text), { headers: { "content-type": "text/event-stream" } });
		const messages = normalized(body);
		let markerAt = -1;
		messages.forEach((message, index) => { if (message.role === "user" && message.text.includes(MARKER)) markerAt = index; });
		if (markerAt < 0) return stream([], FINAL);
		const line = (messages[markerAt]?.text ?? "").split("\n").find(row => row.startsWith(MARKER)) ?? `${MARKER}{}`;
		const script = JSON.parse(line.slice(MARKER.length)) as Script;
		if (script.hold) {
			const held = gate(script.hold);
			held.entered.resolve();
			await held.released.promise;
		}
		const scripted = script.calls?.[messages.slice(markerAt + 1).filter(message => message.role === "tool").length];
		const call = script.calls ? (scripted ? { id: `t11_call_${markerAt}_${messages.length}`, ...scripted } : null) : nextCall(messages, markerAt, script);
		return stream(call ? [call] : [], FINAL);
	},
});
console.log("fake model listening");
