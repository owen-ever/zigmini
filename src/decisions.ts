import { isDeepStrictEqual } from "node:util";
import { decisionContext } from "./decision-context.ts";
import { SecurityCheckError, type MessageGuard } from "./security-check.ts";
import { artifactReviewDecision, securityDecision, SecurityRuntimeError, type ArtifactSecurityHold } from "./security-allow.ts";
import { collaborationStageDecision } from "./agent/collaboration-types.ts";
import { AgentToolPermissionError, parseToolGrantAnswer, type OwnerPrincipal } from "./agent/tool-permissions.ts";
import type { OmoEvent } from "./omo/client.ts";
import { say, type Text } from "./server-text.ts";
import { brokenCardRef, WORK_BROKEN_CLOSED } from "./work-broken-card.ts";
import type { ActionAnswerData, ArtifactReviewInfo, DecisionAnswerRequest, DecisionInfo, DecisionsPageData, DecisionUpdatedData } from "./protocol.ts";
import { blockedMainQuestion, blockedQuestion, DecisionStoreError, gitGuardCard, heldGuard, INSTRUCTION_RELEASED, markedGuardCard, releasedMainCard, releasedWorkQuestion, REPLACEMENT_REJECTED, RESUMABLE_CLOSED, Store, type Decision, type DecisionMethod, type DecisionSubmission, type HeldGuard, type StoredEvent } from "./store.ts";

export interface DecisionOwner {
	readonly conv: string;
	readonly scope: string;
	readonly sessionPath: string;
}

export interface DecisionObservation {
	readonly actionId: string;
	readonly sourceRequestId: string;
	readonly method: Exclude<DecisionMethod, "unknown">;
	readonly permission: boolean;
	readonly required?: boolean;
	readonly payload: Record<string, unknown>;
	readonly deadlineAt: number | null;
}

export interface DecisionPorts {
	/** A positive current-owner/pending-request observation, not the database live flag. */
	liveBinding(decision: Decision): DecisionSubmission["liveBinding"];
	/** Sends only the answer already committed on this decision. Never claims receipt. */
	sendLive(decision: Decision): boolean;
	dispatchWork(workId: string): Promise<void>;
	dispatchMain(input: StoredEvent): Promise<void>;
	/** Wakes the shared collaboration dispatcher of a conversation whose request continuation now holds an owner answer. */
	dispatchCollaboration?(conv: string): Promise<void>;
	/** Reads existing owning-session evidence. Must not replay an uncertain command. */
	reconcile(decision: Decision): Promise<void>;
}

export interface DecisionServiceOptions {
	readonly receiptTimeoutMs?: number;
	readonly onHistory?: (event: StoredEvent) => void;
	readonly onError?: (error: unknown) => void;
	/** Improvement 165: the security check of answer text (value, comment, free text of each question). */
	readonly guard?: Pick<MessageGuard, "holdOrPass">;
}

function answerTexts(request: DecisionAnswerRequest): string[] {
	if (!("response" in request)) return [];
	const response = request.response as { value?: unknown; comment?: unknown; answers?: Record<string, { text?: unknown }> };
	const texts = [response.value, response.comment, ...Object.values(response.answers ?? {}).map((answer) => answer.text)];
	return texts.filter((text): text is string => typeof text === "string");
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function unresolved(decision: Decision): boolean {
	return decision.status !== "closed" && decision.status !== "delivered";
}

/**
 * Bug 127: an unanswered ask_user_question with waitForAnswer false. Its tool call already returned, so its owner never
 * waits on it; when its native wait ends (a generation drain, an owner release) the answer still reaches the owner as a
 * follow-up command.
 */
function detachedQuestion(decision: Decision): boolean {
	return decision.method === "question" && !decision.permission && decision.submissionId === null &&
		record(decision.payload) && decision.payload.waitForAnswer === false;
}

/** Chat card footer for an item the user deleted from the inbox (web markResolved, Android resolvedLabel). */
export const DISMISSED_REASONS: Readonly<Record<string, Text>> = {
	user_cancelled: { en: "Deleted from the inbox, so the question was cancelled", ko: "확인함에서 삭제해 질문을 취소했습니다" },
	user_dismissed: { en: "Deleted from the inbox", ko: "확인함에서 삭제했습니다" },
};

/** Bug 845: chat card footer of a question its asker closed after a recheck, with the asker's words. */
export const NO_LONGER_NEEDED: Text = { en: "Closed: the asker no longer needs an answer ({why})", ko: "질문한 쪽이 더 필요 없다고 알려 닫았습니다({why})" };

/** Bug 419: chat card footer of a git guard card closed because the same session's git later went through there. */
export const GIT_GUARD_CLEARED: Text = { en: "Closed: the work ran git again and the security check passed", ko: "작업이 git을 다시 실행해 보안검사를 통과해서 닫았습니다" };

/** Bug 591: chat card footer of a git guard card closed because its git command ended without an answer. */
export const GIT_GUARD_EXPIRED: Text = {
	en: "Closed: no answer came in time, so the git command stayed blocked. Run it again to get a new card",
	ko: "제한 시간 안에 답이 없어 git 명령은 막힌 채 끝났습니다. 다시 실행하면 새 카드가 뜹니다",
};

/** Bug 812: chat card footer of a git guard card closed because its guard stopped waiting: after a Stop, or when its session or engine ended. */
export const GIT_GUARD_ENDED: Text = {
	en: "Closed before an answer came: the task was stopped, or its session was replaced or restarted. The git command stayed blocked. Run it again to get a new card",
	ko: "답이 오기 전에 작업이 중단됐거나 세션이 바뀌거나 다시 시작돼 닫았습니다. git 명령은 막힌 채로 남았습니다. 다시 실행하면 새 카드가 뜹니다",
};

/** Bug 812: chat card footer of a git guard card whose answer the engine refused or never took. */
export const GIT_GUARD_UNSENT: Text = {
	en: "Closed: your answer did not arrive, because the git check no longer waited for it. The git command stayed blocked. Run it again to get a new card",
	ko: "답이 전달되지 않아 닫았습니다. git 검사가 더는 답을 기다리지 않았습니다. git 명령은 막힌 채로 남았습니다. 다시 실행하면 새 카드가 뜹니다",
};

/** Improvement 822: chat card footer of main's git guard card when main ran git again with changed files. */
export const GIT_GUARD_REPLACED: Text = {
	en: "Closed: git was run again with changed files, and a new card asks about them",
	ko: "파일이 바뀐 뒤 git을 다시 실행해서 닫았습니다. 바뀐 내용은 새 카드가 묻습니다",
};

/** Bug 704: chat card footer of a permission card whose session moved to another engine; the tool call it asked for never ran. */
export const PERMISSION_WITHDRAWN: Text = {
	en: "Closed: the gateway was updated before an answer came, and the tool did not run. If the work still needs it, it asks again in a new card",
	ko: "답이 오기 전에 게이트웨이가 업데이트되어 닫았습니다. 도구는 실행되지 않았습니다. 작업에 아직 필요하면 새 카드로 다시 묻습니다",
};

/** Bug 419: the cards a `zgw.git_guard_cleared` record names (tool call and card title); anything else names none. */
export function guardClearedCards(value: unknown): { toolCallId: string; title: string }[] {
	if (!record(value) || !Array.isArray(value.cards)) return [];
	return value.cards.flatMap((card) => record(card) && typeof card.toolCallId === "string" && typeof card.title === "string"
		? [{ toolCallId: card.toolCallId, title: card.title }] : []);
}

export function parseDecisionDismiss(value: unknown): number {
	if (!record(value) || Object.keys(value).some((key) => key !== "expectedRevision") ||
		typeof value.expectedRevision !== "number" || !Number.isSafeInteger(value.expectedRevision) || value.expectedRevision < 1) {
		throw new DecisionStoreError("invalid_decision_answer");
	}
	return value.expectedRevision;
}

/** Validate the discriminant before method-specific validation in Store's transaction. */
export function parseDecisionAnswer(value: unknown): DecisionAnswerRequest {
	if (!record(value) || !Number.isSafeInteger(value.expectedRevision) ||
		typeof value.expectedRevision !== "number" || value.expectedRevision < 1 ||
		typeof value.submissionId !== "string" ||
		!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.submissionId)) {
		throw new DecisionStoreError("invalid_decision_answer");
	}
	const common = { expectedRevision: value.expectedRevision, submissionId: value.submissionId };
	if (value.mode === "recheck" || value.mode === "request_permission") {
		if (Object.keys(value).some((key) => !["expectedRevision", "submissionId", "mode"].includes(key))) {
			throw new DecisionStoreError("invalid_decision_answer");
		}
		return { ...common, mode: value.mode };
	}
	if ((value.mode !== "answer" && value.mode !== "resume") || !record(value.response) ||
		Object.keys(value).some((key) => !["expectedRevision", "submissionId", "mode", "response"].includes(key))) {
		throw new DecisionStoreError("invalid_decision_answer");
	}
	const response = value.response;
	if (response.cancelled === true) {
		if (value.mode !== "answer" || Object.keys(response).length !== 1) throw new DecisionStoreError("invalid_decision_answer");
		return { ...common, mode: "answer", response: { cancelled: true } };
	}
	if (typeof response.value === "string" && Object.keys(response).length === 1) {
		return { ...common, mode: value.mode, response: { value: response.value } };
	}
	if (typeof response.confirmed === "boolean" && Object.keys(response).length === 1) {
		return { ...common, mode: value.mode, response: { confirmed: response.confirmed } };
	}
	if (record(response.answers) &&
		Object.keys(response).every((key) => key === "answers" || key === "comment") &&
		(response.comment === undefined || typeof response.comment === "string")) {
		const answers: Record<string, { selected: string[]; text?: string }> = {};
		for (const [id, answer] of Object.entries(response.answers)) {
			if (!record(answer) || !Array.isArray(answer.selected) ||
				!answer.selected.every((item): item is string => typeof item === "string") ||
				Object.keys(answer).some((key) => key !== "selected" && key !== "text") ||
				(answer.text !== undefined && typeof answer.text !== "string")) {
				throw new DecisionStoreError("invalid_decision_answer");
			}
			answers[id] = { selected: [...answer.selected], ...(typeof answer.text === "string" ? { text: answer.text } : {}) };
		}
		return {
			...common, mode: value.mode,
			response: { answers, ...(typeof response.comment === "string" ? { comment: response.comment } : {}) },
		};
	}
	throw new DecisionStoreError("invalid_decision_answer");
}

