import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as DecisionsModule from "../../src/decisions.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 77 guard tests: a required question parked by a generation handoff comes back with a new request id and
// must land on the same inbox decision (src/decisions.ts reboundQuestion, src/store.ts rebindQuestion).

export interface Modules { readonly decisions: typeof DecisionsModule; readonly store: typeof StoreModule }

const OWNER = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
const QUESTIONS = [{ header: "DB", question: "Which databases?", options: [{ label: "SQLite" }] }];
/** Bug 516: a question the store accepts an answer for (each question needs an id). */
const ANSWERABLE = [{ id: "db", header: "DB", question: "Which databases?", options: [{ label: "SQLite" }] }];
const ANSWERS = { db: { selected: ["SQLite"] } };

function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-rebind-guard-"));
	const store = new m.store.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", OWNER.sessionPath);
	const service = new m.decisions.DecisionService(store, {
		liveBinding: () => undefined, sendLive: () => false, dispatchWork: async () => {}, dispatchMain: async () => {}, reconcile: async () => {},
	}, () => {}, { onError: () => {} });
	const ask = (requestId: string, over: { toolCallId?: string; questions?: unknown; required?: boolean; method?: "question" | "select"; permission?: boolean; owner?: typeof OWNER; detached?: boolean } = {}) =>
		service.observe(over.owner ?? OWNER, {
			actionId: `conv:main::${requestId}`, sourceRequestId: requestId, method: over.method ?? "question", permission: over.permission ?? false,
			...(over.required === undefined ? {} : { required: over.required }),
			payload: { title: "DB", detail: "", options: [], questions: over.questions ?? QUESTIONS, toolCallId: over.toolCallId ?? "call_q", ...(over.detached ? { waitForAnswer: false } : {}) },
			deadlineAt: null,
		})!;
	const done = () => {
		service.stop();
		store.close();
		rmSync(dir, { recursive: true, force: true });
	};
	return { store, service, ask, done };
}

