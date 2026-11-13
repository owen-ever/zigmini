import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DecisionInfo } from "../../src/protocol.ts";
import { createInbox, type Inbox } from "../../web/decisions.js";
import * as decisionsModule from "../../web/decisions.js";
import * as agentsModule from "../../web/agents.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { appFunctions } from "./settings-i18n-web.guards.ts";
import {
	ASIDE_KEY, DIGEST, FakeDocument, FakeNode, GUARDS, agentName, grant, page, plainDecision, switchState, toolDecision,
	type CatalogBody, type GrantRecord, type Modules, type ToolEditorModule, type ToolGrantModule, type ToolPage,
} from "./agent-tool-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const app = read("web/app.js");
const css = read("web/style.css");

i18n.registerStrings(mainStrings);
i18n.setLanguage("ko");
const { t } = i18n;

const decisions = decisionsModule as unknown as ToolGrantModule;
const agents = agentsModule as unknown as ToolEditorModule;
const modules: Modules = { decisions, agents, i18n };

for (const guard of GUARDS) {
	test(`guard: ${guard.name}`, async () => {
		await guard.run(modules);
	});
}

type Spy = { calls: unknown[][]; fn: (...args: unknown[]) => unknown };
function spy(result?: unknown): Spy {
	const calls: unknown[][] = [];
	return { calls, fn: (...args: unknown[]) => { calls.push(args); return result; } };
}

interface InboxContext {
	state: Inbox;
	online: boolean;
	forms: Map<string, unknown>;
	notes: Map<string, { text: string; error: boolean }>;
	nodes: Map<string, FakeNode>;
	dismissing: Set<string>;
	dismissBusy: Set<string>;
}

function inboxWith(...items: DecisionInfo[]): InboxContext {
	const state = createInbox();
	for (const item of items) decisionsModule.applyDecision(state, item);
	return { state, online: true, forms: new Map(), notes: new Map(), nodes: new Map(), dismissing: new Set(), dismissBusy: new Set() };
}

const INBOX_FUNCTIONS = [
	"make", "formFor", "noteFor", "agentDisplayName", "conversationTitle", "renderAnswerFields", "renderSavedChoices", "renderReference", "renderDecisionActions", "renderToolTargetPicker",
	"renderToolGrantFields", "renderInboxItem",
] as const;

type Rendered = (...args: unknown[]) => FakeNode | FakeNode[];
interface Targets {
	status: string;
	note: { text: string; error: boolean } | null;
	candidates: { id: string; title: string; url: string; origin: string; suggested: boolean }[];
}

interface InboxHarness {
	document: FakeDocument;
	inbox: InboxContext;
	submitDecision: Spy;
	submitDecisionForm: Spy;
	loadToolTargets: Spy;
	designateToolTarget: Spy;
	syncDecisionSurfaces: Spy;
	toolTargets: Map<string, Targets>;
	fns: Record<(typeof INBOX_FUNCTIONS)[number], Rendered>;
}

function inboxHarness(inbox: InboxContext, targets: Map<string, Targets> = new Map()): InboxHarness {
	const document = new FakeDocument();
	const submitDecision = spy(Promise.resolve());
	const submitDecisionForm = spy(Promise.resolve());
	const loadToolTargets = spy(Promise.resolve());
	const designateToolTarget = spy(Promise.resolve());
	const syncDecisionSurfaces = spy();
	const context = {
		document, t, inbox, toolTargets: targets, OPTION_STYLE: {},
		agentState: { list: [{ id: "abcdef01", name: "조사 에이전트" }] },
		state: { conversations: [{ id: "c1", title: "조사 에이전트", agentId: "abcdef01" }] },
		submitDecision: submitDecision.fn, submitDecisionForm: submitDecisionForm.fn, loadToolTargets: loadToolTargets.fn, designateToolTarget: designateToolTarget.fn,
		syncDecisionSurfaces: syncDecisionSurfaces.fn, reviewLatest: () => {}, openDismiss: () => {}, showOriginal: () => {},
		renderSourceContext: () => null, renderDismissConfirm: () => new FakeNode("div"), renderSecurityInboxItem: () => new FakeNode("li"),
		describeAnswer: () => "", dateTimeLabel: () => "", optionLabel: (value: string) => value,
		...decisionsModule,
	};
	const fns = appFunctions<InboxHarness["fns"]>(app, INBOX_FUNCTIONS, context);
	return { document, inbox, submitDecision, submitDecisionForm, loadToolTargets, designateToolTarget, syncDecisionSurfaces, toolTargets: targets, fns };
}

const labelsOf = (dl: FakeNode) => dl.querySelectorAll("dt").map((node) => node.textContent);
/** The main text of a value cell: the small secondary internal name (small.tool-internal-name) is not part of it. */
const mainText = (node: FakeNode) => (node.childNodes.length ? node.childNodes.filter((child) => !child.classList.contains("tool-internal-name")).map((child) => child.textContent).join("") : node.textContent);
const valuesOf = (dl: FakeNode) => dl.querySelectorAll("dd").map(mainText);

