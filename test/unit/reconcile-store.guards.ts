import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 282 (housekeeping todo 9): Store.closeByReconcile. They take the store module as a
// parameter so the mutation run can execute them against a mutated copy of src/.

export interface Modules { readonly store: typeof import("../../src/store.ts") }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: "closeByReconcile(workId: string, expectedSeq: number" },
	{ file: "src/store.ts", anchor: "awaitingWorkDecisions(workId: string)" },
	{ file: "src/store.ts", anchor: "requiredWorkDecisionIds(workId: string)" },
];

const EVIDENCE = { row: "D1", session: "readable" };
const UNSETTLED = ["pending", "sending", "unknown"];

function rig(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-reconcile-store-guard-"));
	const store = new m.store.Store(dir);
	let serial = 0;
	const start = () => {
		serial += 1;
		const created = store.createWork({
			ownerConv: "main", title: "work", goal: "goal", cwd: "/work", sessionPath: `/sessions/g${serial}.jsonl`,
			requestKey: `start-${serial}`, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "do it" },
		});
		store.setWorkCommandDelivery(created.command.id, "accepted");
		return created.work.id;
	};
	const add = (workId: string, kind: "instruct" | "cancel") => {
		serial += 1;
		return store.addWorkCommand(workId, { kind, requestKey: `${kind}-${serial}`, sourceSessionPath: "/sessions/main.jsonl",
			payload: kind === "cancel" ? { reason: "stop", mode: "interrupt" } : { instructions: "more" } });
	};
	const unknown = (id: string) => {
		store.setWorkCommandDelivery(id, "sending");
		store.setWorkCommandDelivery(id, "unknown", { error: "ack_timeout" });
	};
	const cleanup = () => { store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, start, add, unknown, cleanup };
}

