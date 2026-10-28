// 확인함(confirmation inbox) state, presentation rules and request builders.
// Pure: no DOM, no fetch. Rendering and transport live in app.js.
// allow: SIZE_OK — one pure reducer owns the indivisible canonical decision and answer-request state machine.

const UNRESOLVED = new Set(["pending", "submitted", "needs_review"]);
const TERMINAL_WORK = new Set(["completed", "failed", "cancelled"]);
export const INBOX_PAGE = 50;

/** Unresolved decisions keyed by id, plus the highest revision ever seen (also for resolved ones, to reject late events). */
export function createInbox() {
	return {
		/** Canonical decisions needed by mounted cards, including terminal and detail-only copies. */
		details: new Map(),
		items: new Map(),
		revisions: new Map(),
		counters: null,
		/** Incremented whenever socket counters arrive, so an older HTTP page cannot overwrite them. */
		counterEpoch: 0,
		nextCursor: null,
		loaded: false,
		/** submission key -> "ws" | "http"; a key is a decision id, or `action:<actionId>` for a card whose decision is not loaded. */
		inflight: new Map(),
		/** action id -> decision id; retained across a reset only while that decision has an active submission. */
		decisionIdsByAction: new Map(),
		/** decision id -> { revision, mode, response, submissionId }: the last request built, reused for an identical retry. */
		drafts: new Map(),
		/** decision id -> a draft that lost a 409; kept for reference only until the user reconfirms against the latest options. */
		references: new Map(),
		/** Decision IDs that require an explicit latest-state review before any new request may be built. */
		reviewRequired: new Set(),
		/** Decisions changed after the current reset request started; null when no reset is pending. */
		touched: null,
		/** decision id -> websocket generation owning its current detail GET. */
		detailLoads: new Map(),
		/** Current websocket generation; older detail responses cannot mutate this state. */
		detailGeneration: 0,
		/** Detail IDs whose latest load failed and may be retried explicitly. */
		detailFailures: new Set(),
	};
}

export function isUnresolved(decision) {
	return UNRESOLVED.has(decision.status);
}

function place(inbox, decision, membership) {
	inbox.revisions.set(decision.id, decision.revision);
	inbox.details.set(decision.id, decision);
	inbox.decisionIdsByAction.set(originalActionId(decision), decision.id);
	if (membership && isUnresolved(decision)) {
		inbox.items.set(decision.id, decision);
		return;
	}
	if (membership || !isUnresolved(decision)) inbox.items.delete(decision.id);
	if (!isUnresolved(decision)) {
		inbox.drafts.delete(decision.id);
		inbox.references.delete(decision.id);
		inbox.reviewRequired.delete(decision.id);
	}
}

/** Only a higher revision is applied; delivered/closed leave the list (history keeps them). */
export function applyDecision(inbox, decision) {
	const seen = inbox.revisions.get(decision.id) ?? 0;
	if (decision.revision < seen || (decision.revision === seen && inbox.details.has(decision.id))) {
		return { changed: false, removed: false };
	}
	const listed = inbox.items.has(decision.id);
	place(inbox, decision, true);
	inbox.touched?.add(decision.id);
	return { changed: true, removed: listed && !inbox.items.has(decision.id) };
}

/** A lazy card detail updates the canonical copy without adding an unpaged decision to inbox membership. */
export function applyDetail(inbox, decision) {
	const seen = inbox.revisions.get(decision.id) ?? 0;
	if (decision.revision < seen || (decision.revision === seen && inbox.details.has(decision.id))) {
		return { changed: false, removed: false };
	}
	const listed = inbox.items.has(decision.id);
	place(inbox, decision, listed);
	return { changed: true, removed: listed && !inbox.items.has(decision.id) };
}

