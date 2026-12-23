import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/store.ts";

// Bug 282 (housekeeping todo 9): Store.closeByReconcile closes an unfinished work from recorded evidence in one
// transaction, settles its unsettled commands and records one evidence observation.

const opened: { store: Store; dir: string }[] = [];
let seq = 0;

afterEach(() => {
	for (const { store, dir } of opened.splice(0)) {
		store.close();
		rmSync(dir, { recursive: true, force: true });
	}
});

function rig() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-reconcile-store-"));
	const store = new Store(dir);
	opened.push({ store, dir });
	const start = () => {
		seq += 1;
		const created = store.createWork({
			ownerConv: "main", title: "work", goal: "goal", cwd: "/work", sessionPath: `/sessions/w${seq}.jsonl`,
			requestKey: `start-${seq}`, sourceSessionPath: "/sessions/main.jsonl", payload: { instructions: "do it" },
		});
		store.setWorkCommandDelivery(created.command.id, "accepted");
		return created.work.id;
	};
	const add = (workId: string, kind: "instruct" | "cancel") => {
		seq += 1;
		return store.addWorkCommand(workId, {
			kind, requestKey: `${kind}-${seq}`, sourceSessionPath: "/sessions/main.jsonl",
			payload: kind === "cancel" ? { reason: "stop", mode: "interrupt" } : { instructions: "more" },
		});
	};
	const unknown = (id: string) => {
		store.setWorkCommandDelivery(id, "sending");
		store.setWorkCommandDelivery(id, "unknown", { error: "ack_timeout" });
	};
	return { store, start, add, unknown };
}

const evidence = { session: "readable", isStreaming: false };

test("an unreachable cancel closes the work as cancelled, settles every unsettled command and records evidence once", () => {
	const t = rig();
	const id = t.start();
	const pending = t.add(id, "instruct");
	const sending = t.add(id, "instruct");
	t.store.setWorkCommandDelivery(sending.id, "sending");
	const cancel = t.add(id, "cancel");
	t.unknown(cancel.id);

	const work = t.store.closeByReconcile(id, cancel.seq, "cancelled", "reconcile_cancel_unreachable", evidence);
	expect(work?.status).toBe("cancelled");
	expect(work?.statusReason).toBe("reconcile_cancel_unreachable");
	expect(t.store.getWork(id)).toEqual(work);

	const commands = t.store["listWorkCommands"](id);
	expect(commands.filter((c) => ["pending", "sending", "unknown"].includes(c.delivery))).toEqual([]);
	for (const c of [pending, sending, cancel]) {
		const settled = commands.find((x) => x.id === c.id);
		expect(settled?.delivery).toBe("rejected");
		expect(settled?.error).toBe("reconcile_cancel_unreachable");
	}
	expect(commands[0]?.delivery).toBe("accepted");
	expect(commands[0]?.error).toBeNull();

	const updates = t.store["listWorkUpdates"](id);
	expect(updates).toHaveLength(1);
	expect(updates[0]).toMatchObject({
		sourceKey: `reconcile:reconcile_cancel_unreachable:${cancel.id}`,
		kind: "observation",
		commandSeq: cancel.seq,
		summary: "reconcile_cancel_unreachable",
		details: { status: "cancelled", previousStatus: "submitted", previousReason: null, evidence, settledCommandIds: [pending.id, sending.id, cancel.id] },
	});
	expect(t.store.unreportedWorkUpdates("main")).toEqual([]);

	expect(t.store.closeByReconcile(id, cancel.seq, "cancelled", "reconcile_cancel_unreachable", evidence)).toBeNull();
	expect(t.store["listWorkUpdates"](id)).toHaveLength(1);
});

test("a closed session closes the work as failed with its reason", () => {
	const t = rig();
	const id = t.start();
	const work = t.store.closeByReconcile(id, 1, "failed", "reconcile_session_closed", { binding: "closed" });
	expect(work?.status).toBe("failed");
	expect(work?.statusReason).toBe("reconcile_session_closed");
	expect(t.store["listWorkCommands"](id)[0]?.delivery).toBe("accepted");
	expect(t.store["listWorkUpdates"](id)[0]?.details).toMatchObject({ settledCommandIds: [] });
});

test("a stale expected seq returns null and changes nothing", () => {
	const t = rig();
	const id = t.start();
	const instruct = t.add(id, "instruct");
	t.unknown(instruct.id);
	const before = t.store.getWork(id);
	expect(t.store.closeByReconcile(id, instruct.seq - 1, "failed", "reconcile_session_closed", evidence)).toBeNull();
	expect(t.store.closeByReconcile(id, instruct.seq + 1, "failed", "reconcile_session_closed", evidence)).toBeNull();
	expect(t.store.getWork(id)).toEqual(before);
	expect(t.store.getWorkCommand(instruct.id)?.delivery).toBe("unknown");
	expect(t.store["listWorkUpdates"](id)).toEqual([]);
});

test("an open decision keeps the work open and leaves the decision alone", () => {
	const t = rig();
	const id = t.start();
	const decision = t.store.createDecision({
		ownerConv: "main", scope: `work:${id}`, workId: id, sourceSessionPath: "/sessions/w.jsonl", sourceRequestId: "q1",
		method: "question", payload: { title: "Choose", options: ["A"] }, bindingState: "live",
	});
	expect(t.store.closeByReconcile(id, 1, "failed", "reconcile_session_closed", evidence)).toBeNull();
	expect(t.store.getWork(id)?.status).toBe("submitted");
	expect(t.store.getDecision(decision.id)?.status).toBe(decision.status);
	expect(t.store["listWorkUpdates"](id)).toEqual([]);
});

test("a missing, finished or waiting_input work is never closed", () => {
	const t = rig();
	expect(t.store.closeByReconcile("missing", 1, "failed", "reconcile_session_closed", evidence)).toBeNull();
	const done = t.start();
	t.store.recordWorkUpdate(done, { sourceKey: "done", kind: "completed", commandSeq: 1, summary: "done", details: {} });
	expect(t.store.closeByReconcile(done, 1, "failed", "reconcile_session_closed", evidence)).toBeNull();
	expect(t.store.getWork(done)?.status).toBe("completed");
	const waiting = t.start();
	const db = Reflect.get(t.store, "db") as { query(sql: string): { run(...args: unknown[]): unknown } };
	db.query("UPDATE work_items SET status = 'waiting_input' WHERE id = ?").run(waiting);
	expect(t.store.unresolvedWorkDecisions(waiting)).toBe(0);
	expect(t.store.closeByReconcile(waiting, 1, "failed", "reconcile_session_closed", evidence)).toBeNull();
	expect(t.store.getWork(waiting)?.status).toBe("waiting_input");
});

test("a closed work reopens on a new instruct, which is not blocked, and a later terminal report still applies", () => {
	const t = rig();
	const id = t.start();
	const instruct = t.add(id, "instruct");
	t.unknown(instruct.id);
	expect(t.store.closeByReconcile(id, instruct.seq, "failed", "reconcile_session_closed", evidence)?.status).toBe("failed");
	expect(t.store["listWorkUpdates"](id).some((u) => u.kind !== "observation")).toBe(false);
	const next = t.add(id, "instruct");
	expect(t.store.getWork(id)?.status).toBe("submitted");
	t.store.setWorkCommandDelivery(next.id, "accepted");
	t.store.recordWorkUpdate(id, { sourceKey: "late", kind: "completed", commandSeq: next.seq, summary: "finished", details: {} });
	expect(t.store.getWork(id)?.status).toBe("completed");
});
