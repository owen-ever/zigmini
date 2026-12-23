import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Decision, WorkCommand, WorkItem, WorkUpdate } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Mutation guard tests for bug 702: the lookups that read only open, newest or keyed records must answer exactly what a walk over
// every record answers. Each one is compared with that walk on the same mixed records.

export interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly ref: typeof import("../../src/event-ref.ts");
	readonly notice: typeof import("../../src/merge/notice.ts");
}
type Store = InstanceType<Modules["store"]["Store"]>;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "\tprivate trackOpenMainUsers(): void {" },
	{ file: "src/store.ts", anchor: "\t\tif (ref && !ref.sql.includes(EVENT_REF))", lines: 1 },
	{ file: "src/store.ts", anchor: "\tcurrentWorkCommands(workId: string): WorkCommand[] {" },
	{ file: "src/store.ts", anchor: "\tlastWorkCommand(workId: string" },
	{ file: "src/store.ts", anchor: "\tworkCommandPage(workId: string" },
	{ file: "src/store.ts", anchor: "\tworkCommandOf(workId: string" },
	{ file: "src/store.ts", anchor: "\tworkCommandById(workId: string" },
	{ file: "src/store.ts", anchor: "\tworkUpdatePage(workId: string" },
	{ file: "src/store.ts", anchor: "\tworkPage(ownerConv: string" },
	{ file: "src/store.ts", anchor: "\tworkModelSpan(workId: string" },
];

const FINISHED = ["completed", "failed", "cancelled"], UNSETTLED = ["pending", "sending", "unknown"], OPEN = ["pending", "submitted", "needs_review"];
export const iso = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString();

export function withStore(m: Modules, run: (store: Store, db: Database, reopen: () => Store) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-open-records-"));
	let store = new m.store.Store(dir);
	const other = new Database(join(dir, "gateway.sqlite"));
	try {
		for (const conv of ["main", "other"]) store.createConversation(conv, conv);
		run(store, other, () => { store.close(); store = new m.store.Store(dir); return store; });
	} finally {
		other.close();
		store.close();
		removeOwnedTemp(dir);
	}
}

/** A fixed sequence of picks, so every run compares the same records. */
export function picker(seed: number) {
	let x = seed;
	return <T>(from: readonly T[]): T => { x = (x * 1103515245 + 12345) & 0x7fffffff; return from[(x >> 8) % from.length]!; };
}

