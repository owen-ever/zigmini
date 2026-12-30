import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { DecisionCountersInfo, DecisionInfo } from "../../src/protocol.ts";
import { registerStrings, t } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { clearReferences, createReferences, planSend } from "../../web/reference.js";
import { withMode } from "../../web/sendmode.js";
import { held as securityHeld } from "./security-web.guards.ts";
import {
	actionMatchesDecision, askedWork, applyDecision, applyDetail, applyPage, applyUpdate, badgeCount, beginDetailLoad, beginPageReset, beginSubmit, buildRequest,
	beginDetailGeneration, composeResponse, confirmLatest, createInbox, decisionById, decisionForAction, decisionForCard, dropSocketSubmissions,
	endSocketActionSubmit, endSocketSubmit, endSubmit, failDetailLoad, finishDetailLoad, forgetDecision, interpretAnswerResponse, isReviewRequired,
	isSubmitting, isUnresolved, noteConflict, originalActionId, ownerAnswerRequired, originalChoices, presentation,
	pruneDetails, questionTitle, reference, sortedDecisions, speechTextForTurn, submitKey, canDismiss, dismissMode,
} from "../../web/decisions.js";

// The app.js hooks below read their texts through t(); the dictionary of web/index.html and web/app.js is registered once.
registerStrings(mainStrings);

const COUNTERS: DecisionCountersInfo = { pending: 2, submitted: 1, needsReview: 1, unresolved: 4, required: 4 };

function decision(patch: Partial<DecisionInfo> = {}): DecisionInfo {
	return {
		id: "d1", revision: 1, ownerConv: "main", scope: "conv:main", workId: null,
		sourceSessionPath: "/sessions/main.jsonl", sourceRequestId: "req-1", sourceCommandSeq: null,
		legacyActionId: "conv:main::req-1", method: "select", permission: false, required: true,
		payload: { title: "Choose", options: ["A", "B"] }, bindingState: "live", deadlineAt: null,
		status: "pending", submissionId: null, submissionRevision: null, submissionMode: null, answer: null,
		commandId: null, answerRoute: null, supersededBy: null, reason: null,
		createdAt: "2026-09-30T10:00:00.000Z", updatedAt: "2026-09-30T10:00:00.000Z", work: null,
		allowedActions: ["answer"], ...patch,
	};
}

const SUBMISSION_HOOKS = ["answer", "submitDecision", "settleSubmit"] as const;
/** The shared answering callers both surfaces use; absent from sources before the chat card reused the inbox controls. */
const SHARED_HOOKS = [...SUBMISSION_HOOKS, "submitDecisionForm", "reviewLatest", "formFor", "noteFor"] as const;

async function appSource(): Promise<string> {
	const commit = process.env.TASK26_APP_COMMIT;
	return commit
		? execFileSync("git", ["show", `${commit}:web/app.js`], {
			cwd: fileURLToPath(new URL("../../", import.meta.url)),
			encoding: "utf8",
		})
		: await Bun.file(new URL("../../web/app.js", import.meta.url)).text();
}

/** Exact complete top-level function bytes, so the real callers run against injected rendering and transport. */
async function appHooks(names: readonly string[]): Promise<string> {
	const source = await appSource();
	return names.map((name) => {
		const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
		const end = source.indexOf("\n}", start) + 2;
		if (start < 0 || end <= start) throw new Error(`complete ${name} hook not found`);
		return source.slice(start, end);
	}).join("\n");
}

async function submissionHooks() {
	return appHooks(SUBMISSION_HOOKS);
}

async function renderApprovalHarness({ resolved = null as unknown } = {}) {
	const controls = [{ disabled: false }, { disabled: false }];
	type StateNode = {
		textContent: string;
		role: string | null;
		setAttribute: (name: string, value: string) => void;
		replaceChildren: (value: string) => void;
		append: () => void;
	};
	const card = {
		className: "",
		dataset: {} as Record<string, string>,
		state: null as StateNode | null,
		classList: {
			contains: (name: string) => name === "resolved" && card.className.split(" ").includes(name),
		},
		querySelectorAll: (selector: string) => selector === "button, textarea, input" ? controls : [],
		querySelector: (selector: string) => selector === ".approval-state" ? card.state : null,
		appendChild: (node: StateNode) => {
			card.state = node;
		},
	};
	const body = {
		appendChild: (_node: unknown) => {},
		parentElement: { dataset: {} },
	};
	const loaded: string[] = [];
	const context = {
		t,
		sink: null,
		arrangeRows: () => {},
		agentName: "지그",
		cardRequests: new Map(),
		decisionForCard: () => null,
		document: { createElement: () => card },
		inbox: { state: {} },
		loadDecisionDetail: (id: string) => {
			loaded.push(id);
		},
		make: (_tag: string, _className: string, text = "") => {
			const node: StateNode = {
				textContent: text,
				role: null,
				setAttribute: (name, value) => {
					if (name === "role") node.role = value;
				},
				replaceChildren: (value) => {
					node.textContent = value;
				},
				append: () => {},
			};
			return node;
		},
		markResolved: () => {
			card.className = "approval resolved";
			card.state = {
				textContent: "legacy resolved",
				role: null,
				setAttribute: () => {},
				replaceChildren: () => {},
				append: () => {},
			};
			for (const control of controls) control.disabled = true;
		},
		// renderApproval draws its row through botRow (the speaker-named bot row, bug 284), not messageRow directly.
		botRow: () => body,
		renderCardBody: () => {},
		renderLegacyBody: () => {},
	};
	const source = await appHooks(["setCardState", "renderApproval"]);
	const renderApproval = new Function(...Object.keys(context), `${source}; return renderApproval;`)(...Object.values(context));
	renderApproval({ actionId: "legacy-action", decisionId: "canonical-id" }, resolved, "2026-10-02T00:00:00.000Z");
	return { card, controls, loaded };
}

async function cardStatusHarness(online: boolean) {
	const context = {
		t,
		inbox: { online },
		isUnresolved: (value: DecisionInfo) => ["pending", "submitted", "needs_review"].includes(value.status),
		waitReason: () => "waiting",
	};
	return new Function(...Object.keys(context), `${await appHooks(["cardStatus"])}; return cardStatus;`)(...Object.values(context)) as (
		value: DecisionInfo,
		presentation: { readonly kind: string },
		busy: boolean,
		review: boolean,
	) => string | null;
}

test("an explicit unloaded canonical card shows Loading despite historical resolution", async () => {
	// Given: history says the legacy action resolved, but canonical detail has not loaded.
	const harness = await renderApprovalHarness({ resolved: { answer: { value: "A" } } });

	// When: the explicit decision card renders before its detail GET completes.
	// Then: canonical uncertainty has an announced state, every control is inert, and history did not resolve the card.
	expect(harness.card.state?.role).toBe("status");
	expect(harness.card.state?.textContent.length).toBeGreaterThan(0);
	expect(harness.controls.every((control) => control.disabled)).toBe(true);
	expect(harness.loaded).toEqual(["canonical-id"]);
	expect(harness.card.classList.contains("resolved")).toBe(false);
});

