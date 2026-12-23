import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { say, type Text } from "./server-text.ts";
import type { Store } from "./store.ts";

export interface TranscriptRecord {
	ts: string;
	conv: string;
	role: "user" | "assistant" | "system";
	text: string;
	/** omo session file the line belongs to; the full raw record (tool calls, images) lives there. */
	session: string | null;
	src?: unknown;
	trust?: unknown;
	event?: string;
}

const BACKFILL_MARKER = ".backfilled-v1";
/** Events read at a time, so a long conversation is never held in memory whole. */
const BACKFILL_PAGE = 500;
/** Improvement 253: the transcript line of a session change, in the UI language when the line is written. */
export const SESSION_ROTATED_TEXT: Text = { en: "Engine session switched ({reason}): {from} -> {to}", ko: "엔진 세션 교체 ({reason}): {from} -> {to}" };

/**
 * Append-only conversation log: `<dir>/<conv>/<YYYY-MM-DD>.jsonl`, one JSON record per line, dated in `timeZone`.
 * Only what was said is kept (user messages, final answers, session changes); nothing is ever rewritten or deleted.
 */
export class TranscriptLog {
	constructor(
		private readonly dir: string,
		private readonly timeZone: string,
	) {
		mkdirSync(dir, { recursive: true });
	}

	append(record: TranscriptRecord): void {
		const day = new Date(record.ts).toLocaleDateString("sv-SE", { timeZone: this.timeZone });
		const convDir = join(this.dir, safeName(record.conv));
		mkdirSync(convDir, { recursive: true });
		appendFileSync(join(convDir, `${day}.jsonl`), `${JSON.stringify(record)}\n`);
	}

	backfill(store: Store): number {
		const marker = join(this.dir, BACKFILL_MARKER);
		if (existsSync(marker)) return 0;
		let count = 0;
		for (const conv of store.listConversations()) {
			let session: string | null = null;
			const firstThread = store.eventsOf(conv.id, ["conversation.thread"], 0)[0]?.data as { threadId?: string } | undefined;
			session = firstThread?.threadId ?? conv.threadId;
			for (let page = store.eventsAfter(conv.id, 0, BACKFILL_PAGE); page.length > 0; page = store.eventsAfter(conv.id, page.at(-1)!.seq, BACKFILL_PAGE)) {
				for (const e of page) {
					const record = toRecord(e.type, e.data, { ts: e.ts, conv: conv.id, session });
					if (e.type === "conversation.thread") session = (e.data as { threadId?: string }).threadId ?? session;
					if (!record) continue;
					this.append(record);
					count += 1;
				}
			}
		}
		writeFileSync(marker, `${new Date().toISOString()} ${count}\n`);
		return count;
	}
}

export function toRecord(type: string, data: unknown, base: { ts: string; conv: string; session: string | null }): TranscriptRecord | null {
	const d = (data ?? {}) as Record<string, unknown>;
	if (type === "message.user" && typeof d.text === "string") return { ...base, role: "user", text: d.text, src: d.src, trust: d.trust };
	if (type === "message.final" && typeof d.text === "string") return { ...base, role: "assistant", text: d.text };
	if (type === "session.rotated") {
		return { ...base, role: "system", event: "session.rotated", text: say(SESSION_ROTATED_TEXT, { reason: String(d.reason), from: String(d.from), to: String(d.to) }) };
	}
	if (type === "agent.applied") {
		return { ...base, role: "system", event: "agent.applied", text: JSON.stringify({ sha: d.sha, at: d.at }) };
	}
	return null;
}

function safeName(conv: string): string {
	return conv.replace(/[^A-Za-z0-9_-]/g, "_");
}
