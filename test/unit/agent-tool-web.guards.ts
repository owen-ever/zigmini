import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { DecisionInfo } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the agent tool permission web screens (294 item 9): the inbox grant card of web/decisions.js
// and the 도구 권한 editor state of web/agents.js. They take the modules as a parameter so the mutation run can execute
// them against a mutated copy; node:assert is used so a killed mutant does not fail the test. The DOM renderers of
// app.js are covered by test/unit/agent-tool-web.test.ts with the FakeNode document below.

/** The tool grant surface of web/decisions.js (typed here: web/decisions.d.ts is owned by another lane). */
export interface ToolGrantModule {
	TOOL_GRANT_PURPOSE: string;
	TOOL_MIGRATION_PURPOSE: string;
	AGENT_TOOL_FEATURE: string;
	AGENT_TOOL_CLIENT_PATH: string;
	featureHeaders(): Record<string, string>;
	ownerHeaders(client: { pageNonce: string } | null | undefined): Record<string, string> | null;
	interpretClientIssue(status: number, body: unknown): { kind: "ready"; client: { pageNonce: string; generation: string } } | { kind: "refused" | "unavailable"; status: number };
	clientExpired(error: unknown): boolean;
	isToolGrant(decision: unknown): boolean;
	ownerAnswerRequired(decision: unknown): boolean;
	toolGrantPayload(decision: unknown): Record<string, unknown> | null;
	toolName(toolKey: unknown): string;
	toolDisplayName(name: unknown): string;
	toolAbout(name: unknown): string;
	toolAliases(name: unknown): string[];
	operationLabel(toolKey: unknown, operation: unknown): string;
	operationDescription(toolKey: unknown, operation: unknown): string;
	resourceLabel(resource: unknown): string | null;
	resourcesText(resources: unknown): string;
	toolMigrationPayload(decision: unknown): Record<string, unknown> | null;
	isToolMigration(decision: unknown): boolean;
	isToolCard(decision: unknown): boolean;
	toolCardTitle(decision: unknown): string | null;
	toolMigrationChoices(decision: unknown): Record<string, "allow" | "deny"> | null;
	toolMigrationView(decision: unknown, options?: { agentName?: (id: string) => string }): ToolMigrationView;
	composeToolMigrationResponse(decision: unknown, form?: { items?: unknown }): { ok: true; response: { toolMigration: { proposalDigest: string; items: Record<string, "allow" | "deny"> } } } | { ok: false; reason: string };
	toolMigrationOutcome(decision: unknown): "allowed" | "denied" | "cancelled" | null;
	toolMigrationOutcomeText(decision: unknown): string | null;
	searchToolCatalog(catalog: unknown, query: unknown): CatalogRow[];
	scopeLines(scope: unknown): { key: string; label: string; value: string }[];
	scopeText(scope: unknown): string;
	targetSelectionNeeded(payload: unknown): boolean;
	toolGrantView(decision: unknown, options?: { agentName?: (id: string) => string }): ToolGrantView;
	composeToolGrantResponse(decision: unknown, form: { choice?: unknown; target?: unknown }): { ok: true; response: { toolGrant: { choice: string; proposalDigest: string } } } | { ok: false; reason: string };
	toolGrantOutcome(decision: unknown): "allowed" | "denied" | "cancelled" | null;
	toolGrantOutcomeText(decision: unknown): string | null;
	toolErrorText(error: unknown, status?: number): string;
	targetCandidates(body: unknown): { id: string; title: string; url: string; origin: string; suggested: boolean }[];
	candidatesPath(decision: { id: string }): string;
	designateRequest(decision: { id: string; revision: number }, candidateId: string, newId?: () => string): { method: "POST"; path: string; body: { operationId: string; expectedRevision: number; candidateId: string } };
	interpretDesignate(status: number, body: unknown): { kind: "accepted" | "conflict"; decision: DecisionInfo | null } | { kind: "unsupported" | "refused" | "unavailable"; error: string | null; status: number };
	composeResponse(decision: unknown, form?: unknown): { ok: boolean; reason?: string; response?: unknown };
	originalChoices(decision: unknown): unknown[];
}

export interface ToolGrantView {
	title: string;
	rows: { key: string; label: string; value: string }[];
	note: string;
	restriction: string;
	choices: { choice: "allow" | "deny"; label: string; cls: string }[];
	targetNeeded: boolean;
	internalName: string;
}

export interface ToolMigrationView {
	title: string;
	note: string;
	rows: { key: string; label: string; value: string }[];
	labels: { tools: string; resources: string; source: string };
	items: { id: string; label: string; tools: string; internalNames: string[]; resources: string; source: string; recorded: "allow" | "deny" | null; recordedLabel: string }[];
	choices: { choice: "allow" | "deny"; label: string; cls: string }[];
	submitLabel: string;
	cancelLabel: string;
}

export interface CatalogRow {
	toolName: string;
	operation: string;
	tool: string;
	operationLabel: string;
	description: string;
	about: string;
	granted: boolean;
}

/** GET /api/agents/:id/tool-permissions/catalog (design.md): every grantable tool with its catalog operations and the granted ones. */
export interface CatalogBody {
	agentId: string;
	mode: "legacy" | "managed";
	tools: { toolName: string; toolKey: GrantRecord["toolKey"]; operations: string[]; granted: string[] }[];
}

/** The 도구 권한 editor surface of web/agents.js. */
export interface ToolEditorModule {
	toolPermissionsRequest(agentId: string, cursor?: string | null): { method: "GET"; path: string };
	toolCatalogRequest(agentId: string): { method: "GET"; path: string };
	toolGrantRequest(agentId: string, toolName: string, operation: string, operationId: string): { method: "POST"; path: string; body: { operationId: string; toolName: string; operations: string[] } };
	toolGrantRows(page: unknown, describe: Describe): GrantRow[];
	grantState(grant: unknown, policy: unknown): string;
	grantStateLabel(state: string): string;
	accessSummary(policy: unknown): string;
	revokeRequest(agentId: string, grant: { id: string; revision: number }, operationId: string): { method: "POST"; path: string; body: { operationId: string; expectedRevision: number } };
	revokeAllRequest(agentId: string, policy: { policyRevision: number }, operationId: string): { method: "POST"; path: string; body: { operationId: string; expectedPolicyRevision: number } };
	editRequest(agentId: string, grant: { id: string; revision: number }, draft: { operations: string[]; scope: Record<string, unknown> }, operationId: string): { method: "POST"; path: string; body: { operationId: string; expectedRevision: number; operations: string[]; scope: Record<string, unknown> } };
	scopeDraft(grant: unknown): { operations: string[]; scope: Record<string, unknown>; text: Record<string, string> };
	parseScopeText(text: unknown): string[];
	classifyEdit(grant: unknown, draft: { operations: string[]; scope: Record<string, unknown> }): { kind: "same" | "narrow" | "widen"; added: { operations: string[]; scope: Record<string, string[]> }; removed: { operations: string[]; scope: Record<string, string[]> } };
	editLine(kind: string): string;
	applyRevoke(page: ToolPage, grantId: string, result: unknown): ToolPage;
	revokeLine(result: unknown): string;
	interpretPermissionResponse(status: number, body: unknown): { kind: string; body?: unknown; error?: string | null; decisionId?: string | null; status?: number };
	policyEventStale(page: ToolPage | null, event: unknown): boolean;
	toolPermissionErrorLine(error: unknown, status?: number): string;
}

/** The label functions of web/decisions.js, handed to the editor rows by app.js (web/agents.js imports no other web module). */
export interface Describe {
	toolName(toolKey: unknown): string;
	operationLabel(toolKey: unknown, operation: unknown): string;
	scopeText(scope: unknown): string;
}

export interface GrantRow {
	id: string;
	tool: string;
	internalName: string;
	operation: string;
	target: string;
	state: string;
	stateLabel: string;
	revision: number;
	operations: string[];
	origin: string;
}

export interface ToolPage {
	agentId: string;
	items: GrantRecord[];
	pending: { id: string; decisionId: string; state: string }[];
	policy: { agentId: string; lifecycleEpoch: number; accessState: "open" | "blocked"; authorityEpoch: number; policyRevision: number; appliedRevision?: number };
	nextCursor: string | null;
	revoked?: Record<string, GrantRecord>;
}

export interface GrantRecord {
	id: string;
	agentId: string;
	incarnation: number;
	authorityEpoch: number;
	toolKey: { sourceKind: string; ownerId: string; originalName: string; registrationDigest: string };
	operations: string[];
	scope: unknown;
	originDecisionId: string;
	state: "active" | "revoked" | "suspended";
	revision: number;
	createdAt?: string;
}

export interface Modules {
	readonly decisions: ToolGrantModule;
	readonly agents: ToolEditorModule;
	readonly i18n: { setLanguage(lang: string): void; getLanguage(): string; t(key: string, params?: Record<string, unknown>): string };
}

const ROOT = join(import.meta.dir, "../..");

export const DIGEST = "ab".repeat(32);
export const ASIDE_KEY = { sourceKind: "gateway", ownerId: "zigmini-gateway", originalName: "zgw_aside", registrationDigest: "r1".repeat(8) };
export const READ_KEY = { sourceKind: "builtin", ownerId: "engine", originalName: "read", registrationDigest: "r2".repeat(8) };
export const BROWSER_SCOPE = { kind: "browser_target", origin: "https://www.threads.net", targetLabel: "Threads", targetHandle: "ash_11111111-2222-3333-4444-555555555555" };