export function applyUpdate(inbox, update) {
	const seen = inbox.revisions.get(update.decision.id) ?? 0;
	if (update.decision.revision < seen) return { changed: false, removed: false };
	const result = update.decision.revision === seen && inbox.details.has(update.decision.id)
		? { changed: false, removed: false }
		: applyDecision(inbox, update.decision);
	inbox.touched?.add(update.decision.id);
	if (update.counters) {
		inbox.counters = update.counters;
		inbox.counterEpoch += 1;
	}
	return result;
}

/** A first page was requested; subsequent decision events must survive that older response. */
export function beginPageReset(inbox) {
	inbox.touched = new Set();
	return inbox.counterEpoch;
}

/**
 * `reset`: the page is the server's first page after (re)connect; items outside it are dropped and can be loaded again.
 * A locally newer revision (an event that overtook the request) is kept over the page's older copy.
 */
export function applyPage(inbox, page, { reset = false, counterEpoch } = {}) {
	let preserveCurrentCounters = false;
	if (reset) {
		const previous = inbox.items;
		inbox.items = new Map();
		let touchedAfterRequest = false;
		const pageIds = new Set();
		for (const decision of page.decisions) {
			pageIds.add(decision.id);
			const seen = inbox.revisions.get(decision.id) ?? 0;
			if (seen > decision.revision || (seen === decision.revision && inbox.details.has(decision.id))) {
				const known = inbox.details.get(decision.id) ?? previous.get(decision.id);
				if (known && isUnresolved(known)) inbox.items.set(decision.id, known);
				continue;
			}
			place(inbox, decision, true);
		}
		for (const id of inbox.touched ?? []) {
			if (pageIds.has(id)) continue;
			const known = inbox.details.get(id) ?? previous.get(id);
			if (known && isUnresolved(known)) {
				inbox.items.set(id, known);
				touchedAfterRequest = true;
			}
		}
		for (const [actionId, id] of inbox.decisionIdsByAction) {
			if (!inbox.details.has(id) && !inbox.inflight.has(id)) inbox.decisionIdsByAction.delete(actionId);
		}
		inbox.touched = null;
		preserveCurrentCounters = touchedAfterRequest && inbox.counters !== null;
	} else {
		for (const decision of page.decisions) {
			const seen = inbox.revisions.get(decision.id) ?? 0;
			if (decision.revision > seen || (decision.revision === seen && !inbox.details.has(decision.id))) {
				place(inbox, decision, true);
			} else if (decision.revision === seen) {
				const known = inbox.details.get(decision.id);
				if (known && isUnresolved(known)) inbox.items.set(decision.id, known);
			}
		}
	}
	inbox.nextCursor = page.nextCursor ?? null;
	if (page.counters && !preserveCurrentCounters && (counterEpoch === undefined || counterEpoch === inbox.counterEpoch)) inbox.counters = page.counters;
	inbox.loaded = true;
}

/** Server order: (created_at, id) descending, the same keyset the cursor pages on. */
export function sortedDecisions(inbox) {
	return [...inbox.items.values()].sort((a, b) => {
		if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
		return a.id === b.id ? 0 : a.id < b.id ? 1 : -1;
	});
}

/** The header badge follows the server counters, never the loaded page. */
export function badgeCount(counters) {
	return counters ? counters.pending + counters.needsReview : 0;
}

export function originalActionId(decision) {
	return decision.legacyActionId ?? `${decision.scope}::${decision.sourceRequestId}`;
}

export function decisionById(inbox, id) {
	return inbox.details.get(id) ?? inbox.items.get(id) ?? null;
}

export function decisionForAction(inbox, actionId) {
	const matches = [...inbox.details.values()]
		.filter((decision) => decision.legacyActionId === actionId || `${decision.scope}::${decision.sourceRequestId}` === actionId);
	return matches.length === 1 ? matches[0] : null;
}

/** An explicit modern ID never falls back to a legacy action alias. */
export function decisionForCard(inbox, action) {
	return typeof action.decisionId === "string"
		? decisionById(inbox, action.decisionId)
		: decisionForAction(inbox, action.actionId);
}

