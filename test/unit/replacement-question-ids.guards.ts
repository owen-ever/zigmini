import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type * as StoreModule from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { owner, setup, type Modules as BlockedModules } from "./blocked-main-question.guards.ts";
import { join } from "node:path";

// Mutation guard tests for bug 85: a replacement question that main reported without question ids could not be
// answered (every client selection and the server's completeness check are keyed by id). They take the modules as a
// parameter so the mutation run can execute them against a mutated copy of src/.

export interface Modules extends BlockedModules {
	readonly withQuestionIds: typeof StoreModule.withQuestionIds;
}

const ids = (payload: Record<string, unknown>) => (payload.questions as Record<string, unknown>[]).map((q) => q.id);

/** main asks, the user rechecks it, and main reports `replacement` for it (src/store.ts replaceDecisionFromReport). */
function replaced(t: ReturnType<typeof setup>, questions: unknown[]) {
	const asked = t.ask(Date.now() + 600_000);
	const submissionId = crypto.randomUUID();
	t.service.answer(asked.id, { expectedRevision: t.service.get(asked.id).revision, submissionId, mode: "recheck" });
	return t.store.replaceDecisionFromReport({
		scope: owner.scope, sourceSessionPath: owner.sessionPath, reportId: crypto.randomUUID(), submissionId,
		details: { replaces_decision_id: asked.id, submission_id: submissionId,
			replacement: { method: "question", required: true, payload: { title: "Two questions", questions } } },
	});
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "missing, empty and repeated question ids get the first free q<n> by position; given unique ids stay",
		run: (m) => {
			deepStrictEqual(ids(m.withQuestionIds({ questions: [{ question: "A" }, { question: "B" }] })), ["q1", "q2"]);
			deepStrictEqual(ids(m.withQuestionIds({ questions: [{ id: "q2", question: "A" }, { question: "B" }, { id: "", question: "C" }] })), ["q2", "q3", "q4"]);
			deepStrictEqual(ids(m.withQuestionIds({ questions: [{ id: "same" }, { id: "same" }, { id: 7 }] })), ["same", "q2", "q3"]);
			deepStrictEqual(ids(m.withQuestionIds({ questions: [{ id: "a" }, { id: "b" }] })), ["a", "b"]);
			const untouched = { title: "No questions" };
			strictEqual(m.withQuestionIds(untouched), untouched);
			deepStrictEqual(m.withQuestionIds({ title: "T", questions: [{ question: "A", options: [{ label: "Y" }] }] }),
				{ title: "T", questions: [{ question: "A", options: [{ label: "Y" }], id: "q1" }] });
		},
	},
	{
		name: "an id-less replacement question is stored and published with ids, and a resume answer to it is accepted after chat",
		run: (m) => {
			const t = setup(m);
			try {
				const replacement = replaced(t, [
					{ header: "상업 사용", question: "상업 사용?", options: [{ label: "예" }, { label: "아니오" }] },
					{ header: "OMO 폴더", question: "폴더?", options: [{ label: "유지" }, { label: "이동" }] },
				]);
				deepStrictEqual(ids(replacement.payload as Record<string, unknown>), ["q1", "q2"]);
				const published = t.store.eventsAfter("main", 0, -1).filter((event) => event.type === "action.request").at(-1)!.data as Record<string, unknown>;
				deepStrictEqual(ids(published), ["q1", "q2"]);
				t.chat("질문과 무관한 채팅");
				const card = t.service.get(replacement.id);
				deepStrictEqual(card.allowedActions, ["resume", "recheck"]);
				const answers = { q1: { selected: ["예"] }, q2: { selected: ["이동"] } };
				const before = t.mainInputs.length;
				const answered = t.service.answer(replacement.id, { expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { answers } });
				strictEqual(answered.status, "submitted");
				deepStrictEqual(answered.answer, { answers });
				strictEqual(t.mainInputs.length, before + 1);
			} finally {
				t.close();
			}
		},
	},
];

export const MUTATION_REGIONS = [
	{ file: "src/store.ts", anchor: "export function withQuestionIds(" },
	{ file: "src/store.ts", anchor: "const nextPayload = next.method === \"question\" ? replacementQuestionPayload(next.payload) : next.payload;", lines: 1 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService, blockedMainQuestion: store.blockedMainQuestion,
		withQuestionIds: store.withQuestionIds };
};