test("Q02: the inbox item of a tool grant shows the design card with agent, source, tool, target, operation and duration, and allow sends only the server choice and digest", () => {
	const decision = toolDecision();
	const harness = inboxHarness(inboxWith(decision));
	const li = harness.fns.renderInboxItem(decision) as FakeNode;
	harness.document.body.append(li);
	expect(li.querySelector(".inbox-question")?.textContent).toBe("도구 사용 허가");
	const dl = li.querySelector("dl.inbox-tool")!;
	expect(labelsOf(dl)).toEqual(["에이전트", "요청 경로", "도구", "대상", "동작", "유지 기간"]);
	expect(valuesOf(dl)).toEqual(["조사 에이전트", "직접 요청", "Aside 브라우저 제어 - 탭 읽기", "Threads (https://www.threads.net)", "페이지 본문과 이미지 읽기", "권한을 회수할 때까지"]);
	// The registered identifier shows only as small secondary text in the tool row.
	expect(dl.querySelectorAll("dd small.tool-internal-name").map((node) => node.textContent)).toEqual(["zgw_aside"]);
	expect(li.querySelector(".inbox-tool-note")?.textContent).toBe("허용하면 같은 대상과 동작에서는 다음부터 다시 묻지 않습니다.");
	expect(li.querySelector(".inbox-tool-restriction")?.textContent).toBe("게시, 입력, 다른 탭의 조작은 허용하지 않습니다.");
	const choices = li.querySelectorAll(".inbox-tool-choices .btn");
	expect(choices.map((button) => [button.textContent, button.className, button.disabled])).toEqual([["이 범위 허용", "btn ok", false], ["허용하지 않음", "btn danger", false]]);
	expect(li.text).not.toContain("예");
	expect(li.text).not.toContain(DIGEST);
	expect(li.text).not.toContain("ash_");
	expect(li.querySelector(".inbox-actions .btn.ok")).toBeNull();
	expect(li.querySelectorAll(".inbox-actions button").map((button) => button.textContent)).toEqual(["삭제", "원문 보기"]);
	choices[0]!.click();
	expect(harness.submitDecision.calls).toEqual([["d-tool", "answer", { toolGrant: { choice: "allow", proposalDigest: DIGEST } }]]);
	expect(harness.submitDecisionForm.calls).toEqual([]);
});

test("F3 D3: the card of an agent conversation is headed by that conversation's title, not its id", () => {
	const decision = toolDecision();
	const li = inboxHarness(inboxWith(decision)).fns.renderInboxItem(decision) as FakeNode;
	expect(li.querySelector(".inbox-work")?.textContent).toBe("조사 에이전트");
	const unknown = toolDecision({}, { ownerConv: "c9", scope: "conv:c9" });
	expect((inboxHarness(inboxWith(unknown)).fns.renderInboxItem(unknown) as FakeNode).querySelector(".inbox-work")?.textContent).toBe("c9");
});

test("Q03: deny sends the deny choice, a locked card takes no click, and a resolved card shows the outcome line instead of buttons", () => {
	const decision = toolDecision();
	const harness = inboxHarness(inboxWith(decision));
	const li = harness.fns.renderInboxItem(decision) as FakeNode;
	li.querySelectorAll(".inbox-tool-choices .btn")[1]!.click();
	expect(harness.submitDecision.calls).toEqual([["d-tool", "answer", { toolGrant: { choice: "deny", proposalDigest: DIGEST } }]]);
	harness.inbox.online = false;
	const offline = harness.fns.renderInboxItem(decision) as FakeNode;
	const buttons = offline.querySelectorAll(".inbox-tool-choices .btn");
	expect(buttons.map((button) => button.disabled)).toEqual([true, true]);
	buttons[0]!.click();
	expect(harness.submitDecision.calls.length).toBe(1);
	harness.inbox.online = true;
	const denied = toolDecision({}, { status: "closed", allowedActions: [], answer: { toolGrant: { choice: "deny", proposalDigest: DIGEST } } });
	const closed = inboxHarness(inboxWith(denied)).fns.renderInboxItem(denied) as FakeNode;
	expect(closed.querySelectorAll(".inbox-tool-choices .btn")).toEqual([]);
	expect(closed.querySelectorAll(".inbox-note").map((node) => node.textContent)).toContain("권한을 허용하지 않았습니다. 도구는 실행하지 않았습니다.");
	expect(closed.querySelector(".inbox-choices")).toBeNull();
	expect(labelsOf(closed.querySelector("dl.inbox-tool")!)).toHaveLength(6);
});

test("Q19: an ordinary confirm keeps its yes/no form and primary button; only the tool purpose gets the grant card", () => {
	const plain = plainDecision();
	const harness = inboxHarness(inboxWith(plain));
	const li = harness.fns.renderInboxItem(plain) as FakeNode;
	expect(li.querySelector("dl.inbox-tool")).toBeNull();
	expect(li.querySelectorAll(".approval-options .btn").map((button) => button.textContent)).toEqual(["예", "아니오"]);
	expect(li.querySelector(".inbox-actions .btn.ok")?.textContent).toBe("답변 보내기");
	expect(li.querySelector(".inbox-question")?.textContent).toBe("Continue?");
});

test("C7: a borrowed tab without a handle shows the tab picker, keeps allow disabled until a tab is chosen, and designating sends the chosen candidate", () => {
	const decision = toolDecision({ scope: { kind: "browser_target", selection: "user" } });
	const idle = inboxHarness(inboxWith(decision));
	const li = idle.fns.renderInboxItem(decision) as FakeNode;
	expect(valuesOf(li.querySelector("dl.inbox-tool")!)[3]).toBe("선택한 탭");
	const picker = li.querySelector(".inbox-tool-targets")!;
	expect(picker.getAttribute("role")).toBe("group");
	expect(picker.getAttribute("aria-label")).toBe("대상 탭 선택");
	const load = picker.querySelector("button.text-btn")!;
	expect(load.textContent).toBe("열린 탭 불러오기");
	expect(li.querySelectorAll(".inbox-tool-choices .btn").map((button) => [button.textContent, button.disabled])).toEqual([["이 범위 허용", true], ["허용하지 않음", false]]);
	load.click();
	expect(idle.loadToolTargets.calls).toEqual([[decision]]);
	const targets = new Map<string, Targets>([["d-tool", { status: "ready", note: null, candidates: [
		{ id: "t1", title: "Threads", url: "https://www.threads.net/@someone", origin: "https://www.threads.net", suggested: true },
		{ id: "t2", title: "Docs", url: "https://docs.example.com/a", origin: "https://docs.example.com", suggested: false },
	] }]]);
	const ready = inboxHarness(inboxWith(decision), targets);
	const list = ready.fns.renderInboxItem(decision) as FakeNode;
	const candidates = list.querySelectorAll(".inbox-tool-target");
	expect(candidates.map((button) => button.dataset.candidate)).toEqual(["t1", "t2"]);
	expect(candidates[0]!.text).toContain("Threads");
	expect(candidates[0]!.text).toContain("추천");
	expect(candidates[0]!.querySelector(".inbox-tool-target-url")?.textContent).toBe("https://www.threads.net/@someone");
	expect(candidates[1]!.text).not.toContain("추천");
	expect(list.querySelector(".inbox-tool-targets button.text-btn")?.textContent).toBe("다시 불러오기");
	candidates[0]!.click();
	expect(ready.designateToolTarget.calls).toEqual([[decision, targets.get("d-tool")!.candidates[0]]]);
	const empty = inboxHarness(inboxWith(decision), new Map([["d-tool", { status: "ready", note: null, candidates: [] }]]));
	expect((empty.fns.renderInboxItem(decision) as FakeNode).querySelector(".inbox-tool-targets-empty")?.textContent).toBe("열린 탭 중 지정할 수 있는 탭이 없습니다. 읽을 탭을 먼저 열어 주세요.");
	const failed = inboxHarness(inboxWith(decision), new Map([["d-tool", { status: "failed", note: { text: "실패 설명", error: true }, candidates: [] }]]));
	const status = (failed.fns.renderInboxItem(decision) as FakeNode).querySelector(".inbox-tool-targets [role=\"status\"]")!;
	expect(status.textContent).toBe("실패 설명");
	expect(status.classList.contains("error")).toBe(true);
	const selected = toolDecision({ scope: { kind: "browser_target", origin: "https://www.threads.net", targetLabel: "Threads", targetHandle: "ash_1" } }, { revision: 2 });
	const after = inboxHarness(inboxWith(selected)).fns.renderInboxItem(selected) as FakeNode;
	expect(after.querySelector(".inbox-tool-targets")).toBeNull();
	expect(after.querySelectorAll(".inbox-tool-choices .btn").map((button) => button.disabled)).toEqual([false, false]);
});