/** Drops detail-only copies after their chat cards leave the loaded window; active local work keeps its copy. */
export function pruneDetails(inbox, referencedIds) {
	for (const [id] of inbox.details) {
		if (inbox.items.has(id) || referencedIds.has(id) || inbox.inflight.has(id) || inbox.drafts.has(id) ||
			inbox.references.has(id) || inbox.reviewRequired.has(id) || inbox.detailLoads.has(id)) continue;
		inbox.details.delete(id);
		for (const [actionId, decisionId] of inbox.decisionIdsByAction) {
			if (decisionId === id) inbox.decisionIdsByAction.delete(actionId);
		}
	}
}

/** A chat card may bind to a newer revision only when the question it displays is still identical. */
export function actionMatchesDecision(action, decision) {
	const payload = record(decision.payload) ? decision.payload : {};
	const questions = (value) => (Array.isArray(value) ? value : []).map((q) => ({
		id: q.id,
		header: q.header ?? "",
		question: q.question,
		options: (Array.isArray(q.options) ? q.options : []).map((o) => ({ label: o.label, description: o.description ?? "" })),
		multiSelect: q.multiSelect === true,
		required: q.required !== false,
	}));
	const shape = (value) => ({
		method: value.method,
		permission: value.permission === true,
		title: value.title ?? "",
		detail: value.detail ?? "",
		options: Array.isArray(value.options) ? value.options : [],
		questions: questions(value.questions),
	});
	return JSON.stringify(shape(action)) === JSON.stringify(shape({ method: decision.method, permission: decision.permission, ...payload }));
}

export function submitKey(decision, actionId, inbox) {
	const actionKey = `action:${actionId}`;
	if (inbox?.inflight.has(actionKey)) return actionKey;
	if (decision && inbox?.inflight.has(decision.id)) return decision.id;
	return decision?.id ?? inbox?.decisionIdsByAction.get(actionId) ?? actionKey;
}

/** One submission at a time per decision, shared by the chat card and the inbox item. */
export function beginSubmit(inbox, key, via) {
	if (inbox.inflight.has(key)) return false;
	inbox.inflight.set(key, via);
	return true;
}

export function endSubmit(inbox, key) {
	const ended = inbox.inflight.delete(key);
	if (ended && !decisionById(inbox, key)) {
		for (const [actionId, id] of inbox.decisionIdsByAction) {
			if (id === key) inbox.decisionIdsByAction.delete(actionId);
		}
	}
	return ended;
}

export function isSubmitting(inbox, decision) {
	return inbox.inflight.has(decision.id) || inbox.inflight.has(`action:${originalActionId(decision)}`);
}

/** After a reconnect the socket answers are gone; HTTP submissions still complete on their own. */
export function dropSocketSubmissions(inbox) {
	for (const [key, via] of inbox.inflight) if (via === "ws") inbox.inflight.delete(key);
}

/** A decision update is the socket answer's receipt; an HTTP submission ends with its own response. */
export function endSocketSubmit(inbox, decision) {
	if (decision.status === "pending") return false;
	let ended = false;
	for (const key of [decision.id, `action:${originalActionId(decision)}`]) {
		if (inbox.inflight.get(key) === "ws") ended = inbox.inflight.delete(key) || ended;
	}
	return ended;
}

/** Releases the exact socket slot chosen before a Decision may have loaded; never ends an HTTP submission. */
export function endSocketActionSubmit(inbox, decision, actionId) {
	let ended = false;
	const knownId = decision?.id ?? inbox.decisionIdsByAction.get(actionId);
	for (const key of [knownId, `action:${actionId}`]) {
		if (key && inbox.inflight.get(key) === "ws") ended = inbox.inflight.delete(key) || ended;
	}
	return ended;
}