/**
 * Shared HTTP/legacy-card service. Store owns claims and replacements; Hub is
 * the only main-input writer. Timers are receipt/deadline bounds, not a scheduler.
 */
export class DecisionService {
	/** Every decision seen since the start, by id. */
	private readonly known = new Map<string, Decision>();
	/** When the newest change the last refresh saw was made. */
	private changedAt = "";
	private readonly alarms = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
	private stopped = false;
	private refreshing = false;
	private readonly receiptMs: number;
	private toolPrincipal: ((req: Request) => OwnerPrincipal | Response) | null = null;

	constructor(
		private readonly store: Store,
		private readonly ports: DecisionPorts,
		private readonly publish: (data: DecisionUpdatedData) => void,
		private readonly options: DecisionServiceOptions = {},
	) {
		this.receiptMs = options.receiptTimeoutMs ?? 30_000;
		this.changedAt = store.decisionsChangedAt() ?? "";
		for (const decision of this.current()) this.known.set(decision.id, decision);
		this.refresh();
	}

	/** The open decisions and the recently changed ones. A minute of overlap covers a clock that was set back; `known` drops the repeats. */
	private current(): Decision[] {
		const from = this.changedAt === "" ? "" : new Date(Date.parse(this.changedAt) - 60_000).toISOString();
		return this.store.openAndChangedDecisions(from);
	}

	private error(error: unknown): void {
		if (this.options.onError) this.options.onError(error);
		else console.error("decision routing:", error);
	}

	private required(id: string): Decision {
		const decision = this.store.getDecision(id);
		if (!decision) throw new DecisionStoreError("decision_not_found");
		return decision;
	}

	/** The caller helper (main.ts) that verifies the owner of a tool purpose answer. */
	useToolPrincipal(resolver: (req: Request) => OwnerPrincipal | Response): void {
		this.toolPrincipal = resolver;
	}

	/**
	 * Tool purpose answers (294 C3): only the structured toolGrant or cancelled body with a verified owner. A plain
	 * confirm, value or free text answer stays pending with tool_grant_response_required; no grant or execution is made.
	 */
	private answerToolGrant(id: string, input: unknown, principal: OwnerPrincipal | null): DecisionInfo {
		const request = parseToolGrantAnswer(input);
		if (!request) {
			parseDecisionAnswer(input);
			throw new DecisionStoreError("tool_grant_response_required", this.required(id));
		}
		if (!principal) throw new DecisionStoreError("tool_grant_principal_required", this.required(id));
		let answered: ReturnType<Store["answerAgentToolDecision"]>;
		try {
			answered = this.store.answerAgentToolDecision(id, request, principal);
		} finally {
			this.refresh();
		}
		// Only a freshly committed allow carries an execution (deny/cancel have none); a replayed submission never runs again.
		const invocationId = answered.fresh ? answered.result?.invocationId ?? null : null;
		if (invocationId) {
			try { this.toolGranted?.(invocationId); }
			catch (error) { this.error(error); }
		}
		if (answered.fresh) {
			try { this.toolAnswered?.(id); }
			catch (error) { this.error(error); }
		}
		return this.info(this.required(id));
	}

	/**
	 * Improvement 477 todo 8: a schedule proposal card takes the ordinary confirm answer the web and the app already send, but
	 * only with a verified owner; without one the card stays open (schedule_principal_required) and nothing is applied.
	 */
	private answerScheduleProposal(id: string, input: unknown, principal: OwnerPrincipal | null): DecisionInfo {
		const request = parseDecisionAnswer(input);
		const confirmed = request.mode === "answer" && "confirmed" in request.response ? request.response.confirmed : undefined;
		if (typeof confirmed !== "boolean") throw new DecisionStoreError("invalid_decision_answer", this.required(id));
		if (!principal) throw new DecisionStoreError("schedule_principal_required", this.required(id));
		let answered: ReturnType<Store["answerScheduledRunProposal"]>;
		try {
			answered = this.store.answerScheduledRunProposal(id, { expectedRevision: request.expectedRevision, submissionId: request.submissionId,
				confirmed }, principal, Date.now());
		} finally {
			this.refresh();
		}
		if (answered.changed) {
			try { this.scheduleChanged?.(); }
			catch (error) { this.error(error); }
		}
		return this.info(this.required(id));
	}