test("the English card renders the English dictionary labels on the same DOM", () => {
	i18n.setLanguage("en");
	try {
		const decision = toolDecision();
		const li = inboxHarness(inboxWith(decision)).fns.renderInboxItem(decision) as FakeNode;
		expect(li.querySelector(".inbox-question")?.textContent).toBe("Tool access request");
		expect(labelsOf(li.querySelector("dl.inbox-tool")!)).toEqual(["Agent", "Request source", "Tool", "Target", "Operation", "Duration"]);
		expect(li.querySelectorAll(".inbox-tool-choices .btn").map((button) => button.textContent)).toEqual(["Allow this scope", "Do not allow"]);
	} finally {
		i18n.setLanguage("ko");
	}
});

const TRANSPORT_FUNCTIONS = ["fetchDecisions", "submitDecision", "settleSubmit", "ensureAgentToolClient", "agentToolFetch", "agentToolClientLine"] as const;

interface TransportHarness {
	calls: { url: string; init: RequestInit & { headers?: Record<string, string> } }[];
	notes: Map<string, { text: string; error: boolean }>;
	inbox: InboxContext;
	fns: { fetchDecisions(cursor: string | null): Promise<unknown>; submitDecision(id: string, mode: string, response: unknown): Promise<void> };
	client: { value: { pageNonce: string; generation: string } | null };
}

function transportHarness(responses: ((url: string, init: RequestInit) => { status: number; body: unknown } | null)[], items: DecisionInfo[]): TransportHarness {
	const inbox = inboxWith(...items);
	const calls: TransportHarness["calls"] = [];
	const client = { value: null as { pageNonce: string; generation: string } | null };
	const fetchFake = async (url: string, init: RequestInit = {}) => {
		calls.push({ url, init: init as TransportHarness["calls"][number]["init"] });
		for (const responder of responses) {
			const answer = responder(url, init);
			if (answer) return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body };
		}
		throw new Error(`unexpected fetch ${url}`);
	};
	const context: Record<string, unknown> = {
		fetch: fetchFake, t, inbox, AbortSignal, devLog: () => {}, els: { messages: { querySelectorAll: () => [] } },
		syncDecisionSurfaces: () => {}, renderInboxList: () => {}, renderInboxBadge: () => {}, showHeldCard: () => {}, setCardState: () => {}, CSS: { escape: (value: string) => value },
		noteFor: (id: string, text: string | null, error = false) => { if (text) inbox.notes.set(id, { text, error }); else inbox.notes.delete(id); },
		...decisionsModule,
	};
	Object.defineProperty(context, "agentToolClient", { get: () => client.value, set: (value) => { client.value = value; }, enumerable: true });
	const source = TRANSPORT_FUNCTIONS.map((name) => {
		const start = app.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
		const end = app.indexOf("\n}", start) + 2;
		if (start < 0 || end <= start) throw new Error(`app_function_missing:${name}`);
		return app.slice(start, end);
	}).join("\n");
	const names = Object.keys(context).filter((name) => name !== "agentToolClient");
	const fns = new Function(...names, "clientBox", `let agentToolClient = clientBox.value; let agentToolClientPromise = null; let agentToolClientRefused = false;\n${source}\nreturn { fetchDecisions, submitDecision: async (...a) => { const r = await submitDecision(...a); clientBox.value = agentToolClient; return r; } };`)(
		...names.map((name) => context[name]), client,
	) as TransportHarness["fns"];
	return { calls, notes: inbox.notes, inbox, fns, client };
}