/** The server no longer knows the decision (404). */
export function forgetDecision(inbox, id) {
	inbox.items.delete(id);
	inbox.details.delete(id);
	inbox.drafts.delete(id);
	inbox.references.delete(id);
	inbox.reviewRequired.delete(id);
	inbox.detailLoads.delete(id);
	inbox.detailFailures.delete(id);
	for (const [actionId, decisionId] of inbox.decisionIdsByAction) {
		if (decisionId === id) inbox.decisionIdsByAction.delete(actionId);
	}
}

/** One detail GET per decision and websocket generation; a newer generation supersedes the old request. */
export function beginDetailGeneration(inbox, generation) {
	if (inbox.detailGeneration === generation) return false;
	inbox.detailGeneration = generation;
	inbox.detailLoads.clear();
	inbox.detailFailures.clear();
	return true;
}

export function beginDetailLoad(inbox, id, generation) {
	if (inbox.detailGeneration !== generation) return false;
	if (inbox.detailLoads.get(id) === generation) return false;
	inbox.detailLoads.set(id, generation);
	inbox.detailFailures.delete(id);
	return true;
}

export function finishDetailLoad(inbox, id, generation, decision) {
	if (inbox.detailGeneration !== generation || inbox.detailLoads.get(id) !== generation) {
		return { accepted: false, changed: false, reason: "stale" };
	}
	inbox.detailLoads.delete(id);
	if (!decision || decision.id !== id) {
		inbox.detailFailures.add(id);
		return { accepted: false, changed: false, reason: "mismatch" };
	}
	const result = applyDetail(inbox, decision);
	inbox.detailFailures.delete(id);
	return { accepted: true, changed: result.changed, reason: null };
}

export function failDetailLoad(inbox, id, generation) {
	if (inbox.detailGeneration !== generation || inbox.detailLoads.get(id) !== generation) return false;
	inbox.detailLoads.delete(id);
	inbox.detailFailures.add(id);
	return true;
}

/**
 * What the user can do now, from the server's allowedActions.
 * live: answer · resume: expired ordinary, answer and continue · permission: expired permission, fresh request only ·
 * recheck: stale/unknown, ask the current owner · submitted: in transit · terminal: work finished, original and history only.
 */
/** The quoted chat messages a decision is about (gateway payload.sourceReferences); malformed entries are skipped. */
export function sourceContext(payload) {
	if (!payload || !Array.isArray(payload.sourceReferences)) return [];
	return payload.sourceReferences.filter((ref) => ref && Number.isSafeInteger(ref.seq) && ref.seq > 0 &&
		typeof ref.text === "string" && (ref.role === "user" || ref.role === "assistant"));
}

export function presentation(decision) {
	if (decision.security) return { kind: "security", mode: null, form: false, recheck: false, terminal: false };
	const actions = decision.allowedActions ?? [];
	const terminal = TERMINAL_WORK.has(decision.work?.status ?? "");
	let kind = "terminal";
	if (decision.status === "submitted") kind = "submitted";
	else if (actions.includes("answer")) kind = "live";
	else if (actions.includes("resume")) kind = "resume";
	else if (actions.includes("request_permission")) kind = "permission";
	else if (actions.includes("recheck")) kind = "recheck";
	const mode = { live: "answer", resume: "resume", permission: "request_permission", recheck: "recheck" }[kind] ?? null;
	return { kind, mode, form: kind === "live" || kind === "resume", recheck: kind !== "recheck" && actions.includes("recheck"), terminal };
}

/**
 * Deleting an item from the inbox (POST /api/decisions/:id/dismiss, mirrors Store.dismissDecision). `hide`: it was
 * answered already or its work has ended, so only the inbox stops listing it. `cancel`: its asker still waits, so the
 * asker is told the question was cancelled without an answer. An answer in transit cannot be deleted.
 */
export function dismissMode(decision) {
	const ended = decision.workId != null && (!decision.work || TERMINAL_WORK.has(decision.work.status));
	return decision.submissionId != null || ended ? "hide" : "cancel";
}