	private scheduleChanged: (() => void) | undefined;

	/** Called once after an approved schedule proposal changed the schedules; main.ts tells the web to reload them. */
	useScheduleChanged(listener: () => void): void {
		this.scheduleChanged = listener;
	}

	private toolGranted: ((invocationId: string) => void) | undefined;

	/** 294 item 5: called once after an owner allow commits; main.ts starts the delivery of that execution. */
	useToolGranted(listener: (invocationId: string) => void): void {
		this.toolGranted = listener;
	}

	private toolAnswered: ((decisionId: string) => void) | undefined;

	/** Q-07: called once after any owner answer of a tool card commits (allow, deny or cancel); Hub continues a collaboration card. */
	useToolAnswered(listener: (decisionId: string) => void): void {
		this.toolAnswered = listener;
	}

	private changedIn: ((scope: string) => void) | undefined;

	/** Bug 1024: called with the scope of every new or changed decision, whatever changed it; the Hub tells a work's session what it waits for. */
	onChangedIn(listener: (scope: string) => void): void {
		this.changedIn = listener;
	}

	/**
	 * Bug 1024: the required questions of a work that take the user's answer now, so the work has to wait for it: the engine waits on them, or an
	 * instruction ended that wait. One that expired, is under review or got lost takes none: the work goes on and can ask again. The work never
	 * waits for one with waitForAnswer false.
	 */
	waitingQuestions(scope: string): number {
		return this.store.openDecisions(scope).filter((decision) => decision.method === "question" && !decision.permission && decision.required &&
			decision.status === "pending" && decision.submissionId === null && (decision.bindingState === "live" || releasedWorkQuestion(decision)) && !detachedQuestion(decision)).length;
	}

	info(decision: Decision): DecisionInfo {
		if (collaborationStageDecision(decision)) return { ...decision, work: null, allowedActions: [] };
		if (this.store.toolPermissions.isToolPurpose(decision.id) || this.store.isScheduledRunProposal(decision.id)) {
			return { ...decision, work: null, allowedActions: decision.status === "pending" && decision.submissionId === null ? ["answer"] : [] };
		}
		if (securityDecision(decision)) {
			// A held artifact read is answered through the owner hold route; the generic answer stays refused (security_endpoint_required).
			const hold = artifactReviewDecision(decision) ? this.store.artifactSecurityHold(decision.id) : null;
			if (hold) return { ...decision, work: null, allowedActions: hold.state === "pending" ? ["answer"] : [], artifactReview: this.artifactReview(hold) };
			const security = this.store.securityHold(decision.id)?.state;
			return { ...decision, work: null, allowedActions: [], ...(security ? { security } : {}) };
		}
		const work = decision.workId === null ? null : this.store.getWork(decision.workId);
		let allowedActions: DecisionInfo["allowedActions"] = [];
		if (unresolved(decision) && !["completed", "failed", "cancelled"].includes(work?.status ?? "") &&
			decision.status !== "submitted") {
			const context = this.store.decisionContextReason(decision);
			if (brokenCardRef(decision) || heldGuard(decision)) {
				// Bug 597, improvement 822: the gateway keeps this card, so no session can recheck or replace it; only the operator's answer goes.
				allowedActions = context || decision.submissionId !== null ? [] : ["resume"];
			} else if (context || decision.submissionId !== null || decision.bindingState === "unknown") {
				allowedActions = ["recheck"];
			} else if (decision.bindingState === "live") {
				allowedActions = ["answer"];
			} else if (decision.permission) {
				allowedActions = ["request_permission", "recheck"];
			} else if (decision.bindingState === "expired" ||
				(decision.bindingState === "closed" && RESUMABLE_CLOSED.has(decision.reason ?? ""))) {
				allowedActions = ["resume", "recheck"];
			} else {
				allowedActions = ["recheck"];
			}
		}
		return {
			...decision,
			work: work ? { id: work.id, title: work.title, status: work.status, statusReason: work.statusReason } : null,
			allowedActions,
		};
	}

	/** The owner's view of a held artifact read: the hold state, the reading agent, the file, the part asked for and the finding summary. */
	private artifactReview(hold: ArtifactSecurityHold): ArtifactReviewInfo {
		const artifact = this.store.agentArtifact(hold.resourceRef.artifactId);
		return { holdId: hold.id, revision: hold.revision, state: hold.state, resumeState: hold.continuation.state,
			agentId: this.store.getConversation(hold.readScope.granteeConv)?.agentId ?? null,
			requestId: hold.resourceRef.requestId, artifactId: hold.resourceRef.artifactId, fileName: artifact?.originalName || hold.resourceRef.artifactId,
			view: hold.representation.view, range: { start: hold.representation.range.start, end: hold.representation.range.end }, summary: hold.summary ?? null };
	}

	list(options: { limit?: number; cursor?: string } = {}): DecisionsPageData {
		this.refresh();
		const page = this.store.listDecisions(options);
		return { ...page, decisions: page.decisions.map((decision) => this.info(decision)) };
	}

	get(id: string): DecisionInfo {
		this.refresh();
		return this.info(this.required(id));
	}

	answer(id: string, input: unknown, checked = false): DecisionInfo {
		const original = this.store.getDecision(id);
		if (original && securityDecision(original)) throw new DecisionStoreError("security_endpoint_required");
		if (original && this.store.toolPermissions.isToolPurpose(id)) return this.answerToolGrant(id, input, null);
		if (original && this.store.isScheduledRunProposal(id)) return this.answerScheduleProposal(id, input, null);
		const request = parseDecisionAnswer(input);
		if (!checked) {
			const owner = this.store.getDecision(id)?.ownerConv ?? "main";
			const snapshot = structuredClone(request);
			this.options.guard?.holdOrPass(owner, "answer", answerTexts(request), async (receipt) => {
				receipt({ kind: "answer", decisionId: id, submissionId: snapshot.submissionId });
				this.answer(id, snapshot, true);
			}, { key: JSON.stringify(["answer", id, request.submissionId]), snapshot,
				originalDecisionId: id, submissionId: request.submissionId });
		}
		this.refresh();
		const before = this.required(id);
		const binding = this.ports.liveBinding(before);
		// The owner's turn (main's or a work's) is blocked on this pending request: a recheck queued there would wait behind it
		// forever. An ended work keeps its decision_conflict.
		const local = request.mode === "recheck" && binding !== undefined && (before.bindingState === "live" || before.bindingState === "unknown") &&
			blockedQuestion({ ...before, bindingState: "live" }) && !this.store.decisionContextReason(before)?.startsWith("work_");
		let claim;
		try {
			claim = local ? this.store.recheckBlockedQuestion(id, request, binding) : this.store.claimDecision(id, request, binding);
		} finally {
			this.refresh();
		}
		if (!claim.fresh) return this.info(this.required(id));
		const decision = claim.decision;
		const operation = claim.operation;
		if ((request.mode === "answer" || request.mode === "resume" || decision.reason === "recheck_resend") && decision.answerRoute === "live_response") {
			try {
				if (!this.ports.sendLive(decision)) this.review(id, "receipt_unknown");
			} catch (error) {
				this.error(checked ? new SecurityRuntimeError("dispatch_unknown") : error);
				this.review(id, "receipt_unknown");
			}
		} else if (operation?.data.mainInputSeq !== null && operation?.data.mainInputSeq !== undefined) {
			const inputEvent = this.store.getEvent(operation.data.mainInputSeq);
			if (!inputEvent) throw new Error("decision_main_intent_missing");
			this.dispatch(id, () => this.ports.dispatchMain(inputEvent), checked);
		} else if (operation?.data.commandId && decision.workId) {
			this.dispatch(id, () => this.ports.dispatchWork(decision.workId!), checked);
		} else if (operation?.data.commandId?.startsWith("collaboration:") && operation.data.commandId !== "collaboration:ended") {
			const wake = this.ports.dispatchCollaboration;
			// The answer also unblocks queued input elsewhere in the same request tree; those conversations get no other wake.
			const convs = new Set([decision.ownerConv, ...this.store.agentDecisionDependents(id)]);
			if (wake) this.dispatch(id, () => Promise.all([...convs].map(conv => wake(conv))).then(() => undefined), checked);
		}
		this.refresh();
		return this.info(this.required(id));
	}