test("terminal card truth outranks offline guidance while unresolved cards stay offline", async () => {
	const onlineStatus = await cardStatusHarness(true);
	const offlineStatus = await cardStatusHarness(false);
	const p = { kind: "terminal" };
	const terminal = [
		decision({ status: "delivered", allowedActions: [] }),
		decision({ status: "closed", bindingState: "closed", allowedActions: [] }),
		decision({ status: "closed", bindingState: "closed", supersededBy: "replacement", allowedActions: [] }),
		decision({ status: "closed", bindingState: "closed", reason: "no_longer_needed", allowedActions: [] }),
	];
	const onlineTerminal = terminal.map((value) => onlineStatus(value, p, false, false));
	const offlineTerminal = terminal.map((value) => offlineStatus(value, p, false, false));

	expect(offlineTerminal).toEqual(onlineTerminal);
	expect(offlineTerminal.every((value) => typeof value === "string" && value.length > 0)).toBe(true);
	expect(new Set(offlineTerminal).size).toBe(terminal.length);

	const unresolvedOnline = onlineStatus(decision(), { kind: "live" }, false, false);
	const unresolvedOffline = offlineStatus(decision(), { kind: "live" }, false, false);
	expect(unresolvedOnline).toBeNull();
	expect(typeof unresolvedOffline).toBe("string");
	expect(unresolvedOffline?.length).toBeGreaterThan(0);
	expect(unresolvedOffline).not.toBe(unresolvedOnline);
});

function aliasDecision(patch: Partial<DecisionInfo> = {}): DecisionInfo {
	return decision({
		id: "d-alias",
		revision: 2,
		sourceRequestId: "q1",
		legacyActionId: "action-alias",
		payload: { title: "Choice", options: ["A", "C"] },
		...patch,
	});
}

async function aliasAnswerHarness(inbox = createInbox()) {
	const sent: unknown[] = [];
	const fetches: Array<{ readonly url: string; readonly method: string; readonly body: unknown }> = [];
	const details: string[] = [];
	const cardStates: unknown[] = [];
	const events: unknown[] = [];
	const notes = new Map<string, { readonly text: string; readonly error: boolean }>();
	const appInbox = {
		state: inbox,
		online: true,
		forms: new Map(),
		notes,
		nodes: new Map(),
	};
	const context = {
		t,
		actionMatchesDecision,
		applyDecision,
		beginSubmit,
		buildRequest,
		composeResponse,
		decisionById,
		decisionForCard,
		endSubmit,
		forgetDecision,
		inbox: appInbox,
		interpretAnswerResponse,
		noteConflict,
		originalActionId,
		presentation,
		cardFor: () => ({ dataset: { decisionRevision: "2" } }),
		cardForDecision: () => null,
		renderCardBody: () => {},
		syncDecisionSurfaces: () => {},
		devLog: (_direction: string, event: unknown) => {
			events.push(event);
		},
		fetch: async (url: string, options: RequestInit = {}) => {
			const body = options.body === undefined ? null : JSON.parse(String(options.body));
			fetches.push({ url, method: options.method ?? "GET", body });
			return new Response(JSON.stringify(aliasDecision({
				revision: 3,
				status: "submitted",
				allowedActions: [],
			})), {
				status: 200,
				headers: { "content-type": "application/json", "x-test-boundary": "task26" },
			});
		},
		loadDecisionDetail: (id: string) => {
			details.push(id);
		},
		noteFor: (id: string, text: string | null, error = false) => {
			if (text) notes.set(id, { text, error });
			else notes.delete(id);
		},
		renderInboxItem: () => {},
		renderInboxList: () => {},
		renderInboxBadge: () => {}, tellLogo: () => {},
		send: (frame: unknown) => {
			sent.push(frame);
		},
		setCardBusy: () => {},
		setCardState: (_card: unknown, state: unknown) => {
			cardStates.push(state);
		},
		syncCard: () => {},
		submitKey,
		systemLine: () => {},
		ownerAnswerRequired,
	};
	const factory = new Function(...Object.keys(context), `${await submissionHooks()}; return {answer, submitDecision, settleSubmit};`);
	const functions = factory(...Object.values(context));
	return { ...functions, inbox: appInbox, sent, fetches, details, cardStates, events, notes };
}

const ALIAS_REQUEST = {
	actionId: "action-alias",
	method: "select",
	permission: false,
	title: "Choice",
	options: ["A", "C"],
};

test("a review-locked canonical alias acquires no slot and sends nothing", async () => {
	// Given: an id-less card is exactly bound to the latest canonical decision, which still requires review.
	const inbox = createInbox();
	const current = aliasDecision({ revision: 1 });
	applyDecision(inbox, current);
	buildRequest(inbox, current, "answer", { value: "A" }, () => "77777777-7777-4777-8777-777777777777");
	const latest = aliasDecision();
	noteConflict(inbox, current, latest);
	const harness = await aliasAnswerHarness(inbox);

	// When: the bound alias attempts a changed answer before confirmLatest.
	await harness.answer(ALIAS_REQUEST, { value: "C" });

	// Then: the complete shared handler observes canonical review authority before slot acquisition or transport.
	expect([...inbox.inflight]).toEqual([]);
	expect(harness.fetches).toEqual([]);
	expect(harness.sent).toEqual([]);
	expect(isReviewRequired(inbox, "d-alias")).toBe(true);
	expect(decisionById(inbox, "d-alias")?.revision).toBe(2);
	expect(harness.notes.get("d-alias")?.error).toBe(true);
});

test("an allowed canonical alias routes through the shared HTTP submission caller", async () => {
	const inbox = createInbox();
	applyDecision(inbox, aliasDecision());
	const harness = await aliasAnswerHarness(inbox);

	await harness.answer(ALIAS_REQUEST, { value: "C" });

	expect(harness.sent).toEqual([]);
	expect(harness.fetches).toHaveLength(1);
	expect(harness.fetches[0]).toMatchObject({
		url: "/api/decisions/d-alias/answer",
		method: "POST",
		body: { expectedRevision: 2, mode: "answer", response: { value: "C" } },
	});
	const body = harness.fetches[0]?.body;
	expect(typeof body === "object" && body !== null && "submissionId" in body && typeof body.submissionId).toBe("string");
	expect([...inbox.inflight]).toEqual([]);
	expect(decisionById(inbox, "d-alias")).toMatchObject({ revision: 3, status: "submitted" });
	expect(inbox.drafts.has("d-alias")).toBe(false);
});

test("only a genuinely unbound id-less card retains legacy input.action", async () => {
	const inbox = createInbox();
	const harness = await aliasAnswerHarness(inbox);

	await harness.answer({ ...ALIAS_REQUEST, actionId: "legacy-unbound" }, { value: "C" });

	expect([...inbox.inflight]).toEqual([["action:legacy-unbound", "ws"]]);
	expect(harness.fetches).toEqual([]);
	expect(harness.sent).toEqual([{
		type: "input.action",
		conv: undefined,
		data: { actionId: "legacy-unbound", value: "C" },
	}]);
});

test("explicit unloaded and ambiguous aliases never fall back to legacy send", async () => {
	const explicitHarness = await aliasAnswerHarness(createInbox());
	await explicitHarness.answer({ ...ALIAS_REQUEST, decisionId: "d-unloaded" }, { value: "C" });
	expect(explicitHarness.details).toEqual(["d-unloaded"]);
	expect([...explicitHarness.inbox.state.inflight]).toEqual([]);
	expect(explicitHarness.fetches).toEqual([]);
	expect(explicitHarness.sent).toEqual([]);

	const ambiguous = createInbox();
	applyDecision(ambiguous, aliasDecision({ id: "d-alias-1" }));
	applyDecision(ambiguous, aliasDecision({ id: "d-alias-2" }));
	const ambiguousHarness = await aliasAnswerHarness(ambiguous);
	await ambiguousHarness.answer(ALIAS_REQUEST, { value: "C" });
	expect([...ambiguous.inflight]).toEqual([]);
	expect(ambiguousHarness.fetches).toEqual([]);
	expect(ambiguousHarness.sent).toEqual([]);
});

