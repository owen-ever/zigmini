import { describe, expect, test } from "bun:test";
import { classify, type ReconcileEvidence, retryableRefusal } from "../../src/housekeeping/reconcile/work.ts";

const CREATED = "2026-11-04T01:00:00.000Z";
const ACCEPTED = "2026-11-04T01:00:05.000Z";
const BEFORE = "2026-11-04T00:59:00.000Z";
const AFTER = "2026-11-04T01:10:00.000Z";
const LATER = "2026-11-04T01:20:00.000Z";

type Patch = Omit<Partial<ReconcileEvidence>, "latest"> & { latest?: Partial<NonNullable<ReconcileEvidence["latest"]>> | null };

/** A1 by default: latest instruct `unknown`, absent from an idle session read after it, every guard holding. */
function evidence(patch: Patch = {}): ReconcileEvidence {
	const { latest, ...rest } = patch;
	return {
		status: "unknown",
		omoReady: true,
		evaluatedAfterDispatch: true,
		session: { kind: "readable", waiting: false, quiet: true, isStreaming: false, stateReadAt: AFTER },
		lifecycle: null,
		children: 0,
		openDecisions: 0,
		inFlight: false,
		blockedBy: null,
		...rest,
		latest:
			latest === null
				? null
				: {
						id: "cmd-17",
						seq: 17,
						kind: "instruct",
						delivery: "unknown",
						error: null,
						createdAt: CREATED,
						acceptedAt: null,
						admissionFailed: false,
						inSession: false,
						reported: false,
						...latest,
					},
	};
}

/** D1: a cancel the session never admitted, on an idle readable session read after it. */
const d1 = (patch: Patch = {}) => evidence({ status: "submitted", ...patch, latest: { kind: "cancel", delivery: "unknown", ...patch.latest } });
/** D2: the bound session closed after the latest command, with no report on it. */
const closed = (at = AFTER, reason = "process_exit") => ({ kind: "closed" as const, reason, at });
const d2 = (patch: Patch = {}) => evidence({ status: "running", lifecycle: closed(), ...patch, latest: { delivery: "accepted", acceptedAt: ACCEPTED, inSession: true, ...patch.latest } });