	/**
	 * Deletes an item from the inbox (see Store.dismissDecision). A live wait gets the same native cancel as the card's
	 * 취소 button; a later answer to the closed decision is rejected as a conflict.
	 */
	dismiss(id: string, input: unknown): DecisionInfo {
		if (securityDecision(this.required(id))) throw new DecisionStoreError("security_endpoint_required");
		const expectedRevision = parseDecisionDismiss(input);
		this.refresh();
		let dismissal;
		try {
			dismissal = this.store.dismissDecision(id, expectedRevision, this.ports.liveBinding(this.required(id)));
		} finally {
			this.refresh();
		}
		const { decision, mainInputSeq, commandId } = dismissal;
		const failed = (error: unknown) => this.error(error);
		if (decision.answerRoute === "live_response") {
			try {
				// A native wait that ended before the send has no one left to cancel; only an open wait that refused is an error.
				if (!this.ports.sendLive(decision) && this.ports.liveBinding(decision)) this.error(new Error(`decision_cancel_not_sent:${id}`));
			} catch (error) {
				failed(error);
			}
		} else if (mainInputSeq !== null) {
			const inputEvent = this.store.getEvent(mainInputSeq);
			if (!inputEvent) throw new Error("decision_main_intent_missing");
			void this.ports.dispatchMain(inputEvent).catch(failed);
		} else if (commandId !== null && decision.workId !== null) {
			void this.ports.dispatchWork(decision.workId).catch(failed);
		}
		return this.info(this.required(id));
	}

	private dispatch(id: string, send: () => Promise<void>, protectedPayload = false): void {
		void send().catch((error: unknown) => {
			this.error(protectedPayload ? new SecurityRuntimeError("dispatch_unknown") : error);
			if (!this.stopped) this.review(id, "receipt_unknown");
		}).finally(() => {
			if (!this.stopped) this.refresh();
		});
	}

	/** The Hub may supply the unambiguous currently owned decision for a raw legacy alias. */
	answerAction(data: ActionAnswerData, conv?: string, decisionId?: string): boolean {
		if (!record(data) || typeof data.actionId !== "string" ||
			Object.keys(data).some((key) => !["actionId", "expectedRevision", "submissionId", "value", "confirmed", "cancel", "answers", "comment"].includes(key))) {
			throw new DecisionStoreError("invalid_decision_answer");
		}
		this.refresh();
		const candidates = decisionId ? [this.required(decisionId)] : this.store.decisionsForAction(data.actionId);
		const decision = candidates.length === 1 ? candidates[0] : undefined;
		if (!decision || (conv !== undefined && decision.ownerConv !== conv)) return false;
		const supplied = data.expectedRevision !== undefined || data.submissionId !== undefined;
		if (supplied && (data.expectedRevision === undefined || data.submissionId === undefined)) {
			throw new DecisionStoreError("invalid_decision_answer", decision);
		}
		// A main question kept open without its native wait takes a chat-card answer as a resume.
		const released = (decision.bindingState === "closed" && decision.reason === "main_released") || releasedWorkQuestion(decision);
		if (!supplied && !released && (decision.bindingState !== "live" || !this.ports.liveBinding(decision))) return false;
		const response: Record<string, unknown> = {};
		if (data.cancel !== undefined) {
			if (typeof data.cancel !== "boolean") throw new DecisionStoreError("invalid_decision_answer", decision);
			if (data.cancel) response.cancelled = true;
		}
		for (const key of ["value", "confirmed", "answers", "comment"] as const) {
			if (data[key] !== undefined) response[key] = data[key];
		}
		this.answer(decision.id, {
			expectedRevision: data.expectedRevision ?? decision.revision,
			submissionId: data.submissionId ?? crypto.randomUUID(),
			mode: released ? "resume" : "answer", response,
		});
		return true;
	}

	observe(owner: DecisionOwner, observation: DecisionObservation): Decision | null {
		if (this.stopped) return null;
		const source = { scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: observation.sourceRequestId };
		let decision = this.store.getDecisionBySource(source);
		const rebound = decision ? null : this.reboundQuestion(owner, observation);
		decision ??= rebound;
		const workId = owner.scope.startsWith("work:") ? owner.scope.slice("work:".length) : null;
		const sourceEventSeq = decision && record(decision.payload) && typeof decision.payload.sourceEventSeq === "number"
			? decision.payload.sourceEventSeq : this.store.lastSeq(owner.conv, "message.user");
		const sourceReferences = decision && record(decision.payload) ? decision.payload.sourceReferences
			: decisionContext(this.store, owner.conv, observation.payload, workId === null ? sourceEventSeq : null);
		const payload: Record<string, unknown> = {
			...observation.payload, ...(workId === null ? { sourceEventSeq } : {}),
			...(Array.isArray(sourceReferences) && sourceReferences.length ? { sourceReferences } : {}),
		};
		// A decision stored before bug 127 has no waitForAnswer mark; observing it again must not read as a changed question.
		if (decision && record(decision.payload) && !Object.hasOwn(decision.payload, "waitForAnswer")) delete payload.waitForAnswer;
		const bindingState = observation.permission && record(payload.nativePermission) &&
			!this.store.hasNativePermissionAsked(owner.scope, owner.sessionPath, payload.nativePermission) ? "unknown" : "live";
		if (!decision) {
			decision = this.store.createDecision({
				...source, ownerConv: owner.conv, workId,
				sourceCommandSeq: workId === null ? null : this.store.getWork(workId)?.latestCommandSeq ?? null,
				legacyActionId: observation.actionId, method: observation.method,
				permission: observation.permission, required: observation.required,
				payload, bindingState, deadlineAt: observation.deadlineAt,
			});
		} else if (unresolved(decision)) {
			if (!isDeepStrictEqual(decision.payload, payload)) {
				if (decision.submissionId === null && decision.status !== "submitted") {
					decision = this.store.reviseDecision(decision.id, decision.revision, { payload, required: observation.required });
				} else {
					this.review(decision.id, "source_changed");
					decision = this.required(decision.id);
				}
			}
			if (decision.bindingState !== bindingState || decision.deadlineAt !== observation.deadlineAt) {
				decision = this.store.setDecisionBinding(decision.id, decision.revision, {
					state: bindingState, reason: "pending_observed", deadlineAt: observation.deadlineAt,
				});
			}
		}
		// Bug 511: the reissued question takes the answer the gateway stored; the owner is not asked again.
		if (rebound?.reason === "reissue_resend") {
			try { if (!this.ports.sendLive(rebound)) this.review(rebound.id, "receipt_unknown"); }
			catch (error) { this.error(error); this.review(rebound.id, "receipt_unknown"); }
		}
		this.refresh();
		return this.required(decision.id);
	}