test("alias and inbox callers contend for the actual shared HTTP slot", async () => {
	const inbox = createInbox();
	const current = aliasDecision();
	applyDecision(inbox, current);
	buildRequest(inbox, current, "answer", { value: "C" }, () => "88888888-8888-4888-8888-888888888888");
	expect(beginSubmit(inbox, current.id, "http")).toBe(true);
	const harness = await aliasAnswerHarness(inbox);

	await harness.answer(ALIAS_REQUEST, { value: "C" });

	expect(harness.fetches).toEqual([]);
	expect(harness.sent).toEqual([]);
	expect([...inbox.inflight]).toEqual([["d-alias", "http"]]);
});

type PlannedResponse = { readonly status: number; readonly body: unknown };

/** The shared controls of the chat card and the inbox over the real callers; rendering and transport are injected. */
async function sharedControlsHarness({ inbox = createInbox(), online = true, responses = [] as PlannedResponse[] } = {}) {
	const fetches: Array<{ readonly url: string; readonly method: string; readonly body: Record<string, unknown> | null }> = [];
	const synced: string[] = [];
	const notes = new Map<string, { readonly text: string; readonly error: boolean }>();
	const appInbox = { state: inbox, online, forms: new Map(), notes, nodes: new Map() };
	const context = {
		t,
		applyDecision,
		beginSubmit,
		buildRequest,
		composeResponse,
		confirmLatest,
		decisionById,
		endSubmit,
		forgetDecision,
		inbox: appInbox,
		interpretAnswerResponse,
		noteConflict,
		cardForDecision: () => null,
		devLog: () => {},
		fetch: async (url: string, options: RequestInit = {}) => {
			const body = options.body === undefined ? null : JSON.parse(String(options.body)) as Record<string, unknown>;
			fetches.push({ url, method: options.method ?? "GET", body });
			const planned = responses.shift();
			if (!planned) throw new TypeError("unplanned transport");
			return new Response(JSON.stringify(planned.body), { status: planned.status, headers: { "content-type": "application/json" } });
		},
		renderInboxList: () => {},
		renderInboxBadge: () => {}, tellLogo: () => {},
		setCardState: () => {},
		syncDecisionSurfaces: (decision: DecisionInfo) => {
			synced.push(decision.id);
		},
		ownerAnswerRequired,
	};
	const names = ["submitDecisionForm", "reviewLatest", "formFor", "submitDecision", "settleSubmit"];
	const factory = new Function(...Object.keys(context), `${await appHooks(SHARED_HOOKS)}; return {${names.join(",")}};`);
	const functions = factory(...Object.values(context)) as {
		readonly submitDecisionForm: (decision: DecisionInfo, mode: string) => Promise<void>;
		readonly reviewLatest: (decision: DecisionInfo) => void;
		readonly formFor: (decision: DecisionInfo) => {
			value?: string; confirmed?: boolean; answers: Record<string, { selected: string[]; text: string }>; comment: string;
		};
		readonly submitDecision: (id: string, mode: string, response?: unknown) => Promise<void>;
		readonly settleSubmit: (decision: DecisionInfo, result: unknown) => void;
	};
	return { ...functions, inbox: appInbox, fetches, synced, notes };
}

test("offline and still-loading decisions send nothing from either surface", async () => {
	// Given: the shared form holds a complete answer but the connection is gone.
	const inbox = createInbox();
	const live = decision();
	applyDecision(inbox, live);
	const offline = await sharedControlsHarness({ inbox, online: false });
	offline.formFor(live).value = "A";

	// When: the shared submit runs while offline.
	await offline.submitDecisionForm(live, "answer");

	// Then: no transport, no slot, and the shared error note for both surfaces.
	expect(offline.fetches).toEqual([]);
	expect([...inbox.inflight]).toEqual([]);
	expect(offline.notes.get("d1")?.error).toBe(true);

	// Given/When: an explicit modern card whose decision has not loaded answers.
	const loading = await aliasAnswerHarness(createInbox());
	await loading.answer({ ...ALIAS_REQUEST, decisionId: "d-loading" }, { value: "A" });

	// Then: only the detail load starts; nothing is posted or sent.
	expect(loading.details).toEqual(["d-loading"]);
	expect(loading.fetches).toEqual([]);
	expect(loading.sent).toEqual([]);
});

test("a 409 keeps the lost answer for reference, locks both surfaces, and the explicit review requires a fresh request", async () => {
	// Given: a live decision answered A from the shared form while another client already moved it to revision 2.
	const inbox = createInbox();
	const current = decision();
	applyDecision(inbox, current);
	const latest = decision({ revision: 2, payload: { title: "Choose again", options: ["A", "C"] } });
	const harness = await sharedControlsHarness({
		inbox,
		responses: [
			{ status: 409, body: { error: "decision_conflict", decision: latest } },
			{ status: 200, body: decision({ revision: 3, status: "submitted", allowedActions: [] }) },
		],
	});
	harness.formFor(current).value = "A";

	// When: the conflicting submit settles.
	await harness.submitDecisionForm(current, "answer");

	// Then: the losing answer is a read-only reference, the draft is cleared, and both surfaces are review-locked.
	const first = harness.fetches[0]?.body;
	expect(first).toMatchObject({ expectedRevision: 1, mode: "answer", response: { value: "A" } });
	expect(reference(inbox, latest)).toEqual({ revision: 1, mode: "answer", response: { value: "A" } });
	expect(isReviewRequired(inbox, "d1")).toBe(true);
	expect(harness.inbox.forms.has("d1")).toBe(false);
	expect(decisionById(inbox, "d1")?.revision).toBe(2);
	expect(harness.synced.filter((id) => id === "d1").length).toBeGreaterThan(0);

	// When: a changed answer is attempted before the review.
	const reviewed = decisionById(inbox, "d1");
	if (!reviewed) throw new Error("latest decision missing");
	harness.formFor(reviewed).value = "C";
	await harness.submitDecisionForm(reviewed, "answer");

	// Then: nothing is posted and the error note stays shared.
	expect(harness.fetches).toHaveLength(1);
	expect([...inbox.inflight]).toEqual([]);
	expect(harness.notes.get("d1")?.error).toBe(true);

	// When: the explicit latest review runs from either surface.
	harness.reviewLatest(reviewed);

	// Then: the lock, reference, note and editable selection are gone; a fresh answer mints a new request identity.
	expect(isReviewRequired(inbox, "d1")).toBe(false);
	expect(reference(inbox, reviewed)).toBeNull();
	expect(harness.notes.has("d1")).toBe(false);
	expect(harness.inbox.forms.has("d1")).toBe(false);
	harness.formFor(reviewed).value = "C";
	await harness.submitDecisionForm(reviewed, "answer");
	const second = harness.fetches[1]?.body;
	expect(second).toMatchObject({ expectedRevision: 2, mode: "answer", response: { value: "C" } });
	expect(second?.submissionId).not.toBe(first?.submissionId);
	expect(decisionById(inbox, "d1")).toMatchObject({ revision: 3, status: "submitted" });
});

test("an expired permission offers no answer form and its renewed request carries no old approval", async () => {
	// Given: an expired permission whose earlier answer was Allow once.
	const inbox = createInbox();
	const permission = decision({
		id: "p1", permission: true, bindingState: "expired", allowedActions: ["request_permission", "recheck"],
		payload: { title: "권한 요청: bash", options: ["Allow once", "Allow always", "Deny"] },
		answer: { value: "Allow once" },
	});
	applyDecision(inbox, permission);
	const harness = await sharedControlsHarness({
		inbox,
		responses: [{ status: 200, body: decision({ id: "p1", revision: 2, status: "submitted", allowedActions: [] }) }],
	});

	// When: the shared control request runs.
	expect(presentation(permission)).toMatchObject({ kind: "permission", mode: "request_permission", form: false });
	await harness.submitDecisionForm(permission, "request_permission");

	// Then: the request is control-only; no response field resumes the old approval.
	expect(harness.fetches).toHaveLength(1);
	const body = harness.fetches[0]?.body ?? null;
	expect(body).toMatchObject({ expectedRevision: 1, mode: "request_permission" });
	expect(body !== null && "response" in body).toBe(false);
});

