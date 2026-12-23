import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Decisions from "../../src/decisions.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Decision, StoredEvent } from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 45 (a required WORK question blocks the work's turn like bug 43's main question) and
// bug 46 (a question re-observed live leaves the review that only the unknown binding caused). They take the modules as a
// parameter so the mutation run can execute them against a mutated copy of src/; node:assert keeps a killed mutant local.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
	readonly blockedQuestion: typeof StoreModule.blockedQuestion;
	readonly blockedMainQuestion: typeof StoreModule.blockedMainQuestion;
}

const main = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };
const answers = { install: { selected: ["Yes"] } };
const OPTIONAL = () => Date.now() + 600_000;

function match(actual: unknown, expected: Record<string, unknown>): void {
	const record = actual as Record<string, unknown>;
	for (const [key, value] of Object.entries(expected)) deepStrictEqual(record[key], value, `${key}`);
}

function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-question-deadlock-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", main.sessionPath);
	const native = { pending: true };
	const sent: Decision[] = [];
	const mainInputs: StoredEvent[] = [];
	const dispatched: string[] = [];
	const service = new m.DecisionService(store, {
		liveBinding: (decision) => native.pending && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: (decision) => { sent.push(decision); return native.pending; },
		dispatchWork: async (workId) => { dispatched.push(workId); },
		dispatchMain: async (input) => { mainInputs.push(input); },
		reconcile: async () => {},
	}, () => {});
	const newWork = () => store.createWork({ ownerConv: "main", title: "Ask", goal: "Ask the user", cwd: "/work",
		sessionPath: `/sessions/${crypto.randomUUID()}.jsonl`, requestKey: crypto.randomUUID(),
		sourceSessionPath: main.sessionPath, payload: { instructions: "Ask" } });
	const { work } = newWork();
	const workOwner = { conv: "main", scope: `work:${work.id}`, sessionPath: work.sessionPath };
	const observation = (owner: typeof main, deadlineAt: number | null): Decisions.DecisionObservation => {
		const requestId = crypto.randomUUID();
		return {
			actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "question", permission: false,
			payload: { title: "Install", detail: "", options: [], questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }, { label: "No" }] }] },
			deadlineAt,
		};
	};
	const ask = (owner: typeof main = workOwner, deadlineAt: number | null = null) => {
		const asked = observation(owner, deadlineAt);
		const decision = service.observe(owner, asked);
		if (!decision) throw new Error("decision_missing");
		return { ...asked, id: decision.id };
	};
	const instruct = (text: string) => {
		store.addWorkCommand(work.id, { kind: "instruct", requestKey: crypto.randomUUID(), sourceSessionPath: main.sessionPath, payload: { instructions: text } });
		service.refresh();
	};
	const chat = (text: string) => { store.acceptMainUser("main", { text, src: { channel: "web", adapter: "unit" }, trust: "owner" }); service.refresh(); };
	const request = (decision: Decision, body: Record<string, unknown>) =>
		service.answer(decision.id, { expectedRevision: decision.revision, submissionId: crypto.randomUUID(), ...body });
	const unbind = (id: string) => {
		const decision = store.getDecision(id)!;
		store.setDecisionBinding(id, decision.revision, { state: "unknown", reason: "owner_disconnected" });
	};
	const commands = () => store["listWorkCommands"](work.id).length;
	const resolved = (requestId: string): OmoEvent =>
		({ type: "question_resolved", id: requestId, outcome: "answered", answers, comment: "", unanswered: [] });
	const completedWork = () => {
		const { work: done, command } = newWork();
		store.recordWorkUpdate(done.id, { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: command.seq, summary: "Done", details: {} }, "cursor");
		strictEqual(store.getWork(done.id)!.status, "completed");
		return done;
	};
	const operations = () => store.eventsAfter("main", 0, -1).filter((event) => event.type === "decision.operation")
		.map((event) => event.data as { request: { mode: string }; commandId: unknown; mainInputSeq: unknown })
		.map((op) => [op.request.mode, op.commandId === null ? null : "command", op.mainInputSeq === null ? null : "input"]);
	const close = () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, service, native, sent, mainInputs, dispatched, work, workOwner, ask, instruct, chat, request, unbind,
		commands, resolved, completedWork, operations, close };
}