describe("rows", () => {
	test("D1: a cancel not accepted on an idle readable session closes cancelled/reconcile_cancel_unreachable", () => {
		const v = classify(d1());
		expect(v.kind).toBe("close");
		if (v.kind !== "close") return;
		expect(v.status).toBe("cancelled");
		expect(v.reason).toBe("reconcile_cancel_unreachable");
		expect(v.evidence).toMatchObject({ row: "D1", commandId: "cmd-17", commandSeq: 17 });
	});

	test("D1: a cancel whose session was refused without retry closes cancelled", () => {
		expect(classify(d1({ session: { kind: "refused", retryable: false, error: "session_missing" } }))).toMatchObject({ kind: "close", status: "cancelled", reason: "reconcile_cancel_unreachable" });
	});

	test("D1: a pending cancel behind a closed session closes cancelled even with an unread session", () => {
		expect(classify(d1({ session: { kind: "unread" }, lifecycle: closed(), latest: { delivery: "pending" } }))).toMatchObject({ kind: "close", status: "cancelled", reason: "reconcile_cancel_unreachable" });
	});

	test("D1 needs fresh idleness: a state read before the cancel was created keeps the work", () => {
		expect(classify(d1({ session: { kind: "readable", waiting: false, quiet: true, isStreaming: false, stateReadAt: BEFORE } }))).toMatchObject({ kind: "keep" });
	});

	test("D1 needs a reachable-or-dead session: an unread session without a close event keeps", () => {
		expect(classify(d1({ session: { kind: "unread" } }))).toMatchObject({ kind: "keep" });
	});

	test("D2: an unexpected session close with no report closes failed/reconcile_session_closed", () => {
		const v = classify(d2());
		expect(v).toMatchObject({ kind: "close", status: "failed", reason: "reconcile_session_closed" });
		if (v.kind === "close") expect(v.evidence).toMatchObject({ row: "D2", lifecycle: { reason: "process_exit", at: AFTER } });
	});

	test("D2: an accepted cancel on a closed session closes cancelled/reconcile_cancel_unreachable", () => {
		expect(classify(d2({ latest: { kind: "cancel" } }))).toMatchObject({ kind: "close", status: "cancelled", reason: "reconcile_cancel_unreachable", evidence: { row: "D2" } });
	});

	test("D2: a report on the latest seq keeps the work", () => {
		expect(classify(d2({ latest: { reported: true } }))).toMatchObject({ kind: "keep" });
	});

	test("D2: a close event observed before the latest command was created is not evidence", () => {
		expect(classify(d2({ session: { kind: "unread" } }))).toMatchObject({ kind: "close" });
		expect(classify(d2({ session: { kind: "unread" }, lifecycle: closed(BEFORE) }))).toEqual({ kind: "keep", why: "no_row" });
	});

	test("D2: handoff_parked and generation_ended closes are not evidence", () => {
		const session = { kind: "unread" as const };
		expect(classify(d2({ session, lifecycle: closed(AFTER, "handoff_parked") }))).toEqual({ kind: "keep", why: "no_row" });
		expect(classify(d2({ session, lifecycle: closed(AFTER, "generation_ended") }))).toEqual({ kind: "keep", why: "no_row" });
	});

	test("A3: a non-retryable refused session asks for confirmation as unreachable", () => {
		expect(classify(evidence({ session: { kind: "refused", retryable: false, error: "session_missing" }, latest: { delivery: "pending", error: "session_missing", admissionFailed: true } }))).toMatchObject({
			kind: "confirm",
			reason: "reconcile_confirm_unreachable",
			evidence: { row: "A3" },
		});
	});

	test("A3: a rejected latest command asks for confirmation as unreachable", () => {
		expect(classify(evidence({ latest: { delivery: "rejected", error: "bad_payload" } }))).toMatchObject({ kind: "confirm", reason: "reconcile_confirm_unreachable" });
	});

	test("A1: an unknown command absent from the session asks for confirmation as undelivered", () => {
		const v = classify(evidence());
		expect(v).toMatchObject({ kind: "confirm", reason: "reconcile_confirm_undelivered", evidence: { row: "A1", commandId: "cmd-17", commandSeq: 17, delivery: "unknown" } });
	});

	test("A1: a pending command with an admission error of this generation asks for confirmation as undelivered", () => {
		expect(classify(evidence({ latest: { delivery: "pending", error: "open_failed", admissionFailed: true } }))).toMatchObject({ kind: "confirm", reason: "reconcile_confirm_undelivered", evidence: { row: "A1" } });
	});

	test("A1: an error left from an earlier generation alone is not an admission failure", () => {
		expect(classify(evidence({ latest: { delivery: "pending", error: "open_failed", admissionFailed: false } }))).toMatchObject({ kind: "keep" });
	});

	test("A1: a command found in the session, or a session not read, keeps", () => {
		expect(classify(evidence({ latest: { inSession: true } }))).toMatchObject({ kind: "keep" });
		expect(classify(evidence({ latest: { inSession: null } }))).toMatchObject({ kind: "keep" });
	});

	test("A4: a pending command blocked behind an earlier unknown command absent from the session asks as undelivered", () => {
		const v = classify(evidence({ latest: { delivery: "pending" }, blockedBy: { id: "cmd-16", seq: 16, delivery: "unknown", inSession: false } }));
		expect(v).toMatchObject({ kind: "confirm", reason: "reconcile_confirm_undelivered", evidence: { row: "A4", commandId: "cmd-17", blockedBy: { id: "cmd-16", seq: 16 } } });
	});

	test("A4: the blocking command found in the session, or not unknown, keeps", () => {
		expect(classify(evidence({ latest: { delivery: "pending" }, blockedBy: { id: "cmd-16", seq: 16, delivery: "unknown", inSession: true } }))).toMatchObject({ kind: "keep" });
		expect(classify(evidence({ latest: { delivery: "pending" }, blockedBy: { id: "cmd-16", seq: 16, delivery: "accepted", inSession: false } }))).toMatchObject({ kind: "keep" });
		expect(classify(evidence({ latest: { delivery: "pending" }, blockedBy: null }))).toMatchObject({ kind: "keep" });
	});

	test("A2: an accepted instruct on an idle session read after acceptance with no report asks as no_report", () => {
		expect(classify(evidence({ status: "unknown", latest: { delivery: "accepted", acceptedAt: ACCEPTED, inSession: true } }))).toMatchObject({
			kind: "confirm",
			reason: "reconcile_confirm_no_report",
			evidence: { row: "A2" },
		});
	});

	test("A2: a state read before acceptance never counts, so a just-accepted command is kept", () => {
		const read = { kind: "readable" as const, waiting: false, quiet: true, isStreaming: false, stateReadAt: CREATED };
		expect(classify(evidence({ session: read, latest: { delivery: "accepted", acceptedAt: ACCEPTED, inSession: true } }))).toMatchObject({ kind: "keep" });
	});

	test("A2: an accepted cancel belongs to cancel_stopped and is kept; a reported seq is kept", () => {
		expect(classify(evidence({ latest: { kind: "cancel", delivery: "accepted", acceptedAt: ACCEPTED, inSession: true } }))).toMatchObject({ kind: "keep" });
		expect(classify(evidence({ latest: { delivery: "accepted", acceptedAt: ACCEPTED, inSession: true, reported: true } }))).toMatchObject({ kind: "keep" });
	});

	test("K: a pending command without any error and nothing blocking it is kept", () => {
		expect(classify(evidence({ latest: { delivery: "pending" } }))).toMatchObject({ kind: "keep", why: "no_row" });
	});

	test("K: a work without commands is kept", () => {
		expect(classify(evidence({ latest: null }))).toMatchObject({ kind: "keep" });
	});
});

