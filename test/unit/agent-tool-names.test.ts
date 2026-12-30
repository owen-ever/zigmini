import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { OWNER_GRANT_TOOLS } from "../../src/agent/tool-catalog.ts";
import { join } from "node:path";
import type { DecisionInfo } from "../../src/protocol.ts";
import { createInbox, type Inbox } from "../../web/decisions.js";
import * as decisionsModule from "../../web/decisions.js";
import * as agentsModule from "../../web/agents.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { keep } from "../../web/motion.js";
import { cssDeclared } from "../fixtures/web-page.ts";
import { appFunction, appFunctions } from "./settings-i18n-web.guards.ts";
import { DIGEST, FakeDocument, FakeNode, page, type CatalogBody, type CatalogRow, type Modules, type ToolEditorModule, type ToolGrantModule, type ToolPage } from "./agent-tool-web.guards.ts";
import { ALL_ALLOW, GUARDS, KNOWLEDGE, MIXED, catalog, migrationDecision } from "./agent-tool-names.guards.ts";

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

function inLanguage<T>(lang: "en" | "ko", body: () => T): T {
	i18n.setLanguage(lang);
	try {
		return body();
	} finally {
		i18n.setLanguage("ko");
	}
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

const INBOX_FUNCTIONS = [
	"make", "formFor", "noteFor", "agentDisplayName", "conversationTitle", "renderAnswerFields", "renderSavedChoices", "renderReference", "renderDecisionActions",
	"renderToolGrantFields", "renderToolMigrationFields", "decisionTitle", "renderInboxItem",
] as const;

interface InboxHarness {
	inbox: InboxContext;
	submitDecision: Spy;
	submitDecisionForm: Spy;
	syncDecisionSurfaces: Spy;
	drafts: Map<string, { items: Record<string, string> }>;
	render(decision: DecisionInfo): FakeNode;
}

function inboxHarness(...items: DecisionInfo[]): InboxHarness {
	const state = createInbox();
	for (const item of items) decisionsModule.applyDecision(state, item);
	const inbox: InboxContext = { state, online: true, forms: new Map(), notes: new Map(), nodes: new Map(), dismissing: new Set(), dismissBusy: new Set() };
	const document = new FakeDocument();
	const submitDecision = spy(Promise.resolve());
	const submitDecisionForm = spy(Promise.resolve());
	const syncDecisionSurfaces = spy();
	const drafts = new Map<string, { items: Record<string, string> }>();
	const context = {
		document, t, inbox, toolMigrationDrafts: drafts, OPTION_STYLE: {},
		agentState: { list: [{ id: "abcdef01", name: "조사 에이전트" }] },
		state: { conversations: [{ id: "c1", title: "조사 에이전트", agentId: "abcdef01" }] },
		submitDecision: submitDecision.fn, submitDecisionForm: submitDecisionForm.fn,
		syncDecisionSurfaces: syncDecisionSurfaces.fn, reviewLatest: () => {}, openDismiss: () => {}, showOriginal: () => {},
		renderSourceContext: () => null, renderDismissConfirm: () => new FakeNode("div"), renderSecurityInboxItem: () => new FakeNode("li"),
		describeAnswer: () => "", dateTimeLabel: () => "", optionLabel: (value: string) => value,
		...decisionsModule,
	};
	const fns = appFunctions<Record<(typeof INBOX_FUNCTIONS)[number], (...args: unknown[]) => FakeNode>>(app, INBOX_FUNCTIONS, context);
	return { inbox, submitDecision, submitDecisionForm, syncDecisionSurfaces, drafts, render: (decision) => fns.renderInboxItem(decision) };
}

const mainText = (node: FakeNode) => (node.childNodes.length ? node.childNodes.filter((child) => !child.classList.contains("tool-internal-name")).map((child) => child.textContent).join("") : node.textContent);
const facts = (item: FakeNode) => item.querySelectorAll(".inbox-tool-migration-facts dt").map((dt, index) => [dt.textContent, mainText(item.querySelectorAll(".inbox-tool-migration-facts dd")[index]!)]);
const choiceButtons = (item: FakeNode) => item.querySelectorAll(".inbox-tool-migration-choice");

test("C9: the migration inbox item lists every scope with its label, tools, where and origin, takes one choice per item, and apply sends the exact toolMigration answer once every item is chosen", () => {
	const decision = migrationDecision();
	const harness = inboxHarness(decision);
	const li = harness.render(decision);
	expect(li.className).toContain("inbox-item-tool");
	expect(li.querySelector(".inbox-question")?.textContent).toBe("기존 도구 권한 확인");
	expect(li.querySelectorAll("dl.inbox-tool")[0]!.querySelectorAll("dt, dd").map((node) => node.textContent)).toEqual(["에이전트", "조사 에이전트"]);
	expect(li.querySelector(".inbox-tool-note")?.textContent).toBe("이 에이전트가 지금까지 써 온 도구입니다. 항목마다 계속 허용할지 고른 뒤 적용해 주세요. 허용한 항목은 계속 쓸 수 있고, 그 밖의 도구는 필요할 때 확인함으로 요청합니다.");
	const items = li.querySelectorAll(".inbox-tool-migration-item");
	expect(items.map((item) => item.dataset.item)).toEqual(["knowledge_read", "knowledge_write", "history_search", "web"]);
	expect(items.map((item) => item.querySelector(".inbox-tool-migration-label")?.textContent)).toEqual(["지식 폴더 읽기", "지식 폴더에 쓰기(outputs, notes, MEMORY.md)", "대화 기록 검색", "웹 검색"]);
	expect(facts(items[0]!)).toEqual([["도구", "지식 폴더 읽기"], ["대상", "knowledge"], ["출처", "기본 범위"]]);
	expect(items[0]!.querySelector("small.tool-internal-name")?.textContent).toBe("read");
	expect(facts(items[1]!)).toEqual([["도구", "지식 폴더에 파일 쓰기; 지식 폴더 파일 고치기"], ["대상", "knowledge/MEMORY.md, knowledge/notes, knowledge/outputs"], ["출처", "기본 범위"]]);
	expect(items[1]!.querySelector("small.tool-internal-name")?.textContent).toBe("write, edit");
	expect(facts(items[2]!)).toEqual([["도구", "대화 기록 검색"], ["출처", "기본 범위"]]);
	expect(facts(items[3]!)).toEqual([["도구", "웹 검색"], ["출처", "이 에이전트 설정(agent.md)에서 옴"]]);
	expect(li.text).not.toContain(KNOWLEDGE);
	expect(li.text).not.toContain(DIGEST);
	expect(li.text).not.toContain("예");
	expect(li.querySelector(".inbox-actions .btn.ok")).toBeNull();
	expect(li.querySelectorAll(".inbox-actions button").map((button) => button.textContent)).toEqual(["삭제", "원문 보기"]);
	for (const item of items) {
		expect(choiceButtons(item).map((button) => [button.textContent, button.className, button.getAttribute("aria-pressed"), button.disabled])).toEqual([
			["허용", "btn neutral inbox-tool-migration-choice", "false", false], ["허용하지 않음", "btn neutral inbox-tool-migration-choice", "false", false],
		]);
		expect(item.querySelector(".inbox-tool-migration-choices")?.getAttribute("role")).toBe("group");
	}
	const apply = li.querySelector(".inbox-tool-choices [data-choice=\"apply\"]")!;
	expect([apply.textContent, apply.className, apply.disabled]).toEqual(["선택한 대로 적용", "btn ok", true]);
	expect(li.querySelector(".inbox-tool-choices [data-choice=\"cancel\"]")?.textContent).toBe("취소");
	apply.click();
	expect(harness.submitDecision.calls).toEqual([]);
	choiceButtons(items[0]!)[0]!.click();
	expect(harness.drafts.get("d-migration")).toEqual({ items: { knowledge_read: "allow" } });
	expect(harness.syncDecisionSurfaces.calls).toHaveLength(1);
	const partial = harness.render(decision);
	const first = partial.querySelectorAll(".inbox-tool-migration-item")[0]!;
	expect(choiceButtons(first).map((button) => [button.className, button.getAttribute("aria-pressed")])).toEqual([["btn ok inbox-tool-migration-choice", "true"], ["btn neutral inbox-tool-migration-choice", "false"]]);
	expect(partial.querySelector("[data-choice=\"apply\"]")?.disabled).toBe(true);
	choiceButtons(partial.querySelectorAll(".inbox-tool-migration-item")[1]!)[1]!.click();
	choiceButtons(partial.querySelectorAll(".inbox-tool-migration-item")[2]!)[0]!.click();
	choiceButtons(partial.querySelectorAll(".inbox-tool-migration-item")[3]!)[1]!.click();
	expect(harness.drafts.get("d-migration")).toEqual({ items: MIXED });
	const complete = harness.render(decision);
	expect(choiceButtons(complete.querySelectorAll(".inbox-tool-migration-item")[1]!).map((button) => button.className)).toEqual(["btn neutral inbox-tool-migration-choice", "btn danger inbox-tool-migration-choice"]);
	const ready = complete.querySelector("[data-choice=\"apply\"]")!;
	expect(ready.disabled).toBe(false);
	ready.click();
	expect(harness.submitDecision.calls).toEqual([["d-migration", "answer", { toolMigration: { proposalDigest: DIGEST, items: MIXED } }]]);
	expect(harness.submitDecisionForm.calls).toEqual([]);
	// A changed mind before apply replaces the item's choice.
	choiceButtons(complete.querySelectorAll(".inbox-tool-migration-item")[1]!)[0]!.click();
	expect(harness.drafts.get("d-migration")).toEqual({ items: { ...MIXED, knowledge_write: "allow" } });
});

test("C9: cancel sends the ordinary cancel, a locked card takes no click, an incomplete apply explains itself without sending, and the generic send button never appears", () => {
	const decision = migrationDecision();
	const harness = inboxHarness(decision);
	const li = harness.render(decision);
	li.querySelector("[data-choice=\"cancel\"]")!.click();
	expect(harness.submitDecision.calls).toEqual([["d-migration", "answer", { cancelled: true }]]);
	const apply = li.querySelector("[data-choice=\"apply\"]")!;
	apply.dispatch("click");
	expect(harness.submitDecision.calls).toHaveLength(1);
	expect(harness.inbox.notes.get("d-migration")).toEqual({ text: "먼저 모든 항목에 허용 여부를 골라 주세요.", error: true });
	harness.inbox.online = false;
	const offline = harness.render(decision);
	expect(offline.querySelectorAll(".inbox-tool-migration-choice").map((button) => button.disabled)).toEqual(Array<boolean>(8).fill(true));
	expect(offline.querySelector("[data-choice=\"apply\"]")?.disabled).toBe(true);
	expect(offline.querySelector("[data-choice=\"cancel\"]")?.disabled).toBe(true);
	offline.querySelectorAll(".inbox-tool-migration-choice")[0]!.click();
	expect(harness.drafts.has("d-migration")).toBe(false);
	expect(offline.querySelector(".inbox-actions .btn.ok")).toBeNull();
	expect(offline.querySelector("dl.inbox-tool")).not.toBeNull();
});

test("C9: an answered migration card shows each recorded choice as a chip and the outcome line with no buttons, and a cancelled one only the outcome", () => {
	const answered = migrationDecision({}, { status: "closed", allowedActions: [], answer: { toolMigration: { proposalDigest: DIGEST, items: MIXED } } as unknown as DecisionInfo["answer"] });
	const harness = inboxHarness(answered);
	harness.drafts.set("d-migration", { items: { web: "allow" } });
	const li = harness.render(answered);
	expect(li.querySelectorAll(".inbox-tool-migration-item .inbox-chip").map((chip) => [chip.textContent, chip.className])).toEqual([
		["허용함", "inbox-chip chip-allowed"], ["허용 안 함", "inbox-chip chip-revoked"], ["허용함", "inbox-chip chip-allowed"], ["허용 안 함", "inbox-chip chip-revoked"],
	]);
	expect(li.querySelectorAll(".inbox-tool-migration-choice")).toEqual([]);
	expect(li.querySelector("[data-choice=\"apply\"]")).toBeNull();
	expect(li.querySelector("[data-choice=\"cancel\"]")).toBeNull();
	expect(li.querySelectorAll(".inbox-note").map((node) => node.textContent)).toContain("선택한 대로 적용했습니다. 허용한 항목은 계속 쓸 수 있고, 그 밖의 도구는 필요할 때 확인함으로 요청합니다.");
	expect(li.text).not.toContain("내 답변");
	expect(harness.drafts.has("d-migration")).toBe(false);
	const cancelled = migrationDecision({}, { status: "closed", allowedActions: [], answer: { cancelled: true }, reason: "user_cancelled" });
	const gone = inboxHarness(cancelled).render(cancelled);
	expect(gone.querySelectorAll(".inbox-tool-migration-item .inbox-chip")).toEqual([]);
	expect(gone.querySelectorAll(".inbox-note").map((node) => node.textContent)).toContain("확인을 취소했습니다. 바뀐 것은 없습니다.");
	expect(gone.querySelectorAll(".inbox-tool-migration-item")).toHaveLength(4);
});

test("C9: the English migration card renders the English dictionary on the same DOM", () => {
	inLanguage("en", () => {
		const decision = migrationDecision();
		const li = inboxHarness(decision).render(decision);
		expect(li.querySelector(".inbox-question")?.textContent).toBe("Confirm existing permissions");
		expect(li.querySelectorAll(".inbox-tool-migration-label").map((node) => node.textContent)).toEqual(["Read the knowledge folder", "Write in the knowledge folder (outputs, notes, MEMORY.md)", "Conversation history search", "Web search"]);
		expect(facts(li.querySelectorAll(".inbox-tool-migration-item")[3]!)).toEqual([["Tools", "Web search"], ["Origin", "From this agent's settings (agent.md)"]]);
		expect(li.querySelectorAll(".inbox-tool-migration-item")[0]!.querySelectorAll(".inbox-tool-migration-choice").map((button) => button.textContent)).toEqual(["Allow", "Do not allow"]);
		expect(li.querySelector("[data-choice=\"apply\"]")?.textContent).toBe("Apply choices");
		expect(li.querySelector("[data-choice=\"cancel\"]")?.textContent).toBe("Cancel");
	});
});

const EDITOR_FUNCTIONS = [
	"make", "peSpan", "peButton", "peSection", "renderSwitch", "renderToolPermissions", "drawToolPermissions", "renderToolGrantRow", "diffLine", "renderScopeEditor", "refreshToolPermissions",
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
	editing: Map<string, unknown>;
	confirmAll: boolean;
	search: SearchView;
}

const search = (patch: Partial<SearchView> = {}): SearchView => ({ query: "", status: "ready", catalog: catalog(), note: null, adding: new Set(), ...patch });

function editorHarness(view: Partial<EditorView> = {}) {
	const document = new FakeDocument();
	const agentToolView: EditorView = { agentId: "abcdef01", status: "ready", page: page(), note: null, busy: new Set(), editing: new Map(), confirmAll: false, search: search(), ...view };
	const loadToolCatalog = spy(Promise.resolve());
	const addToolGrant = spy(Promise.resolve());
	const context = {
		document, t, keep, agentToolView, agentView: { editor: { kind: "agent", id: "abcdef01" } },
		revokeGrant: () => Promise.resolve(), revokeAllGrants: () => Promise.resolve(), submitScopeEdit: () => Promise.resolve(), loadToolPermissions: () => Promise.resolve(), openInbox: () => {},
		loadToolCatalog: loadToolCatalog.fn, addToolGrant: addToolGrant.fn,
		infoTipButton: (text: string) => Object.assign(new FakeNode("button"), { className: "info-tip", textContent: text }),
		...agentsModule, ...decisionsModule,
	};
	const fns = appFunctions<Record<(typeof EDITOR_FUNCTIONS)[number], (...args: unknown[]) => FakeNode>>(app, EDITOR_FUNCTIONS, context);
	const render = (agentId = "abcdef01") => {
		const section = fns.renderToolPermissions(agentId);
		document.body.replaceChildren(section);
		return section;
	};
	return { document, view: agentToolView, loadToolCatalog, addToolGrant, render };
}

const type = (section: FakeNode, query: string) => {
	const input = section.querySelector("#pe-tool-search")!;
	input.value = query;
	input.dispatch("input");
	return section.querySelector("#pe-tool-search-results")!;
};

const resultRows = (results: FakeNode) => results.querySelectorAll(".pe-tool-result").map((row) => [row.dataset.tool, row.querySelector(".pe-tool-add") ? "추가" : row.querySelector(".inbox-chip")?.textContent]);

test("item 2: the permission search lists one row per tool with 추가 or 허용됨 and adds the whole tool", () => {
	const harness = editorHarness();
	const section = harness.render();
	const input = section.querySelector("#pe-tool-search")!;
	expect([input.tagName, input.type, input.placeholder, input.getAttribute("aria-label"), input.getAttribute("autocomplete"), input.value]).toEqual(["input", "search", "권한 검색 (예: 브라우저, 웹, 파일)", "권한 검색", "off", ""]);
	expect(input.className).toBe("pe-input pe-tool-search-input");
	expect(section.querySelector(".pe-tool-search")?.getAttribute("role")).toBe("search");
	const results = section.querySelector("#pe-tool-search-results")!;
	expect(results.getAttribute("aria-live")).toBe("polite");
	expect(results.childNodes).toEqual([]);
	expect(section.querySelectorAll(".pe-tool-row")).toHaveLength(2);
	expect(type(section, "   ").childNodes).toEqual([]);
	const browser = type(section, "브라우저");
	// Agent isolation todo 26 attempt 2: a granted tool's mark is its grant row's state (this fixture's sessions applied it).
	expect(resultRows(browser)).toEqual([
		["zgw_aside", "허가됨"],
	]);
	const rows = browser.querySelectorAll(".pe-tool-result");
	expect(rows[0]!.querySelector(".pe-tool-name")?.text).toBe("Aside 브라우저 제어 zgw_aside");
	expect(rows[0]!.querySelector(".pe-tool-name small.tool-internal-name")?.textContent).toBe("zgw_aside");
	expect(rows[0]!.querySelector(".pe-tool-sub")?.textContent).toBe(t("decisions.tool.about.zgw_aside"));
	expect(rows[0]!.dataset.operation).toBeUndefined();
	expect(rows[0]!.querySelector(".inbox-chip")?.className).toBe("inbox-chip chip-allowed");
	expect(rows[0]!.querySelector(".pe-tool-add")).toBeNull();
	const web = type(section, "웹");
	const add = web.querySelector(".pe-tool-add")!;
	expect([add.textContent, add.className, add.getAttribute("aria-label"), add.disabled]).toEqual(["추가", "text-btn primary pe-tool-add", "웹 검색 추가", false]);
	add.click();
	expect(harness.addToolGrant.calls).toHaveLength(1);
	expect(harness.addToolGrant.calls[0]![0]).toBe("abcdef01");
	expect(harness.addToolGrant.calls[0]![1]).toEqual({ toolName: "web_search", operations: ["search"], tool: "웹 검색", about: t("decisions.tool.about.web_search"), granted: false });
	expect(resultRows(type(section, "웹"))).toEqual([["web_search", "추가"], ["webfetch", "추가"]]);
	expect(type(section, "웹").querySelectorAll(".pe-tool-sub").map((node) => node.textContent)).toEqual([t("decisions.tool.about.web_search"), t("decisions.tool.about.webfetch")]);
	// Agent isolation todo 26 attempt 2: the mark is the grant row's state; this fixture's read grant needs its target confirmed.
	expect(resultRows(type(section, "파일"))).toEqual([["read", t("agents.tool.state.suspended")], ["write", "추가"], ["edit", "추가"]]);
	expect(resultRows(type(section, "지식"))).toEqual(resultRows(type(section, "파일")));
	const none = type(section, "zzz");
	expect(none.querySelectorAll(".pe-tool-result")).toEqual([]);
	expect(none.querySelector(".pe-tool-search-empty")?.textContent).toBe("검색어에 맞는 권한이 없습니다.");
	expect(type(section, "").childNodes).toEqual([]);
	expect(harness.view.search.query).toBe("");
	expect(harness.loadToolCatalog.calls).toEqual([]);
	expect(section.querySelectorAll(".pe-tool-row")).toHaveLength(2);
	expect(section.querySelector("#pe-tool-revoke-all")).not.toBeNull();
});

test("item 2: the first query loads the catalog once and shows the loading line; a failure shows the error line with retry; an older gateway says so; the query and the rows survive a redraw", () => {
	const idle = editorHarness({ search: search({ status: "idle", catalog: null }) });
	const section = idle.render();
	expect(idle.loadToolCatalog.calls).toEqual([]);
	const results = type(section, "웹");
	expect(idle.loadToolCatalog.calls).toEqual([["abcdef01", { force: true }]]);
	expect(results.querySelectorAll(".pe-tool-result")).toEqual([]);
	idle.view.search.status = "loading";
	type(section, "웹 검");
	expect(idle.loadToolCatalog.calls).toHaveLength(1);
	const status = section.querySelector("#pe-tool-search-results .pe-tool-status")!;
	expect([status.textContent, status.getAttribute("role"), status.classList.contains("error")]).toEqual(["권한 목록을 불러오는 중입니다…", "status", false]);
	const failed = editorHarness({ search: search({ query: "웹", status: "failed", catalog: null, note: { text: "연결 실패 설명", error: true } }) });
	const failedResults = failed.render().querySelector("#pe-tool-search-results")!;
	expect(failedResults.querySelector(".pe-tool-status")?.textContent).toBe("연결 실패 설명");
	expect(failedResults.querySelector(".pe-tool-status")?.classList.contains("error")).toBe(true);
	const retry = failedResults.querySelector(".pe-tool-retry")!;
	expect(retry.textContent).toBe("다시 시도");
	retry.click();
	expect(failed.loadToolCatalog.calls).toEqual([["abcdef01", { force: true }]]);
	const unsupported = editorHarness({ search: search({ query: "웹", status: "unsupported", catalog: null }) }).render().querySelector("#pe-tool-search-results")!;
	expect(unsupported.querySelector(".pe-tool-status")?.textContent).toBe("이 게이트웨이 버전은 아직 권한 검색을 지원하지 않습니다.");
	expect(unsupported.querySelector(".pe-tool-retry")).toBeNull();
	const kept = editorHarness({ search: search({ query: "웹", adding: new Set(["web_search"]) }) });
	const redrawn = kept.render();
	expect(redrawn.querySelector("#pe-tool-search")?.value).toBe("웹");
	expect(resultRows(redrawn.querySelector("#pe-tool-search-results")!)).toEqual([["web_search", "추가"], ["webfetch", "추가"]]);
	expect(redrawn.querySelectorAll(".pe-tool-add").map((button) => button.disabled)).toEqual([true, false]);
	expect(kept.loadToolCatalog.calls).toEqual([]);
	// A ready catalog with an explanation left by a failed add keeps that line above the rows.
	const noted = editorHarness({ search: search({ query: "웹", note: { text: agents.toolPermissionErrorLine("tool_not_found", 404), error: true } }) }).render().querySelector("#pe-tool-search-results")!;
	expect(noted.querySelector(".pe-tool-status")?.textContent).toBe("이 게이트웨이에 없는 도구입니다. 검색 결과를 다시 불러왔습니다.");
	expect(noted.querySelectorAll(".pe-tool-result")).toHaveLength(2);
	// Another agent's editor starts with an empty search of its own.
	const other = editorHarness({ agentId: "zzzz0001", search: search({ query: "웹" }) });
	other.render();
	expect(other.view.search).toEqual({ query: "", status: "idle", catalog: null, note: null, adding: new Set() });
});

test("item 2: the English search renders the English labels, and the empty state and the grant rows read the display names", () => {
	inLanguage("en", () => {
		const harness = editorHarness({ page: page({ items: [] }) });
		const section = harness.render();
		expect(section.querySelector(".pe-empty")?.textContent).toBe("When the agent needs a tool during its work, it asks for permission in the inbox.");
		const input = section.querySelector("#pe-tool-search")!;
		expect([input.placeholder, input.getAttribute("aria-label")]).toEqual(["Search permissions (e.g. browser, web, file)", "Search permissions"]);
		const results = type(section, "browser");
		const rows = results.querySelectorAll(".pe-tool-result");
		expect(rows).toHaveLength(1);
		// The loaded list holds no grant of the tool, so its mark is unconfirmed (agent isolation todo 26 attempt 2).
		expect(rows[0]!.querySelector(".inbox-chip")?.textContent).toBe("Not confirmed");
		const add = type(section, "web").querySelector(".pe-tool-add")!;
		expect(add.textContent).toBe("Add");
		expect(add.getAttribute("aria-label")).toBe("Add Web search");
		expect(rows[0]!.querySelector(".pe-tool-sub")?.textContent).toBe(t("decisions.tool.about.zgw_aside"));
		expect(type(section, "nothing-here").querySelector(".pe-tool-search-empty")?.textContent).toBe("No permission matches this search.");
	});
	const ko = editorHarness({ page: page({ items: [] }) }).render();
	expect(ko.querySelector(".pe-empty")?.textContent).toBe("에이전트가 작업 중 도구가 필요하면 확인함으로 권한을 요청합니다.");
	expect(ko.querySelector("#pe-tool-search")).not.toBeNull();
	const listed = editorHarness().render();
	expect(listed.querySelectorAll(".pe-tool-row .pe-tool-name").map((node) => node.text)).toEqual(["Aside 브라우저 제어 zgw_aside 허가됨", "지식 폴더 읽기 read 대상 확인 필요"]);
});

const SEARCH_TRANSPORT = ["ensureAgentToolClient", "agentToolFetch", "agentToolClientLine", "toolPermissionFailure", "loadToolCatalog", "addToolGrant", "refreshToolSearchResults", "renderToolSearchResults", "renderToolSearchRow", "make", "peButton"] as const;

type Responder = (url: string, init: RequestInit) => { status: number; body: unknown } | null;

/** A document whose lookups wake the waiters: the functions redraw the results node after every state change. */
class WatchedDocument extends FakeDocument {
	readonly waiters: (() => void)[] = [];
	override getElementById(id: string): FakeNode | null {
		for (const waiter of this.waiters.splice(0)) waiter();
		return super.getElementById(id);
	}
}

function searchTransport(responses: Responder[], view: Partial<EditorView> = {}) {
	const document = new WatchedDocument();
	const results = new FakeNode("div");
	results.id = "pe-tool-search-results";
	document.body.append(results);
	const agentToolView: EditorView = { agentId: "abcdef01", status: "ready", page: page(), note: null, busy: new Set(), editing: new Map(), confirmAll: false, search: search({ query: "웹", status: "idle", catalog: null }), ...view };
	const calls: { url: string; init: RequestInit & { headers?: Record<string, string> } }[] = [];
	const fetchFake = async (url: string, init: RequestInit = {}) => {
		calls.push({ url, init: init as (typeof calls)[number]["init"] });
		for (const responder of responses) {
			const answer = responder(url, init);
			if (answer) return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => answer.body };
		}
		throw new Error(`unexpected fetch ${url}`);
	};
	const loadToolPermissions = spy(Promise.resolve());
	const context: Record<string, unknown> = {
		fetch: fetchFake, t, document, AbortSignal, agentToolView, loadToolPermissions: loadToolPermissions.fn, RELOAD_AFTER: new Set(["conflict", "stale", "gone"]),
		...agentsModule, ...decisionsModule,
	};
	const source = SEARCH_TRANSPORT.map((name) => appFunction(app, name)).join("\n");
	const fns = new Function(...Object.keys(context), `let agentToolClient = null; let agentToolClientPromise = null; let agentToolClientRefused = false;\n${source}\nreturn { loadToolCatalog, addToolGrant };`)(...Object.values(context)) as {
		loadToolCatalog(agentId: string, options?: { force?: boolean }): Promise<void>;
		addToolGrant(agentId: string, row: CatalogRow): Promise<void>;
	};
	/** Resolves at the first redraw after which `ready` holds; the redraw follows every state change of the search. */
	const until = (ready: () => boolean) => new Promise<void>((resolve) => {
		const check = () => {
			if (ready()) resolve();
			else document.waiters.push(check);
		};
		check();
	});
	return { calls, view: agentToolView, results, loadToolPermissions, fns, until };
}