export function canDismiss(decision) {
	if (decision.security) return false;
	return isUnresolved(decision) && decision.status !== "submitted";
}

export const DISMISS_TEXT = {
	hide: { prompt: "확인함에서 지웁니다. 질문과 답변 기록은 남습니다.", confirm: "삭제" },
	cancel: {
		prompt: "아직 답을 기다리는 질문입니다. 지우면 질문을 낸 작업에 취소로 전달되고, 그 작업은 답 없이 진행하거나 멈출 수 있습니다.",
		confirm: "질문 취소하고 삭제",
	},
};

function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** One question's line in the inbox: its header, text and the multi-select / optional hints. */
export function questionTitle(q) {
	return `${q.header ? `[${q.header}] ` : ""}${typeof q.question === "string" ? q.question : ""}${q.multiSelect === true ? " (여러 개 선택 가능)" : ""}${q.required === false ? " (선택)" : ""}`;
}

/**
 * The saved question and choices of an item that takes no answer now (submitted, expired permission, recheck, finished
 * work): every question's text with its options and their descriptions, so the inbox itself shows what was asked.
 * Empty for free-text methods, whose question is the title and detail.
 */
export function originalChoices(decision) {
	const payload = record(decision.payload) ? decision.payload : {};
	const options = (list) => (Array.isArray(list) ? list : []).map((o) => (record(o)
		? { label: typeof o.label === "string" ? o.label : "", description: typeof o.description === "string" ? o.description : "" }
		: { label: String(o), description: "" }));
	switch (decision.method) {
		case "select": {
			const choices = options(payload.options);
			return choices.length ? [{ title: "", options: choices }] : [];
		}
		case "confirm":
			return [{ title: "", options: [{ label: "예", description: "" }, { label: "아니오", description: "" }] }];
		case "question":
			return (Array.isArray(payload.questions) ? payload.questions : []).filter(record)
				.map((q) => ({ title: questionTitle(q), options: options(q.options) }));
		default:
			return [];
	}
}

/** Builds the typed response for the decision's method; grouped questions need every required answer. */
export function composeResponse(decision, form = {}) {
	const payload = record(decision.payload) ? decision.payload : {};
	switch (decision.method) {
		case "select": {
			const options = Array.isArray(payload.options) ? payload.options : [];
			return typeof form.value === "string" && options.includes(form.value) ? { ok: true, response: { value: form.value } } : { ok: false, reason: "incomplete" };
		}
		case "confirm":
			return typeof form.confirmed === "boolean" ? { ok: true, response: { confirmed: form.confirmed } } : { ok: false, reason: "incomplete" };
		case "input":
		case "editor":
			return { ok: true, response: { value: typeof form.value === "string" ? form.value : "" } };
		case "question": {
			const questions = Array.isArray(payload.questions) ? payload.questions : [];
			if (questions.length === 0) return { ok: false, reason: "unsupported" };
			const answers = {};
			for (const q of questions) {
				const given = record(form.answers?.[q.id]) ? form.answers[q.id] : {};
				const labels = new Set((Array.isArray(q.options) ? q.options : []).map((o) => o.label));
				const selected = [...new Set((Array.isArray(given.selected) ? given.selected : []).filter((label) => labels.has(label)))];
				const text = typeof given.text === "string" ? given.text.trim() : "";
				if (q.multiSelect !== true && selected.length > 1) return { ok: false, reason: "incomplete", questionId: q.id };
				if (selected.length === 0 && !text) {
					if (q.required === false) continue;
					return { ok: false, reason: "incomplete", questionId: q.id };
				}
				answers[q.id] = text ? { selected, text } : { selected };
			}
			const comment = typeof form.comment === "string" ? form.comment.trim() : "";
			return { ok: true, response: comment ? { answers, comment } : { answers } };
		}
		default:
			return { ok: false, reason: "unsupported" };
	}
}