test("a replacement decision starts with an empty shared draft while the replaced one takes no answer", async () => {
	// Given: the replaced decision's draft holds a selection.
	const inbox = createInbox();
	const old = decision({ id: "d-old", revision: 3, status: "closed", bindingState: "closed", supersededBy: "d-new", allowedActions: [] });
	const replacement = decision({ id: "d-new", sourceRequestId: "req-2", legacyActionId: null, bindingState: "closed", reason: "report_only", allowedActions: ["resume", "recheck"] });
	applyDecision(inbox, old);
	applyDecision(inbox, replacement);
	const harness = await sharedControlsHarness({ inbox });
	harness.formFor(decision({ id: "d-old" })).value = "A";

	// When/Then: the replacement's own draft is empty and the replaced decision has no answering mode.
	expect(harness.formFor(replacement).value).toBeUndefined();
	expect(presentation(old).mode).toBeNull();
	expect(presentation(replacement)).toMatchObject({ kind: "resume", mode: "resume", form: true });
});

test("a required grouped question posts nothing from the shared form until every required answer is given", async () => {
	// Given: two required questions with only the first answered in the shared draft.
	const inbox = createInbox();
	const group = decision({
		method: "question",
		payload: {
			title: "Choose", questions: [
				{ id: "q1", question: "One", options: [{ label: "A" }] },
				{ id: "q2", question: "Two", options: [{ label: "B" }] },
			],
		},
	});
	applyDecision(inbox, group);
	const harness = await sharedControlsHarness({
		inbox,
		responses: [{ status: 200, body: decision({ revision: 2, status: "submitted", allowedActions: [] }) }],
	});
	harness.formFor(group).answers = { q1: { selected: ["A"], text: "" } };

	// When: the incomplete submit runs, then the completed one.
	await harness.submitDecisionForm(group, "answer");
	expect(harness.fetches).toEqual([]);
	expect([...inbox.inflight]).toEqual([]);
	expect(harness.notes.get("d1")?.error).toBe(true);
	harness.formFor(group).answers.q2 = { selected: ["B"], text: "" };
	await harness.submitDecisionForm(group, "answer");

	// Then: exactly one complete grouped request leaves.
	expect(harness.fetches).toHaveLength(1);
	expect(harness.fetches[0]?.body).toMatchObject({ mode: "answer", response: { answers: { q1: { selected: ["A"] }, q2: { selected: ["B"] } } } });
});

test("the ordinary composer sends conversation text, never a decision answer", async () => {
	// Given: the real composer sender over an injected socket, with text typed into the input.
	const sent: unknown[] = [];
	const context = {
		t,
		state: { sessionTransitions: new Set<string>(), current: "main" },
		els: { input: { value: "  답변 아님: A  ", style: { height: "" } } },
		attach: { items: [] },
		documents: { composing: false },
		refs: { state: createReferences() },
		planSend,
		withMode,
		sendModes: { render: () => {} },
		clearReferences,
		renderReferences: () => {},
		cancelAutoSend: () => {},
		scrollToBottom: () => {},
		parseOptionCommand: () => null,
		applyOptionCommand: () => {},
		sendWithImages: () => {},
		send: (frame: unknown) => {
			sent.push(frame);
			return true;
		},
	};
	const sendText = new Function(...Object.keys(context), `${await appHooks(["endComposition", "sendText"])}; return sendText;`)(...Object.values(context));

	// When: the composer submits.
	sendText();

	// Then: exactly one input.text frame for the conversation, and nothing decision-shaped.
	expect(sent).toEqual([{ type: "input.text", conv: "main", data: { text: "답변 아님: A" } }]);
});

test("an item leaving the inbox page keeps the shared draft its mounted chat card still answers", async () => {
	// Given: a reset page dropped three decisions that each had an inbox node, a shared draft and a note;
	// only d-card (still unresolved) and d-done (delivered) have a mounted chat card.
	const inbox = createInbox();
	const open = decision({ id: "d-card" });
	applyDecision(inbox, open);
	applyDecision(inbox, decision({ id: "d-gone", sourceRequestId: "req-2", legacyActionId: "conv:main::req-2" }));
	applyDecision(inbox, decision({ id: "d-done", sourceRequestId: "req-3", legacyActionId: "conv:main::req-3" }));
	applyDecision(inbox, decision({ id: "d-done", sourceRequestId: "req-3", legacyActionId: "conv:main::req-3", revision: 2, status: "delivered", allowedActions: [] }));
	const counterEpoch = beginPageReset(inbox);
	applyPage(inbox, { decisions: [], nextCursor: null, counters: COUNTERS }, { reset: true, counterEpoch });
	const removed: string[] = [];
	const ids = ["d-card", "d-gone", "d-done"];
	const appInbox = {
		state: inbox,
		nodes: new Map(ids.map((id) => [id, { remove: () => removed.push(id) }])),
		forms: new Map(ids.map((id) => [id, { key: "k", value: "A", confirmed: undefined, answers: {}, comment: "" }])),
		notes: new Map(ids.map((id) => [id, { text: "note", error: true }])),
		dismissing: new Set(ids),
		reviewed: new Map(),
		list: { querySelector: () => null, append: () => {}, children: [], insertBefore: () => {} },
		foot: { hidden: false },
	};
	const mounted = new Set(["d-card", "d-done"]);
	const context = {
		t,
		inbox: appInbox,
		decisionById,
		isUnresolved,
		sortedDecisions,
		cardForDecision: (id: string) => (mounted.has(id) ? {} : null),
		make: () => ({ textContent: "" }),
		renderInboxItem: () => {
			throw new Error("no item is listed");
		},
		// The side column shows the same list.
		renderSide: () => {},
	};
	const renderInboxList = new Function(...Object.keys(context), `${await appHooks(["renderInboxList"])}; return renderInboxList;`)(...Object.values(context));

	// When: the list re-renders without them.
	renderInboxList();

	// Then: every node leaves the list; only the unresolved decision a mounted card still answers keeps its draft and note.
	expect(removed.sort()).toEqual(["d-card", "d-done", "d-gone"]);
	expect(decisionById(inbox, "d-card")).toEqual(open);
	expect(appInbox.forms.get("d-card")?.value).toBe("A");
	expect(appInbox.notes.has("d-card")).toBe(true);
	expect(appInbox.forms.has("d-gone")).toBe(false);
	expect(appInbox.notes.has("d-gone")).toBe(false);
	expect(appInbox.forms.has("d-done")).toBe(false);
	expect(appInbox.notes.has("d-done")).toBe(false);
});

test("same-revision events refresh global counters while decision bodies still require a higher revision", () => {
	const inbox = createInbox();
	expect(applyUpdate(inbox, { decision: decision(), counters: COUNTERS })).toEqual({ changed: true, removed: false });
	expect(inbox.counters).toEqual(COUNTERS);
	const fresh = { ...COUNTERS, pending: 1, needsReview: 0, unresolved: 2 };
	expect(applyUpdate(inbox, { decision: decision({ revision: 1, status: "needs_review" }), counters: fresh })).toEqual({ changed: false, removed: false });
	expect(inbox.items.get("d1")?.status).toBe("pending");
	expect(inbox.counters).toEqual(fresh);
	expect(applyDecision(inbox, decision({ revision: 3, status: "delivered" }))).toEqual({ changed: true, removed: true });
	expect(inbox.items.has("d1")).toBe(false);
	expect(applyDecision(inbox, decision({ revision: 2, status: "submitted" }))).toEqual({ changed: false, removed: false });
	expect(inbox.items.has("d1")).toBe(false);
});

