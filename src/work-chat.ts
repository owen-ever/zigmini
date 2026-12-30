import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { isGatewayNotice } from "./merge/notice.ts";
import type { OmoEvent } from "./omo/client.ts";
import { redact } from "./redact.ts";
import type { SecurityChecker } from "./security-check.ts";
import type { WorkCommand, WorkDelivery, WorkItem } from "./store.ts";
import { parseWorkEnvelope } from "./work-envelope.ts";
import { listTool } from "./work-todo.ts";
import { userMessageId } from "./work-user.ts";

export type WorkChatRow = { id: string; at: string } & (
	/** `messageId`: the id under which a page sent this text, so that the page knows its own text again. A row read from the session alone has none. */
	| { type: "user"; seq: number; text: string; images?: string[]; delivery: "waiting" | "sent" | "refused" | "unknown"; messageId?: string }
	| { type: "instruction"; seq: number; text: string }
	/** `ends`: the work ended its turn with this answer. Without it the work said it on the way, or did not finish it. */
	| { type: "answer"; itemId: string; text: string; ends?: true }
	| { type: "tool"; itemId: string; name: string; summary: string; status: "inProgress" | "completed" | "failed"; output?: string; lines?: number }
	| { type: "note"; note: "stopped" | "error" | "compacted"; text?: string });
export type WorkChatLive = { itemId: string; text: string } | null;
export type WorkChatWork = {
	id: string; title: string; state: string; stateNote: string | null; ended: boolean; answering: boolean;
	/** Bug 931: with the state, as the work's card has them (WorkStatusItem), so both use the same word. */
	waitingFor?: "children" | "instruction" | "work"; stopped?: true;
	canWrite: boolean; refusal: "folder_missing" | null; clearable: boolean;
	model: { provider: string; id: string; thinkingLevel: string | null } | null;
	updatedAt: string;
};
interface Privacy { readonly checker: Pick<SecurityChecker, "runtimeOccurrences">; readonly home: string }
interface Options extends Privacy {
	work(id: string): WorkItem | null;
	messages(id: string): readonly WorkCommand[];
	detail(work: WorkItem): WorkChatWork;
	publish(id: string, type: "work.chat.row" | "work.chat.delta" | "work.chat.work", data: { row: WorkChatRow } | { itemId: string; delta: string } | { work: WorkChatWork }): void;
	watched(id: string): boolean;
	timer?(run: () => void, ms: number): void;
}
type Page = { rows: WorkChatRow[]; before: string | null };
type Tool = Extract<WorkChatRow, { type: "tool" }>;
const shown = { pending: "waiting", sending: "waiting", accepted: "sent", rejected: "refused", superseded: "refused", unknown: "unknown" } as const;
export function deliveryShown(delivery: WorkDelivery): "waiting" | "sent" | "refused" | "unknown" {
	return shown[delivery];
}
function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A cut in an unusually long token must discard the token, not make it invisible to the checker. */
function preview(text: string, privacy: Privacy, limit: number): string {
	const window = text.length > 8192 ? text.slice(0, 8192).replace(/\S+$/, "") : text;
	return redact(window, privacy.checker, privacy.home).slice(0, limit);
}

function commandRow(command: Pick<WorkCommand, "id" | "seq" | "createdAt" | "delivery" | "payload"> & { readonly requestKey?: string }, privacy: Privacy): WorkChatRow[] {
	const { payload, id, seq, createdAt: at } = command;
	if (!record(payload) || isGatewayNotice(payload) || "watcher" in payload || "decision_id" in payload || "decision" in payload || typeof payload.instructions !== "string") return [];
	const text = redact(payload.instructions, privacy.checker, privacy.home);
	if (payload.author !== "user") return [{ id, seq, at, type: "instruction", text }];
	const images = Array.isArray(payload.images) ? payload.images.filter((name): name is string => typeof name === "string") : [];
	return [{ id, seq, at, type: "user", text, delivery: deliveryShown(command.delivery), ...(images.length ? { images } : {}),
		...(command.requestKey === undefined ? {} : { messageId: userMessageId(command.requestKey) }) }];
}

/** What a step is about: what a question asks, else the words the tool was given for the user, else the thing it works on. */
function stepText(args: unknown): string {
	if (!record(args)) return "";
	const asked = Array.isArray(args.questions) ? args.questions.flatMap(q => record(q) && typeof q.question === "string" ? [q.question] : []) : [];
	if (asked.length > 0) return asked.join(" / ");
	const said = ["summary", "task_summary", "description", "command", "path", "file_path", "url", "query", "code"].map(k => args[k]).find(v => typeof v === "string" && v.trim() !== "");
	return typeof said === "string" ? said : JSON.stringify(args);
}