/** Works in every state, with commands and updates of every kind. */
function mixedWorks(db: Database): string[] {
	const pick = picker(702);
	const ids = Array.from({ length: 24 }, (_, i) => `work-${String(i).padStart(2, "0")}`);
	const payloads = [{ instructions: "go" }, { instructions: "go" }, { watcher: "status_request" }, { notice: "merge", merge_notice: {} }, { instructions: "wait", report: "none" }];
	let update = 0;
	for (const [i, id] of ids.entries()) {
		const commands = 1 + (i % 7);
		db.query(`INSERT INTO work_items (id, owner_conv, title, goal, cwd, session_path, status, latest_command_seq, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
			.run(id, i % 5 === 4 ? "other" : "main", id, "g", pick(["/a", "/b", "/c"]), `/s/${id}.jsonl`, pick([...FINISHED, "running", "waiting", "submitted", "unknown", "completed"]), commands, iso(Math.floor(i / 2)), iso(100 - i));
		for (let seq = 1; seq <= commands; seq++) db.query("INSERT INTO work_commands (id, work_id, seq, request_key, kind, payload, delivery, source_session_path, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
			.run(`${id}-c${seq}`, id, seq, `${id}-k${seq}`, seq === 1 ? "start" : pick(["instruct", "instruct", "cancel"]), JSON.stringify(seq === 1 ? { mode: pick(["mass", "none"]) } : pick(payloads)),
				pick([...UNSETTLED, "accepted", "accepted", "accepted", "rejected"]), "/s/main.jsonl", iso(i * 10 + seq));
		for (let n = 0; n < i % 9; n++) {
			const kind = pick(["progress", "waiting", "question", "completed", "observation", "observation"]);
			db.query("INSERT INTO work_updates (id, work_id, source_key, kind, command_seq, summary, details, received_at, reported_event_seq) VALUES (?,?,?,?,?,?,?,?,NULL)")
				.run(`u${update++}`, id, `key-${n}`, kind, pick([null, 1, commands, Math.max(1, commands - 1)]), "s", JSON.stringify(pick([null, {}, { source: "watcher" }, { source: "error-watcher" }, { source: "compaction-watcher" }])), iso(update));
		}
	}
	return ids;
}

const ids = (rows: readonly { readonly id: string }[]) => rows.map((row) => row.id);
/** Every page of a listing, following its cursor. */
export function pages<T extends { readonly id: string }>(read: (cursor: string | null) => { rows: readonly T[]; next: string | null; total: number }): { ids: string[][]; total: number } {
	const found: string[][] = [];
	let total = 0;
	for (let cursor: string | null = null, turn = 0; turn < 50; turn++) {
		const page = read(cursor);
		found.push(ids(page.rows));
		total = page.total;
		if (page.next === null) return { ids: found, total };
		cursor = page.next;
	}
	throw new Error("the pages never end");
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a message is open from its acceptance to its dispatch, whoever writes the records", run: (m) => withStore(m, (store, other) => {
		const open = (conv = "main") => store.pendingMainUsers(conv).map((event) => (event.data as { text: string }).text);
		const [a, b] = ["a", "b"].map((text) => store.acceptMainUser("main", { text }));
		store.acceptMainUser("main", { text: "handled" }, undefined, true);
		store.acceptMainUser("other", { text: "c" });
		deepStrictEqual([open(), open("other")], [["a", "b"], ["c"]]);
		store.appendEvent("other", "main.user.dispatched", { message_seq: a!.seq });
		deepStrictEqual(open(), ["a", "b"], "a dispatch in another conversation does not count");
		const insert = other.query("INSERT INTO events (conv, type, data, ts) VALUES ('main', ?, ?, '2026-01-01')");
		insert.run("main.user.dispatched", JSON.stringify({ message_seq: a!.seq }));
		deepStrictEqual(open(), ["b"], "the gateway of the version before writes to the same file during an update");
		insert.run("message.user", JSON.stringify({ text: "d" }));
		insert.run("main.user.pending", JSON.stringify({ message_seq: other.query<{ seq: number }, []>("SELECT max(seq) seq FROM events").get()!.seq }));
		deepStrictEqual(open(), ["b", "d"]);
		strictEqual(store.mainUserDispatched("main", a!.seq), true);
		strictEqual(store.mainUserDispatched("main", b!.seq), false);
	}) },
	{ name: "a database from before the open message table opens with exactly the messages that wait", run: (m) => withStore(m, (store, other, reopen) => {
		const [a] = ["a", "b"].map((text) => store.acceptMainUser("main", { text }));
		store.acceptMainUser("other", { text: "c" });
		store.appendEvent("main", "main.user.dispatched", { message_seq: a!.seq });
		other.exec("DROP TRIGGER main_user_opened; DROP TRIGGER main_user_closed; DROP TABLE main_user_open");
		store.acceptMainUser("main", { text: "while the old version ran" });
		for (let turn = 0; turn < 2; turn++) {
			const next = reopen();
			deepStrictEqual(["main", "other"].map((conv) => next.pendingMainUsers(conv).map((event) => (event.data as { text: string }).text)), [["b", "while the old version ran"], ["c"]]);
		}
	}) },
	{ name: "a key index built with another list of keys is built again, and one with this list stays", run: (m) => withStore(m, (_store, other, reopen) => {
		const index = () => other.query<{ sql: string; rootpage: number }, []>("SELECT sql, rootpage FROM sqlite_master WHERE name = 'events_ref'").get()!;
		const built = index();
		reopen();
		deepStrictEqual(index(), built);
		other.exec("DROP INDEX events_ref; CREATE INDEX events_ref ON events(type, json_extract(data, '$.old_key'), seq)");
		const store = reopen();
		ok(index().sql.includes(m.ref.EVENT_REF));
		const input = store.appendEvent("main", "main.input", { input_ref: { message_seq: 1 } });
		store.appendEvent("main", "main.input.ack", { input_seq: input.seq });
		store.appendEvent("other", "main.input.ack", { input_seq: input.seq });
		deepStrictEqual(store.eventsFor("main", "main.input.ack", input.seq).map((event) => event.conv), ["main"]);
		deepStrictEqual(store.eventsFor("main", "main.input.ack", input.seq + 100), []);
	}) },
	{ name: "events by type, by key and by message are the ones a walk over the conversation finds", run: (m) => withStore(m, (store) => {
		const pick = picker(445);
		const types = ["main.input", "main.input.ack", "notice", "message.final", "turn.completed"];
		for (let i = 0; i < 120; i++) store.appendEvent(pick(["main", "main", "other"]), pick(types), { input_seq: pick([1, 2, 3]), input_ref: { message_seq: pick([1, 2, 3]) }, engineTurn: { id: pick(["t1", "t2"]) } });
		for (const conv of ["main", "other"]) {
			const all = store.eventsAfter(conv, 0, -1);
			for (const after of [0, all[20]!.seq, all.at(-1)!.seq]) {
				deepStrictEqual(store.eventsOf(conv, types.slice(0, 2), after), all.filter((event) => event.seq > after && types.slice(0, 2).includes(event.type)));
				deepStrictEqual(store.latestEvent(conv, "notice", after), all.filter((event) => event.seq > after && event.type === "notice").at(-1) ?? null);
			}
			deepStrictEqual(store.eventsFor(conv, "notice", 2), all.filter((event) => event.type === "notice" && (event.data as { input_seq: number }).input_seq === 2));
			deepStrictEqual(store.eventsFor(conv, "message.final", "t2"), all.filter((event) => event.type === "message.final" && (event.data as { engineTurn: { id: string } }).engineTurn.id === "t2"));
			deepStrictEqual(store.messageInputs(conv, 3), all.filter((event) => event.type === "main.input" && (event.data as { input_ref: { message_seq: number } }).input_ref.message_seq === 3));
			strictEqual(store.lastActivity(conv), all.at(-1)!.ts);
		}
		strictEqual(store.lastActivity("nobody"), null);
		// An interrupted turn ends without naming the inputs that wait, so the turns that carried one need not be the last ones.
		const input = store.appendEvent("main", "main.input", {}).seq, lists = [[input], [], [input, 1], [1], [], [input], []];
		for (const [i, list] of lists.entries()) {
			store.appendEvent("main", "turn.completed", list.length > 0 ? { pending_input_seqs: list } : {});
			const carried = lists.slice(0, i + 1).filter((each) => each.includes(input)).length;
			for (const turns of [1, 2, 9]) strictEqual(store.carriedTurns("main", input, turns), Math.min(carried, turns));
		}
	}) },
	{ name: "the works that are open, newest or unsettled are the ones a walk over every work finds", run: (m) => withStore(m, (store, other) => {
		mixedWorks(other);
		for (const conv of ["main", "other", "nobody"]) {
			const all = store.listWorks(conv);
			const unsettled = (work: WorkItem) => store["listWorkCommands"](work.id).some((command) => UNSETTLED.includes(command.delivery));
			deepStrictEqual(store.openWorks(conv), all.filter((work) => !FINISHED.includes(work.status)));
			deepStrictEqual(store.unsettledWorks(conv), all.filter((work) => !FINISHED.includes(work.status) || unsettled(work)));
			deepStrictEqual(ids(store.finishedWorks(conv, 3)), ids(all.filter((work) => FINISHED.includes(work.status)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3)));
			deepStrictEqual(store.workCwds(conv), [...new Set(all.map((work) => work.cwd))].sort());
			for (const limit of [1, 4, 100]) {
				const found = pages((cursor) => { const page = store.workPage(conv, cursor, limit)!; return { rows: page.works, total: page.total, next: page.more ? page.works.at(-1)!.id : null }; });
				deepStrictEqual([found.ids.flat(), found.total], [ids(all).reverse(), all.length]);
				ok(found.ids.slice(0, -1).every((page) => page.length === limit));
			}
		}
		strictEqual(store.workPage("other", store.listWorks("main")[0]!.id, 5), null, "a cursor of another conversation");
		strictEqual(store.workPage("main", "no-such-work", 5), null);
	}) },
	{ name: "the commands that decide a work's state are the unsettled ones and all from the last that asks for a report on", run: (m) => withStore(m, (store, other) => {
		for (const id of mixedWorks(other)) {
			const all = store["listWorkCommands"](id);
			const asks = ({ payload }: WorkCommand) => !m.notice.asksNoReport(payload) && (payload as { watcher?: string }).watcher !== "status_request";
			const from = all.filter(asks).at(-1)!.seq;
			deepStrictEqual(store.currentWorkCommands(id), all.filter((command) => command.seq >= from || UNSETTLED.includes(command.delivery)));
			deepStrictEqual(store.unsettledWorkCommands(id), all.filter((command) => UNSETTLED.includes(command.delivery)));
			deepStrictEqual(store.latestWorkCommand(id), all.at(-1)!);
			deepStrictEqual(store.workCommandsAfter(id, 2), all.filter((command) => command.seq > 2));
			for (const seq of [undefined, 1, 3, all.length]) for (const kind of ["start", "instruct", "cancel"]) {
				deepStrictEqual(store.lastWorkCommand(id, (command) => command.kind === kind, seq), all.filter((command) => command.kind === kind && command.seq < (seq ?? 99)).at(-1) ?? null);
			}
			for (const limit of [2, 50]) deepStrictEqual(store.workCommandPage(id, limit), { commands: all.slice(-limit), total: all.length });
			const last = all.at(-1)!;
			deepStrictEqual([store.workCommandAt(id, last.seq), store.workCommandOf(id, last.requestKey), store.workCommandById(id, last.id)], [last, last, last]);
			deepStrictEqual([store.workCommandAt(id, 99), store.workCommandOf("work-zz", last.requestKey), store.workCommandById("work-zz", last.id), store.workCommandById(id, 7)], [null, undefined, undefined, undefined]);
		}
		// More notices in a row than one page of the search holds.
		const id = "work-06", start = store["listWorkCommands"](id).length;
		for (let seq = start + 1; seq <= start + 45; seq++) other.query("INSERT INTO work_commands (id, work_id, seq, request_key, kind, payload, delivery, source_session_path, created_at) VALUES (?,?,?,?,'instruct',?,'accepted','/s/main.jsonl','2026-01-02')")
			.run(`n${seq}`, id, seq, `n${seq}`, JSON.stringify({ watcher: "status_request" }));
		ok(store.currentWorkCommands(id).length >= 45);
		deepStrictEqual(store.currentWorkCommands(id).at(-1)?.seq, start + 45);
		strictEqual(store.lastWorkCommand(id, (command) => command.kind === "start")?.seq, 1);
		strictEqual(store.lastWorkCommand(id, () => false), null);
	}) },
	{ name: "a work's model span is its first and its last recorded model", run: (m) => withStore(m, (store, other) => {
		const works = mixedWorks(other), pick = picker(349);
		for (let i = 0; i < 40; i++) other.query("INSERT INTO work_models (work_id, provider, model_id, thinking_level, reason, at) VALUES (?, 'p', ?, NULL, 'changed', '2026-01-01')").run(pick(works.slice(0, 9)), `model-${i}`);
		const all = other.query<{ work_id: string; model_id: string }, []>("SELECT work_id, model_id FROM work_models ORDER BY seq").all();
		for (const id of works) {
			const own = all.filter((row) => row.work_id === id), span = store.workModelSpan(id);
			deepStrictEqual(span && [span.assigned.modelId, span.current.modelId], own.length === 0 ? null : [own[0]!.model_id, own.at(-1)!.model_id]);
		}
		ok(all.length === 40 && works.some((id) => store.workModelSpan(id) === null));
	}) },
	{ name: "a start is found by its request key, or by its mode after the message", run: (m) => withStore(m, (store, other) => {
		mixedWorks(other);
		const starts = store.listWorks("main").map((work) => store["listWorkCommands"](work.id)[0]!);
		const mass = starts.filter((command) => (command.payload as { mode: string }).mode === "mass").sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
		strictEqual(store.workStartedWith("main", mass.requestKey, "x", iso(9_999)), true, "a replay of the same start");
		strictEqual(store.workStartedWith("other", mass.requestKey, "x", iso(9_999)), false);
		strictEqual(store.workStartedWith("main", "new", "mass", iso(-1)), true);
		strictEqual(store.workStartedWith("main", "new", "mass", mass.createdAt), false, "a start of the same millisecond answers an earlier message");
	}) },
	{ name: "a work's reports, signals and pages of updates are the ones a walk over its updates finds", run: (m) => withStore(m, (store, other) => {
		const source = (update: WorkUpdate) => (update.details as { source?: string } | null)?.source;
		for (const id of mixedWorks(other)) {
			const all = store["listWorkUpdates"](id), reports = all.filter((update) => update.kind !== "observation" && source(update) !== "watcher");
			for (const seq of [1, 3]) deepStrictEqual(store.workReportsSince(id, seq), reports.filter((update) => update.commandSeq !== null && update.commandSeq >= seq));
			deepStrictEqual(store.latestWorkReport(id), reports.at(-1) ?? null);
			deepStrictEqual(store.workSignals(id), all.filter((update) => update.kind === "observation" && ["compaction-watcher", "error-watcher"].includes(source(update) ?? "")));
			deepStrictEqual(store.workUpdateBySource(id, "key-1"), all.find((update) => update.sourceKey === "key-1") ?? null);
			for (const observations of [true, false]) {
				const shown = all.filter((update) => observations || update.kind !== "observation");
				const found = pages((cursor) => { const page = store.workUpdatePage(id, cursor, 2, observations)!; return { rows: page.updates, total: page.total, next: page.more ? page.updates[0]!.id : null }; });
				deepStrictEqual([found.ids.reverse().flat(), found.total], [ids(shown), shown.length]);
			}
			const observation = all.find((update) => update.kind === "observation");
			if (observation) strictEqual(store.workUpdatePage(id, observation.id, 2, false), null, "a cursor the listing does not show");
		}
		strictEqual(store.workUpdatePage("work-01", store["listWorkUpdates"]("work-08")[0]!.id, 2, true), null, "a cursor of another work");
	}) },
	{ name: "the reports main still has to publish, and the last one it published, are kept per work", run: (m) => withStore(m, (store, other) => {
		const works = mixedWorks(other);
		const waiting = () => works.filter((id) => store.getWork(id)!.ownerConv === "main").flatMap((id) => store["listWorkUpdates"](id)).filter((update) => update.kind !== "observation" && update.reportedEventSeq === null);
		const byNumber = (a: string, b: string) => Number(a.slice(1)) - Number(b.slice(1));
		deepStrictEqual(ids(store.unreportedWorkUpdates("main")), ids(waiting()).sort(byNumber));
		const [first, second] = works.map((id) => waiting().filter((update) => update.workId === id)).find((own) => own.length >= 2)!;
		const seqs = [first!, second!].map((update) => { const event = store.appendEvent("main", "message.final", {}); other.query("UPDATE work_updates SET reported_event_seq = ? WHERE id = ?").run(event.seq, update.id); return event.seq; });
		strictEqual(store.publishedReportSeq(first!.workId), seqs[1]);
		strictEqual(store.publishedReportSeq("work-00"), 0);
		deepStrictEqual(ids(store.unreportedWorkUpdates("main")), ids(waiting()).sort(byNumber));
	}) },
	{ name: "the cards that are open, changed, named by a chat card or named by a report are the ones a walk over every card finds", run: (m) => withStore(m, (store, other) => {
		const pick = picker(503);
		for (let i = 0; i < 60; i++) {
			const scope = pick(["conv:main", "conv:main", "work:w"]), status = pick([...OPEN, "delivered", "closed", "closed"]);
			other.query(`INSERT INTO decisions (id, revision, owner_conv, scope, work_id, source_session_path, source_request_id, legacy_action_id, method, permission, required, payload, binding_state, status, superseded_by, created_at, updated_at)
				VALUES (?,1,'main',?,?,'/s/main.jsonl',?,?,'select',?,1,'{}','live',?,?,?,?)`).run(`d${String(i).padStart(2, "0")}`, scope, scope === "work:w" ? "w" : null, pick([`r${i}`, `legacy:r${i}`]),
				i % 3 === 0 ? `action-${i}` : null, pick([0, 0, 1]), status, pick([null, null, "x"]), iso(Math.floor(i / 3)), iso(pick([5, 50, 500]) + i));
		}
		const all = store["allDecisions"](), open = (decision: Decision) => OPEN.includes(decision.status);
		deepStrictEqual(store.openDecisions(), all.filter(open));
		strictEqual(store.decisionsChangedAt(), all.map((decision) => decision.updatedAt).sort().at(-1));
		deepStrictEqual(store.openAndChangedDecisions(iso(500)), all.filter((decision) => open(decision) || decision.updatedAt >= iso(500)));
		for (const actionId of ["action-3", "conv:main::r4", "work:w::r7", "none"]) deepStrictEqual(store.decisionsForAction(actionId), all.filter((decision) => decision.legacyActionId === actionId || `${decision.scope}::${decision.sourceRequestId}` === actionId));
		for (const scope of ["conv:main", "work:w"]) {
			const own = all.filter((decision) => decision.scope === scope);
			deepStrictEqual(store.openDecisions(scope), own.filter(open));
			const newest = own.filter((decision) => !decision.permission).slice(-4);
			deepStrictEqual(store.questionDecisions(scope, 4), own.filter((decision) => open(decision) || newest.includes(decision)));
			deepStrictEqual(store.replacementCandidates(scope, iso(4), 5), own.filter((decision) => !open(decision) && decision.createdAt >= iso(4) && decision.supersededBy === null && !decision.sourceRequestId.startsWith("legacy:")).slice(-5));
		}
		const ended = all.filter((decision) => decision.workId === "w" && ["delivered", "closed"].includes(decision.status)).map((decision) => decision.updatedAt).sort().at(-1)!;
		strictEqual(store.workDecisionEndedAt("w"), Date.parse(ended));
		strictEqual(store.workDecisionEndedAt("no-such-work"), null);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "store.ts")), ref: await import(join(src, "event-ref.ts")), notice: await import(join(src, "merge/notice.ts")),
});