	/**
	 * Improvement 822: main's git security card, kept by the gateway from the moment the guard raises it. No session, engine or time
	 * limit ends it; its answer goes to main's session of then as a new message, like a question main released. The same card again
	 * opens nothing, and a card about changed files closes the ones it takes the place of. True when the gateway has the card, so the
	 * caller ends the engine's wait; `opened` gets a card that is new in the inbox.
	 */
	holdGuardCard(owner: DecisionOwner, card: { readonly actionId: string; readonly sourceRequestId: string; readonly payload: Record<string, unknown> & { readonly guard: HeldGuard } },
		opened: (decision: Decision) => void): boolean {
		if (this.stopped) return false;
		const source = { scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: card.sourceRequestId }, { guard } = card.payload;
		if (this.store.getDecisionBySource(source)) return true;
		const open = this.store.openDecisions(owner.scope).filter((decision) => decision.submissionId === null).flatMap((decision) => {
			const held = heldGuard(decision);
			return held ? [{ decision, held }] : [];
		});
		const shown = (payload: unknown) => record(payload) ? [payload.title, payload.detail, payload.options] : [];
		if (open.some(({ decision, held }) => held.key === guard.key && held.engine === guard.engine && isDeepStrictEqual(shown(decision.payload), shown(card.payload)))) return true;
		const sourceEventSeq = this.store.lastSeq(owner.conv, "message.user");
		const sourceReferences = decisionContext(this.store, owner.conv, card.payload, sourceEventSeq);
		const { id } = this.store.createDecision({
			...source, ownerConv: owner.conv, legacyActionId: card.actionId, method: "select",
			payload: { ...card.payload, sourceEventSeq, ...(sourceReferences.length > 0 ? { sourceReferences } : {}) },
			bindingState: "closed", reason: "main_released",
		});
		for (const { decision, held } of open) {
			if (guard.replaces.includes(held.card)) this.store.transitionDecision(decision.id, decision.revision, { status: "closed", reason: "git_guard_replaced" });
		}
		this.refresh();
		opened(this.required(id));
		return true;
	}

	/** The owner stopped main, so its open git security cards close; an answer on its way keeps its card. */
	stopGuardCards(scope: string): void {
		if (this.stopped) return;
		for (const decision of this.store.openDecisions(scope)) if (heldGuard(decision) && decision.submissionId === null) this.endGuardCard(decision);
		this.refresh();
	}

	/**
	 * User rule 2026-10-19: main never pauses on a question. A live main question without an idle deadline (its native
	 * tool waits) stays open in the inbox without that wait, and its answer reaches main later as a follow-up command.
	 * True when the caller must now end the native wait. A work question still pauses only its own work.
	 */
	releaseMainWait(id: string): boolean {
		if (this.stopped) return false;
		const decision = this.required(id);
		if (!blockedMainQuestion(decision) || decision.status !== "pending" || decision.submissionId !== null) return false;
		this.store.setDecisionBinding(decision.id, decision.revision, { state: "closed", reason: "main_released" });
		this.refresh();
		return true;
	}

	/**
	 * Bug 236 (operator decision 2026-11-05): a newer instruction was queued behind a work's turn that waits on this
	 * required question. The work's native wait ends so the instruction runs; the question stays open in the inbox and its
	 * answer reaches the work later as a follow-up command. True when the caller must now end the native wait.
	 */
	releaseWorkWait(id: string): boolean {
		if (this.stopped) return false;
		const decision = this.required(id);
		if (decision.workId === null || !blockedQuestion(decision) || decision.status !== "pending" || decision.submissionId !== null) return false;
		this.store.setDecisionBinding(decision.id, decision.revision, { state: "closed", reason: INSTRUCTION_RELEASED });
		this.refresh();
		return true;
	}

	/**
	 * Improvement 77: a required question that a generation handoff parked comes back from the new generation with a new
	 * request id (the frame id is a fresh routing id; the toolCallId stays). Exactly one unanswered decision of the same
	 * session file and toolCallId, left unknown by the park (owner_disconnected), is moved to the new request id, so the
	 * inbox keeps one decision with the same id. Anything less certain creates a new decision as before.
	 */
	private reboundQuestion(owner: DecisionOwner, observation: DecisionObservation): Decision | null {
		const toolCallId = record(observation.payload) ? observation.payload.toolCallId : undefined;
		if (observation.method !== "question" || observation.permission || observation.required === false || typeof toolCallId !== "string" || !toolCallId) return null;
		const siblings = this.store.openDecisions(owner.scope).filter((decision) => decision.sourceSessionPath === owner.sessionPath &&
			decision.method === "question" && !decision.permission && record(decision.payload) && decision.payload.toolCallId === toolCallId && unresolved(decision));
		const waiting = siblings.filter((decision) => ((decision.required && decision.bindingState === "unknown" && decision.reason === "owner_disconnected") ||
			decision.reason === "async_wait_closed") &&
			decision.submissionId === null && decision.answer === null && record(decision.payload) &&
			isDeepStrictEqual(decision.payload.questions, observation.payload.questions));
		// Bug 511: or the one decision that holds an answer not sent yet (no route, or a work command the work has not received).
		const answered = siblings.filter((decision) => decision.required && record(decision.payload) &&
			isDeepStrictEqual(decision.payload.questions, observation.payload.questions) && this.store.undeliveredAnswer(decision));
		const candidates = [...waiting, ...answered];
		if (siblings.length !== 1 || candidates.length !== 1) return null;
		const old = candidates[0]!;
		return this.store.rebindQuestion(old.id, old.revision, { sourceRequestId: observation.sourceRequestId, legacyActionId: observation.actionId });
	}

	nativePermissionEvidence(owner: DecisionOwner, kind: "asked" | "replied", value: unknown): void {
		if (this.stopped) return;
		this.store.recordNativePermissionEvidence(owner, kind, value);
		if (kind === "asked") this.bindObservedNativePermissions(owner);
		this.refresh();
	}

	/** Stores immutable native permission evidence only: no decision change and nothing published. Idempotent. */
	recordNativePermissionEvidence(owner: DecisionOwner, kind: "asked" | "replied", value: unknown): void {
		if (this.stopped) throw new Error("decision_service_stopped");
		this.store.recordNativePermissionEvidence(owner, kind, value);
	}

	/**
	 * Binds unknown decisions to stored native permission evidence. Repeated at every reconciliation boundary, since a
	 * card or a live binding can appear after the evidence was stored.
	 */
	reconcileNativePermissions(owner: DecisionOwner): void {
		if (this.stopped) return;
		this.bindObservedNativePermissions(owner);
		this.refresh();
	}

	private bindObservedNativePermissions(owner: DecisionOwner): void {
		for (const decision of this.store.openDecisions(owner.scope)) {
			if (decision.sourceSessionPath !== owner.sessionPath || decision.bindingState !== "unknown" ||
				!unresolved(decision) || !record(decision.payload) ||
				!this.store.hasNativePermissionAsked(owner.scope, owner.sessionPath, decision.payload.nativePermission) ||
				!this.ports.liveBinding(decision)) continue;
			this.store.setDecisionBinding(decision.id, decision.revision, { state: "live", reason: "native_pending_observed" });
		}
	}

