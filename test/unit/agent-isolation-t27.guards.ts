import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type * as Collaboration from "../../web/collaboration.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Todo 27 (GAP-9) mutation guards: live status events, the owner listing and a cancel receipt move a collaboration card
// through ONE request revision fence in web/collaboration.js. A lower revision is an older answer, the same revision with
// other content is a conflict, a terminal state never moves again. The guards take the module as a parameter so
// test/mutation/agent-isolation-t27.test.ts can run them against mutated copies; node:assert keeps a killed mutant quiet.

export interface Modules { readonly collaboration: typeof Collaboration }

const ROOT = join(import.meta.dir, "../..");
const request = (requestId = "req-1", seq = 5) => ({ type: "message.collaboration", seq, ts: "2026-12-05T01:02:03.000Z", conv: "c1",
	data: { requestId, rootId: requestId, direction: "request", text: "요약해 주세요", files: [], actor: { kind: "main", id: null }, outgoing: true } });
const status = (state: string, revision: number | null, requestId = "req-1") => ({ type: "agent.collaboration.status", seq: 7, data: { requestId, state, ...(revision === null ? {} : { revision }) } });
const row = (state: unknown, revision: unknown, extra: Record<string, unknown> = {}) => ({ requestId: "req-1", rootId: "req-1", kind: "task", state, revision, resultId: null, text: "목록 본문", files: [], ...extra });

