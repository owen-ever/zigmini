import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { isSummaryRequest } from "./summary-request.ts";

const port = Number(process.env.FAKE_MODEL_PORT ?? 18994);
const logPath = process.env.FAKE_MODEL_LOG;

type ChatMessage = { role: string; content?: unknown; tool_call_id?: string; customType?: string };

type Gate = {
	entered: ReturnType<typeof Promise.withResolvers<void>>;
	released: ReturnType<typeof Promise.withResolvers<void>>;
	/** Bug 311: resolves when the client of a held request closed its connection (its process is gone). */
	closed: ReturnType<typeof Promise.withResolvers<void>>;
	count: number;
};
const gates = new Map<string, Gate>();

function messageText(message: ChatMessage | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}

function toolStream(calls: { id: string; name: string; args: unknown }[]): string {
	return chunk({
		role: "assistant",
		tool_calls: calls.map((call, index) => ({
			index, id: call.id, type: "function",
			function: { name: call.name, arguments: JSON.stringify(call.args) },
		})),
	}, null) + chunk({}, "tool_calls");
}


function chunk(delta: Record<string, unknown>, finish: string | null): string {
	const body = {
		id: "fake",
		object: "chat.completion.chunk",
		created: 0,
		model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: finish }],
	};
	return `data: ${JSON.stringify(body)}\n\n`;
}

const usage = `data: ${JSON.stringify({
	id: "fake",
	object: "chat.completion.chunk",
	created: 0,
	model: "fake-1",
	choices: [],
	usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
})}\n\n`;

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The fake model learns durable IDs through the real scoped tool result. */
/**
 * Bug 704: a work that starts a background command and a cell that outlives its foreground window (or, for `watch`, only a persistent
 * watch), ends its turn and goes on when their notices come. Each notice gets one file write (did the turn run a tool?) and one progress report.
 */
function backgroundWork(after: readonly ChatMessage[], kind: string, dir: string, seq: number, compacted = false): string {
	const done = (id: string) => after.some((message) => message.role === "tool" && message.tool_call_id === id);
	const cell = (id: string, summary: string, code: string) => toolStream([{ id, name: "eval", args: { language: "js", summary, code,
		...(existsSync(`${dir}/no-detach`) ? { on_timeout: "error", timeout: 280 } : {}) } }]);
	const wait = `${kind === "command" || kind === "paired" ? `echo $$ > ${dir}/command.pid; trap 'echo TERM > ${dir}/command.term; exit 0' TERM; ` : ""}i=0; while [ ! -e ${dir}/release-command ] && [ $i -lt 1200 ]; do i=$((i+1)); echo $i >> ${dir}/command.ticks; sleep 0.1; done; echo ended > ${dir}/command.done`;
	if (kind === "steps") {
		const id = (index: number) => `${dir.endsWith("/main") ? "main" : "bg"}_step_${index}`;
		const stepCode = (step: number) => `const fs = await import("node:fs"); fs.appendFileSync(${JSON.stringify(`${dir}/steps`)}, "${step} " + Date.now() + "\\n");
await Bun.sleep(300); while (fs.existsSync(${JSON.stringify(`${dir}/hold-tool-${step}`)})) await Bun.sleep(20); print("STEP ${step}")`;
		// After a compaction the older results are gone from the messages; the steps file says which steps ran.
		const ran = compacted && existsSync(`${dir}/steps`) ? readFileSync(`${dir}/steps`, "utf8").trim().split("\n").length : 0;
		const next = Array.from({ length: 100 }, (_, index) => index + 1).find((index) => index > ran && !done(id(index)));
		// The newest result belongs to a call that never ran: a move to another engine withdrew its permission request. Call it again.
		const last = after.reduce((found, message, index) => message.role === "tool" ? index : found, -1);
		const withdrawn = after.slice(last + 1).some((message) => message.role === "user" && messageText(message).includes("had not started and did nothing"));
		if (withdrawn && next !== undefined && next > 1) return cell(`${id(next - 1)}_again`, `step ${next - 1} again`, stepCode(next - 1));
		return next === undefined ? chunk({ role: "assistant", content: "ZGW_BG_STEPS_DONE" }, null) + chunk({}, "stop")
			: cell(id(next), `step ${next}`, stepCode(next));
	}
	if (kind === "kill" || kind === "kill-watch") return done("bg_kill") ? chunk({ role: "assistant", content: "ZGW_BG_KILLED" }, null) + chunk({}, "stop")
		: cell("bg_kill", "stop the command", `print(JSON.stringify(await tool.kill_bash({ bash_id: ${JSON.stringify(kind === "kill" ? "bash_1" : readFileSync(`${dir}/watch.id`, "utf8"))} })))`);
	if ((kind === "watch" || (kind === "paired" && done("bg_command"))) && !done("bg_watch")) return cell("bg_watch", "start the watch", `const watch = await tool.monitor({ description: "bug 704 watch", persistent: true,
		filter: "WATCH_FIRED", command: ${JSON.stringify(`echo $$ > ${dir}/watch.pid; echo started >> ${dir}/watch.starts; until [ -e ${dir}/release-watch ]; do sleep 0.1; done; echo WATCH_FIRED; sleep 60`)} });
await Bun.write(${JSON.stringify(`${dir}/watch.id`)}, watch.details.monitor_id); print(JSON.stringify(watch))`);
	if ((kind === "background" || kind === "command" || kind === "paired") && !done("bg_command")) return cell("bg_command", "start the background command", `print(JSON.stringify(await tool.bash({ command: ${JSON.stringify(wait)}, run_in_background: true })))`);
	if (kind === "background" && !done("bg_cell")) return cell("bg_cell", "run the long cell", `const fs = await import("node:fs");
for (let i = 0; i < 1200 && !fs.existsSync(${JSON.stringify(`${dir}/release-cell`)}); i++) { fs.appendFileSync(${JSON.stringify(`${dir}/cell.ticks`)}, i + "\\n"); await Bun.sleep(100); }
fs.writeFileSync(${JSON.stringify(`${dir}/cell.done`)}, "ended"); print("BG_CELL_ENDED")`);
	const notices = after.filter((message) => message.role === "user" && /Detached eval cell|bash_\d+|WATCH_FIRED/.test(messageText(message))).length;
	if (notices === 0) return chunk({ role: "assistant", content: "ZGW_BG_WAITING" }, null) + chunk({}, "stop");
	if (!done(`bg_after_${notices}`)) return toolStream([{ id: `bg_after_${notices}`, name: "write", args: { path: `${dir}/after-${notices}.txt`, content: "went on\n" } }]);
	if (!done(`bg_report_${notices}`)) return toolStream([{ id: `bg_report_${notices}`, name: "zgw_work_report", args: { kind: "progress", command_seq: seq, summary: `Went on after notice ${notices}`, details: {} } }]);
	return chunk({ role: "assistant", content: `ZGW_BG_WENT_ON_${notices}` }, null) + chunk({}, "stop");
}

