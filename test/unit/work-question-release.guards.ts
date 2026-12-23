import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Decisions from "../../src/decisions.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 236 (operator decision 2026-11-05): a newer instruction ends a work's wait on its required
// question; the question stays open and answerable, and the instruction does not make it stale. They take the modules as
// a parameter so the mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
}

const MAIN_PATH = "/sessions/main.jsonl";
const WORK_PATH = "/sessions/work.jsonl";
const answers = { install: { selected: ["Yes"] } };

function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-work-question-release-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN_PATH);
	const { work } = store.createWork({
		ownerConv: "main", title: "blocked work", goal: "ask", cwd: dir, sessionPath: WORK_PATH,
		requestKey: JSON.stringify([MAIN_PATH, crypto.randomUUID()]), sourceSessionPath: MAIN_PATH, payload: { instructions: "ask me" },
	});
	const dispatched: string[] = [];
	const mainDispatches: unknown[] = [];
	const published: unknown[] = [];
	const service = new m.DecisionService(store, {
		liveBinding: (decision) => decision.bindingState === "live" && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: () => true,
		dispatchWork: async (workId) => { dispatched.push(workId); },
		dispatchMain: async (input) => { mainDispatches.push(input); },
		reconcile: async () => {},
	}, (data) => published.push(data));
	const owner = { conv: "main", scope: `work:${work.id}`, sessionPath: WORK_PATH };
	const ask = (deadlineAt: number | null = null) => {
		const requestId = crypto.randomUUID();
		const decision = service.observe(owner, {
			actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "question", permission: false,
			payload: { title: "Install", detail: "", options: [], questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }, { label: "No" }] }] },
			deadlineAt,
		});
		if (!decision) throw new Error("decision_missing");
		return decision;
	};
	const instruct = (text: string) => {
		store.addWorkCommand(work.id, { kind: "instruct", requestKey: JSON.stringify([MAIN_PATH, crypto.randomUUID()]), sourceSessionPath: MAIN_PATH, payload: { instructions: text } });
		service.refresh();
	};
	const close = () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, service, work, owner, dispatched, mainDispatches, published, ask, instruct, close };
}