test("C3: every decision read carries the feature header and a tool grant answer carries the owner headers after one client issue", async () => {
	const decision = toolDecision();
	const answered = toolDecision({}, { revision: 2, status: "delivered", allowedActions: [], answer: { toolGrant: { choice: "allow", proposalDigest: DIGEST } } });
	const harness = transportHarness([
		(url) => (url.startsWith("/api/decisions?") ? { status: 200, body: { decisions: [], nextCursor: null } } : null),
		(url, init) => (url === "/api/agent-tool-client" && init.method === "POST" ? { status: 200, body: { client: "web", pageNonce: "nonce-1", generation: "gen-1" } } : null),
		(url) => (url === "/api/decisions/d-tool/answer" ? { status: 200, body: answered } : null),
	], [decision]);
	await harness.fns.fetchDecisions(null);
	expect(harness.calls[0]!.init.headers).toEqual({ "x-zigmini-features": "agent-tool-permissions-v1" });
	await harness.fns.submitDecision("d-tool", "answer", { toolGrant: { choice: "allow", proposalDigest: DIGEST } });
	const issue = harness.calls.find((call) => call.url === "/api/agent-tool-client")!;
	expect(issue.init.method).toBe("POST");
	expect(issue.init.headers).toEqual({ "x-zigmini-agent-tool-client": "1" });
	const answer = harness.calls.find((call) => call.url === "/api/decisions/d-tool/answer")!;
	expect(answer.init.headers).toEqual({ "content-type": "application/json", "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": "nonce-1", "x-zigmini-features": "agent-tool-permissions-v1" });
	const body = JSON.parse(String(answer.init.body)) as Record<string, unknown>;
	expect(Object.keys(body).sort()).toEqual(["expectedRevision", "mode", "response", "submissionId"]);
	expect(body.response).toEqual({ toolGrant: { choice: "allow", proposalDigest: DIGEST } });
	expect(body.expectedRevision).toBe(1);
	expect(harness.notes.get("d-tool")).toBeUndefined();
	expect(decisionsModule.decisionById(harness.inbox.state, "d-tool")?.status).toBe("delivered");
	expect(harness.client.value).toEqual({ pageNonce: "nonce-1", generation: "gen-1" });
});

test("C3/C8 live: an agent_tool_action card's allow, and a migration card's answer, carry the owner headers like a grant answer", async () => {
	for (const purpose of ["agent_tool_action", "agent_tool_migration"]) {
		const decision = toolDecision({ purpose });
		const answered = toolDecision({ purpose }, { revision: 2, status: "delivered", allowedActions: [], answer: { toolGrant: { choice: "allow", proposalDigest: DIGEST } } });
		const harness = transportHarness([
			(url, init) => (url === "/api/agent-tool-client" && init.method === "POST" ? { status: 200, body: { client: "web", pageNonce: "nonce-a", generation: "gen-a" } } : null),
			(url) => (url === "/api/decisions/d-tool/answer" ? { status: 200, body: answered } : null),
		], [decision]);
		await harness.fns.submitDecision("d-tool", "answer", { toolGrant: { choice: "allow", proposalDigest: DIGEST } });
		expect(harness.calls.map((call) => call.url)).toEqual(["/api/agent-tool-client", "/api/decisions/d-tool/answer"]);
		expect(harness.calls[1]!.init.headers).toEqual({ "content-type": "application/json", "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": "nonce-a", "x-zigmini-features": "agent-tool-permissions-v1" });
	}
	// The answer path and its settle step decide with the same helper the guard checks (web/decisions.js ownerAnswerRequired).
	const fn = (name: string) => { const start = app.search(new RegExp(`^(?:async )?function ${name}\\(`, "m")); return app.slice(start, app.indexOf("\n}", start)); };
	for (const name of ["submitDecision", "settleSubmit"]) {
		expect(fn(name)).toContain("const tool = ownerAnswerRequired(decision);");
		expect(fn(name)).not.toContain('purpose === "agent_tool_grant"');
	}
});

test("C3: a refused client issue explains itself and sends no answer; an expired nonce is explained and the POST is not replayed", async () => {
	const decision = toolDecision();
	const refused = transportHarness([
		(url) => (url === "/api/agent-tool-client" ? { status: 403, body: { error: "forbidden_origin" } } : null),
	], [decision]);
	await refused.fns.submitDecision("d-tool", "answer", { toolGrant: { choice: "allow", proposalDigest: DIGEST } });
	expect(refused.calls.map((call) => call.url)).toEqual(["/api/agent-tool-client"]);
	expect(refused.notes.get("d-tool")).toEqual({ text: "이 화면에서는 도구 권한을 확인할 수 없습니다. 게이트웨이 주소로 직접 연 웹 화면에서 확인해 주세요.", error: true });
	expect(refused.inbox.state.drafts.has("d-tool")).toBe(false);
	const expired = transportHarness([
		(url) => (url === "/api/agent-tool-client" ? { status: 200, body: { client: "web", pageNonce: "nonce-2", generation: "gen-2" } } : null),
		(url) => (url === "/api/decisions/d-tool/answer" ? { status: 403, body: { error: "page_nonce_invalid" } } : null),
	], [decision]);
	await expired.fns.submitDecision("d-tool", "answer", { toolGrant: { choice: "allow", proposalDigest: DIGEST } });
	expect(expired.calls.filter((call) => call.url === "/api/decisions/d-tool/answer")).toHaveLength(1);
	expect(expired.notes.get("d-tool")).toEqual({ text: "이 화면의 확인 세션이 만료되었습니다. 새 세션을 받았으니 다시 눌러 주세요.", error: true });
	expect(expired.client.value).toBeNull();
	expect(expired.inbox.state.drafts.has("d-tool")).toBe(false);
	const rejected = transportHarness([
		(url) => (url === "/api/agent-tool-client" ? { status: 200, body: { client: "web", pageNonce: "nonce-3", generation: "gen-3" } } : null),
		(url) => (url === "/api/decisions/d-tool/answer" ? { status: 400, body: { error: "tool_grant_response_required", decision } } : null),
	], [decision]);
	await rejected.fns.submitDecision("d-tool", "answer", { toolGrant: { choice: "allow", proposalDigest: DIGEST } });
	expect(rejected.notes.get("d-tool")?.text).toBe("이 요청은 '이 범위 허용' 또는 '허용하지 않음' 버튼으로만 답할 수 있습니다.");
	expect(rejected.notes.get("d-tool")?.text).not.toContain("tool_grant");
	const plain = transportHarness([
		(url) => (url === "/api/decisions/d-plain/answer" ? { status: 400, body: { error: "invalid_value" } } : null),
	], [plainDecision()]);
	await plain.fns.submitDecision("d-plain", "answer", { confirmed: true });
	expect(plain.calls.map((call) => call.url)).toEqual(["/api/decisions/d-plain/answer"]);
	expect(plain.calls[0]!.init.headers).toEqual({ "content-type": "application/json" });
});

