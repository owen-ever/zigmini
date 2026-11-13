import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { DecisionInfo } from "../../src/protocol.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { ASIDE_KEY, DIGEST, READ_KEY, agentName, grant, page, plainDecision, toolDecision, type CatalogBody, type GrantRecord, type Modules } from "./agent-tool-web.guards.ts";

// Mutation guard tests for the human tool names, the migration card and the permission search of work f93e1399: the
// dictionary helpers, the migration view/answer/outcome and the catalog search of web/decisions.js, and the catalog and
// grant requests of web/agents.js. Like agent-tool-web.guards.ts they take the modules as a parameter so the mutation
// run (test/mutation/agent-tool-web-names.test.ts) can execute them against a mutated copy; node:assert is used so a
// killed mutant does not fail the test. The DOM renderers of app.js are covered by test/unit/agent-tool-names.test.ts.

export { load } from "./agent-tool-web.guards.ts";

/** A knowledge root that is not a home folder; the labels must never show it. */
export const KNOWLEDGE = "/private-root/agents/abcdef01/knowledge";
const LEGACY = "legacy:unbound";
const key = (sourceKind: string, ownerId: string, originalName: string): GrantRecord["toolKey"] => ({ sourceKind, ownerId, originalName, registrationDigest: LEGACY });

/** The items src/agent/definition.ts legacyToolScopes lists for a legacy agent with `tools.web: true` in agent.md. */
export const MIGRATION_ITEMS = [
	{ id: "knowledge_read", source: "implicit", grants: [{ toolKey: key("builtin", "engine", "read"), operations: ["read", "list"], resources: [`path:${KNOWLEDGE}`] }] },
	{ id: "knowledge_write", source: "implicit", grants: ["write", "edit"].map((name) => ({ toolKey: key("builtin", "engine", name), operations: ["write"], resources: [`path:${KNOWLEDGE}/MEMORY.md`, `path:${KNOWLEDGE}/notes`, `path:${KNOWLEDGE}/outputs`] })) },
	{ id: "history_search", source: "implicit", grants: [{ toolKey: key("gateway", "gateway", "zgw_agent_history_search"), operations: ["search"], resources: [] }] },
	{ id: "web", source: "agent", grants: [{ toolKey: key("builtin", "engine", "web_search"), operations: ["search"], resources: ["provider:engine/web_search"] }] },
];

export function migrationDecision(payload: Record<string, unknown> = {}, patch: Partial<DecisionInfo> = {}): DecisionInfo {
	return toolDecision({}, { id: "d-migration", payload: { purpose: "agent_tool_migration", agentId: "abcdef01", items: MIGRATION_ITEMS, proposalDigest: DIGEST, ...payload }, ...patch });
}

export const ALL_ALLOW = { knowledge_read: "allow", knowledge_write: "allow", history_search: "allow", web: "allow" } as const;
export const MIXED = { knowledge_read: "allow", knowledge_write: "deny", history_search: "allow", web: "deny" } as const;

/** GET .../tool-permissions/catalog of an agent that holds zgw_aside read and both read operations (design.md). */
export function catalog(patch: Partial<CatalogBody> = {}): CatalogBody {
	return {
		agentId: "abcdef01", mode: "legacy",
		tools: [
			{ toolName: "zgw_aside", toolKey: ASIDE_KEY, operations: ["read", "view", "open_owned", "navigate", "click", "fill", "close"], granted: ["read"] },
			{ toolName: "web_search", toolKey: key("builtin", "engine", "web_search"), operations: ["search"], granted: [] },
			{ toolName: "webfetch", toolKey: key("builtin", "engine", "webfetch"), operations: ["fetch"], granted: [] },
			{ toolName: "read", toolKey: READ_KEY, operations: ["read", "list"], granted: ["read", "list"] },
			{ toolName: "write", toolKey: key("builtin", "engine", "write"), operations: ["write"], granted: [] },
			{ toolName: "edit", toolKey: key("builtin", "engine", "edit"), operations: ["write"], granted: [] },
			{ toolName: "zgw_agent_history_search", toolKey: key("gateway", "gateway", "zgw_agent_history_search"), operations: ["search"], granted: [] },
		],
		...patch,
	};
}

