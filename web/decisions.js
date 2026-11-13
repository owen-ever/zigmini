// 확인함(confirmation inbox) state, presentation rules and request builders.
// Pure: no DOM, no fetch. Rendering and transport live in app.js.
// allow: SIZE_OK — one pure reducer owns the indivisible canonical decision and answer-request state machine.
import strings from "./i18n/decisions.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";

registerStrings(strings);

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
	if (isArtifactReview(decision)) return { kind: "artifact-review", mode: null, form: false, recheck: false, terminal: false };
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
	if (decision.security || isArtifactReview(decision)) return false;
	return isUnresolved(decision) && decision.status !== "submitted";
}

export let DISMISS_TEXT = dismissText();

function dismissText() {
	return {
		hide: { prompt: t("decisions.dismiss.hide.prompt"), confirm: t("decisions.dismiss.hide.confirm") },
		cancel: {
			prompt: t("decisions.dismiss.cancel.prompt"),
			confirm: t("decisions.dismiss.cancel.confirm"),
		},
	};
}

function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * One question's parts for a card: the header and the multi-select / optional hints are plain text, the question text
 * itself is drawn as Markdown.
 */
export function questionParts(q) {
	return {
		header: q.header ? String(q.header) : "",
		text: typeof q.question === "string" ? q.question : "",
		hints: `${q.multiSelect === true ? t("decisions.question.multi") : ""}${q.required === false ? t("decisions.question.optional") : ""}`,
	};
}

/** One question's line in the inbox: its header, text and the multi-select / optional hints. */
export function questionTitle(q) {
	const { header, text, hints } = questionParts(q);
	return `${header ? `[${header}] ` : ""}${text}${hints}`;
}

/**
 * The saved question and choices of an item that takes no answer now (submitted, expired permission, recheck, finished
 * work): every question's text with its options and their descriptions, so the inbox itself shows what was asked.
 * Empty for free-text methods, whose question is the title and detail.
 */
export function originalChoices(decision) {
	if (isToolCard(decision)) return [];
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
			return [{ title: "", options: [{ label: t("decisions.confirm.yes"), description: "" }, { label: t("decisions.confirm.no"), description: "" }] }];
		case "question":
			return (Array.isArray(payload.questions) ? payload.questions : []).filter(record)
				.map((q) => ({ title: questionTitle(q), parts: questionParts(q), options: options(q.options) }));
		default:
			return [];
	}
}

