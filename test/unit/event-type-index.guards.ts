import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { type Call, COUNTS_STEPS, type Db, grow, MAIN as CONV, OTHER, recordCalls, SESSION, sourceStatements, stepCounter, valuesFor, WORK } from "../fixtures/read-cost.ts";
import { MAIN, type Modules as Services, world } from "./decision-reconcile.guards.ts";

// Mutation guard tests for bugs 445 and 702. In both, a lookup read far more records than it needed on the gateway's only thread and
// stalled every HTTP and WebSocket answer. The query plan of the second one named an index in every step, so a plan does not show
// it. These guards count SQLite's own work instead: with twice the finished records, a lookup must do no more work.

export interface Modules extends Services {
	readonly status: typeof import("../../src/work-status.ts");
	readonly eventRef: typeof import("../../src/event-ref.ts");
	readonly collaboration: typeof import("../../src/agent/collaboration-types.ts");
	/** The src folder the modules came from; every lookup in its files is measured. */
	readonly src: string;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS events_type ON events", lines: 1 },
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS events_conv_type ON events", lines: 2 },
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS decision_operation_decision ON events", lines: 2 },
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS decision_sent ON events", lines: 2 },
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS work_items_open", lines: 13 },
	{ file: "src/store.ts", anchor: "CREATE INDEX IF NOT EXISTS decisions_work_status", lines: 6 },
	{ file: "src/store.ts", anchor: "\topenWorks(ownerConv: string)" },
	{ file: "src/store.ts", anchor: "\tunreportedWorkUpdates(", lines: 3 },
];

/** Finished records of every kind: as many as `FEW`, then twice that. A read of each one more takes at least a step per record. */
const FEW = 40;

/**
 * The lookups that may do more work with more records, each with the reason and the most steps `FEW` more records may cost it. Read them in
 * pieces when they get long. An entry that no longer matches a growing lookup fails the test, so the list only names real ones.
 */