describe("row order D1, D2, A3, A1, A4, A2, K", () => {
	test("a cancel with a closed session is D1, not D2", () => {
		expect(classify(d1({ lifecycle: closed() }))).toMatchObject({ kind: "close", evidence: { row: "D1" } });
	});

	test("a closed session with a rejected instruct is D2, not A3", () => {
		expect(classify(d2({ latest: { delivery: "rejected", acceptedAt: null, inSession: false } }))).toMatchObject({ kind: "close", reason: "reconcile_session_closed", evidence: { row: "D2" } });
	});

	test("a refused session with an unknown command absent from it is A3, not A1", () => {
		expect(classify(evidence({ session: { kind: "refused", retryable: false, error: "x" } }))).toMatchObject({ kind: "confirm", evidence: { row: "A3" } });
	});

	test("an unknown latest also blocking-shaped is A1, not A4", () => {
		expect(classify(evidence({ blockedBy: { id: "cmd-16", seq: 16, delivery: "unknown", inSession: false } }))).toMatchObject({ kind: "confirm", evidence: { row: "A1" } });
	});
});

describe("guards (each alone flips a close or confirm into keep)", () => {
	const cases: [string, Patch, string][] = [
		["G1 omo not ready", { omoReady: false }, "omo_not_ready"],
		["G2 not evaluated after this generation's dispatch", { evaluatedAfterDispatch: false }, "dispatch_not_settled"],
		["G3 streaming", { session: { kind: "readable", waiting: false, quiet: false, isStreaming: true, stateReadAt: AFTER } }, "streaming"],
		["G4 children active", { children: 2 }, "children_active"],
		["G5 open decision", { openDecisions: 1 }, "open_decisions"],
		["G6 dispatch in flight", { inFlight: true }, "dispatch_in_flight"],
	];
	for (const [name, patch, why] of cases) {
		test(`${name} keeps a D1 close`, () => expect(classify(d1(patch))).toEqual({ kind: "keep", why }));
		test(`${name} keeps an A1 confirm`, () => expect(classify(evidence(patch))).toEqual({ kind: "keep", why }));
	}

	for (const status of ["completed", "failed", "cancelled", "waiting_input"] as const) {
		test(`G7 status ${status} keeps a D2 close and an A1 confirm`, () => {
			expect(classify(d2({ status }))).toEqual({ kind: "keep", why: "status_settled" });
			expect(classify(evidence({ status }))).toEqual({ kind: "keep", why: "status_settled" });
		});
	}

	test("G8 a retryable refusal keeps a D1 close behind a closed session", () => {
		const refused = { kind: "refused" as const, retryable: true, error: "host_memory_pressure" };
		expect(classify(d1({ lifecycle: closed() }))).toMatchObject({ kind: "close" });
		expect(classify(d1({ lifecycle: closed(), session: refused }))).toEqual({ kind: "keep", why: "retryable_refusal" });
	});

	test("G4 unknown children (null) keeps closes and A2/A3 but allows A1 and A4 confirms", () => {
		expect(classify(d1({ children: null }))).toEqual({ kind: "keep", why: "children_unknown" });
		expect(classify(d2({ children: null }))).toEqual({ kind: "keep", why: "children_unknown" });
		expect(classify(evidence({ children: null, latest: { delivery: "rejected" } }))).toEqual({ kind: "keep", why: "children_unknown" });
		expect(classify(evidence({ children: null, latest: { delivery: "accepted", acceptedAt: ACCEPTED, inSession: true } }))).toEqual({ kind: "keep", why: "children_unknown" });
		expect(classify(evidence({ children: null }))).toMatchObject({ kind: "confirm", evidence: { row: "A1" } });
		expect(classify(evidence({ children: null, latest: { delivery: "pending" }, blockedBy: { id: "c16", seq: 16, delivery: "unknown", inSession: false } }))).toMatchObject({ kind: "confirm", evidence: { row: "A4" } });
	});

	test("G3 ignores a streaming state read before the close event, but not one read after it", () => {
		const stale = { kind: "readable" as const, waiting: false, quiet: false, isStreaming: true, stateReadAt: CREATED };
		expect(classify(d2({ session: stale, lifecycle: closed(AFTER) }))).toMatchObject({ kind: "close", evidence: { row: "D2" } });
		expect(classify(d2({ session: { ...stale, stateReadAt: LATER }, lifecycle: closed(AFTER) }))).toEqual({ kind: "keep", why: "streaming" });
	});
});

describe("retryable refusals keep the work submitted", () => {
	test("host_memory_pressure and session_closing are retryable, as is any refusal with retry_after_ms", () => {
		expect(retryableRefusal("host_memory_pressure", null)).toBe(true);
		expect(retryableRefusal("session_closing", null)).toBe(true);
		expect(retryableRefusal("something_else", 500)).toBe(true);
		expect(retryableRefusal("session_missing", null)).toBe(false);
		expect(retryableRefusal(null, null)).toBe(false);
	});

	for (const code of ["host_memory_pressure", "session_closing"]) {
		test(`${code} keeps a work that would otherwise be A3 or A1`, () => {
			const session = { kind: "refused" as const, retryable: retryableRefusal(code, null), error: code };
			expect(classify(evidence({ session, status: "submitted", latest: { delivery: "pending", error: code, admissionFailed: true } }))).toEqual({ kind: "keep", why: "retryable_refusal" });
		});
	}
});