/** Builds the typed response for the decision's method; grouped questions need every required answer. */
export function composeResponse(decision, form = {}) {
	// A tool card (294 C3: grant, action, migration) takes only its structured answer; a confirm, value or free text never becomes one.
	if (isToolCard(decision)) return { ok: false, reason: "unsupported" };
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
	if (decision.security || isArtifactReview(decision)) return null;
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
		return { kind: "blocked", error, held: record(body.held) ? body.held : null, message: typeof body.message === "string" ? body.message : t("decisions.blocked") };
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

export let STATUS_LABELS = statusLabels();
export let BINDING_LABELS = bindingLabels();

function statusLabels() {
	return { pending: t("decisions.status.pending"), needs_review: t("decisions.status.pending"), submitted: t("decisions.status.submitted") };
}

function bindingLabels() {
	return { live: t("decisions.binding.live"), expired: t("decisions.binding.expired"), closed: t("decisions.binding.closed"), unknown: t("decisions.binding.unknown") };
}

/** A closed question that still takes an answer (reported again, or kept open so main does not pause) waits for it. */
export function bindingLabel(decision) {
	if (decision.bindingState === "closed" && (decision.reason === "report_only" || decision.reason === "main_released")) return t("decisions.binding.answer");
	return BINDING_LABELS[decision.bindingState] ?? decision.bindingState;
}
export let WORK_STATUS_LABELS = workStatusLabels();
export let ROUTE_LABELS = routeLabels();

function workStatusLabels() {
	return {
		submitted: t("decisions.work.submitted"), running: t("decisions.work.running"), waiting: t("decisions.work.waiting"), waiting_input: t("decisions.work.waiting_input"),
		completed: t("decisions.work.completed"), failed: t("decisions.work.failed"), cancelled: t("decisions.work.cancelled"), unknown: t("decisions.work.unknown"),
	};
}

function routeLabels() {
	return { live_response: t("decisions.route.live_response"), follow_up_command: t("decisions.route.follow_up_command") };
}

// The exported texts follow the UI language (app.js reads them at render time).
onLanguageChange(() => {
	DISMISS_TEXT = dismissText();
	STATUS_LABELS = statusLabels();
	BINDING_LABELS = bindingLabels();
	WORK_STATUS_LABELS = workStatusLabels();
	ROUTE_LABELS = routeLabels();
});
const REASON_LABELS = {
	receipt_unknown: "decisions.reason.receipt_unknown", user_deferred: "decisions.reason.user_deferred", source_changed: "decisions.reason.source_changed",
	recheck_incomplete: "decisions.reason.recheck_incomplete", engine_wait_closed: "decisions.reason.engine_wait_closed", engine_wait_cancelled: "decisions.reason.engine_wait_cancelled",
	request_missing: "decisions.reason.request_missing", owner_disconnected: "decisions.reason.owner_disconnected", binding_unknown: "decisions.reason.binding_unknown",
	owner_unknown: "decisions.reason.owner_unknown", parked: "decisions.reason.parked", command_pending: "decisions.reason.command_pending",
	timeout: "decisions.reason.timeout", report_only: "decisions.reason.report_only", main_released: "decisions.reason.main_released",
	instructions_changed: "decisions.reason.instructions_changed", context_changed: "decisions.reason.context_changed",
	recheck_requested: "decisions.reason.recheck_requested", request_permission_requested: "decisions.reason.request_permission_requested",
};

/** Why the item still waits, in the user's words; unmapped server codes are shown as-is. */
export function waitReason(decision) {
	const parts = [];
	const work = decision.work;
	if (work && TERMINAL_WORK.has(work.status)) {
		parts.push(t("decisions.wait.work_ended", { status: WORK_STATUS_LABELS[work.status] ?? work.status }));
		return parts.join(" ");
	}
	if (decision.status === "submitted") {
		if (decision.reason?.endsWith("_requested")) parts.push(t("decisions.wait.requested", { reason: t(REASON_LABELS[decision.reason] ?? decision.reason) }));
		else {
			parts.push(t("decisions.wait.answer_sending"));
			if (decision.answerRoute) parts.push(`${ROUTE_LABELS[decision.answerRoute] ?? decision.answerRoute}.`);
		}
	} else if (decision.status === "needs_review") {
		parts.push(t("decisions.wait.recheck", { reason: t(REASON_LABELS[decision.reason ?? ""] ?? decision.reason ?? "decisions.wait.recheck") }));
	} else if (decision.bindingState === "live") {
		parts.push(t("decisions.wait.live"));
	} else if (decision.bindingState === "expired") {
		parts.push(decision.permission
			? t("decisions.wait.permission_expired")
			: t("decisions.wait.expired"));
	} else if (decision.bindingState === "closed" && decision.reason === "report_only") {
		parts.push(t("decisions.wait.report_only"));
	} else if (decision.bindingState === "closed" && decision.reason === "main_released") {
		parts.push(t("decisions.wait.main_released"));
	} else {
		parts.push(t("decisions.wait.unknown", { reason: t(REASON_LABELS[decision.reason ?? ""] ?? decision.reason ?? "decisions.wait.unknown") }));
	}
	if (work) parts.push(t("decisions.wait.work_status", { status: WORK_STATUS_LABELS[work.status] ?? work.status, reason: work.statusReason ? ` (${work.statusReason})` : "" }));
	return parts.join(" ");
}

// Agent tool grants (plan 294 item 9, C3/C7/C8): the inbox card of a decision whose payload the gateway built with purpose
// agent_tool_grant. The answer is the server's choice plus the proposal digest; the owner calls carry the page nonce the
// gateway issued to this screen (POST /api/agent-tool-client) and the CSRF custom header.
export const TOOL_GRANT_PURPOSE = "agent_tool_grant";
/** C8: the one-shot confirmation of one click/fill; same structured answer, no lasting grant. */
const TOOL_ACTION_PURPOSE = "agent_tool_action";
/** C9: the migration card of a legacy agent; every existing scope is one item with its own allow or deny. */
export const TOOL_MIGRATION_PURPOSE = "agent_tool_migration";
/** Every 294 tool card the gateway answers only for the verified owner (src/agent/tool-permissions.ts TOOL_PURPOSES). */
const OWNER_ANSWER_PURPOSES = new Set([TOOL_GRANT_PURPOSE, TOOL_ACTION_PURPOSE, TOOL_MIGRATION_PURPOSE]);
export const AGENT_TOOL_FEATURE = "agent-tool-permissions-v1";
export const AGENT_TOOL_CLIENT_PATH = "/api/agent-tool-client";
export const AGENT_TOOL_CLIENT_HEADER = "x-zigmini-agent-tool-client";
export const AGENT_TOOL_NONCE_HEADER = "x-zigmini-page-nonce";
export const AGENT_TOOL_FEATURE_HEADER = "x-zigmini-features";
const PROPOSAL_DIGEST = /^[0-9a-f]{64}$/;
const EXPIRED_CLIENT = new Set(["agent_tool_client_required", "page_nonce_invalid"]);
const BROWSER_TOOL = "zgw_aside";
const OWNED_TAB_OPERATIONS = new Set(["open_owned"]);
const READ_OPERATIONS = new Set(["read", "screenshot", "list", "search", "fetch"]);
const OPAQUE_SCOPE_KEYS = new Set(["kind", "selection", "targetHandle", "targetId", "targetLabel", "targetTitle", "account", "host"]);
const TOOL_ERROR_KEYS = {
	tool_grant_response_required: "response", tool_grant_principal_required: "principal", proposal_digest_mismatch: "digest", agent_access_blocked: "blocked",
	grant_conflict: "grant", grant_not_found: "gone", policy_conflict: "policy", cursor_stale: "policy", cursor_invalid: "policy",
	page_nonce_invalid: "expired", agent_tool_client_required: "expired", forbidden: "forbidden", forbidden_origin: "forbidden", forbidden_host: "forbidden",
	custom_header_required: "forbidden", operation_conflict: "operation", tool_request_invalid: "invalid", lifecycle_epoch_mismatch: "epoch",
	authority_epoch_mismatch: "epoch", tool_request_conflict: "duplicate", decision_not_found: "missing", not_found: "missing",
};

export function featureHeaders() {
	return { [AGENT_TOOL_FEATURE_HEADER]: AGENT_TOOL_FEATURE };
}

/** The headers of an owner call (answer, list, revoke, edit): the CSRF header, this page's nonce and the feature mark. */
export function ownerHeaders(client) {
	if (!record(client) || typeof client.pageNonce !== "string" || client.pageNonce === "") return null;
	return { [AGENT_TOOL_CLIENT_HEADER]: "1", [AGENT_TOOL_NONCE_HEADER]: client.pageNonce, [AGENT_TOOL_FEATURE_HEADER]: AGENT_TOOL_FEATURE };
}

export function interpretClientIssue(status, body) {
	if (status === 200 && record(body) && body.client === "web" && typeof body.pageNonce === "string" && body.pageNonce !== "" && typeof body.generation === "string") {
		return { kind: "ready", client: { pageNonce: body.pageNonce, generation: body.generation } };
	}
	if (status === 401 || status === 403) return { kind: "refused", status };
	return { kind: "unavailable", status };
}

/** A 403 whose session or page nonce is gone: the screen takes a new token, and the refused POST is never replayed by itself. */
export function clientExpired(error) {
	return typeof error === "string" && EXPIRED_CLIENT.has(error);
}

export function toolGrantPayload(decision) {
	const payload = record(decision?.payload) ? decision.payload : null;
	if (!payload || (payload.purpose !== TOOL_GRANT_PURPOSE && payload.purpose !== TOOL_ACTION_PURPOSE) || typeof payload.proposalDigest !== "string" || !PROPOSAL_DIGEST.test(payload.proposalDigest)) return null;
	return payload;
}

export function isToolGrant(decision) {
	return toolGrantPayload(decision) !== null;
}

/** The migration payload (purpose, digest and the item list src/agent/definition.ts legacyToolScopes builds), or null. */
export function toolMigrationPayload(decision) {
	const payload = record(decision?.payload) ? decision.payload : null;
	if (!payload || payload.purpose !== TOOL_MIGRATION_PURPOSE || typeof payload.proposalDigest !== "string" || !PROPOSAL_DIGEST.test(payload.proposalDigest) || !Array.isArray(payload.items)) return null;
	if (!payload.items.every((item) => record(item) && typeof item.id === "string" && item.id !== "" && Array.isArray(item.grants))) return null;
	return payload;
}

export function isToolMigration(decision) {
	return toolMigrationPayload(decision) !== null;
}

/** Every 294 tool card the screen draws with its own form instead of the generic answer form: grant, action and migration. */
export function isToolCard(decision) {
	return isToolGrant(decision) || isToolMigration(decision);
}

/** The answer of this card carries the owner client headers (cookie, page nonce, x-zigmini-agent-tool-client). */
export function ownerAnswerRequired(decision) {
	return record(decision?.payload) && OWNER_ANSWER_PURPOSES.has(decision.payload.purpose);
}

function toolIdentifier(toolKey) {
	return record(toolKey) && typeof toolKey.originalName === "string" ? toolKey.originalName : "";
}

function dictionaryText(key) {
	const text = t(key);
	return text === key ? null : text;
}

/** The display name of a tool by its registered identifier: the dictionary's name for the tools it knows, else the identifier. */
export function toolDisplayName(name) {
	return typeof name === "string" && name !== "" ? dictionaryText(`decisions.tool.name.${name}`) ?? name : "";
}

/** The display name of a tool key. */
export function toolName(toolKey) {
	return toolDisplayName(toolIdentifier(toolKey));
}

/** One line on what the tool does, for the tools the dictionary describes; empty for any other name. */
export function toolAbout(name) {
	return dictionaryText(`decisions.tool.about.${name}`) ?? "";
}

/** The search words of a tool (both languages, a comma list in the dictionary); none for any other name. */
export function toolAliases(name) {
	const text = dictionaryText(`decisions.tool.aliases.${name}`);
	return text ? text.split(",").map((entry) => entry.trim()).filter(Boolean) : [];
}

export function operationLabel(toolKey, operation) {
	if (typeof operation !== "string" || operation === "") return "";
	const name = toolIdentifier(toolKey);
	return (name ? dictionaryText(`decisions.tool.op.${name}.${operation}`) : null) ?? dictionaryText(`decisions.tool.op.${operation}`) ?? operation;
}

/** The sentence of one operation of a tool, else its label. */
export function operationDescription(toolKey, operation) {
	return dictionaryText(`decisions.tool.desc.${toolIdentifier(toolKey)}.${operation}`) ?? operationLabel(toolKey, operation);
}

/**
 * A grant resource in the owner's words. A `path:` resource reads from the agent's knowledge folder on (knowledge,
 * knowledge/notes, knowledge/MEMORY.md); the absolute home path never shows. Other kinds (provider:...) show nothing.
 */
export function resourceLabel(resource) {
	if (typeof resource !== "string" || !resource.startsWith("path:")) return null;
	const path = resource.slice("path:".length);
	const marker = path.lastIndexOf("/knowledge/");
	if (marker >= 0) return path.slice(marker + 1);
	// The folder itself, or a path outside it: only the last segment.
	return path.slice(path.lastIndexOf("/") + 1) || null;
}

export function resourcesText(resources) {
	if (!Array.isArray(resources)) return "";
	return [...new Set(resources.map(resourceLabel).filter((label) => label !== null))].join(", ");
}

/** The readable lines of a scope: the user's target label first, then every string or string-list value; opaque handles never show. */
export function scopeLines(scope) {
	if (!record(scope)) return [];
	if (scope.kind === "exact_args") return [{ key: "exact", label: t("decisions.tool.label.target"), value: t("decisions.tool.target.exact") }];
	const lines = [];
	const label = typeof scope.targetLabel === "string" ? scope.targetLabel : typeof scope.targetTitle === "string" ? scope.targetTitle : "";
	if (label) lines.push({ key: "target", label: t("decisions.tool.label.target"), value: label });
	for (const [key, value] of Object.entries(scope)) {
		if (OPAQUE_SCOPE_KEYS.has(key)) continue;
		if (typeof value === "string" && value) lines.push({ key, label: key, value });
		else if (Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === "string")) lines.push({ key, label: key, value: value.join(", ") });
	}
	return lines;
}

