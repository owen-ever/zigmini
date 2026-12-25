import { Database, type SQLQueryBindings } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { supportedSchema } from "../../src/engine/thread-schema.ts";
import {
	openThread, reachedModel, startStoreRig, STORE_IDLE, storeShows, type StoreRig, type StoreThread, storeVersion, threadRegistered, threadTool, withStoreCopy,
} from "../fixtures/engine-store-rig.ts";

// Port plan section 5: what the move of the engine's shared store from schema 14 (5.1.79) to 22 (5.1.188) keeps. Two real engines in an
// isolated home and the fake model. ZGW_STORE_OLD_ENGINE and ZGW_STORE_NEW_ENGINE are engine folders (the ones that hold
// node_modules/.bin/omo); without both every test here is skipped.

const OLD = process.env.ZGW_STORE_OLD_ENGINE;
const NEW = process.env.ZGW_STORE_NEW_ENGINE;
const both = test.if(Boolean(OLD && NEW));

const FROM = 14;
const TO = 22;
/** Every column that a step after 14 adds to an old table; old rows have NULL there. No step rewrites a value of an old column. */
const ADDED: Readonly<Record<string, readonly string[]>> = {
	deliveries: ["collapse_key" /* v16 */, "reserved_turn_epoch" /* v20 */],
	thread_creations: ["creator_device", "created_device", "handed_over_from" /* all v17 */],
	session_meta: ["turn_epoch_issued" /* v20 */],
};

type Row = Readonly<Record<string, unknown>>;
interface Table { readonly columns: readonly string[]; readonly rows: ReadonlyMap<string, Row> }
type Snapshot = ReadonlyMap<string, Table>;

const columnsOf = (db: Database, table: string) => db.query(`SELECT name, pk FROM pragma_table_info('${table}') ORDER BY cid`).all() as { name: string; pk: number }[];