const OWNER_HEADERS = { "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": "nonce-1", "x-zigmini-features": "agent-tool-permissions-v1" };
const clientIssue: Responder = (url, init) => (url === "/api/agent-tool-client" && init.method === "POST" ? { status: 200, body: { client: "web", pageNonce: "nonce-1", generation: "gen-1" } } : null);
const CATALOG_URL = "/api/agents/abcdef01/tool-permissions/catalog";
const GRANT_URL = "/api/agents/abcdef01/tool-permissions/grant";

test("item 2 transport: the catalog loads through the owner session with the owner headers and the rows draw in the live results node; an older gateway, a refusal and a bad body are explained", async () => {
	const harness = searchTransport([clientIssue, (url, init) => (url === CATALOG_URL && init.method === "GET" ? { status: 200, body: catalog() } : null)]);
	await harness.fns.loadToolCatalog("abcdef01", { force: true });
	expect(harness.calls.map((call) => call.url)).toEqual(["/api/agent-tool-client", CATALOG_URL]);
	expect(harness.calls[1]!.init.headers).toEqual(OWNER_HEADERS);
	expect(harness.view.search.status).toBe("ready");
	expect(harness.view.search.catalog).toEqual(catalog());
	expect(resultRows(harness.results)).toEqual([["web_search", "추가"], ["webfetch", "추가"]]);
	const older = searchTransport([clientIssue, (url) => (url === CATALOG_URL ? { status: 404, body: { error: "not_found" } } : null)]);
	await older.fns.loadToolCatalog("abcdef01");
	expect(older.view.search.status).toBe("unsupported");
	expect(older.results.querySelector(".pe-tool-status")?.textContent).toBe("이 게이트웨이 버전은 아직 권한 검색을 지원하지 않습니다.");
	const refused = searchTransport([(url) => (url === "/api/agent-tool-client" ? { status: 403, body: { error: "forbidden_origin" } } : null)]);
	await refused.fns.loadToolCatalog("abcdef01");
	expect(refused.calls.map((call) => call.url)).toEqual(["/api/agent-tool-client"]);
	expect(refused.view.search).toMatchObject({ status: "failed", note: { text: "이 화면에서는 도구 권한을 바꿀 수 없습니다. 게이트웨이 주소로 직접 연 웹 화면에서 바꿔 주세요.", error: true } });
	expect(refused.results.querySelector(".pe-tool-retry")?.textContent).toBe("다시 시도");
	const broken = searchTransport([clientIssue, (url) => (url === CATALOG_URL ? { status: 200, body: { agentId: "abcdef01" } } : null)]);
	await broken.fns.loadToolCatalog("abcdef01");
	expect(broken.view.search).toMatchObject({ status: "failed", catalog: null, note: { text: "게이트웨이가 요청을 처리하지 못했습니다. 바뀐 것은 없습니다.", error: true } });
	const down = searchTransport([clientIssue, (url) => (url === CATALOG_URL ? { status: 500, body: null } : null)]);
	await down.fns.loadToolCatalog("abcdef01");
	expect(down.view.search.status).toBe("failed");
	// A load for another agent, or while one is in flight, does nothing.
	const other = searchTransport([clientIssue]);
	await other.fns.loadToolCatalog("zzzz0001");
	expect(other.calls).toEqual([]);
	const busy = searchTransport([clientIssue], { search: search({ query: "웹", status: "loading", catalog: null }) });
	await busy.fns.loadToolCatalog("abcdef01");
	expect(busy.calls).toEqual([]);
});