	/**
	 * Bug 426: the engine's receipt of an extension dialog answer (select, confirm, input, editor of any extension). It is
	 * the engine's reply to the answer command, or, when that reply was lost, the session's answered-request ledger
	 * (`get_state.answeredUiRequests`). A receipt counts only for the card's own request and its own submission.
	 */
	dialogAnswersReceived(owner: DecisionOwner, receipts: readonly { readonly uiRequestId: string; readonly answerId?: string }[]): void {
		if (this.stopped) return;
		for (const receipt of receipts) {
			const decision = this.store.getDecisionBySource({ scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: receipt.uiRequestId });
			if (!decision || decision.method === "question" || decision.permission || decision.answerRoute !== "live_response" ||
				decision.submissionId === null || decision.submissionId !== receipt.answerId ||
				!(decision.status === "submitted" || (decision.status === "needs_review" && (decision.reason === "receipt_unknown" || markedGuardCard(decision))))) continue;
			this.store.transitionDecision(decision.id, decision.revision, { status: "delivered", reason: "dialog_receipt" });
		}
		this.refresh();
	}

	/** Bug 812: the engine refused this answer of a guard card, so nobody waited for it: the card closes and says that it did not arrive. */
	dialogAnswerRefused(owner: DecisionOwner, requestId: string, submissionId: string): void {
		if (this.stopped) return;
		const decision = this.store.getDecisionBySource({ scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: requestId });
		if (!decision || !unresolved(decision) || !markedGuardCard(decision) || decision.submissionId !== submissionId) return;
		this.endGuardCard(decision);
		this.refresh();
	}

	/**
	 * Bug 812: the engine raised a guard dialog again whose stored answer it never took (the link was lost on the way). The
	 * guard still waits on the same request, so the same answer goes again; the owner is not asked twice.
	 */
	resendGuardAnswer(id: string): void {
		const decision = this.required(id);
		if (this.stopped || !unresolved(decision) || !markedGuardCard(decision) || decision.submissionId === null) return;
		try { if (this.ports.sendLive(decision)) return; }
		catch (error) { this.error(error); }
		this.review(id, "receipt_unknown");
	}

	/** Only an owning source/request answered event with the persisted full answer is receipt. */
	questionResolved(owner: DecisionOwner, event: OmoEvent): void {
		if (this.stopped || typeof event.id !== "string") return;
		let decision = this.store.getDecisionBySource({
			scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: event.id,
		});
		if (!decision || !unresolved(decision)) return;
		const answer = decision.answer;
		const receiptOutcome = event.outcome === "answered" ||
			(event.outcome === "comment-submitted" && record(answer) && typeof answer.comment === "string" && answer.comment.length > 0);
		const received = decision.method === "question" && decision.answerRoute === "live_response" &&
			decision.submissionId !== null && record(answer) && record(answer.answers) && receiptOutcome &&
			isDeepStrictEqual(event.answers, answer.answers) && (event.comment ?? "") === (answer.comment ?? "") &&
			Array.isArray(event.unanswered) && event.unanswered.length === 0;
		const detached = !received && event.outcome !== "timed_out" && detachedQuestion(decision);
		decision = this.store.setDecisionBinding(decision.id, decision.revision, {
			state: event.outcome === "timed_out" ? "expired" : "closed",
			reason: event.outcome === "timed_out" ? "timeout" : detached ? "async_wait_closed" : "engine_wait_closed",
		});
		if (received) {
			this.store.transitionDecision(decision.id, decision.revision, { status: "delivered", reason: "question_receipt" });
		} else if (decision.submissionId !== null) {
			this.review(decision.id, record(answer) && answer.cancelled === true ? "user_deferred" : "receipt_unknown");
		} else if (event.outcome !== "timed_out" && !detached) {
			// A detached question stays pending: its answer goes by resume, as a follow-up command.
			this.review(decision.id, "engine_wait_closed");
		}
		this.refresh();
	}

	/** `engineTold`: the cancel went to the engine. A lost link ends only the gateway's dialog, and the engine may still wait. */
	dialogEnded(owner: DecisionOwner, requestId: string, by: "user" | "timeout" | "cancelled", engineTold = false): void {
		if (this.stopped || by === "user") return; // A gateway write is not a native or tool receipt.
		const decision = this.store.getDecisionBySource({
			scope: owner.scope, sourceSessionPath: owner.sessionPath, sourceRequestId: requestId,
		});
		if (!decision || !unresolved(decision)) return;
		// Bug 812: the engine was told, so the guard waits no more and nobody can answer its card.
		if (by === "cancelled" && engineTold && markedGuardCard(decision) && decision.submissionId === null) {
			this.endGuardCard(decision);
			return this.refresh();
		}
		this.store.setDecisionBinding(decision.id, decision.revision, {
			state: by === "timeout" ? "expired" : "unknown",
			reason: by === "timeout" ? "timeout" : "engine_wait_cancelled",
		});
		if (decision.submissionId !== null) this.review(decision.id, "receipt_unknown");
		this.refresh();
	}

	private endGuardCard(decision: Decision): Decision {
		const ended = this.store.setDecisionBinding(decision.id, decision.revision, { state: "closed", reason: "engine_wait_closed" });
		return this.store.transitionDecision(ended.id, ended.revision, { status: "closed", reason: decision.submissionId === null ? "git_guard_ended" : "git_guard_unsent" });
	}

	/**
	 * Bug 419: the git guard closes its cards whose refused git the same session later ran again with a passing check (it
	 * fixed the files, or the check works again). A card is the session's unanswered select of that tool call and title;
	 * an answer on its way (submitted) keeps its receipt path. Main's card may be from an earlier session of main (improvement 822).
	 * Returns the closed cards; the caller ends their open dialogs.
	 */
	guardCardsCleared(owner: DecisionOwner, value: unknown): Decision[] {
		if (this.stopped) return [];
		const cards = guardClearedCards(value);
		const closed: Decision[] = [];
		for (const decision of this.store.openDecisions(owner.scope)) {
			const payload = record(decision.payload) ? decision.payload : {};
			if ((decision.sourceSessionPath !== owner.sessionPath && !heldGuard(decision)) || decision.method !== "select" || decision.permission ||
				!unresolved(decision) || decision.status === "submitted" ||
				!cards.some((card) => card.toolCallId === payload.toolCallId && card.title === payload.title)) continue;
			closed.push(this.store.transitionDecision(decision.id, decision.revision, { status: "closed", reason: "git_guard_cleared" }));
		}
		if (closed.length > 0) this.refresh();
		return closed;
	}

	syncQuestions(owner: DecisionOwner, ids: ReadonlySet<string>): void {
		if (this.stopped) return;
		for (const decision of this.store.openDecisions(owner.scope)) {
			if (decision.sourceSessionPath !== owner.sessionPath || decision.method !== "question" ||
				decision.bindingState !== "live" || !unresolved(decision) || ids.has(decision.sourceRequestId)) continue;
			this.store.setDecisionBinding(decision.id, decision.revision, detachedQuestion(decision)
				? { state: "closed", reason: "async_wait_closed" } : { state: "unknown", reason: "request_missing" });
		}
		this.refresh();
	}