test("a newer terminal event outside page one keeps its counters when an older reset response arrives", () => {
	const inbox = createInbox();
	const requestCounterEpoch = inbox.counterEpoch;
	const terminalCounters = { ...COUNTERS, pending: 1, submitted: 0, needsReview: 0, unresolved: 1, required: 1 };
	applyUpdate(inbox, {
		decision: decision({ id: "page2", revision: 2, status: "delivered", allowedActions: [] }),
		counters: terminalCounters,
	});
	applyPage(inbox, {
		decisions: [decision({ id: "page1" })],
		counters: { ...COUNTERS, pending: 9, unresolved: 9, required: 9 },
		nextCursor: "older",
	}, { reset: true, counterEpoch: requestCounterEpoch });
	expect(inbox.revisions.get("page2")).toBe(2);
	expect(inbox.items.has("page2")).toBe(false);
	expect(inbox.counters).toEqual(terminalCounters);
});

test("a stale reset page cannot resurrect a decision resolved while that page was loading", () => {
	const inbox = createInbox();
	applyDecision(inbox, decision({ id: "page1" }));
	const requestCounterEpoch = beginPageReset(inbox);
	applyUpdate(inbox, {
		decision: decision({ id: "page1", revision: 2, status: "delivered", allowedActions: [] }),
		counters: { ...COUNTERS, pending: 1, unresolved: 1, required: 1 },
	});
	applyPage(inbox, {
		decisions: [decision({ id: "page1", revision: 1 })],
		counters: COUNTERS,
		nextCursor: null,
	}, { reset: true, counterEpoch: requestCounterEpoch });
	expect(inbox.revisions.get("page1")).toBe(2);
	expect(inbox.items.has("page1")).toBe(false);
	expect(decisionById(inbox, "page1")?.status).toBe("delivered");
});

test("a reset page preserves a pending decision touched after the request started", () => {
	// Given: d-existing was loaded before the reset request started.
	const inbox = createInbox();
	applyDecision(inbox, decision({ id: "d-existing", legacyActionId: "action-existing" }));
	const requestCounterEpoch = beginPageReset(inbox);

	// When: d-late arrives while the older page is in flight, then that page omits it.
	const touchedCounters = { ...COUNTERS, pending: 2, submitted: 0, needsReview: 0, unresolved: 2, required: 2 };
	applyUpdate(inbox, {
		decision: decision({ id: "d-late", legacyActionId: "action-late" }),
		counters: touchedCounters,
	});
	applyPage(inbox, {
		decisions: [decision({ id: "d-existing", legacyActionId: "action-existing" })],
		counters: { ...COUNTERS, pending: 1, unresolved: 1, required: 1 },
		nextCursor: null,
	}, { reset: true, counterEpoch: requestCounterEpoch });

	// Then: the event-touched decision and its action mapping/counters remain canonical.
	expect(inbox.items.get("d-late")?.revision).toBe(1);
	expect(decisionForAction(inbox, "action-late")?.id).toBe("d-late");
	expect(inbox.counters).toEqual(touchedCounters);

	// When: the canonical event later delivers d-late.
	applyUpdate(inbox, {
		decision: decision({ id: "d-late", revision: 2, legacyActionId: "action-late", status: "delivered", allowedActions: [] }),
		counters: { ...touchedCounters, pending: 1, unresolved: 1, required: 1 },
	});

	// Then: unresolved membership ends, while the mounted card's canonical detail remains.
	expect(inbox.items.has("d-late")).toBe(false);
	expect(decisionById(inbox, "d-late")).toMatchObject({ revision: 2, status: "delivered" });
});

test("a reset page replaces the loaded set but keeps a locally newer revision; later pages merge", () => {
	const inbox = createInbox();
	applyPage(inbox, {
		decisions: [decision({ id: "old", createdAt: "2026-09-29T00:00:00.000Z" })],
		counters: COUNTERS, nextCursor: null,
	});
	applyDecision(inbox, decision({ id: "d1", revision: 5, status: "needs_review", allowedActions: ["recheck"] }));
	applyPage(inbox, {
		decisions: [decision({ id: "d1", revision: 4 }), decision({ id: "d2", createdAt: "2026-09-30T11:00:00.000Z" })],
		counters: { ...COUNTERS, pending: 1 }, nextCursor: "c1",
	}, { reset: true });
	expect(sortedDecisions(inbox).map((d: DecisionInfo) => d.id)).toEqual(["d2", "d1"]);
	expect(inbox.items.get("d1")?.revision).toBe(5);
	expect(inbox.items.has("old")).toBe(false);
	expect(inbox.nextCursor).toBe("c1");
	expect(inbox.counters?.pending).toBe(1);
	applyPage(inbox, { decisions: [decision({ id: "d0", createdAt: "2026-09-28T00:00:00.000Z" })], counters: COUNTERS, nextCursor: null });
	expect(sortedDecisions(inbox).map((d: DecisionInfo) => d.id)).toEqual(["d2", "d1", "d0"]);
	expect(inbox.nextCursor).toBeNull();
	expect(inbox.loaded).toBe(true);
});

test("the badge counts pending plus needs_review from server counters, not from loaded items", () => {
	expect(badgeCount(null)).toBe(0);
	expect(badgeCount(COUNTERS)).toBe(3);
	const inbox = createInbox();
	applyPage(inbox, { decisions: [], counters: { ...COUNTERS, pending: 40, needsReview: 2 }, nextCursor: "more" });
	expect(badgeCount(inbox.counters)).toBe(42);
	expect(inbox.items.size).toBe(0);
});

test("presentation follows allowedActions: live answers, expired ordinary resumes, expired permission only requests anew", () => {
	expect(presentation(decision())).toMatchObject({ kind: "live", mode: "answer", form: true, recheck: false });
	expect(presentation(decision({ bindingState: "expired", allowedActions: ["resume", "recheck"] })))
		.toMatchObject({ kind: "resume", mode: "resume", form: true, recheck: true });
	expect(presentation(decision({ permission: true, bindingState: "expired", allowedActions: ["request_permission", "recheck"] })))
		.toMatchObject({ kind: "permission", mode: "request_permission", form: false, recheck: true });
	expect(presentation(decision({ bindingState: "unknown", status: "needs_review", allowedActions: ["recheck"] })))
		.toMatchObject({ kind: "recheck", mode: "recheck", form: false, recheck: false });
	expect(presentation(decision({ status: "submitted", allowedActions: [] }))).toMatchObject({ kind: "submitted", mode: null, form: false });
	expect(presentation(decision({
		workId: "w1", scope: "work:w1", allowedActions: [],
		work: { id: "w1", title: "job", status: "completed", statusReason: null },
	}))).toMatchObject({ kind: "terminal", mode: null, form: false, terminal: true });
});

