import { appendFileSync } from "node:fs";

export {};
// Scripted local provider for test/contract/agent-tool-aside-hold.contract.test.ts (no paid or subscription model).
// A user turn asks for zgw_aside once; a held result is answered WAITING; the managed continuation is answered FINAL:<result>.
type Message = { readonly role: string; readonly content?: unknown };
type Body = { readonly messages: readonly Message[]; readonly tools?: readonly { readonly function?: { readonly name?: string } }[] };
const text = (message: Message | undefined): string => {
	if (typeof message?.content === "string") return message.content;
	return Array.isArray(message?.content) ? message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n") : "";
};
const chunk = (delta: object, finish: string | null) =>
	`data: ${JSON.stringify({ id: "aside-hold", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const respond = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
const say = (content: string) => respond(chunk({ role: "assistant", content }, null) + chunk({}, "stop"));

/**
 * Agent isolation todo 20: `ASIDE_SEQ {"tag","calls":[...],"control"?}` makes the zgw_aside calls of `calls` one after another in one
 * turn, then answers FINAL:<results>. A string value may name an earlier result: "$tab:<text>" the handle of the last listed tab whose
 * address contains <text>, "$opened" the last opened work tab, "$handle" the last result's tab, "$rev" the last snapshotRevision. With
 * `control`, the model asks <control>/step before each call, so the test acts at an exact step.
 */
type SeqSpec = { readonly tag: string; readonly calls: readonly Record<string, string>[]; readonly control?: string };
function seqValue(value: string, results: readonly Record<string, unknown>[]): string {
	const last = (has: (result: Record<string, unknown>) => boolean) => [...results].reverse().find(has);
	if (value.startsWith("$tab:")) {
		const tabs = (last((result) => Array.isArray(result.tabs))?.tabs ?? []) as { targetHandle: string; url: string }[];
		return tabs.find((tab) => tab.url.includes(value.slice(5)))?.targetHandle ?? "missing";
	}
	if (value === "$opened") return String(last((result) => result.background !== undefined)?.targetHandle ?? "missing");
	if (value === "$handle") return String(last((result) => typeof result.targetHandle === "string")?.targetHandle ?? "missing");
	if (value === "$rev") return String(last((result) => typeof result.snapshotRevision === "string")?.snapshotRevision ?? "missing");
	return value;
}

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1" }] });
		const body = await request.json() as Body;
		const last = body.messages.at(-1);
		const tools = (body.tools ?? []).map((tool) => tool.function?.name ?? "");
		const daily = body.messages.filter((message) => message.role === "system" || message.role === "developer").some((message) => text(message).includes("notes/daily/YYYY-MM-DD.md"));
		const systemSeen = body.messages.some((message) => (message.role === "system" || message.role === "developer") && text(message).includes("ROLE_FIXTURE"));
		let kind: string;
		let response: Response;
		const seqAt = body.messages.map((message) => message.role === "user" && text(message).includes("ASIDE_SEQ ")).lastIndexOf(true);
		if (seqAt >= 0) {
			const prompt = text(body.messages[seqAt]);
			const spec = JSON.parse(prompt.slice(prompt.indexOf("ASIDE_SEQ ") + "ASIDE_SEQ ".length)) as SeqSpec;
			const results = body.messages.slice(seqAt + 1).filter((message) => message.role === "tool").map((message) => {
				try { return JSON.parse(text(message)) as Record<string, unknown>; } catch { return {}; }
			});
			const step = results.length;
			const next = spec.calls[step];
			if (next) {
				if (spec.control) await fetch(`${spec.control}/step?tag=${encodeURIComponent(spec.tag)}&k=${step}`);
				kind = "call";
				const args = Object.fromEntries(Object.entries(next).map(([key, value]) => [key, seqValue(value, results)]));
				response = respond(chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${spec.tag}_${step}`, type: "function",
					function: { name: "zgw_aside", arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls"));
			} else {
				kind = "final";
				response = say(`FINAL:${JSON.stringify(results)}`);
			}
			if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({ kind, tools: [], daily: false, systemSeen: false, last: text(last).slice(0, 2000) })}\n`);
			return response;
		}
		// ASIDE_ACT: open a work tab, read it, then click its first element.
		const act = body.messages.some((message) => message.role === "user" && text(message).includes("ASIDE_ACT"));
		const handle = /"targetHandle":"(ash_[^"]+)"/.exec(text(last))?.[1];
		const revision = /"snapshotRevision":"([0-9a-f]+)"/.exec(text(last))?.[1];
		const call = (id: string, args: object) => respond(chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function",
			function: { name: "zgw_aside", arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls"));
		// ASIDE_LIST: list the open tabs, then read the first listed one (tool unit: no owner tab picker).
		const list = body.messages.some((message) => message.role === "user" && text(message).includes("ASIDE_LIST"));
		if (list && last?.role === "tool" && handle && text(last).includes("\"tabs\"")) {
			kind = "call";
			response = call("call_list_2", { operation: "read", targetHandle: handle });
		} else if (list && last?.role !== "tool" && text(last).includes("ASIDE_LIST")) {
			kind = "call";
			response = call("call_list_1", { operation: "list_tabs" });
		} else if (act && last?.role === "tool" && handle && revision && !text(last).includes("action_confirmation_pending")) {
			kind = "call";
			response = call("call_act_3", { operation: "click", targetHandle: handle, snapshotRevision: revision, ref: "e0" });
		} else if (act && last?.role === "tool" && handle && text(last).includes("\"origin\"")) {
			kind = "call";
			response = call("call_act_2", { operation: "read", targetHandle: handle });
		} else if (last?.role === "tool") {
			kind = "waiting";
			response = say(`WAITING:${text(last)}`);
		} else if (text(last).includes("[agent_tool_permission]")) {
			const payload = JSON.parse(text(last).slice(text(last).indexOf("{"))) as { result?: unknown };
			const opened = String(payload.result);
			const openedHandle = /"targetHandle":"(ash_[^"]+)"/.exec(opened)?.[1];
			// ASIDE_GROW: the work tab the owner allowed is open; reading it needs an operation the grant does not name yet (C7).
			if (body.messages.some((message) => message.role === "user" && text(message).includes("ASIDE_GROW")) && openedHandle && opened.includes("\"origin\"") && !opened.includes("snapshotRevision")) {
				kind = "call";
				response = call("call_grow_2", { operation: "read", targetHandle: openedHandle });
			} else {
				kind = "final";
				response = say(`FINAL:${opened}`);
			}
		} else if (text(last).includes("ASIDE_GROW")) {
			kind = "call";
			response = call("call_grow_1", { operation: "open_owned", url: "https://example.com/" });
		} else if (text(last).includes("ASIDE_ACT")) {
			kind = "call";
			response = call("call_act_1", { operation: "open_owned", url: "https://example.com/" });
		} else if (text(last).includes("ASIDE_PROBE")) {
			kind = "call";
			const args = JSON.stringify({ operation: "open_owned", url: "https://example.com/" });
			response = respond(chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_aside_1", type: "function", function: { name: "zgw_aside", arguments: args } }] }, null) +
				chunk({}, "tool_calls"));
		} else if (text(last).includes("ASIDE_READ")) {
			kind = "call";
			const args = JSON.stringify({ operation: "read" });
			response = respond(chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_aside_2", type: "function", function: { name: "zgw_aside", arguments: args } }] }, null) +
				chunk({}, "tool_calls"));
		} else {
			kind = "other";
			response = say("OK");
		}
		if (process.env.FAKE_MODEL_LOG) appendFileSync(process.env.FAKE_MODEL_LOG, `${JSON.stringify({ kind, tools, daily, systemSeen, last: text(last).slice(0, 2000) })}\n`);
		return response;
	},
});
console.log("aside hold fake model listening");
