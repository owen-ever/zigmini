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
	images: string[];
	updatedAt: string | null;
}

export type MemoPatch = {
	readonly text?: string;
	readonly width?: number;
	readonly height?: number;
	readonly images?: string[];
};

function decodeMemoImages(serialized: string): string[] {
	const value: unknown = JSON.parse(serialized);
	if (!Array.isArray(value)) throw new TypeError("memo images must be an array");
	const images: string[] = [];
	for (const item of value) {
		if (typeof item !== "string") throw new TypeError("memo image reference must be a string");
		images.push(item);
	}
	return images;
}

export type DeviceStatus = "pending" | "approved" | "denied";

export interface DeviceRecord {
	id: string;
	name: string;
	secretHash: string;
	code: string;
	status: DeviceStatus;
	createdAt: string;
	lastSeen: string | null;
}

interface DeviceRow {
	id: string;
	name: string;
	secret_hash: string;
	code: string;
	status: DeviceStatus;
	created_at: string;
	last_seen: string | null;
}

function toDevice(r: DeviceRow): DeviceRecord {
	return { id: r.id, name: r.name, secretHash: r.secret_hash, code: r.code, status: r.status, createdAt: r.created_at, lastSeen: r.last_seen };
}

export class Store {
	private readonly db: Database;

	constructor(dataDir: string) {
		mkdirSync(dataDir, { recursive: true });
		this.db = new Database(join(dataDir, "gateway.sqlite"), { create: true });
		this.db.exec("PRAGMA journal_mode = WAL;");
		// Linux builds of bun:sqlite default to synchronous=FULL, which fsyncs every appended event (~80x slower,
		// and a stalled disk stalls the gateway). WAL + NORMAL cannot corrupt the database; a power cut may drop
		// only the last few commits. This also matches the macOS default.
		this.db.exec("PRAGMA synchronous = NORMAL;");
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
			CREATE TABLE IF NOT EXISTS devices (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				secret_hash TEXT NOT NULL,
				code TEXT NOT NULL,
				status TEXT NOT NULL,
				created_at TEXT NOT NULL,
				last_seen TEXT
			);
			CREATE TABLE IF NOT EXISTS memo (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				text TEXT NOT NULL,
				width INTEGER,
				height INTEGER,
				images TEXT NOT NULL DEFAULT '[]',
				updated_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS settings (
				key TEXT PRIMARY KEY,
				value TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS pairing_guard (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				failures INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS reminders (
				id TEXT PRIMARY KEY,
				fire_at INTEGER NOT NULL,
				data TEXT NOT NULL,
				fired_at INTEGER,
				acked_at INTEGER
			);
			CREATE INDEX IF NOT EXISTS reminders_fire ON reminders(fired_at, fire_at);
		`);
		const columns = this.db.query<{ name: string }, []>("PRAGMA table_info(conversations)").all();
		if (!columns.some((c) => c.name === "omo_cursor")) this.db.exec("ALTER TABLE conversations ADD COLUMN omo_cursor TEXT");
		if (!columns.some((c) => c.name === "session_started_at")) this.db.exec("ALTER TABLE conversations ADD COLUMN session_started_at TEXT");
		if (!columns.some((c) => c.name === "handoff")) this.db.exec("ALTER TABLE conversations ADD COLUMN handoff TEXT");
		const memoColumns = this.db.query<{ name: string }, []>("PRAGMA table_info(memo)").all();
		if (!memoColumns.some((c) => c.name === "images")) this.db.exec("ALTER TABLE memo ADD COLUMN images TEXT NOT NULL DEFAULT '[]'");
	}

	/**
	 * Makes the not-yet-fired reminders with fire_at in [from, to) exactly `planned`: new ones are added, changed
	 * ones updated, and ones whose event moved or disappeared are dropped. Fired reminders are never touched.
	 */
	syncReminders(planned: { id: string; fireAt: number; data: unknown }[], from: number, to: number): void {
		const tx = this.db.transaction(() => {
			const keep = new Set(planned.map((p) => p.id));
			const pending = this.db.query<{ id: string }, [number, number]>("SELECT id FROM reminders WHERE fired_at IS NULL AND fire_at >= ? AND fire_at < ? AND id NOT LIKE 'notice:%' AND id NOT LIKE 'test:%'").all(from, to);
			const drop = this.db.query("DELETE FROM reminders WHERE id = ?");
			for (const r of pending) if (!keep.has(r.id)) drop.run(r.id);
			this.upsertReminders(planned);
		});
		tx();
	}

	/** Adds new reminders and refreshes the data of unfired ones; never removes anything. */
	upsertReminders(planned: { id: string; fireAt: number; data: unknown }[]): void {
		const put = this.db.query(
			"INSERT INTO reminders (id, fire_at, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data WHERE reminders.fired_at IS NULL",
		);
		for (const p of planned) put.run(p.id, p.fireAt, JSON.stringify(p.data));
	}

	dueReminders(now: number): { id: string; fireAt: number; data: unknown }[] {
		return this.db
			.query<{ id: string; fire_at: number; data: string }, [number]>("SELECT id, fire_at, data FROM reminders WHERE fired_at IS NULL AND fire_at <= ? ORDER BY fire_at")
			.all(now)
			.map((r) => ({ id: r.id, fireAt: r.fire_at, data: JSON.parse(r.data) }));
	}

	/** `acked` also marks one that was skipped because it came due too long ago. */
	markReminderFired(id: string, at: number, acked = false): void {
		this.db.query("UPDATE reminders SET fired_at = ?, acked_at = ? WHERE id = ?").run(at, acked ? at : null, id);
	}

	ackReminder(id: string, at: number): boolean {
		return this.db.query("UPDATE reminders SET acked_at = ? WHERE id = ? AND fired_at IS NOT NULL AND acked_at IS NULL").run(at, id).changes > 0;
	}

	/** Fired since `since` but not yet shown on any phone; re-sent when the app reconnects. */
	unackedReminders(since: number): { id: string; data: unknown }[] {
		return this.db
			.query<{ id: string; data: string }, [number]>("SELECT id, data FROM reminders WHERE fired_at >= ? AND acked_at IS NULL ORDER BY fire_at")
			.all(since)
			.map((r) => ({ id: r.id, data: JSON.parse(r.data) }));
	}

	/** When the conversation's current omo session began, and the context note owed to its first prompt. */
	getSessionMeta(convId: string): { startedAt: string | null; handoff: string | null } {
		const row = this.db
			.query<{ session_started_at: string | null; handoff: string | null }, [string]>("SELECT session_started_at, handoff FROM conversations WHERE id = ?")
			.get(convId);
		return { startedAt: row?.session_started_at ?? null, handoff: row?.handoff ?? null };
	}

	setSessionStarted(convId: string, startedAt: string): void {
		this.db.query("UPDATE conversations SET session_started_at = ? WHERE id = ?").run(startedAt, convId);
	}

	setHandoff(convId: string, handoff: string | null): void {
		this.db.query("UPDATE conversations SET handoff = ? WHERE id = ?").run(handoff, convId);
	}

	/** Points the conversation at a fresh omo session file; the old file stays on disk. */
	rotateThread(convId: string, threadId: string, startedAt: string, handoff: string | null): void {
		this.db
			.query("UPDATE conversations SET thread_id = ?, omo_cursor = NULL, session_started_at = ?, handoff = ? WHERE id = ?")
			.run(threadId, startedAt, handoff, convId);
	}

	/** Timestamp of the conversation's latest event, or null when it has none. */
	lastActivity(conv: string): string | null {
		return this.db.query<{ ts: string | null }, [string]>("SELECT MAX(ts) AS ts FROM events WHERE conv = ?").get(conv)?.ts ?? null;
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

	eventsAfter(conv: string, seq: number, limit = -1): StoredEvent[] {
		const rows = this.db
			.query<{ seq: number; conv: string; type: string; data: string; ts: string }, [string, number, number]>(
				"SELECT seq, conv, type, data, ts FROM events WHERE conv = ? AND seq > ? ORDER BY seq LIMIT ?",
			)
			.all(conv, seq, limit);
		return rows.map((r) => ({ ...r, data: JSON.parse(r.data) as unknown }));
	}

	/** The `limit` newest events older than `seq`, oldest first. */
	eventsBefore(conv: string, seq: number, limit: number): StoredEvent[] {
		const rows = this.db
			.query<{ seq: number; conv: string; type: string; data: string; ts: string }, [string, number, number]>(
				"SELECT seq, conv, type, data, ts FROM (SELECT * FROM events WHERE conv = ? AND seq < ? ORDER BY seq DESC LIMIT ?) ORDER BY seq",
			)
			.all(conv, seq, limit);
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

	getSetting(key: string): string | null {
		return this.db.query<{ value: string }, [string]>("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
	}

	setSetting(key: string, value: string): void {
		this.db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
	}

	getMemo(): Memo {
		const row = this.db
			.query<{ text: string; width: number | null; height: number | null; images: string; updated_at: string }, []>(
				"SELECT text, width, height, images, updated_at FROM memo WHERE id = 1",
			)
			.get();
		return row
			? { text: row.text, width: row.width, height: row.height, images: decodeMemoImages(row.images), updatedAt: row.updated_at }
			: { text: "", width: null, height: null, images: [], updatedAt: null };
	}

	setMemo(patch: MemoPatch): Memo & { updatedAt: string } {
		const next = { ...this.getMemo(), ...patch, updatedAt: new Date().toISOString() };
		this.db
			.query(
				"INSERT INTO memo (id, text, width, height, images, updated_at) VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET text = excluded.text, width = excluded.width, height = excluded.height, images = excluded.images, updated_at = excluded.updated_at",
			)
			.run(next.text, next.width, next.height, JSON.stringify(next.images), next.updatedAt);
		return next;
	}

	createDevice(device: { id: string; name: string; secretHash: string; code: string }): DeviceRecord {
		this.db
			.query("INSERT INTO devices (id, name, secret_hash, code, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)")
			.run(device.id, device.name, device.secretHash, device.code, new Date().toISOString());
		const created = this.getDevice(device.id);
		if (!created) throw new Error(`device_create_failed:${device.id}`);
		return created;
	}

	getDevice(id: string): DeviceRecord | null {
		const row = this.db.query<DeviceRow, [string]>("SELECT * FROM devices WHERE id = ?").get(id);
		return row ? toDevice(row) : null;
	}

	listDevices(): DeviceRecord[] {
		return this.db.query<DeviceRow, []>("SELECT * FROM devices ORDER BY created_at").all().map(toDevice);
	}

	getPairingFailures(): number {
		return this.db.query<{ failures: number }, []>("SELECT failures FROM pairing_guard WHERE id = 1").get()?.failures ?? 0;
	}

	addPairingFailure(): void {
		this.db.query("INSERT INTO pairing_guard (id, failures) VALUES (1, 1) ON CONFLICT(id) DO UPDATE SET failures = failures + 1").run();
	}

	resetPairingFailures(): void {
		this.db.query("DELETE FROM pairing_guard").run();
	}

	setDeviceStatus(id: string, status: DeviceStatus): boolean {
		return this.db.query("UPDATE devices SET status = ? WHERE id = ?").run(status, id).changes > 0;
	}

	deleteDevice(id: string): boolean {
		return this.db.query("DELETE FROM devices WHERE id = ?").run(id).changes > 0;
	}

	touchDevice(id: string): void {
		this.db.query("UPDATE devices SET last_seen = ? WHERE id = ?").run(new Date().toISOString(), id);
	}

	snapshotTo(path: string): void {
		this.db.query("VACUUM INTO ?").run(path);
	}

	close(): void {
		this.db.close();
	}
}
