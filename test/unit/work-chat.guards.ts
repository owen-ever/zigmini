import { deepStrictEqual, equal, ok } from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultChecker } from "../../src/security-check.ts";
import type { WorkCommand, WorkItem } from "../../src/store.ts";
import type { WorkChatWork } from "../../src/work-chat.ts";
import { workEnvelope } from "../../src/work-envelope.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	chat: typeof import("../../src/work-chat.ts");
	mask: typeof import("../../src/redact.ts");
	user: typeof import("../../src/work-user.ts");
}
export const load = async (src: string): Promise<Modules> => ({
	chat: await import(join(src, "work-chat.ts")), mask: await import(join(src, "redact.ts")), user: await import(join(src, "work-user.ts")),
});
const checker = defaultChecker(), home = ["", "Users", "example"].join("/"), privacy = { checker, home };
const token = ["ghp", "A".repeat(36)].join("_"), at = "2026-01-01T00:00:00Z";
const entry = (id: string, message: unknown, parentId: string | null = null) => ({ id, timestamp: at, type: "message", message, parentId });
const answer = (id: string, parent: string | null, content = id) => entry(id, { role: "assistant", content }, parent);
const user = (payload: unknown, kind = "instruct") => entry("input", { role: "user",
	content: workEnvelope({ version: 1, kind, command_id: "cmd", command_seq: 2, payload, report_rule: "hidden" }) });
const line = (value: unknown) => JSON.stringify(value) + "\n";
function fixture(run: (path: string) => void) {
	const dir = mkdtempSync(join(tmpdir(), "work-chat-"));
	try { run(join(dir, "session.jsonl")); } finally { rmSync(dir, { recursive: true }); }
}
function stream({ WorkChat }: Modules["chat"], sessionPath: string) {
	const work: WorkItem = { id: "w", title: "", goal: "", ownerConv: "main", cwd: ".", status: "running", statusReason: null,
		sessionPath, latestCommandSeq: 2, createdAt: at, updatedAt: at, omoCursor: null, thinkingLevel: null };
	const detail: WorkChatWork = { id: "w", title: "", state: "running", stateNote: null, ended: false, answering: true,
		canWrite: true, refusal: null, clearable: false, model: null, updatedAt: at };
	const state = { watching: false, scans: 0, frames: Array<unknown>(), timers: Array<() => void>(), commands: Array<WorkCommand>() };
	const chat = new WorkChat({ checker: { runtimeOccurrences(texts) { state.scans++; return checker.runtimeOccurrences(texts); } }, home,
		work: () => work, detail: () => detail, messages: () => state.commands, watched: () => state.watching,
		publish: (_, type, data) => state.frames.push({ type, data }), timer: (run, ms) => { equal(ms, 100); state.timers.push(run); } });
	const delta = (text: string) => chat.onEvent("w", { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: text } });
	return { chat, state, delta };
}

export const REDACTION: Guard<Modules>[] = [
	{ name: "home keeps the path suffix and newlines while tokens disappear", run({ mask }) {
		equal(mask.redact(`${home}/file\n${token}\n${home}`, checker, home), "~/file\n[redacted]\n~");
		equal(mask.redact(`${home}s/file`, checker, `${home}s`), "~/file");
		equal(mask.redact(`in ${home}/file`, checker).includes("example"), false, "without a home folder its path is a finding like any other");
	} },
	{ name: "private key bodies disappear even before the closing line", run({ mask }) {
		const header = ["-----BEGIN", "PRIVATE", "KEY-----"].join(" ");
		equal(mask.redact(`a\n${header}\nbody\n${header.replace("BEGIN", "END")}\nb\n${header}\nmore`, checker), "a\n[redacted]\nb\n[redacted]");
	} },
];

