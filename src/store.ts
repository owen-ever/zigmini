import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ConversationInfo } from "./protocol.ts";

export interface StoredEvent {
	seq: number;
	conv: string;
	type: string;
	data: unknown;
	ts: string;
}

export interface Memo {
	text: string;
	width: number | null;
	height: number | null;
	updatedAt: string | null;
}

export class Store {
	private readonly db: Database;

	constructor(dataDir: string) {
		mkdirSync(dataDir, { recursive: true });
		this.db = new Database(join(dataDir, "gateway.sqlite"), { create: true });
		this.db.exec("PRAGMA journal_mode = WAL;");
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS conversations (
				id TEXT PRIMARY KEY,
				title TEXT NOT NULL,
				thread_id TEXT,
				created_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS events (
				seq INTEGER PRIMARY KEY AUTOINCREMENT,
				conv TEXT NOT NULL,
				type TEXT NOT NULL,
				data TEXT NOT NULL,
				ts TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS events_conv ON events(conv, seq);
			CREATE TABLE IF NOT EXISTS memo (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				text TEXT NOT NULL,
				width INTEGER,
				height INTEGER,
				updated_at TEXT NOT NULL
			);
		`);
		const columns = this.db.query<{ name: string }, []>("PRAGMA table_info(conversations)").all();
		if (!columns.some((c) => c.name === "omo_cursor")) this.db.exec("ALTER TABLE conversations ADD COLUMN omo_cursor TEXT");
	}

	/** 마지막으로 끝까지 반영한 omo 세션 항목 id (get_entries 의 since 커서). */
	getCursor(convId: string): string | null {
		return this.db.query<{ omo_cursor: string | null }, [string]>("SELECT omo_cursor FROM conversations WHERE id = ?").get(convId)?.omo_cursor ?? null;
	}

	setCursor(convId: string, cursor: string): void {
		this.db.query("UPDATE conversations SET omo_cursor = ? WHERE id = ?").run(cursor, convId);
	}

	lastSeq(conv: string, type: string): number {
		return this.db.query<{ seq: number | null }, [string, string]>("SELECT MAX(seq) AS seq FROM events WHERE conv = ? AND type = ?").get(conv, type)?.seq ?? 0;
	}

	eventsAfter(conv: string, seq: number): StoredEvent[] {
		const rows = this.db
			.query<{ seq: number; conv: string; type: string; data: string; ts: string }, [string, number]>(
				"SELECT seq, conv, type, data, ts FROM events WHERE conv = ? AND seq > ? ORDER BY seq",
			)
			.all(conv, seq);
		return rows.map((r) => ({ ...r, data: JSON.parse(r.data) as unknown }));
	}

	listConversations(): ConversationInfo[] {
		const rows = this.db
			.query<{ id: string; title: string; thread_id: string | null; created_at: string }, []>(
				"SELECT id, title, thread_id, created_at FROM conversations ORDER BY created_at",
			)
			.all();
		return rows.map((r) => ({ id: r.id, title: r.title, threadId: r.thread_id, createdAt: r.created_at }));
	}

	getConversation(id: string): ConversationInfo | null {
		return this.listConversations().find((c) => c.id === id) ?? null;
	}

	createConversation(id: string, title: string): ConversationInfo {
		const createdAt = new Date().toISOString();
		this.db.query("INSERT OR IGNORE INTO conversations (id, title, thread_id, created_at) VALUES (?, ?, NULL, ?)").run(id, title, createdAt);
		const conv = this.getConversation(id);
		if (!conv) throw new Error(`conversation_create_failed:${id}`);
		return conv;
	}

	setThread(convId: string, threadId: string): void {
		this.db.query("UPDATE conversations SET thread_id = ? WHERE id = ?").run(threadId, convId);
	}

	appendEvent(conv: string, type: string, data: unknown): StoredEvent {
		const ts = new Date().toISOString();
		const result = this.db.query("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, ?)").run(conv, type, JSON.stringify(data), ts);
		return { seq: Number(result.lastInsertRowid), conv, type, data, ts };
	}

	recentEvents(conv: string, limit = 500): StoredEvent[] {
		const rows = this.db
			.query<{ seq: number; conv: string; type: string; data: string; ts: string }, [string, number]>(
				"SELECT seq, conv, type, data, ts FROM (SELECT * FROM events WHERE conv = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq",
			)
			.all(conv, limit);
		return rows.map((r) => ({ ...r, data: JSON.parse(r.data) as unknown }));
	}

	getMemo(): Memo {
		const row = this.db
			.query<{ text: string; width: number | null; height: number | null; updated_at: string }, []>("SELECT text, width, height, updated_at FROM memo WHERE id = 1")
			.get();
		return row ? { text: row.text, width: row.width, height: row.height, updatedAt: row.updated_at } : { text: "", width: null, height: null, updatedAt: null };
	}

	setMemo(patch: { text?: string; width?: number; height?: number }): Memo & { updatedAt: string } {
		const next = { ...this.getMemo(), ...patch, updatedAt: new Date().toISOString() };
		this.db
			.query(
				"INSERT INTO memo (id, text, width, height, updated_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET text = excluded.text, width = excluded.width, height = excluded.height, updated_at = excluded.updated_at",
			)
			.run(next.text, next.width, next.height, next.updatedAt);
		return next;
	}

	snapshotTo(path: string): void {
		this.db.query("VACUUM INTO ?").run(path);
	}

	close(): void {
		this.db.close();
	}
}