test("responses are typed per method and grouped questions need every required answer", () => {
	expect(composeResponse(decision(), { value: "B" })).toEqual({ ok: true, response: { value: "B" } });
	expect(composeResponse(decision(), { value: "Z" })).toMatchObject({ ok: false, reason: "incomplete" });
	expect(composeResponse(decision({ method: "confirm", payload: { title: "Sure?" } }), { confirmed: false })).toEqual({ ok: true, response: { confirmed: false } });
	expect(composeResponse(decision({ method: "input", payload: { title: "Name" } }), { value: "x" })).toEqual({ ok: true, response: { value: "x" } });
	const group = decision({
		method: "question",
		payload: {
			title: "Q", questions: [
				{ id: "q1", question: "First", multiSelect: false, options: [{ label: "A" }, { label: "B" }] },
				{ id: "q2", question: "Second", multiSelect: true, options: [{ label: "C" }, { label: "D" }] },
				{ id: "q3", question: "Optional", required: false, options: [{ label: "E" }] },
			],
		},
	});
	expect(composeResponse(group, { answers: { q1: { selected: ["A"] } }, comment: "later" })).toMatchObject({ ok: false, reason: "incomplete", questionId: "q2" });
	expect(composeResponse(group, { comment: "only" })).toMatchObject({ ok: false, reason: "incomplete" });
	expect(composeResponse(group, { answers: { q1: { selected: ["A", "B"] }, q2: { selected: ["C"] } } })).toMatchObject({ ok: false, questionId: "q1" });
	expect(composeResponse(group, { answers: { q1: { selected: ["A"] }, q2: { selected: ["C", "D", "C"], text: " note " } }, comment: " ok " }))
		.toEqual({ ok: true, response: { answers: { q1: { selected: ["A"] }, q2: { selected: ["C", "D"], text: "note" } }, comment: "ok" } });
	expect(composeResponse(group, { answers: { q1: { selected: [] , text: "typed" }, q2: { selected: ["D"] }, q3: { selected: ["E"] } } }))
		.toEqual({ ok: true, response: { answers: { q1: { selected: [], text: "typed" }, q2: { selected: ["D"] }, q3: { selected: ["E"] } } } });
	expect(composeResponse(decision({ method: "unknown" }), {})).toMatchObject({ ok: false, reason: "unsupported" });
});

test("an item that takes no answer still carries its saved questions, options and descriptions for the inbox to show", () => {
	const scope = { id: "scope", header: "범위", question: "어디까지 진행할까요?", options: [{ label: "MVP", description: "핵심 기능만" }, { label: "전체" }], multiSelect: false };
	const lang = { id: "lang", question: "어느 언어까지 번역할까요?", options: [{ label: "영어" }, { label: "일본어" }], multiSelect: true, required: false };
	const stale = decision({
		method: "question", status: "needs_review", bindingState: "unknown", allowedActions: ["recheck"],
		payload: { title: "범위 · 어느 언어까지 번역할까요?", detail: "", options: [], questions: [scope, lang] },
	});
	expect(presentation(stale).form).toBe(false);
	expect(originalChoices(stale)).toEqual([
		{ title: questionTitle(scope), parts: { header: "범위", text: "어디까지 진행할까요?", hints: "" }, options: [{ label: "MVP", description: "핵심 기능만" }, { label: "전체", description: "" }] },
		{ title: questionTitle(lang), parts: { header: "", text: "어느 언어까지 번역할까요?", hints: t("decisions.question.multi") + t("decisions.question.optional") }, options: [{ label: "영어", description: "" }, { label: "일본어", description: "" }] },
	]);
	// the line names the header and the question; the multi-select and optional hints extend it
	expect(questionTitle(scope).startsWith("[범위] 어디까지 진행할까요?")).toBe(true);
	expect(questionTitle(lang).startsWith("어느 언어까지 번역할까요?")).toBe(true);
	expect(questionTitle(lang).length).toBeGreaterThan(questionTitle({ ...lang, multiSelect: false, required: true }).length);
	// an expired permission keeps its original options (never offered as buttons again), a confirm its two answers
	const permission = decision({ permission: true, bindingState: "expired", allowedActions: ["request_permission", "recheck"], payload: { title: "권한 요청: bash", options: ["Allow once", "Deny"] } });
	expect(presentation(permission).form).toBe(false);
	expect(originalChoices(permission)).toEqual([{ title: "", options: [{ label: "Allow once", description: "" }, { label: "Deny", description: "" }] }]);
	expect(originalChoices(decision({ method: "confirm", payload: { title: "초기화할까요?" } }))[0]?.options).toHaveLength(2);
	// free text has no choices; a question card without questions shows nothing rather than an empty block
	expect(originalChoices(decision({ method: "input", payload: { title: "이름?" } }))).toEqual([]);
	expect(originalChoices(decision({ method: "question", payload: { title: "x" } }))).toEqual([]);
	expect(originalChoices(decision({ payload: null }))).toEqual([]);
});

test("a chat card binds only to a decision revision that displays the same question", () => {
	const action = {
		method: "select", permission: false, title: "Choose", detail: "", options: ["A", "B"], questions: [],
	};
	expect(actionMatchesDecision(action, decision())).toBe(true);
	expect(actionMatchesDecision(action, decision({
		revision: 2,
		payload: { title: "Choose again", detail: "", options: ["C", "D"] },
	}))).toBe(false);
});

test("an uncertain retry preserves its exact original request after presentation changes", () => {
	const inbox = createInbox();
	const ids = [
		"11111111-1111-4111-8111-111111111111",
		"22222222-2222-4222-8222-222222222222",
		"33333333-3333-4333-8333-333333333333",
		"44444444-4444-4444-8444-444444444444",
	];
	const next = () => {
		const id = ids.shift();
		if (id === undefined) throw new Error("test UUID fixture exhausted");
		return id;
	};
	const first = buildRequest(inbox, decision(), "answer", { value: "A" }, next);
	expect(first).toEqual({ expectedRevision: 1, submissionId: "11111111-1111-4111-8111-111111111111", mode: "answer", response: { value: "A" } });
	expect(buildRequest(inbox, decision(), "answer", { value: "A" }, next)).toEqual(first);
	const expired = decision({ revision: 2, status: "needs_review", bindingState: "expired", allowedActions: ["resume", "recheck"] });
	const expiredMode = presentation(expired).mode;
	expect(expiredMode).toBe("resume");
	if (expiredMode !== "resume") return;
	expect(buildRequest(inbox, expired, expiredMode, { value: "A" }, next)).toEqual(first);
	expect(buildRequest(inbox, expired, expiredMode, { value: "B" }, next)).toBeNull();
	expect(isReviewRequired(inbox, expired.id)).toBe(true);
	expect(confirmLatest(inbox, expired.id)).toBe(true);
	const reviewed = buildRequest(inbox, expired, expiredMode, { value: "B" }, next);
	expect(reviewed).toEqual({
		expectedRevision: 2,
		submissionId: "22222222-2222-4222-8222-222222222222",
		mode: "resume",
		response: { value: "B" },
	});
	const control = buildRequest(createInbox(), decision({ id: "permission", permission: true, bindingState: "expired" }), "request_permission", undefined, next);
	expect(control).toEqual({ expectedRevision: 1, submissionId: "33333333-3333-4333-8333-333333333333", mode: "request_permission" });
	expect(control && "response" in control).toBe(false);
});