/** One line for a scope: "label (other values)", the values alone, or the no-scope text. */
export function scopeText(scope) {
	const lines = scopeLines(scope);
	if (lines.length === 0) return t("decisions.tool.target.none");
	const target = lines.find((line) => line.key === "target");
	const rest = lines.filter((line) => line !== target).map((line) => line.value);
	if (!target) return rest.join(", ");
	return rest.length ? `${target.value} (${rest.join(", ")})` : target.value;
}

/** C7: a borrowed browser tab must be chosen by the user before allow; an owned tab the agent opens itself needs none. */
export function targetSelectionNeeded(payload) {
	if (!record(payload)) return false;
	const scope = record(payload.scope) ? payload.scope : null;
	if (scope?.selection === "user") return true;
	const browser = toolIdentifier(payload.toolKey) === BROWSER_TOOL || scope?.kind === "browser_target";
	if (!browser || OWNED_TAB_OPERATIONS.has(payload.operation)) return false;
	return typeof scope?.targetHandle !== "string" || scope.targetHandle === "";
}

export function toolGrantView(decision, { agentName = (id) => id } = {}) {
	const payload = toolGrantPayload(decision) ?? {};
	const action = payload.purpose === TOOL_ACTION_PURPOSE;
	const targetNeeded = targetSelectionNeeded(payload);
	const operation = typeof payload.operation === "string" ? payload.operation : "";
	const internalName = toolIdentifier(payload.toolKey);
	const tool = toolName(payload.toolKey);
	const op = operationLabel(payload.toolKey, operation);
	// F3 D4: a collaboration the owner started has no origin agent; it is named as the owner's own request, never as an unnamed peer.
	const originAgentId = typeof payload.originAgentId === "string" ? payload.originAgentId : "";
	const source = payload.originKind !== "agent_collaboration" ? t("decisions.tool.source.user")
		: originAgentId === "" ? t("decisions.tool.source.owner")
		: t("decisions.tool.source.peer", { name: agentName(originAgentId) || originAgentId });
	const rows = [
		{ key: "agent", label: t("decisions.tool.label.agent"), value: agentName(typeof payload.agentId === "string" ? payload.agentId : "") },
		{ key: "source", label: t("decisions.tool.label.source"), value: source },
		{ key: "tool", label: t("decisions.tool.label.tool"), value: op ? `${tool} - ${op}` : tool },
		{ key: "target", label: t("decisions.tool.label.target"), value: targetNeeded ? t("decisions.tool.target.select") : scopeText(payload.scope) },
		{ key: "operation", label: t("decisions.tool.label.operation"), value: operationDescription(payload.toolKey, operation) },
		{ key: "duration", label: t("decisions.tool.label.duration"), value: t(action ? "decisions.tool.action.duration" : "decisions.tool.duration") },
	];
	return {
		title: t(action ? "decisions.tool.action.title" : "decisions.tool.title"),
		rows,
		note: t(action ? "decisions.tool.action.note" : "decisions.tool.note"),
		restriction: t(action ? "decisions.tool.action.restriction" : READ_OPERATIONS.has(operation) ? "decisions.tool.restriction.read" : "decisions.tool.restriction.other"),
		choices: [{ choice: "allow", label: t("decisions.tool.allow"), cls: "ok" }, { choice: "deny", label: t("decisions.tool.deny"), cls: "danger" }],
		targetNeeded,
		// The registered identifier, for the small secondary text; empty when it is what the main text already says.
		internalName: internalName !== tool ? internalName : "",
	};
}

