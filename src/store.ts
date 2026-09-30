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

export type MainInputSource =
	| { origin: "user"; input_ref: { message_seq: number } }
	| { origin: "work_update"; input_ref: { update_ids: string[]; notification_id: string } };

export type MainInput = MainInputSource & {
	session_path: string;
	handoff: string | null;
};

export interface MainTurn {
	seq: number;
	source: MainInputSource;
	inputs: StoredEvent[];
	reportEventSeq: number | null;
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
	constructor(readonly code: "work_not_found" | "command_not_found" | "request_key_conflict" | "report_conflict" | "invalid_report_command" | "invalid_delivery_transition" | "invalid_publish" | "publish_conflict" | "unresolved_work_commands", readonly ids: readonly string[] = []) {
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

export type DecisionMethod = "select" | "confirm" | "input" | "editor" | "question" | "unknown";
export type DecisionBinding = "live" | "expired" | "closed" | "unknown";
export type DecisionStatus = "pending" | "submitted" | "delivered" | "needs_review" | "closed";
export type DecisionRoute = "live_response" | "follow_up_command";

export interface Decision {
	readonly id: string;
	readonly revision: number;
	readonly ownerConv: string;
	readonly scope: string;
	readonly workId: string | null;
	readonly sourceSessionPath: string | null;
	readonly sourceRequestId: string;
	readonly sourceCommandSeq: number | null;
	readonly legacyActionId: string | null;
	readonly method: DecisionMethod;
	readonly permission: boolean;
	readonly required: boolean;
	readonly payload: unknown;
	readonly bindingState: DecisionBinding;
	readonly deadlineAt: number | null;
	readonly status: DecisionStatus;
	readonly submissionId: string | null;
	readonly submissionRevision: number | null;
	readonly submissionMode: "answer" | "resume" | null;
	readonly answer: unknown;
	readonly commandId: string | null;
	readonly answerRoute: DecisionRoute | null;
	readonly supersededBy: string | null;
	readonly reason: string | null;
	readonly createdAt: string;
	readonly updatedAt: string;
}

export interface DecisionRequest {
	readonly ownerConv: string;
	readonly scope: string;
	readonly workId?: string | null;
	readonly sourceSessionPath: string | null;
	readonly sourceRequestId: string;
	readonly sourceCommandSeq?: number | null;
	readonly legacyActionId?: string | null;
	readonly method: Exclude<DecisionMethod, "unknown">;
	readonly permission?: boolean;
	readonly required?: boolean;
	readonly payload: unknown;
	readonly bindingState: DecisionBinding;
	readonly deadlineAt?: number | null;
}

export interface DecisionSubmission {
	readonly expectedRevision: number;
	readonly submissionId: string;
	readonly mode: "answer" | "resume";
	readonly response: unknown;
	/** Positive pending-request observation by the caller, not a persisted live flag alone. */
	readonly liveBinding?: { readonly sourceSessionPath: string; readonly sourceRequestId: string };
}

export interface DecisionCounters {
	readonly pending: number;
	readonly submitted: number;
	readonly needsReview: number;
	readonly unresolved: number;
	readonly required: number;
}

export interface DecisionPage {
	readonly decisions: readonly Decision[];
	readonly nextCursor: string | null;
	readonly counters: DecisionCounters;
}

export class DecisionStoreError extends Error {
	constructor(readonly code: "decision_not_found" | "decision_conflict" | "submission_conflict" | "source_conflict" | "invalid_decision" | "invalid_decision_answer" | "invalid_decision_cursor" | "invalid_decision_transition", readonly decision: Decision | null = null) {
		super(code);
	}
}

type DecisionRow = Omit<Decision, "permission" | "required" | "payload" | "answer"> & { permission: number; required: number; payload: string; answer: string | null };
const decisionColumns = `id, revision, owner_conv AS ownerConv, scope, work_id AS workId,
	source_session_path AS sourceSessionPath, source_request_id AS sourceRequestId, source_command_seq AS sourceCommandSeq,
	legacy_action_id AS legacyActionId, method, permission, required, payload, binding_state AS bindingState,
	deadline_at AS deadlineAt, status, submission_id AS submissionId, submission_revision AS submissionRevision,
	submission_mode AS submissionMode, answer, command_id AS commandId, answer_route AS answerRoute,
	superseded_by AS supersededBy, reason, created_at AS createdAt, updated_at AS updatedAt`;
const unresolvedDecisions = "status IN ('pending','submitted','needs_review')";

function toDecision(row: DecisionRow): Decision {
	return { ...row, permission: row.permission === 1, required: row.required === 1,
		payload: JSON.parse(row.payload), answer: row.answer === null ? null : JSON.parse(row.answer) };
}

function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Checks structural completeness, not the semantic appropriateness of a historical answer. */
function completeDecisionAnswer(method: DecisionMethod, payload: unknown, response: unknown): boolean {
	if (!object(response) || !object(payload)) return false;
	switch (method) {
		case "select": return typeof response.value === "string" && Array.isArray(payload.options) && payload.options.includes(response.value);
		case "confirm": return typeof response.confirmed === "boolean";
		case "input":
		case "editor": return typeof response.value === "string";
		case "question": {
			if (!Array.isArray(payload.questions) || payload.questions.length === 0 || !object(response.answers)) return false;
			const answers = response.answers;
			return payload.questions.every((q: unknown) => {
				if (!object(q) || typeof q.id !== "string") return false;
				const answer = answers[q.id];
				if (answer === undefined && q.required === false) return true;
				if (!object(answer) || !Array.isArray(answer.selected) || !answer.selected.every((v: unknown) => typeof v === "string") ||
					(answer.text !== undefined && typeof answer.text !== "string")) return false;
				if (q.multiSelect !== true && answer.selected.length > 1) return false;
				const options = q.options;
				if (!Array.isArray(options) || !answer.selected.every((v: unknown) => options.some((o: unknown) => object(o) && o.label === v))) return false;
				return q.required === false || answer.selected.length > 0 || (typeof answer.text === "string" && answer.text.trim().length > 0);
			});
		}
		case "unknown": return false;
	}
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
		try {
			this.db.transaction(() => {
				this.db.exec(`
					CREATE TABLE IF NOT EXISTS decisions (
						id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision > 0),
						owner_conv TEXT NOT NULL, scope TEXT NOT NULL, work_id TEXT,
						source_session_path TEXT, source_request_id TEXT NOT NULL, source_command_seq INTEGER,
						legacy_action_id TEXT, method TEXT NOT NULL CHECK(method IN ('select','confirm','input','editor','question','unknown')),
						permission INTEGER NOT NULL CHECK(permission IN (0,1)), required INTEGER NOT NULL CHECK(required IN (0,1)),
						payload TEXT NOT NULL, binding_state TEXT NOT NULL CHECK(binding_state IN ('live','expired','closed','unknown')),
						deadline_at INTEGER, status TEXT NOT NULL CHECK(status IN ('pending','submitted','delivered','needs_review','closed')),
						submission_id TEXT UNIQUE, submission_revision INTEGER, submission_mode TEXT CHECK(submission_mode IN ('answer','resume')),
						answer TEXT, command_id TEXT, answer_route TEXT CHECK(answer_route IN ('live_response','follow_up_command')),
						superseded_by TEXT, reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
						CHECK(permission = 0 OR required = 1), UNIQUE(scope, source_session_path, source_request_id), UNIQUE(scope, legacy_action_id)
					);
					CREATE UNIQUE INDEX IF NOT EXISTS decisions_null_source ON decisions(scope, source_request_id) WHERE source_session_path IS NULL;
					CREATE INDEX IF NOT EXISTS decisions_inbox ON decisions(created_at DESC, id DESC) WHERE ${unresolvedDecisions};
					CREATE INDEX IF NOT EXISTS decisions_work ON decisions(work_id, required, status);
				`);
				this.backfillDecisions();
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

	getEvent(seq: number): StoredEvent | null {
		const row = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [number]>("SELECT * FROM events WHERE seq = ?").get(seq);
		return row ? { ...row, data: JSON.parse(row.data) } : null;
	}

	/**
	 * Input intent is durable before the RPC write, including the interval before agent_start.
	 * A user steer makes the whole active turn a user turn; an older delegation does not.
	 */
	mainTurn(conv: string): MainTurn | null {
		const completed = this.lastSeq(conv, "turn.completed");
		const pending = (this.getEvent(completed)?.data as { pending_input_seqs?: number[] } | undefined)?.pending_input_seqs ?? [];
		const carried = pending.map((seq) => this.getEvent(seq)).filter((event): event is StoredEvent =>
			event !== null && event.conv === conv && event.type === "main.input");
		const events = this.eventsAfter(conv, completed);
		const first = carried[0] ?? events.find((event) => event.type === "main.input" || event.type === "turn.started");
		if (!first) return null;
		const inputs = [...carried, ...events.filter((event) => event.type === "main.input")];
		const sources = [...carried, ...events.filter((event) => event.type === "main.input" || event.type === "turn.started")]
			.map((event) => event.data as Partial<MainInputSource>);
		const explicit = [...sources].reverse().find((source) => source.origin === "user")
			?? sources.find((source) => source.origin === "work_update");
		const source: MainInputSource = explicit?.origin === "work_update" && explicit.input_ref
			? { origin: "work_update", input_ref: explicit.input_ref }
			: {
				origin: "user",
				input_ref: explicit?.origin === "user" && explicit.input_ref
					? explicit.input_ref : { message_seq: this.lastSeq(conv, "message.user") },
			};
		const report = events.filter((event) => event.type === "message.final"
			&& Array.isArray((event.data as { work_update_ids?: unknown }).work_update_ids)).at(-1);
		return { seq: first.seq, source, inputs, reportEventSeq: report?.seq ?? null };
	}

	mainInputConsumed(input: StoredEvent): boolean {
		return this.eventsAfter(input.conv, input.seq).some((event) =>
			event.type === "main.input.consumed" && (event.data as { input_seq?: number }).input_seq === input.seq);
	}

	/** Exact custom-message delivery/history proves consumption; a queue ACK alone does not. */
	consumeMainInput(input: StoredEvent): void {
		this.db.transaction(() => {
			this.ackMainInput(input);
			if (!this.mainInputConsumed(input)) this.appendEvent(input.conv, "main.input.consumed", { input_seq: input.seq });
		}).immediate();
	}

	/** Positive RPC receipt or the exact custom-message history entry, never merely agent idle. */
	ackMainInput(input: StoredEvent): void {
		this.db.transaction(() => {
			const data = input.data as MainInput;
			const acknowledged = this.eventsAfter(input.conv, input.seq).some((event) =>
				event.type === "main.input.ack" && (event.data as { input_seq?: number }).input_seq === input.seq);
			if (!acknowledged) this.appendEvent(input.conv, "main.input.ack", { input_seq: input.seq, session_path: data.session_path });
			if (data.origin === "work_update") {
				for (const id of data.input_ref.update_ids) this.markWorkUpdateNotified(id, data.session_path);
			}
			// A delayed receipt for a replaced main must not consume its successor's handoff.
			if (data.handoff !== null) {
				this.db.query("UPDATE conversations SET handoff = NULL WHERE id = ? AND thread_id = ? AND handoff = ?")
					.run(input.conv, data.session_path, data.handoff);
			}
		}).immediate();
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

	/** Acceptance and definitely-unsent intent precede every session-admission await. */
	acceptMainUser(conv: string, data: unknown): StoredEvent {
		return this.db.transaction(() => {
			const message = this.appendEvent(conv, "message.user", data);
			this.appendEvent(conv, "main.user.pending", { message_seq: message.seq });
			return message;
		}).immediate();
	}

	mainUserDispatched(conv: string, messageSeq: number): boolean {
		return this.db.query<{ seq: number }, [string, number]>(
			"SELECT seq FROM events WHERE conv = ? AND type = 'main.user.dispatched' AND json_extract(data, '$.message_seq') = ? LIMIT 1",
		).get(conv, messageSeq) !== null;
	}

	pendingMainUsers(conv: string): StoredEvent[] {
		const rows = this.db.query<Omit<StoredEvent, "data"> & { data: string }, [string]>(`
			SELECT message.* FROM events AS message
			JOIN events AS intent ON intent.conv = message.conv AND intent.type = 'main.user.pending'
				AND json_extract(intent.data, '$.message_seq') = message.seq
			WHERE message.conv = ? AND message.type = 'message.user'
				AND NOT EXISTS (
					SELECT 1 FROM events AS dispatched
					WHERE dispatched.conv = message.conv AND dispatched.type = 'main.user.dispatched'
						AND json_extract(dispatched.data, '$.message_seq') = message.seq
				)
			ORDER BY message.seq
		`).all(conv);
		return rows.map((row) => ({ ...row, data: JSON.parse(row.data) }));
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

	/** Runtime evidence changes observation state, never command receipt or a known terminal result. */
	observeWork(workId: string, status: "running" | "unknown", reason: string): WorkItem {
		return this.db.transaction(() => {
			const work = this.getWork(workId);
			if (!work) throw new WorkStoreError("work_not_found", [workId]);
			if (terminalWork(work.status) || work.status === status) return work;
			const observation = this.recordWorkUpdate(workId, {
				sourceKey: `observation:${crypto.randomUUID()}`,
				kind: "observation",
				commandSeq: null,
				summary: reason,
				details: { status, previousStatus: work.status, previousReason: work.statusReason },
			});
			this.db.query("UPDATE work_items SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?")
				.run(status, reason, observation.receivedAt, workId);
			return { ...work, status, statusReason: reason, updatedAt: observation.receivedAt };
		}).immediate();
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
		const result = this.db.transaction(() => {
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
			if (accepted && report.kind === "completed" && report.commandSeq === work.latestCommandSeq) {
				const unresolved = this.listWorkCommands(workId).filter((c) => ["pending", "sending", "unknown"].includes(c.delivery));
				if (unresolved.length > 0) {
					// Commit the positive receipt above, but neither completion nor its cursor.
					// Returning the error lets this transaction commit before the caller receives the rejection.
					return new WorkStoreError("unresolved_work_commands", unresolved.map((c) => c.id));
				}
			}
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
		if (result instanceof WorkStoreError) throw result;
		return result;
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
			const event = this.appendEvent(ownerConv, "message.final", { text, work_update_ids: updates.map((update) => update.id) });
			for (const update of updates) this.db.query("UPDATE work_updates SET reported_event_seq = ? WHERE id = ?").run(event.seq, update.id);
			return [event];
		}).immediate();
	}

	getDecision(id: string): Decision | null {
		const row = this.db.query<DecisionRow, [string]>(`SELECT ${decisionColumns} FROM decisions WHERE id = ?`).get(id);
		return row ? toDecision(row) : null;
	}

	getDecisionBySource(source: Pick<Decision, "scope" | "sourceSessionPath" | "sourceRequestId">): Decision | null {
		const row = this.db.query<DecisionRow, [string, string | null, string]>(`SELECT ${decisionColumns} FROM decisions WHERE scope = ? AND source_session_path IS ? AND source_request_id = ?`)
			.get(source.scope, source.sourceSessionPath, source.sourceRequestId);
		return row ? toDecision(row) : null;
	}

	getDecisionByAlias(scope: string, actionId: string): Decision | null {
		const row = this.db.query<DecisionRow, [string, string]>(`SELECT ${decisionColumns} FROM decisions WHERE scope = ? AND legacy_action_id = ?`).get(scope, actionId);
		return row ? toDecision(row) : null;
	}

	private decisionAtRevision(id: string, revision: number): Decision {
		const decision = this.getDecision(id);
		if (!decision) throw new DecisionStoreError("decision_not_found");
		if (decision.revision !== revision) throw new DecisionStoreError("decision_conflict", decision);
		return decision;
	}

	createDecision(request: DecisionRequest): Decision {
		if (!request.ownerConv || !request.sourceRequestId || !object(request.payload) ||
			request.scope !== (request.workId ? `work:${request.workId}` : `conv:${request.ownerConv}`) ||
			(request.sourceSessionPath !== null && !request.sourceSessionPath) ||
			(request.sourceCommandSeq != null && (!Number.isSafeInteger(request.sourceCommandSeq) || request.sourceCommandSeq < 1)) ||
			(request.deadlineAt != null && !Number.isSafeInteger(request.deadlineAt))) throw new DecisionStoreError("invalid_decision");
		return this.db.transaction(() => {
			const existing = this.getDecisionBySource(request);
			const required = request.permission === true || request.required !== false;
			if (existing) {
				if (existing.ownerConv !== request.ownerConv || existing.workId !== (request.workId ?? null) ||
					existing.sourceCommandSeq !== (request.sourceCommandSeq ?? null) || existing.method !== request.method ||
					existing.permission !== (request.permission ?? false) || existing.required !== required ||
					!isDeepStrictEqual(existing.payload, request.payload) || existing.legacyActionId !== (request.legacyActionId ?? null)) {
					throw new DecisionStoreError("source_conflict", existing);
				}
				return existing;
			}
			if (request.legacyActionId && this.getDecisionByAlias(request.scope, request.legacyActionId)) throw new DecisionStoreError("source_conflict");
			const now = new Date().toISOString();
			const decision: Decision = { id: crypto.randomUUID(), revision: 1, ownerConv: request.ownerConv, scope: request.scope,
				workId: request.workId ?? null, sourceSessionPath: request.sourceSessionPath, sourceRequestId: request.sourceRequestId,
				sourceCommandSeq: request.sourceCommandSeq ?? null, legacyActionId: request.legacyActionId ?? null,
				method: request.method, permission: request.permission ?? false, required, payload: request.payload,
				bindingState: request.bindingState, deadlineAt: request.deadlineAt ?? null,
				status: request.bindingState === "unknown" ? "needs_review" : "pending",
				submissionId: null, submissionRevision: null, submissionMode: null, answer: null, commandId: null, answerRoute: null,
				supersededBy: null, reason: request.bindingState === "unknown" ? "binding_unknown" : request.bindingState === "closed" ? "report_only" : null,
				createdAt: now, updatedAt: now };
			this.insertDecision(decision);
			return decision;
		}).immediate();
	}

	private insertDecision(d: Decision): void {
		this.db.query(`INSERT INTO decisions (id, revision, owner_conv, scope, work_id, source_session_path, source_request_id,
			source_command_seq, legacy_action_id, method, permission, required, payload, binding_state, deadline_at, status,
			submission_id, submission_revision, submission_mode, answer, command_id, answer_route, superseded_by, reason, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
			.run(d.id, d.revision, d.ownerConv, d.scope, d.workId, d.sourceSessionPath, d.sourceRequestId, d.sourceCommandSeq,
				d.legacyActionId, d.method, Number(d.permission), Number(d.required), JSON.stringify(d.payload), d.bindingState, d.deadlineAt,
				d.status, d.submissionId, d.submissionRevision, d.submissionMode, d.answer === null ? null : JSON.stringify(d.answer),
				d.commandId, d.answerRoute, d.supersededBy, d.reason, d.createdAt, d.updatedAt);
	}

	/** Question/options edits share the same revision as binding and submission changes. */
	reviseDecision(id: string, expectedRevision: number, question: { readonly payload: unknown; readonly required?: boolean }): Decision {
		if (!object(question.payload)) throw new DecisionStoreError("invalid_decision");
		return this.db.transaction(() => {
			const d = this.decisionAtRevision(id, expectedRevision);
			if (d.submissionId !== null || d.status === "delivered" || d.status === "closed") throw new DecisionStoreError("decision_conflict", d);
			const next = { ...d, payload: question.payload, required: d.permission || (question.required ?? d.required), revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query("UPDATE decisions SET payload = ?, required = ?, revision = ?, updated_at = ? WHERE id = ?")
				.run(JSON.stringify(next.payload), Number(next.required), next.revision, next.updatedAt, id);
			return next;
		}).immediate();
	}

	/** Expiry changes only the binding; it never disposes of pending intent or switches routes. */
	setDecisionBinding(id: string, expectedRevision: number, binding: { readonly state: DecisionBinding; readonly reason: string }): Decision {
		if (!binding.reason) throw new DecisionStoreError("invalid_decision_transition");
		return this.db.transaction(() => {
			const d = this.decisionAtRevision(id, expectedRevision);
			if (d.status === "delivered" || d.status === "closed") return d;
			const next = { ...d, bindingState: binding.state, reason: binding.reason,
				status: binding.state === "unknown" ? "needs_review" as const : d.status, revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query("UPDATE decisions SET binding_state = ?, status = ?, reason = ?, revision = ?, updated_at = ? WHERE id = ?")
				.run(next.bindingState, next.status, next.reason, next.revision, next.updatedAt, id);
			return next;
		}).immediate();
	}

	/** Persists the actual selection and the one chosen route before any external dispatch. */
	submitDecision(id: string, request: DecisionSubmission): Decision {
		if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(request.submissionId) ||
			!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 1) throw new DecisionStoreError("invalid_decision_answer");
		return this.db.transaction(() => {
			const d = this.getDecision(id);
			if (!d) throw new DecisionStoreError("decision_not_found");
			const prior = this.db.query<{ id: string }, [string]>("SELECT id FROM decisions WHERE submission_id = ?").get(request.submissionId);
			if (prior) {
				if (prior.id !== id || d.submissionRevision !== request.expectedRevision || d.submissionMode !== request.mode || !isDeepStrictEqual(d.answer, request.response)) {
					throw new DecisionStoreError("submission_conflict", d);
				}
				return d;
			}
			if (d.revision !== request.expectedRevision || d.submissionId !== null || d.status === "delivered" || d.status === "closed") throw new DecisionStoreError("decision_conflict", d);
			const response = request.response;
			const cancelled = object(response) && response.cancelled === true && Object.keys(response).length === 1;
			const keys = d.method === "question" ? ["answers", "comment"] : d.method === "confirm" ? ["confirmed"] : ["value"];
			if (!object(response) || (!cancelled && (!completeDecisionAnswer(d.method, d.payload, response) ||
				Object.keys(response).some((key) => !keys.includes(key)) || (response.comment !== undefined && typeof response.comment !== "string")))) {
				throw new DecisionStoreError("invalid_decision_answer", d);
			}
			let route: DecisionRoute | null = null;
			switch (request.mode) {
				case "answer":
					if (d.bindingState === "expired" || d.bindingState === "closed" || (cancelled && d.bindingState !== "live")) throw new DecisionStoreError("invalid_decision_answer", d);
					if (d.bindingState === "live" && d.sourceSessionPath !== null &&
						request.liveBinding?.sourceSessionPath === d.sourceSessionPath && request.liveBinding.sourceRequestId === d.sourceRequestId) route = "live_response";
					break;
				case "resume":
					if (cancelled || d.permission || d.bindingState === "live") throw new DecisionStoreError("invalid_decision_answer", d);
					if (d.bindingState === "expired" || (d.bindingState === "closed" && d.reason === "report_only")) route = "follow_up_command";
					break;
				default: throw new DecisionStoreError("invalid_decision_answer", d);
			}
			const next: Decision = { ...d, submissionId: request.submissionId, submissionRevision: d.revision, submissionMode: request.mode,
				answer: response, answerRoute: route, status: cancelled || route === null ? "needs_review" : "submitted",
				reason: cancelled ? "user_deferred" : route === null ? "binding_unknown" : null,
				revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query(`UPDATE decisions SET submission_id = ?, submission_revision = ?, submission_mode = ?, answer = ?, answer_route = ?,
				status = ?, reason = ?, revision = ?, updated_at = ? WHERE id = ?`)
				.run(next.submissionId, next.submissionRevision, next.submissionMode, JSON.stringify(response), route, next.status, next.reason, next.revision, next.updatedAt, id);
			return next;
		}).immediate();
	}

	/** Storage transition only: receipt correlation and system-close authorization belong to the decision service. */
	transitionDecision(id: string, expectedRevision: number, transition: { readonly status: "delivered" | "needs_review" | "closed"; readonly reason: string; readonly commandId?: string }): Decision {
		if (!transition.reason) throw new DecisionStoreError("invalid_decision_transition");
		return this.db.transaction(() => {
			const d = this.decisionAtRevision(id, expectedRevision);
			if (d.status === "delivered" || d.status === "closed" ||
				(transition.status === "delivered" && (d.submissionId === null || d.answerRoute === null || (object(d.answer) && d.answer.cancelled === true))) ||
				(transition.commandId !== undefined && (d.answerRoute !== "follow_up_command" || (d.commandId !== null && d.commandId !== transition.commandId)))) {
				throw new DecisionStoreError("invalid_decision_transition", d);
			}
			const next: Decision = { ...d, status: transition.status, reason: transition.reason, commandId: transition.commandId ?? d.commandId,
				revision: d.revision + 1, updatedAt: new Date().toISOString() };
			this.db.query("UPDATE decisions SET status = ?, reason = ?, command_id = ?, revision = ?, updated_at = ? WHERE id = ?")
				.run(next.status, next.reason, next.commandId, next.revision, next.updatedAt, id);
			return next;
		}).immediate();
	}

	decisionCounters(): DecisionCounters {
		const counts = this.db.query<{ status: DecisionStatus; count: number; required: number }, []>(`SELECT status, COUNT(*) AS count, SUM(required) AS required FROM decisions WHERE ${unresolvedDecisions} GROUP BY status`).all();
		return { pending: counts.find((c) => c.status === "pending")?.count ?? 0,
			submitted: counts.find((c) => c.status === "submitted")?.count ?? 0,
			needsReview: counts.find((c) => c.status === "needs_review")?.count ?? 0,
			unresolved: counts.reduce((sum, c) => sum + c.count, 0), required: counts.reduce((sum, c) => sum + c.required, 0) };
	}

	listDecisions(options: { readonly limit?: number; readonly cursor?: string } = {}): DecisionPage {
		const limit = Math.min(options.limit ?? 50, 200);
		if (!Number.isSafeInteger(limit) || limit < 1) throw new DecisionStoreError("invalid_decision_cursor");
		let cursor: { createdAt: string; id: string } | null = null;
		if (options.cursor !== undefined) {
			let value: unknown;
			try { value = JSON.parse(Buffer.from(options.cursor, "base64url").toString()); }
			catch (error) {
				if (error instanceof SyntaxError) throw new DecisionStoreError("invalid_decision_cursor");
				throw error;
			}
			if (!object(value) || typeof value.createdAt !== "string" || typeof value.id !== "string" || !value.createdAt || !value.id) throw new DecisionStoreError("invalid_decision_cursor");
			cursor = { createdAt: value.createdAt, id: value.id };
		}
		return this.db.transaction(() => {
			const rows = this.db.query<DecisionRow, [string | null, string | null, string | null, number]>(`SELECT ${decisionColumns} FROM decisions WHERE ${unresolvedDecisions}
				AND (? IS NULL OR (created_at, id) < (?, ?)) ORDER BY created_at DESC, id DESC LIMIT ?`)
				.all(cursor?.createdAt ?? null, cursor?.createdAt ?? null, cursor?.id ?? null, limit + 1);
			const decisions = rows.slice(0, limit).map(toDecision);
			const last = decisions.at(-1);
			return { decisions, counters: this.decisionCounters(), nextCursor: rows.length > limit && last
				? Buffer.from(JSON.stringify({ createdAt: last.createdAt, id: last.id })).toString("base64url") : null };
		})();
	}

	/** Called inside the schema transaction: both every imported row and the one-time marker roll back together. */
	private backfillDecisions(): void {
		if (this.getSetting("decisions_backfill_v1") !== null) return;
		const rows = this.db.query<Omit<StoredEvent, "data"> & { data: string }, []>("SELECT * FROM events WHERE type IN ('action.request','action.resolved') ORDER BY seq").all();
		const actions = new Map<string, { conv: string; alias: string | null; first: string; request?: StoredEvent; resolution?: StoredEvent }>();
		for (const row of rows) {
			const event: StoredEvent = { ...row, data: JSON.parse(row.data) };
			const alias = object(event.data) && typeof event.data.actionId === "string" && event.data.actionId ? event.data.actionId : null;
			const key = JSON.stringify([row.conv, alias ?? row.seq]);
			const action = actions.get(key) ?? { conv: row.conv, alias, first: row.ts };
			if (row.type === "action.request") action.request = event;
			else action.resolution = event;
			actions.set(key, action);
		}
		for (const action of actions.values()) {
			const payload = action.request?.data ?? { legacyResolution: action.resolution?.data };
			const request = object(payload) ? payload : {};
			const resolution = object(action.resolution?.data) ? action.resolution.data : {};
			const answer = object(resolution.answer) ? resolution.answer : null;
			const method: DecisionMethod = request.method === "select" || request.method === "confirm" || request.method === "input" || request.method === "editor" || request.method === "question" ? request.method : "unknown";
			const originalComplete = action.alias !== null && action.request !== undefined && method !== "unknown" &&
				(method !== "select" || (Array.isArray(request.options) && request.options.every((option: unknown) => typeof option === "string"))) &&
				(method === "question" ? Array.isArray(request.questions) && request.questions.length > 0 && request.questions.every((q: unknown) => object(q) &&
					typeof q.question === "string" && typeof q.id === "string" && Array.isArray(q.options) &&
					q.options.every((option: unknown) => object(option) && typeof option.label === "string")) : typeof request.title === "string");
			const complete = originalComplete && resolution.by === "user" && answer !== null &&
				(method === "question" ? answer.kind === "question" && (answer.outcome === "answered" || answer.outcome === undefined) : answer.kind === (method === "confirm" ? "confirm" : "value")) &&
				completeDecisionAnswer(method, payload, answer);
			const timeout = originalComplete && (resolution.by === "timeout" || answer?.outcome === "timed_out");
			const reason = complete ? "legacy_answered" : !originalComplete ? "legacy_missing_original" : timeout ? "timeout" :
				resolution.by === "cancelled" || answer?.kind === "cancel" || answer?.outcome === "cancelled" ? "legacy_cancelled" : action.resolution ? "legacy_partial_answer" : "legacy_unresolved";
			const event = action.request ?? action.resolution;
			if (!event) continue;
			this.insertDecision({ id: crypto.randomUUID(), revision: 1, ownerConv: action.conv, scope: `conv:${action.conv}`, workId: null,
				sourceSessionPath: null, sourceRequestId: action.alias === null ? `legacy-event:${action.conv}:${event.seq}` : `legacy:${action.conv}:${action.alias}`, sourceCommandSeq: null,
				legacyActionId: action.alias, method, permission: request.permission === true, required: request.permission === true || request.required !== false,
				payload, bindingState: complete ? "closed" : timeout ? "expired" : "unknown", deadlineAt: typeof request.deadlineAt === "number" ? request.deadlineAt : null,
				status: complete ? "delivered" : timeout ? "pending" : "needs_review", submissionId: null, submissionRevision: null, submissionMode: null,
				answer: resolution.answer ?? null, commandId: null, answerRoute: null, supersededBy: null, reason,
				createdAt: action.first, updatedAt: action.resolution?.ts ?? event.ts });
		}
		this.setSetting("decisions_backfill_v1", "complete");
	}

	snapshotTo(path: string): void {
		this.db.query("VACUUM INTO ?").run(path);
	}

	close(): void {
		this.db.close();
	}
}