/** An unchanged response replays its pending request verbatim, even after the current presentation mode changes. */
export function buildRequest(inbox, decision, mode, response, newId = () => crypto.randomUUID()) {
	if (decision.security) return null;
	if (inbox.reviewRequired.has(decision.id)) return null;
	const draft = inbox.drafts.get(decision.id);
	const payload = response === undefined ? null : response;
	const sameResponse = draft !== undefined && JSON.stringify(draft.response) === JSON.stringify(payload);
	if (draft !== undefined && sameResponse) {
		return {
			expectedRevision: draft.revision,
			submissionId: draft.submissionId,
			mode: draft.mode,
			...(draft.response === null ? {} : { response: draft.response }),
		};
	}
	if (draft !== undefined) {
		inbox.reviewRequired.add(decision.id);
		return null;
	}
	const submissionId = newId();
	inbox.drafts.set(decision.id, { revision: decision.revision, mode, response: payload, submissionId });
	return { expectedRevision: decision.revision, submissionId, mode, ...(response === undefined ? {} : { response }) };
}

export function interpretAnswerResponse(status, body) {
	const decision = record(body) && record(body.decision) ? body.decision : null;
	const error = record(body) && typeof body.error === "string" ? body.error : null;
	if (status === 200) return record(body) && typeof body.id === "string" ? { kind: "accepted", decision: body } : { kind: "unavailable", status, error };
	if (status === 409) return { kind: "conflict", decision, error };
	if (status === 404) return { kind: "gone", error };
	if (status === 400) return { kind: "rejected", decision, error };
	if (status === 422 && error === "security_check_blocked") {
		return { kind: "blocked", error, held: record(body.held) ? body.held : null, message: typeof body.message === "string" ? body.message : "보안검사에 걸려 보내지 않고 보류했습니다." };
	}
	return { kind: "unavailable", status, error };
}

/** The lost draft stays visible for reference; the latest decision replaces the item and must be answered afresh. */
export function noteConflict(inbox, decision, latest) {
	const draft = inbox.drafts.get(decision.id);
	inbox.drafts.delete(decision.id);
	if (latest) applyDecision(inbox, latest);
	if (draft && inbox.items.has(decision.id)) inbox.references.set(decision.id, { revision: draft.revision, mode: draft.mode, response: draft.response });
	inbox.reviewRequired.add(decision.id);
}

export function reference(inbox, decision) {
	return inbox.references.get(decision.id) ?? null;
}

export function isReviewRequired(inbox, id) {
	return inbox.reviewRequired.has(id);
}

/** Acknowledges the latest canonical payload; the losing/uncertain draft is never replayed after this transition. */
export function confirmLatest(inbox, id) {
	if (!inbox.reviewRequired.delete(id)) return false;
	inbox.references.delete(id);
	inbox.drafts.delete(id);
	return true;
}

export function clearReference(inbox, id) {
	inbox.references.delete(id);
}

/** A report-only turn names the published message; ordinary turns keep the last final text. */
export function speechTextForTurn(turn, lastText, textAt) {
	const seq = turn?.report_event_seq;
	if (Number.isInteger(seq)) return textAt(seq) ?? null;
	return lastText ?? null;
}

export const STATUS_LABELS = { pending: "확인 필요", needs_review: "확인 필요", submitted: "전달 중" };
export const BINDING_LABELS = { live: "답 기다리는 중", expired: "기한 만료", closed: "요청 종료", unknown: "상태 불명" };