async function within(m: Modules, fn: (s: ReturnType<typeof setup>) => void | Promise<void>): Promise<void> {
	const s = setup(m);
	try {
		await fn(s);
	} finally {
		s.done();
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-parked-required-question-reissued-with-a-new-request-id-keeps-its-decision", run: (m) => within(m, ({ store, service, ask }) => {
		const first = ask("r1");
		service.release(OWNER);
		const parked = store.getDecision(first.id)!;
		deepStrictEqual([parked.bindingState, parked.reason, parked.status], ["unknown", "owner_disconnected", "needs_review"]);
		const again = ask("r2");
		strictEqual(again.id, first.id);
		deepStrictEqual([again.sourceRequestId, again.legacyActionId, again.bindingState, again.status, again.reason], ["r2", "conv:main::r2", "live", "pending", null]);
		strictEqual(again.revision, parked.revision + 1);
		const stored = store.getDecision(first.id)!;
		deepStrictEqual([stored.sourceRequestId, stored.legacyActionId, stored.bindingState, stored.status, stored.reason, stored.revision], ["r2", "conv:main::r2", "live", "pending", null, again.revision]);
		strictEqual(store["allDecisions"](OWNER.scope).length, 1);
		const rebound = store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.rebound");
		strictEqual(rebound.length, 1);
		deepStrictEqual(rebound[0]!.data, { decisionId: first.id, scope: OWNER.scope, sourceSessionPath: OWNER.sessionPath, oldSourceRequestId: "r1", sourceRequestId: "r2", toolCallId: "call_q" });
		strictEqual(ask("r2").id, first.id);
		strictEqual(store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.rebound").length, 1);
		const current = store.getDecision(first.id)!;
		deepStrictEqual(store.rebindQuestion(first.id, current.revision, { sourceRequestId: "r9", legacyActionId: "conv:main::r9" }), store.getDecision(first.id));
	}) },
	{ name: "a-question-that-still-has-a-live-decision-gets-a-new-decision", run: (m) => within(m, ({ store, ask }) => {
		const live = ask("r1");
		strictEqual(ask("r2").id === live.id, false);
		strictEqual(store.eventsAfter("main", 0, -1).some((event) => event.type === "decision.rebound"), false);
	}) },
	{ name: "a-question-without-a-tool-call-id-is-never-rebound", run: (m) => within(m, ({ store, service, ask }) => {
		const first = ask("r1", { toolCallId: "" });
		service.release(OWNER);
		strictEqual(ask("r2", { toolCallId: "" }).id === first.id, false);
		strictEqual(store.eventsAfter("main", 0, -1).some((event) => event.type === "decision.rebound"), false);
	}) },
	{ name: "a-reissue-that-differs-in-any-key-gets-a-new-decision", run: async (m) => {
		const variants: Parameters<ReturnType<typeof setup>["ask"]>[1][] = [
			{ toolCallId: "call_other" }, { toolCallId: "" }, { questions: [{ header: "X", question: "Other?", options: [] }] },
			{ required: false }, { method: "select" }, { permission: true }, { owner: { ...OWNER, sessionPath: "/sessions/other.jsonl" } },
		];
		for (const variant of variants) {
			await within(m, ({ store, service, ask }) => {
				const first = ask("r1");
				service.release(OWNER);
				const next = ask("r2", variant);
				strictEqual(next.id === first.id, false, JSON.stringify(variant));
				strictEqual(store.eventsAfter("main", 0, -1).some((event) => event.type === "decision.rebound"), false, JSON.stringify(variant));
			});
		}
	} },
	{ name: "two-parked-decisions-for-one-tool-call-are-never-picked-between", run: (m) => within(m, ({ store, service, ask }) => {
		const a = ask("r1");
		const b = ask("r2");
		service.release(OWNER);
		const next = ask("r3");
		ok(next.id !== a.id && next.id !== b.id);
		strictEqual(store.eventsAfter("main", 0, -1).some((event) => event.type === "decision.rebound"), false);
	}) },
	{ name: "bug-127-a-released-detached-question-reissued-keeps-its-decision-only-for-the-same-questions", run: async (m) => {
		await within(m, ({ store, service, ask }) => {
			const first = ask("r1", { detached: true });
			service.release(OWNER);
			deepStrictEqual([store.getDecision(first.id)!.bindingState, store.getDecision(first.id)!.reason], ["closed", "async_wait_closed"]);
			const again = ask("r2", { detached: true });
			strictEqual(again.id, first.id);
			deepStrictEqual([again.sourceRequestId, again.bindingState, again.status], ["r2", "live", "pending"]);
		});
		await within(m, ({ store, service, ask }) => {
			const first = ask("r1", { detached: true });
			service.release(OWNER);
			const other = ask("r2", { detached: true, questions: [{ header: "X", question: "Other?", options: [] }] });
			strictEqual(other.id === first.id, false);
			strictEqual(store.eventsAfter("main", 0, -1).some((event) => event.type === "decision.rebound"), false);
		});
	} },
	{ name: "bug-516-a-reissued-question-takes-the-stored-answer-that-never-left-the-gateway-and-supersedes-no-command", run: (m) => within(m, ({ store, service, ask }) => {
		const first = ask("r1", { questions: ANSWERABLE });
		service.release(OWNER);
		const parked = store.getDecision(first.id)!;
		const stored = service.answer(first.id, { expectedRevision: parked.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { answers: ANSWERS } });
		deepStrictEqual([stored.submissionId !== null, stored.answerRoute, stored.commandId], [true, null, null], "an answer with no route and no command");
		const again = ask("r2", { questions: ANSWERABLE });
		strictEqual(again.id, first.id);
		const rebound = store.getDecision(first.id)!;
		// The stored answer goes to the reissued request once (live); this fixture's engine does not take it, so no receipt yet.
		deepStrictEqual([rebound.sourceRequestId, rebound.bindingState, rebound.status, rebound.reason, rebound.answerRoute, rebound.commandId, rebound.submissionId],
			["r2", "live", "needs_review", "receipt_unknown", "live_response", null, stored.submissionId]);
		strictEqual(store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.rebound").length, 1);
		strictEqual(store["allDecisions"](OWNER.scope).length, 1);
	}) },
	{ name: "bug-516-the-store-rebind-of-a-stored-answer-marks-it-submitted-for-a-live-resend", run: (m) => within(m, ({ store, service, ask }) => {
		const first = ask("r1", { questions: ANSWERABLE });
		service.release(OWNER);
		const parked = store.getDecision(first.id)!;
		const stored = service.answer(first.id, { expectedRevision: parked.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { answers: ANSWERS } });
		const rebound = store.rebindQuestion(first.id, store.getDecision(first.id)!.revision, { sourceRequestId: "r2", legacyActionId: "conv:main::r2" });
		deepStrictEqual([rebound.status, rebound.reason, rebound.answerRoute, rebound.commandId, rebound.bindingState, rebound.submissionId],
			["submitted", "reissue_resend", "live_response", null, "live", stored.submissionId]);
		deepStrictEqual(store.getDecision(first.id), rebound);
	}) },
	{ name: "an-answered-or-otherwise-unknown-decision-is-not-rebound", run: (m) => within(m, ({ store, ask }) => {
		const first = ask("r1");
		store.setDecisionBinding(first.id, first.revision, { state: "unknown", reason: "request_missing" });
		strictEqual(ask("r2").id === first.id, false);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/decisions.ts", anchor: "\tprivate reboundQuestion(" },
	{ file: "src/store.ts", anchor: "\trebindQuestion(id: string" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	decisions: await import(join(src, "decisions.ts")) as Modules["decisions"],
	store: await import(join(src, "store.ts")) as Modules["store"],
});