export function toolDecision(payload: Record<string, unknown> = {}, patch: Partial<DecisionInfo> = {}): DecisionInfo {
	return {
		id: "d-tool", revision: 1, ownerConv: "c1", scope: "conv:c1", workId: null,
		sourceSessionPath: null, sourceRequestId: "agent-tool:req-1", sourceCommandSeq: null,
		legacyActionId: null, method: "confirm", permission: false, required: true,
		payload: { purpose: "agent_tool_grant", agentId: "abcdef01", toolKey: ASIDE_KEY, operation: "read", scope: BROWSER_SCOPE, proposalDigest: DIGEST, originKind: "user", ...payload },
		bindingState: "closed", deadlineAt: null,
		status: "pending", submissionId: null, submissionRevision: null, submissionMode: null, answer: null,
		commandId: null, answerRoute: null, supersededBy: null, reason: null,
		createdAt: "2026-11-11T09:00:00.000Z", updatedAt: "2026-11-11T09:00:00.000Z", work: null,
		allowedActions: ["answer"], ...patch,
	};
}

export function plainDecision(): DecisionInfo {
	return toolDecision({}, { id: "d-plain", payload: { title: "Continue?" } });
}

function ordinary(method: DecisionInfo["method"], payload: Record<string, unknown>): DecisionInfo {
	return toolDecision({}, { id: `d-${method}`, method, payload });
}

const QUESTIONS = [
	{ id: "q1", header: "A", question: "Which?", options: [{ label: "X", description: "" }, { label: "Y", description: "why" }], multiSelect: false, required: true },
	{ id: "q2", question: "More?", options: [], multiSelect: true, required: false },
];

const NAMES: Record<string, string> = { abcdef01: "조사 에이전트", peer0001: "요약 에이전트" };
export const agentName = (id: string) => NAMES[id] ?? id;

export function grant(patch: Partial<GrantRecord> = {}): GrantRecord {
	return {
		id: "g1", agentId: "abcdef01", incarnation: 1, authorityEpoch: 1, toolKey: ASIDE_KEY, operations: ["read", "screenshot"],
		scope: { kind: "browser_target", origin: "https://www.threads.net", targetLabel: "Threads", targetHandle: "ash_11111111-2222-3333-4444-555555555555" },
		originDecisionId: "d-tool", state: "active", revision: 3, ...patch,
	};
}

export function page(patch: Partial<ToolPage> = {}): ToolPage {
	return {
		agentId: "abcdef01",
		items: [grant(), grant({ id: "g2", toolKey: READ_KEY, operations: ["read"], scope: { paths: ["knowledge/source"] }, state: "suspended", revision: 1 })],
		pending: [],
		policy: { agentId: "abcdef01", lifecycleEpoch: 1, accessState: "open", authorityEpoch: 1, policyRevision: 4 },
		nextCursor: null,
		...patch,
	};
}

const CODES = [
	"tool_grant_response_required", "tool_grant_principal_required", "proposal_digest_mismatch", "agent_access_blocked", "grant_conflict",
	"grant_not_found", "policy_conflict", "cursor_stale", "page_nonce_invalid", "agent_tool_client_required", "forbidden", "forbidden_origin",
	"forbidden_host", "custom_header_required", "operation_conflict", "tool_request_invalid", "lifecycle_epoch_mismatch", "authority_epoch_mismatch",
	"tool_request_conflict", "decision_not_found", "not_found", "method_not_allowed",
];