/** A closed question that still takes an answer (reported again, or kept open so main does not pause) waits for it. */
export function bindingLabel(decision) {
	if (decision.bindingState === "closed" && (decision.reason === "report_only" || decision.reason === "main_released")) return "답변 대기";
	return BINDING_LABELS[decision.bindingState] ?? decision.bindingState;
}
export const WORK_STATUS_LABELS = {
	submitted: "접수됨", running: "실행 중", waiting: "대기 중", waiting_input: "답변 기다리는 중",
	completed: "완료", failed: "실패", cancelled: "취소됨", unknown: "상태 불명",
};
export const ROUTE_LABELS = { live_response: "실행 중인 요청에 바로 전달", follow_up_command: "후속 지시로 전달" };
const REASON_LABELS = {
	receipt_unknown: "전달 확인을 받지 못했습니다",
	user_deferred: "나중에 답하기로 미뤘습니다",
	source_changed: "질문 내용이 바뀌었습니다",
	recheck_incomplete: "재확인 결과가 아직 오지 않았습니다",
	engine_wait_closed: "원래 요청이 답 없이 끝났습니다",
	engine_wait_cancelled: "원래 요청이 취소됐습니다",
	request_missing: "원래 요청을 찾을 수 없습니다",
	owner_disconnected: "담당 세션 연결이 끊겼습니다",
	binding_unknown: "원래 요청 상태를 알 수 없습니다",
	owner_unknown: "현재 담당 세션을 확인할 수 없습니다",
	parked: "담당 세션이 잠시 멈춰 있습니다",
	command_pending: "후속 지시를 보내는 중입니다",
	timeout: "기한이 지났습니다",
	report_only: "현재 담당이 다시 낸 질문입니다",
	main_released: "답을 기다리는 질문입니다",
	instructions_changed: "질문 이후 새 지시가 추가됐습니다",
	context_changed: "질문 이후 새 지시가 추가됐습니다",
	recheck_requested: "현재 상황 확인을 요청했습니다",
	request_permission_requested: "새 승인 요청을 보냈습니다",
};

/** Why the item still waits, in the user's words; unmapped server codes are shown as-is. */
export function waitReason(decision) {
	const parts = [];
	const work = decision.work;
	if (work && TERMINAL_WORK.has(work.status)) {
		parts.push(`작업이 ${WORK_STATUS_LABELS[work.status] ?? work.status} 상태라 더 실행할 수 없습니다. 원문과 이력만 볼 수 있습니다.`);
		return parts.join(" ");
	}
	if (decision.status === "submitted") {
		if (decision.reason?.endsWith("_requested")) parts.push(`${REASON_LABELS[decision.reason] ?? decision.reason}. 담당의 응답을 기다립니다.`);
		else {
			parts.push("답변을 전달하는 중입니다.");
			if (decision.answerRoute) parts.push(`${ROUTE_LABELS[decision.answerRoute]}.`);
		}
	} else if (decision.status === "needs_review") {
		parts.push(`${REASON_LABELS[decision.reason ?? ""] ?? decision.reason ?? "다시 확인이 필요합니다"}. 현재 상황을 확인해 주세요.`);
	} else if (decision.bindingState === "live") {
		parts.push("지금 답을 기다리고 있습니다.");
	} else if (decision.bindingState === "expired") {
		parts.push(decision.permission
			? "승인 요청 기한이 지났습니다. 이전 승인은 다시 쓰지 않고 현재 실행 내용으로 새 승인 요청을 받아야 합니다."
			: "기한은 지났지만 결정은 아직 필요합니다. 답하면 현재 작업 상황에 맞춰 이어서 전달합니다.");
	} else if (decision.bindingState === "closed" && decision.reason === "report_only") {
		parts.push("현재 담당이 다시 낸 질문입니다. 답하면 그대로 전달합니다.");
	} else if (decision.bindingState === "closed" && decision.reason === "main_released") {
		parts.push("답을 기다리는 질문입니다. 그동안 대화는 멈추지 않습니다. 답하면 그대로 전달합니다.");
	} else {
		parts.push(`${REASON_LABELS[decision.reason ?? ""] ?? decision.reason ?? "요청 상태를 확인할 수 없습니다"}. 현재 상황을 확인해 주세요.`);
	}
	if (work) parts.push(`작업 상태: ${WORK_STATUS_LABELS[work.status] ?? work.status}${work.statusReason ? ` (${work.statusReason})` : ""}.`);
	return parts.join(" ");
}