async function permissionReplacement(messages: ChatMessage[], start: number, command: {
	id: string; decisionId: string; submissionId: string; seq?: number;
}): Promise<string> {
	const suffix = command.id.replaceAll("-", "");
	// Keep IDs below the provider's 40-character normalization boundary.
	const writeId = `pw_${suffix}`;
	const lookupId = `pi_${suffix}`;
	const linkId = `pl_${suffix}`;
	const completeId = `pd_${suffix}`;
	const result = (id: string) => messages.slice(start + 1).find((message) => message.role === "tool" && message.tool_call_id === id);
	const filename = `permission-${command.submissionId}.txt`;
	const common = command.seq === undefined ? {} : { command_seq: command.seq };
	if (!result(writeId)) return toolStream([{ id: writeId, name: "write", args: { path: filename, content: "newly authorized fixture\n" } }]);
	if (!result(lookupId)) return toolStream([command.seq === undefined
		? { id: lookupId, name: "zgw_work_list", args: {} }
		: { id: lookupId, name: "zgw_work_report", args: { ...common, kind: "progress", summary: "New permission received", details: {} } }]);
	if (!result(linkId)) {
		const lookup: unknown = JSON.parse(messageText(result(lookupId)));
		if (!record(lookup) || !Array.isArray(lookup.decisions)) throw new Error("permission_decisions_not_returned");
		const candidates = lookup.decisions.filter((decision) => record(decision) && decision.permission === true &&
			decision.status === "delivered" && record(decision.payload) &&
			typeof decision.payload.detail === "string" && decision.payload.detail.includes(filename));
		if (candidates.length !== 1 || !record(candidates[0]) || typeof candidates[0].id !== "string") throw new Error("permission_replacement_not_unique");
		const gate = gates.get(`permission_link_${command.submissionId.replaceAll("-", "")}`);
		if (gate) { gate.count++; gate.entered.resolve(); await gate.released.promise; }
		return toolStream([{ id: linkId, name: "zgw_work_report", args: {
			...common, kind: "question", summary: "Explicit new native permission",
			details: { replaces_decision_id: command.decisionId, submission_id: command.submissionId, replacement_decision_id: candidates[0].id },
		} }]);
	}
	if (command.seq !== undefined && !result(completeId)) return toolStream([{ id: completeId, name: "zgw_work_report", args: {
		...common, kind: "completed", scope: "work", summary: "Verified permission replacement", details: { verified: true, remaining: [] },
	} }]);
	const final: unknown = JSON.parse(messageText(result(command.seq === undefined ? linkId : completeId)));
	const succeeded = record(final) && (command.seq === undefined ? record(final.decision) : record(final.update) && final.update.kind === "completed");
	return chunk({ role: "assistant", content: `ZGW_PERMISSION_${succeeded ? "DONE" : "FAILED"} ${command.submissionId}` }, null) + chunk({}, "stop");
}

