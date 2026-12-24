import { deepStrictEqual, strictEqual, ok, rejects } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoStatus } from "../../src/omo/client.ts";
import type { WorkCommand, WorkItem } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work.ts", anchor: "const settled = (work: WorkItem) =>", lines: 1 },
	{ file: "src/work.ts", anchor: "if (!settled(work)) await this.recover(work.id, generation);", lines: 1 },
	{ file: "src/work.ts", anchor: '"question_without_decision", "unresolved_work_commands", "invalid_replacement_details",', lines: 1 },
	{ file: "src/work.ts", anchor: '// The live report call already showed', lines: 6 },
];

type Entry = { id: string; type: string; customType?: string; data?: unknown };

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-reconnect-"));
	const store = new m.store.Store(dir);
	const main = join(dir, "main.jsonl");
	store.createConversation("main", "main");
	store.setThread("main", main);
	const calls: { type: string; params: Record<string, unknown> }[] = [];
	const entries = new Map<string, Entry[]>();
	const sessions = new Map<string, { sessionId: string; sessionPath: string; status: string; role: string; workId?: string; conv: string }>();
	sessions.set(main, { sessionId: main, sessionPath: main, status: "open", role: "main", conv: "main" });
	const errors: unknown[] = [];
	const omo = {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
			calls.push({ type, params });
			let result: unknown = {};
			const sid = String(params.sessionId);
			if (type === "list_sessions") result = { sessions: [...sessions.values()] };
			else if (type === "open_session") {
				const path = String(params.sessionPath);
				const work = store.listWorks("main").find((w) => w.sessionPath === path);
				sessions.set(path, { sessionId: path, sessionPath: path, status: "open", role: "work", workId: work?.id, conv: "main" });
				result = { sessionId: path, state: { pendingQuestions: [] } };
			} else if (type === "extension_request") result = sessions.get(sid);
			else if (type === "get_state") result = { isStreaming: true };
			else if (type === "get_entries") {
				const all = entries.get(sid) ?? [];
				const at = params.since === undefined ? -1 : all.findIndex((e) => e.id === params.since);
				if (params.since !== undefined) ok(at >= 0, "cursor exists in native history");
				result = { entries: all.slice(at + 1) };
			} else if (type === "prompt") result = { disposition: "started" };
			return result as T;
		},
	};
	const router = new m.work.WorkRouter(store, omo, {
		sessionDir: dir, permissionPreset: "read-only", onPublished() {}, onError: (e) => errors.push(e),
	});
	let serial = 0;
	const start = () => store.createWork({
		ownerConv: "main", title: "work", goal: "goal", cwd: dir, sessionPath: join(dir, `work-${++serial}.jsonl`),
		requestKey: `start-${serial}`, sourceSessionPath: main, payload: { instructions: "work" },
	});
	const finish = (kind: "completed" | "failed" | "cancelled" = "completed") => {
		const created = start();
		store.setWorkCommandDelivery(created.command.id, "accepted");
		store.recordWorkUpdate(created.work.id, { sourceKey: `finish-${serial}`, commandSeq: created.command.seq, kind, summary: "finished", details: null });
		return created;
	};
	const report = (work: WorkItem, command: WorkCommand, kind = "completed", id = "report") => ({
		id, type: "custom", customType: "zgw.work_report", data: {
			report_id: JSON.stringify([work.sessionPath, id]), work_id: work.id,
			command_id: command.id, command_seq: command.seq, kind, ...(kind === "completed" ? { scope: "work" } : {}), summary: kind, details: null,
		},
	});
	const reconnect = async () => {
		await router.onStatus("disconnected");
		await router.onStatus("ready");
	};
	const opened = () => calls.filter((c) => c.type === "open_session").map((c) => c.params.sessionPath);
	const cleanup = () => { router.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { dir, store, router, omo, calls, errors, entries, sessions, main, start, finish, report, reconnect, opened, cleanup };
}

