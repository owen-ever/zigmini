import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentActivation, AgentRequest } from "../../src/agent/collaboration-types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { recordCalls } from "../fixtures/read-cost.ts";
import { iso, type Modules, picker, withStore } from "./open-records.guards.ts";

// Mutation guard tests for bug 733, second part: the lookups of agent collaboration, tool permissions, attachments and held messages
// read only what is open or named, and must answer exactly what a walk over every record answers.

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "\tagentCollaborationBusy(convId: string)" },
	{ file: "src/store.ts", anchor: "\tcancelRequestedExecutions()" },
	{ file: "src/store.ts", anchor: "\tlistAgentRequests(conv: string" },
	{ file: "src/store.ts", anchor: "\topenSecurityHolds()" },
	{ file: "src/store.ts", anchor: "\tasync searchAgentHistory(" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\treadyInvocations(convId: string)" },
	{ file: "src/agent/tool-permissions.ts", anchor: "\tstaleStarted(convId: string)" },
	{ file: "src/attachments/store.ts", anchor: "\tusableAfter(id: string)" },
	{ file: "src/attachments/store.ts", anchor: "\tcleanupRows() {" },
];

const OPEN = ["queued", "running", "waiting_peer", "waiting_owner", "result_preparing", "cancel_requested", "unresolved_delivery"];
const FINAL = ["completed", "failed", "cancelled", "interrupted", "version_conflict"];
const CONVS = ["main", "other", "quiet"];
const rows = <T>(db: Database, sql: string) => db.query<T, []>(sql).all();
const data = <T>(db: Database, table: string) => rows<{ data: string }>(db, `SELECT data FROM ${table} ORDER BY rowid`).map((row) => JSON.parse(row.data) as T);