function snapshot(gateway: string): { readonly version: number; readonly tables: Snapshot } {
	return withStoreCopy(gateway, (db) => {
		const names = (db.query("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map(({ name }) => name);
		return { version: storeVersion(db), tables: new Map(names.map((name) => {
			const columns = columnsOf(db, name);
			const keys = columns.filter(({ pk }) => pk > 0);
			const rows = db.query(`SELECT * FROM "${name}"`).all() as Row[];
			return [name, { columns: columns.map((column) => column.name), rows: new Map(rows.map((row) => [JSON.stringify(keys.map((key) => row[key.name])), row])) }];
		})) };
	});
}

/** The old rows as `after` has them, with the old columns only; a row that is gone is null. */
const kept = (before: Snapshot, after: Snapshot) => Object.fromEntries([...before].map(([name, table]) => [name, [...table.rows.keys()].map((key) => {
	const row = after.get(name)?.rows.get(key);
	return [key, row === undefined ? null : Object.fromEntries(table.columns.map((column) => [column, row[column]]))];
})]));

function expectRaised(before: Snapshot, after: { readonly version: number; readonly tables: Snapshot }): void {
	expect(after.version).toBe(TO);
	expect(kept(before, after.tables)).toEqual(kept(before, before));
	for (const [name, table] of before) {
		const now = after.tables.get(name)!;
		const added = now.columns.filter((column) => !table.columns.includes(column));
		expect([name, [...added].sort()]).toEqual([name, [...ADDED[name] ?? []].sort()]);
		for (const key of table.rows.keys()) for (const column of added) expect([name, key, column, now.rows.get(key)?.[column]]).toEqual([name, key, column, null]);
	}
	expect(after.tables.get("gateway_meta")?.rows.get(JSON.stringify(["reader_floor"]))?.value).toBe(String(FROM));
}

/** Changes the store file itself; only while no engine runs. */
function edit(gateway: string, change: (db: Database) => void): void {
	const db = new Database(join(gateway, "gateway.sqlite"));
	try {
		db.exec("PRAGMA foreign_keys = OFF");
		change(db);
		db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
	} finally {
		db.close();
	}
}

/**
 * Rows that this home cannot make through the old engine: a created thread needs the shared thread host, a binding and its outbox need a chat
 * connector, a delivery held for approval with a ledger id comes from another device, and 5.1.79 reads causal_edges but no longer writes it.
 */
function addUnreachableRows(gateway: string, from: StoreThread, to: StoreThread): void {
	const now = Date.now(), at = new Date(now).toISOString(), absent = crypto.randomUUID(), delivery = crypto.randomUUID();
	edit(gateway, (db) => {
		const insert = (table: string, values: Readonly<Record<string, SQLQueryBindings>>) =>
			db.query(`INSERT INTO ${table} (${Object.keys(values).join(", ")}) VALUES (${Object.keys(values).map(() => "?").join(", ")})`).run(...Object.values(values));
		const real = db.query("SELECT * FROM deliveries LIMIT 1").get() as Record<string, SQLQueryBindings>;
		insert("deliveries", { ...real, delivery_id: delivery, target_durable_id: absent, seq: 1, state: "queued", mode_effective: "follow_up", wait_kind: "approval",
			actor_user_id: "U1", ledger_id: `device:fixture/${delivery}`, verbatim_text: "verbatim", verbatim_display_text: "shown", expires_at: now + 86_400_000 });
		insert("thread_creations", { creator_durable_id: from.id, created_durable_id: to.id, created_at: now });
		insert("causal_edges", { root_id: real.root_id!, from_durable_id: from.id, to_durable_id: to.id, delivery_id: real.delivery_id!, created_at: now });
		insert("bindings", { binding_id: "bnd-fixture", revision: 1, status: "active", platform: "custom", account_id: "account", chat_id: "chat", thread_id: "thread",
			session_realm_id: "realm-fixture", session_durable_id: from.id, direction_inbound: 1, direction_outbound: 1, inbound_mode: "auto", outbound_events: "[]",
			policy_id: "policy", created_at: at, updated_at: at, lease_started_at: at });
		insert("outbox", { binding_id: "bnd-fixture", revision: 1, event_kind: "milestone", payload: "{}", state: "pending", created_at: now, session_durable_id: from.id });
	});
}

/** A schema 14 store with deliveries and receipts that the old engine's own thread tools made. The old engine has ended afterwards. */
async function oldStore(rig: StoreRig): Promise<Snapshot> {
	const old = await rig.first();
	const a = await openThread(old.client, rig.h, "a.jsonl");
	const b = await openThread(old.client, rig.h, "b.jsonl");
	await Promise.all([threadRegistered(rig.h, a), threadRegistered(rig.h, b)]);
	expect((await old.send(a, b, "store row from a to b")).error).toBeUndefined();
	expect((await old.send(b, a, "store row from b to a")).error).toBeUndefined();
	expect((await threadTool(old.client, a, "thread_list", { all_scope: true })).error).toBeUndefined();
	await old.end();
	const real = snapshot(rig.gateway);
	expect(real.version).toBe(FROM);
	expect(real.tables.get("deliveries")?.rows.size).toBe(2);
	// Two sends and one list.
	expect(real.tables.get("receipts")?.rows.size).toBe(3);
	addUnreachableRows(rig.gateway, a, b);
	const { tables } = snapshot(rig.gateway);
	console.log(`STORE_ROWS ${JSON.stringify(Object.fromEntries([...tables].map(([name, table]) => [name, table.rows.size])))}`);
	return tables;
}

/** The new engine's first session raises the store; no tool runs, because a tool's receipt also prunes old rows. */
async function raise(rig: StoreRig, label: string): Promise<void> {
	const engine = await rig.start(realpathSync(NEW!), label);
	await openThread(engine.client, rig.h, `${label}.jsonl`);
	await storeShows(rig.gateway, `schema ${TO}`, (db) => storeVersion(db) === TO);
	await engine.end();
}

async function withRig(options: Parameters<typeof startStoreRig>[1], body: (rig: StoreRig) => Promise<void>): Promise<void> {
	expect([supportedSchema(realpathSync(OLD!)), supportedSchema(realpathSync(NEW!))]).toEqual([FROM, TO]);
	const rig = await startStoreRig(realpathSync(OLD!), options);
	let failed: unknown = null;
	try {
		await body(rig);
	} catch (error) {
		failed = error;
		console.log(`STORE_LOG ${rig.h.processLog().split("\n").filter((line) => !line.startsWith("[fake-model]")).slice(-60).join("\n")}`);
		throw error;
	} finally {
		await rig.stop().catch((error) => { if (failed === null) throw error; });
	}
}

both("a conversation compacted by the old engine opens in the new one with its bytes unchanged and its summary in the next request", () =>
	withRig({ compactionSettings: { keepRecentTokens: 64, speculativeEnabled: false, idleCompactionEnabled: false } }, async (rig) => {
		const file = join(rig.h.sessionDir, "compacted.jsonl");
		// The text the fake model answers a summary request with.
		const summary = "Continue the public contract fixture";
		const old = await rig.first();
		const before = await openThread(old.client, rig.h, "compacted.jsonl");
		await old.turn(before, "line of the first request\n".repeat(80));
		await old.turn(before, "second request before the compaction");
		const compacted = old.next("compaction", (event) => event.type === "compaction_end" && event.sessionId === before.handle);
		await old.client.command("compact", { sessionId: before.handle });
		expect(await compacted).toMatchObject({ accepted: true });
		await old.turn(before, "request after the compaction");
		await old.end();
		const bytes = readFileSync(file);
		const checkpoints = bytes.toString().trim().split("\n").map((line) => JSON.parse(line) as { type: string; summary?: string }).filter(({ type }) => type === "compaction");
		expect(checkpoints).toHaveLength(1);
		expect(checkpoints[0]!.summary).toContain(summary);

		const fresh = await rig.start(realpathSync(NEW!), "new");
		const after = await openThread(fresh.client, rig.h, "compacted.jsonl");
		expect(after.id).toBe(before.id);
		expect(readFileSync(file).subarray(0, bytes.length).equals(bytes)).toBe(true);

		const requests = rig.h.fakeModelRequests().length;
		await fresh.turn(after, "first request in the new engine");
		await fresh.end();
		const grown = readFileSync(file);
		expect(grown.subarray(0, bytes.length).equals(bytes)).toBe(true);
		const added = grown.subarray(bytes.length).toString().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { type: string; message?: { role?: string } });
		expect(added.filter(({ type }) => type === "message").map(({ message }) => message?.role)).toEqual(["user", "assistant"]);
		const sent = rig.h.fakeModelRequests().slice(requests).find((request) => request.userMessages.some((text) => text.includes("first request in the new engine")));
		const text = sent?.userMessages.join("\n") ?? "";
		for (const part of [summary, "request after the compaction", "first request in the new engine"]) expect(text).toContain(part);
	}), 300_000);

both("raising a schema 14 store to 22 keeps every row of every old table", () => withRig({}, async (rig) => {
	const before = await oldStore(rig);
	await raise(rig, "new");
	expectRaised(before, snapshot(rig.gateway));
}), 300_000);

/**
 * Each cut lets the new engine's own code stop at a known step: something in the store makes that step fail, the engine rolls the step
 * back and keeps the steps before it (store-ops.ts migrate). `clear` takes the obstacle away, so the next open goes on from there.
 */
const CUTS: readonly { readonly name: string; readonly stop: number; readonly block: string; readonly clear: string }[] = [
	// v15 copies the rows into the new table and drops the old one; its last check then finds this reference to no delivery.
	{ name: "at step 15 after it moved the deliveries", stop: 14,
		block: "CREATE TABLE zgw_refs (id INTEGER PRIMARY KEY, delivery_id TEXT REFERENCES deliveries); INSERT INTO zgw_refs VALUES (1, 'no-such-delivery')", clear: "DROP TABLE zgw_refs" },
	{ name: "at step 16, right after the deliveries moved", stop: 15,
		block: "CREATE INDEX deliveries_collapse ON receipts (created_at)", clear: "DROP INDEX deliveries_collapse" },
	{ name: "at step 20, with the receipt trigger of step 19 in place", stop: 19,
		block: "ALTER TABLE session_meta ADD COLUMN turn_epoch_issued INTEGER", clear: "ALTER TABLE session_meta DROP COLUMN turn_epoch_issued" },
];

for (const cut of CUTS) both(`a raise that was cut ${cut.name} goes on to 22 at the next open and keeps the rows`, () => withRig({}, async (rig) => {
	const before = await oldStore(rig);
	edit(rig.gateway, (db) => db.exec(cut.block));
	const engine = await rig.start(realpathSync(NEW!), "cut");
	const thread = await openThread(engine.client, rig.h, "cut.jsonl");
	// The tool answers only after its store tried to open, so the steps before the obstacle are done.
	expect((await threadTool(engine.client, thread, "thread_list", { all_scope: true })).error).toBeDefined();
	await engine.end();
	const stopped = snapshot(rig.gateway);
	expect(stopped.version).toBe(cut.stop);
	expect(kept(before, stopped.tables)).toEqual(kept(before, before));

	edit(rig.gateway, (db) => db.exec(cut.clear));
	await raise(rig, "again");
	expectRaised(before, snapshot(rig.gateway));
}), 300_000);

/** An old-engine session whose store is open while the new engine raises it. The store's idle time ends only when the test says so. */
async function overlap(rig: StoreRig) {
	const old = await rig.first();
	const a = await openThread(old.client, rig.h, "a.jsonl");
	const b = await openThread(old.client, rig.h, "b.jsonl");
	await Promise.all([threadRegistered(rig.h, a), threadRegistered(rig.h, b)]);
	expect((await threadTool(old.client, a, "thread_list", { all_scope: true })).error).toBeUndefined();
	const fresh = await rig.start(realpathSync(NEW!), "new", true);
	await openThread(fresh.client, rig.h, "raiser.jsonl");
	await storeShows(rig.gateway, `schema ${TO}`, (db) => storeVersion(db) === TO);
	return { old, a, b };
}

// The new engine refuses these writes on purpose (receipt-schema.ts, step 19): an engine from before it writes text receipt keys, and two
// engines could then act twice for one call. What matters here: the tool says so, nothing is half written, and the session goes on.
both("an old session whose store is still open gets an error from its thread tools after the raise, leaves nothing behind and still runs turns", () => withRig({ extensions: [STORE_IDLE] }, async (rig) => {
	const { old, a, b } = await overlap(rig);
	const written = () => withStoreCopy(rig.gateway, (db) => (["deliveries", "receipts"] as const).map((table) => (db.query(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n));
	const before = written();
	const listed = await threadTool(old.client, a, "thread_list", { all_scope: true });
	const sent = await threadTool(old.client, a, "thread_send", { thread: b.id, message: "never sent", all_scope: true });
	expect([listed.error?.code, sent.error === undefined]).toEqual(["internal_error", false]);
	expect(written()).toEqual(before);
	await old.turn(a, "ordinary turn on the old engine");
	expect(reachedModel(rig.h, "ordinary turn on the old engine")).toBe(true);
	expect(reachedModel(rig.h, "never sent")).toBe(false);
}), 300_000);

/** Closes the idle store of the old engine. The close is still on its way when the request is answered, and a thread call that meets it fails without the schema's name, so one goes ahead. */
async function closeStore(old: Awaited<ReturnType<StoreRig["first"]>>, thread: StoreThread): Promise<void> {
	const { retired } = await old.client.command<{ retired: number }>("extension_request", { sessionId: thread.handle, name: "zgw.store.idle", data: {} });
	expect(retired).toBeGreaterThan(0);
	expect((await threadTool(old.client, thread, "thread_list", { all_scope: true })).error).toBeDefined();
}

/** What the gateway sends for a message of the user (src/hub.ts) and for an instruction to a work (src/work.ts). */
const typed = (thread: StoreThread, message: string) => ({ sessionId: thread.handle, message, streamingBehavior: "steer", clientInputId: crypto.randomUUID() });

both("a message of the user reaches an old session on the raised store and is answered, at rest and in a running turn, also after its store closed", () => withRig({ extensions: [STORE_IDLE] }, async (rig) => {
	const { old, a } = await overlap(rig);
	const gate = async (operation: string, id: string, method: "GET" | "POST") => {
		const answer = await fetch(`${rig.h.fakeModelUrl}/__control/${operation}/${id}`, { method, signal: AbortSignal.timeout(60_000) });
		if (!answer.ok) throw new Error(`gate ${operation} ${id} answered ${answer.status}`);
	};
	const answered = (text: string) => old.next(`answer "${text}"`, (event) => event.type === "message_end" && event.sessionId === a.handle &&
		(event.message as { role?: unknown }).role === "assistant" && JSON.stringify(event.message).includes(text));
	const idle = (label: string) => old.next(label, (event) => event.type === "agent_idle" && event.sessionId === a.handle);
	for (const store of ["open", "closed"]) {
		if (store === "closed") {
			await closeStore(old, a);
			expect((await threadTool(old.client, a, "thread_list", { all_scope: true })).error?.code).toBe("gateway_schema_too_new");
		}
		const atRest = [answered(`rest-${store}`), idle(`turn at rest, store ${store}`)];
		await old.client.command("prompt", typed(a, `ZGW_TEST_MAIN_PING rest-${store}`));
		await Promise.all(atRest);

		const held = `raise-${store}`;
		await gate("hold", held, "POST");
		await old.client.command("prompt", typed(a, `ZGW_TEST_INBOX_WRITE_HOLD ${held}`));
		await gate("entered", held, "GET");
		const inTurn = [answered(`running-${store}`), idle(`running turn, store ${store}`)];
		const taken = await old.client.command<{ disposition?: string }>("prompt", typed(a, `ZGW_TEST_MAIN_PING running-${store}`));
		expect(taken.disposition).toBe("queued");
		await gate("release", held, "POST");
		await Promise.all(inTurn);
	}
}), 300_000);

both("an old session whose store closed after the raise names the schema in its thread tools and still runs turns", () => withRig({ extensions: [STORE_IDLE] }, async (rig) => {
	const { old, a, b } = await overlap(rig);
	await closeStore(old, a);
	for (const [name, args] of [["thread_list", { all_scope: true }], ["thread_send", { thread: b.id, message: "never sent", all_scope: true }]] as const) {
		const { error } = await threadTool(old.client, a, name, args);
		expect([name, error?.code]).toEqual([name, "gateway_schema_too_new"]);
		expect(error?.message).toContain(`reads gateway schema ${FROM}`);
		expect(error?.message).toContain(`at schema ${TO}`);
	}
	await old.turn(a, "ordinary turn on the old engine");
	expect(reachedModel(rig.h, "ordinary turn on the old engine")).toBe(true);
	expect(reachedModel(rig.h, "never sent")).toBe(false);
}), 300_000);