function withSetup(m: Modules, body: (t: ReturnType<typeof setup>) => void): void {
	const t = setup(m);
	try { body(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a live required question without an idle deadline blocks its owner, main or work",
		run: (m) => {
			const base = { workId: "w", method: "question", permission: false, bindingState: "live", deadlineAt: null } as const;
			const mainBase = { ...base, workId: null } as const;
			strictEqual(m.blockedQuestion(base), true);
			strictEqual(m.blockedQuestion(mainBase), true);
			strictEqual(m.blockedQuestion({ ...base, method: "select" }), false);
			strictEqual(m.blockedQuestion({ ...base, permission: true }), false);
			strictEqual(m.blockedQuestion({ ...base, bindingState: "unknown" }), false);
			strictEqual(m.blockedQuestion({ ...base, bindingState: "expired" }), false);
			strictEqual(m.blockedQuestion({ ...base, deadlineAt: 1 }), false);
			strictEqual(m.blockedMainQuestion(mainBase), true);
			strictEqual(m.blockedMainQuestion(base), false);
		},
	},
	{
		name: "a blocked work question stays answerable after a newer instruction and its answer goes to the pending request",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.instruct("make the card smaller");
			strictEqual(t.store.decisionContextReason(t.store.getDecision(asked.id)!), null);
			match(t.service.get(asked.id), { status: "pending", bindingState: "live", reason: null, allowedActions: ["answer"] });
			const before = t.commands();
			match(t.request(t.service.get(asked.id), { mode: "answer", response: { answers } }), { status: "submitted", answerRoute: "live_response" });
			deepStrictEqual(t.sent.map((decision) => decision.answer), [{ answers }]);
			t.service.questionResolved(t.workOwner, t.resolved(asked.sourceRequestId));
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "question_receipt" });
			deepStrictEqual([t.commands(), t.dispatched, t.mainInputs], [before, [], []]);
		}),
	},
	{
		// Bug 615: the context check exempts a released work question next to a blocked one; neither becomes stale.
		name: "a released work question stays answerable after a newer instruction, like a blocked one",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.service.releaseWorkWait(asked.id);
			t.instruct("make the card smaller");
			strictEqual(t.store.decisionContextReason(t.store.getDecision(asked.id)!), null);
			match(t.service.get(asked.id), { status: "pending", reason: "instruction_released" });
		}),
	},
	{
		name: "owner and ended-work checks still win over the blocked work question exemption",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.instruct("a newer instruction");
			const decision = t.store.getDecision(asked.id)!;
			strictEqual(t.store.decisionContextReason(decision), null);
			strictEqual(t.store.decisionContextReason({ ...decision, workId: t.completedWork().id }), "work_completed");
			strictEqual(t.store.decisionContextReason({ ...decision, workId: crypto.randomUUID() }), "owner_unknown");
			strictEqual(t.store.decisionContextReason({ ...decision, sourceSessionPath: "/sessions/other.jsonl" }), "owner_unknown");
			strictEqual(t.store.decisionContextReason({ ...decision, sourceCommandSeq: null }), "owner_unknown");
			strictEqual(t.store.decisionContextReason({ ...decision, deadlineAt: OPTIONAL() }), "context_changed");
			strictEqual(t.store.decisionContextReason({ ...decision, bindingState: "unknown" }), "context_changed");
		}),
	},
	{
		name: "a recheck of a blocked work question rebinds it in the gateway with no work command",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.instruct("queued behind the question");
			t.unbind(asked.id);
			const stale = t.service.get(asked.id);
			deepStrictEqual(stale.allowedActions, ["recheck"]);
			const before = t.commands();
			const body = { expectedRevision: stale.revision, submissionId: crypto.randomUUID(), mode: "recheck" };
			const rechecked = t.service.answer(asked.id, body);
			match(rechecked, { status: "pending", reason: null, bindingState: "live", allowedActions: ["answer"], revision: stale.revision + 1 });
			strictEqual(t.service.answer(asked.id, body).revision, rechecked.revision);
			throws(() => t.service.answer(asked.id, { ...body, expectedRevision: rechecked.revision }), /submission_conflict/);
			match(t.request(t.service.get(asked.id), { mode: "recheck" }), { status: "pending", bindingState: "live", revision: rechecked.revision + 1 });
			deepStrictEqual([t.commands(), t.dispatched, t.mainInputs, t.sent], [before, [], [], []]);
			deepStrictEqual(t.operations(), [["recheck", null, null], ["recheck", null, null]]);
		}),
	},
	{
		name: "a recheck of a blocked work question resends a committed answer once, without a work command",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.native.pending = false;
			const submitted = t.request(t.store.getDecision(asked.id)!, { mode: "answer", response: { answers } });
			match(submitted, { status: "needs_review", reason: "binding_unknown", allowedActions: ["recheck"] });
			t.native.pending = true;
			const before = t.commands();
			match(t.request(submitted, { mode: "recheck" }), { status: "submitted", reason: "recheck_resend", answerRoute: "live_response", bindingState: "live" });
			deepStrictEqual(t.sent.map((decision) => decision.answer), [{ answers }]);
			t.service.questionResolved(t.workOwner, t.resolved(asked.sourceRequestId));
			match(t.store.getDecision(asked.id), { status: "delivered", reason: "question_receipt" });
			deepStrictEqual([t.commands(), t.dispatched, t.operations()], [before, [], [["answer", null, null], ["recheck", null, null]]]);
		}),
	},
	{
		name: "a recheck of a question in an ended work keeps its decision conflict",
		run: (m) => withSetup(m, (t) => {
			const done = t.completedWork();
			const created = t.store.createDecision({ ownerConv: "main", scope: `work:${done.id}`, workId: done.id, sourceSessionPath: done.sessionPath,
				sourceRequestId: crypto.randomUUID(), sourceCommandSeq: done.latestCommandSeq, method: "question", permission: false,
				payload: { title: "Install", options: [] }, bindingState: "unknown", deadlineAt: null });
			const current = t.service.get(created.id);
			throws(() => t.request(current, { mode: "recheck" }), /decision_conflict/);
			match(t.store.getDecision(created.id), { status: current.status, bindingState: "unknown", revision: current.revision });
			deepStrictEqual([t.dispatched, t.sent, t.operations()], [[], [], []]);
		}),
	},
	{
		name: "an optional work question still needs a recheck after an instruction, routed as a work command",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(t.workOwner, OPTIONAL());
			deepStrictEqual(t.service.get(asked.id).allowedActions, ["answer"]);
			t.instruct("a newer instruction");
			const changed = t.service.get(asked.id);
			match(changed, { status: "needs_review", reason: "context_changed", allowedActions: ["recheck"] });
			const before = t.commands();
			match(t.request(changed, { mode: "recheck" }), { status: "submitted", reason: "recheck_requested" });
			const created = t.store["listWorkCommands"](t.work.id).slice(before);
			deepStrictEqual(created.map((command) => [command.kind, (command.payload as Record<string, unknown>).decision_operation]), [["instruct", "recheck"]]);
			deepStrictEqual([t.dispatched, t.sent, t.mainInputs], [[t.work.id], [], []]);
		}),
	},
	{
		name: "a blocked work question whose native wait is gone is rechecked through a work command",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.unbind(asked.id);
			t.native.pending = false;
			const before = t.commands();
			match(t.request(t.service.get(asked.id), { mode: "recheck" }), { status: "submitted", reason: "recheck_requested" });
			strictEqual(t.commands(), before + 1);
			deepStrictEqual(t.dispatched, [t.work.id]);
		}),
	},
	{
		name: "a question seen live again after an unknown binding is pending again, main or work",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask(main);
			t.native.pending = false;
			t.service.release(main);
			match(t.service.get(asked.id), { status: "needs_review", bindingState: "unknown", allowedActions: ["recheck"] });
			t.chat("a message while the binding is unknown");
			t.native.pending = true;
			t.service.observe(main, asked);
			match(t.service.get(asked.id), { status: "pending", reason: null, bindingState: "live", allowedActions: ["answer"] });
			const work = t.ask();
			t.instruct("queued behind the question");
			t.service.release(t.workOwner);
			match(t.service.get(work.id), { status: "needs_review", bindingState: "unknown" });
			t.service.observe(t.workOwner, work);
			match(t.service.get(work.id), { status: "pending", reason: null, bindingState: "live", allowedActions: ["answer"] });
			deepStrictEqual([t.mainInputs, t.dispatched], [[], []]);
		}),
	},
	{
		name: "a live binding keeps the review of a committed answer or a changed context, and only a live binding ends it",
		run: (m) => withSetup(m, (t) => {
			const answered = t.ask(main);
			t.native.pending = false;
			match(t.request(t.store.getDecision(answered.id)!, { mode: "answer", response: { answers } }), { status: "needs_review", reason: "binding_unknown" });
			t.service.release(main);
			t.native.pending = true;
			t.service.observe(main, answered);
			match(t.service.get(answered.id), { status: "needs_review", bindingState: "live", allowedActions: ["recheck"] });
			const optional = t.ask(main, OPTIONAL());
			t.chat("a newer instruction");
			t.service.release(main);
			t.service.observe(main, optional);
			// Bug 93: chat does not change a main question's context, so the live binding ends the review.
			match(t.service.get(optional.id), { status: "pending", reason: null, bindingState: "live", allowedActions: ["answer"] });
			const held = t.ask(main);
			t.unbind(held.id);
			const unknown = t.store.getDecision(held.id)!;
			match(t.store.setDecisionBinding(held.id, unknown.revision, { state: "unknown", reason: "request_missing" }), { status: "needs_review" });
			match(t.store.setDecisionBinding(held.id, unknown.revision + 1, { state: "expired", reason: "timeout" }), { status: "needs_review", bindingState: "expired" });
			const inFlight = t.ask(main);
			const submitted = t.request(t.store.getDecision(inFlight.id)!, { mode: "answer", response: { answers } });
			match(submitted, { status: "submitted", bindingState: "live" });
			match(t.store.setDecisionBinding(inFlight.id, submitted.revision, { state: "live", reason: "pending_observed", deadlineAt: OPTIONAL() }), { status: "submitted" });
			const waiting = t.ask(main);
			const pending = t.store.getDecision(waiting.id)!;
			match(t.store.setDecisionBinding(waiting.id, pending.revision, { state: "live", reason: "pending_observed", deadlineAt: OPTIONAL() }), { status: "pending", reason: "pending_observed" });
		}),
	},
];

export const MUTATION_REGIONS = [
	{ file: "src/store.ts", anchor: "export function blockedQuestion(" },
	{ file: "src/store.ts", anchor: "return decision.workId === null && blockedQuestion(decision);", lines: 1 },
	{ file: "src/store.ts", anchor: "if (!work) return \"owner_unknown\";", lines: 4 },
	{ file: "src/store.ts", anchor: "!blockedQuestion({ ...decision, bindingState: \"live\" })) {", lines: 1 },
	{ file: "src/store.ts", anchor: "status: binding.state === \"unknown\" ? \"needs_review\" as const : d.status", lines: 4 },
	{ file: "src/decisions.ts", anchor: "const local = request.mode === \"recheck\"", lines: 2 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService, blockedQuestion: store.blockedQuestion, blockedMainQuestion: store.blockedMainQuestion };
};
