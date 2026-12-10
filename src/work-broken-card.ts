import { say, type Text } from "./server-text.ts";
import type { Decision, WorkItem } from "./store.ts";
import type { Verdict } from "./work-watch.ts";

/**
 * Bug 597: the gateway's own inbox card about a work its watcher judged broken. Before it, the board let the operator
 * clear a broken card with one click, and the only follow-up was a watcher alert asking main to ask the operator; main
 * could judge that alert wrong and never ask (work 4b3f7d63, 2026-12-09). Now a broken card stays on the board, and the
 * gateway itself asks the operator what to do. The answer goes to main as a ZGW_DECISION_COMMAND through the existing
 * resume route of a closed (report_only) conversation card, and main acts on it.
 *
 * The card belongs to main's conversation, not to the work: a work card would route the answer to the work and would
 * turn the work's verdict into 입력 대기 (waiting_input), which hides the broken state the card asks about. It has no
 * source session either, so a main session rotation never makes it stale. Its source request id names the work, the
 * command it asks about and its number for that command: `watch:broken:<work>:<seq>:<n>`.
 */
export const WORK_BROKEN_SOURCE = "watch:broken:";

/** The watcher closed the card: the work showed life again (activity, a report, or a newer command) and is not broken now. */
export const WORK_BROKEN_RECOVERED = "work_broken_recovered";
/** The watcher closed the card: the work got a newer command (main acted on it), so the card no longer asks about the current one. */
export const WORK_BROKEN_REPLACED = "work_broken_replaced";

export const WORK_BROKEN_CLOSED: Readonly<Record<string, Text>> = {
	[WORK_BROKEN_RECOVERED]: { en: "Closed: the work is active again and is no longer broken", ko: "작업이 다시 움직여 고장 상태를 벗어나서 닫았습니다" },
	[WORK_BROKEN_REPLACED]: { en: "Closed: the work got a newer command", ko: "작업이 새 명령을 받아서 닫았습니다" },
};

export interface BrokenCardRef {
	readonly workId: string;
	readonly commandSeq: number;
	readonly number: number;
}

/** The work, command and number a broken-work card asks about; null for any other decision. */
export function brokenCardRef(decision: Pick<Decision, "workId" | "sourceSessionPath" | "sourceRequestId">): BrokenCardRef | null {
	if (decision.workId !== null || decision.sourceSessionPath !== null || !decision.sourceRequestId.startsWith(WORK_BROKEN_SOURCE)) return null;
	const match = /^([^:]+):(\d+):(\d+)$/.exec(decision.sourceRequestId.slice(WORK_BROKEN_SOURCE.length));
	if (!match) return null;
	return { workId: match[1]!, commandSeq: Number(match[2]), number: Number(match[3]) };
}

/** A card the operator has not answered yet; the watcher closes only these. */
export function unansweredCard(decision: Pick<Decision, "status" | "submissionId">): boolean {
	return decision.submissionId === null && (decision.status === "pending" || decision.status === "needs_review");
}

export function brokenCardSource(workId: string, commandSeq: number, number: number): string {
	return `${WORK_BROKEN_SOURCE}${workId}:${commandSeq}:${number}`;
}

/** The ZGW_DECISION_COMMAND instructions main gets with the operator's answer to a broken-work card. */
export const WORK_BROKEN_ANSWER_INSTRUCTIONS =
	"The operator answered the gateway's card about a work its watcher judged broken (question.workId, question.commandSeq). " +
	"Act on this answer now and do not ask the operator again. If the selected option is question.choices.cancel, cancel that work with " +
	"zgw_work_cancel. If it is question.choices.instruct, or no option was selected but text was written, send the operator's text " +
	"(the answer's text, else the comment) unchanged to that work as a new instruction with zgw_work_send; if that text is empty, ask the " +
	"operator for it. If it is question.choices.wait, take no action on the work. Then tell the operator in one short line what you did.";