const EDITOR_FUNCTIONS = [
	"make", "peSpan", "peButton", "peSection", "renderSwitch", "renderToolPermissions", "renderToolGrantRow", "diffLine", "renderScopeEditor", "refreshToolPermissions",
	"freshToolSearch", "renderToolSearch", "renderToolSearchResults", "renderToolSearchRow", "refreshToolSearchResults",
] as const;

interface SearchView {
	query: string;
	status: string;
	catalog: CatalogBody | null;
	note: { text: string; error: boolean } | null;
	adding: Set<string>;
}

interface EditorView {
	agentId: string | null;
	status: string;
	page: ToolPage | null;
	note: { text: string; error: boolean } | null;
	busy: Set<string>;
	editing: Map<string, { operations: string[]; scope: Record<string, unknown>; text: Record<string, string> }>;
	confirmAll: boolean;
	search?: SearchView;
}

interface EditorHarness {
	document: FakeDocument;
	view: EditorView;
	revokeGrant: Spy;
	revokeAllGrants: Spy;
	submitScopeEdit: Spy;
	loadToolPermissions: Spy;
	loadToolCatalog: Spy;
	addToolGrant: Spy;
	openInbox: Spy;
	render(agentId?: string): FakeNode;
}

function editorHarness(view: Partial<EditorView> = {}): EditorHarness {
	const document = new FakeDocument();
	const agentToolView: EditorView = { agentId: "abcdef01", status: "ready", page: page(), note: null, busy: new Set(), editing: new Map(), confirmAll: false, ...view };
	const revokeGrant = spy(Promise.resolve());
	const revokeAllGrants = spy(Promise.resolve());
	const submitScopeEdit = spy(Promise.resolve());
	const loadToolPermissions = spy(Promise.resolve());
	const loadToolCatalog = spy(Promise.resolve());
	const addToolGrant = spy(Promise.resolve());
	const openInbox = spy();
	const context = {
		document, t, agentToolView, agentView: { editor: { kind: "agent", id: "abcdef01" } },
		revokeGrant: revokeGrant.fn, revokeAllGrants: revokeAllGrants.fn, submitScopeEdit: submitScopeEdit.fn, loadToolPermissions: loadToolPermissions.fn, openInbox: openInbox.fn,
		loadToolCatalog: loadToolCatalog.fn, addToolGrant: addToolGrant.fn,
		infoTipButton: (text: string) => Object.assign(new FakeNode("button"), { className: "info-tip", textContent: text }),
		...agentsModule, ...decisionsModule,
	};
	const fns = appFunctions<Record<(typeof EDITOR_FUNCTIONS)[number], (...args: unknown[]) => FakeNode>>(app, EDITOR_FUNCTIONS, context);
	return {
		document, view: agentToolView, revokeGrant, revokeAllGrants, submitScopeEdit, loadToolPermissions, loadToolCatalog, addToolGrant, openInbox,
		render: (agentId = "abcdef01") => {
			const section = fns.renderToolPermissions(agentId);
			document.body.replaceChildren(section);
			return section;
		},
	};
}

test("Q17: the editor lists every grant with tool, operations, target, state chip and an accessible switch; switching off revokes at once without a second confirmation", () => {
	const harness = editorHarness();
	const section = harness.render();
	expect(section.id).toBe("pe-tools");
	expect(section.querySelector(".section-label")?.textContent).toBe("도구 권한");
	expect(section.querySelector(".pe-tool-summary")?.textContent).toBe("도구 접근 열림 · 정책 개정 4");
	const rows = section.querySelectorAll(".pe-tool-row");
	expect(rows.map((row) => row.dataset.grant)).toEqual(["g1", "g2"]);
	const first = rows[0]!;
	expect(first.querySelector(".pe-tool-name")?.text).toContain("Aside 브라우저 제어");
	expect(first.querySelector(".pe-tool-name small.tool-internal-name")?.textContent).toBe("zgw_aside");
	expect(first.querySelector(".pe-tool-sub")?.textContent).toBe("탭 읽기, 탭 화면 캡처 · Threads (https://www.threads.net)");
	expect(first.querySelector(".inbox-chip")?.textContent).toBe("허가됨");
	expect(first.querySelector(".inbox-chip")?.className).toBe("inbox-chip chip-allowed");
	expect(first.querySelector(".pe-tool-meta")?.textContent).toBe("원래 확인 d-tool · 개정 3");
	const toggle = first.querySelector("[role=\"switch\"]")!;
	expect(toggle.tagName).toBe("button");
	expect(toggle.className).toContain("switch");
	expect(switchState(toggle)).toEqual({ checked: "true", on: true, disabled: false });
	expect(toggle.getAttribute("aria-label")).toBe("Aside 브라우저 제어 권한");
	expect(first.querySelectorAll(".pe-tool-actions .text-btn").map((button) => button.textContent)).toEqual(["범위 편집", "권한 회수"]);
	toggle.click();
	expect(harness.revokeGrant.calls).toEqual([["abcdef01", harness.view.page!.items[0]]]);
	expect(section.querySelector(".inbox-dismiss")).toBeNull();
	first.querySelectorAll(".pe-tool-actions .text-btn")[1]!.click();
	expect(harness.revokeGrant.calls).toHaveLength(2);
	const second = rows[1]!;
	expect(second.querySelector(".inbox-chip")?.textContent).toBe("대상 확인 필요");
	expect(switchState(second.querySelector("[role=\"switch\"]")!)).toEqual({ checked: "true", on: true, disabled: false });
	expect(section.text).not.toContain("ash_");
});