Bun.serve({
	port,
	hostname: "127.0.0.1",
	idleTimeout: 0,
	async fetch(req) {
		const url = new URL(req.url);
		const control = /^\/__control\/(hold|entered|closed|release)\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
		if (control) {
			const operation = control[1];
			const id = control[2] as string;
			if (operation === "hold" && req.method === "POST") {
				if (gates.has(id)) return Response.json({ error: "gate_exists" }, { status: 409 });
				gates.set(id, { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>(), closed: Promise.withResolvers<void>(), count: 0 });
				return Response.json({ held: id });
			}
			const gate = gates.get(id);
			if (!gate) return Response.json({ error: "gate_missing" }, { status: 404 });
			if (operation === "entered" && req.method === "GET") {
				await gate.entered.promise;
				return Response.json({ entered: id, count: gate.count });
			}
			if (operation === "closed" && req.method === "GET") {
				await gate.closed.promise;
				return Response.json({ closed: id, count: gate.count });
			}
			if (operation === "release" && req.method === "POST") {
				gate.released.resolve();
				return Response.json({ released: id, count: gate.count });
			}
			return Response.json({ error: "invalid_control" }, { status: 400 });
		}
		if (url.pathname.endsWith("/models")) {
			return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		}
		const body = (await req.json().catch(() => ({}))) as {
			messages?: ChatMessage[];
			tools?: { function?: { name?: string } }[];
			tool_choice?: string;
			reasoning_effort?: string;
			stream?: boolean;
		};
		const messages = body.messages ?? [];
		if (logPath) {
			const tools = (body.tools ?? []).flatMap((tool) => tool.function?.name ?? []);
			const workUpdateNotificationIds = messages.flatMap((message) =>
				messageText(message).split("\n").flatMap((line) => {
					if (!line.startsWith('{"update_ids":')) return [];
					const parsed = JSON.parse(line) as { notification_id?: unknown };
					return typeof parsed.notification_id === "string" ? [parsed.notification_id] : [];
				}));
			appendFileSync(logPath, `${JSON.stringify({
				at: Date.now(),
				toolChoice: body.tool_choice ?? null,
				reasoningEffort: body.reasoning_effort ?? null,
				stream: body.stream ?? null,
				count: messages.length,
				roles: messages.map((message) => message.role),
				userMessages: messages.filter((message) => message.role === "user").map(messageText),
				system: messages.filter((message) => message.role === "system" || message.role === "developer").map(messageText).join("\n"),
				customTypes: messages.map((message) => message.customType ?? null),
				workUpdateNotificationIds,
				tools,
			})}\n`);
		}
		if (isSummaryRequest(body.tool_choice, messages)) {
			// Bug 704: the gate `compaction` holds a compaction's summary request.
			const held = gates.get("compaction");
			held?.entered.resolve();
			await held?.released.promise;
			// Bug 704: a work's command stays in the summary, so its steps go on after a compaction.
			const command = /ZGW_WORK_COMMAND \{[^\n]*fixture:steps:[^\n]*\}/.exec(messages.map(messageText).join("\n"))?.[0];
			return new Response(`${chunk({ role: "assistant", content: `<summary>Continue the public contract fixture without repeating accepted input or tools.${command === undefined ? "" : `\n${command}\n`}</summary>` }, null)}${chunk({}, "stop")}${usage}data: [DONE]\n\n`, {
				headers: { "content-type": "text/event-stream" },
			});
		}
		const research = [...messages].reverse().find(message =>
			message.role === "user" && messageText(message).startsWith("ZGW_TEST_AGENT_RESEARCH "));
		if (research) {
			const source = messageText(research).slice("ZGW_TEST_AGENT_RESEARCH ".length);
			const fetched = messages.find(message => message.role === "tool" && message.tool_call_id === "research-fetch");
			const written = messages.some(message => message.role === "tool" && message.tool_call_id === "research-write");
			const stream = !fetched
				? toolStream([{ id: "research-fetch", name: "webfetch", args: { url: source, format: "text" } }])
				: messageText(fetched).includes("agent_tool_not_allowed") || written
					? chunk({ role: "assistant", content: "RESEARCH_DONE" }, null) + chunk({}, "stop")
					: toolStream([{ id: "research-write", name: "write", args: {
						path: "notes/companies/acme.md",
						content: `${messageText(fetched)} — ${source}\n`,
					} }]);
			return new Response(`${stream}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
		}
		const prefixes = [
			"ZGW_TEST_WORK_START ", "ZGW_WORK_COMMAND ", "ZGW_TEST_MAIN_PING ",
			"ZGW_DECISION_COMMAND ", "ZGW_TEST_INBOX_QUESTION ", "ZGW_TEST_INBOX_WRITE_HOLD ", "ZGW_TEST_PRECOMMENT ", "ZGW_TEST_TOOL ", "ZGW_TEST_STEPS ",
			"ZGW_TEST_ASK_BESIDE ",
		];
		let markerIndex = -1;
		let newestText = "";
		for (let index = 0; index < messages.length; index++) {
			const message = messages[index];
			if (message?.role !== "user") continue;
			for (const line of messageText(message).split("\n")) {
				if (line.startsWith('{"update_ids":')) {
					const notice = JSON.parse(line) as {
						update_ids: string[]; notification_id: string; updates: { summary: string }[];
					};
					const gate = notice.updates.map((update) => /^ZGW_TEST_REPORT ([A-Za-z0-9_-]+)$/.exec(update.summary)?.[1]).find(Boolean);
					if (gate) {
						markerIndex = index;
						newestText = "ZGW_TEST_PUBLISH " + JSON.stringify({
							update_ids: notice.update_ids, notification_id: notice.notification_id, gate,
						});
					}
				}
				if (prefixes.some((prefix) => line.startsWith(prefix))) {
					markerIndex = index;
					newestText = line;
				}
			}
		}
		const hasCurrentToolResult = markerIndex >= 0 && messages.slice(markerIndex + 1).some((message) => message.role === "tool");
		let routedStream: string | undefined;
		if (newestText.startsWith("ZGW_DECISION_COMMAND ")) {
			const command = JSON.parse(newestText.slice("ZGW_DECISION_COMMAND ".length)) as {
				decision_id: string; submission_id: string; decision_operation: string; question?: { title?: unknown };
			};
			if (command.decision_operation === "request_permission") {
				routedStream = await permissionReplacement(messages, markerIndex, {
					id: command.submission_id, decisionId: command.decision_id, submissionId: command.submission_id,
				});
			} else if (command.decision_operation === "recheck" && !hasCurrentToolResult) {
				// Rechecking an earlier replacement reports details as a JSON string, as real main models did.
				const again = command.question?.title === "Current choice";
				const details = {
					replaces_decision_id: command.decision_id, submission_id: command.submission_id,
					replacement: { method: "select", required: true, payload: { title: again ? "String choice" : "Current choice", options: ["Continue", "Change"] } },
				};
				routedStream = toolStream([{
					id: `call_recheck_${command.submission_id}`, name: "zgw_work_report",
					args: { kind: "question", summary: "Current fixture question", details: again ? JSON.stringify(details) : details },
				}]);
			} else {
				routedStream = chunk({ role: "assistant", content: `ZGW_DECISION_RECEIVED ${command.submission_id}` }, null) + chunk({}, "stop");
			}
		} else if (newestText.startsWith("ZGW_TEST_INBOX_QUESTION ")) {
			const id = newestText.slice("ZGW_TEST_INBOX_QUESTION ".length);
			routedStream = hasCurrentToolResult
				? chunk({ role: "assistant", content: `ZGW_INBOX_GROUP_FINISHED ${id}` }, null) + chunk({}, "stop")
				: toolStream([{
				id: `call_question_${id}`, name: "ask_user_question",
				args: {
					// Optional: a waiting main question is released by the gateway at once, so only an optional one keeps the
					// live native wait whose answers, deferral and receipts this group exercises.
					waitForAnswer: false,
					questions: [
						{ header: "First", question: "Choose the first value", multiSelect: false, options: [{ label: "A" }, { label: "B" }] },
						{ header: "Second", question: "Choose the second value", multiSelect: false, options: [{ label: "C" }, { label: "D" }] },
					],
				},
			}]);
		} else if (newestText.startsWith("ZGW_TEST_INBOX_WRITE_HOLD ")) {
			const id = newestText.slice("ZGW_TEST_INBOX_WRITE_HOLD ".length);
			if (!hasCurrentToolResult) {
				routedStream = toolStream([{
					id: `call_write_${id}`, name: "write", args: { path: `inbox-${id}.txt`, content: "isolated fixture\n" },
				}]);
			} else {
				const gate = gates.get(id);
				if (!gate) return Response.json({ error: "gate_missing" }, { status: 500 });
				gate.count++;
				gate.entered.resolve();
				await gate.released.promise;
				routedStream = chunk({ role: "assistant", content: `ZGW_INBOX_WRITE_FINISHED ${id}` }, null) + chunk({}, "stop");
			}
		} else if (newestText.startsWith("ZGW_TEST_PUBLISH ") && !hasCurrentToolResult) {
			const spec = JSON.parse(newestText.slice("ZGW_TEST_PUBLISH ".length)) as {
				update_ids: string[]; notification_id: string; gate: string;
			};
			const gate = gates.get(spec.gate);
			if (!gate) return Response.json({ error: "gate_missing" }, { status: 500 });
			gate.count++;
			gate.entered.resolve();
			await gate.released.promise;
			routedStream = toolStream([{
				id: `call_publish_${spec.notification_id}`, name: "zgw_work_publish",
				args: { update_ids: spec.update_ids, text: `ZGW_PUBLISHED_${spec.notification_id}` },
			}]);
		} else if (newestText.startsWith("ZGW_TEST_PRECOMMENT ")) {
			// The step that calls the tool carries no visible text: the line reaches the gateway only as the tool argument,
			// as when a provider folds interim prose into summarized thinking.
			const line = newestText.slice("ZGW_TEST_PRECOMMENT ".length);
			const result = messages.slice(markerIndex + 1).find((message) => message.role === "tool");
			routedStream = result
				? chunk({ role: "assistant", content: `ZGW_PRECOMMENT_FINAL ${messageText(result)}` }, null) + chunk({}, "stop")
				: toolStream([{ id: "call_precomment", name: "zgw_precomment", args: { text: line } }]);
		} else if (newestText.startsWith("ZGW_TEST_TOOL ")) {
			// One call of the named tool with the given arguments; the final text carries the tool result. `id` (optional) gives
			// the call its own id: the gateway keys a work start on session and call id, so two starts of one session need two ids.
			const spec = JSON.parse(newestText.slice("ZGW_TEST_TOOL ".length)) as { name: string; args: unknown; id?: string };
			const result = messages.slice(markerIndex + 1).find((message) => message.role === "tool");
			routedStream = result
				? chunk({ role: "assistant", content: `ZGW_TOOL_RESULT ${messageText(result)}` }, null) + chunk({}, "stop")
				: toolStream([{ id: spec.id ?? "call_test_tool", name: spec.name, args: spec.args }]);
		} else if (newestText.startsWith("ZGW_TEST_ASK_BESIDE ")) {
			// Bug 810: a required question and a call of the named tool in one answer; every later request gets a plain answer.
			routedStream = hasCurrentToolResult ? chunk({ role: "assistant", content: "ZGW_BESIDE_WENT_ON" }, null) + chunk({}, "stop")
				: toolStream([
					{ id: "call_beside_question", name: "ask_user_question", args: { waitForAnswer: true,
						questions: [{ header: "DB", question: "Which database?", multiSelect: false, options: [{ label: "SQLite" }, { label: "Postgres" }] }] } },
					{ id: "call_beside_tool", name: newestText.slice("ZGW_TEST_ASK_BESIDE ".length), args: {} },
				]);
		} else if (newestText.startsWith("ZGW_TEST_STEPS ")) {
			routedStream = backgroundWork(messages.slice(markerIndex + 1), "steps", newestText.slice("ZGW_TEST_STEPS ".length), 0);
		} else if (newestText.startsWith("ZGW_TEST_MAIN_PING ")) {
			routedStream = chunk({ role: "assistant", content: newestText.slice("ZGW_TEST_MAIN_PING ".length) }, null) + chunk({}, "stop");
		} else if (newestText.startsWith("ZGW_TEST_WORK_START ") && !hasCurrentToolResult) {
			const spec = JSON.parse(newestText.slice("ZGW_TEST_WORK_START ".length)) as { count: number; cwd: string; gate: string; report?: boolean; ask?: boolean };
			routedStream = toolStream(Array.from({ length: spec.count }, (_, index) => ({
				id: `call_work_start_${index}`, name: "zgw_work_start",
				args: { title: `fixture-${index}`, goal: "routing contract", cwd: spec.cwd, instructions: `fixture:${spec.ask ? "ask-later" : spec.report ? "report" : "hold"}:${spec.gate}` },
			})));
		} else if (newestText.startsWith("ZGW_WORK_COMMAND ")) {
			const command = JSON.parse(newestText.slice("ZGW_WORK_COMMAND ".length)) as {
				command_id: string; command_seq: number; kind: string;
				payload: { instructions?: string; decision_operation?: string; decision_id?: string; submission_id?: string; watcher?: string };
			};
			// The seq of an earlier command of this session that asked to answer a later status request on the original command.
			const earlier = command.payload.watcher === "status_request" ? messages.slice(0, markerIndex)
				.flatMap((message) => message.role === "user" ? messageText(message).split("\n") : [])
				.filter((line) => line.startsWith("ZGW_WORK_COMMAND "))
				.map((line) => JSON.parse(line.slice("ZGW_WORK_COMMAND ".length)) as { command_seq: number; payload: { instructions?: string } }) : [];
			const originalSeq = earlier.find((e) => e.payload.instructions === "fixture:silent-original")?.command_seq;
			// fixture:mute: the work ends this turn and every later status request of the watcher without a report.
			const muted = command.payload.instructions === "fixture:mute" || earlier.some((e) => e.payload.instructions === "fixture:mute");
			// fixture:refuse: the provider refuses the request for its content, in the words of a usage policy block.
			if (command.payload.instructions?.startsWith("fixture:refuse")) {
				return Response.json({ error: { message: "fake-1's safeguards flagged this message", type: "invalid_request_error" } }, { status: 400 });
			}
			const expiry = /^fixture:permission-expire:([A-Za-z0-9_-]+)$/.exec(command.payload.instructions ?? "")?.[1];
			const askLater = /^fixture:ask-later:([A-Za-z0-9_-]+)$/.exec(command.payload.instructions ?? "")?.[1];
			const askWait = /^fixture:ask-wait:([A-Za-z0-9_-]+)$/.exec(command.payload.instructions ?? "")?.[1];
			const background = /^fixture:(background|watch|steps|command|paired|kill|kill-watch):(.+)$/.exec(command.payload.instructions ?? "");
			const results = messages.slice(markerIndex + 1).filter((message) => message.role === "tool");
			const done = (id: string) => results.some((message) => message.tool_call_id === id);
			const callId = (prefix: string) => `${prefix}_${command.command_id.replaceAll("-", "")}`;
			if (command.payload.decision_operation === "request_permission" && command.payload.decision_id && command.payload.submission_id) {
				routedStream = await permissionReplacement(messages, markerIndex, {
					id: command.command_id, seq: command.command_seq,
					decisionId: command.payload.decision_id, submissionId: command.payload.submission_id,
				});
			} else if (command.payload.decision_operation === "recheck" && command.payload.decision_id && command.payload.submission_id) {
				// Bug 127: a work's recheck report sends details as a JSON string, as real work models did.
				routedStream = done(callId("wr"))
					? chunk({ role: "assistant", content: `ZGW_WORK_RECHECKED ${command.command_id}` }, null) + chunk({}, "stop")
					: toolStream([{ id: callId("wr"), name: "zgw_work_report", args: {
						kind: "question", command_seq: command.command_seq, summary: "Current work question",
						details: JSON.stringify({ replaces_decision_id: command.payload.decision_id, submission_id: command.payload.submission_id,
							replacement: { method: "select", required: true, payload: { title: "Work string choice", options: ["Continue", "Change"] } } }),
					} }]);
			} else if (background) {
				routedStream = backgroundWork(messages.slice(markerIndex + 1), background[1]!, background[2]!, command.command_seq,
					messageText(messages[markerIndex]).includes("Continue the public contract fixture"));
			} else if (askLater) {
				// An optional work question (waitForAnswer false), then the kind=question report the report rule asks for.
				if (!done(callId("aq"))) {
					routedStream = toolStream([{ id: callId("aq"), name: "ask_user_question", args: { waitForAnswer: false, questions: [
						{ header: "Install", question: "Install the fixture?", multiSelect: false, options: [{ label: "Yes" }, { label: "No" }] },
					] } }]);
				} else if (!done(callId("ar"))) {
					routedStream = toolStream([{ id: callId("ar"), name: "zgw_work_report", args: {
						kind: "question", command_seq: command.command_seq, summary: "Asked in the inbox", details: {},
					} }]);
				} else {
					routedStream = chunk({ role: "assistant", content: `ZGW_WORK_ASKED ${askLater}` }, null) + chunk({}, "stop");
				}
			} else if (askWait) {
				// Bug 809: a required work question. The gate, when a test holds it, keeps the turn working after the answer.
				const answer = results.find((message) => message.tool_call_id === callId("wq"));
				if (!answer) {
					routedStream = toolStream([{ id: callId("wq"), name: "ask_user_question", args: { waitForAnswer: true, questions: [
						{ header: "Install", question: "Install the fixture?", multiSelect: false, options: [{ label: "Yes" }, { label: "No" }] },
					] } }]);
				} else if (!done(callId("wd"))) {
					const gate = gates.get(askWait);
					if (gate) { gate.count++; gate.entered.resolve(); await gate.released.promise; }
					routedStream = toolStream([{ id: callId("wd"), name: "zgw_work_report", args: {
						kind: "completed", scope: "work", command_seq: command.command_seq, summary: "Fixture result", details: { remaining: [] },
					} }]);
				} else {
					routedStream = chunk({ role: "assistant", content: `ZGW_WORK_ANSWERED ${messageText(answer)}` }, null) + chunk({}, "stop");
				}
			} else if (expiry) {
				const writeId = `ew_${command.command_id.replaceAll("-", "")}`;
				const reportId = `er_${command.command_id.replaceAll("-", "")}`;
				const results = messages.slice(markerIndex + 1).filter((message) => message.role === "tool");
				if (!results.some((message) => message.tool_call_id === writeId)) {
					routedStream = toolStream([{ id: writeId, name: "write", args: { path: `expired-${expiry}.txt`, content: "must not write without approval\n" } }]);
				} else if (!results.some((message) => message.tool_call_id === reportId)) {
					routedStream = toolStream([{ id: reportId, name: "zgw_work_report", args: {
						kind: "completed", scope: "work", command_seq: command.command_seq, summary: "Completion guard probe", details: {},
					} }]);
				} else {
					const blocked = messageText(results.find((message) => message.tool_call_id === reportId)).includes("required_decisions_pending");
					routedStream = chunk({ role: "assistant", content: `ZGW_PERMISSION_${blocked ? "BLOCKED" : "GUARD_FAILED"} ${expiry}` }, null) + chunk({}, "stop");
				}
			} else if (originalSeq !== undefined) {
				// Answers the status request with progress on it, then completed on the original command, as work c4570abe did.
				const progressId = `sp_${command.command_id.replaceAll("-", "")}`;
				const completedId = `sc_${command.command_id.replaceAll("-", "")}`;
				const results = messages.slice(markerIndex + 1).filter((message) => message.role === "tool");
				if (!results.some((message) => message.tool_call_id === progressId)) {
					routedStream = toolStream([{ id: progressId, name: "zgw_work_report", args: {
						kind: "progress", command_seq: command.command_seq, summary: "Full test run still going", details: {},
					} }]);
				} else if (!results.some((message) => message.tool_call_id === completedId)) {
					routedStream = toolStream([{ id: completedId, name: "zgw_work_report", args: {
						kind: "completed", scope: "work", command_seq: originalSeq, summary: "Original command finished", details: { remaining: [] },
					} }]);
				} else {
					routedStream = chunk({ role: "assistant", content: `ZGW_WORK_ORIGINAL_REPORTED ${command.command_id}` }, null) + chunk({}, "stop");
				}
			} else if ((muted || command.payload.instructions === "fixture:silent" || command.payload.instructions === "fixture:silent-original") && !hasCurrentToolResult) {
				// Ends the turn with no zgw_work_report, as a work that forgets to report does.
				routedStream = chunk({ role: "assistant", content: `ZGW_WORK_SILENT ${command.command_id}` }, null) + chunk({}, "stop");
			} else if (!hasCurrentToolResult) {
			const gateId = /fixture:hold:([A-Za-z0-9_-]+)/.exec(command.payload.instructions ?? "")?.[1];
			// One line of the instructions: a scheduled run's instructions are its preface, a blank line and the script output.
			const reportMarker = /^fixture:report:([A-Za-z0-9_-]+)$/m.exec(command.payload.instructions ?? "")?.[1];
			if (gateId) {
				const gate = gates.get(gateId);
				if (!gate) return Response.json({ error: "gate_missing" }, { status: 500 });
				gate.count++;
				req.signal.addEventListener("abort", () => gate.closed.resolve(), { once: true });
				gate.entered.resolve();
				await gate.released.promise;
			}
			routedStream = toolStream([{
				id: `call_work_report_${command.command_id}`, name: "zgw_work_report",
				args: {
					kind: command.kind === "cancel" ? "cancelled" : "completed", scope: "work",
					command_seq: command.command_seq, summary: reportMarker ? `ZGW_TEST_REPORT ${reportMarker}` : "Fixture result",
					details: { fake_model: true, remaining: [] },
				},
			}]);
			}
		}
		if (routedStream !== undefined) {
			// Bug 704: the gate `answer-<call id>` keeps the answer that asks for this step half written until it is released. The gate
			// `call-<call id>` does so when the call itself is written and only its end is missing: an owner's message ends the first, not the second (bug 719).
			const callId = /"id":"(\w+_step_\d+)"/.exec(routedStream)?.[1] ?? "", inCall = gates.get(`call-${callId}`);
			const held = inCall ?? gates.get(`answer-${callId}`), written = inCall ? routedStream.lastIndexOf("data: ") : 0;
			// The file `<dir>/fill` makes this answer report a full context, so the engine compacts before the next request.
			const fill = /"(\/[^"\\]+)\/steps\\+"/.exec(routedStream)?.[1] ?? "";
			const full = fill !== "" && existsSync(`${fill}/fill`);
			if (full) rmSync(`${fill}/fill`);
			const rest = `${routedStream}${full ? usage.replace('"prompt_tokens":10', '"prompt_tokens":62000').replace('"total_tokens":15', '"total_tokens":62005') : usage}data: [DONE]\n\n`;
			if (held === undefined) return new Response(rest, { headers: { "content-type": "text/event-stream" } });
			held.count++;
			return new Response(new ReadableStream({
				async start(controller) {
					controller.enqueue(new TextEncoder().encode(inCall ? rest.slice(0, written) : chunk({ role: "assistant", content: "half written " }, null)));
					held.entered.resolve();
					await held.released.promise;
					controller.enqueue(new TextEncoder().encode(rest.slice(written)));
					controller.close();
				},
			}), { headers: { "content-type": "text/event-stream" } });
		}
		const userText = JSON.stringify(messages.filter((m) => m.role === "user").map((m) => m.content));
		const wantsTool = userText.includes("write a note");
		const wantsQuestion = userText.includes("ask me");
		// "ask me later": a non-waiting (optional) question; "ask me" alone waits for the answer.
		const waitForAnswer = !userText.includes("ask me later");
		const dialogKind = /ordinary tool dialog (select|confirm|input|editor)/.exec(userText)?.[1];
		const dialogMarker = /marker-(a|b)/.exec(userText)?.[1];
		const hasToolResult = messages.some((m) => m.role === "tool");
		const hold = /ZGW_TEST_WRITE_HOLD ([A-Za-z0-9_-]+)/.exec(userText);
		if (hold && !hasToolResult) {
			const gate = gates.get(hold[1] as string);
			if (!gate) return Response.json({ error: "unknown_gate" }, { status: 409 });
			gate.entered.resolve();
			await gate.released.promise;
		}
		const wantsRead = hold !== null;
		const offered = (body.tools ?? []).map((t) => t.function?.name);
		const askTool = offered.includes("ask_user_question") ? "ask_user_question" : "request_user_input";
		const askArgs =
			askTool === "ask_user_question"
				? { questions: [{ header: "DB", question: "Which databases?", multiSelect: true, options: [{ label: "SQLite" }, { label: "Postgres" }] }], waitForAnswer }
				: { questions: [{ id: "db", header: "DB", question: "Which databases?", options: [{ label: "SQLite", description: "a" }, { label: "Postgres", description: "b" }] }], wait_for_answer: waitForAnswer };
		let stream: string;
		if (dialogKind !== undefined && !hasToolResult) {
			const suffix = dialogMarker === undefined ? dialogKind : `${dialogKind}_${dialogMarker}`;
			stream = chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_dialog_${suffix}`, type: "function", function: { name: "zgw_dialog_probe", arguments: JSON.stringify({ kind: dialogKind, marker: dialogMarker }) } }] }, null) + chunk({}, "tool_calls");
		} else if (wantsQuestion && !hasToolResult) {
			stream =
				chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_q", type: "function", function: { name: askTool, arguments: JSON.stringify(askArgs) } }] }, null) +
				chunk({}, "tool_calls");
		} else if ((wantsTool || wantsRead) && !hasToolResult) {
			stream =
				chunk(
					{
						role: "assistant",
						tool_calls: [
							{
								index: 0,
								id: "call_1",
								type: "function",
								function: {
									name: wantsRead ? "read" : "write",
									arguments: JSON.stringify(
										wantsRead
											? { path: "continuity-probe.txt", offset: 1, limit: 20 }
											: { path: userText.includes("write a note under notes/") ? "notes/zgw-note.txt" : "zgw-note.txt", content: "written through the gateway\n" },
									),
								},
							},
						],
					},
					null,
				) + chunk({}, "tool_calls");
		} else {
			const text = hasToolResult ? "The note step finished. " : "Hello from the fake model. ";
			stream = chunk({ role: "assistant", content: text }, null) + chunk({ content: "Done." }, null) + chunk({}, "stop");
		}
		return new Response(`${stream}${usage}data: [DONE]\n\n`, {
			headers: { "content-type": "text/event-stream" },
		});
	},
});

console.log(`fake model listening on ${port}`);

export {};