/** The title of any tool card (grant, action, migration); null for an ordinary decision. */
export function toolCardTitle(decision) {
	if (isToolMigration(decision)) return t("decisions.tool.migration.title");
	return isToolGrant(decision) ? toolGrantView(decision).title : null;
}

/** The recorded answer of a migration card: item id -> allow | deny; null before the answer or for a cancel. */
export function toolMigrationChoices(decision) {
	const answer = record(decision?.answer) && record(decision.answer.toolMigration) && record(decision.answer.toolMigration.items) ? decision.answer.toolMigration.items : null;
	if (!answer) return null;
	const choices = {};
	for (const [id, choice] of Object.entries(answer)) if (choice === "allow" || choice === "deny") choices[id] = choice;
	return choices;
}

function migrationGrantLine(grant) {
	const operations = Array.isArray(grant.operations) ? grant.operations.filter((operation) => typeof operation === "string" && operation !== "") : [];
	const labels = operations.map((operation) => operationLabel(grant.toolKey, operation)).join(", ");
	const tool = toolName(grant.toolKey);
	return labels ? `${tool} - ${labels}` : tool;
}

/**
 * The migration card (C9): the agent row, then every existing scope as an item with its readable label, the tools and
 * operations it covers by display name, where it applies and where it came from, and the recorded choice once answered.
 */