const ACCEPTED: readonly { readonly sql: RegExp; readonly most: number; readonly reason: string }[] = [
	{ sql: /^UPDATE agent_tool_session_policy /, most: 1_000, reason: "one row per session of the agent: each one has to learn that its permissions changed" },
	{ sql: /FROM agent_tool_migrations WHERE agent_id/, most: 400, reason: "one card in the life of an agent" },
	{ sql: /^SELECT \* FROM agent_tool_grants WHERE agent_id = \? ORDER BY/, most: 2_000, reason: "every permission an agent ever had: only tests call it" },
	{ sql: /^DELETE FROM attachment_selectors /, most: 800, reason: "the table keeps 256 rows" },
	{ sql: /FROM attachments a INDEXED BY attachments_ended/, most: 600, reason: "the cleanup list steps over each attachment that is already in the Trash, in the index only" },
	{ sql: /FROM agent_artifacts a INDEXED BY agent_artifacts_kept/, most: 1_600, reason: "the collaboration files that are still on disk" },
	{ sql: /^SELECT seq, conv, type, data, ts FROM events WHERE conv = \? AND type IN \(\?\) AND seq > \?/, most: 400, reason: "eventsOf: the caller names the types and starts near the events it needs" },
	{ sql: /FROM work_commands WHERE work_id = \? AND seq > \?/, most: 400, reason: "workCommandsAfter: the caller starts near the latest command" },
	{ sql: /type = 'session\.compaction' AND json_extract\(data, '\$\.status'\) = 'completed'/, most: 300, reason: "the compactions of one session, counted from its start" },
	{ sql: /json_type\(data, '\$\.decision_operation'\) IS NULL/, most: 300, reason: "stops at the first ordinary message after the card" },
	{ sql: /^SELECT COUNT\(\*\) AS n FROM events WHERE type = 'message\.user'$/, most: 200, reason: "zigmini doctor counts the messages; it reads the index only" },
	{ sql: /^SELECT COUNT\(\*\) AS n FROM work_(?:items WHERE owner_conv|updates (?:INDEXED BY work_updates_reports )?WHERE work_id) = \?/, most: 200, reason: "the total beside one page of a list; it reads the index only" },
	{ sql: /^SELECT \* FROM events WHERE type IN \('action\.request','action\.resolved'\)/, most: 1_600, reason: "runs once in the life of a database (decisions_backfill_v1)" },
	{ sql: /'\$\.pending_input_seqs'/, most: 600, reason: "the turns after an input that never ran, up to the second one that carried it forward; then the input is released" },
	{ sql: /omo_entries WHERE session_path = \?/, most: 1_600, reason: "the entries of the open session only, which start again with every new session" },
	{ sql: /WITH RECURSIVE (?:folder|schedule)\(/, most: 2_000, reason: "one step per different folder or schedule, not per record" },
	{ sql: /^SELECT id, owner_conv AS ownerConv, .* FROM work_items WHERE owner_conv = \? ORDER BY created_at, id$/, most: 800, reason: "listWorks: only the recovery of missed replies, off by default, visits every work" },
	{ sql: /FROM work_commands WHERE work_id = \? ORDER BY seq$|FROM work_updates WHERE work_id = \? ORDER BY rowid$|FROM decisions WHERE \(\? IS NULL OR scope = \?\)/, most: 2_600,
		reason: "listWorkCommands, listWorkUpdates and allDecisions: only tests call them" },
];

/**
 * The statements that name a schema or a table at run time, so the reader cannot measure them, each by its source text. All three run once, in
 * the update helper, while no gateway serves (bug 704: the old version comes back and keeps the records). Another one fails the test, in the
 * same file, too, and so does an entry whose statement is gone.
 */
const UNREADABLE: readonly { readonly file: string; readonly sql: string; readonly reason: string }[] = [
	{ file: "update/keep-records.ts", sql: "`DELETE FROM main.${quoted(table)}`", reason: "empties a table of the backup's copy, which the live rows then fill" },
	{ file: "update/keep-records.ts", sql: "`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' ", reason: "the names of the tables" },
	{ file: "update/keep-records.ts", sql: "`SELECT name, sql FROM ${schema}.sqlite_master WHERE type IN ('index', 'trigger', 'view') ", reason: "the indexes, triggers and views" },
];

const flat = (sql: string) => sql.replace(/\s+/g, " ").trim();
const statements = (m: Modules) => sourceStatements(m.src, { ...m.eventRef, AGENT_REQUEST_FINAL_SQL: m.collaboration.AGENT_REQUEST_FINAL_SQL, AGENT_REQUEST_OPEN_SQL: m.collaboration.AGENT_REQUEST_OPEN_SQL });
const database = (store: Store) => Reflect.get(store, "db") as Db;
const counter = (store: Store) => stepCounter((database(store).query("PRAGMA database_list").get() as { file: string }).file);
type Store = InstanceType<Modules["store"]["Store"]>;

/** Runs `measure` on a database with FEW finished records of every kind and on one with twice as many. */
function doubled<T>(m: Modules, open: (records: number) => { store: Store; cleanup: () => void }, measure: (store: Store, records: number) => T): [T, T] {
	const run = (records: number): T => {
		const { store, cleanup } = open(records);
		try {
			grow(database(store), statements(m).statements, m.src, 0, records);
			return measure(store, records);
		} finally {
			cleanup();
		}
	};
	return [run(FEW), run(FEW * 2)];
}

function plainStore(m: Modules) {
	const { store, cleanup } = world(m);
	store.createConversation(OTHER, "Other");
	return { store, cleanup };
}

/** The steps of each statement, with values that fit the crowded conversation and with values that fit an almost empty one. */
function costs(store: Store, all: readonly { readonly sql: string }[]): (number | null)[] {
	const steps = counter(store);
	const newest = store.lastSeq(CONV, "message.user");
	try {
		return all.flatMap(({ sql }) => [CONV, OTHER].map((conv) => steps.count({ sql, args: valuesFor(sql, newest, conv), one: false })));
	} finally {
		steps.close();
	}
}

/** The attachment check that stalled the gateway for minutes (bug 702), as it was in 3.0.1-beta. */
const BEFORE_702 = `SELECT count(*) n FROM events e JOIN attachment_grants g ON json_extract(e.data,'$.input_ref.message_seq')=g.message_seq
	AND e.conv=g.conv_id WHERE g.attachment_id=? AND e.type='main.input'
	AND NOT EXISTS (SELECT 1 FROM events settled WHERE settled.conv=e.conv AND settled.type IN ('main.input.ack','main.input.handled')
		AND json_extract(settled.data,'$.input_seq')=e.seq)`;

/** Main and work decisions of every kind a refresh revisits: answered permissions, a resumed question, an open question. */
function crowded(m: Modules) {
	const t = world(m);
	const a = t.work("A");
	const mainPermission = t.permission("main-perm", null, "Allow once", null, true);
	const workPermission = t.permission("a-perm", a, "Deny", { choice: "Deny", reply: "reject" });
	const resumed = t.resumed("a-resume", a);
	t.decision("main-question", null, { method: "question" });
	return { t, a, mainPermission, workPermission, resumed };
}

/** The guards that count SQLite's steps; they need the system library of macOS. */
export const COUNTED: readonly Guard<Modules>[] = [
	{ name: "no lookup in the source does more work when the finished records double", run: (m) => {
		const { statements: all, unresolved } = statements(m);
		const unread = unresolved.map((where) => {
			const [file, line] = where.split(":") as [string, string];
			const code = readFileSync(join(m.src, file), "utf8").split("\n")[Number(line) - 1]!;
			return UNREADABLE.find((each) => each.file === file && code.includes(each.sql))?.sql ?? `${where} ${code.trim()}`;
		});
		deepStrictEqual(unread, UNREADABLE.map(({ sql }) => sql), "a lookup built in a way the reader does not know cannot be measured");
		ok(all.length > 400, `the lookups were found: ${all.length}`);
		const [few, many] = doubled(m, () => plainStore(m), (store) => costs(store, all));
		const unknown = all.filter((_, i) => few[i * 2] === null || many[i * 2] === null);
		deepStrictEqual(unknown.map(({ sql }) => flat(sql)), ["SELECT value FROM gateway_meta WHERE key = 'reader_floor'", "SELECT id, persona_id FROM conversations WHERE agent_id IS NULL AND persona_id IS NOT NULL ORDER BY id"],
			"only a lookup in the engine's own store (engine/schema-guard.ts) and the one of a column that old databases had cannot run here");
		// The key expression names every keyed type, so it would match the exceptions of any of them.
		const growing = all.map(({ where, sql }, i) => ({ where, sql: flat(sql).replaceAll(m.eventRef.EVENT_REF, "EVENT_REF").replaceAll(m.eventRef.E_REF, "EVENT_REF"), more: Math.max(...[0, 1].map((j) => (many[i * 2 + j] ?? 0) - (few[i * 2 + j] ?? 0))) }))
			.filter(({ more }) => more >= FEW);
		deepStrictEqual(growing.filter(({ sql, more }) => !ACCEPTED.some((each) => each.sql.test(sql) && more <= each.most))
			.map(({ where, sql, more }) => `${where} +${more} steps: ${sql.slice(0, 200)}`), []);
		deepStrictEqual(ACCEPTED.filter((each) => !growing.some(({ sql }) => each.sql.test(sql))).map(({ reason }) => reason), [], "accepted, but no such lookup grows any more");
	} },
	{ name: "the attachment check of bug 702, as it was before its fix, is caught", run: (m) => {
		const [few, many] = doubled(m, () => plainStore(m), (store) => {
			database(store).exec("DROP INDEX main_input_message; DROP INDEX main_input_settled; DROP INDEX events_ref; DROP INDEX events_conv_type");
			return costs(store, [{ sql: BEFORE_702 }])[0]!;
		});
		ok(many! - few! >= FEW, `the old lookup grows: ${few} -> ${many} steps`);
	} },
	{ name: "the paths the gateway walks all day send the same lookups at the same cost when the finished records double", run: (m) => {
		const activity = { activity: () => ({ state: "idle", main: false, works: 0 }) } as unknown as Parameters<typeof m.status.projectWorkStatus>[1];
		const judge = { verdict: (work: { updatedAt: string }) => ({ state: "running", reason: "", since: Date.parse(work.updatedAt), next: Infinity }), childModels: () => [] } as unknown as Parameters<typeof m.status.projectWorkStatus>[2];
		const services = new Map<Store, ReturnType<typeof crowded>["t"]>();
		const [few, many] = doubled(m, () => {
			const { t } = crowded(m);
			services.set(t.store, t);
			return { store: t.store, cleanup: t.cleanup };
		}, (store, records) => {
			store.appendEvent(CONV, "turn.completed", {});
			// Main never passes a status observation on, so these stay unreported for good.
			const observe = database(store).query("INSERT INTO work_updates (id, work_id, source_key, kind, summary, details, received_at) VALUES (?1, ?2, ?1, 'observation', 's', '{}', '2026-01-01')");
			for (let i = 0, own = store.openWorks(CONV)[0]!.id; i < records; i++) observe.run(`seen-${i}`, own);
			const steps = counter(store);
			// The first refresh takes in the cards that grow() wrote; every later one must not read them again.
			services.get(store)!.service.refresh();
			const paths: Record<string, () => void> = {
				"the inbox refreshes": () => services.get(store)!.service.refresh(),
				"the work board is drawn": () => { m.status.projectWorkStatus(store, activity, judge); },
				"a work is judged": () => { store.workReportsSince(WORK, store.currentWorkCommands(WORK).at(-1)!.seq); store.latestWorkReport(WORK); store.workSignals(WORK); },
				"main reads its reports": () => { store.unreportedWorkUpdates(CONV); },
				"messages recover after a reconnect": () => { store.pendingMainUsers(CONV); store.mainTurn(CONV); store.lastActivity(CONV); },
				"card receipts are checked": () => store.reconcileMainDecisionHistory(CONV, SESSION, []),
			};
			try {
				return Object.fromEntries(Object.entries(paths).map(([name, walk]) => {
					const calls = recordCalls(database(store), walk);
					return [name, { calls: calls.length, steps: calls.reduce((sum, call) => sum + (steps.count(call) ?? 0), 0) }];
				}));
			} finally {
				steps.close();
			}
		});
		for (const [name, { calls, steps }] of Object.entries(few)) {
			ok(calls > 0, `${name}: it reads the database`);
			strictEqual(many[name]!.calls, calls, `${name}: the number of lookups`);
			ok(many[name]!.steps - steps < FEW, `${name}: ${steps} -> ${many[name]!.steps} steps`);
		}
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	...(COUNTS_STEPS ? COUNTED : []),
	{ name: "a decision refresh settles the permission that was answered in the engine", run: (m) => {
		const { t, workPermission } = crowded(m);
		try {
			workPermission.reply();
			t.service.refresh();
			t.store.reconcileMainDecisionHistory("main", MAIN, t.store.ledgerUserTexts(MAIN));
			deepStrictEqual([t.store.getDecision(workPermission.asked.id)?.status, t.store.getDecision(workPermission.asked.id)?.reason],
				["delivered", "native_permission_receipt"]);
			deepStrictEqual(t.errors, []);
		} finally {
			t.cleanup();
		}
	} },
	{ name: "the latest operation of a decision is its own newest one", run: (m) => {
		const { t, resumed } = crowded(m);
		try {
			const latest = t.store.latestDecisionOperation(resumed.asked.id);
			strictEqual(latest?.data.decisionId, resumed.asked.id);
			strictEqual(latest?.data.request.mode, "resume");
			strictEqual(t.store.latestDecisionOperation("no-such-decision"), null);
		} finally {
			t.cleanup();
		}
	} },
	{ name: "native permission evidence counts for its own session only", run: (m) => {
		const { t, mainPermission } = crowded(m);
		try {
			const key = (mainPermission.asked.payload as { nativePermission: unknown }).nativePermission;
			strictEqual(t.store.hasNativePermissionAsked("conv:main", MAIN, key), true);
			strictEqual(t.store.hasNativePermissionAsked("conv:main", "/sessions/other.jsonl", key), false);
		} finally {
			t.cleanup();
		}
	} },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	src, work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
	status: await import(join(src, "work-status.ts")), eventRef: await import(join(src, "event-ref.ts")), collaboration: await import(join(src, "agent/collaboration-types.ts")),
});
