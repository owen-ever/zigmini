import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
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

export type WorkStatus = "submitted" | "running" | "waiting" | "waiting_input" | "completed" | "failed" | "cancelled" | "unknown";
export type WorkCommandKind = "start" | "instruct" | "cancel";
export type WorkDelivery = "pending" | "sending" | "accepted" | "rejected" | "unknown" | "superseded";
export type WorkUpdateKind = "progress" | "waiting" | "question" | "completed" | "failed" | "cancelled" | "observation";

export interface WorkItem {
	readonly id: string;
	readonly ownerConv: string;
	readonly title: string;
	readonly goal: string;
	readonly cwd: string;
	readonly sessionPath: string;
	readonly status: WorkStatus;
	readonly statusReason: string | null;
	readonly latestCommandSeq: number;
	readonly omoCursor: string | null;
	readonly createdAt: string;
	readonly updatedAt: string;
}

export interface WorkCommand {
	readonly id: string;
	readonly workId: string;
	readonly seq: number;
	readonly requestKey: string;
	readonly kind: WorkCommandKind;
	readonly payload: unknown;
	readonly delivery: WorkDelivery;
	readonly disposition: string | null;
	readonly sourceSessionPath: string;
	readonly createdAt: string;
	readonly acceptedAt: string | null;
	readonly error: string | null;
}

export interface WorkUpdate {
	readonly id: string;
	readonly workId: string;
	readonly sourceKey: string;
	readonly kind: WorkUpdateKind;
	readonly commandSeq: number | null;
	readonly summary: string;
	readonly details: unknown;
	readonly receivedAt: string;
	readonly notifiedSessionPath: string | null;
	readonly reportedEventSeq: number | null;
}

export interface WorkCommandRequest {
	readonly requestKey: string;
	readonly sourceSessionPath: string;
	readonly payload: unknown;
}

export interface WorkStartRequest extends WorkCommandRequest {
	readonly ownerConv: string;
	readonly title: string;
	readonly goal: string;
	readonly cwd: string;
	readonly sessionPath: string;
}

export type WorkReport = Pick<WorkUpdate, "sourceKey" | "kind" | "commandSeq" | "summary" | "details">;

export class WorkStoreError extends Error {
	constructor(readonly code: "work_not_found" | "command_not_found" | "request_key_conflict" | "report_conflict" | "invalid_report_command" | "invalid_delivery_transition" | "invalid_publish" | "publish_conflict", readonly ids: readonly string[] = []) {
		super(code);
	}
}

const workColumns = `id, owner_conv AS ownerConv, title, goal, cwd, session_path AS sessionPath,
	status, status_reason AS statusReason, latest_command_seq AS latestCommandSeq, omo_cursor AS omoCursor,
	created_at AS createdAt, updated_at AS updatedAt`;
const commandColumns = `id, work_id AS workId, seq, request_key AS requestKey, kind, payload, delivery,
	disposition, source_session_path AS sourceSessionPath, created_at AS createdAt, accepted_at AS acceptedAt, error`;
const updateColumns = `id, work_id AS workId, source_key AS sourceKey, kind, command_seq AS commandSeq,
	summary, details, received_at AS receivedAt, notified_session_path AS notifiedSessionPath, reported_event_seq AS reportedEventSeq`;

function toWorkCommand(row: Omit<WorkCommand, "payload"> & { payload: string }): WorkCommand {
	return { ...row, payload: JSON.parse(row.payload) };
}

function toWorkUpdate(row: Omit<WorkUpdate, "details"> & { details: string }): WorkUpdate {
	return { ...row, details: JSON.parse(row.details) };
}