function inLanguage<T>(m: Modules, lang: string, body: () => T): T {
	const previous = m.i18n.getLanguage();
	m.i18n.setLanguage(lang);
	try {
		return body();
	} finally {
		m.i18n.setLanguage(previous);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-tool-grant-is-detected-only-from-the-server-purpose-and-digest", run: ({ decisions: m }) => {
		strictEqual(m.TOOL_GRANT_PURPOSE, "agent_tool_grant");
		strictEqual(m.isToolGrant(toolDecision()), true);
		strictEqual(m.isToolGrant(plainDecision()), false);
		strictEqual(m.isToolGrant(toolDecision({ proposalDigest: "short" })), false);
		// C8: the one-shot action card takes the same structured answer; the migration card has its own form.
		strictEqual(m.isToolGrant(toolDecision({ purpose: "agent_tool_action" })), true);
		strictEqual(m.isToolGrant(toolDecision({ purpose: "agent_tool_migration" })), false);
		strictEqual(m.isToolGrant({ ...toolDecision(), payload: null }), false);
		strictEqual(m.isToolGrant({ ...toolDecision(), payload: "agent_tool_grant" }), false);
		strictEqual(m.toolGrantPayload(plainDecision()), null);
		strictEqual(m.toolGrantPayload(toolDecision())?.proposalDigest, DIGEST);
	} },
	{ name: "every-294-tool-card-answer-needs-the-owner-client-and-an-ordinary-card-does-not", run: ({ decisions: m }) => {
		deepStrictEqual(["agent_tool_grant", "agent_tool_action", "agent_tool_migration"].map((purpose) => m.ownerAnswerRequired(toolDecision({ purpose }))), [true, true, true]);
		strictEqual(m.ownerAnswerRequired(plainDecision()), false);
		strictEqual(m.ownerAnswerRequired(toolDecision({ purpose: "agent_tool_grant_edit" })), false);
		strictEqual(m.ownerAnswerRequired({ ...toolDecision(), payload: null }), false);
		strictEqual(m.ownerAnswerRequired({ ...toolDecision(), payload: "agent_tool_action" }), false);
		strictEqual(m.ownerAnswerRequired(null), false);
	} },
	{ name: "the-feature-and-owner-headers-carry-the-exact-names-the-gateway-checks", run: ({ decisions: m }) => {
		strictEqual(m.AGENT_TOOL_FEATURE, "agent-tool-permissions-v1");
		strictEqual(m.AGENT_TOOL_CLIENT_PATH, "/api/agent-tool-client");
		deepStrictEqual(m.featureHeaders(), { "x-zigmini-features": "agent-tool-permissions-v1" });
		deepStrictEqual(m.ownerHeaders({ pageNonce: "nonce-1" }), { "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": "nonce-1", "x-zigmini-features": "agent-tool-permissions-v1" });
		strictEqual(m.ownerHeaders(null), null);
		strictEqual(m.ownerHeaders(undefined), null);
		strictEqual(m.ownerHeaders({ pageNonce: "" }), null);
	} },
	{ name: "the-client-nonce-answer-is-read-and-an-expired-session-is-recognised-without-a-replay", run: ({ decisions: m }) => {
		deepStrictEqual(m.interpretClientIssue(200, { client: "web", pageNonce: "n1", generation: "g1" }), { kind: "ready", client: { pageNonce: "n1", generation: "g1" } });
		strictEqual(m.interpretClientIssue(200, { client: "android", credentialRevision: "x" }).kind, "unavailable");
		strictEqual(m.interpretClientIssue(200, null).kind, "unavailable");
		strictEqual(m.interpretClientIssue(403, { error: "forbidden_origin" }).kind, "refused");
		strictEqual(m.interpretClientIssue(401, { error: "device_not_approved" }).kind, "refused");
		strictEqual(m.interpretClientIssue(503, null).kind, "unavailable");
		strictEqual(m.clientExpired("agent_tool_client_required"), true);
		strictEqual(m.clientExpired("page_nonce_invalid"), true);
		strictEqual(m.clientExpired("grant_conflict"), false);
		strictEqual(m.clientExpired(null), false);
	} },
	{ name: "the-korean-card-names-agent-source-tool-target-operation-and-duration-with-the-design-copy", run: (m) => {
		inLanguage(m, "ko", () => {
			const view = m.decisions.toolGrantView(toolDecision(), { agentName });
			strictEqual(view.title, "도구 사용 허가");
			deepStrictEqual(view.rows.map((row) => [row.key, row.label, row.value]), [
				["agent", "에이전트", "조사 에이전트"],
				["source", "요청 경로", "직접 요청"],
				["tool", "도구", "Aside 브라우저 제어 - 탭 읽기"],
				["target", "대상", "Threads (https://www.threads.net)"],
				["operation", "동작", "페이지 본문과 이미지 읽기"],
				["duration", "유지 기간", "권한을 회수할 때까지"],
			]);
			strictEqual(view.note, "허용하면 같은 대상과 동작에서는 다음부터 다시 묻지 않습니다.");
			strictEqual(view.restriction, "게시, 입력, 다른 탭의 조작은 허용하지 않습니다.");
			deepStrictEqual(view.choices, [{ choice: "allow", label: "이 범위 허용", cls: "ok" }, { choice: "deny", label: "허용하지 않음", cls: "danger" }]);
			strictEqual(view.targetNeeded, false);
			const peer = m.decisions.toolGrantView(toolDecision({ originKind: "agent_collaboration", originAgentId: "peer0001" }), { agentName });
			strictEqual(peer.rows.find((row) => row.key === "source")?.value, "협업 에이전트 요약 에이전트의 의뢰");
			strictEqual(peer.rows.find((row) => row.key === "agent")?.value, "조사 에이전트");
			const unnamed = m.decisions.toolGrantView(toolDecision());
			strictEqual(unnamed.rows.find((row) => row.key === "agent")?.value, "abcdef01");
			const control = m.decisions.toolGrantView(toolDecision({ operation: "click" }), { agentName });
			strictEqual(control.rows.find((row) => row.key === "tool")?.value, "Aside 브라우저 제어 - 클릭");
			// The registered identifier is secondary text beside the display name, never the main text.
			strictEqual(view.internalName, "zgw_aside");
			strictEqual(control.restriction, "이 동작과 대상 밖의 조작은 허용하지 않습니다.");
		});
	} },
	{ name: "an-action-card-shows-the-one-shot-copy-with-the-exact-element-and-value-and-takes-the-structured-answer", run: (m) => {
		const action = toolDecision({ purpose: "agent_tool_action", operation: "fill",
			scope: { targetHandle: "ash_1", targetLabel: "https://example.com", element: "textarea \"Reply\"", value: "hello there" } });
		inLanguage(m, "en", () => {
			const view = m.decisions.toolGrantView(action, { agentName });
			strictEqual(view.title, "Confirm one action");
			strictEqual(view.rows.find((row) => row.key === "target")?.value, "https://example.com (textarea \"Reply\", hello there)");
			strictEqual(view.rows.find((row) => row.key === "duration")?.value, "This action only, once");
			strictEqual(view.note, "Allowing runs exactly this action on this element once. A changed element or value asks again.");
			strictEqual(view.restriction, "Nothing else is clicked, typed or posted.");
			strictEqual(view.targetNeeded, false);
			strictEqual(m.decisions.toolGrantView(toolDecision(), { agentName }).title, "Tool access request");
		});
		inLanguage(m, "ko", () => strictEqual(m.decisions.toolGrantView(action, { agentName }).title, "동작 한 번 확인"));
		deepStrictEqual(m.decisions.composeToolGrantResponse(action, { choice: "allow" }), { ok: true, response: { toolGrant: { choice: "allow", proposalDigest: DIGEST } } });
		deepStrictEqual(m.decisions.composeResponse(action, { confirmed: true }), { ok: false, reason: "unsupported" });
	} },
	{ name: "the-english-card-uses-the-english-dictionary-labels", run: (m) => {
		inLanguage(m, "en", () => {
			const view = m.decisions.toolGrantView(toolDecision(), { agentName });
			strictEqual(view.title, "Tool access request");
			deepStrictEqual(view.rows.map((row) => row.label), ["Agent", "Request source", "Tool", "Target", "Operation", "Duration"]);
			deepStrictEqual(view.rows.map((row) => row.value), ["조사 에이전트", "Direct request", "Aside browser control - Read tab", "Threads (https://www.threads.net)", "Read the page text and images", "Until revoked"]);
			deepStrictEqual(view.choices.map((choice) => choice.label), ["Allow this scope", "Do not allow"]);
			strictEqual(view.note, "If you allow this, the same target and operation will not ask again.");
			strictEqual(view.restriction, "Posting, typing and actions in other tabs are not allowed.");
			strictEqual(m.decisions.toolGrantView(toolDecision({ originKind: "agent_collaboration", originAgentId: "peer0001" }), { agentName }).rows[1]?.value, "Request from collaborating agent 요약 에이전트");
		});
	} },
	{ name: "tool-and-operation-names-fall-back-to-the-identifier-not-to-an-empty-string", run: ({ decisions: m }) => {
		strictEqual(m.toolName(ASIDE_KEY), "Aside 브라우저 제어");
		strictEqual(m.toolName(READ_KEY), "지식 폴더 읽기");
		strictEqual(m.toolName({ originalName: "frobnicator" }), "frobnicator");
		strictEqual(m.toolName({ originalName: "zgw_attachment_read" }), "첨부 파일 읽기");
		strictEqual(m.toolName(null), "");
		strictEqual(m.toolName({ originalName: "" }), "");
		strictEqual(m.operationLabel(ASIDE_KEY, "screenshot"), "탭 화면 캡처");
		strictEqual(m.operationLabel(READ_KEY, "read"), "읽기");
		strictEqual(m.operationLabel(READ_KEY, "invoke_exact"), "이 호출 그대로 실행");
		strictEqual(m.operationLabel(READ_KEY, "frobnicate"), "frobnicate");
		strictEqual(m.operationLabel(READ_KEY, ""), "");
		strictEqual(m.operationLabel(READ_KEY, undefined), "");
		strictEqual(m.operationLabel(ASIDE_KEY, 3), "");
	} },
	{ name: "composing-a-tool-grant-answer-sends-only-the-server-choice-and-the-proposal-digest", run: ({ decisions: m }) => {
		const allow = m.composeToolGrantResponse(toolDecision(), { choice: "allow" });
		deepStrictEqual(allow, { ok: true, response: { toolGrant: { choice: "allow", proposalDigest: DIGEST } } });
		ok(allow.ok);
		deepStrictEqual(Object.keys(allow.response), ["toolGrant"]);
		deepStrictEqual(Object.keys(allow.response.toolGrant), ["choice", "proposalDigest"]);
		deepStrictEqual(m.composeToolGrantResponse(toolDecision(), { choice: "deny" }), { ok: true, response: { toolGrant: { choice: "deny", proposalDigest: DIGEST } } });
		deepStrictEqual(m.composeToolGrantResponse(toolDecision(), {}), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolGrantResponse(toolDecision(), { choice: "yes" }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolGrantResponse(toolDecision(), { choice: true }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolGrantResponse(plainDecision(), { choice: "allow" }), { ok: false, reason: "unsupported" });
		// A borrowed tab without a handle needs the user's selection before allow; deny never needs it (Q03).
		const unselected = toolDecision({ scope: { kind: "browser_target", selection: "user" } });
		deepStrictEqual(m.composeToolGrantResponse(unselected, { choice: "allow" }), { ok: false, reason: "target_required" });
		deepStrictEqual(m.composeToolGrantResponse(unselected, { choice: "deny" }), { ok: true, response: { toolGrant: { choice: "deny", proposalDigest: DIGEST } } });
	} },
	{ name: "a-plain-confirm-free-text-or-saved-choice-never-becomes-a-grant", run: ({ decisions: m }) => {
		// Q03/Q19: the generic composer refuses the tool purpose, so confirm true, value or free text cannot be sent as its answer.
		deepStrictEqual(m.composeResponse(toolDecision(), { confirmed: true }), { ok: false, reason: "unsupported" });
		deepStrictEqual(m.composeResponse(toolDecision(), { value: "allow" }), { ok: false, reason: "unsupported" });
		deepStrictEqual(m.originalChoices(toolDecision()), []);
		deepStrictEqual(m.composeResponse(plainDecision(), { confirmed: true }), { ok: true, response: { confirmed: true } });
		strictEqual(m.originalChoices(plainDecision()).length, 1);
	} },
	{ name: "the-ordinary-composer-keeps-every-method-rule-beside-the-tool-clause", run: ({ decisions: m }) => {
		const select = ordinary("select", { title: "Pick", options: ["A", "B"] });
		deepStrictEqual(m.composeResponse(select, { value: "A" }), { ok: true, response: { value: "A" } });
		deepStrictEqual(m.composeResponse(select, { value: "C" }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeResponse(select, {}), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeResponse(ordinary("select", { title: "Pick" }), { value: "A" }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeResponse(plainDecision(), { confirmed: false }), { ok: true, response: { confirmed: false } });
		deepStrictEqual(m.composeResponse(plainDecision(), {}), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeResponse(plainDecision(), { confirmed: "yes" }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeResponse(ordinary("input", {}), { value: "typed" }), { ok: true, response: { value: "typed" } });
		deepStrictEqual(m.composeResponse(ordinary("input", {}), {}), { ok: true, response: { value: "" } });
		deepStrictEqual(m.composeResponse(ordinary("editor", {}), { value: 7 }), { ok: true, response: { value: "" } });
		const question = ordinary("question", { questions: QUESTIONS });
		deepStrictEqual(m.composeResponse(question, { answers: { q1: { selected: ["X"] } } }), { ok: true, response: { answers: { q1: { selected: ["X"] } } } });
		deepStrictEqual(m.composeResponse(question, { answers: {} }), { ok: false, reason: "incomplete", questionId: "q1" });
		deepStrictEqual(m.composeResponse(question, {}), { ok: false, reason: "incomplete", questionId: "q1" });
		deepStrictEqual(m.composeResponse(question, { answers: { q1: { selected: ["X", "Y"] } } }), { ok: false, reason: "incomplete", questionId: "q1" });
		deepStrictEqual(m.composeResponse(question, { answers: { q1: { selected: ["Z"], text: " typed " } } }), { ok: true, response: { answers: { q1: { selected: [], text: "typed" } } } });
		deepStrictEqual(m.composeResponse(question, { answers: { q1: { selected: ["Y", "Y"] }, q2: { selected: [], text: "" } }, comment: " note " }), { ok: true, response: { answers: { q1: { selected: ["Y"] } }, comment: "note" } });
		deepStrictEqual(m.composeResponse(question, { answers: { q1: { selected: ["X"] }, q2: { text: "extra" } } }), { ok: true, response: { answers: { q1: { selected: ["X"] }, q2: { selected: [], text: "extra" } } } });
		deepStrictEqual(m.composeResponse(ordinary("question", { questions: [] }), { answers: {} }), { ok: false, reason: "unsupported" });
		deepStrictEqual(m.composeResponse(ordinary("question", {}), { answers: {} }), { ok: false, reason: "unsupported" });
		deepStrictEqual(m.composeResponse(ordinary("unknown", {}), { value: "x" }), { ok: false, reason: "unsupported" });
	} },
	{ name: "saved-choices-of-ordinary-methods-stay-readable-beside-the-tool-clause", run: (m) => {
		inLanguage(m, "ko", () => {
			const d = m.decisions;
			deepStrictEqual(d.originalChoices(ordinary("select", { options: ["A", { label: "B", description: "second" }] })), [{ title: "", options: [{ label: "A", description: "" }, { label: "B", description: "second" }] }]);
			deepStrictEqual(d.originalChoices(ordinary("select", { options: [] })), []);
			deepStrictEqual(d.originalChoices(ordinary("select", {})), []);
			deepStrictEqual(d.originalChoices(plainDecision()), [{ title: "", options: [{ label: "예", description: "" }, { label: "아니오", description: "" }] }]);
			deepStrictEqual(d.originalChoices(ordinary("question", { questions: [...QUESTIONS, "junk"] })), [
				{ title: "[A] Which?", parts: { header: "A", text: "Which?", hints: "" }, options: [{ label: "X", description: "" }, { label: "Y", description: "why" }] },
				{ title: "More? (여러 개 선택 가능) (선택)", parts: { header: "", text: "More?", hints: " (여러 개 선택 가능) (선택)" }, options: [] },
			]);
			deepStrictEqual(d.originalChoices(ordinary("input", {})), []);
			deepStrictEqual(d.originalChoices(ordinary("editor", {})), []);
			deepStrictEqual(d.originalChoices({ ...ordinary("select", {}), payload: null }), []);
		});
	} },
	{ name: "a-target-selection-is-needed-only-for-a-borrowed-tab-without-a-handle", run: ({ decisions: m }) => {
		strictEqual(m.targetSelectionNeeded(toolDecision().payload), false);
		strictEqual(m.targetSelectionNeeded(toolDecision({ scope: { kind: "browser_target", origin: "https://www.threads.net" } }).payload), true);
		strictEqual(m.targetSelectionNeeded(toolDecision({ scope: { kind: "browser_target", selection: "user", targetHandle: "ash_x" } }).payload), true);
		strictEqual(m.targetSelectionNeeded(toolDecision({ scope: null }).payload), true);
		strictEqual(m.targetSelectionNeeded(toolDecision({ operation: "open_owned", scope: { kind: "browser_target", origin: "https://example.com" } }).payload), false);
		strictEqual(m.targetSelectionNeeded(toolDecision({ toolKey: READ_KEY, scope: { paths: ["knowledge/source"] } }).payload), false);
		strictEqual(m.targetSelectionNeeded(toolDecision({ toolKey: READ_KEY, scope: null }).payload), false);
		strictEqual(m.targetSelectionNeeded(null), false);
		strictEqual(m.toolGrantView(toolDecision({ scope: { kind: "browser_target", selection: "user" } }), { agentName }).targetNeeded, true);
		strictEqual(m.toolGrantView(toolDecision({ scope: { kind: "browser_target", selection: "user" } }), { agentName }).rows.find((row) => row.key === "target")?.value, "선택한 탭");
	} },
	{ name: "tab-candidates-are-normalised-suggested-first-and-protected-or-malformed-entries-dropped", run: ({ decisions: m }) => {
		const list = m.targetCandidates({ candidates: [
			{ id: "t2", title: "Docs", url: "https://docs.example.com/a?b=1" },
			{ id: "t1", title: "Threads", url: "https://www.threads.net/@someone", suggested: true },
			{ id: "t3", title: "", url: "about:blank" },
			"junk", null, { id: 7, title: "x", url: "https://x.example" },
			{ id: "t4", url: "https://a.example/path" },
			{ id: "t5", title: "Gateway", url: "http://127.0.0.1:8700/" },
			{ id: "t6", title: "Gateway v6", url: "http://[::1]:8700/" },
			{ id: "t7", title: "Any host", url: "http://0.0.0.0/" },
			{ id: "t8", title: "Local", url: "http://localhost:3000/" },
			{ id: "", title: "No id", url: "https://noid.example/" },
		] });
		deepStrictEqual(list, [
			{ id: "t1", title: "Threads", url: "https://www.threads.net/@someone", origin: "https://www.threads.net", suggested: true },
			{ id: "t2", title: "Docs", url: "https://docs.example.com/a?b=1", origin: "https://docs.example.com", suggested: false },
			{ id: "t4", title: "a.example", url: "https://a.example/path", origin: "https://a.example", suggested: false },
		]);
		deepStrictEqual(m.targetCandidates(null), []);
		deepStrictEqual(m.targetCandidates({ candidates: "none" }), []);
	} },
	{ name: "designating-a-tab-binds-the-decision-revision-and-the-candidate-and-reads-every-answer-kind", run: ({ decisions: m }) => {
		strictEqual(m.candidatesPath({ id: "d tool/1" }), "/api/decisions/d%20tool%2F1/aside-targets");
		deepStrictEqual(m.designateRequest({ id: "d-tool", revision: 2 }, "t1", () => "op-1"), {
			method: "POST", path: "/api/decisions/d-tool/aside-target", body: { operationId: "op-1", expectedRevision: 2, candidateId: "t1" },
		});
		const generated = m.designateRequest({ id: "d-tool", revision: 1 }, "t1");
		ok(/^[0-9a-f-]{36}$/.test(generated.body.operationId));
		const latest = toolDecision({}, { revision: 2 });
		deepStrictEqual(m.interpretDesignate(200, latest), { kind: "accepted", decision: latest });
		deepStrictEqual(m.interpretDesignate(200, { ok: true }), { kind: "unavailable", error: null, status: 200 });
		deepStrictEqual(m.interpretDesignate(409, { error: "decision_revision_mismatch", decision: latest }), { kind: "conflict", decision: latest });
		deepStrictEqual(m.interpretDesignate(409, { error: "candidate_stale" }), { kind: "conflict", decision: null });
		deepStrictEqual(m.interpretDesignate(404, { error: "not_found" }), { kind: "unsupported", error: "not_found", status: 404 });
		deepStrictEqual(m.interpretDesignate(403, { error: "page_nonce_invalid" }), { kind: "refused", error: "page_nonce_invalid", status: 403 });
		deepStrictEqual(m.interpretDesignate(400, { error: "tool_request_invalid" }), { kind: "refused", error: "tool_request_invalid", status: 400 });
		deepStrictEqual(m.interpretDesignate(503, null), { kind: "unavailable", error: null, status: 503 });
	} },
	{ name: "server-codes-of-the-card-are-explained-in-words-never-shown-raw", run: (m) => {
		for (const lang of ["ko", "en"]) {
			inLanguage(m, lang, () => {
				const seen = new Set<string>();
				for (const code of [...CODES, "something_new", null, undefined, 42]) {
					const text = m.decisions.toolErrorText(code, 409);
					ok(text.length > 8, `${lang} ${String(code)}`);
					ok(!/_/.test(text), `${lang} ${String(code)} shows a code`);
					ok(!/^decisions\./.test(text), `${lang} ${String(code)} shows a key`);
					if (typeof code === "string") ok(!text.includes(code), `${lang} ${code} echoed`);
					seen.add(text);
				}
				ok(seen.size >= 8, `${lang}: distinct explanations ${seen.size}`);
			});
		}
		inLanguage(m, "ko", () => {
			strictEqual(m.decisions.toolErrorText("tool_grant_response_required"), "이 요청은 '이 범위 허용' 또는 '허용하지 않음' 버튼으로만 답할 수 있습니다.");
			strictEqual(m.decisions.toolErrorText("proposal_digest_mismatch"), "요청 내용이 바뀌었습니다. 최신 내용을 확인한 뒤 다시 답해 주세요.");
			strictEqual(m.decisions.toolErrorText("agent_access_blocked"), "이 에이전트의 도구 접근이 전체 차단되어 있습니다. 에이전트 설정에서 먼저 확인해 주세요.");
			strictEqual(m.decisions.toolErrorText("page_nonce_invalid"), "이 화면의 확인 세션이 만료되었습니다. 새 세션을 받았으니 다시 눌러 주세요.");
			strictEqual(m.decisions.toolErrorText(null, 503), "게이트웨이가 요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
		});
		inLanguage(m, "en", () => {
			strictEqual(m.decisions.toolErrorText("tool_grant_response_required"), "This request can only be answered with the Allow this scope or Do not allow buttons.");
			strictEqual(m.decisions.toolErrorText("grant_conflict"), "This permission changed in the meantime. Check the current state and try again.");
		});
	} },
	{ name: "the-committed-answer-decides-the-outcome-line-with-the-design-copy", run: (m) => {
		const d = m.decisions;
		strictEqual(d.toolGrantOutcome(toolDecision()), null);
		strictEqual(d.toolGrantOutcome(toolDecision({}, { answer: { toolGrant: { choice: "allow", proposalDigest: DIGEST } } })), "allowed");
		strictEqual(d.toolGrantOutcome(toolDecision({}, { answer: { toolGrant: { choice: "deny", proposalDigest: DIGEST } } })), "denied");
		strictEqual(d.toolGrantOutcome(toolDecision({}, { answer: { cancelled: true } })), "cancelled");
		strictEqual(d.toolGrantOutcome(toolDecision({}, { answer: { confirmed: true } })), null);
		strictEqual(d.toolGrantOutcome(plainDecision()), null);
		inLanguage(m, "ko", () => {
			strictEqual(d.toolGrantOutcomeText(toolDecision({}, { answer: { toolGrant: { choice: "allow", proposalDigest: DIGEST } } })), "권한을 허용했습니다. 같은 대상과 동작에서는 다시 묻지 않습니다.");
			strictEqual(d.toolGrantOutcomeText(toolDecision({}, { answer: { toolGrant: { choice: "deny", proposalDigest: DIGEST } } })), "권한을 허용하지 않았습니다. 도구는 실행하지 않았습니다.");
			strictEqual(d.toolGrantOutcomeText(toolDecision({}, { answer: { cancelled: true } })), "확인을 취소했습니다. 도구는 실행하지 않았습니다.");
			strictEqual(d.toolGrantOutcomeText(toolDecision()), null);
		});
		inLanguage(m, "en", () => {
			strictEqual(d.toolGrantOutcomeText(toolDecision({}, { answer: { toolGrant: { choice: "deny", proposalDigest: DIGEST } } })), "Access was not granted. Nothing was run.");
			strictEqual(d.toolGrantOutcomeText(toolDecision({}, { answer: { toolGrant: { choice: "allow", proposalDigest: DIGEST } } })), "Access allowed. The same target and operation will not ask again.");
		});
	} },
	{ name: "scope-lines-describe-known-scopes-and-never-print-an-opaque-handle", run: ({ decisions: m }) => {
		const browser = m.scopeLines(BROWSER_SCOPE);
		deepStrictEqual(browser.map((line) => [line.key, line.value]), [["target", "Threads"], ["origin", "https://www.threads.net"]]);
		ok(browser.every((line) => !line.value.includes("ash_") && !line.label.includes("ash_")));
		deepStrictEqual(m.scopeLines({ paths: ["knowledge/source", "knowledge/outputs"] }).map((line) => line.value), ["knowledge/source, knowledge/outputs"]);
		deepStrictEqual(m.scopeLines({ origins: ["https://a.example", "https://b.example"] }).map((line) => [line.key, line.value]), [["origins", "https://a.example, https://b.example"]]);
		deepStrictEqual(m.scopeLines({ kind: "exact_args" }).map((line) => line.key), ["exact"]);
		deepStrictEqual(m.scopeLines(null), []);
		deepStrictEqual(m.scopeLines("https://x"), []);
		deepStrictEqual(m.scopeLines({ kind: "browser_target", targetHandle: "ash_x" }), []);
		deepStrictEqual(m.scopeLines({ kind: "browser_target", targetTitle: "Threads", targetHandle: "ash_x" }).map((line) => [line.key, line.value]), [["target", "Threads"]]);
		deepStrictEqual(m.scopeLines({ targetLabel: "Chosen tab", targetTitle: "Threads" }).map((line) => line.value), ["Chosen tab"]);
		deepStrictEqual(m.scopeLines({ bucket: "notes", limit: 3, nested: { a: 1 } }).map((line) => [line.key, line.label, line.value]), [["bucket", "bucket", "notes"]]);
		deepStrictEqual(m.scopeLines({ targetTitle: "Docs", origin: "https://docs.example" }).map((line) => [line.key, line.value]), [["target", "Docs"], ["origin", "https://docs.example"]]);
		deepStrictEqual(m.scopeLines({ targetLabel: "Label", targetTitle: "Title" }).map((line) => line.value), ["Label"]);
		deepStrictEqual(m.scopeLines({ targetTitle: 7, origin: "https://a.example" }).map((line) => line.key), ["origin"]);
		deepStrictEqual(m.scopeLines({ origins: ["https://a.example", 3] }), []);
		deepStrictEqual(m.scopeLines({ origins: [] }), []);
		strictEqual(m.scopeText(BROWSER_SCOPE), "Threads (https://www.threads.net)");
		strictEqual(m.scopeText({ paths: ["a"], origins: ["https://b.example"] }), "a, https://b.example");
		strictEqual(m.scopeText({ targetLabel: "Only" }), "Only");
		strictEqual(m.scopeText(null), "더 좁힌 범위 없음");
	} },
	{ name: "the-card-falls-back-to-the-tool-name-alone-and-to-the-generic-forbidden-text", run: (m) => {
		inLanguage(m, "ko", () => {
			const view = m.decisions.toolGrantView(toolDecision({ operation: "" }), { agentName });
			strictEqual(view.rows.find((row) => row.key === "tool")?.value, "Aside 브라우저 제어");
			strictEqual(view.rows.find((row) => row.key === "operation")?.value, "");
			strictEqual(view.restriction, "이 동작과 대상 밖의 조작은 허용하지 않습니다.");
			strictEqual(m.decisions.toolGrantView(toolDecision({ operation: "screenshot" }), { agentName }).restriction, "게시, 입력, 다른 탭의 조작은 허용하지 않습니다.");
			strictEqual(m.decisions.toolGrantView(toolDecision({ originKind: "user", originAgentId: "peer0001" }), { agentName }).rows[1]?.value, "직접 요청");
			strictEqual(m.decisions.toolGrantView(toolDecision({ toolKey: READ_KEY, operation: "read", scope: { paths: ["knowledge/source"] } }), { agentName }).rows.map((row) => row.value).slice(2, 5).join(" | "), "지식 폴더 읽기 - 읽기 | knowledge/source | 지식 폴더의 파일 읽기");
			const unknown = m.decisions.toolGrantView(toolDecision({ toolKey: { originalName: "frobnicator" }, operation: "spin", scope: null }), { agentName });
			strictEqual(unknown.rows.map((row) => row.value).slice(2, 5).join(" | "), "frobnicator - spin | 더 좁힌 범위 없음 | spin");
			strictEqual(unknown.internalName, "");
			strictEqual(m.decisions.toolGrantView(plainDecision(), { agentName }).rows[0]?.value, "");
			strictEqual(m.decisions.toolErrorText("weird_code", 403), "이 화면에서는 도구 권한을 확인할 수 없습니다. 게이트웨이 주소로 직접 연 웹 화면에서 확인해 주세요.");
			strictEqual(m.decisions.toolErrorText("weird_code", 409), "게이트웨이가 요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
			strictEqual(m.decisions.toolErrorText("", 403), "게이트웨이가 요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
			strictEqual(m.decisions.interpretClientIssue(500, { client: "web", pageNonce: "n", generation: "g" }).kind, "unavailable");
			strictEqual(m.decisions.interpretClientIssue(200, { client: "web", pageNonce: "", generation: "g" }).kind, "unavailable");
			strictEqual(m.decisions.interpretClientIssue(200, { client: "web", pageNonce: "n" }).kind, "unavailable");
		});
	} },
	{ name: "the-permission-list-request-is-bound-to-the-agent-and-the-cursor", run: ({ agents: m }) => {
		deepStrictEqual(m.toolPermissionsRequest("abcdef01"), { method: "GET", path: "/api/agents/abcdef01/tool-permissions" });
		deepStrictEqual(m.toolPermissionsRequest("abcdef01", null), { method: "GET", path: "/api/agents/abcdef01/tool-permissions" });
		deepStrictEqual(m.toolPermissionsRequest("a/b", "c+d"), { method: "GET", path: "/api/agents/a%2Fb/tool-permissions?cursor=c%2Bd" });
	} },
	{ name: "grant-rows-carry-tool-operation-target-and-the-design-state-labels", run: (m) => {
		inLanguage(m, "ko", () => {
			const rows = m.agents.toolGrantRows(page(), m.decisions);
			deepStrictEqual(rows.map((row) => [row.id, row.tool, row.operation, row.target, row.state, row.stateLabel, row.revision]), [
				["g1", "Aside 브라우저 제어", "탭 읽기, 탭 화면 캡처", "Threads (https://www.threads.net)", "allowed", "허가됨", 3],
				["g2", "지식 폴더 읽기", "읽기", "knowledge/source", "suspended", "대상 확인 필요", 1],
			]);
			deepStrictEqual(rows.map((row) => row.internalName), ["zgw_aside", "read"]);
			ok(rows.every((row) => !JSON.stringify(row).includes("ash_")));
			deepStrictEqual(rows[0]?.operations, ["read", "screenshot"]);
			strictEqual(rows[0]?.origin, "d-tool");
			const applying = m.agents.toolGrantRows(page({ policy: { ...page().policy, appliedRevision: 3 } }), m.decisions);
			strictEqual(applying[0]?.state, "applying");
			strictEqual(applying[0]?.stateLabel, "반영 중");
			strictEqual(applying[1]?.state, "suspended");
			const blocked = m.agents.toolGrantRows(page({ policy: { ...page().policy, accessState: "blocked" } }), m.decisions);
			deepStrictEqual(blocked.map((row) => row.state), ["blocked", "blocked"]);
			strictEqual(blocked[0]?.stateLabel, "권한 없음");
			const revoked = m.agents.toolGrantRows(page({ items: [grant({ state: "revoked" })] }), m.decisions);
			deepStrictEqual(revoked.map((row) => [row.state, row.stateLabel]), [["revoked", "회수됨"]]);
			deepStrictEqual(m.agents.toolGrantRows(null, m.decisions), []);
			deepStrictEqual(m.agents.toolGrantRows({ items: "x", policy: null }, m.decisions), []);
			const mixed = m.agents.toolGrantRows({ ...page(), items: [null, "g9", { ...grant(), id: undefined }, grant({ id: "g3" })] }, m.decisions);
			deepStrictEqual(mixed.map((row) => row.id), ["g3"]);
			const bare = m.agents.toolGrantRows(page({ items: [grant()] }), { toolName: () => "", operationLabel: () => "", scopeText: () => "" });
			deepStrictEqual(bare.map((row) => [row.tool, row.operation, row.target, row.internalName]), [["zgw_aside", "read, screenshot", "", ""]]);
			const malformed = m.agents.toolGrantRows(page({ items: [grant(), null, "g9", { toolKey: ASIDE_KEY, operations: ["read"] }, grant({ id: "g3", operations: "read" as unknown as string[], revision: "x" as unknown as number, originDecisionId: 5 as unknown as string })] as unknown as GrantRecord[] }), m.decisions);
			deepStrictEqual(malformed.map((row) => [row.id, row.operation, row.revision, row.origin]), [["g1", "탭 읽기, 탭 화면 캡처", 3, "d-tool"], ["g3", "", 0, ""]]);
			strictEqual(m.agents.grantState(grant({ state: "revoked" }), { ...page().policy, accessState: "blocked" }), "revoked");
			strictEqual(m.agents.grantState(grant(), { ...page().policy, appliedRevision: 4 }), "allowed");
			strictEqual(m.agents.grantState(grant(), { ...page().policy, appliedRevision: 5 }), "allowed");
			strictEqual(m.agents.grantState(null, null), "allowed");
			strictEqual(m.agents.grantStateLabel("nonsense"), "권한 없음");
		});
		inLanguage(m, "en", () => {
			deepStrictEqual(["allowed", "applying", "revoked", "suspended", "blocked"].map((state) => m.agents.grantStateLabel(state)), ["Allowed", "Applying", "Revoked", "Target needs confirmation", "No access"]);
		});
		strictEqual(m.agents.grantState(grant(), null), "allowed");
		strictEqual(m.agents.grantState(grant({ state: "suspended" }), page().policy), "suspended");
	} },
	{ name: "the-access-summary-names-the-state-and-the-policy-revision", run: (m) => {
		inLanguage(m, "ko", () => {
			strictEqual(m.agents.accessSummary(page().policy), "도구 접근 열림 · 정책 개정 4");
			strictEqual(m.agents.accessSummary({ ...page().policy, accessState: "blocked", policyRevision: 7 }), "전체 도구 접근 차단됨 · 정책 개정 7");
			strictEqual(m.agents.accessSummary(null), "");
			strictEqual(m.agents.accessSummary({ accessState: "open" }), "");
			strictEqual(m.agents.accessSummary({ accessState: "other", policyRevision: 2 }), "도구 접근 열림 · 정책 개정 2");
		});
		inLanguage(m, "en", () => {
			strictEqual(m.agents.accessSummary(page().policy), "Tool access open · policy revision 4");
		});
	} },
	{ name: "revoke-and-revoke-all-requests-carry-the-expected-revisions-and-the-operation-id", run: ({ agents: m }) => {
		deepStrictEqual(m.revokeRequest("abcdef01", grant(), "op-1"), { method: "POST", path: "/api/agents/abcdef01/tool-permissions/g1/revoke", body: { operationId: "op-1", expectedRevision: 3 } });
		deepStrictEqual(m.revokeRequest("a/b", grant({ id: "g/1", revision: 9 }), "op-2"), { method: "POST", path: "/api/agents/a%2Fb/tool-permissions/g%2F1/revoke", body: { operationId: "op-2", expectedRevision: 9 } });
		deepStrictEqual(m.revokeAllRequest("abcdef01", page().policy, "op-3"), { method: "POST", path: "/api/agents/abcdef01/tool-permissions/revoke-all", body: { operationId: "op-3", expectedPolicyRevision: 4 } });
	} },
	{ name: "the-edit-request-sends-the-draft-operations-and-scope-against-the-grant-revision", run: ({ agents: m }) => {
		const draft = { operations: ["read"], scope: { kind: "browser_target", origin: "https://www.threads.net", targetHandle: "ash_11111111-2222-3333-4444-555555555555" } };
		deepStrictEqual(m.editRequest("abcdef01", grant(), draft, "op-4"), {
			method: "POST", path: "/api/agents/abcdef01/tool-permissions/g1/edit",
			body: { operationId: "op-4", expectedRevision: 3, operations: ["read"], scope: draft.scope },
		});
	} },
	{ name: "a-scope-draft-starts-from-the-grant-and-lists-only-its-editable-values", run: ({ agents: m }) => {
		const draft = m.scopeDraft(grant({ scope: { kind: "browser_target", origin: "https://www.threads.net", origins: ["https://a.example"], targetHandle: "ash_x", limit: 3 } }));
		deepStrictEqual(draft.operations, ["read", "screenshot"]);
		deepStrictEqual(draft.scope, { kind: "browser_target", origin: "https://www.threads.net", origins: ["https://a.example"], targetHandle: "ash_x", limit: 3 });
		// Editable text per list key; the opaque handle, the kind and non-list values are never editable.
		deepStrictEqual(draft.text, { origins: "https://a.example" });
		deepStrictEqual(m.scopeDraft(grant({ scope: null })), { operations: ["read", "screenshot"], scope: {}, text: {} });
		deepStrictEqual(m.scopeDraft(grant({ scope: { paths: ["a", "b"] }, operations: [] })).text, { paths: "a, b" });
		const source = grant({ scope: { paths: ["a"] } });
		const copy = m.scopeDraft(source);
		copy.operations.push("write");
		(copy.scope.paths as string[]).push("b");
		deepStrictEqual(source.operations, ["read", "screenshot"]);
		deepStrictEqual(source.scope, { paths: ["a"] });
	} },
	{ name: "scope-text-parses-comma-and-line-lists-trimmed-and-deduplicated", run: ({ agents: m }) => {
		deepStrictEqual(m.parseScopeText("a, b\n c ,,a\n\n"), ["a", "b", "c"]);
		deepStrictEqual(m.parseScopeText(""), []);
		deepStrictEqual(m.parseScopeText("   "), []);
		deepStrictEqual(m.parseScopeText(null), []);
		deepStrictEqual(m.parseScopeText("single"), ["single"]);
	} },
	{ name: "an-edit-is-classified-as-unchanged-narrowing-or-widening-with-the-exact-differences", run: (m) => {
		const g = grant({ scope: { kind: "browser_target", origins: ["https://a.example", "https://b.example"], targetHandle: "ash_x" } });
		const base = m.agents.scopeDraft(g);
		deepStrictEqual(m.agents.classifyEdit(g, base), { kind: "same", added: { operations: [], scope: {} }, removed: { operations: [], scope: {} } });
		const narrower = { operations: ["read"], scope: { ...base.scope, origins: ["https://a.example"] } };
		deepStrictEqual(m.agents.classifyEdit(g, narrower), { kind: "narrow", added: { operations: [], scope: {} }, removed: { operations: ["screenshot"], scope: { origins: ["https://b.example"] } } });
		const wider = { operations: ["read", "screenshot", "click"], scope: base.scope };
		deepStrictEqual(m.agents.classifyEdit(g, wider), { kind: "widen", added: { operations: ["click"], scope: {} }, removed: { operations: [], scope: {} } });
		const widerScope = { operations: base.operations, scope: { ...base.scope, origins: ["https://a.example", "https://b.example", "https://c.example"] } };
		strictEqual(m.agents.classifyEdit(g, widerScope).kind, "widen");
		deepStrictEqual(m.agents.classifyEdit(g, widerScope).added.scope, { origins: ["https://c.example"] });
		const mixed = { operations: ["read", "click"], scope: { ...base.scope, origins: ["https://a.example"] } };
		const classified = m.agents.classifyEdit(g, mixed);
		strictEqual(classified.kind, "widen");
		deepStrictEqual(classified.added.operations, ["click"]);
		deepStrictEqual(classified.removed.operations, ["screenshot"]);
		deepStrictEqual(classified.removed.scope, { origins: ["https://b.example"] });
		strictEqual(m.agents.classifyEdit(g, { operations: base.operations, scope: { kind: "browser_target", targetHandle: "ash_x" } }).kind, "widen");
		strictEqual(m.agents.classifyEdit(g, { operations: base.operations, scope: { ...base.scope, paths: ["only"] } }).kind, "narrow");
		strictEqual(m.agents.classifyEdit(g, { operations: base.operations, scope: { ...base.scope, targetHandle: "ash_y" } }).kind, "widen");
		deepStrictEqual(m.agents.classifyEdit(g, { operations: ["read"], scope: base.scope }), { kind: "narrow", added: { operations: [], scope: {} }, removed: { operations: ["screenshot"], scope: {} } });
		strictEqual(m.agents.classifyEdit(g, { operations: base.operations, scope: { ...base.scope, origins: "https://a.example" } }).kind, "widen");
		const counted = grant({ scope: { kind: "browser_target", limit: 3, targetHandle: "ash_x" } });
		strictEqual(m.agents.classifyEdit(counted, { operations: m.agents.scopeDraft(counted).operations, scope: { kind: "browser_target", limit: ["3"], targetHandle: "ash_x" } }).kind, "widen");
		deepStrictEqual(m.agents.classifyEdit(g, { operations: "read" as unknown as string[], scope: null as unknown as Record<string, unknown> }), { kind: "widen", added: { operations: [], scope: {} }, removed: { operations: ["read", "screenshot"], scope: {} } });
		strictEqual(m.agents.classifyEdit(grant({ scope: null, operations: [] }), { operations: [], scope: {} }).kind, "same");
		inLanguage(m, "ko", () => {
			strictEqual(m.agents.editLine("widen"), "추가 범위를 확인합니다. 확인 전까지는 기존 범위만 유효합니다.");
			strictEqual(m.agents.editLine("narrow"), "범위를 줄입니다. 저장하면 바로 적용됩니다.");
			strictEqual(m.agents.editLine("same"), "바뀐 내용이 없습니다.");
			strictEqual(m.agents.editLine("other"), "바뀐 내용이 없습니다.");
		});
		inLanguage(m, "en", () => {
			strictEqual(m.agents.editLine("widen"), "Approve the added scope. Until then only the current scope applies.");
		});
	} },
	{ name: "a-revoke-answer-marks-the-grant-revoked-moves-the-policy-revision-and-names-the-running-work", run: (m) => {
		const before = page();
		const result = { grant: { ...grant(), state: "revoked", revision: 4 }, policyRevision: 6, cancelled: ["inv-0"], running: ["inv-1"] };
		const after = m.agents.applyRevoke(before, "g1", result);
		notStrictEqual(after, before);
		strictEqual(before.items[0]?.state, "active");
		strictEqual(after.items.find((item) => item.id === "g1")?.state, "revoked");
		strictEqual(after.items.find((item) => item.id === "g1")?.revision, 4);
		strictEqual(after.items.find((item) => item.id === "g2")?.state, "suspended");
		strictEqual(after.policy.policyRevision, 6);
		const bare = m.agents.applyRevoke(before, "g2", { policyRevision: 5 });
		strictEqual(bare.items.find((item) => item.id === "g2")?.state, "revoked");
		strictEqual(bare.items.find((item) => item.id === "g2")?.revision, 2);
		strictEqual(bare.policy.policyRevision, 5);
		strictEqual(m.agents.applyRevoke(before, "missing", result).items.length, 2);
		const other = m.agents.applyRevoke(before, "g1", { grant: { ...grant(), id: "g2", revision: 9 }, policyRevision: 7 });
		strictEqual(other.items.find((item) => item.id === "g1")?.revision, 4);
		strictEqual(other.items.find((item) => item.id === "g1")?.state, "revoked");
		strictEqual(other.items.find((item) => item.id === "g2")?.revision, 1);
		strictEqual(other.policy.policyRevision, 7);
		strictEqual(m.agents.applyRevoke(before, "g1", null).policy.policyRevision, 4);
		inLanguage(m, "ko", () => {
			strictEqual(m.agents.revokeLine(result), "권한을 회수했습니다. 실행 중인 작업의 중단을 확인하고 있습니다.");
			strictEqual(m.agents.revokeLine({ ...result, running: [] }), "권한을 회수했습니다. 이 에이전트는 이 도구를 더 쓰지 못합니다.");
			strictEqual(m.agents.revokeLine(null), "권한을 회수했습니다. 이 에이전트는 이 도구를 더 쓰지 못합니다.");
		});
		inLanguage(m, "en", () => {
			strictEqual(m.agents.revokeLine(result), "Access revoked. Stopping the running operation.");
		});
	} },
	{ name: "permission-answers-are-interpreted-by-status-and-code", run: ({ agents: m }) => {
		deepStrictEqual(m.interpretPermissionResponse(200, { grant: {} }), { kind: "ok", body: { grant: {} } });
		deepStrictEqual(m.interpretPermissionResponse(202, { decisionId: "d-9", proposalDigest: DIGEST, oldGrant: {} }), { kind: "confirm", decisionId: "d-9", body: { decisionId: "d-9", proposalDigest: DIGEST, oldGrant: {} } });
		deepStrictEqual(m.interpretPermissionResponse(202, { proposalDigest: DIGEST }), { kind: "confirm", decisionId: null, body: { proposalDigest: DIGEST } });
		deepStrictEqual(m.interpretPermissionResponse(202, null), { kind: "confirm", decisionId: null, body: null });
		deepStrictEqual(m.interpretPermissionResponse(409, { error: "grant_conflict" }), { kind: "conflict", error: "grant_conflict" });
		deepStrictEqual(m.interpretPermissionResponse(409, { error: "cursor_stale" }), { kind: "stale", error: "cursor_stale" });
		deepStrictEqual(m.interpretPermissionResponse(409, { error: "policy_conflict" }), { kind: "stale", error: "policy_conflict" });
		deepStrictEqual(m.interpretPermissionResponse(404, { error: "not_found" }), { kind: "unsupported", error: "not_found" });
		deepStrictEqual(m.interpretPermissionResponse(404, { error: "grant_not_found" }), { kind: "gone", error: "grant_not_found" });
		deepStrictEqual(m.interpretPermissionResponse(403, { error: "page_nonce_invalid" }), { kind: "expired", error: "page_nonce_invalid" });
		deepStrictEqual(m.interpretPermissionResponse(403, { error: "agent_access_blocked" }), { kind: "refused", error: "agent_access_blocked" });
		deepStrictEqual(m.interpretPermissionResponse(400, { error: "tool_request_invalid" }), { kind: "refused", error: "tool_request_invalid" });
		deepStrictEqual(m.interpretPermissionResponse(500, null), { kind: "unavailable", error: null, status: 500 });
		deepStrictEqual(m.interpretPermissionResponse(0, null), { kind: "unavailable", error: null, status: 0 });
	} },
	{ name: "a-policy-event-reloads-only-the-open-agent-at-a-newer-revision", run: ({ agents: m }) => {
		const current = page();
		strictEqual(m.policyEventStale(current, { agentId: "abcdef01", policyRevision: 5, authorityEpoch: 1, accessState: "open" }), true);
		strictEqual(m.policyEventStale(current, { agentId: "abcdef01", policyRevision: 4, authorityEpoch: 2, accessState: "open" }), true);
		strictEqual(m.policyEventStale(current, { agentId: "abcdef01", policyRevision: 4, authorityEpoch: 1, accessState: "blocked" }), true);
		strictEqual(m.policyEventStale(current, { agentId: "abcdef01", policyRevision: 4, authorityEpoch: 1, accessState: "open" }), false);
		strictEqual(m.policyEventStale(current, { agentId: "other", policyRevision: 9, authorityEpoch: 9, accessState: "blocked" }), false);
		strictEqual(m.policyEventStale(null, { agentId: "abcdef01", policyRevision: 9 }), false);
		strictEqual(m.policyEventStale(current, null), false);
		strictEqual(m.policyEventStale(current, { agentId: "abcdef01" }), false);
	} },
	{ name: "editor-errors-are-explained-in-words-never-as-codes", run: (m) => {
		for (const lang of ["ko", "en"]) {
			inLanguage(m, lang, () => {
				for (const code of [...CODES, "unknown_thing", null]) {
					const text = m.agents.toolPermissionErrorLine(code, 409);
					ok(text.length > 8, `${lang} ${String(code)}`);
					ok(!/_/.test(text), `${lang} ${String(code)} shows a code`);
					ok(!/^agents\./.test(text), `${lang} ${String(code)} shows a key`);
				}
			});
		}
		inLanguage(m, "ko", () => {
			strictEqual(m.agents.toolPermissionErrorLine("grant_conflict"), "이 권한이 그사이 바뀌었습니다. 최신 내용을 다시 불러왔습니다.");
			strictEqual(m.agents.toolPermissionErrorLine("not_found", 404), "이 게이트웨이 버전은 아직 범위 편집을 지원하지 않습니다. 권한 회수는 쓸 수 있습니다.");
			strictEqual(m.agents.toolPermissionErrorLine(null, 0), "게이트웨이에 연결하지 못했습니다. 바뀐 것은 없습니다.");
			strictEqual(m.agents.toolPermissionErrorLine(null, 500), "게이트웨이가 요청을 처리하지 못했습니다. 바뀐 것은 없습니다.");
			strictEqual(m.agents.toolPermissionErrorLine("weird", 0), "게이트웨이가 요청을 처리하지 못했습니다. 바뀐 것은 없습니다.");
			strictEqual(m.agents.toolPermissionErrorLine("page_nonce_invalid"), "이 화면의 확인 세션이 만료되었습니다. 새 세션을 받았으니 다시 눌러 주세요.");
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/decisions.js", anchor: "export function isToolGrant" },
	{ file: "web/decisions.js", anchor: "export function ownerAnswerRequired" },
	{ file: "web/decisions.js", anchor: "export function toolGrantPayload" },
	{ file: "web/decisions.js", anchor: "export function featureHeaders" },
	{ file: "web/decisions.js", anchor: "export function ownerHeaders" },
	{ file: "web/decisions.js", anchor: "export function interpretClientIssue" },
	{ file: "web/decisions.js", anchor: "export function clientExpired" },
	{ file: "web/decisions.js", anchor: "export function toolName" },
	{ file: "web/decisions.js", anchor: "export function operationLabel" },
	{ file: "web/decisions.js", anchor: "export function scopeLines" },
	{ file: "web/decisions.js", anchor: "export function targetSelectionNeeded" },
	{ file: "web/decisions.js", anchor: "export function toolGrantView" },
	{ file: "web/decisions.js", anchor: "export function composeToolGrantResponse" },
	{ file: "web/decisions.js", anchor: "export function toolGrantOutcome" },
	{ file: "web/decisions.js", anchor: "export function toolGrantOutcomeText" },
	{ file: "web/decisions.js", anchor: "export function toolErrorText" },
	{ file: "web/decisions.js", anchor: "export function targetCandidates" },
	{ file: "web/decisions.js", anchor: "export function designateRequest" },
	{ file: "web/decisions.js", anchor: "export function interpretDesignate" },
	// Of the two generic composers only the inserted tool-grant early returns belong to this item; the rest of each
	// function is pre-existing grouped-question code that test/unit/decisions-web.test.ts covers.
	{ file: "web/decisions.js", anchor: "export function composeResponse", lines: 3 },
	{ file: "web/decisions.js", anchor: "export function originalChoices", lines: 2 },
	{ file: "web/agents.js", anchor: "export function toolPermissionsRequest" },
	{ file: "web/agents.js", anchor: "export function toolGrantRows" },
	{ file: "web/agents.js", anchor: "export function grantState" },
	{ file: "web/agents.js", anchor: "export function accessSummary" },
	{ file: "web/agents.js", anchor: "export function revokeRequest" },
	{ file: "web/agents.js", anchor: "export function revokeAllRequest" },
	{ file: "web/agents.js", anchor: "export function editRequest" },
	{ file: "web/agents.js", anchor: "export function scopeDraft" },
	{ file: "web/agents.js", anchor: "export function parseScopeText" },
	{ file: "web/agents.js", anchor: "export function classifyEdit" },
	{ file: "web/agents.js", anchor: "export function applyRevoke" },
	{ file: "web/agents.js", anchor: "export function revokeLine" },
	{ file: "web/agents.js", anchor: "export function interpretPermissionResponse" },
	{ file: "web/agents.js", anchor: "export function policyEventStale" },
	{ file: "web/agents.js", anchor: "export function toolPermissionErrorLine" },
];

/** Imports the two web modules from a mutant tree the suite prepared (`<root>/decisions.js`, `<root>/agents.js`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "i18n.js")) ? root : join(ROOT, "web");
	const i18n = await import(join(web, "i18n.js"));
	i18n.setLanguage("ko");
	return { decisions: await import(join(web, "decisions.js")) as ToolGrantModule, agents: await import(join(web, "agents.js")) as ToolEditorModule, i18n };
};


type Handler = (event: FakeEvent) => unknown;
export interface FakeEvent { type: string; target: FakeNode; preventDefault(): void; defaultPrevented: boolean }

export class FakeNode {
	className = "";
	id = "";
	#text = "";
	childNodes: FakeNode[] = [];
	parentNode: FakeNode | null = null;
	readonly attrs = new Map<string, string>();
	readonly dataset: Record<string, string> = {};
	disabled = false;
	hidden = false;
	type = "";
	value = "";
	checked = false;
	tabIndex = -1;
	htmlFor = "";
	rows = 0;
	placeholder = "";
	title = "";
	spellcheck = true;
	noValidate = false;
	onclick: Handler | null = null;
	oninput: Handler | null = null;
	onchange: Handler | null = null;
	focused = false;
	readonly #listeners = new Map<string, Handler[]>();
	readonly classList = {
		toggle: (name: string, force?: boolean): boolean => {
			const set = new Set(this.className.split(/\s+/).filter(Boolean));
			const on = force ?? !set.has(name);
			if (on) set.add(name);
			else set.delete(name);
			this.className = [...set].join(" ");
			return on;
		},
		add: (...names: string[]) => { for (const name of names) this.classList.toggle(name, true); },
		remove: (...names: string[]) => { for (const name of names) this.classList.toggle(name, false); },
		contains: (name: string) => this.className.split(/\s+/).includes(name),
	};
	constructor(readonly tagName: string) {}
	get textContent(): string {
		return this.childNodes.length ? this.childNodes.map((child) => child.textContent).join("") : this.#text;
	}
	set textContent(value: string | null) {
		for (const child of this.childNodes) child.parentNode = null;
		this.childNodes = [];
		this.#text = value === null ? "" : String(value);
	}
	get children(): FakeNode[] { return this.childNodes.filter((child) => child.tagName !== "#text"); }
	get childElementCount(): number { return this.children.length; }
	get firstChild(): FakeNode | null { return this.childNodes[0] ?? null; }
	get isConnected(): boolean { return this.parentNode === null ? this.tagName === "body" : this.parentNode.isConnected; }
	#adopt(node: FakeNode | string): FakeNode {
		const child = typeof node === "string" ? Object.assign(new FakeNode("#text"), { textContent: node }) : node;
		child.parentNode?.removeChild(child);
		child.parentNode = this;
		return child;
	}
	append(...nodes: (FakeNode | string)[]): void {
		if (this.childNodes.length === 0 && this.#text) {
			const text = new FakeNode("#text");
			text.textContent = this.#text;
			text.parentNode = this;
			this.childNodes.push(text);
			this.#text = "";
		}
		for (const node of nodes) this.childNodes.push(this.#adopt(node));
	}
	appendChild(node: FakeNode): FakeNode { this.append(node); return node; }
	prepend(...nodes: (FakeNode | string)[]): void { this.childNodes.unshift(...nodes.map((node) => this.#adopt(node))); }
	replaceChildren(...nodes: (FakeNode | string)[]): void { this.textContent = ""; this.append(...nodes); }
	removeChild(node: FakeNode): void {
		this.childNodes = this.childNodes.filter((child) => child !== node);
		node.parentNode = null;
	}
	remove(): void { this.parentNode?.removeChild(this); }
	replaceWith(node: FakeNode): void {
		const parent = this.parentNode;
		if (!parent) return;
		const index = parent.childNodes.indexOf(this);
		parent.childNodes[index] = parent.#adopt(node);
		this.parentNode = null;
	}
	after(...nodes: FakeNode[]): void {
		const parent = this.parentNode;
		if (!parent) return;
		const index = parent.childNodes.indexOf(this);
		parent.childNodes.splice(index + 1, 0, ...nodes.map((node) => parent.#adopt(node)));
	}
	setAttribute(name: string, value: string): void {
		this.attrs.set(name, String(value));
		if (name === "id") this.id = String(value);
		if (name === "class") this.className = String(value);
		if (name.startsWith("data-")) this.dataset[datasetKey(name)] = String(value);
		if (name === "value") this.value = String(value);
		if (name === "type") this.type = String(value);
	}
	getAttribute(name: string): string | null {
		if (name === "id") return this.id || null;
		if (name === "class") return this.className || null;
		if (name === "type") return this.type || this.attrs.get(name) || null;
		if (name.startsWith("data-")) return this.dataset[datasetKey(name)] ?? null;
		return this.attrs.get(name) ?? null;
	}
	hasAttribute(name: string): boolean { return this.getAttribute(name) !== null; }
	removeAttribute(name: string): void { this.attrs.delete(name); }
	addEventListener(type: string, handler: Handler): void {
		const list = this.#listeners.get(type) ?? [];
		list.push(handler);
		this.#listeners.set(type, list);
	}
	removeEventListener(type: string, handler: Handler): void {
		this.#listeners.set(type, (this.#listeners.get(type) ?? []).filter((entry) => entry !== handler));
	}
	dispatch(type: string): FakeEvent {
		const event: FakeEvent = { type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
		const inline = type === "click" ? this.onclick : type === "input" ? this.oninput : type === "change" ? this.onchange : null;
		inline?.call(this, event);
		for (const handler of this.#listeners.get(type) ?? []) handler.call(this, event);
		return event;
	}
	/** A user click: disabled controls take none, like the browser. */
	click(): void {
		if (this.disabled) return;
		if (this.type === "checkbox") this.checked = !this.checked;
		this.dispatch("click");
		if (this.type === "checkbox") this.dispatch("change");
	}
	focus(): void { this.focused = true; }
	blur(): void { this.focused = false; }
	closest(selector: string): FakeNode | null {
		for (let node: FakeNode | null = this; node; node = node.parentNode) if (matches(node, selector)) return node;
		return null;
	}
	matches(selector: string): boolean { return matches(this, selector); }
	querySelector(selector: string): FakeNode | null { return this.querySelectorAll(selector)[0] ?? null; }
	querySelectorAll(selector: string): FakeNode[] {
		const found: FakeNode[] = [];
		const walk = (node: FakeNode) => {
			for (const child of node.children) {
				if (matches(child, selector)) found.push(child);
				walk(child);
			}
		};
		walk(this);
		return found;
	}
	/** All text of the subtree, with a space between elements, for assertions on wording. */
	get text(): string {
		return this.childNodes.length ? this.childNodes.map((child) => child.text).filter(Boolean).join(" ") : this.#text;
	}
}

const datasetKey = (attribute: string) => attribute.slice(5).replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());

function matchesCompound(node: FakeNode, compound: string): boolean {
	const parts = compound.match(/^([a-z][\w-]*|\*)?((?:[#.][\w-]+|\[[^\]]+\]|:not\([^)]*\))*)$/i);
	if (!parts) throw new Error(`fake_dom_selector:${compound}`);
	const tag = parts[1];
	if (tag && tag !== "*" && tag.toLowerCase() !== node.tagName.toLowerCase()) return false;
	for (const piece of parts[2]!.match(/[#.][\w-]+|\[[^\]]+\]|:not\([^)]*\)/g) ?? []) {
		if (piece.startsWith("#")) { if (node.id !== piece.slice(1)) return false; }
		else if (piece.startsWith(".")) { if (!node.classList.contains(piece.slice(1))) return false; }
		else if (piece.startsWith(":not(")) { if (matchesCompound(node, piece.slice(5, -1))) return false; }
		else {
			const attr = /^\[([\w-]+)(?:([~^$*]?=)"?([^"\]]*)"?)?\]$/.exec(piece);
			if (!attr) throw new Error(`fake_dom_attribute:${piece}`);
			const actual = node.getAttribute(attr[1]!);
			if (attr[2] === undefined) { if (actual === null) return false; }
			else if (attr[2] === "=") { if (actual !== attr[3]) return false; }
			else if (attr[2] === "^=") { if (actual === null || !actual.startsWith(attr[3]!)) return false; }
			else throw new Error(`fake_dom_operator:${piece}`);
		}
	}
	return true;
}

function matches(node: FakeNode, selector: string): boolean {
	return selector.split(",").some((alternative) => {
		const chain = alternative.trim().split(/\s+/);
		if (!matchesCompound(node, chain[chain.length - 1]!)) return false;
		let ancestor = node.parentNode;
		for (let index = chain.length - 2; index >= 0; index -= 1) {
			while (ancestor && !matchesCompound(ancestor, chain[index]!)) ancestor = ancestor.parentNode;
			if (!ancestor) return false;
			ancestor = ancestor.parentNode;
		}
		return true;
	});
}

export class FakeDocument {
	readonly body = new FakeNode("body");
	activeElement: FakeNode | null = null;
	createElement(tagName: string): FakeNode { return new FakeNode(tagName); }
	getElementById(id: string): FakeNode | null { return this.body.querySelector(`#${id}`); }
}

/** A role=switch button's accessible state (aria-checked) and look (.on), as app.js renderSwitch writes them. */
export function switchState(node: FakeNode): { checked: string | null; on: boolean; disabled: boolean } {
	return { checked: node.getAttribute("aria-checked"), on: node.classList.contains("on"), disabled: node.disabled };
}