export function toolMigrationView(decision, { agentName = (id) => id } = {}) {
	const payload = toolMigrationPayload(decision) ?? {};
	const recorded = toolMigrationChoices(decision);
	const items = (Array.isArray(payload.items) ? payload.items : []).map((item) => {
		const grants = item.grants.filter(record);
		const choice = recorded?.[item.id];
		return {
			id: item.id,
			label: dictionaryText(`decisions.tool.migration.item.${item.id}`) ?? item.id,
			tools: grants.map(migrationGrantLine).filter(Boolean).join("; "),
			internalNames: [...new Set(grants.map((grant) => toolIdentifier(grant.toolKey)).filter(Boolean))],
			resources: resourcesText(grants.flatMap((grant) => (Array.isArray(grant.resources) ? grant.resources : []))),
			source: typeof item.source === "string" ? dictionaryText(`decisions.tool.migration.source.${item.source}`) ?? "" : "",
			recorded: choice === "allow" || choice === "deny" ? choice : null,
			recordedLabel: choice === "allow" || choice === "deny" ? t(`decisions.tool.migration.chip.${choice}`) : "",
		};
	});
	return {
		title: t("decisions.tool.migration.title"),
		note: t("decisions.tool.migration.note"),
		rows: [{ key: "agent", label: t("decisions.tool.label.agent"), value: agentName(typeof payload.agentId === "string" ? payload.agentId : "") }],
		labels: { tools: t("decisions.tool.migration.label.tools"), resources: t("decisions.tool.migration.label.resources"), source: t("decisions.tool.migration.label.source") },
		items,
		choices: [{ choice: "allow", label: t("decisions.tool.migration.allow"), cls: "ok" }, { choice: "deny", label: t("decisions.tool.migration.deny"), cls: "danger" }],
		submitLabel: t("decisions.tool.migration.submit"),
		cancelLabel: t("decisions.tool.migration.cancel"),
	};
}