test("Q17: a revoked row keeps its switch off and disabled with the re-allow explanation; a busy row disables its controls; blocked access shows no access", () => {
	const revoked = editorHarness({ page: page({ items: [grant({ state: "revoked", revision: 4 })] }) });
	const row = revoked.render().querySelector(".pe-tool-row")!;
	const toggle = row.querySelector("[role=\"switch\"]")!;
	expect(switchState(toggle)).toEqual({ checked: "false", on: false, disabled: true });
	expect(row.querySelector(".inbox-chip")?.textContent).toBe("회수됨");
	expect(row.querySelector(".pe-tool-reallow")?.textContent).toBe("다시 허용하려면 에이전트가 요청할 때 확인함에서 허용해 주세요.");
	expect(toggle.getAttribute("aria-describedby")).toBe(row.querySelector(".pe-tool-reallow")!.id);
	expect(row.querySelectorAll(".pe-tool-actions .text-btn")).toEqual([]);
	toggle.click();
	expect(revoked.revokeGrant.calls).toEqual([]);
	const busy = editorHarness({ busy: new Set(["g1"]) });
	const busyRow = busy.render().querySelector(".pe-tool-row")!;
	expect(busyRow.getAttribute("aria-busy")).toBe("true");
	expect(switchState(busyRow.querySelector("[role=\"switch\"]")!).disabled).toBe(true);
	expect(busyRow.querySelectorAll(".pe-tool-actions .text-btn").map((button) => button.disabled)).toEqual([true, true]);
	const blocked = editorHarness({ page: page({ policy: { ...page().policy, accessState: "blocked" } }) });
	const blockedSection = blocked.render();
	expect(blockedSection.querySelector(".pe-tool-summary")?.textContent).toBe("전체 도구 접근 차단됨 · 정책 개정 4");
	expect(blockedSection.querySelectorAll(".inbox-chip").map((chip) => chip.textContent)).toEqual(["권한 없음", "권한 없음"]);
	expect(blockedSection.querySelector("#pe-tool-revoke-all")?.disabled).toBe(true);
});

test("Q17: scope editing narrows at once and announces a widening before the request; the draft survives a conflict note", () => {
	const harness = editorHarness();
	const section = harness.render();
	section.querySelector(".pe-tool-row .pe-tool-actions .text-btn")!.click();
	expect(harness.view.editing.has("g1")).toBe(true);
	const opened = harness.document.body.querySelector("#pe-tools")!;
	const editor = opened.querySelector(".pe-tool-row[data-grant=\"g1\"] .pe-tool-edit")!;
	const boxes = editor.querySelectorAll(".pe-tool-op [role=\"switch\"]");
	expect(boxes.map((box) => [box.dataset.operation, box.getAttribute("aria-checked"), box.tagName])).toEqual([["read", "true", "button"], ["screenshot", "true", "button"]]);
	expect(editor.querySelectorAll(".pe-tool-op .switch-label").map((label) => [label.textContent, label.htmlFor])).toEqual([["탭 읽기", boxes[0]!.id], ["탭 화면 캡처", boxes[1]!.id]]);
	expect(editor.querySelectorAll("input")).toEqual([]);
	expect(editor.querySelector(".pe-tool-diff")?.textContent).toBe("바뀐 내용이 없습니다.");
	const save = editor.querySelector(".pe-tool-edit-actions .text-btn.primary")!;
	expect(save.textContent).toBe("저장");
	expect(save.disabled).toBe(true);
	boxes[1]!.click();
	const narrowed = harness.document.body.querySelector("#pe-tools .pe-tool-row[data-grant=\"g1\"] .pe-tool-edit")!;
	expect(harness.view.editing.get("g1")?.operations).toEqual(["read"]);
	expect(switchState(boxes[1]!)).toEqual({ checked: "false", on: false, disabled: false });
	boxes[1]!.click();
	expect(harness.view.editing.get("g1")?.operations).toEqual(["read", "screenshot"]);
	expect(narrowed.querySelector(".pe-tool-diff")?.textContent).toBe("바뀐 내용이 없습니다.");
	boxes[1]!.click();
	expect(narrowed.querySelector(".pe-tool-diff")?.textContent).toBe("범위를 줄입니다. 저장하면 바로 적용됩니다. 빼는 동작: 탭 화면 캡처");
	expect(narrowed.querySelector(".pe-tool-edit-actions .text-btn.primary")?.disabled).toBe(false);
	expect(narrowed.querySelectorAll("textarea.pe-tool-scope")).toEqual([]);
	narrowed.querySelector(".pe-tool-edit-actions .text-btn.primary")!.click();
	expect(harness.submitScopeEdit.calls).toEqual([["abcdef01", harness.view.page!.items[0]]]);
	harness.view.editing.set("g2", { operations: ["read"], scope: { paths: ["knowledge/source"] }, text: { paths: "knowledge/source" } });
	const wide = harness.render().querySelector(".pe-tool-row[data-grant=\"g2\"] .pe-tool-edit")!;
	const area = wide.querySelector("textarea.pe-tool-scope")!;
	expect(area.getAttribute("aria-label")).toBe("paths");
	expect(area.value).toBe("knowledge/source");
	area.value = "knowledge/source, knowledge/outputs";
	area.dispatch("input");
	const widened = harness.document.body.querySelector("#pe-tools .pe-tool-row[data-grant=\"g2\"] .pe-tool-edit")!;
	expect(harness.view.editing.get("g2")?.scope.paths).toEqual(["knowledge/source", "knowledge/outputs"]);
	expect(widened.querySelector(".pe-tool-diff")?.textContent).toBe("추가 범위를 확인합니다. 확인 전까지는 기존 범위만 유효합니다. 추가 범위: paths knowledge/outputs");
	expect(widened.querySelector(".pe-tool-diff")?.classList.contains("widen")).toBe(true);
	widened.querySelectorAll(".pe-tool-edit-actions .text-btn")[1]!.click();
	expect(harness.view.editing.has("g2")).toBe(false);
	harness.view.editing.set("g1", { operations: ["read"], scope: {}, text: {} });
	harness.view.note = { text: agents.toolPermissionErrorLine("grant_conflict"), error: true };
	const conflicted = harness.render();
	expect(conflicted.querySelector(".pe-tool-status")?.textContent).toBe("이 권한이 그사이 바뀌었습니다. 최신 내용을 다시 불러왔습니다.");
	expect(conflicted.querySelector(".pe-tool-status")?.getAttribute("role")).toBe("status");
	expect(conflicted.querySelector(".pe-tool-row[data-grant=\"g1\"] .pe-tool-edit [data-operation=\"read\"]")?.getAttribute("aria-checked")).toBe("true");
	expect(conflicted.querySelector(".pe-tool-row[data-grant=\"g1\"] .pe-tool-edit [data-operation=\"screenshot\"]")?.getAttribute("aria-checked")).toBe("false");
});