/** Only visible engine parts enter a row. Both replay and live updates use the durable identities. */
export function workChatRows(entry: unknown, privacy: Privacy): WorkChatRow[] {
	if (!record(entry) || typeof entry.id !== "string" || typeof entry.timestamp !== "string") return [];
	const { id, timestamp: at, message } = entry;
	if (entry.type === "compaction") return [{ id, at, type: "note", note: "compacted" }];
	if (entry.type !== "message" || !record(message)) return [];
	const parts = Array.isArray(message.content) ? message.content.filter(record) : [];
	const text = typeof message.content === "string" ? message.content : parts.flatMap(p => p.type === "text" && typeof p.text === "string" ? [p.text] : []).join(message.role === "toolResult" ? "\n" : "");
	switch (message.role) {
		case "user": {
			const c = parseWorkEnvelope(text);
			if (!c || (c.kind !== "instruct" && c.kind !== "start") || typeof c.command_id !== "string" || typeof c.command_seq !== "number") return [];
			return commandRow({ id: c.command_id, seq: c.command_seq, createdAt: at, delivery: "accepted", payload: c.payload }, privacy);
		}
		case "toolResult": {
			const { toolCallId, toolName } = message;
			if (typeof toolCallId !== "string" || typeof toolName !== "string" || listTool(toolName)) return [];
			// The gateway's receipt of a report says nothing to the user; why it was refused does.
			const receipt = toolName === "zgw_work_report" && !message.isError;
			// The output is shortened, so the screen could not count its lines.
			const lines = text.trimEnd().split("\n").length;
			return [{ id: toolCallId, itemId: toolCallId, at, type: "tool", name: toolName, summary: "", status: message.isError ? "failed" : "completed", ...(receipt ? {} : { output: preview(text, privacy, 2000), ...(lines > 1 ? { lines } : {}) }) }];
		}
		case "assistant": {
			const rows: WorkChatRow[] = text ? [{ id, at, type: "answer", itemId: id, text: redact(text, privacy.checker, privacy.home), ...(message.stopReason === "stop" ? { ends: true as const } : {}) }] : [];
			for (const p of parts) {
				if (p.type !== "toolCall" || typeof p.id !== "string" || typeof p.name !== "string" || listTool(p.name)) continue;
				rows.push({ id: p.id, at, type: "tool", itemId: p.id, name: p.name, summary: preview(stepText(p.arguments), privacy, 300), status: "inProgress" });
			}
			// What was written before the end stays, so the note about the end is a row of its own.
			if (message.stopReason === "aborted") rows.push({ id: `${id}:end`, at, type: "note", note: "stopped" });
			else if (message.stopReason === "error" || message.errorMessage) {
				rows.push({ id: `${id}:end`, at, type: "note", note: "error", ...(typeof message.errorMessage === "string" ? { text: preview(message.errorMessage, privacy, 300) } : {}) });
			}
			return rows;
		}
		default: return [];
	}
}

/** Keep the next parent as well as the byte boundary: a rewind can jump across a page. */
export function readWorkChatPage(path: string, privacy: Privacy, before?: string | null, read: typeof readSync = readSync): Page {
	const rows: WorkChatRow[] = [], results = new Map<string, Tool>();
	let fd;
	try { fd = openSync(path, "r"); } catch (error) {
		if (error instanceof Error && "code" in error && error.code === "ENOENT") return { rows, before: null };
		throw error;
	}
	try {
		let offset = fstatSync(fd).size, parent: string | undefined;
		if (before) {
			const cursor = /^(\d+):(.+)$/.exec(Buffer.from(before, "base64url").toString());
			if (!cursor || Number(cursor[1]) > offset) return { rows, before: null };
			offset = Number(cursor[1]);
			parent = cursor[2];
		}
		let rest: Buffer = Buffer.alloc(0), complete = false;
		while (offset > 0) {
			const chunk = Buffer.alloc(Math.min(offset, Math.max(256 * 1024, rest.length)));
			offset -= chunk.length;
			if (read(fd, chunk, 0, chunk.length, offset) !== chunk.length) throw new Error("work_chat_truncated");
			rest = Buffer.concat([chunk, rest]);
			for (;;) {
				const newline = rest.lastIndexOf(10);
				if (newline < 0 && offset > 0) break;
				const line = rest.subarray(newline + 1);
				rest = rest.subarray(0, Math.max(0, newline));
				if (complete && line.length) {
					const entry: unknown = JSON.parse(line.toString());
					if (record(entry) && (parent === undefined || entry.id === parent)) {
						for (const row of workChatRows(entry, privacy).reverse()) {
							if (row.type === "tool" && row.status !== "inProgress") results.set(row.id, row);
							else {
								const result = results.get(row.id);
								rows.push(result && row.type === "tool" ? { ...result, at: row.at, summary: row.summary } : row);
								results.delete(row.id);
							}
						}
						if (typeof entry.parentId !== "string") return { rows: [...rows, ...results.values()].reverse(), before: null };
						parent = entry.parentId;
						if (rows.length >= 50 && !results.size) return { rows: rows.reverse(), before: Buffer.from(`${offset + newline + 1}:${parent}`).toString("base64url") };
					}
				}
				complete = true;
				if (newline < 0) break;
			}
		}
		return { rows: rows.reverse(), before: null };
	} finally { closeSync(fd); }
}