/** The structured answer of a migration card: the digest and one allow or deny per listed item, nothing else (parseToolGrantAnswer). */
export function composeToolMigrationResponse(decision, form = {}) {
	const payload = toolMigrationPayload(decision);
	if (!payload) return { ok: false, reason: "unsupported" };
	const draft = record(form.items) ? form.items : {};
	const items = {};
	for (const item of payload.items) {
		const choice = draft[item.id];
		if (choice !== "allow" && choice !== "deny") return { ok: false, reason: "incomplete" };
		items[item.id] = choice;
	}
	return { ok: true, response: { toolMigration: { proposalDigest: payload.proposalDigest, items } } };
}

export function toolMigrationOutcome(decision) {
	if (!isToolMigration(decision) || !record(decision.answer)) return null;
	if (decision.answer.cancelled === true) return "cancelled";
	const choices = toolMigrationChoices(decision);
	if (!choices) return null;
	return Object.values(choices).includes("allow") ? "allowed" : "denied";
}

export function toolMigrationOutcomeText(decision) {
	const outcome = toolMigrationOutcome(decision);
	return outcome === null ? null : t(`decisions.tool.migration.outcome.${outcome}`);
}

/**
 * The (tool, operation) rows of the owner catalog (GET /api/agents/:id/tool-permissions/catalog) that match a query,
 * case-insensitively, by display name, description, operation label and description, the dictionary aliases and the
 * internal tool name. An empty query lists nothing; `granted` marks an operation the agent already holds.
 */
export function searchToolCatalog(catalog, query) {
	const needle = typeof query === "string" ? query.trim().toLowerCase() : "";
	if (needle === "" || !record(catalog) || !Array.isArray(catalog.tools)) return [];
	const rows = [];
	for (const tool of catalog.tools) {
		if (!record(tool) || typeof tool.toolName !== "string" || tool.toolName === "" || !Array.isArray(tool.operations)) continue;
		const key = record(tool.toolKey) ? tool.toolKey : { originalName: tool.toolName };
		const name = toolDisplayName(tool.toolName);
		const about = toolAbout(tool.toolName);
		const granted = new Set(Array.isArray(tool.granted) ? tool.granted : []);
		const toolTerms = [name, about, tool.toolName, ...toolAliases(tool.toolName)];
		for (const operation of tool.operations) {
			if (typeof operation !== "string" || operation === "") continue;
			const label = operationLabel(key, operation);
			const description = operationDescription(key, operation);
			if (![...toolTerms, label, description].some((term) => term.toLowerCase().includes(needle))) continue;
			rows.push({ toolName: tool.toolName, operation, tool: name, operationLabel: label, description, about, granted: granted.has(operation) });
		}
	}
	return rows;
}

/** The structured answer (C3): exactly the choice and the digest. Allow needs the chosen tab first; deny never does. */
export function composeToolGrantResponse(decision, form = {}) {
	const payload = toolGrantPayload(decision);
	if (!payload) return { ok: false, reason: "unsupported" };
	const choice = form.choice;
	if (choice !== "allow" && choice !== "deny") return { ok: false, reason: "incomplete" };
	if (choice === "allow" && targetSelectionNeeded(payload)) return { ok: false, reason: "target_required" };
	return { ok: true, response: { toolGrant: { choice, proposalDigest: payload.proposalDigest } } };
}

export function toolGrantOutcome(decision) {
	if (!isToolGrant(decision) || !record(decision.answer)) return null;
	if (decision.answer.cancelled === true) return "cancelled";
	const grant = record(decision.answer.toolGrant) ? decision.answer.toolGrant : null;
	if (grant?.choice === "allow") return "allowed";
	if (grant?.choice === "deny") return "denied";
	return null;
}

export function toolGrantOutcomeText(decision) {
	const outcome = toolGrantOutcome(decision);
	return outcome === null ? null : t(`decisions.tool.outcome.${outcome}`);
}

/** A gateway refusal in the user's words; the code itself never reaches the screen. */
export function toolErrorText(error, status = 0) {
	const key = typeof error === "string" ? TOOL_ERROR_KEYS[error] : undefined;
	return t(`decisions.tool.error.${key ?? (status === 403 && error ? "forbidden" : "generic")}`);
}

function httpOrigin(url) {
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
	} catch {
		return null;
	}
}