function withSetup(m: Modules, body: (t: ReturnType<typeof setup>) => void): void {
	const t = setup(m);
	try { body(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a live required work question is released into an open inbox item, once",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.published.length = 0;
			strictEqual(t.service.releaseWorkWait(asked.id), true);
			deepStrictEqual(t.published.map((data) => (data as { decision?: { reason?: unknown } }).decision?.reason), ["instruction_released"],
				"the release is published to the inbox at once");
			const released = t.service.get(asked.id);
			deepStrictEqual({ status: released.status, bindingState: released.bindingState, reason: released.reason, deadlineAt: released.deadlineAt },
				{ status: "pending", bindingState: "closed", reason: "instruction_released", deadlineAt: null });
			deepStrictEqual(released.allowedActions, ["resume", "recheck"]);
			strictEqual(t.service.releaseWorkWait(asked.id), false, "a released question is not released again");
		}),
	},
	{
		name: "a newer instruction leaves a released work question answerable, while it makes an optional one stale",
		run: (m) => withSetup(m, (t) => {
			const required = t.ask();
			const optional = t.ask(Date.now() + 600_000);
			t.service.releaseWorkWait(required.id);
			t.instruct("make the card smaller");
			t.instruct("and one more");
			const open = t.service.get(required.id);
			deepStrictEqual([open.status, open.reason, open.allowedActions], ["pending", "instruction_released", ["resume", "recheck"]]);
			strictEqual(t.store.decisionContextReason(t.store.getDecision(required.id)!), null);
			const stale = t.service.get(optional.id);
			deepStrictEqual([stale.status, stale.reason, stale.allowedActions], ["needs_review", "context_changed", ["recheck"]]);
		}),
	},
	{
		name: "the late answer to a released work question reaches the work as a follow-up command",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.service.releaseWorkWait(asked.id);
			t.instruct("a newer instruction");
			const open = t.service.get(asked.id);
			const submitted = t.service.answer(asked.id, { expectedRevision: open.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { answers } });
			deepStrictEqual([submitted.status, submitted.answerRoute], ["submitted", "follow_up_command"]);
			const command = t.store["listWorkCommands"](t.work.id).at(-1)!;
			const payload = command.payload as Record<string, unknown>;
			deepStrictEqual([command.kind, payload.decision_id, payload.decision_operation, payload.response], ["instruct", asked.id, "answer", { answers }]);
			deepStrictEqual(t.dispatched, [t.work.id]);
			strictEqual(t.mainDispatches.length, 0, "a work answer never goes to main");
		}),
	},
	{
		name: "an optional work question, a main question, an answered question and a stopped service release nothing",
		run: (m) => withSetup(m, (t) => {
			const optional = t.ask(Date.now() + 600_000);
			strictEqual(t.service.releaseWorkWait(optional.id), false);
			strictEqual(t.store.getDecision(optional.id)!.bindingState, "live");
			const main = t.service.observe({ conv: "main", scope: "conv:main", sessionPath: MAIN_PATH }, {
				actionId: "conv:main::m1", sourceRequestId: "m1", method: "question", permission: false,
				payload: { title: "Main", detail: "", options: [], questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }] }] },
				deadlineAt: null,
			})!;
			strictEqual(t.service.releaseWorkWait(main.id), false, "main questions keep their own release rule");
			const answered = t.ask();
			t.service.answer(answered.id, { expectedRevision: answered.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { answers } });
			strictEqual(t.service.releaseWorkWait(answered.id), false);
			strictEqual(t.store.getDecision(answered.id)!.bindingState, "live");
			const reviewed = t.ask();
			t.store.transitionDecision(reviewed.id, reviewed.revision, { status: "needs_review", reason: "receipt_unknown" });
			strictEqual(t.service.releaseWorkWait(reviewed.id), false, "a question under review without a submission is not released");
			strictEqual(t.store.getDecision(reviewed.id)!.bindingState, "live");
			const later = t.ask();
			t.service.stop();
			strictEqual(t.service.releaseWorkWait(later.id), false);
			strictEqual(t.store.getDecision(later.id)!.bindingState, "live");
		}),
	},
	{
		name: "a chat-card answer to a released work question is a resume; a live one stays a native answer",
		run: (m) => withSetup(m, (t) => {
			const released = t.ask();
			t.service.releaseWorkWait(released.id);
			strictEqual(t.service.answerAction({ actionId: released.legacyActionId!, answers }), true);
			deepStrictEqual([t.store.getDecision(released.id)!.submissionMode, t.store.getDecision(released.id)!.answerRoute], ["resume", "follow_up_command"]);
			const main = t.service.observe({ conv: "main", scope: "conv:main", sessionPath: MAIN_PATH }, {
				actionId: "conv:main::m2", sourceRequestId: "m2", method: "question", permission: false,
				payload: { title: "Main", detail: "", options: [], questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }] }] },
				deadlineAt: null,
			})!;
			t.service.releaseMainWait(main.id);
			strictEqual(t.service.answerAction({ actionId: main.legacyActionId!, answers }), true, "a released main question still takes a chat-card resume");
			strictEqual(t.store.getDecision(main.id)!.submissionMode, "resume");
			const live = t.ask();
			strictEqual(t.service.answerAction({ actionId: live.legacyActionId!, answers }), true);
			deepStrictEqual([t.store.getDecision(live.id)!.submissionMode, t.store.getDecision(live.id)!.answerRoute], ["answer", "live_response"]);
		}),
	},
	{
		name: "a work question whose native wait closed for another reason is not resumed by a chat-card answer",
		run: (m) => withSetup(m, (t) => {
			const asked = t.ask();
			t.service.questionResolved(t.owner, { type: "question_resolved", id: asked.sourceRequestId, outcome: "cancelled", answers: {}, comment: "", unanswered: ["install"] });
			const closed = t.store.getDecision(asked.id)!;
			deepStrictEqual([closed.bindingState, closed.reason], ["closed", "engine_wait_closed"]);
			const commandsBefore = t.store["listWorkCommands"](t.work.id).length;
			throws(() => t.service.answerAction({ actionId: closed.legacyActionId!, expectedRevision: closed.revision, submissionId: crypto.randomUUID(), answers }),
				"a chat-card answer to a closed native wait is refused, not resumed");
			const after = t.store.getDecision(asked.id)!;
			deepStrictEqual([after.submissionMode, after.answerRoute], [null, null]);
			strictEqual(t.store["listWorkCommands"](t.work.id).length, commandsBefore);
		}),
	},
];

export const MUTATION_REGIONS = [
	{ file: "src/store.ts", anchor: "export function releasedWorkQuestion(" },
	// Bug 599: bug 591 (e2ccad82) added the git guard card check to this line.
	{ file: "src/store.ts", anchor: "if (blockedQuestion(decision) || releasedWorkQuestion(decision) || gitGuardCard(decision)) return null;", lines: 1 },
	{ file: "src/store.ts", anchor: "export const RESUMABLE_CLOSED:", lines: 1 },
	{ file: "src/decisions.ts", anchor: "\treleaseWorkWait(" },
	{ file: "src/decisions.ts", anchor: "const released = (decision.bindingState === \"closed\" && decision.reason === \"main_released\") || releasedWorkQuestion(decision);", lines: 1 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService };
};