const TITLE: Text = { en: "Broken work: {title}", ko: "고장 작업 조치: {title}" };
const HEADER: Text = { en: "Broken work", ko: "작업 고장" };
const QUESTION: Text = {
	en: "The gateway's work watcher judged the work \"{title}\" ({id}) broken.\n" +
		"- Reason: {note}\n- Broken since: {since}\n- Evidence: {evidence}\n\n" +
		"The gateway does not restart or cancel a broken work by itself, and a broken card cannot be cleared from the board. " +
		"Choose one action. Main gets your answer and does it.",
	ko: "게이트웨이 작업 감시자가 작업 「{title}」({id})을 고장으로 판정했습니다.\n" +
		"- 이유: {note}\n- 고장으로 본 시각: {since}\n- 근거: {evidence}\n\n" +
		"게이트웨이는 고장 난 작업을 스스로 다시 시작하거나 취소하지 않습니다. 고장 상태의 작업 카드는 작업 현황에서 지울 수 없습니다. " +
		"조치를 하나 고르세요. 답은 main에게 가고, main이 그대로 처리합니다.",
};
const CANCEL: Text = { en: "Cancel", ko: "취소" };
const CANCEL_DESCRIPTION: Text = {
	en: "Main sends a cancel to this work. When the work stops, its card shows Cancelled, and then you can clear it.",
	ko: "main이 이 작업에 취소 명령을 보냅니다. 작업이 멈추면 카드가 '취소'로 바뀌고, 그때 지울 수 있습니다.",
};
const INSTRUCT: Text = { en: "Send a new instruction", ko: "새 지시 보내기" };
const INSTRUCT_DESCRIPTION: Text = {
	en: "Write the instruction in the text box. Main sends your text to this work as a new instruction.",
	ko: "입력칸에 지시를 쓰세요. main이 그 글을 이 작업에 새 지시로 보냅니다.",
};
const WAIT: Text = { en: "Keep waiting", ko: "계속 기다리기" };
const WAIT_DESCRIPTION: Text = {
	en: "Choose this when the verdict looks wrong. Nothing is done, and this breakage is not asked again. If the work is active again and then breaks again, a new card asks.",
	ko: "판정이 틀렸다고 볼 때 고르세요. 아무 조치도 하지 않고, 이 고장은 다시 묻지 않습니다. 작업이 다시 움직인 뒤 또 고장 나면 새 카드로 묻습니다.",
};

function localTime(ms: number): string {
	const at = new Date(ms);
	const two = (value: number) => String(value).padStart(2, "0");
	return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

function evidenceLine(evidence: Verdict["evidence"]): string {
	const parts = Object.entries(evidence ?? {}).map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
	const line = parts.join(", ").replace(/\s+/g, " ").trim() || "-";
	return line.length > 300 ? `${line.slice(0, 299)}…` : line;
}

/** The card's question payload; the choice labels are stored with it so main reads which answer means what. */
export function brokenCardPayload(work: Pick<WorkItem, "id" | "title">, commandSeq: number, verdict: Verdict): Record<string, unknown> {
	const choices = { cancel: say(CANCEL), instruct: say(INSTRUCT), wait: say(WAIT) };
	return {
		kind: "work_broken", workId: work.id, commandSeq, reason: verdict.reason, since: new Date(verdict.since).toISOString(), choices,
		title: say(TITLE, { title: work.title }),
		questions: [{
			id: "action", header: say(HEADER), multiSelect: false,
			question: say(QUESTION, { title: work.title, id: work.id.slice(0, 8), note: verdict.note ?? verdict.reason,
				since: localTime(verdict.since), evidence: evidenceLine(verdict.evidence) }),
			options: [
				{ label: choices.cancel, description: say(CANCEL_DESCRIPTION) },
				{ label: choices.instruct, description: say(INSTRUCT_DESCRIPTION) },
				{ label: choices.wait, description: say(WAIT_DESCRIPTION) },
			],
		}],
	};
}