test("detail loads are generation-scoped, identity-exact, and do not change page counters or membership", () => {
	// Given: server counters and one pending detail request in generation 7.
	const inbox = createInbox();
	inbox.counters = COUNTERS;
	expect(beginDetailGeneration(inbox, 7)).toBe(true);
	expect(beginDetailLoad(inbox, "detail-only", 7)).toBe(true);
	expect(beginDetailLoad(inbox, "detail-only", 7)).toBe(false);

	// When: a mismatched response arrives, then an explicit retry returns the requested decision.
	expect(finishDetailLoad(inbox, "detail-only", 7, decision({ id: "wrong" }))).toEqual({
		accepted: false,
		changed: false,
		reason: "mismatch",
	});
	expect(inbox.detailFailures.has("detail-only")).toBe(true);
	expect(beginDetailLoad(inbox, "detail-only", 7)).toBe(true);
	const detail = decision({
		id: "detail-only",
		revision: 4,
		bindingState: "expired",
		allowedActions: ["resume"],
	});
	expect(finishDetailLoad(inbox, "detail-only", 7, detail)).toEqual({ accepted: true, changed: true, reason: null });

	// Then: the canonical detail can build a resume, without entering paged membership or changing counters.
	expect(decisionById(inbox, "detail-only")).toEqual(detail);
	expect(inbox.items.has("detail-only")).toBe(false);
	expect(inbox.counters).toEqual(COUNTERS);
	const loaded = decisionById(inbox, "detail-only");
	expect(loaded).not.toBeNull();
	if (!loaded) return;
	expect(buildRequest(inbox, loaded, "resume", { value: "A" }, () => "55555555-5555-4555-8555-555555555555"))
		.toEqual({
			expectedRevision: 4,
			submissionId: "55555555-5555-4555-8555-555555555555",
			mode: "resume",
			response: { value: "A" },
		});
});

test("a newer detail generation supersedes the old request and explicit modern IDs never use legacy aliases", () => {
	const inbox = createInbox();
	const legacy = decision({ id: "legacy", legacyActionId: "same-action" });
	applyDecision(inbox, legacy);

	expect(decisionForCard(inbox, { actionId: "same-action", decisionId: "modern-unloaded" })).toBeNull();
	expect(decisionForCard(inbox, { actionId: "same-action" })?.id).toBe("legacy");
	expect(beginDetailGeneration(inbox, 8)).toBe(true);
	expect(beginDetailLoad(inbox, "modern-unloaded", 8)).toBe(true);
	expect(beginDetailGeneration(inbox, 9)).toBe(true);
	expect(beginDetailLoad(inbox, "modern-unloaded", 9)).toBe(true);
	expect(finishDetailLoad(inbox, "modern-unloaded", 8, decision({ id: "modern-unloaded" }))).toEqual({
		accepted: false,
		changed: false,
		reason: "stale",
	});
	expect(failDetailLoad(inbox, "modern-unloaded", 8)).toBe(false);
	expect(failDetailLoad(inbox, "modern-unloaded", 9)).toBe(true);
});

test("detail-only decisions survive page resets while referenced or in flight and prune after release", () => {
	const inbox = createInbox();
	const detail = decision({ id: "mounted-detail", revision: 2, status: "delivered", allowedActions: [] });
	applyDetail(inbox, detail);
	beginSubmit(inbox, detail.id, "http");

	const requestCounterEpoch = beginPageReset(inbox);
	applyPage(inbox, { decisions: [], counters: COUNTERS, nextCursor: null }, { reset: true, counterEpoch: requestCounterEpoch });
	pruneDetails(inbox, new Set());
	expect(decisionById(inbox, detail.id)).toEqual(detail);

	endSubmit(inbox, detail.id);
	pruneDetails(inbox, new Set([detail.id]));
	expect(decisionById(inbox, detail.id)).toEqual(detail);
	pruneDetails(inbox, new Set());
	expect(decisionById(inbox, detail.id)).toBeNull();
	expect(inbox.revisions.get(detail.id)).toBe(2);
});

test("equal revisions rehydrate pruned bodies without replacing an existing canonical body", () => {
	// Given: a terminal detail body was pruned while its revision tombstone remained.
	const detailInbox = createInbox();
	const terminal = decision({ revision: 2, status: "delivered", allowedActions: [] });
	applyDetail(detailInbox, terminal);
	pruneDetails(detailInbox, new Set());
	expect(decisionById(detailInbox, terminal.id)).toBeNull();
	expect(detailInbox.revisions.get(terminal.id)).toBe(2);

	// When: the exact current detail returns again.
	expect(applyDetail(detailInbox, terminal)).toEqual({ changed: true, removed: false });

	// Then: the missing body is restored, but a lower or conflicting equal body cannot replace it.
	expect(decisionById(detailInbox, terminal.id)).toEqual(terminal);
	expect(applyDetail(detailInbox, decision({ revision: 1 }))).toEqual({ changed: false, removed: false });
	expect(applyDetail(detailInbox, decision({ revision: 2, payload: { title: "Wrong", options: ["C"] } })))
		.toEqual({ changed: false, removed: false });
	expect(decisionById(detailInbox, terminal.id)).toEqual(terminal);

	// Given/When: an unresolved page body returns at its retained revision after pruning.
	const pageInbox = createInbox();
	const pending = decision({ revision: 3 });
	applyDetail(pageInbox, pending);
	pruneDetails(pageInbox, new Set());
	applyPage(pageInbox, { decisions: [pending], counters: COUNTERS, nextCursor: null }, { reset: true });

	// Then: page membership and canonical detail are both restored.
	expect(pageInbox.items.get(pending.id)).toEqual(pending);
	expect(decisionById(pageInbox, pending.id)).toEqual(pending);
});

test("one submission per decision is shared by the chat card and the inbox; only socket submissions drop on reconnect", () => {
	const inbox = createInbox();
	applyDecision(inbox, decision());
	const card = decisionForAction(inbox, "conv:main::req-1");
	expect(card?.id).toBe("d1");
	expect(decisionForAction(inbox, "other")).toBeNull();
	expect(submitKey(card, "conv:main::req-1")).toBe("d1");
	expect(submitKey(null, "legacy-card")).toBe("action:legacy-card");
	expect(beginSubmit(inbox, "d1", "ws")).toBe(true);
	expect(beginSubmit(inbox, "d1", "http")).toBe(false);
	expect(isSubmitting(inbox, decision())).toBe(true);
	expect(endSubmit(inbox, "d1")).toBe(true);
	expect(isSubmitting(inbox, decision())).toBe(false);
	expect(beginSubmit(inbox, "action:conv:main::req-1", "ws")).toBe(true);
	expect(isSubmitting(inbox, decision())).toBe(true);
	beginSubmit(inbox, "d9", "http");
	dropSocketSubmissions(inbox);
	expect(isSubmitting(inbox, decision())).toBe(false);
	expect(inbox.inflight.has("d9")).toBe(true);
	expect(originalActionId(decision({ legacyActionId: null }))).toBe("conv:main::req-1");
});

test("an HTTP submission stays shared with its chat card after a page-one reset drops the decision", () => {
	const inbox = createInbox();
	const page2 = decision({ id: "page2", legacyActionId: "action-page2" });
	applyDecision(inbox, page2);
	expect(beginSubmit(inbox, "page2", "http")).toBe(true);
	applyPage(inbox, {
		decisions: [decision({ id: "page1", legacyActionId: "action-page1" })],
		counters: COUNTERS,
		nextCursor: "next",
	}, { reset: true });
	const unloaded = decisionForAction(inbox, "action-page2");
	const cardKey = submitKey(unloaded, "action-page2", inbox);
	expect(unloaded?.id).toBe("page2");
	expect(cardKey).toBe("page2");
	expect(beginSubmit(inbox, cardKey, "ws")).toBe(false);
	expect([...inbox.inflight]).toEqual([["page2", "http"]]);
});

test("a socket error releases the original action slot when its decision loads later", () => {
	const inbox = createInbox();
	expect(beginSubmit(inbox, "action:late-action", "ws")).toBe(true);
	const loaded = decision({ id: "late-decision", legacyActionId: "late-action" });
	applyDecision(inbox, loaded);
	expect(submitKey(loaded, "late-action", inbox)).toBe("action:late-action");
	expect(beginSubmit(inbox, submitKey(loaded, "late-action", inbox), "http")).toBe(false);
	expect(endSocketActionSubmit(inbox, loaded, "late-action")).toBe(true);
	expect(inbox.inflight.size).toBe(0);
	expect(beginSubmit(inbox, loaded.id, "http")).toBe(true);
	expect(endSocketActionSubmit(inbox, loaded, "late-action")).toBe(false);
	expect(inbox.inflight.get(loaded.id)).toBe("http");
});