/** The open tabs the gateway listed for the user's screen (never for the model): suggested ones first, no local or non-web pages. */
export function targetCandidates(body) {
	if (!record(body) || !Array.isArray(body.candidates)) return [];
	const list = [];
	for (const entry of body.candidates) {
		if (!record(entry) || typeof entry.id !== "string" || entry.id === "" || typeof entry.url !== "string") continue;
		const parsed = httpOrigin(entry.url);
		if (!parsed || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]" || parsed.hostname === "0.0.0.0") continue;
		const title = typeof entry.title === "string" && entry.title.trim() ? entry.title.trim() : parsed.hostname;
		list.push({ id: entry.id, title, url: entry.url, origin: parsed.origin, suggested: entry.suggested === true });
	}
	return [...list.filter((entry) => entry.suggested), ...list.filter((entry) => !entry.suggested)];
}

export function candidatesPath(decision) {
	return `/api/decisions/${encodeURIComponent(decision.id)}/aside-targets`;
}

/** Binds the chosen tab to the proposal; the gateway answers with the re-proposed decision whose digest allow then confirms. */
export function designateRequest(decision, candidateId, newId = () => crypto.randomUUID()) {
	return { method: "POST", path: `/api/decisions/${encodeURIComponent(decision.id)}/aside-target`, body: { operationId: newId(), expectedRevision: decision.revision, candidateId } };
}

export function interpretDesignate(status, body) {
	const decision = record(body) && typeof body.id === "string" && typeof body.revision === "number" ? body : null;
	const latest = record(body) && record(body.decision) ? body.decision : null;
	const error = record(body) && typeof body.error === "string" ? body.error : null;
	if (status === 200 && decision) return { kind: "accepted", decision };
	if (status === 409) return { kind: "conflict", decision: latest };
	if (status === 404) return { kind: "unsupported", error, status };
	if (status === 400 || status === 401 || status === 403 || status === 410) return { kind: "refused", error, status };
	return { kind: "unavailable", error, status };
}

// Artifact review holds (agent-collaboration-292 owner gap, hold UI): the inbox card of a security decision whose payload
// the files.read track built with purpose collaboration_artifact_review. The gateway's DecisionInfo carries
// `artifactReview` (the hold state, the reading agent, the file, the part asked for and the finding summary: kinds and
// counts only, never a flagged value). Allow and deny go to the owner hold route with the revision on screen and a fresh
// submissionId per click; the generic answer route refuses these decisions (security_endpoint_required), so no draft,
// recheck or dismiss is built for them.
export const ARTIFACT_REVIEW_PURPOSE = "collaboration_artifact_review";
export const ARTIFACT_HOLDS_PATH = "/api/agent-collaboration/holds";
const REVIEW_STATES = new Set(["pending", "allowed", "denied", "cancelled", "invalidated"]);
const REVIEW_VIEWS = new Set(["raw", "text", "pages"]);

/** The validated owner view of a held read, or null when the decision carries none (an ordinary or message-hold decision). */
export function artifactReview(decision) {
	const review = record(decision?.artifactReview) ? decision.artifactReview : null;
	if (!review || typeof review.holdId !== "string" || review.holdId === "" || !Number.isSafeInteger(review.revision) || review.revision < 1 ||
		!REVIEW_STATES.has(review.state) || !REVIEW_VIEWS.has(review.view) || !record(review.range) ||
		!Number.isSafeInteger(review.range.start) || !Number.isSafeInteger(review.range.end)) return null;
	return review;
}

export function isArtifactReview(decision) {
	return artifactReview(decision) !== null;
}

/** The finding summary line: each kind with its count, never a value; the words for no finding and for a hold without a summary. */
export function reviewFindingsText(summary) {
	if (!record(summary) || !Array.isArray(summary.findings)) return t("decisions.artifact.findings.unknown");
	const items = summary.findings.filter((f) => record(f) && typeof f.kind === "string" && Number.isSafeInteger(f.count) && f.count > 0);
	if (items.length === 0) return t("decisions.artifact.findings.none");
	return items.map((f) => t("decisions.artifact.findings.item", { kind: dictionaryText(`decisions.artifact.kind.${f.kind}`) ?? f.kind, count: f.count })).join(", ");
}

/** The pages the reader could not check (no text layer) as the card's warning; null when every page was scanned. */
export function reviewUnscannedText(summary) {
	const pages = record(summary) && Array.isArray(summary.unscannedPages) ? summary.unscannedPages.filter((p) => Number.isSafeInteger(p) && p > 0) : [];
	return pages.length ? t("decisions.artifact.unscanned", { pages: pages.join(", ") }) : null;
}

function reviewPartText(review) {
	if (review.view === "raw") return t("decisions.artifact.part.raw");
	if (review.view === "text") return t("decisions.artifact.part.text");
	return review.range.end > review.range.start
		? t("decisions.artifact.part.pages", { start: review.range.start, end: review.range.end })
		: t("decisions.artifact.part.page", { page: review.range.start });
}