async function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => Promise<void>) {
	const t = rig(m);
	try { await run(t); } finally { t.cleanup(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "reconnect skips fifty finished works and recovers the running work", run: (m) => withRig(m, async (t) => {
		// Given: finished work of every terminal kind and one running work.
		for (let i = 0; i < 50; i++) t.finish((["completed", "failed", "cancelled"] as const)[i % 3]);
		const { work, command } = t.start();
		t.store.setWorkCommandDelivery(command.id, "accepted");
		t.store.observeWork(work.id, "running", "agent_start");
		// When: OMO reconnects.
		const started = performance.now();
		await t.reconnect();
		// Then: only the active session is reopened, without replaying an accepted command.
		console.log(`RECONNECT_SAMPLE finished=50 ms=${(performance.now() - started).toFixed(2)} opens=${t.opened().length}`);
		deepStrictEqual(t.opened(), [work.sessionPath]);
		strictEqual(t.store.getWork(work.id)?.status, "running");
		strictEqual(t.calls.filter((c) => c.type === "get_entries").length, 1);
		strictEqual(t.calls.filter((c) => c.type === "prompt").length, 0);
		deepStrictEqual(t.errors, []);
	}) },
	{ name: "finished work with any undelivered command is still reconciled", run: (m) => withRig(m, async (t) => {
		// Given: an older undelivered command, even though the latest command was accepted.
		const expected: string[] = [];
		for (const delivery of ["pending", "sending", "unknown"] as const) {
			const { work } = t.finish("failed");
			const command = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: `unresolved-${delivery}`, sourceSessionPath: t.main, payload: { instructions: "next" } });
			if (delivery !== "pending") t.store.setWorkCommandDelivery(command.id, "sending");
			t.store.setWorkCommandDelivery(command.id, delivery);
			const latest = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: `accepted-${delivery}`, sourceSessionPath: t.main, payload: { instructions: "latest" } });
			t.store.setWorkCommandDelivery(latest.id, "accepted");
			t.store.recordWorkUpdate(work.id, { sourceKey: `failed-${delivery}`, commandSeq: latest.seq, kind: "failed", summary: "failed with unresolved earlier command", details: null });
			strictEqual(t.store.getWork(work.id)?.status, "failed");
			expected.push(work.sessionPath);
		}
		// When: reconnect recovery runs.
		await t.reconnect();
		// Then: every unresolved work is read, not just those with an unresolved latest command.
		deepStrictEqual([...t.opened()].sort(), expected.sort());
		deepStrictEqual(t.errors, []);
	}) },
	{ name: "finished work history opens on first explicit reconciliation", run: (m) => withRig(m, async (t) => {
		// Given: reconnect did not bind the finished session.
		const { work, command } = t.finish();
		await t.reconnect();
		t.entries.set(work.sessionPath, [t.report(work, command, "progress")]);
		t.calls.length = 0;
		// When: the same reconciliation used by get and decision recheck requests the session.
		await t.router.reconcile(work.id);
		// Then: history is read lazily, without changing its terminal result.
		deepStrictEqual(t.opened(), [work.sessionPath]);
		strictEqual(t.store["listWorkUpdates"](work.id).some((u) => u.kind === "progress"), true);
		strictEqual(t.store.getWork(work.id)?.status, "completed");
	}) },
	{ name: "finished worker report binds its fixed session on first use", run: (m) => withRig(m, async (t) => {
		// Given: native still knows the worker, but this gateway did not bind it.
		const { work, command } = t.finish();
		// Bug 768: an ended work with an open session is opened only until its session is held. 0: no command lifted a hold yet.
		t.store.recordWorkUpdate(work.id, { sourceKey: "ended-hold:0", kind: "observation", commandSeq: null, summary: "ended_session_held", details: {} });
		t.sessions.set(work.sessionPath, { sessionId: work.sessionPath, sessionPath: work.sessionPath, status: "open", role: "work", workId: work.id, conv: "main" });
		await t.reconnect();
		const entry = t.report(work, command, "progress");
		t.entries.set(work.sessionPath, [entry]);
		t.calls.length = 0;
		// When: that worker reports through the authenticated owner path.
		await t.router.request({ operation: "report", sourceSessionPath: work.sessionPath,
			requestKey: entry.data.report_id, payload: { work_id: work.id, entry_id: entry.id, report: entry.data } });
		// Then: owner() opens only the fixed path and records the report.
		deepStrictEqual(t.opened(), [work.sessionPath]);
		strictEqual(t.store["listWorkUpdates"](work.id).filter((u) => u.kind === "progress").length, 1);
	}) },
	{ name: "finished work dispatch binds on first new command", run: (m) => withRig(m, async (t) => {
		// Given: a finished work was skipped, then received a new durable command.
		const { work } = t.finish();
		await t.reconnect();
		const next = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "later", sourceSessionPath: t.main, payload: { instructions: "follow up" } });
		t.calls.length = 0;
		// When: the command is dispatched.
		await t.router.dispatch(work.id);
		// Then: exactly one session opens and the command receipt is durable.
		deepStrictEqual(t.opened(), [work.sessionPath]);
		strictEqual(t.calls.filter((c) => c.type === "prompt").length, 1);
		strictEqual(t.store.getWorkCommand(next.id)?.delivery, "accepted");
	}) },
	{ name: "rejected completion advances recovery cursor and later reports still apply", run: (m) => withRig(m, async (t) => {
		// Given: an earlier command has no receipt; a completion on the latest one is refused live.
		const { work, command } = t.start();
		t.store.setWorkCommandDelivery(command.id, "sending");
		t.store.setWorkCommandDelivery(command.id, "unknown");
		const next = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "next", sourceSessionPath: t.main, payload: { instructions: "next" } });
		const refused = t.report(work, next);
		t.entries.set(work.sessionPath, [refused, t.report(work, next, "progress", "after")]);
		t.sessions.set(work.sessionPath, { sessionId: work.sessionPath, sessionPath: work.sessionPath, status: "open", role: "work", workId: work.id, conv: "main" });
		await rejects(t.router.request({ operation: "report", sourceSessionPath: work.sessionPath,
			requestKey: refused.data.report_id, payload: { work_id: work.id, entry_id: refused.id, report: refused.data } }), { message: "unresolved_work_commands" });
		// When: recovery reads the rejected entry, including on the next reconnect.
		await t.reconnect();
		await t.reconnect();
		// Then: the invalid completion is never applied; its receipt and the unknown command stay intact.
		deepStrictEqual(t.errors, []);
		strictEqual(t.store.workEntryCursor(work.id), "after");
		deepStrictEqual(t.store["listWorkUpdates"](work.id).filter((u) => u.kind !== "observation").map((u) => u.kind), ["progress"]);
		strictEqual(t.store.getWorkCommand(command.id)?.delivery, "unknown");
		strictEqual(t.store.getWorkCommand(next.id)?.delivery, "accepted");
		strictEqual(t.store.getWork(work.id)?.status, "running");
		ok(t.calls.filter((c) => c.type === "get_entries").some((c) => c.params.since === "after"));
		// Later positive receipt must not retroactively accept the old refused completion.
		t.store.setWorkCommandDelivery(command.id, "accepted");
		await t.router.reconcile(work.id);
		strictEqual(t.store.getWork(work.id)?.status, "running");
	}) },
	{ name: "unexpected report errors still stop recovery without moving cursor", run: (m) => withRig(m, async (t) => {
		// Given: a sound report the store cannot take now: a failing database, then a refusal not known to be final.
		const { work, command } = t.start();
		t.store.setWorkCommandDelivery(command.id, "accepted");
		t.entries.set(work.sessionPath, [t.report(work, command, "progress")]);
		const record = t.store.recordWorkUpdate.bind(t.store);
		for (const error of [new Error("disk full"), new m.store.WorkStoreError("invalid_report_command")]) {
			// Only the report fails: the read's own state observation goes through the same store call.
			t.store.recordWorkUpdate = (id, report, cursor) => {
				if (report.kind === "progress") throw error;
				return record(id, report, cursor);
			};
			// When: recovery reads it. Then: the error is not swallowed and the report is read again.
			await rejects(t.router.reconcile(work.id), { message: error.message });
			strictEqual(t.store.workEntryCursor(work.id), null);
		}
	}) },
	{ name: "a report that names another command is skipped and never applied", run: (m) => withRig(m, async (t) => {
		// Given: a report whose command identity is invalid.
		const { work, command } = t.start();
		t.store.setWorkCommandDelivery(command.id, "accepted");
		const entry = t.report(work, command);
		entry.data.command_id = "not-the-command";
		t.entries.set(work.sessionPath, [entry]);
		// When: recovery validates it (report_command_mismatch).
		await t.router.reconcile(work.id);
		// Then: bug 387: the command it names never changes, so recovery reads on instead of stopping at it for good.
		strictEqual(t.store.workEntryCursor(work.id), entry.id);
		strictEqual(t.store["listWorkUpdates"](work.id).filter((u) => u.kind !== "observation").length, 0);
	}) },
	{ name: "a conflicting report is skipped and the stored one stays", run: (m) => withRig(m, async (t) => {
		// Given: the same report source already committed a different kind.
		const { work, command } = t.start();
		t.store.setWorkCommandDelivery(command.id, "accepted");
		const entry = t.report(work, command);
		t.store.recordWorkUpdate(work.id, { sourceKey: entry.data.report_id, commandSeq: command.seq,
			kind: "progress", summary: "progress", details: null });
		t.entries.set(work.sessionPath, [entry]);
		// When: recovery sees the conflicting report.
		await t.router.reconcile(work.id);
		// Then: bug 387: the stored report never changes, so the conflicting one is finished, not deferred.
		strictEqual(t.store.workEntryCursor(work.id), entry.id);
		deepStrictEqual(t.store["listWorkUpdates"](work.id).filter((u) => u.kind !== "observation").map((u) => u.kind), ["progress"]);
	}) },
	{ name: "required decision completion stays deferred while bare question is skipped", run: (m) => withRig(m, async (t) => {
		// Given: a refused bare question precedes a completion blocked by a required decision.
		const { work, command } = t.start();
		t.store.setWorkCommandDelivery(command.id, "accepted");
		t.entries.set(work.sessionPath, [t.report(work, command, "question", "bare")]);
		await t.router.reconcile(work.id);
		strictEqual(t.store.workEntryCursor(work.id), "bare");
		t.store.createDecision({ ownerConv: "main", scope: `work:${work.id}`, workId: work.id,
			sourceSessionPath: work.sessionPath, sourceRequestId: "required", sourceCommandSeq: command.seq,
			method: "select", payload: { title: "Choose", options: ["A"] }, bindingState: "unknown" });
		t.entries.get(work.sessionPath)?.push(t.report(work, command, "completed", "deferred"));
		// When: recovery finds the required decision.
		await t.router.reconcile(work.id);
		// Then: it does not skip an intentionally deferred completion.
		strictEqual(t.store.workEntryCursor(work.id), "bare");
		strictEqual(t.store.getWork(work.id)?.status, "waiting_input");
		strictEqual(t.store["listWorkUpdates"](work.id).filter((u) => u.kind !== "observation").length, 0);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")),
});