export const GUARDS: Guard<Modules>[] = [
	{ name: "state changes publish work and store messages without opening the session", run({ chat }) {
		fixture(path => {
			writeFileSync(path, "invalid session\n");
			const { chat: live, state } = stream(chat, path);
			state.watching = true;
			live.changed("w");
			equal(state.frames.length, 1);
			deepStrictEqual((["pending", "sending", "accepted", "rejected", "superseded", "unknown"] as const).map(d => chat.deliveryShown(d)),
				["waiting", "waiting", "sent", "refused", "refused", "unknown"]);
		});
	} },
	{ name: "only command text, media and command identity reach the conversation", run({ chat }) {
		const payload = { instructions: "go", author: "user", images: ["photo.png"] };
		deepStrictEqual(chat.workChatRows(user(payload), privacy), [{ id: "cmd", at, type: "user", text: "go", seq: 2, delivery: "sent", images: payload.images }]);
		for (const kind of ["start", "instruct"]) deepStrictEqual(chat.workChatRows(user({ instructions: "go" }, kind), privacy),
			[{ id: "cmd", at, type: "instruction", seq: 2, text: "go" }]);
	} },
	{ name: "a text in parts reads as one, an output keeps its parts on lines of their own, and an envelope without its identity is no row", run({ chat }) {
		const parts = [{ type: "text", text: "one " }, { type: "image", data: "x" }, { type: "text", text: "two" }];
		deepStrictEqual(chat.workChatRows(entry("a", { role: "assistant", content: parts }), privacy).map((row) => "text" in row && row.text), ["one two"]);
		deepStrictEqual(chat.workChatRows(entry("r", { role: "toolResult", toolCallId: "t", toolName: "read", content: parts }), privacy).map((row) => "output" in row && row.output), ["one \ntwo"]);
		const input = (identity: object) => entry("input", { role: "user", content: workEnvelope({ version: 1, kind: "instruct", payload: { instructions: "go" }, report_rule: "hidden", ...identity } as never) });
		deepStrictEqual([{ command_id: "cmd", command_seq: 2 }, { command_id: "cmd" }, { command_seq: 2 }].map((identity) => chat.workChatRows(input(identity), privacy).length), [1, 0, 0]);
	} },
	{ name: "an entry that lacks what a row needs gives none, and a thought is never shown, whatever its parts are called", run({ chat }) {
		const said = { type: "message", message: { role: "assistant", content: "said" } };
		deepStrictEqual([null, "x", { ...said, timestamp: at }, { ...said, id: "a" }, { ...said, id: 5, timestamp: at }, { ...said, id: "a", timestamp: 5 }].flatMap((one) => chat.workChatRows(one, privacy)), []);
		const parts = [{ type: "thinking", text: "hidden", id: "t", name: "read" }, { type: "toolCall", id: 5, name: "read" }, { type: "toolCall", id: "t" }];
		deepStrictEqual(chat.workChatRows(entry("a", { role: "assistant", content: parts }), privacy), []);
		const gave = (identity: object) => entry("r", { role: "toolResult", content: "out", ...identity });
		deepStrictEqual([{ toolCallId: "t" }, { toolName: "read" }].flatMap((identity) => chat.workChatRows(gave(identity), privacy)), []);
	} },
	{ name: "notices, decisions, watcher requests, cancels and private messages stay hidden", run({ chat }) {
		const hidden = [{ notice: "merge" }, { notice: "heavy_input" }, { watcher: "status_request" }, { decision_id: "q" }, { decision: "A" }].map(p => user({ instructions: "hidden", ...p }));
		const secret = answer("hidden", null);
		deepStrictEqual([...hidden, user({ instructions: "hidden" }, "cancel"), { ...secret, type: "custom" }, { ...secret, type: "custom_message" },
			entry("s", { role: "system", content: "hidden" }), entry("t", { role: "assistant", content: [{ type: "thinking", thinking: "hidden" }] })]
			.flatMap(e => chat.workChatRows(e, privacy)), []);
	} },
	{ name: "a step says what it is about in the words its tool was given, a question says what it asks, and only a step without any words shows its code or its path", run({ chat }) {
		const about = (name: string, args: unknown) => (chat.workChatRows(entry("c", { role: "assistant", content: [{ type: "toolCall", id: "t", name, arguments: args }] }), privacy)[0] as { summary: string }).summary;
		deepStrictEqual([about("eval", { language: "js", code: "count()", summary: "Counts the pictures" }), about("task", { prompt: "Read all of it", description: "short", task_summary: "Reads the notes" }), about("bash", { command: "ls", description: "Lists the folder" })],
			["Counts the pictures", "Reads the notes", "Lists the folder"]);
		deepStrictEqual([about("bash", { command: "ls" }), about("eval", { summary: "  ", code: "count()" }), about("read", { path: "a.md", limit: 3 }), about("peek", { op: "view" }), about("peek", null)], ["ls", "count()", "a.md", '{"op":"view"}', ""]);
		const ask = { waitForAnswer: true, questions: [{ header: "h", question: `Which one? ${token}`, options: [] }, { question: "And when?" }] };
		deepStrictEqual([about("ask_user_question", ask), about("ask_user_question", { questions: [{}] })], ["Which one? [redacted] / And when?", '{"questions":[{}]}']);
	} },
	{ name: "a report to main shows its words and not the gateway's receipt unless it was refused, and the work's to-do list has no steps here: its result repeats the command envelope", run({ chat }) {
		const rows = (e: unknown) => chat.workChatRows(e, privacy) as { name?: string; summary?: string; output?: string }[];
		const call = (name: string, args: unknown) => rows(entry("c", { role: "assistant", content: [{ type: "text", text: "said" }, { type: "toolCall", id: "t", name, arguments: args }] }));
		const gave = (toolName: string, text: string, isError = false) => rows(entry("r", { role: "toolResult", toolCallId: "t", toolName, isError, content: [{ type: "text", text }] }));
		deepStrictEqual(call("zgw_work_report", { kind: "progress", command_seq: 2, summary: "Half is done", details: { a: 1 } }).map((row) => row.summary), [undefined, "Half is done"]);
		deepStrictEqual(gave("zgw_work_report", '{"update":{"sourceKey":"x"}}').map((row) => ["output" in row, "lines" in row]), [[false, false]]);
		deepStrictEqual(gave("zgw_work_report", "scope is required", true).map((row) => row.output), ["scope is required"]);
		deepStrictEqual([call("todo", { op: "done" }).length, gave("todo", 'Ask: ZGW_WORK_COMMAND {"version":1}\nNOW: next')], [1, []]);
	} },
	{ name: "only the answer that ended a turn says so, and an output says how many lines it had before it was shortened", run({ chat }) {
		const rows = (e: unknown) => chat.workChatRows(e, privacy) as { ends?: unknown; lines?: unknown; output?: string }[];
		const said = (stopReason: string | undefined) => rows(entry("a", { role: "assistant", content: [{ type: "text", text: "said" }], ...(stopReason ? { stopReason } : {}) })).map((row) => "ends" in row && row.ends);
		deepStrictEqual([said("stop"), said("toolUse"), said(undefined)], [[true], [false], [false]]);
		deepStrictEqual(said("aborted")[0], false);
		const gave = (text: string) => rows(entry("r", { role: "toolResult", toolCallId: "tool", toolName: "read", content: [{ type: "text", text }] }))[0]!;
		const long = gave("a line of an output\n".repeat(500));
		deepStrictEqual([long.lines, long.output!.split("\n").length < 200], [500, true]);
		deepStrictEqual(["alone", "alone\n", ""].map((text) => "lines" in gave(text)), [false, false, false]);
		deepStrictEqual(gave("one\ntwo").lines, 2);
	} },
	{ name: "an interrupted reply keeps what was written and says how it ended, and a summary shows no text", run({ chat }) {
		const rows = (e: unknown) => chat.workChatRows(e, privacy);
		deepStrictEqual(rows({ type: "compaction", id: "c", timestamp: at, summary: "hidden" }), [{ id: "c", at, type: "note", note: "compacted" }]);
		deepStrictEqual(rows(entry("a", { role: "assistant", stopReason: "aborted", content: "half" })),
			[{ id: "a", at, type: "answer", itemId: "a", text: "half" }, { id: "a:end", at, type: "note", note: "stopped" }]);
		deepStrictEqual(rows(entry("e", { role: "assistant", stopReason: "error", content: [], errorMessage: `refused ${token}` })),
			[{ id: "e:end", at, type: "note", note: "error", text: "refused [redacted]" }]);
		deepStrictEqual(rows(entry("f", { role: "assistant", stopReason: "error", content: [] })), [{ id: "f:end", at, type: "note", note: "error" }]);
	} },
	{ name: "a state change sends a message again only when its delivery changed", run({ chat, user: keys }) {
		fixture(path => {
			const { chat: live, state } = stream(chat, path);
			state.watching = true;
			const command: WorkCommand = { id: "cmd", workId: "w", seq: 2, requestKey: keys.userMessageKey("w", "m"), kind: "instruct", payload: { author: "user", instructions: "new" },
				delivery: "pending", disposition: null, sourceSessionPath: path, createdAt: at, acceptedAt: null, error: null };
			const sent = (delivery: WorkCommand["delivery"]) => {
				state.commands = [{ ...command, delivery }];
				state.frames = [];
				live.changed("w");
				return state.frames.map(frame => (frame as { type: string }).type);
			};
			deepStrictEqual([sent("pending"), sent("pending"), sent("accepted"), sent("accepted")],
				[["work.chat.work", "work.chat.row"], ["work.chat.work"], ["work.chat.work", "work.chat.row"], ["work.chat.work"]]);
		});
	} },
	{ name: "the entry of the last answer ends its live text also when it comes after the end of the turn", run({ chat }) {
		fixture(path => {
			const { chat: live, state, delta } = stream(chat, path);
			state.watching = true;
			live.onEvent("w", { type: "agent_start" });
			live.onEvent("w", { type: "message_start", message: { role: "assistant" } });
			equal(live.open("w")?.live, null, "a message that only calls a tool never gets a text to end");
			delta("half ");
			equal(live.open("w")?.live, null, "text that waits for its delta is not in the page, or a screen opened now would show it twice");
			state.timers.shift()?.();
			const writing = live.open("w")?.live;
			ok(writing);
			equal(writing.text, "half ");
			live.onEvent("w", { type: "agent_end" });
			live.onEvent("w", { type: "entry_appended", entry: answer("done", null, "half ") });
			deepStrictEqual(state.frames.at(-1), { type: "work.chat.row", data: { row: { id: "done", at, type: "answer", itemId: writing.itemId, text: "half " } } });
			live.onEvent("w", { type: "message_start", message: { role: "assistant" } });
			delta("lost ");
			live.onEvent("w", { type: "agent_start" });
			equal(live.open("w")?.live, null, "a new turn begins without the text of an answer that never came");
		});
	} },
	{ name: "tools redact across both cut edges and combine call and result by id", run({ chat }) {
		fixture(path => {
			const call = entry("call", { role: "assistant", content: [{ type: "toolCall", id: "tool", name: "read",
				arguments: { path: "second", command: "a".repeat(289) + " " + token + " tail" } }] });
			const result = entry("result", { role: "toolResult", toolCallId: "tool", toolName: "read", isError: true,
				content: [{ type: "text", text: "b".repeat(1989) + " " + token + " tail" }] }, "call");
			writeFileSync(path, line(call) + line(result));
			const expected = { type: "tool", id: "tool", at, itemId: "tool", name: "read", status: "failed",
				summary: "a".repeat(289) + " [redacted]", output: "b".repeat(1989) + " [redacted]" };
			deepStrictEqual(chat.readWorkChatPage(path, privacy).rows, [expected]);
			const { chat: live, state } = stream(chat, path);
			state.watching = true;
			for (const e of [call, result]) live.onEvent("w", { type: "entry_appended", entry: e });
			deepStrictEqual(state.frames.at(-1), { type: "work.chat.row", data: { row: expected } });
		});
	} },
	{ name: "a cursor skips the abandoned branch, unfinished tail and later appends", run({ chat }) {
		fixture(path => {
			deepStrictEqual(chat.readWorkChatPage(path, privacy), { rows: [], before: null });
			const long = "가".repeat(100_000);
			const chain = Array.from({ length: 50 }, (_, i) => line(answer(String(i), i ? String(i - 1) : "root")));
			writeFileSync(path, line(answer("root", null, long)) + line(answer("old", "root")) + chain.join("") + '{"id":');
			const first = chat.readWorkChatPage(path, privacy);
			deepStrictEqual(first.rows.map(row => row.id), chain.map((_, i) => String(i)));
			ok(first.before);
			appendFileSync(path, '"later","parentId":"49"}\n');
			deepStrictEqual(chat.readWorkChatPage(path, privacy, first.before), { rows: [{ id: "root", itemId: "root", type: "answer", text: long, at }], before: null });
		});
	} },
	{ name: "a pending message is replaced by its session entry, never duplicated, and both say which text of the page it is", run({ chat, user: keys }) {
		fixture(path => {
			const { chat: live, state } = stream(chat, path);
			state.watching = true;
			state.commands.push({ id: "cmd", workId: "w", seq: 2, requestKey: keys.userMessageKey("w", "of-the-page"), kind: "instruct", payload: { author: "user", instructions: "new" },
				delivery: "pending", disposition: null, sourceSessionPath: path, createdAt: at, acceptedAt: null, error: null });
			live.changed("w");
			const row = { id: "cmd", at, type: "user", text: "new", delivery: "waiting", seq: 2, messageId: "of-the-page" };
			deepStrictEqual(state.frames.at(-1), { type: "work.chat.row", data: { row } });
			writeFileSync(path, line(user({ author: "user", instructions: "stored" })));
			deepStrictEqual(live.open("w")?.rows, [{ ...row, text: "stored", delivery: "sent" }]);
		});
	} },
	{ name: "a message that is not in the session stands where it was written, and one that still waits is on the first page however old it is", run({ chat, user: keys }) {
		fixture(path => {
			const time = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();
			const { chat: live, state } = stream(chat, path);
			const command = (seq: number, second: number, delivery: WorkCommand["delivery"]): WorkCommand => ({ id: `cmd-${seq}`, workId: "w", seq, requestKey: keys.userMessageKey("w", `m${seq}`), kind: "instruct",
				payload: { author: "user", instructions: "new" }, delivery, disposition: null, sourceSessionPath: path, createdAt: time(second), acceptedAt: null, error: null });
			const entries = (count: number, first: number) => Array.from({ length: count }, (_, n) => line({ ...answer(`a${n}`, n ? `a${n - 1}` : null), timestamp: time(first + 2 * n) })).join("");
			const ids = () => live.open("w")!.rows.map(row => row.id);
			writeFileSync(path, entries(2, 10));
			state.commands = [command(2, 11, "rejected"), command(3, 30, "pending")];
			deepStrictEqual(ids(), ["a0", "cmd-2", "a1", "cmd-3"]);
			writeFileSync(path, entries(60, 40));
			deepStrictEqual(ids().filter(id => id.startsWith("cmd")), ["cmd-3"]);
		});
	} },
	{ name: "no part of a value that is written with spaces goes out before the value is whole", run({ chat }) {
		const secrets = [["010", "1357", "2468"], ["+82", "10", "1357", "2468"], ["+8210", "1357", "2468"], ["0101357", "2468"], ["+82", "2", "135", "2468"]].map(parts => parts.join(" "));
		const key = ["-----BEGIN", "PRIVATE", "KEY-----"].join(" ");
		for (const secret of [...secrets, `${key}\nMIIE 1357 2468\n${key.replace("BEGIN", "END")}`]) fixture(path => {
			const { chat: live, state, delta } = stream(chat, path);
			state.watching = true;
			live.onEvent("w", { type: "message_start", message: { role: "assistant" } });
			for (const letter of `call ${secret} now `) {
				delta(letter);
				state.timers.shift()?.();
			}
			equal(state.frames.map(frame => (frame as { data: { delta: string } }).data.delta).join(""), "call [redacted] now ");
		});
	} },
	{ name: "unwatched text resumes safely, one delta per tick, then a matching final answer", run({ chat }) {
		fixture(path => {
			const { chat: live, state, delta } = stream(chat, path);
			live.onEvent("w", { type: "entry_appended", entry: answer("old", null) });
			live.changed("w");
			live.onEvent("w", { type: "message_start", message: { role: "assistant" } });
			delta("first " + token.slice(0, 12));
			deepStrictEqual([state.scans, state.frames, state.timers], [0, [], []]);
			state.watching = true;
			const writing = live.open("w")?.live;
			ok(writing);
			equal(writing.text, "first ");
			delta(token.slice(12));
			delta(" last");
			equal(state.timers.length, 1);
			state.timers.shift()?.();
			deepStrictEqual(state.frames, [{ type: "work.chat.delta", data: { itemId: writing.itemId, delta: "[redacted] " } }]);
			live.onEvent("w", { type: "entry_appended", entry: answer("done", null, `first ${token} last`) });
			deepStrictEqual(state.frames.at(-1), { type: "work.chat.row", data: { row: { id: "done", at, type: "answer", itemId: writing.itemId, text: "first [redacted] last" } } });
			equal(live.open("w")?.live, null);
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/redact.ts", anchor: "export function redact(" },
	...["function preview(", "function commandRow(", "function stepText(", "export function workChatRows(", "function stable(", "changed(id: string): void {"].map(anchor => ({ file: "src/work-chat.ts", anchor })),
	...["parent === undefined", "if (row?.type === \"user\") row.messageId", "if (row || (oldest", "const next = page.rows.findIndex(", "if (!this.options.watched(id) ||", "}, 100);"].map(anchor => ({ file: "src/work-chat.ts", anchor, lines: 1 })),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "cut-first", pattern: /redact\(window,/g, replace: () => "redact(window.slice(0, limit)," },
	{ name: "leak-tail", pattern: /text\.slice\(0, end\)/g, replace: () => "text" },
	{ name: "slow-stream", pattern: /}, 100\);/g, replace: () => "}, 200);" },
	{ name: "keep-key", pattern: /text\.replace\(\/-----BEGIN .*$/g, replace: () => "text;" },
];