test("a pending decision update does not release a socket answer before its receipt state arrives", () => {
	const inbox = createInbox();
	const pending = decision();
	expect(beginSubmit(inbox, pending.id, "ws")).toBe(true);
	expect(endSocketSubmit(inbox, pending)).toBe(false);
	expect(inbox.inflight.get(pending.id)).toBe("ws");
	expect(endSocketSubmit(inbox, decision({ revision: 2, status: "submitted", allowedActions: [] }))).toBe(true);
	expect(inbox.inflight.size).toBe(0);
});

test("answer responses map to accepted, conflict with latest data, rejected, gone and unavailable", () => {
	const latest = decision({ revision: 2, status: "submitted", allowedActions: [] });
	expect(interpretAnswerResponse(200, latest)).toEqual({ kind: "accepted", decision: latest });
	expect(interpretAnswerResponse(409, { error: "decision_conflict", decision: latest })).toEqual({ kind: "conflict", decision: latest, error: "decision_conflict" });
	expect(interpretAnswerResponse(400, { error: "invalid_decision_answer", decision: null })).toEqual({ kind: "rejected", decision: null, error: "invalid_decision_answer" });
	expect(interpretAnswerResponse(404, { error: "decision_not_found" })).toEqual({ kind: "gone", error: "decision_not_found" });
	expect(interpretAnswerResponse(500, null)).toEqual({ kind: "unavailable", status: 500, error: null });
	expect(interpretAnswerResponse(200, "<html>")).toMatchObject({ kind: "unavailable", status: 200 });
});

test("security decisions never build native answers or expose native dismissal", () => {
	const inbox = createInbox();
	const current = decision({ security: securityHeld() });
	expect(presentation(current)).toMatchObject({ kind: "security", form: false, mode: null });
	expect(buildRequest(inbox, current, "answer", { confirmed: true })).toBeNull();
	expect(canDismiss(current)).toBe(false);
	expect(inbox.drafts.size).toBe(0);
});

test("one security identity stays shared across page and live state without changing the original question", () => {
	const inbox = createInbox();
	const original = decision({ id: "original" });
	const security = decision({ id: "hold-1", security: securityHeld({ source: "answer", originalDecisionId: "original" }), allowedActions: [] });
	applyPage(inbox, { decisions: [original, security], counters: COUNTERS, nextCursor: null });
	applyUpdate(inbox, { decision: { ...security, revision: 2, security: securityHeld({ revision: 2, status: "processing" }) }, counters: COUNTERS });
	expect(sortedDecisions(inbox).filter((d) => d.id === "hold-1")).toHaveLength(1);
	expect(decisionById(inbox, "hold-1")?.security?.status).toBe("processing");
	expect(decisionById(inbox, "original")).toEqual(original);
});

test("a 409 keeps the lost draft for reference and requires a fresh answer against the latest revision", () => {
	const inbox = createInbox();
	const current = decision();
	applyDecision(inbox, current);
	buildRequest(inbox, current, "answer", { value: "A" }, () => "55555555-5555-4555-8555-555555555555");
	const latest = decision({ revision: 2, payload: { title: "Choose again", options: ["A", "C"] } });
	noteConflict(inbox, current, latest);
	expect(inbox.items.get("d1")?.revision).toBe(2);
	expect(reference(inbox, latest)).toEqual({ revision: 1, mode: "answer", response: { value: "A" } });
	expect(inbox.drafts.has("d1")).toBe(false);
	expect(isReviewRequired(inbox, "d1")).toBe(true);
	expect(buildRequest(inbox, latest, "answer", { value: "C" }, () => "66666666-6666-4666-8666-666666666666")).toBeNull();
	expect(confirmLatest(inbox, "d1")).toBe(true);
	expect(reference(inbox, latest)).toBeNull();
	expect(isReviewRequired(inbox, "d1")).toBe(false);
	const retry = buildRequest(inbox, latest, "answer", { value: "C" }, () => "66666666-6666-4666-8666-666666666666");
	expect(retry).toEqual({
		expectedRevision: 2,
		submissionId: "66666666-6666-4666-8666-666666666666",
		mode: "answer",
		response: { value: "C" },
	});
	noteConflict(inbox, latest, decision({ revision: 3, status: "delivered", allowedActions: [] }));
	expect(inbox.items.has("d1")).toBe(false);
	expect(presentation(decisionById(inbox, "d1") ?? latest).mode).toBeNull();
	expect(buildRequest(inbox, decisionById(inbox, "d1") ?? latest, "answer", { value: "C" })).toBeNull();
});

test("report-only turns speak the published message by seq; ordinary turns keep the last final text", () => {
	const finals = new Map([[7, "report text"], [8, "model sentence"]]);
	const textAt = (seq: number) => finals.get(seq);
	expect(speechTextForTurn({ status: "completed", report_event_seq: 7 }, "model sentence", textAt)).toBe("report text");
	expect(speechTextForTurn({ status: "completed" }, "model sentence", textAt)).toBe("model sentence");
	expect(speechTextForTurn({ status: "completed", report_event_seq: 99 }, "model sentence", textAt)).toBeNull();
	expect(speechTextForTurn({ status: "interrupted" }, undefined, textAt)).toBeNull();
});

test("deleting cancels a question still waiting for its asker and only hides an answered or ended item", () => {
	const work = { id: "w1", title: "Work", status: "running" as const, statusReason: null };
	expect(dismissMode(decision())).toBe("cancel");
	expect(dismissMode(decision({ bindingState: "expired", allowedActions: ["resume", "recheck"] }))).toBe("cancel");
	expect(dismissMode(decision({ workId: "w1", work }))).toBe("cancel");
	expect(dismissMode(decision({ status: "needs_review", submissionId: crypto.randomUUID(), answer: { value: "A" } }))).toBe("hide");
	expect(dismissMode(decision({ workId: "w1", work: { ...work, status: "completed" }, allowedActions: [] }))).toBe("hide");
	expect(dismissMode(decision({ workId: "w1", work: null }))).toBe("hide");
	expect(canDismiss(decision())).toBe(true);
	expect(canDismiss(decision({ status: "needs_review" }))).toBe(true);
	expect(canDismiss(decision({ status: "submitted" }))).toBe(false);
	expect(canDismiss(decision({ status: "closed" }))).toBe(false);
});

test("a main question kept open without pausing main takes an answer through resume, like a reported replacement", () => {
	for (const reason of ["main_released", "report_only"]) {
		const open = decision({ method: "question", bindingState: "closed", reason, allowedActions: ["resume", "recheck"],
			payload: { title: "Install", detail: "", options: [], questions: [{ id: "q1", question: "Install?", options: [{ label: "Yes" }] }] } });
		expect(presentation(open)).toMatchObject({ kind: "resume", mode: "resume", form: true, recheck: true });
		expect(originalChoices(open)).toEqual([{ title: "Install?", parts: { header: "", text: "Install?", hints: "" }, options: [{ label: "Yes", description: "" }] }]);
	}
});

test("the Work screen finds the question of a work also when the gateway asks it in main's conversation about a broken work", () => {
	const payload = { kind: "work_broken", workId: "w2", title: "Broken work" };
	expect([
		decision({ workId: "w1" }), decision({ payload }), decision({ workId: "w1", payload }), decision(), decision({ payload: { ...payload, kind: "work_failed" } }),
	].map(askedWork)).toEqual(["w1", "w2", "w1", null, null]);
});