	/**
	 * Bug 72 proposal 4: a forced rotation closes the owner's session; its open non-permission waits are answered by resume.
	 * The caller releases the owner next, and that refreshes.
	 */
	rotated(owner: DecisionOwner): void {
		if (this.stopped) return;
		for (const decision of this.store.openDecisions(owner.scope)) {
			if (decision.sourceSessionPath !== owner.sessionPath || decision.bindingState !== "live" || decision.permission ||
				!unresolved(decision)) continue;
			this.store.setDecisionBinding(decision.id, decision.revision, { state: "expired", reason: "session_rotated" });
		}
	}

	/**
	 * Bug 704: a session that `moved` to another engine makes a tool call again that still waited for its permission, with a new
	 * card. The old card closes, so the call cannot be allowed twice. Returns the cards it closed.
	 */
	release(owner: DecisionOwner, moved = false): Decision[] {
		if (this.stopped) return [];
		const withdrawn: Decision[] = [];
		for (const decision of this.store.openDecisions(owner.scope)) {
			if (decision.sourceSessionPath !== owner.sessionPath || decision.bindingState !== "live" || !unresolved(decision)) continue;
			if (moved && (decision.permission || gitGuardCard(decision)) && decision.submissionId === null) {
				const ended = this.store.setDecisionBinding(decision.id, decision.revision, { state: "closed", reason: "engine_wait_closed" });
				withdrawn.push(this.store.transitionDecision(ended.id, ended.revision, { status: "closed", reason: "engine_wait_closed" }));
				continue;
			}
			this.store.setDecisionBinding(decision.id, decision.revision, detachedQuestion(decision)
				? { state: "closed", reason: "async_wait_closed" } : { state: "unknown", reason: "owner_disconnected" });
		}
		this.refresh();
		return withdrawn;
	}

	private review(id: string, reason: string): void {
		const decision = this.required(id);
		if (!unresolved(decision) || (decision.status === "needs_review" && decision.reason === reason)) return;
		this.store.transitionDecision(id, decision.revision, { status: "needs_review", reason });
	}

	/** Bug 845: what the asker wrote when it closed this question. */
	private whyUnneeded(decision: Decision): string {
		return this.store.eventsOf(decision.ownerConv, ["decision.no_longer_needed"], 0)
			.map((event) => event.data as { oldId: string; details: { no_longer_needed: string } })
			.find((closed) => closed.oldId === decision.id)!.details.no_longer_needed;
	}

	/** Bugs 794 and 802: a turn end or a failed read judges only what was sent before it began, when `seq` was the newest event. */
	private sentBy(decision: Decision, seq: number): boolean {
		return (this.store.lastDecisionSend(decision.id)?.seq ?? 0) <= seq;
	}

	/** Bug 794: `seq` is the newest event when the turn-end signal came. The session is read in between, and an answer sent meanwhile is not that turn's. */
	settled(scope: string, seq: number): void {
		this.refresh({ scope, seq });
	}

	refresh(settled?: { readonly scope: string; readonly seq: number }): void {
		if (this.stopped || this.refreshing) return;
		this.refreshing = true;
		try {
			this.store.reconcileDecisionReceipts();
			const now = Date.now();
			for (let decision of this.store.openDecisions()) {
				if (securityDecision(decision) || collaborationStageDecision(decision) || this.store.toolPermissions.isToolPurpose(decision.id) ||
					this.store.isScheduledRunProposal(decision.id)) continue;
				if (!unresolved(decision)) continue;
				const context = this.store.decisionContextReason(decision);
				if (context === "work_failed" || context === "work_cancelled" || (context === "work_completed" && brokenCardRef(decision))) {
					this.store.transitionDecision(decision.id, decision.revision, { status: "closed", reason: context });
					continue;
				}
				if (context && decision.status !== "submitted" && decision.reason !== REPLACEMENT_REJECTED &&
					!(decision.status === "needs_review" && decision.reason === context)) {
					this.review(decision.id, context);
					decision = this.required(decision.id);
				}
				// Bug 739: an earlier version held this card for main's replaced session and wrote over the reason that lets it take its answer.
				if (context === null && decision.status === "needs_review" && decision.reason === "owner_unknown" &&
					decision.submissionId === null && decision.bindingState === "closed" && releasedMainCard(decision)) {
					decision = this.store.setDecisionBinding(decision.id, decision.revision, { state: "closed", reason: "main_released" });
				}
				if (decision.bindingState === "live" && decision.deadlineAt !== null && decision.deadlineAt <= now) {
					decision = this.store.setDecisionBinding(decision.id, decision.revision, { state: "expired", reason: "timeout" });
				}
				// Bug 591: a guard card whose tool call ended without an answer has nothing left to answer; a new commit asks again.
				if (gitGuardCard(decision) && decision.bindingState === "expired" && decision.submissionId === null && decision.status !== "submitted") {
					this.store.transitionDecision(decision.id, decision.revision, { status: "closed", reason: "git_guard_expired" });
					continue;
				}
				if (decision.status === "submitted") {
					const operation = this.store.latestDecisionOperation(decision.id);
					const started = Date.parse(this.store.lastDecisionSend(decision.id)?.ts ?? decision.updatedAt);
					// A recheck that sent the stored answer (bug 511) waits for that answer's receipt, not for a new question.
					const resent = decision.reason === "recheck_resend" || (decision.commandId !== null && operation?.data.commandId === decision.commandId);
					const control = operation && ["recheck", "request_permission"].includes(operation.data.request.mode) && !resent && decision.reason !== "reissue_resend";
					const settledScope = settled && this.sentBy(decision, settled.seq) ? settled.scope : undefined;
					// Bug 511: a work command not sent yet (its session cannot open now, e.g. a draining generation holds it) is not
					// late: the card keeps waiting and says why, and the command goes when the session opens again.
					const command = operation?.data.commandId ? this.store.getWorkCommand(operation.data.commandId) : null;
					const waitingOwner = command?.delivery === "pending" || command?.delivery === "sending";
					if (waitingOwner) {
						if (command?.delivery === "pending" && command.error !== null && decision.reason !== "owner_unavailable") {
							this.store.noteSubmittedDecision(decision.id, decision.revision, "owner_unavailable");
						}
					} else if (control && settledScope === operation.data.targetScope && this.store.decisionOperationReceived(operation)) {
						this.review(decision.id, "recheck_incomplete");
					} else if (now >= started + this.receiptMs ||
						(settledScope === decision.scope && decision.answerRoute === "live_response")) {
						this.review(decision.id, control ? "recheck_incomplete" : "receipt_unknown");
					}
				}
			}
			for (const decision of this.store.openDecisions()) {
				if (securityDecision(decision) || collaborationStageDecision(decision)) continue;
				if (decision.method === "question" && decision.status === "pending" && decision.bindingState === "live") {
					this.store.reconcileReissuedQuestion(decision.id, this.ports.liveBinding(decision));
				}
			}
			this.store.notifySecurityReceipts();
			const all = this.current();
			for (const decision of all) {
				if (decision.updatedAt > this.changedAt) this.changedAt = decision.updatedAt;
				const previous = this.known.get(decision.id);
				this.known.set(decision.id, decision);
				if (!previous || previous.revision < decision.revision) {
					if (!securityDecision(decision) && !collaborationStageDecision(decision) && previous && previous.status !== decision.status && !unresolved(decision)) {
						const answer = record(decision.answer) ? decision.answer : {};
						const kind = decision.method === "question" ? "question" : decision.method === "confirm" ? "confirm" : "value";
						const dismissedText = decision.status === "closed" && Object.hasOwn(DISMISSED_REASONS, decision.reason ?? "") ? DISMISSED_REASONS[decision.reason ?? ""] : undefined;
						const dismissed = dismissedText ? say(dismissedText) : undefined;
						const event = this.store.appendEvent(decision.ownerConv, "action.resolved", {
							actionId: decision.legacyActionId ?? `${decision.scope}::${decision.sourceRequestId}`,
							decisionId: decision.id, receiptConfirmed: decision.status === "delivered",
							by: decision.status === "delivered" || dismissed ? "user" : "cancelled",
							answer: dismissed
								// A deleted item the user had answered keeps showing that answer; otherwise it reads as cancelled.
								? decision.submissionId !== null && answer.cancelled !== true ? { ...answer, kind, reason: dismissed } : { kind: "cancel", reason: dismissed }
								: decision.status === "closed"
									? { kind: "cancel", reason: decision.reason === "git_guard_cleared" ? say(GIT_GUARD_CLEARED) : decision.reason === "git_guard_expired" ? say(GIT_GUARD_EXPIRED)
										: decision.reason === "git_guard_ended" ? say(GIT_GUARD_ENDED) : decision.reason === "git_guard_unsent" ? say(GIT_GUARD_UNSENT)
										: decision.reason === "git_guard_replaced" ? say(GIT_GUARD_REPLACED) : decision.reason === "engine_wait_closed" ? say(PERMISSION_WITHDRAWN)
										: decision.reason === "no_longer_needed" ? say(NO_LONGER_NEEDED, { why: this.whyUnneeded(decision) })
										: Object.hasOwn(WORK_BROKEN_CLOSED, decision.reason ?? "") ? say(WORK_BROKEN_CLOSED[decision.reason ?? ""]!) : decision.reason, supersededBy: decision.supersededBy }
									: { ...answer, kind },
						});
						this.options.onHistory?.(event);
					}
					this.publish({ decision: this.info(decision), counters: this.store.decisionCounters() });
					this.changedIn?.(decision.scope);
				}
				const times: number[] = [];
				if (unresolved(decision) && decision.bindingState === "live" && decision.deadlineAt !== null) times.push(decision.deadlineAt);
				if (!securityDecision(decision) && !collaborationStageDecision(decision) && decision.status === "submitted") {
					times.push(Date.parse(this.store.lastDecisionSend(decision.id)?.ts ?? decision.updatedAt) + this.receiptMs);
				}
				const at = times.length ? Math.min(...times) : null;
				const alarm = this.alarms.get(decision.id);
				if (alarm && alarm.at !== at) {
					clearTimeout(alarm.timer);
					this.alarms.delete(decision.id);
				}
				if (at !== null && !this.alarms.has(decision.id)) {
					const timer = setTimeout(() => {
						this.alarms.delete(decision.id);
						this.refresh();
					}, Math.max(0, at - Date.now()));
					timer.unref();
					this.alarms.set(decision.id, { at, timer });
				}
			}
		} finally {
			this.refreshing = false;
		}
	}