test("item 2 transport: 추가 posts every catalog operation under the owner headers then reloads the grant list and catalog", async () => {
	const row = decisions.searchToolCatalog(catalog(), "브라우저")[0]!;
	const after = catalog({ tools: catalog().tools.map((tool) => (tool.toolName === "zgw_aside" ? { ...tool, granted: ["read", "view"] } : tool)) });
	const harness = searchTransport([
		clientIssue,
		(url, init) => (url === GRANT_URL && init.method === "POST" ? { status: 200, body: { grant: { id: "g9", revision: 1 }, policyRevision: 5 } } : null),
		(url) => (url === CATALOG_URL ? { status: 200, body: after } : null),
	], { search: search({ query: "브라우저" }) });
	await harness.fns.addToolGrant("abcdef01", row);
	const post = harness.calls.find((call) => call.url === GRANT_URL)!;
	expect(post.init.headers).toEqual({ "content-type": "application/json", ...OWNER_HEADERS });
	const body = JSON.parse(String(post.init.body)) as Record<string, unknown>;
	expect(Object.keys(body)).toEqual(["operationId", "toolName", "operations"]);
	expect(body.operationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	expect(body.toolName).toBe("zgw_aside");
	expect(body.operations).toEqual(["read", "view", "open_owned", "navigate", "click", "fill", "close"]);
	expect(harness.loadToolPermissions.calls).toEqual([["abcdef01"]]);
	expect(harness.view.note).toEqual({ text: t("agents.tool.search.added", { tool: "Aside 브라우저 제어" }), error: false });
	await harness.until(() => harness.view.search.status === "ready");
	expect(harness.view.search.catalog).toEqual(after);
	expect(harness.view.search.adding.size).toBe(0);
	// The reloaded list holds the applied grant, so the mark is its row state (agent isolation todo 26 attempt 2).
	expect(resultRows(harness.results)).toEqual([["zgw_aside", t("agents.tool.state.allowed")]]);
	const missing = searchTransport([
		clientIssue,
		(url) => (url === GRANT_URL ? { status: 404, body: { error: "tool_not_found" } } : null),
		(url) => (url === CATALOG_URL ? { status: 200, body: catalog() } : null),
	], { search: search({ query: "브라우저" }) });
	await missing.fns.addToolGrant("abcdef01", row);
	expect(missing.view.search.note).toEqual({ text: "이 게이트웨이에 없는 도구입니다. 검색 결과를 다시 불러왔습니다.", error: true });
	expect(missing.loadToolPermissions.calls).toEqual([]);
	expect(missing.view.note).toBeNull();
	await missing.until(() => missing.view.search.status === "ready");
	expect(missing.view.search.note?.text).toBe("이 게이트웨이에 없는 도구입니다. 검색 결과를 다시 불러왔습니다.");
	expect(missing.results.querySelector(".pe-tool-status")?.textContent).toBe("이 게이트웨이에 없는 도구입니다. 검색 결과를 다시 불러왔습니다.");
	expect(missing.results.querySelectorAll(".pe-tool-result")).toHaveLength(1);
	const invalid = searchTransport([clientIssue, (url) => (url === GRANT_URL ? { status: 400, body: { error: "tool_request_invalid" } } : null)], { search: search({ query: "브라우저" }) });
	await invalid.fns.addToolGrant("abcdef01", row);
	expect(invalid.view.search).toMatchObject({ status: "ready", note: { text: "요청 형식을 게이트웨이가 받지 않았습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.", error: true } });
	expect(invalid.calls.filter((call) => call.url === CATALOG_URL)).toEqual([]);
	expect(invalid.results.querySelector(".pe-tool-status.error")?.textContent).toBe("요청 형식을 게이트웨이가 받지 않았습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.");
	const twice = searchTransport([clientIssue], { search: search({ query: "브라우저", adding: new Set(["zgw_aside"]) }) });
	await twice.fns.addToolGrant("abcdef01", row);
	expect(twice.calls).toEqual([]);
});

test("app.js wiring: the card title and the inbox item use the tool-card helpers, the generic card cancel skips the migration card, and the editor mounts the search once", () => {
	const fn = (name: string) => appFunction(app, name);
	expect(fn("renderCardBody")).toContain("const tool = isToolCard(decision);");
	// The chat card, the inbox item and the side column take a decision's title from one function, which asks the tool-card helper first.
	expect(fn("decisionTitle")).toContain("if (isToolCard(decision)) return toolCardTitle(decision);");
	expect(fn("renderCardBody")).toContain("decisionTitle(decision)");
	expect(fn("renderInboxItem")).toContain("const tool = isToolCard(decision);");
	expect(fn("renderInboxItem")).toContain('make("div", "inbox-question", decisionTitle(decision))');
	expect(fn("renderToolGrantFields")).toContain("if (isToolMigration(decision)) return renderToolMigrationFields(decision, p, locked);");
	expect(fn("renderDecisionActions")).toContain("!isToolMigration(decision)");
	expect(fn("drawToolPermissions").match(/renderToolSearch\(/g)).toHaveLength(1);
	expect(fn("drawToolPermissions")).toContain("parts.push(renderToolSearch(agentId));");
	expect(fn("addToolGrant")).toContain("toolGrantRequest(");
	expect(fn("loadToolCatalog")).toContain("toolCatalogRequest(");
	expect(app.split("\n").filter((line) => /[\u3131-\uD79D]/.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line))).toEqual([]);
	deepEqualCss();
});

function deepEqualCss() {
	// The registered name is the smaller, quieter line under the display name.
	const size = (selector: string) => Number.parseFloat(cssDeclared(css, selector, "font-size"));
	expect(size(".tool-internal-name")).toBeLessThan(size(".inbox-tool"));
	expect(cssDeclared(css, ".tool-internal-name", "color")).toBe("var(--ink-soft)");
	expect(css).toMatch(/^\.inbox-tool-migration-item \{[^\n]*border: 1px solid var\(--line-strong\);[^\n]*background: var\(--bar\);/m);
	expect(css).toMatch(/^\.pe-tool-search \{[^\n]*display: flex;/m);
	// Adding a tool is the way on, so its button wears the material of the main action (theme.css), as the send button does.
	expect(appFunction(app, "renderToolSearchRow")).toContain('"text-btn primary pe-tool-add"');
	const theme = read("web/theme.css"), main = cssDeclared(theme, ".send", "--tint");
	expect(main).toContain("rgb(");
	expect(cssDeclared(theme, ".text-btn.primary", "--tint")).toBe(main);
	const from = css.indexOf(".inbox-tool {"), to = css.indexOf("/* Forced new session", from);
	expect([from > 0, to > from]).toEqual([true, true]);
	const section = css.slice(from, to);
	expect(section.replace(/\/\*[\s\S]*?\*\//g, "").match(/#[0-9a-f]{3,8}\b|rgba?\(/gi)).toBeNull();
	for (const rule of section.matchAll(/(?:margin|padding|gap)(?:-[a-z]+)?: ([^;]+);/g)) {
		for (const value of rule[1]!.match(/\d+(?=px)/g) ?? []) expect([0, 2, 4, 6, 8, 10, 12, 16, 24], rule[0]).toContain(Number(value));
	}
	for (const rule of section.matchAll(/font-size: (\d+)px/g)) expect([11, 12, 13, 14, 15], rule[0]).toContain(Number(rule[1]));
	const phone = css.slice(css.indexOf("@media (max-width: 640px)", css.indexOf(".inbox-tool {")));
	expect(phone).toMatch(/\.inbox-tool-migration-choice, \.pe-tool-add, \.pe-tool-search-results \.pe-tool-retry, \.pe-tool-search-input \{ min-height: 44px;/);
}

test("every migration, about, alias and search key exists in both languages and the migration labels match design.md", () => {
	const keys = (file: string, prefix: string) => [...new Set([...read(file).matchAll(new RegExp(`"(${prefix.replaceAll(".", "\\.")}[^"]+)"`, "g"))].map((match) => match[1]!))];
	const migration = keys("web/i18n/decisions.js", "decisions.tool.migration.");
	expect(migration.length).toBeGreaterThanOrEqual(20);
	// One description and one alias list per tool the owner can add (src/agent/tool-catalog.ts OWNER_GRANT_TOOLS; agent isolation todo 26).
	const owned = OWNER_GRANT_TOOLS.map((tool) => tool.name).sort();
	expect(keys("web/i18n/decisions.js", "decisions.tool.about.").map((key) => key.slice("decisions.tool.about.".length)).sort()).toEqual(owned);
	expect(keys("web/i18n/decisions.js", "decisions.tool.aliases.").map((key) => key.slice("decisions.tool.aliases.".length)).sort()).toEqual(owned);
	expect(keys("web/i18n/agents.js", "agents.tool.search.").length).toBeGreaterThanOrEqual(8);
	for (const key of [...migration, ...keys("web/i18n/decisions.js", "decisions.tool.about."), ...keys("web/i18n/agents.js", "agents.tool.search.")]) {
		expect(inLanguage("ko", () => t(key)), key).not.toBe(key);
		expect(inLanguage("en", () => t(key)), key).not.toBe(key);
	}
	const design = read(".omo/evidence/agent-tool-request-f93e1399/design.md");
	for (const [id, ko, en] of [["knowledge_read", "지식 폴더 읽기", "Read the knowledge folder"], ["knowledge_write", "지식 폴더에 쓰기(outputs, notes, MEMORY.md)", "Write in the knowledge folder (outputs, notes, MEMORY.md)"], ["history_search", "대화 기록 검색", "Conversation history search"], ["web", "웹 검색", "Web search"]] as const) {
		expect(inLanguage("ko", () => t(`decisions.tool.migration.item.${id}`))).toBe(ko);
		expect(inLanguage("en", () => t(`decisions.tool.migration.item.${id}`))).toBe(en);
		expect(design).toContain(ko);
		expect(design).toContain(en);
	}
	expect(ALL_ALLOW).toEqual({ knowledge_read: "allow", knowledge_write: "allow", history_search: "allow", web: "allow" });
});
