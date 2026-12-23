import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReplyNotification } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Mutation guard tests for bug 702: opening the web settings asked, for one discarded attachment, which of its deliveries were
// still open. SQLite started from every input of the conversation and read the conversation again for each one, so the gateway's
// one thread stood still for minutes. Every step of that query used an index, so a plan check alone did not see it. These guards
// break the JSON of every unrelated record inside the database file: a lookup that reads one of them fails, whatever its plan.

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/attachments/store.ts", anchor: "uncertain: n(`SELECT count(*) n FROM attachment_grants g", lines: 4 },
	{ file: "src/housekeeping/collectors/attachment-cleanup.ts", anchor: "judge: async c => {" },
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS main_input_message ON events", lines: 4 },
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS reply_notifications_real", lines: 1 },
	{ file: "src/store.ts", anchor: "AND json_extract(data,'$.artifactId')=? ORDER BY seq DESC LIMIT 1", lines: 1 },
	{ file: "src/store.ts", anchor: "WHERE data IS NOT NULL AND cancelled = 0 AND NOT EXISTS", lines: 2 },
];

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly engine: typeof import("../../src/housekeeping/engine.ts");
	readonly registry: typeof import("../../src/housekeeping/registry.ts");
	readonly cleanup: typeof import("../../src/housekeeping/collectors/attachment-cleanup.ts");
}
type Store = InstanceType<Modules["store"]["Store"]>;
type Statement = { all(...args: unknown[]): unknown[]; run(...args: unknown[]): unknown };
type Db = { query(sql: string): Statement; exec(sql: string): void };
export const dbOf = (store: Store) => Reflect.get(store, "db") as Db;

export const MARK = "@unrelated@";
const BROKEN = '"unrelated"';

/** A store on disk. `reopen` closes it, breaks the JSON of every record that carries MARK and opens the file again. */
function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-key-lookups-"));
	const file = join(dir, "gateway.sqlite");
	let store = new m.store.Store(dir);
	store.createConversation("main", "Main");
	store.createConversation("other", "Other");
	return {
		get store() { return store; },
		reopen(): number {
			dbOf(store).exec("PRAGMA wal_checkpoint(TRUNCATE)");
			store.close();
			ok(!existsSync(`${file}-wal`) || statSync(`${file}-wal`).size === 0, "every record is in the database file");
			const text = readFileSync(file, "latin1");
			writeFileSync(file, text.replaceAll(MARK, BROKEN), "latin1");
			store = new m.store.Store(dir);
			return text.split(MARK).length - 1;
		},
		close() { store.close(); removeOwnedTemp(dir); },
	};
}
export function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => void | Promise<void>): Promise<void> {
	const t = rig(m);
	return Promise.resolve().then(() => run(t)).finally(() => t.close());
}

export const message = (store: Store, conv = "main") => store.appendEvent(conv, "message.user", { text: "hello" }).seq;
export const input = (store: Store, messageSeq: number, conv = "main", extra = {}) =>
	store.appendEvent(conv, "main.input", { ...extra, origin: "user", input_ref: { message_seq: messageSeq } }).seq;
export const settle = (store: Store, type: "main.input.ack" | "main.input.handled", inputSeq: number, conv = "main", extra = {}) =>
	store.appendEvent(conv, type, { ...extra, input_seq: inputSeq });

/** A finished attachment with the given grants; `open` leaves a grant active. */
export function attachment(store: Store, id: string, grants: readonly { readonly seq: number; readonly conv?: string; readonly open?: boolean }[] = []): string {
	const db = dbOf(store);
	db.query(`INSERT INTO attachments (id,owner_principal,draft_id,conv_id,recipient_kind,recipient_id,conv_epoch,recipient_epoch,original_name,format,bytes,
		state,revision,source_identity_json,created_at,job_generation) VALUES (?,'web:owner',?,'main','main','main',1,1,'a.txt','txt',5,'revoked',1,'{}','2026-12-23',?)`).run(id, id, id);
	grants.forEach((grant, n) => db.query(`INSERT INTO attachment_grants (id,attachment_id,conv_id,recipient_id,message_seq,revision,revoked_at,conv_epoch,recipient_epoch)
		VALUES (?,?,?,'main',?,1,?,1,1)`).run(`${id}-${n}`, id, grant.conv ?? "main", grant.seq, grant.open ? null : "2026-12-23"));
	return id;
}
export const uuid = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const busy = (store: Store) => Object.fromEntries(store.attachments.cleanupRows().map((row) => [row.id, [row.busy.grants, row.busy.uncertain]]));

/** Runs `run` and returns SQLite's plan steps of the one statement it sent whose text contains `part`. */
function planOf(store: Store, part: string, run: () => void): string[] {
	const db = dbOf(store);
	const original = db.query;
	const seen = new Set<string>();
	db.query = (sql: string) => { seen.add(sql); return original.call(db, sql); };
	try { run(); } finally { db.query = original; }
	const found = [...seen].filter((sql) => sql.includes(part));
	strictEqual(found.length, 1, `one statement with ${part}`);
	const params = Array<null>((found[0]!.match(/\?/g) ?? []).length).fill(null);
	return (original.call(db, `EXPLAIN QUERY PLAN ${found[0]}`).all(...params) as { detail: string }[]).map((row) => row.detail);
}

/** Unrelated records of every kind the lookups touch: inputs of other messages, settled or not, and copies of other files. */
function crowd(store: Store, size: number): void {
	const junk = { pad: MARK };
	for (let n = 0; n < size; n++) {
		const seq = input(store, message(store), "main", junk);
		if (n % 3 !== 0) settle(store, n % 3 === 1 ? "main.input.ack" : "main.input.handled", seq, "main", junk);
		store.appendEvent("main", "agent.collaboration.materialized", { ...junk, artifactId: `other-${n}` });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the open deliveries of an attachment are counted per grant, message and conversation", run: (m) => withRig(m, ({ store }) => {
		const none = attachment(store, uuid(1));
		const sent = message(store);
		const sending = attachment(store, uuid(2), [{ seq: sent, open: true }]);
		input(store, sent);
		const cut = message(store);
		const revokedOpen = attachment(store, uuid(3), [{ seq: cut }]);
		input(store, cut);
		const acked = message(store);
		const revokedAcked = attachment(store, uuid(4), [{ seq: acked }]);
		settle(store, "main.input.ack", input(store, acked));
		const handled = message(store);
		const revokedHandled = attachment(store, uuid(5), [{ seq: handled }]);
		settle(store, "main.input.handled", input(store, handled));
		const unsent = attachment(store, uuid(6), [{ seq: message(store) }]);
		// The same message number in another conversation is another delivery, and a receipt there settles nothing here.
		const foreign = message(store, "other");
		const otherConv = attachment(store, uuid(7), [{ seq: foreign, conv: "other" }]);
		input(store, foreign, "main");
		const strange = message(store);
		const strangeReceipt = attachment(store, uuid(8), [{ seq: strange }]);
		settle(store, "main.input.ack", input(store, strange), "other");
		const inOther = message(store, "other");
		const otherOpen = attachment(store, uuid(9), [{ seq: inOther, conv: "other" }]);
		input(store, inOther, "other");
		// Two tries of one message with one receipt, and two messages of one attachment.
		const retried = message(store);
		const oneOpenTry = attachment(store, uuid(10), [{ seq: retried }]);
		settle(store, "main.input.ack", input(store, retried));
		input(store, retried);
		const first = message(store), second = message(store);
		const twoMessages = attachment(store, uuid(11), [{ seq: first }, { seq: second, open: true }]);
		input(store, first);
		input(store, second);
		// [grants still active, deliveries still open]
		deepStrictEqual(busy(store), {
			[none]: [0, 0], [sending]: [1, 1], [revokedOpen]: [0, 1], [revokedAcked]: [0, 0], [revokedHandled]: [0, 0], [unsent]: [0, 0],
			[otherConv]: [0, 0], [strangeReceipt]: [0, 1], [otherOpen]: [0, 1], [oneOpenTry]: [0, 1], [twoMessages]: [1, 2],
		});
		for (const id of [sending, revokedOpen, strangeReceipt, otherOpen, oneOpenTry, twoMessages])
			throws(() => store.attachments.operatorTombstone(id, "operator_cleanup"), { code: "attachment_busy" });
		for (const id of [none, revokedAcked, revokedHandled, unsent, otherConv]) store.attachments.operatorTombstone(id, "operator_cleanup");
	}) },
	...[20, 160].map((size): Guard<Modules> => ({ name: `a cleanup check reads none of ${size} unrelated deliveries`, run: (m) => withRig(m, (t) => {
		const none = attachment(t.store, uuid(1));
		const open = message(t.store), done = message(t.store);
		const mixed = attachment(t.store, uuid(2), [{ seq: open }, { seq: done }]);
		crowd(t.store, size);
		input(t.store, open);
		settle(t.store, "main.input.ack", input(t.store, done));
		crowd(t.store, size);
		ok(t.reopen() >= size * 2, "the unrelated records are broken");
		deepStrictEqual(busy(t.store), { [none]: [0, 0], [mixed]: [0, 1] });
	}) })),
	{ name: "a cleanup check starts from the grants even when the statistics favor the events", run: (m) => withRig(m, ({ store }) => {
		attachment(store, uuid(1), [{ seq: message(store) }]);
		const db = dbOf(store);
		db.exec(`ANALYZE; DELETE FROM sqlite_stat1;
			INSERT INTO sqlite_stat1 VALUES ('attachment_grants','sqlite_autoindex_attachment_grants_2','9000000 3000000 1'),('events','events_type','4 1 1'),
				('events','main_input_message','1 1'),('events','main_input_settled','1 1'); ANALYZE sqlite_schema;`);
		const steps = planOf(store, "FROM attachment_grants g", () => { store.attachments.cleanupRows(); });
		deepStrictEqual(steps.filter((step) => step.startsWith("S")), [
			"SEARCH g USING INDEX sqlite_autoindex_attachment_grants_2 (attachment_id=?)",
			"SEARCH e USING INDEX main_input_message (<expr>=?)",
			"SEARCH settled USING INDEX main_input_settled (<expr>=?)",
		]);
	}) },
	{ name: "one scan builds the attachment list once and a delivery that opens after it still stops the cleanup", run: (m) => withRig(m, async ({ store }) => {
		const seq = message(store), late = message(store);
		const kept = attachment(store, uuid(1), [{ seq }]);
		input(store, seq);
		const free = attachment(store, uuid(2)), raced = attachment(store, uuid(3), [{ seq: late }]);
		let lists = 0;
		const collector = m.registry.bind(m.cleanup.attachmentCleanup, {
			list: () => {
				lists++;
				return store.attachments.cleanupRows().map((row) => ({ attachmentId: row.id, target: row.id, state: row.state, bytes: row.bytes, busy: { ...row.busy, preparing: 0 } }));
			},
			cleanup: async (id) => {
				if (id === raced) input(store, late);
				store.attachments.operatorTombstone(id, "operator_cleanup");
			},
		});
		const housekeeping = m.engine.createHousekeeping({ collectors: [collector], audit: { append() {} }, now: () => 0 });
		const [report] = await housekeeping.scan("web_open");
		strictEqual(lists, 1);
		deepStrictEqual(report!.items.map((item) => [item.candidate.details?.attachmentId, item.verdict]), [
			[kept, { kind: "keep", why: "in_use_by_process" }],
			[free, { kind: "act", why: "rule_holds", evidence: { state: "revoked" } }],
			[raced, { kind: "act", why: "rule_holds", evidence: { state: "revoked" } }],
		]);
		const result = await housekeeping.clean({ collectors: ["attachment-cleanup"] }, "operator");
		deepStrictEqual([result.cleaned.map((c) => c.details?.attachmentId), result.kept.length, result.failed.map((f) => f.error)], [[free], 1, ["attachment_busy"]]);
		// Without the counts of the scan nothing shows that the attachment is unused.
		deepStrictEqual(await collector.judge({ id: "x", collector: "attachment-cleanup", target: "x", reason: "", ageMs: null, bytes: 1 }), { kind: "keep", why: "in_use_by_process" });
	}) },
	{ name: "the copy record of one file is found without reading the other records", run: (m) => withRig(m, (t) => {
		crowd(t.store, 40);
		strictEqual(t.store.claimAgentMaterialization("main", "file-a"), true);
		t.store.appendEvent("main", "agent.collaboration.materialized", { artifactId: "file-a", path: "copy" });
		strictEqual(t.store.claimAgentMaterialization("main", "file-b"), true);
		strictEqual(t.store.claimAgentMaterialization("other", "file-c"), true);
		crowd(t.store, 40);
		ok(t.reopen() >= 80, "the unrelated records are broken");
		deepStrictEqual(t.store.agentMaterialization("main", "file-a"), { state: "materialized", data: { artifactId: "file-a", path: "copy" } });
		deepStrictEqual(["file-b", "file-c", "file-d"].map((id) => t.store.agentMaterialization("main", id).state), ["unfinished", "none", "none"]);
		strictEqual(t.store.claimAgentMaterialization("main", "file-b"), false);
	}) },
	{ name: "waiting reply notifications come from the real ones only, in the order they were recorded", run: (m) => withRig(m, ({ store }) => {
		const real = (id: string) => store.recordReplyNotification("/sessions/main.jsonl", `entry-${id}`, { id, text: id } as unknown as ReplyNotification);
		for (let n = 0; n < 50; n++) store.recordReplyNotification("/sessions/main.jsonl", `seen-${n}`, null);
		real("cancelled");
		store.setNotificationMode("inbox-only");
		for (const id of ["z", "acked", "a"]) real(id);
		store.ackReplyNotification("acked", "phone");
		const pending = (device: string) => store.pendingReplyNotifications(device).map((notification) => notification.id);
		const steps = planOf(store, "FROM reply_notifications AS n", () => { deepStrictEqual(pending("phone"), ["z", "a"]); });
		deepStrictEqual(pending("tablet"), ["z", "acked", "a"]);
		deepStrictEqual(steps.filter((step) => step.startsWith("S")), [
			"SEARCH n USING INDEX reply_notifications_real (cancelled=?)",
			"SEARCH a USING COVERING INDEX sqlite_autoindex_reply_notification_acks_1 (id=? AND device_id=?)",
		]);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), engine: await import(join(src, "housekeeping/engine.ts")),
	registry: await import(join(src, "housekeeping/registry.ts")), cleanup: await import(join(src, "housekeeping/collectors/attachment-cleanup.ts")),
});
