import { expect, test } from "bun:test";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import { reconcileWork, reconcileWorkId, type ReconcileItem } from "../../src/housekeeping/collectors/reconcile-work.ts";
import { createHousekeeping } from "../../src/housekeeping/engine.ts";
import { bind } from "../../src/housekeeping/registry.ts";

const confirm: ReconcileItem = {
	workId: "w1", title: "first", kind: "confirm", reason: "reconcile_confirm_undelivered", status: "unknown",
	commandId: "c1", commandSeq: 3, evidence: { row: "A1" }, at: "2026-11-04T00:00:00.000Z",
};
const closed: ReconcileItem = {
	workId: "w2", title: "second", kind: "close", reason: "reconcile_session_closed", status: "failed",
	commandId: "c2", commandSeq: 1, evidence: { row: "D2" }, at: "2026-11-04T00:00:01.000Z",
};

function rig(items: ReconcileItem[]) {
	const audit: AuditLine[] = [];
	const engine = createHousekeeping({
		collectors: [bind(reconcileWork, { items: () => items })],
		audit: { append: (line) => audit.push(line) },
		now: () => Date.parse("2026-11-04T01:00:00.000Z"),
	});
	return { engine, audit, items };
}

test("reconcile-work declares the reconcile role, its triggers and confirmation through main", () => {
	expect(reconcileWork).toMatchObject({
		name: "reconcile-work", role: "reconcile", triggers: ["work_event", "start", "web_open"],
		confirmation: "operator_via_main", reversibility: "state_reopen",
	});
});

test("find lists the router's pending confirms and closures with the alert source key as id", async () => {
	const candidates = await reconcileWork.find({ items: () => [confirm, closed] });
	expect(candidates).toEqual([
		{ id: "reconcile:reconcile_confirm_undelivered:c1", collector: "reconcile-work", target: "w1", reason: "reconcile_confirm_undelivered",
			ageMs: null, bytes: null, details: { kind: "confirm", workId: "w1", title: "first", status: "unknown", commandSeq: 3, at: confirm.at } },
		{ id: "reconcile:reconcile_session_closed:c2", collector: "reconcile-work", target: "w2", reason: "reconcile_session_closed",
			ageMs: null, bytes: null, details: { kind: "close", workId: "w2", title: "second", status: "failed", commandSeq: 1, at: closed.at } },
	]);
	expect(reconcileWorkId(confirm)).toBe("reconcile:reconcile_confirm_undelivered:c1");
});

test("judge keeps a candidate the router no longer reports", async () => {
	const items = [confirm];
	const [candidate] = await reconcileWork.find({ items: () => items });
	expect(await reconcileWork.judge(candidate!, { items: () => items })).toEqual({ kind: "act", why: "reconcile_confirm_undelivered", evidence: { row: "A1" } });
	expect(await reconcileWork.judge(candidate!, { items: () => [] })).toEqual({ kind: "keep", why: "no_longer_current" });
});

test("a scan lists reconcile items but never acts on them", async () => {
	const { engine, audit } = rig([confirm]);
	const [report] = await engine.scan("work_event");
	expect(report?.items.map((item) => [item.candidate.id, item.verdict.kind, item.result])).toEqual([["reconcile:reconcile_confirm_undelivered:c1", "act", undefined]]);
	expect(audit).toEqual([]);
});

test("an operator clean of a reconcile id fails with confirm_through_main and is audited", async () => {
	const { engine, audit } = rig([confirm, closed]);
	const result = await engine.clean({ ids: ["reconcile:reconcile_confirm_undelivered:c1", "reconcile:reconcile_session_closed:c2"] }, "operator");
	expect(result).toEqual({ cleaned: [], kept: [], missing: [], failed: [
		{ id: "reconcile:reconcile_confirm_undelivered:c1", error: "confirm_through_main" },
		{ id: "reconcile:reconcile_session_closed:c2", error: "confirm_through_main" },
	] });
	expect(audit.map((line) => [line.collector, line.id, line.ok, line.error])).toEqual([
		["reconcile-work", "reconcile:reconcile_confirm_undelivered:c1", false, "confirm_through_main"],
		["reconcile-work", "reconcile:reconcile_session_closed:c2", false, "confirm_through_main"],
	]);
});

test("act itself changes nothing and points to main", async () => {
	const [candidate] = await reconcileWork.find({ items: () => [confirm] });
	expect(await reconcileWork.act(candidate!, { items: () => [confirm] })).toEqual({ ok: false, method: "state", error: "confirm_through_main" });
});