	async handleHttp(req: Request): Promise<Response> {
		const url = new URL(req.url);
		try {
			if (url.pathname === "/api/decisions") {
				if (req.method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
				const rawLimit = url.searchParams.get("limit");
				return Response.json(this.list({
					...(rawLimit === null ? {} : { limit: Number(rawLimit) }),
					...(url.searchParams.has("cursor") ? { cursor: url.searchParams.get("cursor")! } : {}),
				}));
			}
			const route = /^\/api\/decisions\/([^/]+)(\/answer|\/dismiss)?$/.exec(url.pathname);
			if (!route?.[1]) return Response.json({ error: "not_found" }, { status: 404 });
			const id = decodeURIComponent(route[1]);
			if (route[2] === "/dismiss" && req.method === "POST") {
				return Response.json(this.dismiss(id, await req.json().catch(() => null)));
			}
			if (route[2] === "/answer" && req.method === "POST" && this.store.toolPermissions.isToolPurpose(id)) {
				const principal = this.toolPrincipal ? this.toolPrincipal(req) : null;
				if (principal instanceof Response) return principal;
				return Response.json(this.answerToolGrant(id, await req.json().catch(() => null), principal));
			}
			if (route[2] === "/answer" && req.method === "POST" && this.store.isScheduledRunProposal(id)) {
				const principal = this.toolPrincipal ? this.toolPrincipal(req) : null;
				return Response.json(this.answerScheduleProposal(id, await req.json().catch(() => null), principal instanceof Response ? null : principal));
			}
			if (route[2] && req.method === "POST") {
				return Response.json(this.answer(id, await req.json().catch(() => null)));
			}
			if (!route[2] && req.method === "GET") {
				const decision = this.required(id);
				if (!securityDecision(decision) && !collaborationStageDecision(decision) && unresolved(decision)) {
					let timer: ReturnType<typeof setTimeout> | undefined;
					// Bug 802: taken before the wait, so the failure of this read does not judge an answer sent meanwhile.
					const readSeq = this.store.newestSeq();
					try {
						await Promise.race([
							this.ports.reconcile(decision),
							new Promise<never>((_, reject) => {
								timer = setTimeout(() => reject(new Error("decision_reconciliation_timeout")), this.receiptMs);
							}),
						]);
					} catch (error) {
						this.error(error);
						const current = this.required(id);
						if (current.status === "submitted" && this.sentBy(current, readSeq)) this.review(id, "receipt_unknown");
					} finally {
						clearTimeout(timer);
					}
				}
				return Response.json(this.get(id));
			}
			return Response.json({ error: "method_not_allowed" }, { status: 405 });
		} catch (error) {
			if (error instanceof SecurityCheckError) {
				return Response.json({ error: error.code, message: error.message, held: error.held }, { status: 422, headers: { "Cache-Control": "no-store" } });
			}
			if (error instanceof SecurityRuntimeError) {
				return Response.json({ error: error.code, ...(error.held ? { held: error.held } : {}) }, {
					status: error.code === "held_conflict" ? 409 : 503, headers: { "Cache-Control": "no-store" },
				});
			}
			if (error instanceof DecisionStoreError) {
				return Response.json({
					error: error.code, decision: error.decision ? this.info(error.decision) : null,
				}, { status: error.code === "decision_not_found" ? 404 : error.code === "tool_grant_principal_required" || error.code === "schedule_principal_required" ? 403
					: error.code === "security_endpoint_required" || error.code === "tool_grant_response_required" || error.code.startsWith("invalid_") ? 400 : 409 });
			}
			if (error instanceof AgentToolPermissionError) {
				return Response.json({ error: error.code }, { status: error.status, headers: { "Cache-Control": "no-store" } });
			}
			if (error instanceof URIError) return Response.json({ error: "invalid_decision" }, { status: 400 });
			this.error(error);
			return Response.json({ error: "decision_unavailable" }, { status: 503 });
		}
	}

	stop(): void {
		this.stopped = true;
		for (const alarm of this.alarms.values()) clearTimeout(alarm.timer);
		this.alarms.clear();
	}
}