/** Spaces inside a key header or phone number are not safe boundaries. */
function stable(text: string, privacy: Privacy): string {
	let end = text.length;
	while (end && !/\s/.test(text.charAt(end - 1))) end--;
	const prefix = text.slice(0, end)
		.replace(/-----BEGIN [A-Z0-9 ]*$/, "")
		.replace(/(?:010|\+82)[\d .-]*$/, "");
	return redact(prefix, privacy.checker, privacy.home);
}

export class WorkChat {
	private readonly live = new Map<string, { itemId: string; raw: string; sent: string }>();
	private readonly scheduled = new Set<string>();
	private readonly calls = new Map<string, Map<string, Tool>>();
	/** The delivery the screens were last told of each message. */
	private readonly told = new Map<string, WorkDelivery>();

	constructor(private readonly options: Options) {}

	page(id: string, before?: string | null): Page {
		const work = this.options.work(id);
		if (!work) return { rows: [], before: null };
		const page = readWorkChatPage(work.sessionPath, this.options, before);
		if (before) return page;
		const seen = new Map(page.rows.map(row => [row.id, row]));
		const oldest = page.before ? page.rows[0]?.at : undefined;
		for (const command of this.options.messages(id)) {
			const row = seen.get(command.id);
			if (row?.type === "user") row.messageId = userMessageId(command.requestKey);
			// One that still waits is news on every first page. Any other that is older than this page belongs to the pages before it.
			if (row || (oldest && command.createdAt < oldest && deliveryShown(command.delivery) !== "waiting")) continue;
			const next = page.rows.findIndex(({ at }) => at > command.createdAt);
			page.rows.splice(next < 0 ? page.rows.length : next, 0, ...commandRow(command, this.options));
		}
		return page;
	}

	open(id: string): (Page & { workId: string; work: WorkChatWork; live: WorkChatLive }) | null {
		const work = this.options.work(id);
		if (!work) return null;
		const page = this.page(id);
		const answer = this.live.get(id);
		// A pending broadcast must reach old and new subscribers exactly once.
		if (answer && !this.scheduled.has(id)) answer.sent = stable(answer.raw, this.options);
		for (const row of page.rows) if (row.type === "tool" && row.status === "inProgress") this.remember(id, row);
		return { workId: id, ...page, work: this.options.detail(work), live: answer?.sent ? { itemId: answer.itemId, text: answer.sent } : null };
	}

	private remember(id: string, row: Tool): void {
		const calls = this.calls.get(id) ?? new Map<string, Tool>();
		calls.set(row.id, row);
		this.calls.set(id, calls);
	}

	changed(id: string): void {
		if (!this.options.watched(id)) return;
		const work = this.options.work(id);
		if (!work) return;
		this.options.publish(id, "work.chat.work", { work: this.options.detail(work) });
		for (const command of this.options.messages(id)) {
			if (this.told.get(command.id) === command.delivery) continue;
			this.told.set(command.id, command.delivery);
			for (const row of commandRow(command, this.options)) this.options.publish(id, "work.chat.row", { row });
		}
	}

	onEvent(id: string, event: OmoEvent): void {
		const { message, assistantMessageEvent: part } = event;
		switch (event.type) {
			case "message_start":
				if (record(message) && message.role === "assistant") this.live.set(id, { itemId: crypto.randomUUID(), raw: "", sent: "" });
				break;
			case "message_update": {
				const answer = this.live.get(id);
				if (!answer || !record(part) || part.type !== "text_delta" || typeof part.delta !== "string") return;
				answer.raw += part.delta;
				if (!this.options.watched(id) || this.scheduled.has(id)) return;
				this.scheduled.add(id);
				const timer = this.options.timer ?? setTimeout;
				timer(() => {
					this.scheduled.delete(id);
					const current = this.live.get(id);
					if (!current || !this.options.watched(id)) return;
					const text = stable(current.raw, this.options);
					if (!text.startsWith(current.sent) || text === current.sent) return;
					const delta = text.slice(current.sent.length);
					current.sent = text;
					this.options.publish(id, "work.chat.delta", { itemId: current.itemId, delta });
				}, 100);
				break;
			}
			// The entry of the last answer can come after the end of the turn, and it still needs the name its text was sent under.
			case "agent_start":
				this.live.delete(id);
				this.calls.delete(id);
				break;
			case "entry_appended": {
				const entry = event.entry;
				const answer = this.live.get(id);
				if (record(entry) && entry.type === "message" && record(entry.message) && entry.message.role === "assistant") this.live.delete(id);
				if (!this.options.watched(id)) return;
				for (const row of workChatRows(entry, this.options)) {
					if (row.type === "answer" && answer) row.itemId = answer.itemId;
					if (row.type === "tool") {
						if (row.status === "inProgress") this.remember(id, row);
						else {
							const calls = this.calls.get(id), start = calls?.get(row.id);
							if (start) { row.summary = start.summary; row.at = start.at; }
							calls?.delete(row.id);
						}
					}
					this.options.publish(id, "work.chat.row", { row });
				}
			}
		}
	}
}