const NAMES: Record<string, [string, string]> = {
	zgw_aside: ["Aside 브라우저 제어", "Aside browser control"],
	web_search: ["웹 검색", "Web search"],
	webfetch: ["웹 페이지 가져오기", "Web page fetch"],
	read: ["지식 폴더 읽기", "Read the knowledge folder"],
	write: ["지식 폴더에 파일 쓰기", "Write files in the knowledge folder"],
	edit: ["지식 폴더 파일 고치기", "Edit files in the knowledge folder"],
	zgw_agent_history_search: ["대화 기록 검색", "Conversation history search"],
};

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
	{ name: "names-every-grantable-tool-has-the-design-display-name-in-both-languages", run: (m) => {
		for (const [name, [ko, en]] of Object.entries(NAMES)) {
			inLanguage(m, "ko", () => strictEqual(m.decisions.toolDisplayName(name), ko, name));
			inLanguage(m, "en", () => strictEqual(m.decisions.toolDisplayName(name), en, name));
			inLanguage(m, "ko", () => strictEqual(m.decisions.toolName({ originalName: name }), ko, name));
		}
		strictEqual(m.decisions.toolDisplayName("frobnicator"), "frobnicator");
		strictEqual(m.decisions.toolDisplayName(""), "");
		strictEqual(m.decisions.toolDisplayName(null), "");
		strictEqual(m.decisions.toolDisplayName(42), "");
		strictEqual(m.decisions.toolName({ originalName: "zgw_aside" }), m.decisions.toolDisplayName("zgw_aside"));
	} },
	{ name: "names-abouts-and-aliases-describe-every-grantable-tool-and-nothing-else", run: (m) => {
		inLanguage(m, "ko", () => {
			strictEqual(m.decisions.toolAbout("zgw_aside"), "탭을 열어 페이지를 읽고, 허용하면 클릭·입력합니다");
			deepStrictEqual(m.decisions.toolAliases("zgw_aside"), ["브라우저", "browser", "어사이드", "aside", "탭", "tab", "클릭", "click", "입력"]);
			deepStrictEqual(m.decisions.toolAliases("web_search"), ["웹", "web", "인터넷", "internet", "검색", "search", "페이지", "page", "url"]);
			deepStrictEqual(m.decisions.toolAliases("webfetch"), m.decisions.toolAliases("web_search"));
			deepStrictEqual(m.decisions.toolAliases("read"), ["파일", "file", "지식", "knowledge", "폴더", "folder", "노트", "notes"]);
			deepStrictEqual(m.decisions.toolAliases("write"), m.decisions.toolAliases("read"));
			deepStrictEqual(m.decisions.toolAliases("edit"), m.decisions.toolAliases("read"));
			deepStrictEqual(m.decisions.toolAliases("zgw_agent_history_search"), ["기록", "history", "대화", "conversation"]);
			for (const name of Object.keys(NAMES)) {
				const about = m.decisions.toolAbout(name);
				ok(about.length > 8 && !about.startsWith("decisions."), `${name}: ${about}`);
			}
		});
		inLanguage(m, "en", () => {
			strictEqual(m.decisions.toolAbout("zgw_aside"), "Opens tabs and reads pages; clicks and types when you allow it");
			for (const name of Object.keys(NAMES)) {
				ok(/^[A-Z]/.test(m.decisions.toolAbout(name)), name);
				const aliases = m.decisions.toolAliases(name).map((alias) => alias.toLowerCase());
				ok(aliases.includes(name === "zgw_aside" ? "browser" : name === "zgw_agent_history_search" ? "history" : /^web/.test(name) ? "web" : "file"), name);
			}
		});
		strictEqual(m.decisions.toolAbout("frobnicator"), "");
		strictEqual(m.decisions.toolAbout(""), "");
		strictEqual(m.decisions.toolAbout(null), "");
		deepStrictEqual(m.decisions.toolAliases("frobnicator"), []);
		deepStrictEqual(m.decisions.toolAliases(null), []);
	} },
	{ name: "names-operation-labels-and-descriptions-cover-every-catalog-operation", run: (m) => {
		for (const lang of ["ko", "en"]) {
			inLanguage(m, lang, () => {
				for (const tool of catalog().tools) {
					for (const operation of tool.operations) {
						const label = m.decisions.operationLabel(tool.toolKey, operation);
						ok(label !== operation && label !== "" && !/_/.test(label), `${lang} ${tool.toolName}.${operation}: ${label}`);
						const description = m.decisions.operationDescription(tool.toolKey, operation);
						ok(description !== operation && description !== "", `${lang} ${tool.toolName}.${operation}: ${description}`);
					}
				}
			});
		}
		inLanguage(m, "ko", () => {
			deepStrictEqual(["read", "view", "open_owned", "navigate", "click", "fill", "close"].map((operation) => m.decisions.operationLabel(ASIDE_KEY, operation)), ["탭 읽기", "탭 화면 캡처", "작업 탭 열기", "탭 이동", "클릭", "입력", "탭 닫기"]);
			strictEqual(m.decisions.operationLabel(READ_KEY, "list"), "목록 보기");
			strictEqual(m.decisions.operationLabel({ originalName: "webfetch" }, "fetch"), "가져오기");
			strictEqual(m.decisions.operationDescription(READ_KEY, "list"), "지식 폴더의 파일 목록 보기");
			strictEqual(m.decisions.operationDescription({ originalName: "edit" }, "write"), "outputs, notes, MEMORY.md의 파일 고치기");
			strictEqual(m.decisions.operationDescription(ASIDE_KEY, "close"), "자기 탭 닫기");
			// No sentence for the pair: the label stands in; no label either: the identifier.
			strictEqual(m.decisions.operationDescription(READ_KEY, "fetch"), "가져오기");
			strictEqual(m.decisions.operationDescription({ originalName: "frobnicator" }, "spin"), "spin");
			strictEqual(m.decisions.operationDescription(READ_KEY, ""), "");
			strictEqual(m.decisions.operationDescription(null, undefined), "");
		});
		inLanguage(m, "en", () => {
			deepStrictEqual(["view", "navigate", "close"].map((operation) => m.decisions.operationLabel(ASIDE_KEY, operation)), ["Capture tab", "Move a tab", "Close a tab"]);
			strictEqual(m.decisions.operationDescription({ originalName: "zgw_agent_history_search" }, "search"), "Search this agent's past conversations");
		});
	} },
	{ name: "names-resources-read-from-the-knowledge-folder-on-and-never-show-the-absolute-path", run: ({ decisions: m }) => {
		strictEqual(m.resourceLabel(`path:${KNOWLEDGE}`), "knowledge");
		strictEqual(m.resourceLabel(`path:${KNOWLEDGE}/notes`), "knowledge/notes");
		strictEqual(m.resourceLabel(`path:${KNOWLEDGE}/MEMORY.md`), "knowledge/MEMORY.md");
		strictEqual(m.resourceLabel(`path:${KNOWLEDGE}/outputs/2026/report.md`), "knowledge/outputs/2026/report.md");
		strictEqual(m.resourceLabel("path:/private-root/elsewhere/z.txt"), "z.txt");
		strictEqual(m.resourceLabel("path:"), null);
		strictEqual(m.resourceLabel("provider:engine/web_search"), null);
		strictEqual(m.resourceLabel("knowledge/notes"), null);
		strictEqual(m.resourceLabel(null), null);
		strictEqual(m.resourceLabel(7), null);
		strictEqual(m.resourcesText([`path:${KNOWLEDGE}/MEMORY.md`, `path:${KNOWLEDGE}/notes`, `path:${KNOWLEDGE}/notes`, "provider:engine/web_search", `path:${KNOWLEDGE}/outputs`]), "knowledge/MEMORY.md, knowledge/notes, knowledge/outputs");
		strictEqual(m.resourcesText([`path:${KNOWLEDGE}`]), "knowledge");
		strictEqual(m.resourcesText(["provider:engine/web_search"]), "");
		strictEqual(m.resourcesText([]), "");
		strictEqual(m.resourcesText("x"), "");
		strictEqual(m.resourcesText(null), "");
	} },
	{ name: "migration-a-card-is-detected-only-from-its-purpose-digest-and-item-list", run: (m) => {
		const d = m.decisions;
		strictEqual(d.TOOL_MIGRATION_PURPOSE, "agent_tool_migration");
		strictEqual(d.toolMigrationPayload(migrationDecision())?.proposalDigest, DIGEST);
		strictEqual(d.isToolMigration(migrationDecision()), true);
		strictEqual(d.isToolGrant(migrationDecision()), false);
		strictEqual(d.ownerAnswerRequired(migrationDecision()), true);
		deepStrictEqual([toolDecision(), toolDecision({ purpose: "agent_tool_action" }), migrationDecision(), plainDecision()].map((decision) => d.isToolCard(decision)), [true, true, true, false]);
		strictEqual(d.isToolMigration(toolDecision()), false);
		strictEqual(d.isToolMigration(plainDecision()), false);
		strictEqual(d.toolMigrationPayload(migrationDecision({ purpose: "agent_tool_grant" })), null);
		strictEqual(d.toolMigrationPayload(migrationDecision({ proposalDigest: "short" })), null);
		strictEqual(d.toolMigrationPayload(migrationDecision({ proposalDigest: 42 })), null);
		strictEqual(d.toolMigrationPayload(migrationDecision({ items: "x" })), null);
		strictEqual(d.toolMigrationPayload(migrationDecision({ items: [...MIGRATION_ITEMS, "junk"] })), null);
		strictEqual(d.toolMigrationPayload(migrationDecision({ items: [{ id: "", source: "implicit", grants: [] }] })), null);
		strictEqual(d.toolMigrationPayload(migrationDecision({ items: [{ id: 7, source: "implicit", grants: [] }] })), null);
		strictEqual(d.toolMigrationPayload(migrationDecision({ items: [{ id: "web", source: "agent", grants: "x" }] })), null);
		strictEqual(d.toolMigrationPayload(migrationDecision({ items: [] }))?.purpose, "agent_tool_migration");
		strictEqual(d.toolMigrationPayload({ ...migrationDecision(), payload: null }), null);
		strictEqual(d.toolMigrationPayload({ ...migrationDecision(), payload: "agent_tool_migration" }), null);
		strictEqual(d.toolMigrationPayload(null), null);
		strictEqual(d.isToolCard(null), false);
		inLanguage(m, "ko", () => {
			strictEqual(d.toolCardTitle(migrationDecision()), "기존 도구 권한 확인");
			strictEqual(d.toolCardTitle(toolDecision()), "도구 사용 허가");
			strictEqual(d.toolCardTitle(toolDecision({ purpose: "agent_tool_action" })), "동작 한 번 확인");
			strictEqual(d.toolCardTitle(plainDecision()), null);
		});
		inLanguage(m, "en", () => strictEqual(d.toolCardTitle(migrationDecision()), "Confirm existing permissions"));
	} },
	{ name: "migration-the-korean-view-lists-each-item-with-display-names-readable-resources-and-its-source", run: (m) => {
		inLanguage(m, "ko", () => {
			const view = m.decisions.toolMigrationView(migrationDecision(), { agentName });
			strictEqual(view.title, "기존 도구 권한 확인");
			strictEqual(view.note, "이 에이전트가 지금까지 써 온 도구입니다. 항목마다 계속 허용할지 고른 뒤 적용해 주세요. 허용한 항목은 계속 쓸 수 있고, 그 밖의 도구는 필요할 때 확인함으로 요청합니다.");
			deepStrictEqual(view.rows.map((row) => [row.key, row.label, row.value]), [["agent", "에이전트", "조사 에이전트"]]);
			deepStrictEqual(view.labels, { tools: "도구", resources: "대상", source: "출처" });
			deepStrictEqual(view.items.map((item) => [item.id, item.label, item.tools, item.resources, item.source, item.recorded]), [
				["knowledge_read", "지식 폴더 읽기", "지식 폴더 읽기 - 읽기, 목록 보기", "knowledge", "기본 범위", null],
				["knowledge_write", "지식 폴더에 쓰기(outputs, notes, MEMORY.md)", "지식 폴더에 파일 쓰기 - 쓰기; 지식 폴더 파일 고치기 - 쓰기", "knowledge/MEMORY.md, knowledge/notes, knowledge/outputs", "기본 범위", null],
				["history_search", "대화 기록 검색", "대화 기록 검색 - 검색", "", "기본 범위", null],
				["web", "웹 검색", "웹 검색 - 검색", "", "이 에이전트 설정(agent.md)에서 옴", null],
			]);
			deepStrictEqual(view.items.map((item) => item.internalNames), [["read"], ["write", "edit"], ["zgw_agent_history_search"], ["web_search"]]);
			// Before an answer no item has a chip text.
			deepStrictEqual(view.items.map((item) => item.recordedLabel), ["", "", "", ""]);
			ok(!JSON.stringify(view).includes(KNOWLEDGE), "the absolute knowledge path never shows");
			ok(!JSON.stringify(view).includes(DIGEST));
			deepStrictEqual(view.choices, [{ choice: "allow", label: "허용", cls: "ok" }, { choice: "deny", label: "허용하지 않음", cls: "danger" }]);
			strictEqual(view.submitLabel, "선택한 대로 적용");
			strictEqual(view.cancelLabel, "취소");
			// Unknown ids, sources and malformed grants degrade to the identifier, no source and the readable parts.
			const odd = m.decisions.toolMigrationView(migrationDecision({ items: [
				{ id: "custom_scope", source: "defaults", grants: [{ toolKey: READ_KEY, operations: ["read", "", 7], resources: [`path:${KNOWLEDGE}/notes`] }, "junk", { toolKey: { originalName: "frobnicator" }, operations: [] }] },
				{ id: "bare", source: 3, grants: [] },
			] }));
			deepStrictEqual(odd.items.map((item) => [item.label, item.tools, item.resources, item.source, item.internalNames]), [
				["custom_scope", "지식 폴더 읽기 - 읽기; frobnicator", "knowledge/notes", "공통 설정(defaults.md)에서 옴", ["read", "frobnicator"]],
				["bare", "", "", "", []],
			]);
			strictEqual(odd.rows[0]?.value, "abcdef01");
			deepStrictEqual(m.decisions.toolMigrationView(plainDecision(), { agentName }).items, []);
			strictEqual(m.decisions.toolMigrationView(plainDecision(), { agentName }).rows[0]?.value, "");
			const answered = m.decisions.toolMigrationView(migrationDecision({}, { answer: { toolMigration: { proposalDigest: DIGEST, items: MIXED } } }), { agentName });
			deepStrictEqual(answered.items.map((item) => item.recorded), ["allow", "deny", "allow", "deny"]);
			deepStrictEqual(answered.items.map((item) => item.recordedLabel), ["허용함", "허용 안 함", "허용함", "허용 안 함"]);
		});
	} },
	{ name: "migration-the-english-view-uses-the-english-dictionary", run: (m) => {
		inLanguage(m, "en", () => {
			const view = m.decisions.toolMigrationView(migrationDecision(), { agentName });
			strictEqual(view.title, "Confirm existing permissions");
			deepStrictEqual(view.rows.map((row) => row.label), ["Agent"]);
			deepStrictEqual(view.labels, { tools: "Tools", resources: "Where", source: "Origin" });
			deepStrictEqual(view.items.map((item) => item.label), ["Read the knowledge folder", "Write in the knowledge folder (outputs, notes, MEMORY.md)", "Conversation history search", "Web search"]);
			deepStrictEqual(view.items.map((item) => item.tools), ["Read the knowledge folder - Read, List", "Write files in the knowledge folder - Write; Edit files in the knowledge folder - Write", "Conversation history search - Search", "Web search - Search"]);
			deepStrictEqual(view.items.map((item) => item.source), ["Built-in scope", "Built-in scope", "Built-in scope", "From this agent's settings (agent.md)"]);
			deepStrictEqual(view.choices.map((choice) => choice.label), ["Allow", "Do not allow"]);
			strictEqual(view.submitLabel, "Apply choices");
			strictEqual(view.cancelLabel, "Cancel");
		});
	} },
	{ name: "migration-the-answer-needs-one-choice-per-item-and-sends-only-the-digest-and-the-choices", run: ({ decisions: m }) => {
		const all = m.composeToolMigrationResponse(migrationDecision(), { items: ALL_ALLOW });
		deepStrictEqual(all, { ok: true, response: { toolMigration: { proposalDigest: DIGEST, items: ALL_ALLOW } } });
		ok(all.ok);
		deepStrictEqual(Object.keys(all.response), ["toolMigration"]);
		deepStrictEqual(Object.keys(all.response.toolMigration), ["proposalDigest", "items"]);
		deepStrictEqual(Object.keys(all.response.toolMigration.items), ["knowledge_read", "knowledge_write", "history_search", "web"]);
		const mixed = m.composeToolMigrationResponse(migrationDecision(), { items: { ...MIXED, bogus: "allow" } });
		ok(mixed.ok);
		deepStrictEqual(mixed.response.toolMigration.items, MIXED);
		const denied = m.composeToolMigrationResponse(migrationDecision(), { items: { knowledge_read: "deny", knowledge_write: "deny", history_search: "deny", web: "deny" } });
		ok(denied.ok);
		deepStrictEqual(Object.values(denied.response.toolMigration.items), ["deny", "deny", "deny", "deny"]);
		deepStrictEqual(m.composeToolMigrationResponse(migrationDecision(), { items: { knowledge_read: "allow", knowledge_write: "allow", history_search: "allow" } }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolMigrationResponse(migrationDecision(), { items: { ...ALL_ALLOW, web: "yes" } }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolMigrationResponse(migrationDecision(), { items: { ...ALL_ALLOW, web: true } }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolMigrationResponse(migrationDecision(), {}), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolMigrationResponse(migrationDecision(), { items: "allow" }), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolMigrationResponse(migrationDecision()), { ok: false, reason: "incomplete" });
		deepStrictEqual(m.composeToolMigrationResponse(migrationDecision({ items: [] }), {}), { ok: true, response: { toolMigration: { proposalDigest: DIGEST, items: {} } } });
		deepStrictEqual(m.composeToolMigrationResponse(toolDecision(), { items: ALL_ALLOW }), { ok: false, reason: "unsupported" });
		deepStrictEqual(m.composeToolMigrationResponse(plainDecision(), { items: ALL_ALLOW }), { ok: false, reason: "unsupported" });
		// The grant composer and the generic composer never answer a migration card.
		deepStrictEqual(m.composeToolGrantResponse(migrationDecision(), { choice: "allow" }), { ok: false, reason: "unsupported" });
		deepStrictEqual(m.composeResponse(migrationDecision(), { confirmed: true }), { ok: false, reason: "unsupported" });
		deepStrictEqual(m.composeResponse(migrationDecision(), { value: "allow" }), { ok: false, reason: "unsupported" });
		deepStrictEqual(m.originalChoices(migrationDecision()), []);
	} },
	{ name: "migration-the-recorded-answer-decides-the-outcome-line-and-each-item-chip", run: (m) => {
		const d = m.decisions;
		const answered = (answer: unknown) => migrationDecision({}, { answer: answer as DecisionInfo["answer"], status: "closed", allowedActions: [] });
		strictEqual(d.toolMigrationOutcome(migrationDecision()), null);
		strictEqual(d.toolMigrationOutcome(answered({ toolMigration: { proposalDigest: DIGEST, items: ALL_ALLOW } })), "allowed");
		strictEqual(d.toolMigrationOutcome(answered({ toolMigration: { proposalDigest: DIGEST, items: MIXED } })), "allowed");
		strictEqual(d.toolMigrationOutcome(answered({ toolMigration: { proposalDigest: DIGEST, items: { knowledge_read: "deny", knowledge_write: "deny", history_search: "deny", web: "deny" } } })), "denied");
		strictEqual(d.toolMigrationOutcome(answered({ toolMigration: { proposalDigest: DIGEST, items: {} } })), "denied");
		strictEqual(d.toolMigrationOutcome(answered({ cancelled: true })), "cancelled");
		strictEqual(d.toolMigrationOutcome(answered({ cancelled: false })), null);
		strictEqual(d.toolMigrationOutcome(answered({ confirmed: true })), null);
		strictEqual(d.toolMigrationOutcome(answered({ toolMigration: { proposalDigest: DIGEST, items: "allow" } })), null);
		strictEqual(d.toolMigrationOutcome(toolDecision({}, { answer: { toolMigration: { proposalDigest: DIGEST, items: ALL_ALLOW } } })), null);
		strictEqual(d.toolMigrationOutcome(plainDecision()), null);
		deepStrictEqual(d.toolMigrationChoices(answered({ toolMigration: { proposalDigest: DIGEST, items: { ...MIXED, bogus: "maybe", other: 1 } } })), MIXED);
		strictEqual(d.toolMigrationChoices(migrationDecision()), null);
		strictEqual(d.toolMigrationChoices(answered({ cancelled: true })), null);
		strictEqual(d.toolMigrationChoices(answered({ toolMigration: { proposalDigest: DIGEST } })), null);
		strictEqual(d.toolMigrationChoices(null), null);
		inLanguage(m, "ko", () => {
			strictEqual(d.toolMigrationOutcomeText(answered({ toolMigration: { proposalDigest: DIGEST, items: MIXED } })), "선택한 대로 적용했습니다. 허용한 항목은 계속 쓸 수 있고, 그 밖의 도구는 필요할 때 확인함으로 요청합니다.");
			strictEqual(d.toolMigrationOutcomeText(answered({ toolMigration: { proposalDigest: DIGEST, items: { web: "deny" } } })), "허용한 항목이 없습니다. 에이전트가 도구가 필요하면 확인함으로 요청합니다.");
			strictEqual(d.toolMigrationOutcomeText(answered({ cancelled: true })), "확인을 취소했습니다. 바뀐 것은 없습니다.");
			strictEqual(d.toolMigrationOutcomeText(migrationDecision()), null);
		});
		inLanguage(m, "en", () => {
			strictEqual(d.toolMigrationOutcomeText(answered({ toolMigration: { proposalDigest: DIGEST, items: ALL_ALLOW } })), "Your choices were applied. The allowed items stay usable; the agent asks in the inbox for anything else.");
			strictEqual(d.toolMigrationOutcomeText(answered({ cancelled: true })), "The confirmation was cancelled. Nothing changed.");
		});
	} },
	{ name: "search-lists-nothing-for-an-empty-query-and-matches-names-aliases-descriptions-and-internal-names", run: (m) => {
		inLanguage(m, "ko", () => {
			const d = m.decisions;
			const pairs = (rows: { toolName: string; operation: string }[]) => rows.map((row) => `${row.toolName}.${row.operation}`);
			deepStrictEqual(d.searchToolCatalog(catalog(), ""), []);
			deepStrictEqual(d.searchToolCatalog(catalog(), "   "), []);
			deepStrictEqual(d.searchToolCatalog(catalog(), null), []);
			deepStrictEqual(d.searchToolCatalog(null, "웹"), []);
			deepStrictEqual(d.searchToolCatalog({ tools: "x" }, "웹"), []);
			const browser = d.searchToolCatalog(catalog(), "브라우저");
			deepStrictEqual(pairs(browser), ["zgw_aside.read", "zgw_aside.view", "zgw_aside.open_owned", "zgw_aside.navigate", "zgw_aside.click", "zgw_aside.fill", "zgw_aside.close"]);
			deepStrictEqual(browser.map((row) => row.granted), [true, false, false, false, false, false, false]);
			deepStrictEqual(browser[0], { toolName: "zgw_aside", operation: "read", tool: "Aside 브라우저 제어", operationLabel: "탭 읽기", description: "페이지 본문과 이미지 읽기", about: "탭을 열어 페이지를 읽고, 허용하면 클릭·입력합니다", granted: true });
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "웹")), ["web_search.search", "webfetch.fetch"]);
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "파일")), ["read.read", "read.list", "write.write", "edit.write"]);
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "지식")), ["read.read", "read.list", "write.write", "edit.write"]);
			deepStrictEqual(d.searchToolCatalog(catalog(), "지식").map((row) => row.granted), [true, true, false, false]);
			// Case-insensitive: the internal name, an alias and a display name in either case.
			strictEqual(d.searchToolCatalog(catalog(), "ZGW_ASIDE").length, 7);
			strictEqual(d.searchToolCatalog(catalog(), " Aside ").length, 7);
			strictEqual(d.searchToolCatalog(catalog(), "Browser").length, 7);
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "conversation")), ["zgw_agent_history_search.search"]);
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "기록")), ["zgw_agent_history_search.search"]);
			// An operation label or description narrows to that operation; a sentence word of the about line reaches the tool.
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "탭 닫기")), ["zgw_aside.close"]);
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "목록 보기")), ["read.list"]);
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "목록")), ["read.read", "read.list"]);
			deepStrictEqual(pairs(d.searchToolCatalog(catalog(), "MEMORY.md")), ["write.write", "edit.write"]);
			deepStrictEqual(d.searchToolCatalog(catalog(), "zzz-none"), []);
			// Malformed catalog rows are skipped; a tool without a key still reads by its name; granted outside a list counts as none.
			const odd = d.searchToolCatalog({ tools: [
				null, "junk", { toolName: 7, operations: ["x"] }, { toolName: "", operations: ["search"] }, { toolName: "web_search", operations: "search" },
				{ toolName: "webfetch", operations: ["fetch", "", 7], granted: "fetch" },
				{ toolName: "zgw_aside", operations: ["read", 9, "", "click"], granted: ["click"] },
			] }, "검색");
			deepStrictEqual(pairs(odd), ["webfetch.fetch"]);
			deepStrictEqual(odd.map((row) => [row.tool, row.operationLabel, row.granted]), [["웹 페이지 가져오기", "가져오기", false]]);
			const aside = d.searchToolCatalog({ tools: [{ toolName: "zgw_aside", operations: ["read", 9, "", "click"], granted: ["click"] }] }, "브라우저");
			deepStrictEqual(aside.map((row) => [row.operation, row.operationLabel, row.granted]), [["read", "탭 읽기", false], ["click", "클릭", true]]);
			deepStrictEqual(d.searchToolCatalog({ tools: [{ toolName: "x", toolKey: ASIDE_KEY, operations: ["read"] }] }, "탭").map((row) => [row.tool, row.operationLabel]), [["x", "탭 읽기"]]);
		});
		inLanguage(m, "en", () => {
			const rows = m.decisions.searchToolCatalog(catalog(), "browser");
			strictEqual(rows.length, 7);
			strictEqual(rows[1]?.tool, "Aside browser control");
			strictEqual(rows[1]?.operationLabel, "Capture tab");
			deepStrictEqual(m.decisions.searchToolCatalog(catalog(), "웹").map((row) => row.tool), ["Web search", "Web page fetch"]);
			deepStrictEqual(m.decisions.searchToolCatalog(catalog(), "knowledge").map((row) => row.operation), ["read", "list", "write", "write"]);
		});
	} },
	{ name: "search-catalog-and-grant-requests-are-bound-to-the-agent-the-tool-and-one-operation", run: ({ agents: m }) => {
		deepStrictEqual(m.toolCatalogRequest("abcdef01"), { method: "GET", path: "/api/agents/abcdef01/tool-permissions/catalog" });
		deepStrictEqual(m.toolCatalogRequest("a/b"), { method: "GET", path: "/api/agents/a%2Fb/tool-permissions/catalog" });
		const request = m.toolGrantRequest("abcdef01", "zgw_aside", "click", "op-1");
		deepStrictEqual(request, { method: "POST", path: "/api/agents/abcdef01/tool-permissions/grant", body: { operationId: "op-1", toolName: "zgw_aside", operations: ["click"] } });
		deepStrictEqual(Object.keys(request.body), ["operationId", "toolName", "operations"]);
		deepStrictEqual(m.toolGrantRequest("a/b", "web_search", "search", "op-2").path, "/api/agents/a%2Fb/tool-permissions/grant");
		deepStrictEqual(m.toolGrantRequest("abcdef01", "read", "list", "op-3").body.operations, ["list"]);
	} },
	{ name: "search-the-missing-tool-code-is-explained-in-words-and-grant-rows-carry-the-internal-name", run: (m) => {
		inLanguage(m, "ko", () => {
			strictEqual(m.agents.toolPermissionErrorLine("tool_not_found", 404), "이 게이트웨이에 없는 도구입니다. 검색 결과를 다시 불러왔습니다.");
			const rows = m.agents.toolGrantRows(page({ items: [grant(), grant({ id: "g3", toolKey: { ...READ_KEY, originalName: "frobnicator" } })] }), m.decisions);
			deepStrictEqual(rows.map((row) => [row.tool, row.internalName]), [["Aside 브라우저 제어", "zgw_aside"], ["frobnicator", ""]]);
		});
		inLanguage(m, "en", () => {
			strictEqual(m.agents.toolPermissionErrorLine("tool_not_found", 404), "This tool does not exist on this gateway. The search results were reloaded.");
			strictEqual(m.agents.toolGrantRows(page({ items: [grant()] }), m.decisions)[0]?.tool, "Aside browser control");
		});
		deepStrictEqual(m.agents.interpretPermissionResponse(404, { error: "tool_not_found" }), { kind: "gone", error: "tool_not_found" });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/decisions.js", anchor: "export function toolMigrationPayload" },
	{ file: "web/decisions.js", anchor: "export function isToolMigration" },
	{ file: "web/decisions.js", anchor: "export function isToolCard" },
	{ file: "web/decisions.js", anchor: "export function toolDisplayName" },
	{ file: "web/decisions.js", anchor: "export function toolName" },
	{ file: "web/decisions.js", anchor: "export function toolAbout" },
	{ file: "web/decisions.js", anchor: "export function toolAliases" },
	{ file: "web/decisions.js", anchor: "export function operationDescription" },
	{ file: "web/decisions.js", anchor: "export function resourceLabel" },
	{ file: "web/decisions.js", anchor: "export function resourcesText" },
	{ file: "web/decisions.js", anchor: "export function toolCardTitle" },
	{ file: "web/decisions.js", anchor: "export function toolMigrationChoices" },
	{ file: "web/decisions.js", anchor: "function migrationGrantLine" },
	{ file: "web/decisions.js", anchor: "export function toolMigrationView" },
	{ file: "web/decisions.js", anchor: "export function composeToolMigrationResponse" },
	{ file: "web/decisions.js", anchor: "export function toolMigrationOutcome" },
	{ file: "web/decisions.js", anchor: "export function toolMigrationOutcomeText" },
	{ file: "web/decisions.js", anchor: "export function searchToolCatalog" },
	{ file: "web/agents.js", anchor: "export function toolCatalogRequest" },
	{ file: "web/agents.js", anchor: "export function toolGrantRequest" },
	// toolGrantRows (its internalName column included) stays a region of test/unit/agent-tool-web.guards.ts, whose guards
	// cover its malformed-input lines; one region per suite keeps every mutant bound to the guards that kill it.
];