function terminalWork(status: WorkStatus): boolean {
	return status === "completed" || status === "failed" || status === "cancelled";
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
		// Keep the work schema upgrade all-or-nothing on existing databases.
		try {
			this.db.transaction(() => {
				this.db.exec(`
					CREATE TABLE IF NOT EXISTS work_items (
						id TEXT PRIMARY KEY, owner_conv TEXT NOT NULL, title TEXT NOT NULL, goal TEXT NOT NULL,
						cwd TEXT NOT NULL, session_path TEXT NOT NULL,
						status TEXT NOT NULL CHECK(status IN ('submitted','running','waiting','waiting_input','completed','failed','cancelled','unknown')),
						status_reason TEXT, latest_command_seq INTEGER NOT NULL DEFAULT 0, omo_cursor TEXT,
						created_at TEXT NOT NULL, updated_at TEXT NOT NULL
					);
					CREATE TABLE IF NOT EXISTS work_commands (
						id TEXT PRIMARY KEY, work_id TEXT NOT NULL REFERENCES work_items(id), seq INTEGER NOT NULL CHECK(seq > 0),
						request_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('start','instruct','cancel')),
						payload TEXT NOT NULL, delivery TEXT NOT NULL CHECK(delivery IN ('pending','sending','accepted','rejected','unknown','superseded')),
						disposition TEXT, source_session_path TEXT NOT NULL, created_at TEXT NOT NULL, accepted_at TEXT, error TEXT,
						UNIQUE(work_id, seq)
					);
					CREATE TABLE IF NOT EXISTS work_updates (
						id TEXT PRIMARY KEY, work_id TEXT NOT NULL REFERENCES work_items(id), source_key TEXT NOT NULL,
						kind TEXT NOT NULL CHECK(kind IN ('progress','waiting','question','completed','failed','cancelled','observation')),
						command_seq INTEGER, summary TEXT NOT NULL, details TEXT NOT NULL, received_at TEXT NOT NULL,
						notified_session_path TEXT, reported_event_seq INTEGER REFERENCES events(seq), UNIQUE(work_id, source_key)
					);
					CREATE INDEX IF NOT EXISTS work_updates_unreported ON work_updates(reported_event_seq, work_id);
				`);
			}).immediate();
		} catch (error) {
			this.db.close();
			throw error;
		}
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

	getWork(id: string): WorkItem | null {
		return this.db.query<WorkItem, [string]>(`SELECT ${workColumns} FROM work_items WHERE id = ?`).get(id);
	}

	listWorks(ownerConv: string): WorkItem[] {
		return this.db.query<WorkItem, [string]>(`SELECT ${workColumns} FROM work_items WHERE owner_conv = ? ORDER BY created_at, id`).all(ownerConv);
	}

	getWorkCommand(id: string): WorkCommand | null {
		const row = this.db.query<Omit<WorkCommand, "payload"> & { payload: string }, [string]>(`SELECT ${commandColumns} FROM work_commands WHERE id = ?`).get(id);
		return row ? toWorkCommand(row) : null;
	}

	private workCommandByKey(key: string): WorkCommand | null {
		const row = this.db.query<Omit<WorkCommand, "payload"> & { payload: string }, [string]>(`SELECT ${commandColumns} FROM work_commands WHERE request_key = ?`).get(key);
		return row ? toWorkCommand(row) : null;
	}

	listWorkCommands(workId: string): WorkCommand[] {
		return this.db.query<Omit<WorkCommand, "payload"> & { payload: string }, [string]>(`SELECT ${commandColumns} FROM work_commands WHERE work_id = ? ORDER BY seq`).all(workId).map(toWorkCommand);
	}

	/** Atomically creates the work and its first command; retries return the original identities. */
	createWork(request: WorkStartRequest): { work: WorkItem; command: WorkCommand } {
		return this.db.transaction(() => {
			const existing = this.workCommandByKey(request.requestKey);
			if (existing) {
				const work = this.getWork(existing.workId);
				if (!work || existing.kind !== "start" || existing.sourceSessionPath !== request.sourceSessionPath ||
					!isDeepStrictEqual(existing.payload, request.payload) || work.ownerConv !== request.ownerConv ||
					work.title !== request.title || work.goal !== request.goal || work.cwd !== request.cwd || work.sessionPath !== request.sessionPath) {
					throw new WorkStoreError("request_key_conflict", [request.requestKey]);
				}
				return { work, command: existing };
			}
			const now = new Date().toISOString();
			const work: WorkItem = { id: crypto.randomUUID(), ownerConv: request.ownerConv, title: request.title, goal: request.goal,
				cwd: request.cwd, sessionPath: request.sessionPath, status: "submitted", statusReason: null,
				latestCommandSeq: 1, omoCursor: null, createdAt: now, updatedAt: now };
			this.db.query("INSERT INTO work_items (id, owner_conv, title, goal, cwd, session_path, status, latest_command_seq, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'submitted', 0, ?, ?)")
				.run(work.id, work.ownerConv, work.title, work.goal, work.cwd, work.sessionPath, now, now);
			const command = this.insertWorkCommand(work.id, { ...request, kind: "start" }, now);
			return { work, command };
		}).immediate();
	}

	addWorkCommand(workId: string, request: WorkCommandRequest & { readonly kind: "instruct" | "cancel" }): WorkCommand {
		return this.db.transaction(() => {
			const existing = this.workCommandByKey(request.requestKey);
			if (existing) {
				if (existing.workId !== workId || existing.kind !== request.kind || existing.sourceSessionPath !== request.sourceSessionPath || !isDeepStrictEqual(existing.payload, request.payload)) {
					throw new WorkStoreError("request_key_conflict", [request.requestKey]);
				}
				return existing;
			}
			return this.insertWorkCommand(workId, request, new Date().toISOString());
		}).immediate();
	}

	private insertWorkCommand(workId: string, request: WorkCommandRequest & { readonly kind: WorkCommandKind }, now: string): WorkCommand {
		const work = this.getWork(workId);
		if (!work) throw new WorkStoreError("work_not_found", [workId]);
		const command: WorkCommand = { id: crypto.randomUUID(), workId, seq: work.latestCommandSeq + 1,
			requestKey: request.requestKey, kind: request.kind, payload: request.payload, delivery: "pending", disposition: null,
			sourceSessionPath: request.sourceSessionPath, createdAt: now, acceptedAt: null, error: null };
		this.db.query("INSERT INTO work_commands (id, work_id, seq, request_key, kind, payload, delivery, source_session_path, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)")
			.run(command.id, workId, command.seq, command.requestKey, command.kind, JSON.stringify(command.payload), command.sourceSessionPath, now);
		this.db.query("UPDATE work_items SET latest_command_seq = ?, status = ?, status_reason = ?, updated_at = ? WHERE id = ?")
			.run(command.seq, request.kind === "instruct" ? "submitted" : work.status, request.kind === "instruct" ? null : work.statusReason, now, workId);
		return command;
	}

	/** A positive receipt wins over a delayed timeout. Unknown is never made pending for retry. */
	setWorkCommandDelivery(id: string, delivery: WorkDelivery, evidence: { disposition?: string; error?: string } = {}): WorkCommand {
		return this.db.transaction(() => {
			const command = this.getWorkCommand(id);
			if (!command) throw new WorkStoreError("command_not_found", [id]);
			if (command.delivery === "accepted" || command.delivery === "superseded") return command;
			const transitions: Record<WorkDelivery, readonly WorkDelivery[]> = {
				pending: ["sending", "accepted", "rejected", "superseded"], sending: ["accepted", "rejected", "unknown"],
				unknown: ["accepted", "rejected", "superseded"], rejected: ["superseded"], accepted: [], superseded: [],
			};
			if (command.delivery !== delivery && !transitions[command.delivery].includes(delivery)) throw new WorkStoreError("invalid_delivery_transition", [id]);
			const next: WorkCommand = { ...command, delivery, disposition: evidence.disposition ?? command.disposition,
				acceptedAt: delivery === "accepted" ? new Date().toISOString() : command.acceptedAt,
				error: delivery === "accepted" ? null : evidence.error ?? command.error };
			this.db.query("UPDATE work_commands SET delivery = ?, disposition = ?, accepted_at = ?, error = ? WHERE id = ?")
				.run(next.delivery, next.disposition, next.acceptedAt, next.error, id);
			return next;
		}).immediate();
	}

	getWorkUpdate(id: string): WorkUpdate | null {
		const row = this.db.query<Omit<WorkUpdate, "details"> & { details: string }, [string]>(`SELECT ${updateColumns} FROM work_updates WHERE id = ?`).get(id);
		return row ? toWorkUpdate(row) : null;
	}

	listWorkUpdates(workId: string): WorkUpdate[] {
		return this.db.query<Omit<WorkUpdate, "details"> & { details: string }, [string]>(`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? ORDER BY rowid`).all(workId).map(toWorkUpdate);
	}

	unreportedWorkUpdates(ownerConv: string): WorkUpdate[] {
		return this.db.query<Omit<WorkUpdate, "details"> & { details: string }, [string]>(`SELECT ${updateColumns} FROM work_updates WHERE reported_event_seq IS NULL AND work_id IN (SELECT id FROM work_items WHERE owner_conv = ?) ORDER BY rowid`).all(ownerConv).map(toWorkUpdate);
	}

	/** The caller supplies a cursor only while consuming entries in session order, never from live HTTP. */
	recordWorkUpdate(workId: string, report: WorkReport, cursor?: string): WorkUpdate {
		return this.db.transaction(() => {
			const work = this.getWork(workId);
			if (!work) throw new WorkStoreError("work_not_found", [workId]);
			const row = this.db.query<Omit<WorkUpdate, "details"> & { details: string }, [string, string]>(`SELECT ${updateColumns} FROM work_updates WHERE work_id = ? AND source_key = ?`).get(workId, report.sourceKey);
			if (row) {
				const existing = toWorkUpdate(row);
				if (existing.kind !== report.kind || existing.commandSeq !== report.commandSeq || existing.summary !== report.summary || !isDeepStrictEqual(existing.details, report.details)) {
					throw new WorkStoreError("report_conflict", [existing.id]);
				}
				if (cursor !== undefined) this.db.query("UPDATE work_items SET omo_cursor = ? WHERE id = ?").run(cursor, workId);
				return existing;
			}
			const command = this.listWorkCommands(workId).find((c) => c.seq === report.commandSeq);
			if ((!command && report.commandSeq !== null) || (!command && report.kind !== "observation")) {
				throw new WorkStoreError("invalid_report_command", [workId]);
			}
			// Structured reports prove receipt of this envelope; an ordinary observation does not.
			if (command && report.kind !== "observation" && (command.delivery === "pending" || command.delivery === "sending" || command.delivery === "unknown")) {
				this.setWorkCommandDelivery(command.id, "accepted", { disposition: "work_report" });
			}
			const accepted = command && this.getWorkCommand(command.id)?.delivery === "accepted";
			let status = work.status;
			const states: Record<WorkUpdateKind, WorkStatus | null> = {
				progress: "running", waiting: "waiting", question: "waiting_input", completed: "completed", failed: "failed", cancelled: "cancelled", observation: null,
			};
			const nextStatus = states[report.kind];
			if (accepted && report.commandSeq === work.latestCommandSeq && nextStatus !== null) {
				const lastTerminal = this.db.query<{ seq: number | null }, [string]>("SELECT MAX(command_seq) AS seq FROM work_updates WHERE work_id = ? AND kind IN ('completed','failed','cancelled')").get(workId)?.seq ?? 0;
				if (!terminalWork(work.status) || (terminalWork(nextStatus) && command.seq > lastTerminal)) status = nextStatus;
			}
			const update: WorkUpdate = { ...report, id: crypto.randomUUID(), workId, receivedAt: new Date().toISOString(), notifiedSessionPath: null, reportedEventSeq: null };
			this.db.query("INSERT INTO work_updates (id, work_id, source_key, kind, command_seq, summary, details, received_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
				.run(update.id, workId, report.sourceKey, report.kind, report.commandSeq, report.summary, JSON.stringify(report.details), update.receivedAt);
			this.db.query("UPDATE work_items SET status = ?, status_reason = ?, omo_cursor = ?, updated_at = ? WHERE id = ?")
				.run(status, status !== work.status ? report.summary : work.statusReason, cursor ?? work.omoCursor, update.receivedAt, workId);
			return update;
		}).immediate();
	}

	markWorkUpdateNotified(id: string, sessionPath: string): boolean {
		return this.db.query("UPDATE work_updates SET notified_session_path = ? WHERE id = ?").run(sessionPath, id).changes > 0;
	}

	/** All reported: return prior events. Mixed reported/unreported: require a rewritten message. */
	publishWorkUpdates(ownerConv: string, updateIds: readonly string[], text: string): StoredEvent[] {
		return this.db.transaction(() => {
			if (!updateIds.length) throw new WorkStoreError("invalid_publish");
			const updates = [...new Set(updateIds)].map((id) => {
				const update = this.getWorkUpdate(id);
				if (!update || this.getWork(update.workId)?.ownerConv !== ownerConv) throw new WorkStoreError("invalid_publish", [id]);
				return update;
			});
			const unreported = updates.filter((u) => u.reportedEventSeq === null);
			if (unreported.length === 0) {
				return [...new Set(updates.map((u) => u.reportedEventSeq))].map((seq) => {
					const event = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [number | null]>("SELECT * FROM events WHERE seq = ?").get(seq);
					if (!event) throw new WorkStoreError("invalid_publish");
					return { ...event, data: JSON.parse(event.data) };
				});
			}
			if (unreported.length !== updates.length) throw new WorkStoreError("publish_conflict", unreported.map((u) => u.id));
			const event = this.appendEvent(ownerConv, "message.final", { text });
			for (const update of updates) this.db.query("UPDATE work_updates SET reported_event_seq = ? WHERE id = ?").run(event.seq, update.id);
			return [event];
		}).immediate();
	}

	snapshotTo(path: string): void {
		this.db.query("VACUUM INTO ?").run(path);
	}

	close(): void {
		this.db.close();
	}
}
