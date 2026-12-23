import type { Decision } from "./store.ts";

/**
 * Bug 368: a work asks its required questions itself (gateway rule 1) and also lists them in its report. Main read the
 * report and asked the same decision again, so the inbox held two cards for one decision. Before main's question opens a
 * card, the gateway checks the open questions of the works this conversation owns:
 * - the same question text: not posted; main gets the existing decision id.
 * - other open work questions: not posted the first time; main gets their list. Asking again with exactly the same
 *   questions posts it (main read the list and judged it a different decision).
 */

interface QuestionLike {
	readonly question?: unknown;
	readonly header?: unknown;
}

export const MAX_LISTED = 5;
const MAX_TEXT = 200;

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clip(text: string): string {
	return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
}

/** Compares question texts only: whitespace and letter case do not make a different decision. */
export function questionKey(questions: unknown): string {
	if (!Array.isArray(questions)) return "";
	return questions.map((q: QuestionLike) => (typeof q?.question === "string" ? q.question : ""))
		.map((text) => text.replace(/\s+/g, " ").trim().toLowerCase()).join("\n");
}

/** Unanswered or answered-but-not-yet-delivered questions of the works one conversation owns. */
export function openWorkQuestions(decisions: readonly Decision[], conv: string): Decision[] {
	return decisions.filter((d) => d.ownerConv === conv && d.workId !== null && d.method === "question" && !d.permission &&
		d.status !== "closed" && d.status !== "delivered");
}

export interface WorkQuestionSummary {
	readonly decision_id: string;
	readonly work_id: string;
	readonly status: string;
	readonly questions: string[];
}

/** A question card lists its question texts; an extension dialog card (select, confirm, input, editor) its title. */
export function summarizeQuestion(decision: Decision): WorkQuestionSummary {
	const payload = record(decision.payload) ? decision.payload : null;
	const questions = Array.isArray(payload?.questions) ? payload.questions
		: decision.method !== "question" && typeof payload?.title === "string" ? [{ question: payload.title }] : [];
	return {
		decision_id: decision.id, work_id: decision.workId ?? "", status: decision.status,
		questions: questions.slice(0, MAX_LISTED).map((q: QuestionLike) => clip(typeof q?.question === "string" ? q.question : String(q?.header ?? ""))),
	};
}

/**
 * Bug 368: the questions field of zgw_work_get. Main sees each question the work asked, whether it is still open, and
 * the user's answer, newest first and size-capped so a long work does not grow the tool result without limit.
 * Bug 428: extension dialog cards (Init-deep, git guard, ...) are listed too, with their method and reason, and a card
 * that holds back the work's completion (`blocking`, the store's required unresolved ids) is always listed first.
 */
export function workQuestions(decisions: readonly Decision[], blocking: ReadonlySet<string> = new Set()):
	Array<WorkQuestionSummary & { method: string; reason: string | null; blocks_completion: boolean; answer: string | null }> {
	return decisions.filter((d) => !d.permission)
		.sort((a, b) => Number(blocking.has(b.id)) - Number(blocking.has(a.id)) || b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_LISTED)
		.map((d) => ({ ...summarizeQuestion(d), method: d.method, reason: d.reason, blocks_completion: blocking.has(d.id),
			answer: d.answer === null || d.answer === undefined ? null : clip(JSON.stringify(d.answer)) }));
}

export type MainQuestionVerdict =
	| { readonly kind: "post" }
	| { readonly kind: "duplicate"; readonly comment: string }
	| { readonly kind: "work_questions_open"; readonly comment: string };

export function duplicateComment(existing: Decision): string {
	return "ZGW_QUESTION_DUPLICATE This note is from the gateway, not the user's answer. Not posted: work " +
		`${existing.workId} already asks the same question in decision ${existing.id}. Do not ask it again. The user answers ` +
		"that card and the answer goes to the work; read the work's report or zgw_work_get (its questions field) and continue " +
		`from there. Existing question: ${JSON.stringify(summarizeQuestion(existing))}`;
}

export function workQuestionsComment(open: readonly Decision[]): string {
	const listed = open.slice(0, MAX_LISTED).map(summarizeQuestion);
	return "ZGW_WORK_QUESTION_OPEN This note is from the gateway, not the user's answer. Not posted: works of this conversation " +
		`already have ${open.length} open question(s) in the user's inbox: ${JSON.stringify(listed)}. If one of them asks the same ` +
		"decision, do not ask it; its answer goes to that work. If your question is a different decision, call " +
		"ask_user_question again with exactly the same questions and the gateway posts it.";
}

/**
 * Pure decision for one main question. `acknowledged` holds the keys main was already shown the list for; a key is
 * consumed by the repeat that posts it.
 */
export function judgeMainQuestion(open: readonly Decision[], conv: string, questions: unknown, acknowledged: Set<string>): MainQuestionVerdict {
	if (open.length === 0) return { kind: "post" };
	const key = questionKey(questions);
	const same = open.find((d) => record(d.payload) && questionKey(d.payload.questions) === key);
	if (same) return { kind: "duplicate", comment: duplicateComment(same) };
	const ack = `${conv}\n${key}`;
	if (acknowledged.delete(ack)) return { kind: "post" };
	acknowledged.add(ack);
	return { kind: "work_questions_open", comment: workQuestionsComment(open) };
}