async function withRig(m: Modules, run: (t: ReturnType<typeof rig>) => void | Promise<void>) {
	const t = rig(m);
	try { await run(t); } finally { t.cleanup(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug-427-428-a-person-acts-on-pending-and-review-cards-and-required-unresolved-cards-block-completion", run: (m) => withRig(m, (t) => {
		const id = t.start();
		const card = (requestId: string, over: { required?: boolean; method?: "select" | "question"; expired?: boolean } = {}) => t.store.createDecision({
			ownerConv: "main", scope: `work:${id}`, workId: id, sourceSessionPath: "/sessions/w.jsonl", sourceRequestId: requestId,
			method: over.method ?? "select", required: over.required ?? true, payload: { title: requestId, options: ["A"] },
			bindingState: over.expired ? "expired" : "live" });
		const answer = (d: ReturnType<typeof card>) => t.store.submitDecision(d.id, { expectedRevision: d.revision, submissionId: crypto.randomUUID(),
			mode: "answer", response: { value: "A" }, liveBinding: { sourceSessionPath: "/sessions/w.jsonl", sourceRequestId: d.sourceRequestId } });
		strictEqual(t.store.awaitingWorkDecisions(id), 0);
		const pending = card("pending");
		const submitted = answer(card("submitted"));
		const review = answer(card("review"));
		t.store.transitionDecision(review.id, review.revision, { status: "needs_review", reason: "receipt_unknown" });
		const delivered = answer(card("delivered"));
		t.store.transitionDecision(delivered.id, delivered.revision, { status: "delivered", reason: "dialog_receipt" });
		card("optional", { required: false });
		card("expired-question", { method: "question", expired: true });
		// Bug 847: the work does not wait on the expired question.
		strictEqual(t.store.awaitingWorkDecisions(id), 3);
		strictEqual(t.store.unresolvedWorkDecisions(id), 5);
		deepStrictEqual(t.store.requiredWorkDecisionIds(id), [pending.id, submitted.id, review.id].sort());
	}) },
	{ name: "unreachable-cancel-closes-settles-every-unsettled-command-and-records-once", run: (m) => withRig(m, (t) => {
		const id = t.start();
		const pending = t.add(id, "instruct");
		const sending = t.add(id, "instruct");
		t.store.setWorkCommandDelivery(sending.id, "sending");
		const cancel = t.add(id, "cancel");
		t.unknown(cancel.id);
		const work = t.store.closeByReconcile(id, cancel.seq, "cancelled", "reconcile_cancel_unreachable", EVIDENCE);
		ok(work !== null && typeof work === "object");
		deepStrictEqual([work.status, work.statusReason], ["cancelled", "reconcile_cancel_unreachable"]);
		deepStrictEqual(t.store.getWork(id), work);
		const commands = t.store["listWorkCommands"](id);
		deepStrictEqual(commands.map((c) => [c.delivery, c.error]), [["accepted", null], ...[pending, sending, cancel].map(() => ["rejected", "reconcile_cancel_unreachable"])]);
		const updates = t.store["listWorkUpdates"](id);
		strictEqual(updates.length, 1);
		deepStrictEqual({ ...updates[0], id: "", receivedAt: "" }, {
			id: "", receivedAt: "", workId: id, sourceKey: `reconcile:reconcile_cancel_unreachable:${cancel.id}`, kind: "observation", commandSeq: cancel.seq,
			summary: "reconcile_cancel_unreachable", notifiedSessionPath: null, reportedEventSeq: null,
			details: { status: "cancelled", previousStatus: "submitted", previousReason: null, evidence: EVIDENCE, settledCommandIds: [pending.id, sending.id, cancel.id] },
		});
		strictEqual(t.store.closeByReconcile(id, cancel.seq, "cancelled", "reconcile_cancel_unreachable", EVIDENCE), null);
		strictEqual(t.store["listWorkUpdates"](id).length, 1);
	}) },
	{ name: "closed-session-fails-the-work-and-leaves-accepted-commands", run: (m) => withRig(m, (t) => {
		const id = t.start();
		const work = t.store.closeByReconcile(id, 1, "failed", "reconcile_session_closed", { binding: "closed" });
		deepStrictEqual([work?.status, work?.statusReason], ["failed", "reconcile_session_closed"]);
		deepStrictEqual(t.store["listWorkCommands"](id).map((c) => c.delivery), ["accepted"]);
		deepStrictEqual(t.store["listWorkUpdates"](id)[0]?.details, { status: "failed", previousStatus: "submitted", previousReason: null, evidence: { binding: "closed" }, settledCommandIds: [] });
	}) },
	{ name: "a-close-with-words-for-main-stores-one-update-that-wakes-main-beside-the-observation", run: (m) => withRig(m, (t) => {
		const id = t.start();
		t.store.closeByReconcile(id, 1, "failed", "reconcile_stalled", EVIDENCE, "closed for standing still");
		deepStrictEqual(t.store.unreportedWorkUpdates("main").map(({ kind, commandSeq, summary, details }) => ({ kind, commandSeq, summary, details })),
			[{ kind: "failed", commandSeq: 1, summary: "closed for standing still", details: { source: "watcher", verdict: "closed", reason: "reconcile_stalled" } }]);
		strictEqual(t.store["listWorkUpdates"](id).length, 2);
	}) },
	{ name: "each-unsettled-delivery-alone-is-settled", run: (m) => withRig(m, (t) => {
		for (const delivery of UNSETTLED) {
			const id = t.start();
			const command = t.add(id, "instruct");
			if (delivery !== "pending") t.store.setWorkCommandDelivery(command.id, "sending");
			if (delivery === "unknown") t.store.setWorkCommandDelivery(command.id, "unknown");
			strictEqual(t.store.getWorkCommand(command.id)?.delivery, delivery);
			strictEqual(t.store.closeByReconcile(id, command.seq, "failed", "reconcile_session_closed", EVIDENCE)?.status, "failed", delivery);
			deepStrictEqual([t.store.getWorkCommand(command.id)?.delivery, t.store.getWorkCommand(command.id)?.error], ["rejected", "reconcile_session_closed"], delivery);
		}
	}) },
	{ name: "a-stale-expected-seq-changes-nothing", run: (m) => withRig(m, (t) => {
		const id = t.start();
		const instruct = t.add(id, "instruct");
		t.unknown(instruct.id);
		const before = t.store.getWork(id);
		strictEqual(t.store.closeByReconcile(id, instruct.seq - 1, "failed", "reconcile_session_closed", EVIDENCE), null);
		strictEqual(t.store.closeByReconcile(id, instruct.seq + 1, "failed", "reconcile_session_closed", EVIDENCE), null);
		deepStrictEqual(t.store.getWork(id), before);
		strictEqual(t.store.getWorkCommand(instruct.id)?.delivery, "unknown");
		deepStrictEqual(t.store["listWorkUpdates"](id), []);
	}) },
	{ name: "one-open-decision-keeps-the-work", run: (m) => withRig(m, (t) => {
		const id = t.start();
		t.store.createDecision({ ownerConv: "main", scope: `work:${id}`, workId: id, sourceSessionPath: "/sessions/w.jsonl", sourceRequestId: "q1",
			method: "question", payload: { title: "Choose", options: ["A"] }, bindingState: "live" });
		strictEqual(t.store.unresolvedWorkDecisions(id), 1);
		strictEqual(t.store.closeByReconcile(id, 1, "failed", "reconcile_session_closed", EVIDENCE), null);
		strictEqual(t.store.getWork(id)?.status, "submitted");
		deepStrictEqual(t.store["listWorkUpdates"](id), []);
	}) },
	{ name: "missing-finished-or-waiting-input-work-is-never-closed", run: (m) => withRig(m, (t) => {
		strictEqual(t.store.closeByReconcile("missing", 1, "failed", "reconcile_session_closed", EVIDENCE), null);
		for (const kind of ["completed", "failed", "cancelled"] as const) {
			const done = t.start();
			t.store.recordWorkUpdate(done, { sourceKey: `done-${kind}`, kind, commandSeq: 1, summary: "done", details: {} });
			strictEqual(t.store.closeByReconcile(done, 1, "failed", "reconcile_session_closed", EVIDENCE), null, kind);
			strictEqual(t.store.getWork(done)?.status, kind);
		}
		const waiting = t.start();
		const db = Reflect.get(t.store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
		db.query("UPDATE work_items SET status = 'waiting_input' WHERE id = ?").run(waiting);
		strictEqual(t.store.closeByReconcile(waiting, 1, "failed", "reconcile_session_closed", EVIDENCE), null);
		strictEqual(t.store.getWork(waiting)?.status, "waiting_input");
	}) },
	{ name: "a-closed-work-reopens-on-a-new-instruct-and-a-later-report-applies", run: (m) => withRig(m, (t) => {
		const id = t.start();
		const instruct = t.add(id, "instruct");
		t.unknown(instruct.id);
		strictEqual(t.store.closeByReconcile(id, instruct.seq, "failed", "reconcile_session_closed", EVIDENCE)?.status, "failed");
		const next = t.add(id, "instruct");
		strictEqual(t.store.getWork(id)?.status, "submitted");
		t.store.setWorkCommandDelivery(next.id, "accepted");
		t.store.recordWorkUpdate(id, { sourceKey: "late", kind: "completed", commandSeq: next.seq, summary: "finished", details: {} });
		strictEqual(t.store.getWork(id)?.status, "completed");
	}) },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({ store: await import(join(src, "store.ts")) });