/** A drawn card that went running (rev 3, live event) then completed with a result (rev 5, owner listing). */
function completedAt5(m: typeof Collaboration) {
	let cards = m.applyCollaborationEvent(m.emptyCards(), request()).cards;
	cards = m.applyCollaborationEvent(cards, status("running", 3)).cards;
	cards = m.mergeRequestListing(cards, { requests: [row("completed", 5, { resultId: "res-5" })] }).cards;
	return cards;
}
const view = (card: Collaboration.Card | undefined) => [card?.state, card?.revision, card?.resultId];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "t27-a-listing-row-older-than-the-card-changes-nothing-and-a-newer-one-moves-it", run: ({ collaboration: m }) => {
		const done = completedAt5(m);
		deepStrictEqual(view(done.get("req-1")), ["completed", 5, "res-5"]);
		const stale = m.mergeRequestListing(done, { requests: [row("running", 4)] });
		deepStrictEqual(view(stale.cards.get("req-1")), ["completed", 5, "res-5"]);
		deepStrictEqual(stale.changed, []);
		const running = m.applyCollaborationEvent(m.applyCollaborationEvent(m.emptyCards(), request()).cards, status("running", 3)).cards;
		const newer = m.mergeRequestListing(running, { requests: [row("result_preparing", 4)] });
		deepStrictEqual([view(newer.cards.get("req-1")), newer.changed], [["result_preparing", 4, null], ["req-1"]]);
		const older = m.mergeRequestListing(running, { requests: [row("queued", 2)] });
		deepStrictEqual(view(older.cards.get("req-1")), ["running", 3, null]);
		// The request facts that never change (kind, target, text) still fill in from a stale row.
		deepStrictEqual([older.cards.get("req-1")?.kind, older.cards.get("req-1")?.listed, older.changed], ["task", true, ["req-1"]]);
	} },
	{ name: "t27-the-same-revision-with-other-content-is-a-conflict-and-an-identical-answer-is-a-replay", run: ({ collaboration: m }) => {
		const done = completedAt5(m);
		for (const conflict of [row("running", 5), row("completed", 5, { resultId: "res-other" }), row("cancelled", 5)]) {
			const merged = m.mergeRequestListing(done, { requests: [conflict] });
			deepStrictEqual([view(merged.cards.get("req-1")), merged.changed], [["completed", 5, "res-5"], []], JSON.stringify(conflict));
		}
		strictEqual(m.applyCollaborationEvent(done, status("running", 5)).change, null);
		strictEqual(m.applyRequestReceipt(done, "req-1", { requestId: "req-1", state: "cancel_requested", revision: 5 }).changed, false);
		const replay = m.mergeRequestListing(done, { requests: [row("completed", 5, { resultId: "res-5" })] });
		deepStrictEqual([view(replay.cards.get("req-1")), replay.changed], [["completed", 5, "res-5"], []]);
	} },
	{ name: "t27-a-terminal-state-never-moves-again-even-without-a-revision", run: ({ collaboration: m }) => {
		const done = completedAt5(m);
		const unnumbered = m.applyCollaborationEvent(done, status("running", null));
		deepStrictEqual([unnumbered.change, view(unnumbered.cards.get("req-1"))], [null, ["completed", 5, "res-5"]]);
		deepStrictEqual(view(m.mergeRequestListing(done, { requests: [row("running", null)] }).cards.get("req-1")), ["completed", 5, "res-5"]);
		deepStrictEqual(view(m.applyCollaborationEvent(done, status("failed", 6)).cards.get("req-1")), ["completed", 5, "res-5"]);
		// The same terminal state at a higher revision only records the revision.
		const later = m.applyCollaborationEvent(done, status("completed", 6));
		deepStrictEqual([later.change, view(later.cards.get("req-1"))], ["updated", ["completed", 6, "res-5"]]);
		// A non-terminal card still moves on an unnumbered answer, and keeps its revision.
		const running = m.applyCollaborationEvent(m.applyCollaborationEvent(m.emptyCards(), request()).cards, status("running", 3)).cards;
		deepStrictEqual(view(m.applyCollaborationEvent(running, status("waiting_owner", null)).cards.get("req-1")), ["waiting_owner", 3, null]);
		const cancelled = m.applyCollaborationEvent(running, status("cancelled", null)).cards;
		deepStrictEqual(view(m.applyCollaborationEvent(cancelled, status("running", 9)).cards.get("req-1")), ["cancelled", 3, null]);
		// A card with no state yet takes the first answer, numbered or not.
		const fresh = m.applyCollaborationEvent(m.emptyCards(), request()).cards;
		deepStrictEqual(view(m.applyCollaborationEvent(fresh, status("queued", null)).cards.get("req-1")), ["queued", null, null]);
		deepStrictEqual(view(m.mergeRequestListing(fresh, { requests: [row("queued", 1)] }).cards.get("req-1")), ["queued", 1, null]);
	} },
	{ name: "t27-a-cancel-receipt-moves-only-its-own-request-and-only-forward", run: ({ collaboration: m }) => {
		const running = m.applyCollaborationEvent(m.applyCollaborationEvent(m.emptyCards(), request()).cards, status("running", 3)).cards;
		const moved = m.applyRequestReceipt(running, "req-1", { requestId: "req-1", state: "cancel_requested", revision: 4, children: [] });
		deepStrictEqual([moved.changed, view(moved.cards.get("req-1"))], [true, ["cancel_requested", 4, null]]);
		strictEqual(running.get("req-1")?.state, "running");
		deepStrictEqual(m.cancelOutcome(200, { requestId: "req-2", state: "cancelled", revision: 9 }, "req-1"), { ok: false, state: null, revision: null, line: "취소하지 못했습니다: request_mismatch" });
		deepStrictEqual(m.cancelOutcome(200, { requestId: "req-1", state: "cancel_requested", revision: 4 }, "req-1"), { ok: true, state: "cancel_requested", revision: 4, line: "취소를 요청했습니다. 에이전트가 멈추면 상태가 확정됩니다." });
		strictEqual(m.cancelOutcome(200, { state: "cancelled", revision: 4 }, "req-1").ok, true);
		strictEqual(m.cancelOutcome(200, { requestId: "req-2", state: "cancelled", revision: 4 }).ok, true);
		const done = completedAt5(m);
		const stale = m.applyRequestReceipt(done, "req-1", { requestId: "req-1", state: "cancel_requested", revision: 4 });
		deepStrictEqual([stale.changed, stale.cards, view(stale.cards.get("req-1"))], [false, done, ["completed", 5, "res-5"]]);
		for (const body of [null, "x", 4, [], { requestId: "req-1" }, { requestId: "req-1", state: 7, revision: 6 }]) {
			const none = m.applyRequestReceipt(running, "req-1", body);
			deepStrictEqual([none.changed, none.cards], [false, running], JSON.stringify(body));
		}
		const unknown = m.applyRequestReceipt(running, "req-9", { requestId: "req-9", state: "cancelled", revision: 2 });
		deepStrictEqual([unknown.changed, unknown.cards], [false, running]);
		const unnamed = m.applyRequestReceipt(running, "req-1", { state: "cancelled", revision: 4 });
		deepStrictEqual([unnamed.changed, view(unnamed.cards.get("req-1"))], [true, ["cancelled", 4, null]]);
	} },
	{ name: "t27-every-answer-of-one-request-leaves-every-other-request-as-it-was", run: ({ collaboration: m }) => {
		let cards = m.applyCollaborationEvent(m.emptyCards(), request("req-1", 5)).cards;
		cards = m.applyCollaborationEvent(cards, request("req-2", 6)).cards;
		cards = m.applyCollaborationEvent(cards, status("running", 3, "req-1")).cards;
		cards = m.applyCollaborationEvent(cards, status("completed", 8, "req-2")).cards;
		const two = cards.get("req-2");
		const listed = m.mergeRequestListing(cards, { requests: [row("result_preparing", 4)] });
		strictEqual(listed.cards.get("req-2"), two);
		deepStrictEqual(listed.changed, ["req-1"]);
		const receipt = m.applyRequestReceipt(listed.cards, "req-1", { requestId: "req-1", state: "cancel_requested", revision: 5 });
		strictEqual(receipt.cards.get("req-2"), two);
		const live = m.applyCollaborationEvent(receipt.cards, status("running", 9, "req-2"));
		deepStrictEqual([live.change, view(live.cards.get("req-2")), view(live.cards.get("req-1"))], [null, ["completed", 8, null], ["cancel_requested", 5, null]]);
	} },
	{ name: "t27-a-newer-listing-result-replaces-an-older-result-and-a-missing-one-keeps-it", run: ({ collaboration: m }) => {
		const running = m.applyCollaborationEvent(m.applyCollaborationEvent(m.emptyCards(), request()).cards, status("running", 3)).cards;
		const first = m.mergeRequestListing(running, { requests: [row("running", 4, { resultId: "res-4" })] }).cards;
		deepStrictEqual(view(first.get("req-1")), ["running", 4, "res-4"]);
		deepStrictEqual(view(m.mergeRequestListing(first, { requests: [row("completed", 6, { resultId: "res-6" })] }).cards.get("req-1")), ["completed", 6, "res-6"]);
		deepStrictEqual(view(m.mergeRequestListing(first, { requests: [row("completed", 6, { resultId: null })] }).cards.get("req-1")), ["completed", 6, "res-4"]);
		deepStrictEqual(view(m.mergeRequestListing(first, { requests: [row("running", "6", { resultId: "res-x" })] }).cards.get("req-1")), ["running", 4, "res-4"]);
	} },
	{ name: "t27-answers-that-name-no-request-no-state-or-no-recipient-change-nothing-and-a-revision-only-move-is-a-change", run: ({ collaboration: m }) => {
		const running = m.applyCollaborationEvent(m.applyCollaborationEvent(m.emptyCards(), request()).cards, status("running", 3)).cards;
		for (const event of [{ type: "agent.collaboration.status", seq: 8, data: { state: "completed", revision: 9 } }, { type: "agent.collaboration.status", seq: 8, data: { requestId: "req-1", state: 7, revision: 9 } }]) {
			const none = m.applyCollaborationEvent(running, event);
			deepStrictEqual([none.cards, none.change, none.requestId], [running, null, null], JSON.stringify(event));
		}
		const assigned = m.mergeRequestListing(running, { requests: [row("running", 3, { targetAgent: "agent-b" })] }).cards;
		for (const targetAgent of ["", 7, null]) strictEqual(m.mergeRequestListing(assigned, { requests: [row("running", 3, { targetAgent })] }).cards.get("req-1")?.targetAgent, "agent-b", String(targetAgent));
		const bumped = m.mergeRequestListing(assigned, { requests: [row("running", 4, { targetAgent: "agent-b" })] });
		deepStrictEqual([bumped.changed, view(bumped.cards.get("req-1"))], [["req-1"], ["running", 4, null]]);
	} },
	{ name: "t27-the-listing-names-a-drawn-card-for-any-shown-fact-it-changes-and-an-identical-unnumbered-answer-changes-nothing", run: ({ collaboration: m }) => {
		const stub = m.applyCollaborationEvent(m.emptyCards(), { type: "message.collaboration", seq: 9, data: { requestId: "req-1", direction: "reply", resultId: "res-1", text: "결과" } }).cards;
		const listed = m.mergeRequestListing(stub, { requests: [row("running", 3, { kind: "bogus", text: null, targetAgent: null })] }).cards;
		deepStrictEqual([listed.get("req-1")?.listed, listed.get("req-1")?.kind, listed.get("req-1")?.text], [true, null, null]);
		deepStrictEqual(m.mergeRequestListing(listed, { requests: [row("running", 3, { kind: "task", text: null, targetAgent: null })] }).changed, ["req-1"]);
		deepStrictEqual(m.mergeRequestListing(listed, { requests: [row("running", 3, { kind: "bogus", text: "목록 본문", targetAgent: null })] }).changed, ["req-1"]);
		deepStrictEqual(m.mergeRequestListing(listed, { requests: [row("running", 3, { kind: "bogus", text: null, targetAgent: "agent-b" })] }).changed, ["req-1"]);
		deepStrictEqual(m.mergeRequestListing(listed, { requests: [row("running", 3, { kind: "bogus", text: null, targetAgent: null })] }).changed, []);
		const skipped = m.mergeRequestListing(listed, { requests: [{ requestId: 5, state: "completed", revision: 9 }] });
		deepStrictEqual([skipped.cards.size, skipped.changed, view(skipped.cards.get("req-1"))], [1, [], ["running", 3, "res-1"]]);
		const bare = m.applyCollaborationEvent(m.applyCollaborationEvent(m.emptyCards(), request()).cards, status("queued", null)).cards;
		const replay = m.applyCollaborationEvent(bare, status("queued", null));
		deepStrictEqual([replay.cards, replay.change, replay.requestId], [bare, null, null]);
		const same = m.applyRequestReceipt(bare, "req-1", { requestId: "req-1", state: "queued" });
		deepStrictEqual([same.cards, same.changed], [bare, false]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/collaboration.js", anchor: "function advanceRequestState(" },
	{ file: "web/collaboration.js", anchor: "export function applyRequestReceipt" },
	{ file: "web/collaboration.js", anchor: "case \"agent.collaboration.status\": {", lines: 7 },
	{ file: "web/collaboration.js", anchor: "export function mergeRequestListing" },
	{ file: "web/collaboration.js", anchor: "if (requestId !== null && isText(body.requestId)", lines: 1 },
];

export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "collaboration.js")) ? join(root, "collaboration.js") : join(ROOT, "web/collaboration.js");
	const i18n = await import(join(web, "../i18n.js"));
	i18n.setLanguage("ko");
	return { collaboration: await import(web) as typeof Collaboration };
};