test("C10: revoke all asks once inline, keeps the keep action first, and only the danger confirmation calls the request; pending requests link to the inbox", () => {
	const harness = editorHarness({ page: page({ pending: [{ id: "r1", decisionId: "d-9", state: "pending" }] }) });
	const section = harness.render();
	const pending = section.querySelector(".pe-tool-pending")!;
	expect(pending.text).toBe("확인함에서 기다리는 요청 1건 확인함 열기");
	pending.querySelector("button")!.click();
	expect(harness.openInbox.calls).toHaveLength(1);
	const all = section.querySelector("#pe-tool-revoke-all")!;
	expect(all.textContent).toBe("전체 도구 접근 회수");
	expect(all.className).toBe("text-btn danger");
	expect(section.querySelector(".pe-tool-all-confirm")).toBeNull();
	all.click();
	expect(harness.view.confirmAll).toBe(true);
	expect(harness.revokeAllGrants.calls).toEqual([]);
	const confirm = harness.document.body.querySelector("#pe-tools .pe-tool-all-confirm")!;
	expect(confirm.className).toContain("inbox-dismiss mode-cancel");
	expect(confirm.querySelector(".inbox-dismiss-text")?.textContent).toBe("이 에이전트의 모든 도구 권한을 회수하고 새 요청도 막습니다. 실행 중인 작업은 중단을 요청합니다. 다시 쓰려면 확인함에서 새로 허용해야 합니다.");
	const buttons = confirm.querySelectorAll("button");
	expect(buttons.map((button) => [button.textContent, button.className])).toEqual([["그대로 두기", "text-btn"], ["전체 회수", "text-btn danger"]]);
	expect(buttons[0]!.focused).toBe(true);
	buttons[1]!.click();
	expect(harness.revokeAllGrants.calls).toEqual([["abcdef01"]]);
	buttons[0]!.click();
	expect(harness.view.confirmAll).toBe(false);
	expect(harness.document.body.querySelector("#pe-tools .pe-tool-all-confirm")).toBeNull();
});

test("the editor section explains loading, an older gateway, a failure with retry, and an empty list; opening another agent loads its list", () => {
	const loading = editorHarness({ status: "loading", page: null }).render();
	expect(loading.getAttribute("aria-busy")).toBe("true");
	expect(loading.querySelector(".pe-tool-status")?.textContent).toBe("도구 권한을 불러오는 중입니다…");
	const unsupported = editorHarness({ status: "unsupported", page: null }).render();
	expect(unsupported.querySelector(".pe-tool-status")?.textContent).toBe("이 게이트웨이 버전은 도구 권한 관리를 아직 지원하지 않습니다.");
	expect(unsupported.querySelector("#pe-tool-revoke-all")).toBeNull();
	const failed = editorHarness({ status: "failed", page: null, note: { text: "연결 실패 설명", error: true } });
	const failedSection = failed.render();
	expect(failedSection.querySelector(".pe-tool-status")?.textContent).toBe("연결 실패 설명");
	const retry = failedSection.querySelector(".pe-tool-retry")!;
	expect(retry.textContent).toBe("다시 시도");
	retry.click();
	expect(failed.loadToolPermissions.calls).toEqual([["abcdef01", { force: true }]]);
	const empty = editorHarness({ page: page({ items: [] }) }).render();
	expect(empty.querySelector(".pe-empty")?.textContent).toBe("에이전트가 작업 중 도구가 필요하면 확인함으로 권한을 요청합니다.");
	expect(empty.querySelector("#pe-tool-revoke-all")?.disabled).toBe(true);
	const other = editorHarness({ agentId: "zzzz0001" });
	other.render();
	expect(other.loadToolPermissions.calls).toEqual([["abcdef01", { force: false }]]);
	expect(other.view.agentId).toBe("abcdef01");
	expect(other.view.status).toBe("loading");
});

test("the editor in English renders the English labels on the same DOM", () => {
	i18n.setLanguage("en");
	try {
		const section = editorHarness().render();
		expect(section.querySelector(".section-label")?.textContent).toBe("Tool permissions");
		expect(section.querySelector(".pe-tool-summary")?.textContent).toBe("Tool access open · policy revision 4");
		expect(section.querySelectorAll(".inbox-chip").map((chip) => chip.textContent)).toEqual(["Allowed", "Target needs confirmation"]);
		expect(section.querySelectorAll(".pe-tool-row")[0]!.querySelectorAll(".pe-tool-actions .text-btn").map((button) => button.textContent)).toEqual(["Edit scope", "Revoke access"]);
		expect(section.querySelector("#pe-tool-revoke-all")?.textContent).toBe("Revoke all tool access");
	} finally {
		i18n.setLanguage("ko");
	}
});

test("app.js wiring: detail loads send the feature header, the policy event reloads the editor, and the agent editor mounts the section once", () => {
	const fn = (name: string) => {
		const start = app.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
		return app.slice(start, app.indexOf("\n}", start) + 2);
	};
	expect(fn("loadDecisionDetail")).toContain("featureHeaders()");
	expect(fn("fetchDecisions")).toContain("featureHeaders()");
	expect(app).toMatch(/case "agent\.tool_permissions\.updated":\s*\n\s*receiveToolPermissionsEvent\(e\.data\);/);
	expect(fn("receiveToolPermissionsEvent")).toContain("policyEventStale(");
	expect(fn("renderAgentEditor").match(/renderToolPermissions\(/g)).toHaveLength(1);
	expect(fn("renderDecisionActions")).toContain("!isToolCard(decision)");
	expect(fn("renderCardBody")).toContain("renderToolGrantFields(");
	expect(fn("revokeGrant")).toContain("revokeRequest(");
	expect(fn("revokeAllGrants")).toContain("revokeAllRequest(");
	expect(fn("submitScopeEdit")).toContain("editRequest(");
	expect(fn("loadToolTargets")).toContain("candidatesPath(");
	expect(fn("designateToolTarget")).toContain("designateRequest(");
	expect(app.split("\n").filter((line) => /[\u3131-\uD79D]/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line))).toEqual([]);
});