/** Requests in every state between two conversations, each with inputs in every state; "quiet" has only finished ones. */
function mixedRequests(db: Database): void {
	const pick = picker(733);
	for (let i = 0; i < 130; i++) {
		const quiet = i % 10 === 9, parent = i % 4 === 3 && !quiet ? i - 1 : null;
		const request = { id: `request-${String(i).padStart(3, "0")}`, rootId: `request-${String(parent ?? i).padStart(3, "0")}`, parentId: parent === null ? null : `request-${String(parent).padStart(3, "0")}`,
			requesterConv: quiet ? "quiet" : pick(["main", "other"]), targetConv: quiet ? "quiet" : pick(["main", "other"]), targetAgent: "agent", kind: "task", payload: {}, payloadSha: "s",
			submissionKey: `key-${i}`, fingerprint: `print-${i % 7}`, state: pick(quiet ? FINAL : [...OPEN, ...FINAL]), revision: 1, createdAt: iso(Math.floor(i / 3)), resultId: null, cancelReason: null };
		db.query("INSERT INTO agent_requests (id, data) VALUES (?, ?)").run(request.id, JSON.stringify(request));
		for (let n = 1; n <= i % 3; n++) {
			const state = pick(quiet ? ["rejected"] : ["queued", "attempted", "acknowledged", "consumed", "rejected", "unknown"]);
			const activation = { id: `run-${i}-${n}`, requestId: request.id, direction: pick(["request", "reply", "owner_answer"]), ordinal: n, inputId: `input-${i}-${n}`, inputSeq: null, targetConv: request.targetConv,
				binding: null, state, revision: 1, consumedEntry: null, quiesced: state === "rejected" || (state !== "queued" && pick([true, false])) };
			db.query("INSERT INTO agent_activations (id, data) VALUES (?, ?)").run(activation.id, JSON.stringify(activation));
		}
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a conversation owes collaboration work exactly while a request or an input of it is open", run: (m) => withStore(m, (store, db) => {
		deepStrictEqual(CONVS.map((conv) => store.agentCollaborationBusy(conv)), [false, false, false]);
		mixedRequests(db);
		const requests = data<AgentRequest>(db, "agent_requests"), runs = data<AgentActivation>(db, "agent_activations");
		deepStrictEqual(CONVS.map((conv) => store.agentCollaborationBusy(conv)), [true, true, false]);
		deepStrictEqual(store.queuedAgentReplyConvs().sort(), [...new Set(runs.filter((run) => run.state === "queued" && run.direction === "reply").map((run) => run.targetConv))].sort());
		const execution = (run: AgentActivation) => { const own = requests.find((request) => request.id === run.requestId)!; return run.direction === "reply" ? requests.find((request) => request.id === own.parentId) : own; };
		const asked = runs.filter((run) => ["attempted", "acknowledged", "consumed"].includes(run.state) && !run.quiesced && execution(run)?.state === "cancel_requested");
		ok(asked.length > 0);
		deepStrictEqual(store.cancelRequestedExecutions().map((each) => each.activationId).sort(), asked.map((run) => run.id).sort());
		const set = (table: string, id: string, change: object) => db.query(`UPDATE ${table} SET data = json_patch(data, ?) WHERE id = ?`).run(JSON.stringify(change), id);
		// One input in each state: only a running one is asked to stop, not one that waits, is over or whose state nobody knows.
		const one = asked[0]!;
		for (const state of ["queued", "attempted", "acknowledged", "consumed", "rejected", "unknown"]) {
			set("agent_activations", one.id, { state, quiesced: state === "rejected" });
			strictEqual(store.cancelRequestedExecutions().some((each) => each.activationId === one.id), ["attempted", "acknowledged", "consumed"].includes(state), state);
		}
		set("agent_activations", one.id, { state: one.state, quiesced: one.quiesced });
		// One open record of each kind keeps the conversation busy.
		const quiet = requests.find((request) => request.requesterConv === "quiet")!;
		for (const state of OPEN) for (const change of [{ requesterConv: "quiet", targetConv: "main" }, { requesterConv: "main", targetConv: "quiet" }]) {
			set("agent_requests", quiet.id, { state, ...change });
			strictEqual(store.agentCollaborationBusy("quiet"), true, state);
		}
		set("agent_requests", quiet.id, quiet);
		strictEqual(store.agentCollaborationBusy("quiet"), false);
		const run = runs.find((each) => each.targetConv === "quiet")!;
		for (const state of ["queued", "attempted", "acknowledged", "consumed", "unknown"]) {
			set("agent_activations", run.id, { state, quiesced: false });
			strictEqual(store.agentCollaborationBusy("quiet"), true, state);
		}
		set("agent_activations", run.id, { state: "consumed", quiesced: true });
		strictEqual(store.agentCollaborationBusy("quiet"), false);
	}) },
	{ name: "the pages of a request list hold every request a conversation asked or was asked, newest first and once", run: (m) => withStore(m, (store, db) => {
		mixedRequests(db);
		for (const conv of [...CONVS, "nobody"]) {
			const expected = data<AgentRequest>(db, "agent_requests").filter((request) => request.requesterConv === conv || request.targetConv === conv)
				.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)).map((request) => request.id);
			const found: string[] = [];
			for (let cursor: string | undefined, turn = 0; ; turn++) {
				ok(turn < 9, "the pages end");
				const page = store.listAgentRequests(conv, cursor);
				found.push(...page.requests.map((request) => request.id));
				if (page.nextCursor === null) break;
				strictEqual(page.requests.length, 50);
				cursor = page.nextCursor;
			}
			deepStrictEqual(found, expected);
		}
		const cursor = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
		for (const bad of ["not a cursor", cursor(null), cursor(5), cursor({ createdAt: 1, id: "x" }), cursor({ createdAt: "x", id: 1 })]) {
			throws(() => store.listAgentRequests("main", bad), { code: "invalid_request_cursor" });
		}
	}) },
	{ name: "the tool executions a conversation is owed are its ready ones and its stored results that wait", run: (m) => withStore(m, (store, db) => {
		const pick = picker(294);
		const states = ["ready", "reserved", "started", "succeeded", "failed", "outcome_unknown", "cancelled"];
		for (let i = 0; i < 90; i++) {
			db.query(`INSERT INTO agent_tool_requests (id, agent_id, incarnation, conv_id, origin_input_seq, origin_kind, collaboration_request_id, durable_session_id, logical_call_id, source_tool_call_id,
				tool_key_json, operation, args_json, args_digest, scope_json, proposal_digest, decision_id, state, revision) VALUES (?,'agent',1,?,?,'user',?,'s',?,'t','{}','o','{}','d','{}','p',?,'granted',1)`)
				.run(`request-${i}`, pick(["main", "main", "other"]), i, pick([null, null, "peer"]), `call-${i}`, `decision-${i}`);
			db.query(`INSERT INTO agent_tool_invocations (id, request_id, agent_id, incarnation, logical_operation_key, tool_key_json, args_json, args_digest, target_identity_json, authority_source, authority_ref,
				policy_revision, authority_epoch, executor_generation, state, revision) VALUES (?,?,'agent',1,?,'{}','{}','d','{}','grant','g',1,1,?,?,1)`).run(`run-${String(97 * (i + 1) % 100).padStart(2, "0")}`, `request-${i}`, `op-${i}`, i, pick(states));
			const kept = pick([null, "queued", "received", "continued"]);
			if (kept) db.query("INSERT INTO agent_tool_continuations (id, invocation_id, conv_id, origin_input_seq, durable_session_id, state, revision) VALUES (?,?,'main',1,'s',?,1)").run(`next-${i}`, `run-${String(97 * (i + 1) % 100).padStart(2, "0")}`, kept);
		}
		// Executions of a generation that runs in this process are not handed out again.
		const live = new Set([...Array(90).keys()].filter((i) => i % 3 === 0));
		for (const generation of live) store.toolPermissions["liveGenerations"].add(generation);
		type Row = { id: string; generation: number; conv: string; peer: string | null; state: string; kept: string | null };
		const all = rows<Row>(db, `SELECT i.id, i.executor_generation AS generation, r.conv_id AS conv, r.collaboration_request_id AS peer, i.state, c.state AS kept FROM agent_tool_invocations i JOIN agent_tool_requests r ON r.id = i.request_id
			LEFT JOIN agent_tool_continuations c ON c.invocation_id = i.id ORDER BY i.rowid`);
		for (const conv of CONVS) {
			const own = all.filter((row) => row.conv === conv && row.peer === null);
			deepStrictEqual(store.toolPermissions.readyInvocations(conv), own.filter((row) => row.state === "ready" || (row.state === "reserved" && !live.has(row.generation)) || (["succeeded", "failed"].includes(row.state) && row.kept === "queued")).map((row) => row.id));
			deepStrictEqual(store.toolPermissions.staleStarted(conv), own.filter((row) => row.state === "started" && !live.has(row.generation)).map((row) => row.id));
		}
		ok(store.toolPermissions.readyInvocations("main").length > 5 && store.toolPermissions.staleStarted("main").length > 1);
	}) },
	{ name: "the attachments to resume, to compare and to clean up are the ones a walk over every attachment finds", run: (m) => withStore(m, (store, db) => {
		const pick = picker(293);
		for (let i = 0; i < 80; i++) {
			const id = `file-${String((37 * i) % 80).padStart(2, "0")}`, state = pick(["snapshotting", "sealed", "preparing", "ready", "bound", "discarded", "error", "revoked"]);
			db.query(`INSERT INTO attachments (id, owner_principal, draft_id, conv_id, recipient_kind, recipient_id, conv_epoch, recipient_epoch, original_name, format, bytes, sha256, state, revision, source_identity_json, created_at, error_code, job_generation)
				VALUES (?,'owner','d','main','main','main',1,1,'a.txt','txt',5,?,?,1,'{}','2026-01-01',?,'g')`).run(id, pick([null, "a".repeat(64), "a".repeat(64)]), state, pick([null, null, "attachment_original_unavailable"]));
			const stone = ["discarded", "error", "revoked"].includes(state) ? pick([null, "waits", "trashed"]) : null;
			if (stone) db.query("INSERT INTO attachment_tombstones (id, submission_keys_json, reason, created_at, trashed_at) VALUES (?,'[]','r','2026-01-01',?)").run(id, stone === "trashed" ? "2026-01-02" : null);
		}
		type Row = { id: string; state: string; bytes: number; sha256: string | null; error: string | null; stone: string | null; trashed: string | null };
		const all = rows<Row>(db, "SELECT a.id, a.state, a.bytes, a.sha256, a.error_code AS error, t.id AS stone, t.trashed_at AS trashed FROM attachments a LEFT JOIN attachment_tombstones t ON t.id = a.id ORDER BY a.rowid");
		const files = store.attachments;
		deepStrictEqual(files.unsettled().map((row) => row.id).sort(), all.filter((row) => ["snapshotting", "sealed", "preparing"].includes(row.state)).map((row) => row.id).sort());
		deepStrictEqual(files.cleanupRows().map((row) => row.id), all.filter((row) => row.trashed === null && (row.stone !== null || ["discarded", "revoked", "error"].includes(row.state))).map((row) => row.id));
		const compared: string[] = [];
		for (let row = files.usableAfter(""); row; row = files.usableAfter(row.id)) { compared.push(row.id); ok(compared.length <= all.length, "the walk ends"); }
		deepStrictEqual(compared, all.filter((row) => ["ready", "bound"].includes(row.state) && row.sha256 !== null && row.error === null && row.stone === null).map((row) => row.id).sort());
		ok(compared.length > 3);
	}) },
	{ name: "the held messages a start and a receipt look at are the ones that are not settled", run: (m) => withStore(m, (store, db) => {
		const holds = ["pending", "processing", "unconfirmed", "sent", "failed", "cancelled"].flatMap((status) => ["message", "answer", "other"].map((source) => ({ state: { id: `${status}-${source}`, status, source } })));
		for (const hold of [...holds, { source: "collaboration_artifact", state: "pending" }]) db.query("INSERT INTO security_holds (id, data) VALUES (?, ?)").run(typeof hold.state === "string" ? "artifact" : hold.state.id, JSON.stringify(hold));
		deepStrictEqual(store.openSecurityHolds().map((hold) => hold.state.id), ["pending", "processing", "unconfirmed"].flatMap((status) => [`${status}-message`, `${status}-answer`]));
	}) },
	{ name: "a search over a long agent history reads a page at a time and lets other work run between two pages", run: (m) => withAgentHistory(m, async (store, db) => {
		const insert = db.query("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, '2026-01-01')"), pick = picker(26);
		db.exec("BEGIN");
		for (let i = 0; i < 2_400; i++) insert.run(pick(["agent-conv", "agent-conv", "main"]), pick(["message.user", "message.final", "turn.started"]), JSON.stringify({ text: i % 90 === 0 ? `needle ${i}` : `hay ${i}` }));
		db.exec("COMMIT");
		const all = store.eventsAfter("agent-conv", 0, -1).filter((event) => event.type.startsWith("message.")).reverse();
		const matching = all.filter((event) => (event.data as { text: string }).text.startsWith("needle")).map((event) => event.seq);
		ok(all.length > 800 && matching.length > 6);
		for (const limit of [1, 3, matching.length, 50]) deepStrictEqual((await store.searchAgentHistory("agent", "needle", limit)).map((hit) => hit.seq), matching.slice(0, limit));
		deepStrictEqual([await store.searchAgentHistory("agent", "", 5), await store.searchAgentHistory("agent", "needle", 0), await store.searchAgentHistory("nobody", "needle", 5)], [[], [], []]);
		// Between two pages the event loop runs: work queued before a page is done before the next one is read.
		const own = Reflect.get(store, "db") as Parameters<typeof recordCalls>[0], pages: number[] = [];
		let turns = 0, running = true;
		const turn = () => { turns++; if (running) setImmediate(turn); };
		setImmediate(turn);
		const query = own.query;
		own.query = (sql: string) => {
			const statement = query.call(own, sql);
			return sql.includes("LIKE") ? new Proxy(statement, { get: (target, key) => key !== "all" ? Reflect.get(target, key) : (...args: unknown[]) => { const found = (target.all as (...given: unknown[]) => unknown[])(...args); pages.push(found.length, turns); return found; } }) : statement;
		};
		try { deepStrictEqual(await store.searchAgentHistory("agent", "no such text", 5), []); } finally { own.query = query; running = false; }
		const sizes = pages.filter((_, i) => i % 2 === 0), at = pages.filter((_, i) => i % 2 === 1);
		strictEqual(sizes.reduce((sum, size) => sum + size, 0), all.length, "every message is looked at once");
		ok(sizes.every((size) => size <= 200), `a page holds at most 200 messages: ${sizes}`);
		ok(at.every((seen, i) => i === 0 || seen > at[i - 1]!), `other work ran between the pages: ${at}`);
	}) },
];

/** withStore for a guard that awaits. */
async function withAgentHistory(m: Modules, run: (store: InstanceType<Modules["store"]["Store"]>, db: Database) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-open-records-")), store = new m.store.Store(dir), db = new Database(join(dir, "gateway.sqlite"));
	try {
		store.createConversation("main", "main");
		store.createConversation("agent-conv", "Agent", "agent");
		await run(store, db);
	} finally { db.close(); store.close(); removeOwnedTemp(dir); }
}

export { load } from "./open-records.guards.ts";
