import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as GuardModule from "../../src/main-question-guard.ts";
import type { Decision } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 368 mutation guards. They take the module as a parameter so the mutation run can execute them against a mutated
// copy of src/. node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof GuardModule;

let n = 0;
export function decision(over: Partial<Decision> & { text?: string } = {}): Decision {
	const { text = "Install?", ...rest } = over;
	n += 1;
	return {
		id: `d${n}`, revision: 1, ownerConv: "main", scope: "work:w1", workId: "w1", sourceSessionPath: null, sourceRequestId: `r${n}`,
		sourceCommandSeq: null, legacyActionId: null, method: "question", permission: false, required: true,
		payload: { questions: [{ id: "q", header: "H", question: text }] }, bindingState: "live", deadlineAt: null, status: "pending",
		submissionId: null, submissionRevision: null, submissionMode: null, answer: null, commandId: null, answerRoute: null,
		supersededBy: null, reason: null, createdAt: `2026-11-19T00:00:${String(n % 60).padStart(2, "0")}.000Z`, updatedAt: "", ...rest,
	};
}

const qs = (text: string) => [{ id: "x", header: "X", question: text }];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "no-open-work-question-posts", run: (m) => {
		deepStrictEqual(m.judgeMainQuestion([], "main", qs("Install?"), new Set()), { kind: "post" });
	} },
	{ name: "same-text-ignoring-space-and-case-is-a-duplicate", run: (m) => {
		const work = decision({ text: "Install now?" });
		const verdict = m.judgeMainQuestion([work], "main", qs("  install   NOW? "), new Set());
		if (verdict.kind !== "duplicate") throw new Error(`expected duplicate, got ${verdict.kind}`);
		ok(verdict.comment.startsWith("ZGW_QUESTION_DUPLICATE ") && verdict.comment.includes(work.id));
	} },
	{ name: "different-question-lists-once-then-posts-then-lists-again", run: (m) => {
		const work = decision({ text: "Install?" });
		const seen = new Set<string>();
		const first = m.judgeMainQuestion([work], "main", qs("Deploy?"), seen);
		if (first.kind !== "work_questions_open") throw new Error(`expected list, got ${first.kind}`);
		ok(first.comment.startsWith("ZGW_WORK_QUESTION_OPEN ") && first.comment.includes(work.id));
		strictEqual(m.judgeMainQuestion([work], "main", qs("Deploy?"), seen).kind, "post");
		strictEqual(m.judgeMainQuestion([work], "main", qs("Deploy?"), seen).kind, "work_questions_open");
		strictEqual(m.judgeMainQuestion([work], "other", qs("Deploy?"), seen).kind, "work_questions_open");
	} },
	{ name: "open-work-questions-keep-only-unresolved-work-questions-of-the-conversation", run: (m) => {
		const keep = [decision(), decision({ status: "submitted" })];
		const drop = [decision({ ownerConv: "other" }), decision({ workId: null, scope: "conv:main" }), decision({ permission: true }),
			decision({ method: "select" }), decision({ status: "closed" }), decision({ status: "delivered" })];
		deepStrictEqual(m.openWorkQuestions([...drop, ...keep], "main").map((d) => d.id), keep.map((d) => d.id));
	} },
	{ name: "question-key-uses-every-question-text-in-order", run: (m) => {
		strictEqual(m.questionKey("nope"), "");
		strictEqual(m.questionKey([{ question: " A  b " }, { header: "only" }, { question: "C" }]), "a b\n\nc");
	} },
	{ name: "work-questions-newest-five-with-clipped-answer", run: (m) => {
		const list = Array.from({ length: 7 }, (_, i) => decision({ createdAt: `2026-11-19T00:00:0${i}.000Z`, text: `Q${i}` }));
		const answered = decision({ createdAt: "2026-11-19T00:01:00.000Z", status: "delivered", answer: { comment: "y".repeat(400) } });
		const permission = decision({ createdAt: "2026-11-19T00:02:00.000Z", permission: true });
		const got = m.workQuestions([...list, answered, permission]);
		deepStrictEqual(got.map((q) => q.decision_id), [answered.id, list[6]!.id, list[5]!.id, list[4]!.id, list[3]!.id]);
		strictEqual(got[0]!.answer!.length, 200);
		ok(got[0]!.answer!.endsWith("…"));
		strictEqual(got[1]!.answer, null);
		deepStrictEqual(got[1]!.questions, ["Q6"]);
		strictEqual(got[0]!.status, "delivered");
	} },
	{ name: "bug-428-a-dialog-card-is-listed-by-its-title-method-and-reason", run: (m) => {
		const dialog = decision({ method: "select", payload: { title: "Init-deep", options: ["Run now"] }, status: "needs_review", reason: "receipt_unknown" });
		const [got] = m.workQuestions([dialog]);
		deepStrictEqual([got!.questions, got!.method, got!.reason, got!.blocks_completion], [["Init-deep"], "select", "receipt_unknown", false]);
		deepStrictEqual(m.summarizeQuestion(decision({ payload: { title: "Untitled question" } })).questions, []);
		deepStrictEqual(m.summarizeQuestion(decision({ method: "confirm", payload: { title: 7 } })).questions, []);
	} },
	{ name: "bug-428-cards-that-block-completion-come-first-and-are-marked", run: (m) => {
		const old = decision({ method: "select", createdAt: "2026-11-19T00:00:00.000Z", payload: { title: "Old" } });
		const newer = Array.from({ length: 6 }, (_, i) => decision({ createdAt: `2026-11-19T00:01:0${i}.000Z` }));
		const got = m.workQuestions([old, ...newer], new Set([old.id]));
		deepStrictEqual(got.map((q) => q.decision_id), [old.id, newer[5]!.id, newer[4]!.id, newer[3]!.id, newer[2]!.id]);
		deepStrictEqual(got.map((q) => q.blocks_completion), [true, false, false, false, false]);
		deepStrictEqual(m.workQuestions([old, ...newer]).map((q) => q.decision_id)[0], newer[5]!.id);
	} },
	{ name: "summary-clips-at-two-hundred-and-lists-five-questions", run: (m) => {
		const many = Array.from({ length: 6 }, (_, i) => ({ question: i === 0 ? "z".repeat(200) : i === 1 ? "z".repeat(201) : `q${i}` }));
		const s = m.summarizeQuestion(decision({ payload: { questions: many } }));
		strictEqual(s.questions.length, 5);
		strictEqual(s.questions[0], "z".repeat(200));
		strictEqual(s.questions[1], `${"z".repeat(199)}…`);
		strictEqual(s.work_id, "w1");
	} },
	{ name: "summary-of-a-malformed-payload-has-no-questions", run: (m) => {
		deepStrictEqual(m.summarizeQuestion(decision({ payload: { questions: "abc" } })).questions, []);
		deepStrictEqual(m.summarizeQuestion(decision({ payload: null })).questions, []);
	} },
	{ name: "work-question-list-is-capped-at-five", run: (m) => {
		const open = Array.from({ length: 7 }, () => decision());
		const comment = m.workQuestionsComment(open);
		ok(comment.includes("7 open question"));
		strictEqual(comment.split("\"decision_id\"").length - 1, 5);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/main-question-guard.ts", anchor: "const MAX_LISTED", lines: 2 },
	{ file: "src/main-question-guard.ts", anchor: "function clip" },
	{ file: "src/main-question-guard.ts", anchor: "export function questionKey" },
	{ file: "src/main-question-guard.ts", anchor: "export function openWorkQuestions" },
	{ file: "src/main-question-guard.ts", anchor: "export function summarizeQuestion" },
	{ file: "src/main-question-guard.ts", anchor: "export function workQuestions" },
	{ file: "src/main-question-guard.ts", anchor: "export function judgeMainQuestion" },
];

export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "main-question-guard.ts")) as Modules;