/** The outcome of a reviewed hold in the owner's words (allowed splits by how far the resume got); null while it is pending. */
export function reviewOutcomeText(review) {
	switch (review.state) {
		case "allowed": {
			const resume = review.resumeState;
			if (resume === "released") return t("decisions.artifact.outcome.allowed.released");
			if (resume === "queued" || resume === "dispatched") return t("decisions.artifact.outcome.allowed.resumed");
			if (resume === "unrequested") return t("decisions.artifact.outcome.allowed.waiting");
			return t("decisions.artifact.outcome.allowed.stopped", { state: typeof resume === "string" ? resume : "unknown" });
		}
		case "denied": return t("decisions.artifact.outcome.denied");
		case "cancelled": return t("decisions.artifact.outcome.cancelled");
		case "invalidated": return t("decisions.artifact.outcome.invalidated");
		default: return null;
	}
}

/** What the card shows: title, the four rows, the unscanned warning, the question while pending, the outcome once reviewed, and the two choices. */
export function artifactReviewView(decision, { agentName = (id) => id, mainName = "main" } = {}) {
	const review = artifactReview(decision);
	if (!review) return null;
	const actions = Array.isArray(decision.allowedActions) ? decision.allowedActions : [];
	const pending = review.state === "pending" && actions.includes("answer");
	return {
		holdId: review.holdId, revision: review.revision, state: review.state, resumeState: review.resumeState,
		title: t("decisions.artifact.title"),
		chip: review.state === "pending" ? null : t(`decisions.artifact.chip.${review.state}`),
		rows: [
			{ key: "agent", label: t("decisions.artifact.label.agent"), value: review.agentId === null ? t("decisions.artifact.agent.main", { name: mainName }) : agentName(review.agentId) },
			{ key: "file", label: t("decisions.artifact.label.file"), value: typeof review.fileName === "string" && review.fileName ? review.fileName : review.artifactId },
			{ key: "part", label: t("decisions.artifact.label.part"), value: reviewPartText(review) },
			{ key: "findings", label: t("decisions.artifact.label.findings"), value: reviewFindingsText(review.summary) },
		],
		warning: reviewUnscannedText(review.summary),
		question: pending ? t("decisions.artifact.question") : null,
		outcome: reviewOutcomeText(review),
		pending,
		choices: [{ choice: "allow", label: t("decisions.artifact.allow"), cls: "ok" }, { choice: "deny", label: t("decisions.artifact.deny"), cls: "danger" }],
	};
}

/** The owner call of one click: the revision on screen and a fresh submissionId every time; null unless the hold still takes an answer. */
export function artifactReviewRequest(decision, choice, newId = () => crypto.randomUUID()) {
	const review = artifactReview(decision);
	if (!review || (choice !== "allow" && choice !== "deny")) return null;
	const actions = Array.isArray(decision.allowedActions) ? decision.allowedActions : [];
	if (review.state !== "pending" || !actions.includes("answer")) return null;
	return { method: "POST", path: `${ARTIFACT_HOLDS_PATH}/${encodeURIComponent(review.holdId)}`, headers: { "content-type": "application/json" },
		body: JSON.stringify({ choice, expectedRevision: review.revision, submissionId: newId() }) };
}

/**
 * What the hold route's answer means. 200 carries the review receipt (reviewState, revision, resumeState) and reads as
 * the outcome; every refusal is a sentence: 409 is a conflict with the latest state (the card reloads it), 401/403 mean
 * the gateway did not accept this browser as the owner, 503 owner_auth_unavailable means the action is not available
 * yet, 404 means the hold is gone, 0 is the network. Nothing here ever claims a success the gateway did not report.
 */
export function artifactReviewOutcome(status, body) {
	const code = record(body) && typeof body.error === "string" ? body.error : null;
	const refusal = (kind, line) => ({ ok: false, kind, revision: null, resumeState: null, line });
	if (status === 200 && record(body) && (body.reviewState === "allowed" || body.reviewState === "denied" || body.reviewState === "cancelled")) {
		const resumeState = typeof body.resumeState === "string" ? body.resumeState : "unknown";
		return { ok: true, kind: body.reviewState, revision: Number.isSafeInteger(body.revision) ? body.revision : null, resumeState,
			line: reviewOutcomeText({ state: body.reviewState, resumeState }) };
	}
	if (status === 0) return refusal("network", t("decisions.artifact.error.network"));
	if (status === 503 && code === "owner_auth_unavailable") return refusal("unavailable", t("decisions.artifact.error.unavailable"));
	if (status === 401 || status === 403) return refusal("owner", t("decisions.artifact.error.ownerRequired"));
	if (status === 404) return refusal("gone", t("decisions.artifact.error.gone"));
	if (status === 409) return refusal("conflict", t("decisions.artifact.error.conflict"));
	return refusal("failed", t("decisions.artifact.error.failed", { reason: code ?? `HTTP ${status}` }));
}