function mediaBlock(source: string, query: string, after: string): string {
	const from = source.indexOf(after);
	const at = source.indexOf(query, from);
	if (from < 0 || at < 0) throw new Error(`css_block_missing:${after}`);
	let depth = 0;
	for (let index = at; index < source.length; index += 1) {
		if (source[index] === "{") depth += 1;
		if (source[index] === "}") {
			depth -= 1;
			if (depth === 0) return source.slice(at, index + 1);
		}
	}
	throw new Error("css_block_unclosed");
}

test("desktop styles use the existing tokens: the card rows are a two-column list, the rows reuse the list row look, chips get state tints", () => {
	expect(css).toMatch(/^\.inbox-tool \{[^\n]*display: grid;[^\n]*grid-template-columns: auto minmax\(0, 1fr\);[^\n]*\}/m);
	expect(css).toMatch(/^\.inbox-tool dt \{[^\n]*color: var\(--muted\);/m);
	expect(css).toMatch(/^\.inbox-tool-note, \.inbox-tool-restriction \{[^\n]*font-size: 12px;/m);
	expect(css).toMatch(/^\.inbox-tool-target-url \{[^\n]*font-family: ui-monospace/m);
	expect(css).toMatch(/^\.pe-tool-row \{[^\n]*flex-wrap: wrap;/m);
	expect(css).toMatch(/^\.pe-tool-switch \{[^\n]*display: (inline-)?flex;/m);
	expect(css).toMatch(/^\.chip-allowed \{[^\n]*var\(--ok\)/m);
	expect(css).toMatch(/^\.chip-applying \{[^\n]*#a3acff/m);
	expect(css).toMatch(/^\.chip-revoked, \.chip-blocked \{[^\n]*var\(--muted\)/m);
	expect(css).toMatch(/^\.chip-suspended \{[^\n]*var\(--warn/m);
	expect(css).toMatch(/^\.pe-tool-edit \{[^\n]*border: 1px solid #4e5058;[^\n]*border-radius: 4px;/m);
	expect(css).toMatch(/^\.pe-tool-diff\.widen \{[^\n]*color: var\(--warn\);/m);
	const section = css.slice(css.indexOf(".inbox-tool {"));
	for (const literal of section.match(/#[0-9a-f]{6}\b/gi) ?? []) expect(["#4e5058", "#1e1f22", "#a3acff", "#f38b8d"]).toContain(literal.toLowerCase());
	for (const rule of section.matchAll(/(?:margin|padding|gap)(?:-[a-z]+)?: ([^;]+);/g)) {
		for (const value of rule[1]!.match(/\d+(?=px)/g) ?? []) expect([0, 2, 4, 6, 8, 10, 12, 16, 24], rule[0]).toContain(Number(value));
	}
	for (const rule of section.matchAll(/font-size: (\d+)px/g)) expect([11, 12, 13, 14, 15], rule[0]).toContain(Number(rule[1]));
});

test("phone styles (640px): the card list stacks, every control reaches 44px, the rows wrap and the actions take the full width", () => {
	const block = mediaBlock(css, "@media (max-width: 640px)", ".inbox-tool {");
	expect(block).toMatch(/\.inbox-tool \{ grid-template-columns: 1fr;/);
	expect(block).toMatch(/\.inbox-tool-choices \.btn, \.inbox-tool-target, \.inbox-tool-targets \.text-btn \{ min-height: 44px;/);
	expect(block).toMatch(/\.pe-tool-row \.text-btn, \.pe-tool-edit \.text-btn, \.pe-tool-retry, \.pe-tool-pending button \{ min-height: 44px;/);
	expect(block).toMatch(/\.pe-tool-actions \{ width: 100%; justify-content: flex-start;/);
	expect(block).toMatch(/\.pe-tool-switch \{ min-height: 44px;/);
	expect(mediaBlock(css, "@media (max-width: 640px)", ".switch-row {")).toMatch(/\.switch-row \{ min-height: 44px;/);
});

/** The keys of one prefix as the dictionary source names them; the values are read through the registered runtime in each language. */
function dictionaryKeys(file: string, prefix: string): string[] {
	const source = read(file);
	const pattern = new RegExp(`"(${prefix.replaceAll(".", "\\.")}[^"]+)"`, "g");
	return [...new Set([...source.matchAll(pattern)].map((match) => match[1]!))];
}

function inLanguage<T>(lang: "en" | "ko", body: () => T): T {
	i18n.setLanguage(lang);
	try {
		return body();
	} finally {
		i18n.setLanguage("ko");
	}
}

test("every new key exists in both languages with natural polite Korean and natural English", () => {
	for (const [file, prefix] of [["web/i18n/decisions.js", "decisions.tool."], ["web/i18n/agents.js", "agents.tool."], ["web/i18n/main.js", "toolGrant."]] as const) {
		const keys = dictionaryKeys(file, prefix);
		expect(keys.length, prefix).toBeGreaterThan(10);
		for (const key of keys) {
			const ko = inLanguage("ko", () => t(key));
			const en = inLanguage("en", () => t(key));
			expect(ko, key).not.toBe(key);
			expect(en, key).not.toBe(key);
			expect(ko, key).not.toMatch(/[a-z]+_[a-z_]+/);
			expect(en, key).not.toMatch(/[a-z]+_[a-z_]+/);
			if (/[.!]$/.test(ko)) expect(ko, key).toMatch(/(니다|세요|까요|습니다)[.!]$/);
			expect(ko, key).not.toMatch(/(해라|해|한다|있어|없어)\.$/);
			expect(en, key).toMatch(/^[A-Z0-9'"{(]/);
		}
	}
});
