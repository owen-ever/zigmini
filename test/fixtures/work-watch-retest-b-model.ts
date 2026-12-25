import { appendFileSync } from "node:fs";
import { isSummaryRequest } from "./summary-request.ts";

// Bugs 669, 670 and 673 (work 29415ff1): the scripted model of the real-engine reproductions in
// test/contract/work-watch-retest-b.contract.test.ts. It serves main and the work sessions of one isolated gateway, bridge and
// engine. The gate control and the stream format are copied from test/fixtures/fake-model.ts, which other workers change.
//
// Work behaviors, chosen by the instructions of the work's start command:
// - retest:hold-silent:<gate>: the first model call of the start command waits until the test releases <gate>, then ends the turn
//   with text and no zgw_work_report. Every later command of the work (the watcher's status requests) also ends with text only.
// - retest:wait-error:<flag file>: the first call reports `waiting` and starts a background shell command that ends when the test
//   creates <flag file> in the work folder; the next call is a provider error (not retried); any call after that is a good reply.
// Main: every main turn (work update notices, decision commands) ends with text.

const port = Number(process.env.FAKE_MODEL_PORT ?? 18994);
const logPath = process.env.FAKE_MODEL_LOG;

type ChatMessage = { role: string; content?: unknown; tool_call_id?: string };
type Gate = {
	entered: ReturnType<typeof Promise.withResolvers<void>>;
	released: ReturnType<typeof Promise.withResolvers<void>>;
	count: number;
};
const gates = new Map<string, Gate>();
const errored = new Set<string>();

function messageText(message: ChatMessage | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}

function chunk(delta: Record<string, unknown>, finish: string | null): string {
	return `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}

const usage = `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;

function text(content: string): string {
	return chunk({ role: "assistant", content }, null) + chunk({}, "stop");
}

function tools(calls: { id: string; name: string; args: unknown }[]): string {
	return chunk({
		role: "assistant",
		tool_calls: calls.map((call, index) => ({ index, id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } })),
	}, null) + chunk({}, "tool_calls");
}

function stream(body: string): Response {
	return new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
}

async function pass(id: string): Promise<void> {
	const gate = gates.get(id);
	if (!gate) return;
	gate.count++;
	gate.entered.resolve();
	await gate.released.promise;
}

type WorkCommand = { command_id: string; command_seq: number; payload: { instructions?: string; watcher?: string } };

/** The background command of wait-error, through the shell tool the engine offers (directly, or inside its eval tool). */
function backgroundCall(offered: readonly string[], id: string, flag: string): { id: string; name: string; args: unknown } {
	const command = `until [ -f ${JSON.stringify(flag)} ]; do sleep 0.2; done; echo RETEST_BACKGROUND_DONE`;
	if (offered.includes("bash")) return { id, name: "bash", args: { command, run_in_background: true } };
	return { id, name: "eval", args: { language: "js", summary: "start the background wait",
		code: `return await tool.bash({ command: ${JSON.stringify(command)}, run_in_background: true });` } };
}

Bun.serve({
	port,
	hostname: "127.0.0.1",
	idleTimeout: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const control = /^\/__control\/(hold|entered|release)\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
		if (control) {
			const [, operation, id] = control as unknown as [string, string, string];
			if (operation === "hold" && req.method === "POST") {
				if (gates.has(id)) return Response.json({ error: "gate_exists" }, { status: 409 });
				gates.set(id, { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>(), count: 0 });
				return Response.json({ held: id });
			}
			const gate = gates.get(id);
			if (!gate) return Response.json({ error: "gate_missing" }, { status: 404 });
			if (operation === "entered" && req.method === "GET") {
				await gate.entered.promise;
				return Response.json({ entered: id, count: gate.count });
			}
			if (operation === "release" && req.method === "POST") {
				gate.released.resolve();
				return Response.json({ released: id, count: gate.count });
			}
			return Response.json({ error: "invalid_control" }, { status: 400 });
		}
		if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		const body = (await req.json().catch(() => ({}))) as { messages?: ChatMessage[]; tools?: { function?: { name?: string } }[]; tool_choice?: string };
		const messages = body.messages ?? [];
		const offered = (body.tools ?? []).flatMap((tool) => tool.function?.name ?? []);
		if (isSummaryRequest(body.tool_choice, body.messages ?? [])) return stream(text("<summary>Continue the retest fixture.</summary>"));

		let markerIndex = -1;
		let marker = "";
		let start: WorkCommand | null = null;
		for (let index = 0; index < messages.length; index++) {
			const message = messages[index];
			if (message?.role !== "user") continue;
			for (const line of messageText(message).split("\n")) {
				if (line.startsWith("ZGW_WORK_COMMAND ") || line.startsWith("ZGW_DECISION_COMMAND ") || line.startsWith('{"update_ids":')) {
					markerIndex = index;
					marker = line;
				}
				if (line.startsWith("ZGW_WORK_COMMAND ") && start === null) start = JSON.parse(line.slice("ZGW_WORK_COMMAND ".length)) as WorkCommand;
			}
		}
		const results = messages.slice(markerIndex + 1).filter((message) => message.role === "tool");
		const kind = marker.startsWith("ZGW_WORK_COMMAND ") ? "work" : marker.startsWith("ZGW_DECISION_COMMAND ") ? "decision" : marker ? "notice" : "other";
		if (logPath) appendFileSync(logPath, `${JSON.stringify({ at: Date.now(), kind, tools: offered, results: results.length,
			instructions: start?.payload.instructions ?? null, count: messages.length })}\n`);

		if (kind === "work" && start) {
			const command = JSON.parse(marker.slice("ZGW_WORK_COMMAND ".length)) as WorkCommand;
			const instructions = start.payload.instructions ?? "";
			const hold = /^retest:hold-silent:([A-Za-z0-9_-]+)$/.exec(instructions)?.[1];
			const flag = /^retest:wait-error:([A-Za-z0-9_.-]+)$/.exec(instructions)?.[1];
			if (command.payload.watcher === "status_request") return stream(text(`RETEST_WORK_SILENT ${command.command_id}`));
			if (hold) {
				if (results.length === 0) await pass(hold);
				return stream(text(`RETEST_WORK_SILENT ${command.command_id}`));
			}
			if (flag) {
				const suffix = command.command_id.replaceAll("-", "");
				if (results.length === 0) {
					return stream(tools([
						{ id: `rw_${suffix}`, name: "zgw_work_report", args: { kind: "waiting", command_seq: command.command_seq, summary: "Waiting for the background command", details: {} } },
						backgroundCall(offered, `rb_${suffix}`, flag),
					]));
				}
				if (!errored.has(command.command_id)) {
					errored.add(command.command_id);
					return Response.json({ error: { message: "fixture-no-retry: provider refused public fixture", type: "invalid_request_error" } }, { status: 400 });
				}
				return stream(text(`RETEST_RECOVERED ${command.command_id}`));
			}
			return stream(text(`RETEST_UNKNOWN_WORK ${command.command_id}`));
		}
		if (kind === "notice") return stream(text("RETEST_MAIN_NOTED"));
		if (kind === "decision") return stream(text("RETEST_DECISION_RECEIVED"));
		return stream(text("RETEST_MAIN_IDLE"));
	},
});

console.log(`fake model listening on ${port}`);

export {};
