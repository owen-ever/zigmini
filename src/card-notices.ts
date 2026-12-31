import type { OmoCheckNotifications } from "./omo-check-notifications.ts";
import type { WaitingCard } from "./question-notifications.ts";
import { artifactReviewDecision, securityDecision } from "./security-allow.ts";
import { findingSummary, labelledFindings, ruleKind, type SecurityFinding } from "./security-check.ts";
import { guardCardFacts } from "./security/git-guard.ts";
import { CARD_NOTICE, CARD_NOTICE_TITLE, SCHEDULE_PROPOSAL_FIELDS, say, TOOL_NAMES } from "./server-text.ts";
import { heldGuard, markedGuardCard, type Decision, type Store } from "./store.ts";

/**
 * Bug 975: the phone alerts of the inbox. Every inbox card is a stored decision, and `Store.awaitingDecisions` alone says which of
 * them wait for the user. The kind of a card never decides whether it rings, so a new kind rings without a change here; its kind
 * only chooses the words. The lock screen may show them: they name the card and never quote its details, the found text of a
 * security check, or a command.
 */
export interface CardNoticeSources {
	readonly store: Store;
	/** What the security check found in a message or answer it holds. Only the message guard knows it. */
	readonly held: (holdId: string) => readonly SecurityFinding[];
	/** The cards of the scheduled engine check, which wait for the morning. */
	readonly night: Pick<OmoCheckNotifications, "visible" | "due">;
}

interface Words { readonly title: string; readonly text: string }
type Fields = Readonly<Record<string, unknown>>;

const fields = (value: unknown): Fields => Object(value) as Fields;
const words = (value: unknown): string => typeof value === "string" ? value.trim() : "";
/** The heading of a card. A dialog's further lines hold its details. */
const heading = (value: unknown): string => words(value).split("\n")[0]!.trim() || say(CARD_NOTICE.title);
const found = (findings: readonly SecurityFinding[]): string =>
	findings.length > 0 ? say(CARD_NOTICE.found, { summary: findingSummary(findings) }) : say(CARD_NOTICE.unchecked);

export function waitingCards({ store, held, night }: CardNoticeSources): WaitingCard[] {
	const waiting = store.awaitingDecisions().filter(({ id }) => night.visible({ type: "action.request", data: { decisionId: id } }));
	const known = new Set(waiting.map(({ id }) => id));
	return [...waiting, ...night.due().filter(({ id }) => !known.has(id))].map((decision) => {
		const guard = heldGuard(decision);
		return {
			// The app finds a card by its chat action id or by the decision's id; a source request id can hold the path of a session file.
			key: decision.id, conv: decision.ownerConv, actionId: decision.legacyActionId ?? decision.id,
			...cardWords(decision, store, held), ...(guard ? { guard: { card: guard.card, replaces: guard.replaces } } : {}),
		};
	});
}

function cardWords(decision: Decision, store: Store, held: CardNoticeSources["held"]): Words {
	const payload = fields(decision.payload);
	const agent = () => store.getConversation(decision.ownerConv)?.title ?? "";
	// The question of a broken work carries the watcher's evidence, so only its title goes out.
	if (decision.method === "question" && payload.kind !== "work_broken") return questionWords(payload);
	if (decision.permission) return { title: heading(payload.title), text: say(CARD_NOTICE.permission) };
	if (markedGuardCard(decision)) return { title: heading(payload.title), text: guardText(words(payload.detail)) };
	if (artifactReviewDecision(decision)) {
		const findings = store.artifactSecurityHold(decision.id)?.summary?.findings ?? [];
		return { title: say(CARD_NOTICE_TITLE.file_review), text: found(labelledFindings(new Map(findings.map(({ kind, count }) => [kind, count])))) };
	}
	if (securityDecision(decision)) {
		const answer = store.securityHold(decision.id)?.state.source === "answer";
		return { title: say(answer ? CARD_NOTICE_TITLE.held_answer : CARD_NOTICE_TITLE.held_message), text: `${found(held(decision.id))}\n${say(CARD_NOTICE.not_sent)}` };
	}
	switch (payload.purpose) {
		case "agent_tool_grant":
		case "agent_tool_action": {
			const name = words(fields(payload.toolKey).originalName), known = TOOL_NAMES[name];
			return { title: say(payload.edit === undefined ? CARD_NOTICE_TITLE.tool : CARD_NOTICE_TITLE.wider_tool),
				text: say(CARD_NOTICE.agent_tool, { agent: agent(), tool: known ? say(known) : name }) };
		}
		case "agent_tool_migration":
			return { title: say(CARD_NOTICE_TITLE.known_tools), text: say(CARD_NOTICE.agent, { agent: agent() }) };
		case "collaboration_attachment_transfer":
			return { title: say(CARD_NOTICE_TITLE.file_transfer), text: say(CARD_NOTICE.answer) };
		case "scheduled_run_proposal": {
			const proposal = store.scheduledRunProposal(decision.id)?.proposal;
			const name = proposal?.fields?.name ?? (proposal?.scheduleId ? store.getScheduledRun(proposal.scheduleId)?.name : undefined);
			return { title: heading(payload.title), text: name ? say(SCHEDULE_PROPOSAL_FIELDS.name, { value: name }) : say(CARD_NOTICE.answer) };
		}
		default:
			return { title: heading(payload.title), text: say(CARD_NOTICE.answer) };
	}
}

function questionWords(payload: Fields): Words {
	const title = words(payload.title) || say(CARD_NOTICE.title);
	const lines = (Array.isArray(payload.questions) ? payload.questions : []).map(fields).flatMap(({ header, question }) =>
		words(question) ? [`${words(header) ? `${words(header)}: ` : ""}${words(question)}`] : []);
	return { title, text: lines.join("\n") || words(payload.detail) || title };
}

function guardText(detail: string): string {
	const facts = guardCardFacts(detail);
	if (!facts) return say(CARD_NOTICE.answer);
	const counts = new Map<string, number>();
	for (const [rule, count] of facts.rules) {
		const { kind } = ruleKind(rule);
		counts.set(kind, (counts.get(kind) ?? 0) + count);
	}
	return `${say(CARD_NOTICE.repository, { repository: facts.repository })}\n${found(labelledFindings(counts))}`;
}
