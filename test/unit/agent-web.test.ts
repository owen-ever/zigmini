import { expect, test } from "bun:test";
import { YAML } from "bun";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { registerStrings, setLanguage, t } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import agentStrings from "../../web/i18n/agents.js";
import * as agents from "../../web/agents.js";
import { AGENT_FIELDS as GATEWAY_FIELDS, registryMetadata, type AgentField } from "../../src/agent/fields.ts";
import { mergeAgentDefinition, parseAgentDefinition, AgentDefinitionError } from "../../src/agent/definition.ts";
import { allowedAgentCommands } from "../../src/hub.ts";
import { MEDIA_MAX_BYTES } from "../../src/media.ts";
import * as profile from "../../web/profile.js";
import { GUARDS } from "./agent-web.guards.ts";
import { cssDeclared, PHONE } from "../fixtures/web-page.ts";
import { fixture as apiFixture, load as loadApi } from "./agent-api.guards.ts";
import { agentRow, FakeEl, systemRow } from "./profile-web.guards.ts";
import { appFunction, appFunctions } from "./settings-i18n-web.guards.ts";
import { main as mainModel, scoped as scopedModel, wire as wireModelHeader } from "./agent-model-web.guards.ts";

// Agent isolation todo 26: the tool lines of the can/cannot box come from the tool permission list (web/agents.js toolAccess). These
// cases are about the preview mechanics, so they read the box for a legacy agent whose session keeps its pre-294 tools by name.
const LEGACY_ACCESS = { mode: "legacy", blocked: false, granted: [] as string[], waiting: [] as string[], baseline: ["read", "write", "edit", "zgw_agent_history_search", "web_search", "webfetch"] };

// The expectations below are the Korean texts; English uses the same keys.
setLanguage("ko");

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const modules = { agents, hub: async () => ({ allowedAgentCommands }), i18n: { setLanguage, t } };

const frontmatter = (source: string) => /^---\n([\s\S]*?)\n---\n/.exec(source)?.[1] ?? "";
/** The registry as the API sends it (the detail and defaults answers call the same function). */
const REGISTRY = registryMetadata();

test("editor fields come from the registry the gateway sends: a new registry row renders as a widget without a web change", () => {
	const added: AgentField[] = [
		{ name: "greeting", type: "string", default: "안녕", required: false, merge: "replace", applies: "extension", widget: "text", forbidden: false },
		{ name: "limits", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false },
		{ name: "limits.turns", type: "integer", default: 20, required: false, merge: "replace", applies: "extension", widget: "number", forbidden: false },
		{ name: "limits.raw", type: "boolean", default: undefined, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: true },
	];
	// The same function the API answers with, given one more registry row; web/agents.js is not changed for it.
	const registry = registryMetadata([...GATEWAY_FIELDS, ...added]);
	const source = "---\nname: 면접관\ndescription: d\nlimits:\n  turns: 3\n---\nbody\n";
	const state = agents.editorState({ id: "abcdef01", name: "면접관", source, registry, fields: { name: "면접관", description: "d", greeting: "안녕", limits: { turns: 3 } }, origins: { name: "agent", description: "agent", limits: "agent", "limits.turns": "agent" } }, "agent");
	const rows = agents.editorRows(state);
	// Every registry row but the hidden ones is drawn (the schema row, and the model pair's children the model row draws itself, improvement 348); a forbidden row is drawn read-only (agent-ux todo 8).
	expect(rows.map((r) => r.name)).toEqual(registry.filter((f) => !["schema", "model.provider", "model.modelId"].includes(f.name)).map((f) => f.name));
	expect(rows.find((r) => r.name === "limits.raw")).toEqual({ kind: "forbidden", name: "limits.raw", label: "limits.raw", help: "" });
	expect(rows.find((r) => r.name === "greeting")).toEqual({ kind: "field", name: "greeting", label: "greeting", help: "", widget: "text", type: "string", required: false, value: "안녕", own: false, origin: "package", originLabel: "패키지 기본값", clearable: false, unparsed: false });
	expect(rows.find((r) => r.name === "limits")).toEqual({ kind: "group", name: "limits", label: "limits", help: "" });
	expect(rows.find((r) => r.name === "limits.turns")).toMatchObject({ kind: "field", widget: "number", value: 3, own: true, origin: "agent", clearable: true });
	expect(state.unknownRaw).toBe("");
	// The new rows take part in editing, saving and pre-validation like every registry row.
	const turns = rows.find((r) => r.kind === "field" && r.name === "limits.turns");
	expect(turns && turns.kind === "field" ? agents.widgetValue(turns, " 7 ") : null).toEqual({ value: 7 });
	const edited = agents.setField(agents.setField(state, "greeting", "hi"), "limits.turns", 7);
	const saved = agents.composeSource(edited);
	expect(saved).toBe("---\nname: 면접관\ndescription: d\ngreeting: hi\nlimits:\n  turns: 7\n---\nbody\n");
	expect(parseAgentDefinition(saved).fields).toEqual({ name: "면접관", description: "d", greeting: "hi", limits: { turns: 7 } });
	expect(agents.validateEditor(agents.setField(state, "limits.raw", true)).map((e) => e.name)).toEqual(["limits.raw"]);
	// Without the extra rows the gateway's registry decides: the same key is unknown and stays raw YAML.
	const plain = agents.editorState({ id: "abcdef01", name: "면접관", source, registry: REGISTRY, fields: {}, origins: {} }, "agent");
	expect(plain.unknownRaw).toBe("limits:\n  turns: 3\n");
	expect(agents.editorRows(plain).some((r) => r.name === "limits" || r.name === "limits.turns")).toBe(false);
	// Every production row has a Korean label; the forbidden rows are sent marked and drawn as read-only rows.
	for (const field of agents.editorFields(REGISTRY)) expect(field.label).not.toBe(field.name);
	expect(REGISTRY.filter((f) => f.forbidden).map((f) => f.name)).toEqual(["tools.bash", "tools.eval"]);
	expect(agents.editorRows(plain).filter((r) => r.name === "tools.bash" || r.name === "tools.eval").map((r) => r.kind)).toEqual(["forbidden", "forbidden"]);
});

test("agent-ux todo 8: the editor hides the schema row with or without the server's hidden flag, keeps schema in the saved source, names the rule switches and explains the prohibited tools", () => {
	const source = "---\nschema: 1\nname: 면접관\ndescription: d\n---\nbody\n";
	const detail = { id: "abcdef01", name: "면접관", source, fields: { schema: 1, name: "면접관", description: "d" }, origins: { name: "agent", description: "agent", schema: "agent" } };
	// An old gateway answer: the registry carries no `hidden` flag at all (explicit fixture metadata, whatever the current registry sends).
	const oldServerRegistry = registryMetadata().map((f) => { const { hidden: _hidden, ...rest } = f as AgentField & { hidden?: boolean }; return rest; });
	expect(oldServerRegistry.some((f) => "hidden" in f)).toBe(false);
	const plain = agents.editorState({ ...detail, registry: oldServerRegistry }, "agent");
	expect(agents.editorRows(plain).some((r) => r.name === "schema")).toBe(false);
	// A gateway that marks the row hidden (server todo 1), and a registry row of its own marked hidden.
	const flagged = registryMetadata().map((f) => (f.name === "schema" ? { ...f, hidden: true } : f));
	expect(agents.editorRows(agents.editorState({ ...detail, registry: flagged }, "agent")).some((r) => r.name === "schema")).toBe(false);
	const extra = [...registryMetadata(), { name: "internal", type: "string" as const, default: "x", required: false, merge: "replace" as const, applies: "gateway" as const, widget: "text" as const, forbidden: false, hidden: true }];
	expect(agents.editorRows(agents.editorState({ ...detail, registry: extra }, "agent")).some((r) => r.name === "internal")).toBe(false);
	expect(agents.editorRows(agents.editorState({ registry: extra }, "new")).some((r) => r.name === "internal" || r.name === "schema")).toBe(false);
	expect(agents.editorRows(agents.editorState({ source: "---\n---\n", registry: extra }, "defaults")).some((r) => r.name === "internal" || r.name === "schema")).toBe(false);
	// The hidden row stays in the saved source, untouched and after another field changed; the value is still validated.
	expect(agents.composeSource(plain)).toBe(source);
	expect(agents.composeSource(agents.setField(plain, "name", "면접관 2"))).toBe("---\nschema: 1\nname: 면접관 2\ndescription: d\n---\nbody\n");
	expect(agents.validateEditor(agents.setField(plain, "schema", 2)).map((e) => e.name)).toEqual(["schema"]);
	// The prohibited tools are read-only rows in registry order, each with the visible reason; they never reach the source.
	const rows = agents.editorRows(plain);
	const names = rows.map((r) => r.name);
	expect(names.indexOf("tools.bash")).toBe(names.indexOf("tools.web") + 1);
	expect(names.indexOf("tools.eval")).toBe(names.indexOf("tools.bash") + 1);
	const reason = "금지 이유: 셸과 코드 실행은 지식 폴더 경로 검사를 우회합니다. 이 에이전트는 명령 실행, 프로그램 설치, 지식 폴더 밖 파일 읽기·쓰기를 할 수 없습니다.";
	expect(rows.find((r) => r.name === "tools.bash")).toEqual({ kind: "forbidden", name: "tools.bash", label: "셸 (금지)", help: reason });
	expect(rows.find((r) => r.name === "tools.eval")).toEqual({ kind: "forbidden", name: "tools.eval", label: "코드 실행 (금지)", help: reason });
	expect(agents.composeSource(plain)).not.toMatch(/bash|eval/);
	expect(agents.validateEditor(agents.setField(plain, "tools.bash", true)).map((e) => e.name)).toEqual(["tools.bash"]);
	// The rule switch names and the prohibited-tool reason, in both languages.
	expect([agentStrings.ko["agents.field.rules.gateway.label"], agentStrings.ko["agents.field.rules.install.label"]]).toEqual(["공통 규칙", "오버라이드 규칙"]);
	expect([agentStrings.en["agents.field.rules.gateway.label"], agentStrings.en["agents.field.rules.install.label"]]).toEqual(["Shared rules", "Override rules"]);
	expect(agentStrings.ko["agents.field.tools.forbidden.help"]).toBe(reason);
	expect(agentStrings.en["agents.field.tools.forbidden.help"]).toBe("Why it is prohibited: shell and code execution bypass the knowledge folder path checks. This agent cannot run commands, install programs, or read or write files outside its knowledge folder.");
	// app.js draws every toggle as the settings switch (role=switch, aria-checked) and the forbidden rows as switches that cannot be turned on, described by the visible reason.
	const app = read("web/app.js");
	// The on/off rows and the prohibited rows never use a checkbox; the only checkboxes are the multi-select lists: skills (todo 10) and collaboration targets (292 C-10).
	const toggleBranch = appFunction(app, "renderEditorRow").split("renderSkillsControl(")[0]!;
	expect(toggleBranch).not.toContain('input.type = "checkbox";');
	expect(appFunction(app, "renderForbiddenRow")).not.toContain("checkbox");
	expect(app.split('input.type = "checkbox";').length - 1).toBe(2);
	expect(appFunction(app, "renderSkillsControl")).toContain('input.type = "checkbox";');
	expect(appFunction(app, "renderTargetsControl")).toContain('input.type = "checkbox";');
	expect(app).toContain('input.setAttribute("role", "switch");\n\t\trenderSwitch(input, row.value === true);');
	expect(app).toContain("if (row.kind === \"forbidden\") {");
	expect(app).toContain('toggle.setAttribute("aria-disabled", "true");\n\ttoggle.disabled = true;');
	expect(app).toContain('toggle.setAttribute("aria-describedby", helpId);');
	expect(app).toContain('help.className = "pe-help";');
	expect(read("web/style.css")).toContain(".pe-note, .pe-help {");
});

test("agent-ux todo 9: the role instruction guide names scope, tasks, limits and the form of address in both languages, the new body is empty behind the template placeholder, and app.js draws the guide above the body", () => {
	const items = (language: "ko" | "en") => { setLanguage(language); try { return agents.roleGuideItems(); } finally { setLanguage("ko"); } };
	expect(items("ko").map((item) => item.label)).toEqual(["담당 범위", "할 일", "하지 않을 일", "호칭"]);
	expect(items("en").map((item) => item.label)).toEqual(["Scope", "Tasks", "Not to do", "Form of address"]);
	expect(items("ko").map((item) => item.text)).toEqual([
		"이 에이전트가 맡는 일", "순서·형식·결과물 위치(outputs/)", "금지 사항",
		"사용자를 부르는 방식을 바꾸려면 '사용자를 ○○라고 부르세요'처럼 적습니다. 적지 않으면 프로필 닉네임 규칙을 따릅니다.",
	]);
	for (const language of ["ko", "en"] as const) {
		const rows = items(language);
		expect(rows.map((row) => row.key)).toEqual(["scope", "tasks", "limits", "address"]);
		expect(rows[1]!.text).toContain("outputs/");
		expect(rows[3]!.text).toContain("○○");
		for (const row of rows) expect(row.text.trim().length).toBeGreaterThan(0);
		// The placeholder is an example with the same four headings, one per line.
		const placeholder = mainStrings[language]["agents.roleInstructions.placeholder"] ?? "";
		expect(placeholder.split("\n")).toHaveLength(4);
		for (const [index, row] of rows.entries()) expect(placeholder.split("\n")[index]!.startsWith(`${row.label}:`)).toBe(true);
		expect(typeof mainStrings[language]["agents.roleGuide.title"]).toBe("string");
	}
	// The old prefilled body text is gone from the dictionary and from the editor state.
	expect("agents.new.body" in agentStrings.ko).toBe(false);
	expect("NEW_AGENT_BODY" in agents).toBe(false);
	const fresh = agents.editorState({ registry: REGISTRY }, "new");
	expect(fresh.body).toBe("");
	const named = agents.setField(agents.setField(fresh, "name", "면접관"), "description", "d");
	expect(JSON.parse(agents.saveRequest(named).body!).source).toBe("---\nname: 면접관\ndescription: d\n---\n");
	expect(agents.validateEditor(named)).toEqual([]);
	// app.js: the guide is a native disclosure above the body, open while creating and closed in an existing agent's editor; the defaults editor has neither.
	const app = read("web/app.js");
	const guide = appFunction(app, "renderRoleGuide");
	expect(guide).toContain('document.createElement("details")');
	expect(guide).toContain('document.createElement("summary")');
	expect(guide).toContain("for (const item of roleGuideItems())");
	expect(guide).toContain('guide.id = "pe-role-guide";');
	expect(guide).toContain("guide.open = open;");
	expect(app).toContain('if (!isDefaults) bodySection.append(renderRoleGuide(editor.kind === "new"));');
	expect(app).toContain('if (!isDefaults) bodyArea.placeholder = t("agents.roleInstructions.placeholder");');
	expect(read("web/style.css")).toContain(".pe-guide {");
});

test("agent-ux todo 10: the allowed-skills row is a check list of the installed skills (GET /api/commands source skill, prefix removed, sorted); saved names that are not installed stay checked and marked; a failed list keeps the saved values read-only", () => {
	const commands = [
		{ name: "skill:ulw-research", description: "Deep research", source: "skill" },
		{ name: "skill:browser", description: "", source: "skill" },
		{ name: "plain", description: "plain skill", source: "skill" },
		{ name: "skill:browser", description: "duplicate", source: "skill" },
		{ name: "compact", description: "", source: "extension" },
		{ name: "tpl", description: "", source: "prompt" },
	];
	const loaded = agents.skillOptions(commands, ["zzz-removed", "plain", "skill:browser"]);
	expect(loaded.loaded).toBe(true);
	expect(loaded.options.map((o) => [o.name, o.checked, o.installed])).toEqual([["zzz-removed", true, false], ["browser", true, true], ["plain", true, true], ["ulw-research", false, true]]);
	expect(loaded.options.map((o) => o.description)).toEqual(["", "", "plain skill", "Deep research"]);
	expect(agents.skillOptions([], [])).toEqual({ loaded: true, options: [] });
	expect(agents.skillOptions(commands, null).options.map((o) => [o.name, o.checked])).toEqual([["browser", false], ["plain", false], ["ulw-research", false]]);
	// The saved value is kept while the list cannot be loaded (503 from the gateway): every saved name, checked, installed unknown.
	const failed = agents.skillOptions(null, ["plain", "zzz-removed", " ", "plain"]);
	expect(failed).toEqual({ loaded: false, options: [{ name: "plain", checked: true, installed: null, description: "" }, { name: "zzz-removed", checked: true, installed: null, description: "" }] });
	expect(agents.skillOptions(undefined, undefined)).toEqual({ loaded: false, options: [] });
	// Checking emits the names as an array; the widget value is the de-duplicated, trimmed list in the order given.
	const field = agents.editorFields(REGISTRY).find((f) => f.name === "skills")!;
	expect(agents.widgetValue(field, ["plain", " zzz-removed ", "plain", ""])).toEqual({ value: ["plain", "zzz-removed"] });
	expect(agents.widgetValue(field, [])).toEqual({ value: [] });
	// Saving after a toggle keeps a not-installed name the user left checked.
	const state = agents.setField(agents.editorState({ registry: REGISTRY }, "new"), "skills", agents.widgetValue(field, ["zzz-removed", "browser"]).value);
	expect(frontmatter(agents.composeSource(state))).toContain("skills: [zzz-removed, browser]");
	expect(mergeAgentDefinition(parseAgentDefinition(agents.composeSource(agents.setField(agents.setField(state, "name", "x"), "description", "d")))).fields.skills).toEqual(["zzz-removed", "browser"]);
	// The help text and the list's own texts exist in both languages; no free-text input is left for skills.
	for (const language of ["ko", "en"] as const) {
		for (const key of ["agents.skills.loading", "agents.skills.loadFailed", "agents.skills.retry", "agents.skills.notInstalled", "agents.skills.search", "agents.skills.none", "agents.skills.keep"]) expect(typeof mainStrings[language][key]).toBe("string");
	}
	expect(agentStrings.ko["agents.field.skills.help"]).toBe("이 에이전트가 쓸 수 있는 스킬을 체크합니다. 목록에 없는 스킬은 이 에이전트의 / 메뉴에 표시되지 않습니다.");
	const app = read("web/app.js");
	const row = appFunction(app, "renderEditorRow");
	expect(row).toContain('} else if (row.widget === "skills") {');
	expect(row).toContain("input = renderSkillsControl(row, apply, id);");
	expect(row).not.toContain('row.widget === "textarea" || row.widget === "skills"');
	const control = appFunction(app, "renderSkillsControl");
	expect(control).toContain("skillOptions(agentView.skills.commands, row.value)");
	expect(control).toContain('input.type = "checkbox";');
	expect(control).toContain("options.length > 10");
	expect(control).toContain('t("agents.skills.retry")');
	expect(appFunction(app, "loadSkillCommands")).toContain('path: "/api/commands?conv=main"');
	expect(read("web/style.css")).toContain(".pe-skill {");
});

test("agent-ux todo 11: the create screen autosaves a draft through a trailing debounce on an injected scheduler, the create request carries the draft id, and a draft reopens into the editor", async () => {
	// A fake scheduler: timers are queued and fired by the test, so call counts are exact without fake timers or sleeps.
	const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
	const saved: string[] = [];
	const draft = (text: string) => ({ draftId: "abcdefghijkl", text });
	const autosave = agents.createDraftSaver<{ draftId: string; text: string }>((state) => { saved.push(state.text); }, {
		delayMs: 1500, setTimer: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length - 1; }, clearTimer: (handle) => { timers[handle as number]!.cleared = true; },
	});
	const fire = (index: number) => { const timer = timers[index]!; if (!timer.cleared) timer.fn(); };
	autosave.touch(draft("s1"));
	autosave.touch(draft("s2"));
	autosave.touch(draft("s3"));
	expect(timers.map((timer) => [timer.ms, timer.cleared])).toEqual([[1500, true], [1500, true], [1500, false]]);
	expect(saved).toEqual([]);
	expect(autosave.pending).toBe(true);
	fire(0); fire(1);
	expect(saved).toEqual([]);
	fire(2);
	expect(saved).toEqual(["s3"]);
	expect(autosave.pending).toBe(false);
	// flush saves a pending state at once and clears its timer; with nothing pending it does nothing.
	expect(autosave.flush()).toBe(false);
	autosave.touch(draft("s4"));
	expect(autosave.flush()).toBe(true);
	expect(saved).toEqual(["s3", "s4"]);
	expect(timers[3]!.cleared).toBe(true);
	fire(3);
	expect(saved).toEqual(["s3", "s4"]);
	// settle(draftId) before the create request saves the pending state of that draft now; nothing is dropped (todo 18 fix 2).
	autosave.touch(draft("s5"));
	await autosave.settle("abcdefghijkl");
	expect(autosave.pending).toBe(false);
	fire(4);
	expect(saved).toEqual(["s3", "s4", "s5"]);
	expect(agents.DRAFT_DELAY_MS).toBe(1500);
	// The draft id is made by the web: 12 lowercase letters or digits, from an injectable random source.
	expect(agents.newDraftId(() => 0)).toBe("aaaaaaaaaaaa");
	expect(agents.newDraftId(() => 0.999999)).toBe("999999999999");
	expect(agents.newDraftId()).toMatch(/^[a-z0-9]{12}$/);
	expect(agents.newDraftId()).not.toBe(agents.newDraftId());
	// A new editor carries its draft id; the autosave request is PUT /api/agents/drafts/<id> with the composed source.
	let state = agents.editorState({ registry: REGISTRY, draftId: "abcdefghijkl" }, "new");
	expect(state.draftId).toBe("abcdefghijkl");
	state = agents.setField(agents.setField(state, "name", "면접관"), "description", "모의 면접");
	const put = agents.draftRequest(state, [{ name: "a.pdf", size: 10 }]);
	expect([put.method, put.path]).toEqual(["PUT", "/api/agents/drafts/abcdefghijkl"]);
	expect(JSON.parse(put.body!)).toEqual({ source: agents.composeSource(state), kind: "new", files: [{ name: "a.pdf", size: 10 }] });
	// The create request carries the draft id so the gateway archives the draft; other saves never do.
	expect(JSON.parse(agents.saveRequest(state).body!)).toEqual({ source: agents.composeSource(state), draftId: "abcdefghijkl" });
	expect("draftId" in JSON.parse(agents.saveRequest(agents.editorState({ registry: REGISTRY }, "new")).body!)).toBe(false);
	expect(agents.editorState({ registry: REGISTRY }, "new").draftId).toBe(null);
	const existing = agents.editorState({ id: "abcdef01", name: "x", source: "---\nname: x\ndescription: d\n---\n", registry: REGISTRY, fields: {}, origins: {}, draftId: "abcdefghijkl" } as never, "agent");
	expect(existing.draftId).toBe(null);
	expect("draftId" in JSON.parse(agents.saveRequest(existing).body!)).toBe(false);
	// A saved draft reopens: the half-typed source becomes the editor's own values, body and raw text, under the same id.
	const reopened = agents.editorState({ registry: REGISTRY, source: "---\nname: 면접관\ncustom: kept\n---\n담당 범위: 모의 면접\n", draftId: "abcdefghijkl" }, "new");
	expect([reopened.own.name, reopened.body, reopened.unknownRaw, reopened.draftId]).toEqual(["면접관", "담당 범위: 모의 면접\n", "custom: kept\n", "abcdefghijkl"]);
	expect(agents.composeSource(reopened)).toBe("---\nname: 면접관\ncustom: kept\n---\n담당 범위: 모의 메접\n".replace("모의 메접", "모의 면접"));
	// The list rows: newest first as the gateway sends them, an unnamed draft has a null name, and the requests to reopen or discard.
	expect(agents.draftRows([{ id: "abcdefghijkl", name: null, updatedAt: "2026-11-05T03:12:00.000Z" }, { id: "mnopqrstuvwx", name: "면접관", updatedAt: "2026-11-05T02:00:00.000Z" }, { id: 7 }])).toEqual([
		{ id: "abcdefghijkl", name: null, updatedAt: "2026-11-05T03:12:00.000Z" }, { id: "mnopqrstuvwx", name: "면접관", updatedAt: "2026-11-05T02:00:00.000Z" },
	]);
	expect(agents.draftRows(null)).toEqual([]);
	expect(agents.draftLoadRequest("abcdefghijkl")).toEqual({ method: "GET", path: "/api/agents/drafts/abcdefghijkl" });
	expect(agents.discardDraftRequest("abcdefghijkl")).toEqual({ method: "DELETE", path: "/api/agents/drafts/abcdefghijkl" });
	for (const language of ["ko", "en"] as const) {
		for (const key of ["agents.draft.saved", "agents.draft.saving", "agents.draft.failed", "agents.draft.open", "agents.draft.unnamed", "agents.draft.savedAt", "agents.draft.load", "agents.draft.discard", "agents.draft.discard.confirm", "agents.draft.discarded", "agents.draft.loaded", "agents.draft.files", "agents.draft.note"]) expect(typeof mainStrings[language][key]).toBe("string");
	}
	expect(mainStrings.ko["agents.draft.saved"]).toBe("임시 저장됨 · {time}");
	expect(mainStrings.ko["agents.draft.files"]).toBe("이전에 고른 파일: {names} — 다시 골라 주세요.");
	// app.js: every editor change goes through commitEditor, which touches the autosave only for a new agent; the list offers the drafts.
	const app = read("web/app.js");
	const commit = appFunction(app, "commitEditor");
	expect(commit).toContain('if (next.kind === "new" && next.draftId) draftAutosave.touch(next);');
	expect(appFunction(app, "renderEditorRow")).toContain("commitEditor(setField(agentView.editor, row.name, result.value));");
	expect(appFunction(app, "peClearButton")).toContain("commitEditor(clearField(agentView.editor, name));");
	expect(appFunction(app, "renderAgentEditor")).toContain('bodyArea.addEventListener("input", () => commitEditor(setBody(agentView.editor, bodyArea.value)));');
	expect(appFunction(app, "renderAgentEditor")).toContain('rawArea.addEventListener("input", () => commitEditor(setUnknownRaw(agentView.editor, rawArea.value)));');
	expect(app).toContain("const draftAutosave = createDraftSaver(saveDraft);");
	// agent-ux todo 18: the queue's names and sizes go to the draft when files were picked; otherwise the reopened draft's own list.
	expect(appFunction(app, "saveDraft")).toContain("const files = state.pendingUploads?.length ? draftFileList(state.pendingUploads) : state.draftFiles ?? [];");
	expect(appFunction(app, "saveDraft")).toContain("agentApi(draftRequest(state, files))");
	expect(appFunction(app, "renderAgentList")).toContain('t("agents.draft.open", { count: drafts.length })');
	expect(appFunction(app, "showAgentView")).toContain('editorState({ registry: defaults.registry, source: draft?.source, draftId: draft?.id ?? newDraftId(), defaultsFields: defaults.fields }, "new")');
	expect(appFunction(app, "saveAgentEditor")).toContain("await draftAutosave.settle(editor.draftId);");
	expect(appFunction(app, "closeAgents")).toContain("draftAutosave.flush();");
	expect(read("web/style.css")).toContain(".pe-draft-status {");
});

test("agent-ux todo 11 fix (gate review B1, B2): one autosave request on the wire and the latest state after it, a stale answer leaves the status line alone, creation waits for the wire before its request, and a closed draft is said so without losing the text", async () => {
	// A fake scheduler and deferred answers give explicit reply ordering: no sleeps, no fake timers.
	const timers: { fn: () => void; cleared: boolean }[] = [];
	const fire = () => { for (const timer of timers.filter((timer) => !timer.cleared)) { timer.cleared = true; timer.fn(); } };
	type Draft = { draftId: string; text: string };
	const draft = (text: string): Draft => ({ draftId: "abcdefghijkl", text });
	const wire: { state: Draft; resolve: () => void; reject: (error: Error) => void }[] = [];
	const states = () => wire.map((request) => request.state.text);
	const autosave = agents.createDraftSaver<Draft>((state) => new Promise<void>((resolve, reject) => { wire.push({ state, resolve, reject }); }), {
		delayMs: 1500, setTimer: (fn) => { timers.push({ fn, cleared: false }); return timers.length - 1; }, clearTimer: (handle) => { timers[handle as number]!.cleared = true; },
	});
	// B1: A goes out; B's quiet period ends while A is still on the wire, so B waits and goes out after A answered (the server ends with B).
	autosave.touch(draft("A"));
	fire();
	expect(states()).toEqual(["A"]);
	autosave.touch(draft("B"));
	fire();
	expect(states()).toEqual(["A"]);
	expect(autosave.pending).toBe(true);
	wire[0]!.resolve();
	await autosave.idle;
	expect(states()).toEqual(["A", "B"]);
	expect(autosave.pending).toBe(false);
	// A refused answer frees the wire the same way.
	autosave.touch(draft("C"));
	fire();
	expect(states()).toEqual(["A", "B"]);
	wire[1]!.reject(new Error("413"));
	await autosave.idle;
	expect(states()).toEqual(["A", "B", "C"]);
	// A change while a state's quiet period is still running restarts it: only the newest goes out, after its own timer.
	autosave.touch(draft("D"));
	autosave.touch(draft("E"));
	wire[2]!.resolve();
	await autosave.idle;
	expect(states()).toEqual(["A", "B", "C"]);
	fire();
	expect(states()).toEqual(["A", "B", "C", "E"]);
	// flush while a request is on the wire makes the state due behind it.
	autosave.touch(draft("F"));
	expect(autosave.flush()).toBe(true);
	expect(states()).toEqual(["A", "B", "C", "E"]);
	wire[3]!.resolve();
	await autosave.idle;
	expect(states()).toEqual(["A", "B", "C", "E", "F"]);
	// B2 (todo 18 fix 2): settle(draftId) before the create request makes the waiting state due and resolves only once that draft's wire is clear - G goes out after F, nothing is dropped, and the controller works again afterwards.
	autosave.touch(draft("G"));
	fire();
	let settled = false;
	const settling = autosave.settle("abcdefghijkl").then(() => { settled = true; });
	expect(autosave.pending).toBe(true);
	await Promise.resolve();
	expect(settled).toBe(false);
	wire[4]!.resolve();
	await autosave.idle;
	expect(states()).toEqual(["A", "B", "C", "E", "F", "G"]);
	expect(settled).toBe(false);
	wire[5]!.resolve();
	await settling;
	expect(autosave.pending).toBe(false);
	autosave.touch(draft("H"));
	fire();
	expect(states()).toEqual(["A", "B", "C", "E", "F", "G", "H"]);
	wire[6]!.resolve();
	await autosave.idle;
	// A save that answers at once (no promise) never holds the wire: the next state goes out as soon as its own timer fires.
	const plain: string[] = [];
	const plainTimers: (() => void)[] = [];
	const sync = agents.createDraftSaver<Draft>((state) => { plain.push(state.text); }, { delayMs: 1500, setTimer: (fn) => plainTimers.push(fn) - 1, clearTimer: () => {} });
	sync.touch(draft("x"));
	plainTimers[0]!();
	sync.touch(draft("y"));
	plainTimers[1]!();
	expect(plain).toEqual(["x", "y"]);
	expect(sync.pending).toBe(false);
	// app.js saveDraft: the status line belongs to the open editor's draft; a 409 draft_closed shows its line, keeps the text and ends the autosave of that id.
	registerStrings(mainStrings);
	const app = read("web/app.js");
	const statusEl = { textContent: "", className: "" };
	const paths: string[] = [];
	let answer: () => Promise<unknown> = async () => ({});
	// No file is picked on this screen (todo 18), so the request carries the draft's own file names; the dialog is open throughout.
	const view: { open: boolean; editor: (ReturnType<typeof agents.editorState> & { draftFiles?: unknown }) | null } = { open: true, editor: null };
	const { saveDraft } = appFunctions<{ saveDraft: (state: unknown) => Promise<void> }>(app, ["saveDraft", "setDraftStatus"], {
		t, agentApi: async (request: { path: string }) => { paths.push(request.path); return answer(); }, draftRequest: agents.draftRequest, draftFileList: agents.draftFileList, uiLocale: () => "ko", agentView: view,
		document: { getElementById: (id: string) => (id === "pe-draft-status" ? statusEl : null) },
	});
	const draftX = agents.setBody(agents.editorState({ registry: REGISTRY, draftId: "xxxxxxxxxxxx" }, "new"), "KEPT INPUT\n");
	const draftY = agents.editorState({ registry: REGISTRY, draftId: "yyyyyyyyyyyy" }, "new");
	view.editor = draftX;
	await saveDraft(draftX);
	expect(paths).toEqual(["/api/agents/drafts/xxxxxxxxxxxx"]);
	expect(statusEl.textContent.startsWith("임시 저장됨 · ")).toBe(true);
	// Another draft is open when X's late answer arrives: Y's line is left alone.
	view.editor = draftY;
	statusEl.textContent = "Y";
	await saveDraft(draftX);
	expect(statusEl.textContent).toBe("Y");
	// The draft was archived meanwhile (created or discarded, maybe from another tab): the short line, the text stays, no more autosave for that id.
	view.editor = draftX;
	answer = async () => { throw Object.assign(new Error(agents.errorLine({ error: "draft_closed" }, 409)), { code: "draft_closed", field: null, status: 409, network: false }); };
	await saveDraft(draftX);
	expect([statusEl.textContent, statusEl.className]).toEqual([t("agents.error.draft_closed"), "pe-draft-status warn"]);
	expect(agents.errorLine({ error: "draft_closed" }, 409)).toBe(t("agents.error.draft_closed"));
	expect(view.editor?.body).toBe("KEPT INPUT\n");
	expect(view.editor?.draftId).toBe(null);
	// Any other refusal keeps the id and says why.
	view.editor = draftY;
	answer = async () => { throw Object.assign(new Error("파일이 너무 큽니다"), { code: "too_large", field: null, status: 413, network: false }); };
	await saveDraft(draftY);
	expect(statusEl.textContent).toBe("임시 저장하지 못했습니다: 파일이 너무 큽니다. 쓴 내용은 그대로 있습니다.");
	expect(view.editor?.draftId).toBe("yyyyyyyyyyyy");
	for (const language of ["ko", "en"] as const) expect(typeof agentStrings[language]["agents.error.draft_closed"]).toBe("string");
	expect(agentStrings.ko["agents.error.draft_closed"]).toBe("이 임시 저장은 이미 만들었거나 버려서 더 저장하지 않습니다. 쓴 내용은 그대로 있습니다.");
	// app.js saveAgentEditor (B2): the create request goes out only after the autosave stopped and the wire is clear, and it carries the draft id.
	const order: string[] = [];
	let release: () => void = () => {};
	const clear = new Promise<void>((resolve) => { release = resolve; });
	const named = agents.setField(agents.setField(draftX, "name", "면접관"), "description", "d");
	// The dialog stays open on this screen, so the answer without picked files closes it (todo 18 fix: a replaced screen would be left alone).
	const createView = { open: true, editor: named, drafts: [{ id: "xxxxxxxxxxxx", name: "면접관", updatedAt: "" }, { id: "zzzzzzzzzzzz", name: null, updatedAt: "" }] };
	const { saveAgentEditor } = appFunctions<{ saveAgentEditor: () => Promise<void> }>(app, ["saveAgentEditor"], {
		agentView: createView, validateEditor: agents.validateEditor, unchangedSource: agents.unchangedSource, showAgentStatus: () => {}, t, saveRequest: agents.saveRequest,
		editorState: agents.editorState, receiveAgentUpdate: () => {}, systemLine: () => {}, saveOutcome: agents.saveOutcome, renderAgentEditor: () => {}, saveErrorLine: agents.saveErrorLine,
		document: { getElementById: () => null },
		agentApi: async (request: { method: string; body?: string }) => { order.push(`${request.method} draftId=${JSON.parse(request.body ?? "{}").draftId}`); return { id: "abcdef01", name: "면접관", convId: "c1" }; },
		draftAutosave: { settle: (id: string) => { order.push(`settle ${id}`); return clear; } },
		closeAgents: () => { order.push("close"); },
		uploadsAfterCreate: agents.uploadsAfterCreate,
	});
	const creating = saveAgentEditor();
	await Promise.resolve();
	expect(order).toEqual(["settle xxxxxxxxxxxx"]);
	release();
	await creating;
	expect(order).toEqual(["settle xxxxxxxxxxxx", "POST draftId=xxxxxxxxxxxx", "close"]);
	expect(createView.drafts.map((draft) => draft.id)).toEqual(["zzzzzzzzzzzz"]);
});

test("agent-ux todo 12: the can/cannot box follows the merged values (web on/off x notify on/off), counts the allowed skills, and app.js draws it under the note and refreshes it on every change", () => {
	const keys = (merged: Record<string, unknown>) => { const result = agents.capabilities(merged, LEGACY_ACCESS); return { can: result.can.map((item) => item.key), cannot: result.cannot.map((item) => item.key) }; };
	expect(keys({ tools: { web: true }, notify: true, skills: ["a", "b"] })).toEqual({ can: ["read", "write", "history", "ask", "web", "skills", "notify"], cannot: ["shell", "source", "outside", "works", "others"] });
	expect(keys({ tools: { web: true }, notify: false, skills: ["a"] })).toEqual({ can: ["read", "write", "history", "ask", "web", "skills"], cannot: ["shell", "source", "outside", "works", "others"] });
	expect(keys({ tools: { web: false }, notify: true, skills: ["a"] })).toEqual({ can: ["read", "write", "history", "ask", "skills", "notify"], cannot: ["shell", "source", "outside", "works", "others", "web"] });
	expect(keys({ tools: { web: false }, notify: false, skills: [] })).toEqual({ can: ["read", "write", "history", "ask"], cannot: ["shell", "source", "outside", "works", "others", "web", "skills"] });
	expect(keys({})).toEqual(keys({ tools: { web: false }, notify: false, skills: [] }));
	// Texts: the skill count and names, the no-skills line, and a tooltip on every item, in both languages.
	const two = agents.capabilities({ tools: { web: true }, notify: true, skills: ["ulw-research", "browser"] }, LEGACY_ACCESS);
	expect(two.can.find((item) => item.key === "skills")?.text).toBe("저장했고 아직 세션이 적용하지 않은 스킬 2개: ulw-research, browser");
	expect(agents.capabilities({ skills: [] }, LEGACY_ACCESS).cannot.find((item) => item.key === "skills")?.text).toBe("스킬 사용 (허용 스킬 없음)");
	expect(two.can.find((item) => item.key === "write")?.text).toBe("outputs/·notes/·MEMORY.md 쓰기");
	expect(two.cannot.find((item) => item.key === "shell")?.text).toBe("셸·코드 실행");
	for (const item of [...two.can, ...two.cannot]) { expect(item.text.trim().length).toBeGreaterThan(0); expect(item.tip.trim().length).toBeGreaterThan(0); }
	setLanguage("en");
	try {
		const en = agents.capabilities({ tools: { web: false }, notify: false, skills: [] }, LEGACY_ACCESS);
		expect(en.can.map((item) => item.text)).toEqual(["Read files in its knowledge folder", "Write to outputs/, notes/ and MEMORY.md", "Search its own conversation history", "Ask you a confirmation question"]);
		expect(en.cannot.map((item) => item.text)).toEqual(["Shell or code execution", "Change files in source/", "Files outside its knowledge folder", "Manage gateway work", "See other agents' or main's conversations", "Web research (web_search, webfetch)", "Skills (no allowed skills)"]);
	} finally { setLanguage("ko"); }
	// The box's request (todo 12 fix 3): the composed text, which the gateway evaluates as a save would read it; its answer becomes the box's state.
	const detail = { id: "abcdef01", name: "면접관", source: "---\nname: 면접관\ndescription: d\ntools:\n  web: false\n---\n", registry: REGISTRY, fields: { name: "면접관", description: "d", tools: { web: false } }, origins: { "tools.web": "agent" } as const };
	const state = agents.setUnknownRaw(agents.editorState(detail, "agent"), "skills: [a]\n");
	const req = agents.previewRequest(state);
	expect([req.method, req.path, req.headers]).toEqual(["POST", "/api/agents/preview", { "content-type": "application/json" }]);
	expect(JSON.parse(req.body!)).toEqual({ source: agents.composeSource(state) });
	expect(agents.composeSource(state)).toContain("skills: [a]\n");
	const ready = { status: "ready" as const, fields: { tools: { web: true } } };
	expect(agents.previewState({ valid: true, fields: { tools: { web: true } }, origins: {} })).toEqual(ready);
	expect(agents.previewState({ valid: false, error: "invalid_agent_definition", field: "frontmatter" })).toEqual({ status: "unavailable", fields: null });
	// A failed request or an unreadable answer (todo 12 fix 4, T12-D2): the current text was not evaluated, so the state says so and carries no older fields.
	for (const answer of [null, undefined, "x", { valid: "true", fields: {} }, { valid: true }, { valid: true, fields: "x" }]) expect(agents.previewState(answer)).toEqual({ status: "failed", fields: null });
	expect([agents.PREVIEW_PATH, agents.PREVIEW_DELAY_MS]).toEqual(["/api/agents/preview", 300]);
	for (const language of ["ko", "en"] as const) for (const key of ["agents.cap.title", "agents.cap.can", "agents.cap.cannot", "agents.cap.loading", "agents.cap.unavailable", "agents.cap.failed"]) expect(typeof mainStrings[language][key]).toBe("string");
	expect(mainStrings.ko["agents.cap.unavailable"]).toBe("설정을 읽을 수 없어 미리 볼 수 없습니다.");
	// app.js: the box is drawn from the preview state; every change touches the preview controller (the draft autosave's scheduler); no permission is computed in the browser.
	const app = read("web/app.js");
	expect(app).toContain("const capabilityPreview = createPreviewRequester(requestPreview, { delayMs: PREVIEW_DELAY_MS });");
	expect(appFunction(app, "commitEditor")).toContain("capabilityPreview.touch(next);");
	const box = appFunction(app, "renderCapabilities");
	expect(box).toContain("capabilities(preview.fields, editorToolAccess(), editorSkillRuntime())");
	expect(box).toContain('box.id = "pe-capabilities";');
	expect(box).toContain('li.setAttribute("data-tip-keep", "");\n\t\t\tli.setAttribute("data-tip", item.tip);');
	expect(box).toContain('t(preview.status === "loading" ? "agents.cap.loading" : preview.status === "failed" ? "agents.cap.failed" : "agents.cap.unavailable")');
	expect(appFunction(app, "renderAgentEditor")).toContain("if (!isDefaults) fields.append(renderCapabilities());");
	for (const text of ["effectiveFields", "mergedFields"]) { expect(app).not.toContain(text); expect(read("web/agents.js")).not.toContain(text); }
	expect(read("web/style.css")).toContain(".pe-capabilities {");
	expect(read("web/style.css")).toContain(".pe-cap-line {");
});

test("agent-ux todo 12 fix (gate review B3): the rows read the gateway's layers, defaults.md as the gateway parsed it under this definition's own values, so a cleared override's row falls back to the shared or package value", () => {
	type State = ReturnType<typeof agents.editorState>;
	const layer = (source: string) => parseAgentDefinition(source, "defaults").fields;
	const named = (state: State) => agents.setField(agents.setField(state, "name", "면접관"), "description", "d");
	const row = (state: State, name: string) => { const found = agents.editorRows(state).find((r) => r.kind === "field" && r.name === name); if (!found || found.kind !== "field") throw new Error(`row ${name} missing`); return found; };
	const shared = "---\ntools:\n  web: true\nnotify: true\nskills: [research]\n---\nShared\n";
	const plain = "---\nnotify: false\n---\n";
	// While creating, a field defaults.md sets shows that value with origin 공통; an own value shows as the agent's.
	const fresh = named(agents.editorState({ registry: REGISTRY, defaultsFields: layer(shared) }, "new"));
	expect([row(fresh, "tools.web").value, row(fresh, "tools.web").origin, row(fresh, "tools.web").originLabel]).toEqual([true, "defaults", "공통"]);
	expect([row(fresh, "rules.gateway").value, row(fresh, "rules.gateway").origin]).toEqual([true, "package"]);
	expect([row(agents.setField(fresh, "tools.web", false), "tools.web").value, row(agents.setField(fresh, "tools.web", false), "tools.web").origin]).toEqual([false, "agent"]);
	// An existing agent's detail as the gateway answers it: the merged fields and origins of this text under the given defaults, plus the parsed layer.
	const agentSource = "---\nname: 면접관\ndescription: d\ntools:\n  web: true\n---\n";
	const detailUnder = (defaults?: string) => {
		const merged = mergeAgentDefinition(parseAgentDefinition(agentSource), defaults === undefined ? undefined : parseAgentDefinition(defaults, "defaults"));
		return { id: "abcdef01", name: "면접관", source: agentSource, registry: REGISTRY, fields: merged.fields, origins: merged.origins, defaultsFields: defaults === undefined ? undefined : layer(defaults) };
	};
	const detail = detailUnder(plain);
	const agent = agents.editorState(detail, "agent");
	expect([row(agent, "tools.web").value, row(agent, "tools.web").origin]).toEqual([true, "agent"]);
	// A cleared override's row falls back to defaults.md (silent on web here), so to the package default; with a defaults.md that turns web on, to on.
	expect([row(agents.clearField(agent, "tools.web"), "tools.web").value, row(agents.clearField(agent, "tools.web"), "tools.web").origin]).toEqual([false, "package"]);
	const sharedAgent = agents.clearField(agents.editorState(detailUnder(shared), "agent"), "tools.web");
	expect([row(sharedAgent, "tools.web").value, row(sharedAgent, "tools.web").origin]).toEqual([true, "defaults"]);
	// An untouched field of an existing agent keeps what the gateway merged and named, even without the parsed layer.
	expect([row(agent, "notify").value, row(agent, "notify").origin]).toEqual([false, "defaults"]);
	const serverSays = agents.editorState({ ...detail, defaultsFields: undefined, fields: { ...detail.fields, notify: true }, origins: { ...detail.origins, notify: "defaults" } }, "agent");
	expect([row(serverSays, "notify").value, row(serverSays, "notify").origin]).toEqual([true, "defaults"]);
	// The state carries the shared layer as the gateway parsed it; the defaults editor has no layer above its own values.
	expect(fresh.defaults).toEqual({ tools: { web: true }, notify: true, skills: ["research"] });
	expect(agents.editorState({ source: shared, registry: REGISTRY }, "defaults").defaults).toEqual({});
	expect(agents.editorState({ source: shared, registry: REGISTRY, defaultsFields: layer(shared) }, "defaults").defaults).toEqual({});
	// app.js: both editors open from the gateway's answers.
	const show = appFunction(read("web/app.js"), "showAgentView");
	expect(show).toContain('editorState({ registry: defaults.registry, source: draft?.source, draftId: draft?.id ?? newDraftId(), defaultsFields: defaults.fields }, "new")');
	expect(show).toContain('agentView.editor = editorState(detail, "agent");');
});

test("agent-ux todo 12 fix 2 (gate review T12-B1): the shared layer is the gateway's own parse of defaults.md and an untouched row of an existing agent shows what the gateway merged, so flow-style and anchored YAML the browser's reader cannot read still show in the rows", () => {
	type State = ReturnType<typeof agents.editorState>;
	const layer = (source: string) => parseAgentDefinition(source, "defaults").fields;
	const detailOf = (source: string, defaults?: string) => {
		const merged = mergeAgentDefinition(parseAgentDefinition(source), defaults === undefined ? undefined : parseAgentDefinition(defaults, "defaults"));
		return { id: "abcdef01", name: String(merged.fields.name), source, registry: REGISTRY, fields: merged.fields, origins: merged.origins, definitionSha: merged.sha, sha: merged.sha, defaultsFields: defaults === undefined ? {} : layer(defaults) };
	};
	const row = (state: State, name: string) => { const found = agents.editorRows(state).find((r) => r.kind === "field" && r.name === name); if (!found || found.kind !== "field") throw new Error(`row ${name} missing`); return found; };
	const named = (state: State) => agents.setField(agents.setField(state, "name", "면접관"), "description", "d");
	// A flow-style defaults.md: the browser's entry reader finds no top-level key in it (it stays raw text), while the gateway reads three values.
	const flow = "---\n{tools: {web: true}, notify: true, skills: [research]}\n---\n";
	expect(agents.editorState({ source: flow, registry: REGISTRY }, "defaults").unknownRaw).toBe("{tools: {web: true}, notify: true, skills: [research]}\n");
	expect(layer(flow)).toEqual({ tools: { web: true }, notify: true, skills: ["research"] });
	const fresh = named(agents.editorState({ registry: REGISTRY, defaultsFields: layer(flow) }, "new"));
	expect(fresh.defaults).toEqual(layer(flow));
	expect([row(fresh, "tools.web").value, row(fresh, "tools.web").origin, row(fresh, "skills").value, row(fresh, "skills").origin]).toEqual([true, "defaults", ["research"], "defaults"]);
	const existing = agents.editorState(detailOf("---\nname: 면접관\ndescription: d\n---\nRole\n", flow), "agent");
	expect([row(existing, "tools.web").value, row(existing, "tools.web").origin]).toEqual([true, "defaults"]);
	const back = agents.clearField(agents.setField(existing, "tools.web", false), "tools.web");
	expect([row(back, "tools.web").value, row(back, "tools.web").origin]).toEqual([true, "defaults"]);
	// Anchored values in an existing agent's own text: the reader keeps them verbatim (unparsed) and the row shows what the gateway merged.
	const anchored = "---\nname: Anchored\ndescription: Valid definition\nskills: &skills [research]\ntools: &tools {web: true}\nnotify: &notify true\n---\nRole\n";
	const anchoredState = agents.editorState(detailOf(anchored), "agent");
	expect([...anchoredState.unparsed].sort()).toEqual(["notify", "skills", "tools"]);
	expect(agents.composeSource(anchoredState)).toBe(anchored);
	expect([row(anchoredState, "tools.web").value, row(anchoredState, "tools.web").unparsed]).toEqual([true, true]);
	// Only an object is a layer: no `defaultsFields`, a text or any other shape means no shared values; defaults.md text is never parsed here.
	expect(agents.editorState({ registry: REGISTRY }, "new").defaults).toEqual({});
	expect(agents.editorState({ registry: REGISTRY, defaultsFields: flow } as never, "new").defaults).toEqual({});
	expect(agents.editorState({ registry: REGISTRY, defaultsFields: ["research"] } as never, "new").defaults).toEqual({});
	expect("defaultsSource" in agents.editorState({ registry: REGISTRY }, "new")).toBe(false);
	expect(read("web/app.js")).not.toContain("defaultsSource");
	expect(read("web/agents.js")).not.toContain("defaultsSource");
});

test("agent-ux todo 12 fix 3 (gate review T12-C1, C2, C3): the box shows the gateway's own evaluation of the editor's current text, so raw YAML edits, a merge key after web off and clear, and a reopened anchored draft agree with what saving the same text answers", async () => {
	type State = ReturnType<typeof agents.editorState>;
	const keys = (fields: Record<string, unknown>) => { const result = agents.capabilities(fields, LEGACY_ACCESS); return { can: result.can.map((item) => item.key), cannot: result.cannot.map((item) => item.key) }; };
	const m = await loadApi(join(ROOT, "src"));
	await apiFixture(m, async ({ api, files, hub }) => {
		const json = { "content-type": "application/json" };
		const send = async (req: { method: string; path: string; headers?: Record<string, string>; body?: string }) => { const res = await api.handle(new Request(`http://fixture.invalid${req.path}`, { method: req.method, headers: req.headers, body: req.body }), true); return { status: res.status, body: await res.json() }; };
		const detailOf = async (id: string) => (await send({ method: "GET", path: `/api/agents/${id}` })).body;
		const shown = async (state: State) => agents.previewState((await send(agents.previewRequest(state))).body);
		// C1: raw YAML typed into the other-settings box of an existing agent reaches the preview, which equals what saving that text answers.
		const probe = files.create("---\nschema: 1\nname: Probe\ndescription: Valid\n---\nRole\n");
		hub.createConversation("Probe", probe);
		const typed = agents.setUnknownRaw(agents.editorState(await detailOf(probe), "agent"), "tools: {web: true}\nnotify: true\nskills: [research]\n");
		expect(agents.validateEditor(typed)).toEqual([]);
		const typedShown = await shown(typed);
		expect(typedShown.status).toBe("ready");
		expect(keys(typedShown.fields!)).toEqual({ can: ["read", "write", "history", "ask", "web", "skills", "notify"], cannot: ["shell", "source", "outside", "works", "others"] });
		const typedSaved = await send(agents.saveRequest(typed));
		expect([typedSaved.status, typedSaved.body.fields]).toEqual([200, typedShown.fields]);
		// Changing the raw text again moves the box the other way, before any save.
		const quiet = agents.setUnknownRaw(typed, "tools: {web: false}\nnotify: false\nskills: []\n");
		expect(keys((await shown(quiet)).fields!)).toEqual({ can: ["read", "write", "history", "ask"], cannot: ["shell", "source", "outside", "works", "others", "web", "skills"] });
		// C2: a YAML merge key: web switched off, then the override cleared. The gateway expands the key, so web is on again; the box says so, and the save agrees.
		const keyed = files.create("---\nschema: 1\nname: Keyed\ndescription: Valid\ntools: {<<: {web: true}}\n---\nRole\n");
		hub.createConversation("Keyed", keyed);
		const off = agents.setField(agents.editorState(await detailOf(keyed), "agent"), "tools.web", false);
		expect(agents.editorRows(off).find((r) => r.kind === "field" && r.name === "tools.web")).toMatchObject({ own: true, clearable: true });
		expect(keys((await shown(off)).fields!).cannot).toContain("web");
		const cleared = agents.clearField(off, "tools.web");
		const clearedShown = await shown(cleared);
		expect(keys(clearedShown.fields!).can).toContain("web");
		const clearedSaved = await send(agents.saveRequest(cleared));
		expect([clearedSaved.status, clearedSaved.body.fields]).toEqual([200, clearedShown.fields]);
		// C3: a reopened draft whose own text anchors skills, tools and notify: the preview reads it as the gateway does, and creating it answers the same.
		const anchored = "---\nschema: 1\nname: Anchored\ndescription: Valid\nskills: &s [research]\ntools: &t {web: true}\nnotify: &n true\n---\nRole\n";
		expect((await send({ method: "PUT", path: "/api/agents/drafts/anchorcase01", headers: json, body: JSON.stringify({ source: anchored, kind: "new", files: [] }) })).status).toBe(200);
		const draft = (await send({ method: "GET", path: "/api/agents/drafts/anchorcase01" })).body;
		const defaults = (await send({ method: "GET", path: "/api/agents/defaults" })).body;
		const reopened = agents.editorState({ registry: defaults.registry, source: draft.source, draftId: draft.id, defaultsFields: defaults.fields }, "new");
		expect([...reopened.unparsed].sort()).toEqual(["notify", "skills", "tools"]);
		const reopenedShown = await shown(reopened);
		expect(keys(reopenedShown.fields!)).toEqual({ can: ["read", "write", "history", "ask", "web", "skills", "notify"], cannot: ["shell", "source", "outside", "works", "others"] });
		const created = await send(agents.saveRequest(reopened));
		expect([created.status, created.body.fields]).toEqual([201, reopenedShown.fields]);
		// defaults.md sits under the text as for a save: flow-style shared values reach a new editor's preview, an own value wins, a cleared override falls back to them.
		expect((await send({ method: "PUT", path: "/api/agents/defaults", headers: json, body: JSON.stringify({ source: "---\n{tools: {web: true}, notify: true, skills: [shared]}\n---\n" }) })).status).toBe(200);
		const fresh = agents.setField(agents.setField(agents.editorState({ registry: defaults.registry, draftId: "freshdraft01" }, "new"), "name", "Fresh"), "description", "d");
		expect(keys((await shown(fresh)).fields!)).toEqual({ can: ["read", "write", "history", "ask", "web", "skills", "notify"], cannot: ["shell", "source", "outside", "works", "others"] });
		expect(keys((await shown(agents.setField(fresh, "tools.web", false))).fields!).cannot).toContain("web");
		expect(keys((await shown(agents.clearField(agents.setField(fresh, "tools.web", false), "tools.web"))).fields!).can).toContain("web");
		// Text the gateway refuses gives no guess: the box's state is unavailable, and nothing was written.
		const before = files.list().map((row) => row.id).sort();
		expect(await shown(agents.setUnknownRaw(typed, "tools: [\n"))).toEqual({ status: "unavailable", fields: null });
		expect(files.list().map((row) => row.id).sort()).toEqual(before);
		expect((await detailOf(probe)).source).toBe(typedSaved.body.source);
	});
});

test("agent-ux todo 12 fix 3: app.js applies a preview answer only while it is the newest request of the open editor, keeps the last valid answer while a newer one is pending or a request failed, and draws loading, ready and unavailable", async () => {
	registerStrings(mainStrings);
	class Node {
		readonly children: Node[] = [];
		readonly attrs = new Map<string, string>();
		readonly dataset: Record<string, string> = {};
		className = ""; id = ""; textContent = ""; tabIndex = -1;
		constructor(readonly tag: string) {}
		setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); }
		getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
		append(...nodes: Node[]): void { this.children.push(...nodes); }
		find(className: string): Node[] { return this.children.flatMap((child) => [...(child.className === className ? [child] : []), ...child.find(className)]); }
	}
	const app = read("web/app.js");
	const answers = new Map<string, { resolve: (value: unknown) => void; reject: (error: unknown) => void }>();
	const boxes: Node[] = [];
	const agentView = { load: 1, open: true, view: "editor", editor: null, preview: { status: "loading", fields: null as Record<string, unknown> | null, seq: 0, pending: true } };
	const agentApi = (req: { body: string }) => new Promise((resolve, reject) => { answers.set(JSON.parse(req.body).source, { resolve, reject }); });
	const busy: string[] = [];
	const document = { createElement: (tag: string) => new Node(tag), getElementById: (id: string) => (id === "pe-capabilities" ? { replaceWith: (box: Node) => boxes.push(box), setAttribute: (name: string, value: string) => busy.push(`${name}=${value}`) } : null) };
	// The owner token of the preview requester (todo 18 fix 2): an answer is applied only while its token is the current one.
	let owner = 1;
	const fns = appFunctions<{ requestPreview: (state: unknown, token: number) => Promise<void>; renderCapabilities: () => Node; refreshCapabilities: () => void }>(app, ["requestPreview", "renderCapabilities", "refreshCapabilities"],
		{ agentView, agentApi, document, t, capabilities: agents.capabilities, editorToolAccess: () => LEGACY_ACCESS, editorSkillRuntime: () => undefined, previewRequest: agents.previewRequest, previewState: agents.previewState, capabilityPreview: { owns: (token: number) => token === owner } });
	const state = (body: string) => agents.setBody(agents.editorState({ registry: REGISTRY, draftId: "abcdefghijkl" }, "new"), body);
	const source = (body: string) => agents.composeSource(state(body));
	const caps = (box: Node) => ({ busy: box.getAttribute("aria-busy"), state: box.dataset.state, line: box.find("pe-cap-line").map((node) => node.textContent), can: box.find("pe-cap can").flatMap((column) => column.children[1]!.children.map((li) => li.dataset.cap)) });
	// Before the first answer the box says it is checking.
	expect(caps(fns.renderCapabilities())).toEqual({ busy: "true", state: "loading", line: ["할 수 있는 일을 확인하는 중입니다…"], can: [] });
	// Two requests in flight (the controller never lets this happen, but the sequence rule holds anyway): the older answer is dropped, the newer applied.
	const first = fns.requestPreview(state("A\n"), owner);
	const second = fns.requestPreview(state("B\n"), owner);
	answers.get(source("A\n"))!.resolve({ valid: true, fields: { tools: { web: true } }, origins: {} });
	await first;
	expect([agentView.preview.status, agentView.preview.seq, boxes.length]).toEqual(["loading", 2, 0]);
	answers.get(source("B\n"))!.resolve({ valid: true, fields: { notify: true }, origins: {} });
	await second;
	expect([agentView.preview.status, agentView.preview.fields, agentView.preview.pending, boxes.length]).toEqual(["ready", { notify: true }, false, 1]);
	expect(caps(boxes[0]!)).toMatchObject({ busy: "false", state: "ready", line: [], can: ["read", "write", "history", "ask", "notify"] });
	// While a newer request is on the wire the last valid answer stays, marked busy: the request marks it itself, since the controller sends a queued
	// state right after an answer cleared the mark. A failed request shows the failed line (todo 12 fix 4, T12-D2): the text was not evaluated.
	const third = fns.requestPreview(state("C\n"), owner);
	expect([agentView.preview.pending, agentView.preview.fields, busy.at(-1)]).toEqual([true, { notify: true }, "aria-busy=true"]);
	expect(caps(fns.renderCapabilities())).toMatchObject({ busy: "true", state: "ready", can: ["read", "write", "history", "ask", "notify"] });
	answers.get(source("C\n"))!.reject(Object.assign(new Error("network down"), { network: true }));
	await third;
	expect([agentView.preview.status, agentView.preview.fields, agentView.preview.pending, boxes.length]).toEqual(["failed", null, false, 2]);
	expect(caps(boxes[1]!)).toEqual({ busy: "false", state: "failed", line: ["게이트웨이에 연결하지 못해 지금 설정을 미리 볼 수 없습니다. 다음 변경 때 다시 확인합니다."], can: [] });
	// Text the gateway refuses shows the line instead of the old columns.
	const fourth = fns.requestPreview(state("D\n"), owner);
	answers.get(source("D\n"))!.resolve({ valid: false, error: "invalid_agent_definition", field: "frontmatter" });
	await fourth;
	expect(caps(boxes[2]!)).toEqual({ busy: "false", state: "unavailable", line: ["설정을 읽을 수 없어 미리 볼 수 없습니다."], can: [] });
	// An answer for an editor that was closed or replaced meanwhile (the preview was discarded, its owner token moved on) changes nothing.
	const fifth = fns.requestPreview(state("E\n"), owner);
	owner += 1;
	answers.get(source("E\n"))!.resolve({ valid: true, fields: { tools: { web: true } }, origins: {} });
	await fifth;
	expect([agentView.preview.status, boxes.length]).toEqual(["unavailable", 3]);
});

test("agent-ux todo 12 fix 4 (gate review T12-D1, T12-D2): an edit invalidates the answer still on the wire and the box stays busy until the current text is evaluated, and a failed request shows the failed line instead of an older answer marked ready", async () => {
	registerStrings(mainStrings);
	class Node {
		readonly children: Node[] = [];
		readonly attrs = new Map<string, string>();
		readonly dataset: Record<string, string> = {};
		className = ""; id = ""; textContent = ""; tabIndex = -1;
		constructor(readonly tag: string) {}
		setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); }
		getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
		append(...nodes: Node[]): void { this.children.push(...nodes); }
		find(className: string): Node[] { return this.children.flatMap((child) => [...(child.className === className ? [child] : []), ...child.find(className)]); }
	}
	const app = read("web/app.js");
	// Every request is held until the test answers it; `sent` is the signal that the next request went out.
	const answers = new Map<string, { resolve: (value: unknown) => void; reject: (error: unknown) => void }>();
	let sent = Promise.withResolvers<string>();
	const agentApi = (req: { body: string }) => new Promise((resolve, reject) => {
		const source = JSON.parse(req.body).source as string;
		answers.set(source, { resolve, reject });
		sent.resolve(source);
		sent = Promise.withResolvers<string>();
	});
	// The real controller over an injected scheduler: a quiet period ends only when the test fires its timer.
	const timers = new Map<number, () => void>();
	let handles = 0;
	const fire = () => { for (const [handle, fn] of [...timers]) { timers.delete(handle); fn(); } };
	let controller: ReturnType<typeof agents.createPreviewRequester> | null = null;
	const capabilityPreview = { touch: (state: unknown) => controller!.touch(state), flush: () => controller!.flush(), discard: () => controller!.discard(), owns: (token: number) => controller!.owns(token), get pending() { return controller!.pending; }, get idle() { return controller!.idle; } };
	const boxes: Node[] = [];
	const busy: string[] = [];
	const agentView = { load: 1, open: true, view: "editor", editor: null as unknown, preview: { status: "loading", fields: null as Record<string, unknown> | null, seq: 0, pending: true } };
	const document = { createElement: (tag: string) => new Node(tag), getElementById: (id: string) => (id === "pe-capabilities" ? { replaceWith: (box: Node) => boxes.push(box), setAttribute: (name: string, value: string) => busy.push(`${name}=${value}`) } : null) };
	const fns = appFunctions<{ commitEditor: (state: unknown) => void; requestPreview: (state: unknown) => Promise<void>; renderCapabilities: () => Node; resetPreview: (fields?: unknown) => void }>(
		app, ["commitEditor", "requestPreview", "renderCapabilities", "refreshCapabilities", "resetPreview"],
		{ agentView, agentApi, document, t, capabilities: agents.capabilities, editorToolAccess: () => LEGACY_ACCESS, editorSkillRuntime: () => undefined, previewRequest: agents.previewRequest, previewState: agents.previewState, capabilityPreview, draftAutosave: { touch: () => {} } });
	controller = agents.createPreviewRequester(fns.requestPreview, { delayMs: agents.PREVIEW_DELAY_MS, setTimer: (fn) => { handles += 1; timers.set(handles, fn); return handles; }, clearTimer: (handle) => { timers.delete(handle as number); } });
	const caps = (box: Node) => ({ busy: box.getAttribute("aria-busy"), state: box.dataset.state, line: box.find("pe-cap-line").map((node) => node.textContent), can: box.find("pe-cap can").flatMap((column) => column.children[1]!.children.map((li) => li.dataset.cap)) });
	const detail = { id: "abcdef01", name: "Race", source: "---\nname: Race\ndescription: Valid\ntools:\n  web: true\n---\nRole\n", registry: REGISTRY, fields: { name: "Race", description: "Valid", tools: { web: true } }, origins: { "tools.web": "agent" } as const };
	const initial = agents.editorState(detail, "agent");
	agentView.editor = initial;
	fns.resetPreview(detail.fields);
	expect(caps(fns.renderCapabilities())).toMatchObject({ busy: "false", state: "ready", can: ["read", "write", "history", "ask", "web"] });
	const off = agents.setField(initial, "tools.web", false);
	const on = agents.setField(off, "tools.web", true);
	const src = (state: unknown) => agents.composeSource(state as ReturnType<typeof agents.editorState>);
	// D1: web off goes out at once (flush); while its answer is held, web is turned back on and that edit's quiet period has not ended.
	let next = sent.promise;
	fns.commitEditor(off);
	expect([agentView.preview.pending, busy.at(-1)]).toEqual([true, "aria-busy=true"]);
	expect(capabilityPreview.flush()).toBe(true);
	expect(await next).toBe(src(off));
	fns.commitEditor(on);
	expect([timers.size, capabilityPreview.pending]).toEqual([1, true]);
	const drawn = boxes.length;
	answers.get(src(off))!.resolve({ valid: true, fields: { ...detail.fields, tools: { web: false } }, origins: {} });
	await capabilityPreview.idle;
	// The off answer belongs to older text: it is dropped, the box keeps the last valid columns marked busy, and the latest edit still waits in the controller.
	expect([agentView.preview.status, agentView.preview.pending, boxes.length, capabilityPreview.pending]).toEqual(["ready", true, drawn, true]);
	expect(caps(fns.renderCapabilities())).toMatchObject({ busy: "true", state: "ready", can: ["read", "write", "history", "ask", "web"] });
	// The latest edit's quiet period ends: its request goes out and its answer is the one the box shows.
	next = sent.promise;
	fire();
	expect(await next).toBe(src(on));
	answers.get(src(on))!.resolve({ valid: true, fields: { ...detail.fields, tools: { web: true } }, origins: {} });
	await capabilityPreview.idle;
	expect([agentView.preview.status, agentView.preview.pending, capabilityPreview.pending, boxes.length]).toEqual(["ready", false, false, drawn + 1]);
	expect(caps(boxes.at(-1)!)).toMatchObject({ busy: "false", state: "ready", can: ["read", "write", "history", "ask", "web"] });
	// D2: web off again and the request fails on the wire: the box says the gateway could not be reached - never the old columns as if they were current.
	next = sent.promise;
	fns.commitEditor(off);
	capabilityPreview.flush();
	expect(await next).toBe(src(off));
	answers.get(src(off))!.reject(Object.assign(new TypeError("network down"), { network: true }));
	await capabilityPreview.idle;
	expect([agentView.preview.status, agentView.preview.fields, agentView.preview.pending, capabilityPreview.pending]).toEqual(["failed", null, false, false]);
	expect(caps(boxes.at(-1)!)).toEqual({ busy: "false", state: "failed", line: ["게이트웨이에 연결하지 못해 지금 설정을 미리 볼 수 없습니다. 다음 변경 때 다시 확인합니다."], can: [] });
	expect(typeof mainStrings.en["agents.cap.failed"]).toBe("string");
	// The next change asks again and the box recovers from the gateway's answer.
	next = sent.promise;
	fns.commitEditor(on);
	capabilityPreview.flush();
	expect(await next).toBe(src(on));
	answers.get(src(on))!.resolve({ valid: true, fields: { ...detail.fields, tools: { web: true } }, origins: {} });
	await capabilityPreview.idle;
	expect(caps(boxes.at(-1)!)).toMatchObject({ busy: "false", state: "ready", can: ["read", "write", "history", "ask", "web"] });
	// app.js: every edit moves the preview sequence on, so no answer for older text can pass the check that applies an answer.
	expect(appFunction(app, "commitEditor")).toContain("seq: agentView.preview.seq + 1");
});

test("agent-ux todo 13 (bug 285): an unchanged source is not sent, an unchanged merged sha says so, a changed sha says the open session keeps the old definition, and save errors become sentences while the editor keeps its state", () => {
	const detail = { id: "abcdef01", name: "면접관", source: "---\nname: 면접관\ndescription: d\n---\nbody\n", registry: REGISTRY, fields: { name: "면접관", description: "d" }, origins: {}, definitionSha: "sha-1", sha: "sha-1", stale: false };
	const state = agents.editorState(detail, "agent");
	expect([state.definitionSha, state.serverSource]).toEqual(["sha-1", detail.source]);
	// The untouched editor composes the server's text byte for byte: no request, the unchanged line.
	expect(agents.unchangedSource(state)).toBe(true);
	expect(agents.unchangedSource(agents.setField(state, "description", "e"))).toBe(false);
	expect(agents.unchangedSource(agents.setBody(state, "body\n"))).toBe(true);
	expect(agents.unchangedSource(agents.setBody(state, "other\n"))).toBe(false);
	expect(agents.unchangedSource(agents.editorState({ registry: REGISTRY }, "new"))).toBe(false);
	expect(agents.unchangedSource(agents.editorState({ source: "---\n---\n", registry: REGISTRY }, "defaults"))).toBe(true);
	// The outcome of a save compares the sha before with the sha the gateway answered.
	expect(agents.saveOutcome(state, { definitionSha: "sha-1", stale: false })).toEqual({ changed: false, stale: false });
	expect(agents.saveOutcome(state, { definitionSha: "sha-2", stale: true })).toEqual({ changed: true, stale: true });
	expect(agents.saveOutcome(state, { definitionSha: "sha-2", stale: false })).toEqual({ changed: true, stale: false });
	expect(agents.saveOutcome(state, {})).toEqual({ changed: true, stale: false });
	// Save errors: a code becomes a sentence; the invalid field is named by its label; a network failure says the text is kept.
	const fields = agents.editorFields(REGISTRY);
	expect(agents.saveErrorLine({ code: "agent_busy", status: 409 }, fields)).toBe("에이전트를 지우는 중이라 저장하지 못했습니다. 잠시 뒤 다시 저장하세요.");
	expect(agents.saveErrorLine({ code: "invalid_agent_definition", field: "tools.bash", status: 400 }, fields)).toBe("셸 (금지) 값이 올바르지 않습니다.");
	expect(agents.saveErrorLine({ code: "invalid_agent_definition", field: "memory.maxBytes", status: 400 }, fields)).toBe("MEMORY.md 상한 (바이트) 값이 올바르지 않습니다.");
	expect(agents.saveErrorLine({ code: "invalid_agent_definition", field: "zzz", status: 400 }, fields)).toBe("zzz 값이 올바르지 않습니다.");
	expect(agents.saveErrorLine({ code: "invalid_agent_definition", status: 400 }, fields)).toBe("정의가 올바르지 않습니다");
	expect(agents.saveErrorLine({ code: "exists", status: 409 }, fields)).toBe("같은 ID의 에이전트가 이미 있습니다.");
	expect(agents.saveErrorLine({ code: "file_exists", status: 409 }, fields)).toBe("같은 이름의 파일이 이미 있습니다.");
	expect(agents.saveErrorLine({ code: "too_large", status: 413 }, fields)).toBe("정의가 너무 커서 저장하지 못했습니다.");
	expect(agents.saveErrorLine({ code: "invalid_filename", status: 400 }, fields)).toBe("이 파일 이름은 쓸 수 없습니다.");
	expect(agents.saveErrorLine({ code: "file_not_deletable", status: 400 }, fields)).toBe("이 파일은 삭제할 수 없습니다.");
	expect(agents.saveErrorLine({ network: true, message: "fetch failed" }, fields)).toBe("게이트웨이에 연결하지 못했습니다. 쓴 내용은 그대로 있습니다.");
	expect(agents.saveErrorLine({ code: "zzz", status: 400, message: "요청이 거절됐습니다 (zzz)" }, fields)).toBe("요청이 거절됐습니다 (zzz)");
	expect(agents.saveErrorLine(new Error("boom"), fields)).toBe("boom");
	// The delete path's agent_busy line is untouched (web/agents.js errorLine).
	expect(agents.errorLine({ error: "agent_busy" }, 409)).toBe("진행 중인 턴이나 열린 질문이 있어 지금은 할 수 없습니다. 끝난 뒤 다시 시도하세요");
	for (const language of ["ko", "en"] as const) {
		for (const key of ["agents.error.save.agent_busy", "agents.error.save.invalid_field", "agents.error.save.exists", "agents.error.save.file_exists", "agents.error.save.too_large", "agents.error.save.invalid_filename", "agents.error.save.file_not_deletable", "agents.error.save.network"]) expect(typeof agentStrings[language][key]).toBe("string");
		for (const key of ["agents.saved", "agents.saved.unchanged", "agents.saved.next"]) expect(typeof mainStrings[language][key]).toBe("string");
	}
	expect(mainStrings.ko["agents.saved.unchanged"]).toBe("바뀐 정의가 없습니다.");
	expect(mainStrings.ko["agents.saved"]).toBe("저장했습니다. 열린 세션은 이전 정의를 씁니다.");
	// app.js: agentApi carries the code, field, status and network flag; saveAgentEditor skips an unchanged source, maps the outcome, and never touches the editor state on failure.
	const app = read("web/app.js");
	const apiFn = appFunction(app, "agentApi");
	expect(apiFn).toContain("Object.assign(new Error(errorLine(body, res.status)), { code: typeof body?.error === \"string\" ? body.error : null, field: typeof body?.field === \"string\" ? body.field : null, status: res.status, network: false })");
	expect(apiFn).toContain("network: true");
	const saveFn = appFunction(app, "saveAgentEditor");
	expect(saveFn).toContain('if (unchangedSource(editor)) {\n\t\tshowAgentStatus(t("agents.saved.unchanged"), "ok");\n\t\treturn;\n\t}');
	expect(saveFn).toContain("const outcome = saveOutcome(editor, body);");
	// agent-ux todo 21 adds the "지금 적용" target beside the same line (null for an unchanged save).
	expect(saveFn).toContain('showAgentStatus(t(!outcome.changed ? "agents.saved.unchanged" : outcome.stale ? "agents.saved" : "agents.saved.next"), "ok", applyNowTarget(outcome, body));');
	const failure = saveFn.split("} catch (error) {")[1] ?? "";
	expect(failure).toContain('showAgentStatus(saveErrorLine(error, editor.registry), "error");');
	expect(failure).not.toContain("agentView.editor");
	expect(failure).not.toContain("commitEditor(");
});

test("the YAML subset reader returns what the gateway's YAML writes for registry-shaped definitions", () => {
	const shapes = [
		{ schema: 1, name: "면접관", description: "공고 회사의 면접관 역할", icon: "🎯", model: { provider: "anthropic", modelId: "claude-sonnet-x" }, thinking: "medium", skills: ["ulw-research", "a b"], tools: { web: true }, notify: false, rules: { gateway: true, install: false }, memory: { maxBytes: 8192 }, extra: { nested: [1, 2, { x: "y: z" }] }, weird: "true", num: "123", empty: "", quoted: 'he said "hi" #not comment', list: [], obj: {} },
		{ name: "a", description: "multi\nline\ntext", skills: [], tools: {}, n: null, neg: -3, f: 1.5, b: false, s: "it's", s2: "with 'quotes' and \"double\"", s3: "- dash", s4: "# hash", s5: "colon: here", s6: " leading space", s7: "trailing ", uni: "한글\t탭" },
		{ name: "deep", description: "d", m: { a: { b: { c: [{ d: 1 }, [2, 3], "e"] } } } },
	];
	for (const shape of shapes) {
		expect(agents.parseYaml(YAML.stringify(shape, null, 2))).toEqual(shape);
		const emitted = Object.entries(shape).map(([key, value]) => agents.emitEntry(key, value)).join("");
		expect(YAML.parse(emitted)).toEqual(shape);
		expect(agents.parseYaml(emitted)).toEqual(shape);
	}
});

test("a hand-written definition splits into entries, round-trips byte for byte when untouched, and saves what the gateway accepts after edits", () => {
	const source = [
		"---", "# leading comment", "schema: 1", "name: 면접관   # trailing comment", 'description: "공고 회사의 면접관 역할로 모의 면접"',
		"model: { provider: anthropic, modelId: claude-sonnet-x }", "skills: [ulw-research, 'quoted skill']", "tools:", "  web: true",
		"rules: { gateway: true, install: true }", "memory: { maxBytes: 8192 }", "custom_key: some value", "other:", "  - a", "  - b: 1", "    c: 2",
		"block: |", "  line one", "  line two", "---", "너는 면접관이다.", "",
	].join("\n");
	const state = agents.editorState({ id: "abcdef01", name: "면접관", source, registry: REGISTRY, fields: {}, origins: {} }, "agent");
	expect(agents.splitSource(source).entries.map((e) => e.key)).toEqual(["schema", "name", "description", "model", "skills", "tools", "rules", "memory", "custom_key", "other", "block"]);
	expect(state.unknownRaw).toBe("custom_key: some value\nother:\n  - a\n  - b: 1\n    c: 2\nblock: |\n  line one\n  line two\n");
	expect([...state.unparsed]).toEqual([]);
	expect(agents.composeSource(state)).toBe(source);
	let edited = agents.setField(state, "tools.web", false);
	edited = agents.setField(edited, "name", "면접관 2: 심화");
	edited = agents.setField(edited, "skills", ["x", "true", "1", "a, b"]);
	const saved = agents.composeSource(edited);
	const definition = parseAgentDefinition(saved);
	expect(definition.fields).toEqual({ ...(YAML.parse(frontmatter(source)) as Record<string, unknown>), tools: { web: false }, name: "면접관 2: 심화", skills: ["x", "true", "1", "a, b"] });
	expect(definition.body).toBe("너는 면접관이다.\n");
	expect(saved).toContain("custom_key: some value\nother:\n  - a\n");
});

test("a known entry the reader cannot parse is kept verbatim until the user changes that field", () => {
	const source = "---\nname: &anchor 면접관\ndescription: d\n---\nbody\n";
	const state = agents.editorState({ id: "abcdef01", name: "면접관", source, registry: REGISTRY, fields: { name: "면접관", description: "d" }, origins: { name: "agent", description: "agent" } }, "agent");
	expect([...state.unparsed]).toEqual(["name"]);
	expect(state.own.name).toBeUndefined();
	const row = agents.editorRows(state).find((r) => r.kind === "field" && r.name === "name");
	expect(row && row.kind === "field" ? [row.value, row.unparsed, row.origin] : null).toEqual(["면접관", true, "agent"]);
	expect(agents.composeSource(state)).toBe(source);
	const fixed = agents.setField(state, "name", "면접관");
	expect(agents.composeSource(fixed)).toBe("---\nname: 면접관\ndescription: d\n---\nbody\n");
});

test("a new agent composes a definition the gateway accepts and merges with its registry defaults", () => {
	let state = agents.editorState({ registry: REGISTRY }, "new");
	// agent-ux todo 9: a new agent's body starts empty; the four-heading template is the textarea's placeholder, never a value.
	expect(state.body).toBe("");
	expect(agents.validateEditor(state).map((e) => e.name)).toEqual(["name", "description"]);
	state = agents.setField(state, "name", "면접관");
	state = agents.setField(state, "description", "공고 회사의 면접관 역할로 모의 면접");
	state = agents.setField(state, "icon", "🎯");
	state = agents.setField(state, "tools.web", true);
	state = agents.setField(state, "skills", ["ulw-research"]);
	state = agents.setField(state, "memory.maxBytes", 4096);
	expect(agents.validateEditor(state)).toEqual([]);
	const request = agents.saveRequest(state);
	expect([request.method, request.path]).toEqual(["POST", "/api/agents"]);
	const { source } = JSON.parse(request.body!) as { source: string };
	const merged = mergeAgentDefinition(parseAgentDefinition(source));
	expect(merged.fields).toMatchObject({ name: "면접관", icon: "🎯", tools: { web: true }, skills: ["ulw-research"], memory: { maxBytes: 4096 }, rules: { gateway: true, install: true } });
	expect(merged.origins["tools.web"]).toBe("agent");
	expect(merged.origins["rules.gateway"]).toBe("package");
	expect(() => parseAgentDefinition(JSON.parse(agents.saveRequest(agents.setField(state, "tools.bash", true)).body!).source)).toThrow(AgentDefinitionError);
});

test("the defaults editor hides name and description, labels its own values 공통, and saves what the gateway accepts as defaults", () => {
	const detail = { source: "---\nskills: [ulw-research]\nrules:\n  install: false\n---\n공통 지시문\n", registry: REGISTRY };
	const state = agents.editorState(detail, "defaults");
	const rows = agents.editorRows(state).filter((r) => r.kind === "field");
	expect(rows.map((r) => r.name)).not.toContain("name");
	expect(rows.map((r) => r.name)).not.toContain("description");
	expect(rows.find((r) => r.name === "skills")).toMatchObject({ value: ["ulw-research"], origin: "defaults", originLabel: "공통", clearable: true });
	expect(rows.find((r) => r.name === "rules.install")).toMatchObject({ value: false, origin: "defaults" });
	expect(rows.find((r) => r.name === "rules.gateway")).toMatchObject({ value: true, origin: "package", originLabel: "패키지 기본값" });
	const request = agents.saveRequest(agents.setField(state, "notify", true));
	expect([request.method, request.path]).toEqual(["PUT", "/api/agents/defaults"]);
	const definition = parseAgentDefinition(JSON.parse(request.body!).source, "defaults");
	expect(definition.fields).toEqual({ skills: ["ulw-research"], rules: { install: false }, notify: true });
	expect(definition.body).toBe("공통 지시문\n");
	expect(() => parseAgentDefinition(JSON.parse(agents.saveRequest(agents.setField(state, "name", "x")).body!).source, "defaults")).toThrow(AgentDefinitionError);
});

test("requests carry the agent id, the trash entry and the typed name the gateway compares", () => {
	expect(agents.saveRequest(agents.editorState({ id: "abcdef01", name: "x", source: "---\nname: x\ndescription: y\n---\n", registry: REGISTRY, fields: {}, origins: {} }, "agent"))).toMatchObject({ method: "PUT", path: "/api/agents/abcdef01" });
	expect(agents.deleteRequest("abcdef01", "면접관")).toEqual({ method: "POST", path: "/api/agents/abcdef01/delete", headers: { "content-type": "application/json" }, body: '{"name":"면접관"}' });
	expect(agents.cloneRequest("abcdef01")).toEqual({ method: "POST", path: "/api/agents/abcdef01/clone" });
	expect(agents.restoreRequest("abcdef01-2026-10-30T05:00:00.000Z")).toEqual({ method: "POST", path: "/api/agents/trash/abcdef01-2026-10-30T05%3A00%3A00.000Z/restore" });
	expect(agents.filesPath("abcdef01")).toBe("/api/agents/abcdef01/files");
	expect(agents.sourceUploadPath("abcdef01")).toBe("/api/agents/abcdef01/source");
});

test("knowledge file rows sort by path, label folders and sizes, and mark the source/ tree", () => {
	const rows = agents.fileRows([{ path: "source/resume.md", type: "file", size: 1200 }, { path: "source", type: "directory", size: 0 }, { path: "MEMORY.md", type: "file", size: 0 }, { path: "notes/daily", type: "directory", size: 0 }]);
	expect(rows.map((r) => r.path)).toEqual(["MEMORY.md", "notes/daily", "source", "source/resume.md"]);
	// agent-ux todo 15: every row carries its area (the gateway's field, or the path when an older gateway omits it).
	expect(rows[3]).toEqual({ path: "source/resume.md", type: "file", size: 1200, depth: 1, name: "resume.md", label: "1.2KB", source: true, area: "source", modifiedAt: null, origin: null });
	expect(rows[1]).toMatchObject({ type: "directory", label: "폴더", depth: 1, source: false, area: "notes" });
	expect(rows[0]!.area).toBe("memory");
	expect(agents.fileRows(undefined)).toEqual([]);
});

test("agent-ux todo 14: the upload queue flags files over the gateway limit before any request, sends the rest one by one, and moves each row from waiting through uploading to done or failed with a retry", () => {
	// The web checks MEDIA_MAX_BYTES itself (src/media.ts); the two constants must stay equal.
	expect(agents.UPLOAD_MAX_BYTES).toBe(MEDIA_MAX_BYTES);
	const files = [{ name: "a.pdf", size: 1200 }, { name: "big.zip", size: MEDIA_MAX_BYTES + 1 }, { name: "b.md", size: MEDIA_MAX_BYTES }, { name: "", size: 3 }];
	const rows = agents.uploadRows(files);
	expect(rows.map((row) => [row.name, row.size, row.status, row.progress])).toEqual([["a.pdf", 1200, "waiting", 0], ["big.zip", MEDIA_MAX_BYTES + 1, "failed", 0], ["b.md", MEDIA_MAX_BYTES, "waiting", 0], ["", 3, "failed", 0]]);
	expect(rows[1]!.error).toBe("too_large");
	expect(rows[1]!.errorLine).toBe("파일이 너무 큽니다 (최대 10MB)");
	expect(rows[3]!.error).toBe("invalid_filename");
	expect(new Set(rows.map((row) => row.key)).size).toBe(4);
	expect(rows.every((row) => row.file === files[rows.indexOf(row)])).toBe(true);
	// Only waiting rows are sent, in order; a failed row is never the next one.
	expect(agents.nextUpload(rows)?.name).toBe("a.pdf");
	const uploading = agents.advanceUpload(rows, rows[0]!.key, { status: "uploading", progress: 0.4 });
	expect(uploading[0]).toMatchObject({ status: "uploading", progress: 0.4, name: "a.pdf" });
	expect(rows[0]!.status).toBe("waiting");
	expect(agents.nextUpload(uploading)?.name).toBe("b.md");
	const done = agents.advanceUpload(uploading, rows[0]!.key, { status: "done", progress: 1, savedName: "a (2).pdf" });
	expect(done[0]).toMatchObject({ status: "done", progress: 1, savedName: "a (2).pdf", error: null });
	const failed = agents.advanceUpload(done, rows[2]!.key, { status: "failed", error: "network", errorLine: "x" });
	expect(failed[2]).toMatchObject({ status: "failed", progress: 0, error: "network", errorLine: "x" });
	expect(agents.nextUpload(failed)).toBeNull();
	// Retry puts a failed row (a refused upload, not an oversized file) back in the queue with a fresh progress.
	const retried = agents.retryUpload(failed, rows[2]!.key);
	expect(retried[2]).toMatchObject({ status: "waiting", progress: 0, error: null, errorLine: null });
	expect(agents.retryUpload(failed, rows[1]!.key)[1]!.status).toBe("failed");
	expect(agents.nextUpload(retried)?.name).toBe("b.md");
	expect(agents.advanceUpload(failed, "missing", { status: "done" })).toEqual(failed);
	expect(agents.uploadSummary(failed)).toEqual({ total: 4, done: 1, failed: 3, waiting: 0, uploading: 0, active: false });
	expect(agents.uploadSummary(uploading).active).toBe(true);
	expect(agents.uploadRows(null)).toEqual([]);
	expect(agents.uploadStateLine(rows[0]!)).toBe("대기");
	expect(agents.uploadStateLine(uploading[0]!)).toBe("올리는 중 40%");
	expect(agents.uploadStateLine(done[0]!)).toBe("완료");
	expect(agents.uploadStateLine(rows[1]!)).toBe("실패: 파일이 너무 큽니다 (최대 10MB)");
	// app.js: the zone is the styled button plus a hidden multiple file input, drag states, one XMLHttpRequest per file with upload progress, and the files section uses it.
	const app = read("web/app.js");
	const zone = appFunction(app, "renderUploadZone");
	expect(zone).toContain('input.type = "file";');
	expect(zone).toContain("input.multiple = ");
	expect(zone).toContain("input.hidden = true;");
	expect(zone).toContain('"dragenter"');
	expect(zone).toContain('"dragleave"');
	expect(zone).toContain('"drop"');
	expect(zone).toContain('classList.toggle("dragging"');
	expect(appFunction(app, "uploadWithProgress")).toContain("new XMLHttpRequest()");
	expect(appFunction(app, "uploadWithProgress")).toContain("xhr.upload.onprogress");
	expect(appFunction(app, "uploadAgentSources")).toContain("uploadRows(files)");
	const runner = appFunction(app, "runAgentUploads");
	// Review fix B1: one runner per agent over that agent's own queue; the loop no longer stops when another editor opens.
	expect(runner).toContain("for (let row = nextUpload(uploadQueue(id)); row; row = nextUpload(uploadQueue(id)))");
	expect(runner).toContain("await uploadWithProgress(sourceUploadPath(id), row.file,");
	expect(runner).toContain("if (agentView.uploading.has(id)) return;");
	expect(runner).not.toContain("agentView.editor?.id === id");
	expect(appFunction(app, "renderAgentFiles")).toContain("renderUploadZone({");
	expect(appFunction(app, "renderAgentFiles")).not.toContain('input.type = "file"');
	const css = read("web/style.css");
	const block = css.slice(css.indexOf("/* agent-ux todo 14"), css.indexOf("/* Bug 90: the page-drawn tooltip"));
	for (const selector of [".pe-upload-zone {", ".pe-upload-zone.dragging", ".pe-upload-rows {", ".pe-upload-bar {", ".pe-upload-fill {", ".pe-upload-state.failed", ".pe-upload-state.done"]) expect(block).toContain(selector);
	expect(block).toContain("@media (max-width: 640px) {\n\t.pe-upload-hint { display: none; }");
	expect(css.indexOf("/* agent-ux todo 14")).toBeLessThan(css.indexOf("/* Bug 90: the page-drawn tooltip"));
});

test("agent-ux todo 15 (bug 285): the file section is split by area with its knowledge/ path, uploads are said to apply at once, a renamed upload is explained, and the last daily note date shows under 기록", () => {
	const rows = agents.fileRows([
		{ path: "MEMORY.md", type: "file", size: 10, area: "memory" }, { path: "notes", type: "directory", size: 0, area: "notes" }, { path: "notes/daily", type: "directory", size: 0, area: "notes" },
		{ path: "notes/daily/2026-11-05.md", type: "file", size: 30, area: "notes" }, { path: "outputs", type: "directory", size: 0, area: "outputs" }, { path: "outputs/summary.md", type: "file", size: 400, area: "outputs" },
		{ path: "source", type: "directory", size: 0, area: "source" }, { path: "source/resume.pdf", type: "file", size: 3000, area: "source" }, { path: "source/sub", type: "directory", size: 0, area: "source" },
		{ path: "source/sub/deep.txt", type: "file", size: 5, area: "source" }, { path: "other", type: "directory", size: 0, area: "other" }, { path: "other/x.txt", type: "file", size: 1, area: "other" },
		{ path: "source/old-gateway.txt", type: "file", size: 2 }, { path: "notes/plain.md", type: "file", size: 3 }, { path: "weird", type: "file", size: 1 },
	]);
	const areas = agents.fileAreas(rows);
	// The top folders themselves are the headings, not rows; depth is counted under the folder; other/ paths are left out.
	expect(areas.source.map((row) => [row.path, row.depth])).toEqual([["source/old-gateway.txt", 0], ["source/resume.pdf", 0], ["source/sub", 0], ["source/sub/deep.txt", 1]]);
	expect(areas.outputs.map((row) => row.path)).toEqual(["outputs/summary.md"]);
	expect(areas.notes.map((row) => [row.path, row.depth])).toEqual([["MEMORY.md", 0], ["notes/daily", 0], ["notes/daily/2026-11-05.md", 1], ["notes/plain.md", 0]]);
	expect(agents.fileAreas([]).source).toEqual([]);
	expect(agents.fileAreas(agents.fileRows([{ path: "MEMORY.md", type: "file", size: 0 }])).notes.map((row) => row.area)).toEqual(["memory"]);
	// The upload sentences (bug 285): one file, several files, and a file the gateway saved under a new name.
	expect(agents.uploadedLine([{ name: "a.pdf", savedName: "a.pdf", size: 1 }])).toBe("올렸습니다: a.pdf. 에이전트가 바로 씁니다(새 세션 필요 없음).");
	expect(agents.uploadedLine([{ name: "a.pdf", savedName: "a.pdf", size: 1 }, { name: "b.md", savedName: "b.md", size: 1 }])).toBe("2개 파일을 올렸습니다. 에이전트가 바로 씁니다(새 세션 필요 없음).");
	expect(agents.uploadedLine([{ name: "a.pdf", savedName: "a (2).pdf", size: 1 }])).toBe("올렸습니다: a.pdf. 에이전트가 바로 씁니다(새 세션 필요 없음). 같은 이름이 있어 a (2).pdf로 저장했습니다.");
	expect(agents.uploadedLine([{ name: "a.pdf", savedName: "a (2).pdf", size: 1 }, { name: "b.md", savedName: "b.md", size: 1 }])).toBe("2개 파일을 올렸습니다. 에이전트가 바로 씁니다(새 세션 필요 없음). 같은 이름이 있어 a (2).pdf로 저장했습니다.");
	expect(agents.uploadedLine([])).toBe("");
	expect(agents.lastDailyLine("2026-11-05")).toBe("마지막 일일 기록: 2026-11-05");
	expect(agents.lastDailyLine(null)).toBe("마지막 일일 기록: 아직 없음");
	const main = mainStrings as Record<"en" | "ko", Record<string, string>>;
	for (const key of ["agents.area.source", "agents.area.outputs", "agents.area.notes", "agents.area.source.tip", "agents.area.outputs.tip", "agents.area.notes.tip", "agents.uploaded.one", "agents.uploaded.many", "agents.uploaded.renamed", "agents.lastDaily", "agents.lastDaily.none", "agents.lastDaily.tip", "agents.files.none"]) {
		for (const language of ["ko", "en"] as const) expect(typeof agentStrings[language][key], `${language}:${key}`).toBe("string");
	}
	expect(main.ko["agents.files.note"]).toBe("올리면 바로 저장되고 에이전트가 바로 씁니다. 새 세션은 필요 없습니다.");
	expect(main.en["agents.files.note"]).toBe("Uploads are saved at once and the agent uses them right away. No new session is needed.");
	expect(agentStrings.en["agents.uploaded.one"]).toBe("Uploaded: {name}. The agent uses it right away (no new session needed).");
	expect(agentStrings.en["agents.uploaded.many"]).toBe("{count} files uploaded. The agent uses them right away (no new session needed).");
	expect(agentStrings.en["agents.uploaded.renamed"]).toBe("A file with that name existed, so it was saved as {saved}.");
	expect([agentStrings.ko["agents.area.source"], agentStrings.ko["agents.area.outputs"], agentStrings.ko["agents.area.notes"], agentStrings.en["agents.area.outputs"]]).toEqual(["올린 자료", "결과물", "기록", "Outputs"]);
	// app.js: one block per area with the path in code font and an info tooltip, the zone under 올린 자료, 기록 read-only with the last daily date, and the status line uses the sentences.
	const app = read("web/app.js");
	const section = appFunction(app, "renderAgentFiles");
	expect(section).toContain("fileAreas(agentView.files)");
	for (const area of ["source", "outputs", "notes"]) expect(section).toContain(`renderFileArea("${area}"`);
	const areaBlock = appFunction(app, "renderFileArea");
	expect(areaBlock).toContain('code.className = "pe-area-path";');
	expect(areaBlock).toContain("infoTipButton(t(`agents.area.${area}.tip`))");
	expect(section).toContain('"knowledge/source/"');
	expect(section).toContain('"knowledge/outputs/"');
	expect(section).toContain('"notes/, MEMORY.md"');
	expect(section).toContain("lastDailyLine(agentView.lastDaily)");
	expect(section).not.toContain("EMPTY_FILES_LINE");
	expect(appFunction(app, "showAgentView")).toContain('agentView.lastDaily = typeof detail.lastDaily === "string" ? detail.lastDaily : null;');
	expect(appFunction(app, "runAgentUploads")).toContain('showAgentStatus(uploadedLine(saved), "ok")');
	const css = read("web/style.css");
	for (const selector of [".pe-area {", ".pe-area-head {", ".pe-area-path {", ".pe-last-daily {"]) expect(css).toContain(selector);
});

test("agent-ux todo 16: only source/ and outputs/ files can be deleted (into the 30-day archive), the requests target the todo 2 routes, archived rows carry their path and time, and app.js draws the in-row confirmation and the 삭제한 파일 list", () => {
	const row = (path: string, type: "file" | "directory" = "file", area?: string) => agents.fileRows([{ path, type, size: 1, area }])[0]!;
	expect(agents.deletableFile(row("source/a.txt"))).toBe(true);
	expect(agents.deletableFile(row("outputs/r.md"))).toBe(true);
	expect(agents.deletableFile(row("source/sub/deep.txt"))).toBe(true);
	expect(agents.deletableFile(row("MEMORY.md"))).toBe(false);
	expect(agents.deletableFile(row("notes/daily/2026-11-05.md"))).toBe(false);
	expect(agents.deletableFile(row("source/sub", "directory"))).toBe(false);
	expect(agents.deletableFile(row("source/x.lock"))).toBe(false);
	expect(agents.deletableFile(row("other/x.txt"))).toBe(false);
	expect(agents.fileDeleteRequest("abcdef01", "source/a b.txt")).toEqual({ method: "POST", path: "/api/agents/abcdef01/files/delete", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: "source/a b.txt" }) });
	expect(agents.fileTrashPath("abcdef01")).toBe("/api/agents/abcdef01/files/trash");
	expect(agents.fileRestoreRequest("abcdef01", "2026-11-05T01:02:03.000Z-c291cmNlL2EgYi50eHQ")).toEqual({ method: "POST", path: "/api/agents/abcdef01/files/trash/2026-11-05T01%3A02%3A03.000Z-c291cmNlL2EgYi50eHQ/restore" });
	const trash = agents.fileTrashRows([{ entry: "e2", path: "outputs/r.md", size: 2048, deletedAt: "2026-11-05T01:02:03.000Z" }, { entry: "e1", path: "source/a.txt", size: 7, deletedAt: "2026-11-04T00:00:00.000Z" }, { entry: 5 }, null]);
	expect(trash).toEqual([
		{ entry: "e2", path: "outputs/r.md", name: "r.md", area: "outputs", size: 2048, label: "2.0KB", deletedAt: "2026-11-05T01:02:03.000Z" },
		{ entry: "e1", path: "source/a.txt", name: "a.txt", area: "source", size: 7, label: "7B", deletedAt: "2026-11-04T00:00:00.000Z" },
	]);
	expect(agents.fileTrashRows(undefined)).toEqual([]);
	expect(agents.fileTrashLabel(0)).toBe("삭제한 파일 (0)");
	expect(agents.fileTrashLabel(2)).toBe("삭제한 파일 (2)");
	expect(agents.errorLine({ error: "file_not_deletable" }, 400)).toBe("이 파일은 삭제할 수 없습니다");
	expect(agents.errorLine({ error: "file_not_found" }, 404)).toBe("파일을 찾지 못했습니다");
	for (const key of ["agents.file.delete", "agents.file.delete.label", "agents.file.delete.confirm", "agents.file.deleted", "agents.file.restore", "agents.file.restore.label", "agents.file.restored", "agents.files.trash", "agents.files.trash.note", "agents.files.trash.empty", "agents.error.file_not_deletable", "agents.error.file_not_found", "agents.error.invalid_path"]) {
		for (const language of ["ko", "en"] as const) expect(typeof agentStrings[language][key], `${language}:${key}`).toBe("string");
	}
	expect(agentStrings.ko["agents.file.delete.confirm"]).toBe("삭제한 파일은 30일 동안 '삭제한 파일'에서 되살릴 수 있습니다. 그 뒤에는 설정의 '업데이트와 정리'에서 휴지통으로 옮길 수 있습니다.");
	expect(agentStrings.en["agents.file.delete.confirm"]).toBe("A deleted file can be restored from Deleted files for 30 days. After that, Settings › Update and cleanup can move it to the Trash.");
	expect(agentStrings.ko["agents.files.trash"]).toBe("삭제한 파일 ({count})");
	// app.js: a 삭제 text-btn danger on deletable rows only, the in-row confirmation (the inbox-dismiss box), the archive disclosure with 되살리기, both lists read again after each action, and no replace control anywhere.
	const app = read("web/app.js");
	const area = appFunction(app, "renderFileArea");
	expect(area).toContain("if (deletableFile(file))");
	expect(area).toContain('"text-btn danger pe-file-delete"');
	expect(area).toContain("agentView.fileConfirm === file.path");
	expect(appFunction(app, "renderFileConfirm")).toContain('box.className = "inbox-dismiss mode-cancel pe-file-confirm";');
	// 292 C-10: the confirmation text comes from web/collaboration.js fileDeleteText (the archive sentence, plus the copy consequence for a collaboration copy).
	expect(appFunction(app, "renderFileConfirm")).toContain("text.textContent = fileDeleteText(file);");
	expect(appFunction(app, "deleteKnowledgeFile")).toContain("await agentApi(fileDeleteRequest(id, path));");
	expect(appFunction(app, "deleteKnowledgeFile")).toContain("await refreshKnowledge(id);");
	expect(appFunction(app, "restoreKnowledgeFile")).toContain("await agentApi(fileRestoreRequest(id, entry));");
	expect(appFunction(app, "renderFileTrash")).toContain('details.className = "pe-guide pe-file-trash";');
	expect(appFunction(app, "renderFileTrash")).toContain("fileTrashLabel(rows.length)");
	expect(appFunction(app, "renderFileTrash")).toContain('"restore-file"');
	expect(appFunction(app, "showAgentView")).toContain("agentApi({ method: \"GET\", path: fileTrashPath(target) }).catch(() => [])");
	expect(appFunction(app, "renderAgentFiles")).toContain("renderFileTrash(id, agentView.fileTrash)");
	expect(app).not.toMatch(/agents\.file\.replace|pe-file-replace/);
	const css = read("web/style.css");
	for (const selector of [".pe-file-delete {", ".inbox-dismiss {", ".pe-file-trash {", ".pe-file-trash-row {"]) expect(css).toContain(selector);
});

test("agent-ux todo 17: outputs/ and source/ files carry a download link to the todo 2 route with their modified time, an empty outputs/ block tells how to get results, and the open editor reads its files again when that agent's turn ends", () => {
	const rows = agents.fileRows([{ path: "outputs/r.md", type: "file", size: 5, area: "outputs", modifiedAt: "2026-11-05T01:02:03.000Z" }, { path: "outputs", type: "directory", size: 0, area: "outputs", modifiedAt: null }, { path: "source/a b.txt", type: "file", size: 1, area: "source" }, { path: "MEMORY.md", type: "file", size: 0, area: "memory", modifiedAt: "2026-11-05T01:02:03.000Z" }]);
	expect(rows.map((row) => [row.path, row.modifiedAt])).toEqual([["MEMORY.md", "2026-11-05T01:02:03.000Z"], ["outputs", null], ["outputs/r.md", "2026-11-05T01:02:03.000Z"], ["source/a b.txt", null]]);
	expect(rows.map((row) => agents.downloadable(row))).toEqual([false, false, true, true]);
	expect(agents.downloadPath("abcdef01", "source/a b.txt")).toBe("/api/agents/abcdef01/files/download?path=source%2Fa%20b.txt");
	expect(agents.modifiedLabel("2026-11-05T01:02:03.000Z", "en-US")).toMatch(/2026|11\/5|Nov/);
	expect(agents.modifiedLabel(null, "ko-KR")).toBe("");
	expect(agents.modifiedLabel("not a date", "ko-KR")).toBe("");
	const editor = { kind: "agent", id: "abcdef01", convId: "c1" };
	expect(agents.turnEndRefreshes(editor, "c1")).toBe(true);
	expect(agents.turnEndRefreshes(editor, "c2")).toBe(false);
	expect(agents.turnEndRefreshes({ kind: "new", id: null, convId: null }, "c1")).toBe(false);
	expect(agents.turnEndRefreshes(null, "c1")).toBe(false);
	expect(agents.turnEndRefreshes({ kind: "agent", id: "abcdef01", convId: null }, null)).toBe(false);
	for (const key of ["agents.file.download", "agents.file.download.label", "agents.file.download.failed", "agents.outputs.empty"]) {
		for (const language of ["ko", "en"] as const) expect(typeof agentStrings[language][key], `${language}:${key}`).toBe("string");
	}
	expect(agentStrings.ko["agents.outputs.empty"]).toBe("에이전트가 만든 결과물이 여기에 보입니다. 에이전트에게 '결과를 outputs에 저장해 줘'라고 말하세요.");
	expect(agentStrings.ko["agents.file.download"]).toBe("내려받기");
	// app.js: the link (download attribute, fetch-backed so a refusal becomes a sentence), the time span, the outputs sentence, and the refresh hook on the live turn.completed of that conversation.
	const app = read("web/app.js");
	const area = appFunction(app, "renderFileArea");
	expect(area).toContain("if (downloadable(file))");
	expect(area).toContain("link.href = downloadPath(id, file.path);");
	expect(area).toContain("link.download = file.name;");
	expect(area).toContain('"text-btn pe-file-download"');
	expect(area).toContain("modifiedLabel(file.modifiedAt, uiLocale())");
	expect(area).toContain('area === "outputs" ? t("agents.outputs.empty") : t("agents.files.none")');
	const download = appFunction(app, "downloadKnowledgeFile");
	expect(download).toContain("URL.createObjectURL(");
	expect(download).toContain('t("agents.file.download.failed"');
	expect(appFunction(app, "onServerEvent")).toContain("if (turnEndRefreshes(agentView.editor, e.conv)) void refreshKnowledgeAfterTurn(agentView.editor.id);");
	expect(appFunction(app, "refreshKnowledgeAfterTurn")).toContain("await refreshKnowledge(id);");
	expect(appFunction(app, "refreshKnowledgeAfterTurn")).toContain("agentView.lastDaily = ");
	const css = read("web/style.css");
	for (const selector of [".pe-file-download {", ".pe-file-time {"]) expect(css).toContain(selector);
});

test("F3 V1: on a phone a knowledge file row gives the whole first line to the name, so even a short name stays whole, and the time, size and buttons wrap under it", () => {
	const css = read("web/style.css");
	const start = css.lastIndexOf("@media (max-width: 640px)", css.indexOf(".pe-file { flex-wrap: wrap; }"));
	expect(start).toBeGreaterThan(-1);
	const phone = css.slice(start, css.indexOf("\n}", start));
	expect(phone).toContain(".pe-file { flex-wrap: wrap; }");
	// The name's own line: without a full basis the name keeps flex: 1's 0 basis and a 9-character name is cut (F3 V1).
	expect(phone).toContain(".pe-file .pe-file-name { flex-basis: 100%; }");
	// The size ends the wrapped line's text, so the 내려받기 and 삭제 buttons stay at the row's right edge.
	expect(phone).toContain(".pe-file .pe-file-size { margin-right: auto; }");
	// Only the saved rows wrap: the upload progress rows (.pe-upload-head, same spans) showed whole names already.
	expect(phone).not.toMatch(/\n\t\.pe-file-(name|size) \{/);
	expect(appFunction(read("web/app.js"), "renderUploadRows")).toContain('head.className = "pe-upload-head";');
	// A name too long for the line still ellipsizes, and the full path stays on the row for aria-description (bug 161).
	expect(css).toMatch(/\.pe-file-name \{[^}]*text-overflow: ellipsis;[^}]*\}/);
	expect(appFunction(read("web/app.js"), "renderFileArea")).toContain("name.title = file.path;");
});

test("agent-ux todo 18: files picked on the create screen wait in the browser as queued rows, go to the draft as names and sizes only, and upload only after the create request answered with the new agent's id, in its editor", async () => {
	const files = [{ name: "a.pdf", size: 10 }, { name: "big.bin", size: MEDIA_MAX_BYTES + 1 }, { name: "b.md", size: 20 }];
	const queued = agents.queuedUploadRows(files);
	expect(queued.map((row) => row.status)).toEqual(["queued", "failed", "queued"]);
	expect(agents.uploadStateLine(queued[0]!)).toBe("만들기 뒤 올립니다");
	expect(agents.nextUpload(queued)).toBeNull();
	expect(agents.uploadSummary(queued)).toEqual({ total: 3, done: 0, failed: 1, waiting: 0, uploading: 0, active: false });
	expect(agents.draftFileList(queued)).toEqual([{ name: "a.pdf", size: 10 }, { name: "b.md", size: 20 }]);
	expect(agents.draftFileList([])).toEqual([]);
	// Nothing uploads before a created id exists: a refusal, a missing body or a bad id yield null and the rows stay queued.
	for (const body of [null, undefined, {}, { error: "invalid_agent_definition" }, { id: 7 }, { id: "" }]) expect(agents.uploadsAfterCreate(body, queued)).toBeNull();
	expect(agents.uploadsAfterCreate({ id: "abcdef01", name: "x" }, [])).toBeNull();
	expect(agents.uploadsAfterCreate({ id: "abcdef01", name: "x" }, undefined)).toBeNull();
	const started = agents.uploadsAfterCreate({ id: "abcdef01", name: "x" }, queued);
	expect(started?.id).toBe("abcdef01");
	expect(started?.rows.map((row) => row.status)).toEqual(["waiting", "failed", "waiting"]);
	expect(agents.nextUpload(started!.rows)?.name).toBe("a.pdf");
	expect(queued.map((row) => row.status)).toEqual(["queued", "failed", "queued"]);
	for (const key of ["agents.upload.state.queued", "agents.newFiles.note", "agents.created.uploading"]) {
		for (const language of ["ko", "en"] as const) expect(typeof agentStrings[language][key], `${language}:${key}`).toBe("string");
	}
	// app.js: the create screen draws its own zone, the draft carries the queue's names and sizes, and saveAgentEditor moves to the new editor and starts the queue only after the POST answered.
	const app = read("web/app.js");
	expect(appFunction(app, "renderAgentEditor")).toContain('if (editor.kind === "new") form.append(renderNewAgentFiles());');
	expect(appFunction(app, "renderNewAgentFiles")).toContain('renderUploadZone({ id: "pe-new-upload"');
	expect(appFunction(app, "queueNewAgentFiles")).toContain("queuedUploadRows(files)");
	expect(appFunction(app, "saveDraft")).toContain("draftFileList(state.pendingUploads)");
	const save = appFunction(app, "saveAgentEditor");
	// The queue the answer consumes is the one the create screen that sent the request captured in its state (todo 18 fix, T18-B1).
	expect(save).toContain("const queued = uploadsAfterCreate(body, editor.pendingUploads);");
	expect(save).toContain('await showAgentView("editor", queued.id);');
	expect(save).toContain("void runAgentUploads(queued.id);");
	expect(save.indexOf("const body = await agentApi(saveRequest(editor));")).toBeLessThan(save.indexOf("uploadsAfterCreate(body"));
	// Run the real saveAgentEditor with an injected context: with queued files the dialog is not closed, the editor of the new agent opens and the runner starts; a refused create keeps the queue and starts nothing.
	const run = async (answer: () => Promise<unknown>) => {
		const order: string[] = [];
		const pending = agents.queuedUploadRows([{ name: "a.pdf", size: 10 }]);
		const view = { open: true, editor: { ...agents.setField(agents.setField(agents.editorState({ registry: REGISTRY, draftId: "xxxxxxxxxxxx" }, "new"), "name", "면접관"), "description", "d"), pendingUploads: pending }, drafts: [], uploads: new Map<string, { status: string }[]>() };
		const { saveAgentEditor } = appFunctions<{ saveAgentEditor: () => Promise<void> }>(app, ["saveAgentEditor", "setUploadQueue"], {
			agentView: view, validateEditor: agents.validateEditor, unchangedSource: agents.unchangedSource, showAgentStatus: (text: string, kind: string) => { order.push(`status:${kind}`); }, t, saveRequest: agents.saveRequest,
			editorState: agents.editorState, receiveAgentUpdate: () => {}, systemLine: () => { order.push("line"); }, saveOutcome: agents.saveOutcome, renderAgentEditor: () => {}, saveErrorLine: agents.saveErrorLine,
			document: { getElementById: () => null }, agentApi: async () => { order.push("POST"); return answer(); }, draftAutosave: { settle: async () => { order.push("settle"); } }, closeAgents: () => { order.push("close"); },
			uploadsAfterCreate: agents.uploadsAfterCreate, showAgentView: async (viewName: string, id: string) => { order.push(`view:${viewName}:${id}`); view.editor = { ...view.editor, kind: "agent", id }; }, runAgentUploads: (id: string) => { order.push(`run:${id}`); },
			redrawUploadRows: () => { order.push("rows"); }, retryAgentUpload: () => {},
		});
		await saveAgentEditor();
		return { order, view };
	};
	const created = await run(async () => ({ id: "abcdef01", name: "면접관", convId: "c1" }));
	expect(created.order).toEqual(["settle", "POST", "line", "view:editor:abcdef01", "rows", "status:ok", "run:abcdef01"]);
	expect(created.view.editor.kind).toBe("agent");
	expect(created.view.uploads.get("abcdef01")?.map((row) => row.status)).toEqual(["waiting"]);
	const refused = await run(async () => { throw Object.assign(new Error("정의가 올바르지 않습니다"), { code: "invalid_agent_definition", field: "name", status: 400, network: false }); });
	expect(refused.order).toEqual(["settle", "POST", "status:error"]);
	expect(refused.view.editor.pendingUploads.map((row) => row.status)).toEqual(["queued"]);
	expect(refused.view.uploads.size).toBe(0);
	const css = read("web/style.css");
	expect(css).toContain(".pe-upload-state.queued::before");
});

test("agent-ux todo 18 fix (gate review T18-B1): a create answer uploads only the files its own create screen captured - a screen closed and reopened with another file while the request was out keeps its queue, stays the open screen, and never has its file sent to the created agent", async () => {
	const app = read("web/app.js");
	const calls: string[] = [];
	const sent: { path: string; name: string }[] = [];
	let creating: { resolve: (body: unknown) => void } | null = null;
	const posted = Promise.withResolvers<void>();
	const uploaded = Promise.withResolvers<void>();
	const agentApi = async (request: { method: string; path: string }) => {
		calls.push(`${request.method} ${request.path}`);
		if (request.method === "GET" && request.path === agents.DEFAULTS_PATH) return { registry: REGISTRY, fields: {}, source: "" };
		if (request.method === "POST" && request.path === agents.AGENTS_PATH) return new Promise((resolve) => { creating = { resolve }; posted.resolve(); });
		if (request.method === "GET" && request.path === `${agents.AGENTS_PATH}/created-a`) return { id: "created-a", name: "A", registry: REGISTRY, source: "---\nname: A\ndescription: a\n---\n", fields: { name: "A", description: "a" }, origins: {} };
		if (request.method === "GET" && (request.path === agents.filesPath("created-a") || request.path === agents.fileTrashPath("created-a"))) return [];
		throw new Error(`unexpected ${request.method} ${request.path}`);
	};
	type Screen = { kind: string; id?: string; draftId: string | null; pendingUploads: { name: string; status: string }[] };
	const view = { open: false, view: "list", editor: null as unknown, files: [], returnFocus: null, load: 0, skills: { status: "idle", commands: null }, drafts: [], preview: { status: "loading", fields: null, seq: 0, pending: false }, uploads: new Map<string, { name: string; status: string }[]>(), uploading: new Set<string>(), lastDaily: null, fileTrash: [], fileConfirm: null, fileTrashOpen: false };
	const screen = () => view.editor as Screen;
	const els = { el: { hidden: true }, body: { replaceChildren: () => {} }, toggle: { setAttribute: () => {}, focus: () => {} }, manage: { setAttribute: () => {} }, nav: {}, title: { focus: () => {} } };
	const fns = appFunctions<{ saveAgentEditor: () => Promise<void>; closeAgents: () => void; showAgentView: (view: string, target: string | null) => Promise<void>; queueNewAgentFiles: (files: File[]) => void; uploadQueue: (id: string) => { name: string; status: string }[] }>(
		app, ["saveAgentEditor", "closeAgents", "showAgentView", "queueNewAgentFiles", "uploadQueue", "setUploadQueue", "runAgentUploads", "setAgentUpload", "retryAgentUpload", "resetPreview"], {
			agentView: view, agentApi, agentEls: els, t, HTMLElement: class {}, document: { body: {}, contains: () => false, getElementById: () => null },
			validateEditor: agents.validateEditor, unchangedSource: agents.unchangedSource, saveRequest: agents.saveRequest, editorState: agents.editorState, saveOutcome: agents.saveOutcome, saveErrorLine: agents.saveErrorLine, uploadsAfterCreate: agents.uploadsAfterCreate, queuedUploadRows: agents.queuedUploadRows, newDraftId: agents.newDraftId,
			nextUpload: agents.nextUpload, retryUpload: agents.retryUpload, sourceUploadPath: agents.sourceUploadPath, filesPath: agents.filesPath, fileTrashPath: agents.fileTrashPath, fileRows: agents.fileRows, fileTrashRows: agents.fileTrashRows, uploadedLine: agents.uploadedLine, AGENTS_PATH: agents.AGENTS_PATH, DEFAULTS_PATH: agents.DEFAULTS_PATH,
			// The upload transport records what it is handed; the row reaching `done` is the signal that the runner finished with it.
			uploadWithProgress: async (path: string, file: File) => { sent.push({ path, name: file.name }); return { name: file.name, size: file.size }; },
			advanceUpload: (rows: Parameters<typeof agents.advanceUpload>[0], key: string, patch: Parameters<typeof agents.advanceUpload>[2]) => { const next = agents.advanceUpload(rows, key, patch); if (patch.status === "done") uploaded.resolve(); return next; },
			receiveAgentUpdate: () => {}, systemLine: (text: string) => { calls.push(`line ${text}`); }, showAgentStatus: (_text: string, kind: string) => { calls.push(`status:${kind}`); }, renderAgentEditor: () => { calls.push(`render ${screen()?.kind}:${screen()?.id ?? "-"}`); }, redrawUploadRows: () => {},
			draftAutosave: { touch: () => {}, flush: () => {}, settle: async () => {} }, capabilityPreview: { discard: () => {}, touch: () => {}, flush: () => {} },
		});
	// Create screen A with its file; 만들기 sends the create request, which is held.
	view.open = true;
	await fns.showAgentView("editor", null);
	const idA = screen().draftId;
	view.editor = agents.setField(agents.setField(view.editor as ReturnType<typeof agents.editorState>, "name", "A"), "description", "a");
	fns.queueNewAgentFiles([new File(["aaaaa"], "A-only.txt")]);
	expect(screen().pendingUploads.map((row) => `${row.name}=${row.status}`)).toEqual(["A-only.txt=queued"]);
	const creation = fns.saveAgentEditor();
	await posted.promise;
	expect(sent).toEqual([]);
	// The dialog closes and a new create screen opens with its own file while A's answer is still out (openAgents itself is not under test: the dialog is marked open again).
	fns.closeAgents();
	expect(view.open).toBe(false);
	view.open = true;
	await fns.showAgentView("editor", null);
	const idB = screen().draftId;
	expect(idB).not.toBe(idA);
	fns.queueNewAgentFiles([new File(["bbbbbb"], "B-only.txt")]);
	const beforeAnswer = calls.length;
	creating!.resolve({ id: "created-a", name: "A", convId: "c-a" });
	await creation;
	await uploaded.promise;
	// A's answer: only A-only.txt goes to agent A, behind the dialog; B's screen keeps its queue and stays the open screen, no editor is fetched or drawn.
	expect(sent).toEqual([{ path: "/api/agents/created-a/source", name: "A-only.txt" }]);
	expect(fns.uploadQueue("created-a").map((row) => `${row.name}=${row.status}`)).toEqual(["A-only.txt=done"]);
	expect([screen().kind, screen().draftId, view.open]).toEqual(["new", idB, true]);
	expect(screen().pendingUploads.map((row) => `${row.name}=${row.status}`)).toEqual(["B-only.txt=queued"]);
	expect(calls.slice(beforeAnswer).filter((call) => call.startsWith("GET ") || call.startsWith("render") || call.startsWith("status"))).toEqual([]);
	expect(calls.slice(beforeAnswer).filter((call) => call.startsWith("line "))).toHaveLength(1);
});

test("agent-ux todo 18 fix (gate review T18-B2): a draft's autosave carries that draft's own file names and sizes - the state flushed by closing goes out after the request on the wire with both of its files although a new create screen was opened and touched meanwhile, and that screen saves only under its own draft id", async () => {
	const app = read("web/app.js");
	const puts: { id: string; files: unknown; resolve: () => void }[] = [];
	let put = Promise.withResolvers<void>();
	const agentApi = (request: { method: string; path: string; body?: string }) => {
		if (request.method === "GET" && request.path === agents.DEFAULTS_PATH) return Promise.resolve({ registry: REGISTRY, fields: {}, source: "" });
		if (request.method === "PUT" && request.path.startsWith(`${agents.DRAFTS_PATH}/`)) {
			return new Promise<void>((resolve) => { puts.push({ id: request.path.slice(agents.DRAFTS_PATH.length + 1), files: JSON.parse(request.body ?? "{}").files, resolve }); put.resolve(); put = Promise.withResolvers<void>(); });
		}
		throw new Error(`unexpected ${request.method} ${request.path}`);
	};
	// The real autosave controller over an injected scheduler: a quiet period ends only when the test fires its timer.
	const timers = new Map<number, () => void>();
	let handles = 0;
	const fire = () => { for (const [handle, fn] of [...timers]) { timers.delete(handle); fn(); } };
	let controller: ReturnType<typeof agents.createDraftSaver> | null = null;
	const draftAutosave = { touch: (state: unknown) => controller!.touch(state as { draftId: string }), flush: () => controller!.flush(), settle: (id: string) => controller!.settle(id), get pending() { return controller!.pending; }, get idle() { return controller!.idle; } };
	type Screen = { draftId: string | null; pendingUploads: unknown[] };
	const view = { open: true, view: "editor", editor: null as unknown, files: [], returnFocus: null, load: 0, skills: { status: "idle", commands: null }, drafts: [], preview: { status: "loading", fields: null, seq: 0, pending: false }, uploads: new Map(), uploading: new Set(), lastDaily: null, fileTrash: [], fileConfirm: null, fileTrashOpen: false };
	const screen = () => view.editor as Screen;
	const els = { el: { hidden: false }, body: { replaceChildren: () => {} }, toggle: { setAttribute: () => {}, focus: () => {} }, manage: { setAttribute: () => {} }, nav: {}, title: { focus: () => {} } };
	const fns = appFunctions<{ saveDraft: (state: unknown) => Promise<void>; closeAgents: () => void; showAgentView: (view: string, target: string | null) => Promise<void>; queueNewAgentFiles: (files: File[]) => void }>(
		app, ["saveDraft", "setDraftStatus", "closeAgents", "showAgentView", "queueNewAgentFiles", "resetPreview"], {
			agentView: view, agentApi, agentEls: els, t, HTMLElement: class {}, document: { body: {}, contains: () => false, getElementById: () => null }, uiLocale: () => "ko",
			draftRequest: agents.draftRequest, draftFileList: agents.draftFileList, queuedUploadRows: agents.queuedUploadRows, editorState: agents.editorState, newDraftId: agents.newDraftId, DEFAULTS_PATH: agents.DEFAULTS_PATH,
			renderAgentEditor: () => {}, redrawUploadRows: () => {}, draftAutosave, capabilityPreview: { discard: () => {}, touch: () => {}, flush: () => {} },
		});
	controller = agents.createDraftSaver(fns.saveDraft, { delayMs: 1500, setTimer: (fn) => { handles += 1; timers.set(handles, fn); return handles; }, clearTimer: (handle) => { timers.delete(handle as number); } });
	const sentPuts = () => puts.map((request) => [request.id, request.files]);
	// Draft A: first.txt is picked and saved at once (the PUT is held); second.txt is picked; closing flushes that latest state behind the wire.
	await fns.showAgentView("editor", null);
	const idA = screen().draftId as string;
	view.editor = agents.setField(view.editor as ReturnType<typeof agents.editorState>, "name", "Draft A");
	let next = put.promise;
	fns.queueNewAgentFiles([new File(["aaaaa"], "first.txt")]);
	expect(draftAutosave.flush()).toBe(true);
	await next;
	expect(sentPuts()).toEqual([[idA, [{ name: "first.txt", size: 5 }]]]);
	fns.queueNewAgentFiles([new File(["bbbbbb"], "second.txt")]);
	fns.closeAgents();
	expect(draftAutosave.pending).toBe(true);
	// A new create screen opens and gets its own file while A's PUT is still out.
	view.open = true;
	await fns.showAgentView("editor", null);
	const idB = screen().draftId as string;
	expect(idB).not.toBe(idA);
	expect(screen().pendingUploads).toEqual([]);
	fns.queueNewAgentFiles([new File(["c"], "b.txt")]);
	// A's first answer: the flushed state goes out next, for draft A, with both of A's files; B's state waits for its own quiet period.
	puts[0]!.resolve();
	await draftAutosave.idle;
	expect(sentPuts()).toEqual([[idA, [{ name: "first.txt", size: 5 }]], [idA, [{ name: "first.txt", size: 5 }, { name: "second.txt", size: 6 }]]]);
	puts[1]!.resolve();
	await draftAutosave.idle;
	next = put.promise;
	fire();
	await next;
	expect(sentPuts()).toEqual([[idA, [{ name: "first.txt", size: 5 }]], [idA, [{ name: "first.txt", size: 5 }, { name: "second.txt", size: 6 }]], [idB, [{ name: "b.txt", size: 1 }]]]);
	puts[2]!.resolve();
	await draftAutosave.idle;
	expect(draftAutosave.pending).toBe(false);
	// app.js: the files come from the state the autosave was given, never from the open screen's queue.
	expect(appFunction(app, "saveDraft")).not.toContain("agentView.pendingUploads");
	expect(appFunction(app, "queueNewAgentFiles")).toContain("draftAutosave.touch(agentView.editor)");
});

test("agent-ux todo 18 fix 2 (gate review T18-B2): the draft saver is durable per draft id - over quiet period pending / ended behind a pending PUT / flushed on close, for the same screen, a reopened draft and a new screen with another draft, every due state reaches the server in order and no touch of another draft drops it", async () => {
	type Draft = { draftId: string; text: string };
	const harness = () => {
		const timers = new Map<number, () => void>();
		let handles = 0;
		const fire = () => { for (const [handle, fn] of [...timers]) { timers.delete(handle); fn(); } };
		const wire: { draftId: string; text: string; resolve: () => void }[] = [];
		let waiter: (() => void) | null = null;
		const saver = agents.createDraftSaver<Draft>((state) => new Promise<void>((resolve) => { wire.push({ draftId: state.draftId, text: state.text, resolve }); waiter?.(); waiter = null; }), { delayMs: 1500, setTimer: (fn) => { handles += 1; timers.set(handles, fn); return handles; }, clearTimer: (handle) => { timers.delete(handle as number); } });
		// The signal that the next request went out (a lane's wire may stay open on purpose while another lane is watched).
		const next = () => new Promise<void>((resolve) => { waiter = resolve; });
		return { saver, fire, wire, timers, next, sent: () => wire.map((request) => `${request.draftId}:${request.text}`) };
	};
	const A = (text: string): Draft => ({ draftId: "aaaaaaaaaaaa", text });
	const B = (text: string): Draft => ({ draftId: "bbbbbbbbbbbb", text });
	// 1 quiet period pending, same screen: the newest state goes out once, after its own quiet period.
	{ const h = harness(); h.saver.touch(A("a1")); h.saver.touch(A("a2")); h.fire(); expect(h.sent()).toEqual(["aaaaaaaaaaaa:a2"]); }
	// 2 quiet period pending, close (flush) and reopen the same draft: the flushed state goes out at once; the reopened draft's next state waits for its own quiet period and then for A's wire.
	{ const h = harness(); h.saver.touch(A("a1")); expect(h.saver.flush()).toBe(true); h.saver.touch(A("a2")); h.fire(); expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1"]); expect(h.saver.pending).toBe(true); h.wire[0]!.resolve(); await h.saver.idle; expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "aaaaaaaaaaaa:a2"]); }
	// 3 quiet period pending, close and a new screen with another draft: the flushed state is on A's wire; B's state goes out on B's own wire after its quiet period, without waiting for A.
	{ const h = harness(); h.saver.touch(A("a1")); h.saver.flush(); h.saver.touch(B("b1")); h.fire(); expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "bbbbbbbbbbbb:b1"]); h.wire[1]!.resolve(); h.wire[0]!.resolve(); await h.saver.idle; expect(h.saver.pending).toBe(false); }
	// 4 quiet period ended behind a pending PUT, same screen: the due state waits and goes out after the answer (todo 11 B1).
	{ const h = harness(); h.saver.touch(A("a1")); h.fire(); h.saver.touch(A("a2")); h.fire(); expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1"]); expect(h.saver.pending).toBe(true); h.wire[0]!.resolve(); await h.saver.idle; expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "aaaaaaaaaaaa:a2"]); expect(h.saver.pending).toBe(false); }
	// 5 quiet period ended behind a pending PUT, close and a new screen with another draft (T18-B2, timer-expired variant): closing has nothing left to flush, B's touch does not drop A's due state, which goes out after A's answer; B's goes out after its own quiet period.
	{ const h = harness(); h.saver.touch(A("a1")); h.fire(); h.saver.touch(A("a2")); h.fire(); expect(h.saver.flush()).toBe(false); h.saver.touch(B("b1")); expect(h.saver.pending).toBe(true); h.wire[0]!.resolve(); await h.saver.idle; expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "aaaaaaaaaaaa:a2"]); h.fire(); expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "aaaaaaaaaaaa:a2", "bbbbbbbbbbbb:b1"]); }
	// 6 quiet period ended behind a pending PUT, close and reopen the same draft: the due state goes out first, the reopened draft's newer state after it, in order.
	{ const h = harness(); h.saver.touch(A("a1")); h.fire(); h.saver.touch(A("a2")); h.fire(); h.saver.flush(); h.saver.touch(A("a3")); h.fire(); expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1"]); h.wire[0]!.resolve(); await h.saver.idle; expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "aaaaaaaaaaaa:a2"]); h.wire[1]!.resolve(); await h.saver.idle; expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "aaaaaaaaaaaa:a2", "aaaaaaaaaaaa:a3"]); }
	// 7 flushed on close behind a pending PUT, then a new screen with another draft touches (the original T18-B2): the flushed state goes out after A's answer, B's after its own quiet period.
	{ const h = harness(); h.saver.touch(A("a1")); h.fire(); h.saver.touch(A("a2")); expect(h.saver.flush()).toBe(true); h.saver.touch(B("b1")); h.wire[0]!.resolve(); await h.saver.idle; expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "aaaaaaaaaaaa:a2"]); h.fire(); expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "aaaaaaaaaaaa:a2", "bbbbbbbbbbbb:b1"]); }
	// 8 settle before the create request: the waiting state of that draft goes out and settle resolves only once its wire is clear; another draft's wire is left alone.
	{
		const h = harness();
		h.saver.touch(A("a1")); h.fire(); h.saver.touch(A("a2")); h.saver.touch(B("b1")); h.fire();
		let settled = false;
		const settling = h.saver.settle("aaaaaaaaaaaa").then(() => { settled = true; });
		expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "bbbbbbbbbbbb:b1"]);
		const sentA2 = h.next();
		h.wire[0]!.resolve();
		await sentA2;
		expect(h.sent()).toEqual(["aaaaaaaaaaaa:a1", "bbbbbbbbbbbb:b1", "aaaaaaaaaaaa:a2"]);
		await Promise.resolve();
		expect(settled).toBe(false);
		h.wire[2]!.resolve();
		await settling;
		// settle waited for A's wire only: B's request is still open.
		expect(h.saver.pending).toBe(false);
		await h.saver.settle("nobody");
		h.wire[1]!.resolve();
		await h.saver.idle;
	}
	// 9 a sync save never holds a wire: due states go out at once, in order.
	{ const sent: string[] = []; const timers: (() => void)[] = []; const sync = agents.createDraftSaver<Draft>((state) => { sent.push(state.text); }, { delayMs: 1500, setTimer: (fn) => timers.push(fn) - 1, clearTimer: () => {} }); sync.touch(A("x")); timers[0]!(); sync.touch(B("y")); sync.flush(); expect(sent).toEqual(["x", "y"]); expect(sync.pending).toBe(false); }
});

test("agent-ux todo 18 fix 2 (gate review T18-B3): the preview requester is disposable and owned by one editor - over the same transitions, discarding (close, another editor, a save answer) drops what waits, a state flushed behind a pending request included, and moves the owner token on so an earlier request's answer is not the current editor's", async () => {
	type Text = { text: string };
	const harness = () => {
		const timers = new Map<number, () => void>();
		let handles = 0;
		const fire = () => { for (const [handle, fn] of [...timers]) { timers.delete(handle); fn(); } };
		const requests: { text: string; token: number; resolve: () => void }[] = [];
		const preview = agents.createPreviewRequester<Text>((state, token) => new Promise<void>((resolve) => { requests.push({ text: state.text, token, resolve }); }), { delayMs: 300, setTimer: (fn) => { handles += 1; timers.set(handles, fn); return handles; }, clearTimer: (handle) => { timers.delete(handle as number); } });
		return { preview, fire, requests, timers, sent: () => requests.map((request) => `${request.text}@${request.token}`) };
	};
	// 1 quiet period pending, same editor: the newest state goes out once, with the current owner's token.
	{ const h = harness(); const token = h.preview.token; h.preview.touch({ text: "s1" }); h.preview.touch({ text: "s2" }); h.fire(); expect(h.sent()).toEqual([`s2@${token}`]); expect(h.preview.owns(token)).toBe(true); }
	// 2 quiet period pending, close and reopen (discard, new owner): nothing of the closed editor goes out; the next editor's request carries the new token and the old token is not owned.
	{ const h = harness(); const old = h.preview.token; h.preview.touch({ text: "s1" }); h.preview.discard(); expect(h.timers.size).toBe(0); h.fire(); expect(h.sent()).toEqual([]); expect(h.preview.owns(old)).toBe(false); h.preview.touch({ text: "s2" }); expect(h.preview.flush()).toBe(true); expect(h.sent()).toEqual([`s2@${old + 1}`]); expect(h.preview.owns(old + 1)).toBe(true); }
	// 3 quiet period ended behind a pending request, same editor: the latest state goes out after the answer, same owner.
	{ const h = harness(); const token = h.preview.token; h.preview.touch({ text: "s1" }); h.fire(); h.preview.touch({ text: "s2" }); h.fire(); expect(h.sent()).toEqual([`s1@${token}`]); expect(h.preview.pending).toBe(true); h.requests[0]!.resolve(); await h.preview.idle; expect(h.sent()).toEqual([`s1@${token}`, `s2@${token}`]); expect(h.preview.pending).toBe(false); }
	// 4 quiet period ended behind a pending request, then another editor (T18-B3): the waiting state is discarded, the new editor's state goes out after the old answer with the new token, and the old request's token is no longer owned.
	{ const h = harness(); const old = h.preview.token; h.preview.touch({ text: "s1" }); h.fire(); h.preview.touch({ text: "s2" }); h.fire(); h.preview.discard(); expect(h.preview.pending).toBe(false); h.preview.touch({ text: "c1" }); h.preview.flush(); expect(h.sent()).toEqual([`s1@${old}`]); h.requests[0]!.resolve(); await h.preview.idle; expect(h.sent()).toEqual([`s1@${old}`, `c1@${old + 1}`]); expect([h.preview.owns(old), h.preview.owns(old + 1)]).toEqual([false, true]); }
	// 5 flushed on close behind a pending request, then discarded: the flushed state never goes out and nothing stays pending.
	{ const h = harness(); h.preview.touch({ text: "s1" }); h.fire(); h.preview.touch({ text: "s2" }); expect(h.preview.flush()).toBe(true); h.preview.discard(); h.requests[0]!.resolve(); await h.preview.idle; expect(h.sent().length).toBe(1); expect(h.preview.pending).toBe(false); }
	// 6 an existing agent's editor opens with the gateway's fields and asks nothing: the previous editor's request on the wire is not owned once it answers.
	{ const h = harness(); const old = h.preview.token; h.preview.touch({ text: "s1" }); h.fire(); h.preview.discard(); h.requests[0]!.resolve(); await h.preview.idle; expect([h.sent().length, h.preview.owns(old), h.preview.pending]).toEqual([1, false, false]); }
});

test("agent-ux todo 18 fix 2 (gate review T18-B3, app): a preview flushed for draft B behind draft A's request is dropped when the dialog closes and agent C opens - C's box shows the gateway's fields for C, A's late answer is ignored, B's request never goes out and nothing stays pending", async () => {
	registerStrings(mainStrings);
	class Node {
		readonly children: Node[] = [];
		readonly attrs = new Map<string, string>();
		readonly dataset: Record<string, string> = {};
		className = ""; id = ""; textContent = ""; tabIndex = -1;
		constructor(readonly tag: string) {}
		setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); }
		getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
		append(...nodes: Node[]): void { this.children.push(...nodes); }
		find(className: string): Node[] { return this.children.flatMap((child) => [...(child.className === className ? [child] : []), ...child.find(className)]); }
	}
	const app = read("web/app.js");
	const held: { source: string; resolve: (answer: unknown) => void }[] = [];
	const detailC = { id: "c", name: "C", registry: REGISTRY, source: "---\nname: C\ndescription: c\ntools:\n  web: false\n---\n", fields: { name: "C", description: "c", tools: { web: false } }, origins: {} };
	const agentApi = (request: { method: string; path: string; body?: string }) => {
		if (request.method === "GET" && request.path === agents.DEFAULTS_PATH) return Promise.resolve({ registry: REGISTRY, fields: {}, source: "" });
		if (request.method === "POST" && request.path === agents.PREVIEW_PATH) return new Promise((resolve) => { held.push({ source: JSON.parse(request.body ?? "{}").source, resolve }); });
		if (request.method === "GET" && request.path === `${agents.AGENTS_PATH}/c`) return Promise.resolve(detailC);
		if (request.method === "GET" && (request.path === agents.filesPath("c") || request.path === agents.fileTrashPath("c"))) return Promise.resolve([]);
		throw new Error(`unexpected ${request.method} ${request.path}`);
	};
	const timers = new Map<number, () => void>();
	let handles = 0;
	let controller: ReturnType<typeof agents.createPreviewRequester> | null = null;
	const capabilityPreview = { touch: (state: unknown) => controller!.touch(state), flush: () => controller!.flush(), discard: () => controller!.discard(), owns: (token: number) => controller!.owns(token), get pending() { return controller!.pending; }, get idle() { return controller!.idle; } };
	const boxes: Node[] = [];
	const view = { open: true, view: "editor", editor: null as unknown, files: [], returnFocus: null, load: 0, skills: { status: "idle", commands: null }, drafts: [], preview: { status: "loading", fields: null as Record<string, unknown> | null, seq: 0, pending: false }, uploads: new Map(), uploading: new Set(), lastDaily: null, fileTrash: [], fileConfirm: null, fileTrashOpen: false };
	const els = { el: { hidden: false }, body: { replaceChildren: () => {} }, toggle: { setAttribute: () => {}, focus: () => {} }, manage: { setAttribute: () => {} }, nav: {}, title: { focus: () => {} } };
	const document = { createElement: (tag: string) => new Node(tag), body: {}, contains: () => false, getElementById: (id: string) => (id === "pe-capabilities" ? { replaceWith: (box: Node) => boxes.push(box), setAttribute: () => {} } : null) };
	const fns = appFunctions<{ showAgentView: (view: string, target: string | null) => Promise<void>; closeAgents: () => void; requestPreview: (state: unknown, token: number) => Promise<void>; renderCapabilities: () => Node }>(
		app, ["showAgentView", "closeAgents", "requestPreview", "resetPreview", "refreshCapabilities", "renderCapabilities"], {
			agentView: view, agentApi, agentEls: els, document, t, HTMLElement: class {}, capabilityPreview, loadAgentRuntime: async () => {}, draftAutosave: { flush: () => {}, touch: () => {} },
			capabilities: agents.capabilities, editorToolAccess: () => LEGACY_ACCESS, editorSkillRuntime: () => undefined, previewRequest: agents.previewRequest, previewState: agents.previewState, editorState: agents.editorState, newDraftId: agents.newDraftId, fileRows: agents.fileRows, fileTrashRows: agents.fileTrashRows, filesPath: agents.filesPath, fileTrashPath: agents.fileTrashPath, AGENTS_PATH: agents.AGENTS_PATH, DEFAULTS_PATH: agents.DEFAULTS_PATH,
			renderAgentEditor: () => { boxes.push(fns.renderCapabilities()); }, showAgentStatus: () => {}, uploadQueue: () => [],
		});
	controller = agents.createPreviewRequester(fns.requestPreview, { delayMs: agents.PREVIEW_DELAY_MS, setTimer: (fn) => { handles += 1; timers.set(handles, fn); return handles; }, clearTimer: (handle) => { timers.delete(handle as number); } });
	const caps = (box: Node) => ({ busy: box.getAttribute("aria-busy"), state: box.dataset.state, can: box.find("pe-cap can").flatMap((column) => column.children[1]!.children.map((li) => li.dataset.cap)) });
	// Draft A opens and asks at once (held); draft B opens and its request waits behind A's; the dialog closes; agent C opens with web off.
	await fns.showAgentView("editor", null);
	expect(held.length).toBe(1);
	await fns.showAgentView("editor", null);
	expect([held.length, capabilityPreview.pending]).toEqual([1, true]);
	fns.closeAgents();
	expect(capabilityPreview.pending).toBe(false);
	view.open = true;
	await fns.showAgentView("editor", "c");
	expect([view.preview.status, view.preview.fields, view.preview.pending]).toEqual(["ready", detailC.fields, false]);
	expect(caps(boxes.at(-1)!)).toEqual({ busy: "false", state: "ready", can: ["read", "write", "history", "ask"] });
	// A's late answer (web on) is not the current editor's: nothing is drawn, B's request never goes out, no timer or state waits.
	const drawn = boxes.length;
	held[0]!.resolve({ valid: true, fields: { name: "A", description: "a", tools: { web: true } }, origins: {} });
	await capabilityPreview.idle;
	expect([held.length, boxes.length, timers.size, capabilityPreview.pending]).toEqual([1, drawn, 0, false]);
	expect([view.preview.status, view.preview.fields]).toEqual(["ready", detailC.fields]);
	expect(caps(fns.renderCapabilities())).toEqual({ busy: "false", state: "ready", can: ["read", "write", "history", "ask"] });
});

test("agent-ux todo 18 fix 2 (gate review T18-B2, app): a draft whose second pick became due behind its first PUT keeps both files when the dialog closes and a new draft is picked on - the second PUT carries both names and sizes, the new draft saves under its own id, and the reopened draft lists both files", async () => {
	const app = read("web/app.js");
	const puts: { id: string; files: { name: string; size: number }[]; resolve: () => void }[] = [];
	const agentApi = (request: { method: string; path: string; body?: string }) => {
		if (request.method === "GET" && request.path === agents.DEFAULTS_PATH) return Promise.resolve({ registry: REGISTRY, fields: {}, source: "" });
		if (request.method === "PUT" && request.path.startsWith(`${agents.DRAFTS_PATH}/`)) return new Promise<void>((resolve) => { puts.push({ id: request.path.slice(agents.DRAFTS_PATH.length + 1), files: JSON.parse(request.body ?? "{}").files, resolve }); });
		throw new Error(`unexpected ${request.method} ${request.path}`);
	};
	const timers = new Map<number, () => void>();
	let handles = 0;
	const fire = () => { for (const [handle, fn] of [...timers]) { timers.delete(handle); fn(); } };
	let controller: ReturnType<typeof agents.createDraftSaver> | null = null;
	const draftAutosave = { touch: (state: unknown) => controller!.touch(state as { draftId: string }), flush: () => controller!.flush(), settle: (id: string) => controller!.settle(id), get pending() { return controller!.pending; }, get idle() { return controller!.idle; } };
	type Screen = { draftId: string | null; draftFiles: { name: string; size: number }[]; pendingUploads: unknown[] };
	const view = { open: true, view: "editor", editor: null as unknown, files: [], returnFocus: null, load: 0, skills: { status: "idle", commands: null }, drafts: [], preview: { status: "loading", fields: null, seq: 0, pending: false }, uploads: new Map(), uploading: new Set(), lastDaily: null, fileTrash: [], fileConfirm: null, fileTrashOpen: false };
	const screen = () => view.editor as Screen;
	const els = { el: { hidden: false }, body: { replaceChildren: () => {} }, toggle: { setAttribute: () => {}, focus: () => {} }, manage: { setAttribute: () => {} }, nav: {}, title: { focus: () => {} } };
	const fns = appFunctions<{ saveDraft: (state: unknown) => Promise<void>; closeAgents: () => void; showAgentView: (view: string, target: string | null, draft?: unknown) => Promise<void>; queueNewAgentFiles: (files: File[]) => void }>(
		app, ["saveDraft", "setDraftStatus", "closeAgents", "showAgentView", "queueNewAgentFiles", "resetPreview"], {
			agentView: view, agentApi, agentEls: els, t, HTMLElement: class {}, document: { body: {}, contains: () => false, getElementById: () => null }, uiLocale: () => "ko",
			draftRequest: agents.draftRequest, draftFileList: agents.draftFileList, queuedUploadRows: agents.queuedUploadRows, editorState: agents.editorState, newDraftId: agents.newDraftId, DEFAULTS_PATH: agents.DEFAULTS_PATH,
			renderAgentEditor: () => {}, redrawUploadRows: () => {}, draftAutosave, capabilityPreview: { discard: () => {}, touch: () => {}, flush: () => {} },
		});
	controller = agents.createDraftSaver(fns.saveDraft, { delayMs: 1500, setTimer: (fn) => { handles += 1; timers.set(handles, fn); return handles; }, clearTimer: (handle) => { timers.delete(handle as number); } });
	const sentPuts = () => puts.map((request) => [request.id, request.files]);
	// Draft A: first.txt picked and its quiet period ends (PUT held); second.txt picked and its quiet period ends too, behind the wire.
	await fns.showAgentView("editor", null);
	const idA = screen().draftId as string;
	view.editor = agents.setField(view.editor as ReturnType<typeof agents.editorState>, "name", "Draft A");
	fns.queueNewAgentFiles([new File(["aaaaa"], "first.txt")]);
	fire();
	expect(sentPuts()).toEqual([[idA, [{ name: "first.txt", size: 5 }]]]);
	fns.queueNewAgentFiles([new File(["bbbbbb"], "second.txt")]);
	fire();
	expect([sentPuts().length, draftAutosave.pending]).toEqual([1, true]);
	// The dialog closes (nothing left to flush) and a new draft B gets its own file.
	fns.closeAgents();
	view.open = true;
	await fns.showAgentView("editor", null);
	const idB = screen().draftId as string;
	fns.queueNewAgentFiles([new File(["ccc"], "B-only.txt")]);
	// A's first answer: A's due state goes out next with both files; then B's after its own quiet period, under B's id.
	puts[0]!.resolve();
	await draftAutosave.idle;
	expect(sentPuts()).toEqual([[idA, [{ name: "first.txt", size: 5 }]], [idA, [{ name: "first.txt", size: 5 }, { name: "second.txt", size: 6 }]]]);
	puts[1]!.resolve();
	await draftAutosave.idle;
	fire();
	expect(sentPuts()).toEqual([[idA, [{ name: "first.txt", size: 5 }]], [idA, [{ name: "first.txt", size: 5 }, { name: "second.txt", size: 6 }]], [idB, [{ name: "B-only.txt", size: 3 }]]]);
	puts[2]!.resolve();
	await draftAutosave.idle;
	expect(draftAutosave.pending).toBe(false);
	// Reopening A from what the gateway last persisted lists both files to pick again.
	const persisted = puts.filter((request) => request.id === idA).at(-1)!;
	await fns.showAgentView("editor", null, { id: idA, source: "---\nname: Draft A\n---\n", files: persisted.files });
	expect([screen().draftId, screen().draftFiles, screen().pendingUploads]).toEqual([idA, [{ name: "first.txt", size: 5 }, { name: "second.txt", size: 6 }], []]);
});

test("agent-ux todo 18 fix 3 (gate review T18-B4): reopening the same draft while its saves are still out waits for that draft's lane to land before the GET, so the reopened editor starts from the latest persisted file list and a later edit never saves an older list over it - whether the second pick's quiet period was still running, had ended behind the first PUT, or was flushed by closing", async () => {
	for (const branch of ["pending", "expired", "flushed"] as const) {
		const app = read("web/app.js");
		// A persisted-store transport: a PUT lands only when the test delivers it; a GET answers what has landed by then.
		const store = new Map<string, { source: string; files: { name: string; size: number }[] }>();
		const idA = "aaaaaaaaaaaa";
		store.set(idA, { source: "---\nname: Draft A\n---\n", files: [{ name: "first.txt", size: 5 }] });
		const puts: { files: { name: string; size: number }[]; deliver: () => void }[] = [];
		const gets: { name: string; size: number }[][] = [];
		let nextPut = Promise.withResolvers<void>();
		const agentApi = (request: { method: string; path: string; body?: string }) => {
			if (request.method === "GET" && request.path === agents.DEFAULTS_PATH) return Promise.resolve({ registry: REGISTRY, fields: {}, source: "" });
			if (request.method === "GET" && request.path === `${agents.DRAFTS_PATH}/${idA}`) { const row = store.get(idA)!; gets.push(row.files); return Promise.resolve({ id: idA, kind: "new", source: row.source, files: row.files, updatedAt: "" }); }
			if (request.method === "PUT" && request.path === `${agents.DRAFTS_PATH}/${idA}`) {
				const body = JSON.parse(request.body ?? "{}") as { source: string; files: { name: string; size: number }[] };
				return new Promise<void>((resolve) => { puts.push({ files: body.files, deliver: () => { store.set(idA, { source: body.source, files: body.files }); resolve(); } }); nextPut.resolve(); nextPut = Promise.withResolvers<void>(); });
			}
			throw new Error(`unexpected ${request.method} ${request.path}`);
		};
		const timers = new Map<number, () => void>();
		let handles = 0;
		const fire = () => { for (const [handle, fn] of [...timers]) { timers.delete(handle); fn(); } };
		let controller: ReturnType<typeof agents.createDraftSaver> | null = null;
		const draftAutosave = { touch: (state: unknown) => controller!.touch(state as { draftId: string }), flush: () => controller!.flush(), settle: (id: string) => controller!.settle(id), get pending() { return controller!.pending; }, get idle() { return controller!.idle; } };
		type Screen = { draftId: string | null; draftFiles: { name: string; size: number }[]; pendingUploads: unknown[]; kind: string };
		const view = { open: true, view: "editor", editor: null as unknown, files: [], returnFocus: null, load: 0, skills: { status: "idle", commands: null }, drafts: [], preview: { status: "loading", fields: null, seq: 0, pending: false }, uploads: new Map(), uploading: new Set(), lastDaily: null, fileTrash: [], fileConfirm: null, fileTrashOpen: false };
		const screen = () => view.editor as Screen;
		const els = { el: { hidden: false }, body: { replaceChildren: () => {} }, toggle: { setAttribute: () => {}, focus: () => {} }, manage: { setAttribute: () => {} }, nav: {}, title: { focus: () => {} } };
		const fns = appFunctions<{ openDraft: (id: string) => Promise<void>; saveDraft: (state: unknown) => Promise<void>; closeAgents: () => void; commitEditor: (state: unknown) => void; queueNewAgentFiles: (files: File[]) => void }>(
			app, ["openDraft", "saveDraft", "setDraftStatus", "closeAgents", "showAgentView", "commitEditor", "queueNewAgentFiles", "resetPreview"], {
				agentView: view, agentApi, agentEls: els, t, HTMLElement: class {}, document: { body: {}, contains: () => false, getElementById: () => null }, uiLocale: () => "ko",
				draftRequest: agents.draftRequest, draftLoadRequest: agents.draftLoadRequest, draftFileList: agents.draftFileList, composeSource: agents.composeSource, DRAFT_REOPEN_WAIT_MS: agents.DRAFT_REOPEN_WAIT_MS, queuedUploadRows: agents.queuedUploadRows, editorState: agents.editorState, newDraftId: agents.newDraftId, DEFAULTS_PATH: agents.DEFAULTS_PATH,
				renderAgentEditor: () => {}, redrawUploadRows: () => {}, showAgentStatus: () => {}, draftAutosave, capabilityPreview: { discard: () => {}, touch: () => {}, flush: () => {} },
			});
		controller = agents.createDraftSaver(fns.saveDraft, { delayMs: 1500, setTimer: (fn) => { handles += 1; timers.set(handles, fn); return handles; }, clearTimer: (handle) => { timers.delete(handle as number); } });
		const files = () => puts.map((request) => request.files.map((file) => file.name).join("+"));
		// The draft is opened the real way, first.txt picked and saved (held); the role text is edited and second.txt picked.
		await fns.openDraft(idA);
		expect([screen().draftId, screen().draftFiles.map((file) => file.name)]).toEqual([idA, ["first.txt"]]);
		fns.queueNewAgentFiles([new File(["aaaaa"], "first.txt")]);
		fire();
		expect(files()).toEqual(["first.txt"]);
		fns.commitEditor(agents.setBody(view.editor as ReturnType<typeof agents.editorState>, "role\n"));
		fns.queueNewAgentFiles([new File(["bbbbbb"], "second.txt")]);
		if (branch === "expired") fire();
		if (branch === "flushed") expect(draftAutosave.flush()).toBe(true);
		// The dialog closes and the same draft is reopened while the first PUT is still out: the reopen waits, no GET goes before the lane landed.
		fns.closeAgents();
		view.open = true;
		const getsBefore = gets.length;
		const reopening = fns.openDraft(idA);
		await Promise.resolve();
		expect([branch, gets.length]).toEqual([branch, getsBefore]);
		const second = nextPut.promise;
		puts[0]!.deliver();
		await second;
		expect(files()).toEqual(["first.txt", "first.txt+second.txt"]);
		expect([branch, gets.length]).toEqual([branch, getsBefore]);
		puts[1]!.deliver();
		await reopening;
		// The reopened editor starts from the latest persisted list, and an unrelated edit afterwards saves that list, not the older one.
		expect([branch, gets.length, screen().draftId, screen().draftFiles.map((file) => file.name), screen().pendingUploads]).toEqual([branch, getsBefore + 1, idA, ["first.txt", "second.txt"], []]);
		fns.commitEditor(agents.setBody(view.editor as ReturnType<typeof agents.editorState>, "NEW EDIT\n"));
		fire();
		expect(files()).toEqual(["first.txt", "first.txt+second.txt", "first.txt+second.txt"]);
		puts[2]!.deliver();
		await draftAutosave.idle;
		expect([branch, draftAutosave.pending, timers.size, store.get(idA)!.files.map((file) => file.name), store.get(idA)!.source]).toEqual([branch, false, 0, ["first.txt", "second.txt"], expect.stringContaining("NEW EDIT")]);
	}
});

test("agent-ux todo 18 fix 4 (gate review T18-B5, T18-B6): a reopen still waiting for the draft's saves does nothing once the user moved on, and a save that never answers bounds the wait - a visible waiting line, then the draft opens from the newest local state with a note and the autosave goes on behind it", async () => {
	for (const scenario of ["moved-on", "timeout"] as const) {
		const app = read("web/app.js");
		const idA = "aaaaaaaaaaaa";
		const store = { source: "---\nname: Draft A\n---\n", files: [{ name: "first.txt", size: 5 }] };
		const detailC = { id: "c", name: "C", registry: REGISTRY, source: "---\nname: C\ndescription: c\n---\n", fields: { name: "C", description: "c" }, origins: {} };
		const puts: { files: { name: string; size: number }[]; deliver: () => void }[] = [];
		let gets = 0;
		const agentApi = (request: { method: string; path: string; body?: string }) => {
			if (request.method === "GET" && request.path === agents.DEFAULTS_PATH) return Promise.resolve({ registry: REGISTRY, fields: {}, source: "" });
			if (request.method === "GET" && request.path === `${agents.DRAFTS_PATH}/${idA}`) { gets += 1; return Promise.resolve({ id: idA, kind: "new", source: store.source, files: store.files, updatedAt: "" }); }
			if (request.method === "PUT" && request.path === `${agents.DRAFTS_PATH}/${idA}`) { const body = JSON.parse(request.body ?? "{}") as { source: string; files: { name: string; size: number }[] }; return new Promise<void>((resolve) => { puts.push({ files: body.files, deliver: () => { store.source = body.source; store.files = body.files; resolve(); } }); }); }
			if (request.method === "GET" && request.path === `${agents.AGENTS_PATH}/c`) return Promise.resolve(detailC);
			if (request.method === "GET" && (request.path === agents.filesPath("c") || request.path === agents.fileTrashPath("c"))) return Promise.resolve([]);
			throw new Error(`unexpected ${request.method} ${request.path}`);
		};
		const timers = new Map<number, () => void>();
		let handles = 0;
		const fire = () => { for (const [handle, fn] of [...timers]) { timers.delete(handle); fn(); } };
		const appTimers = new Map<number, { fn: () => void; ms: number }>();
		let appHandles = 0;
		let controller: ReturnType<typeof agents.createDraftSaver> | null = null;
		const draftAutosave = { touch: (state: unknown) => controller!.touch(state as { draftId: string }), flush: () => controller!.flush(), settle: (id: string) => controller!.settle(id), latest: (id: string) => controller!.latest(id), get pending() { return controller!.pending; }, get idle() { return controller!.idle; } };
		const status: string[] = [];
		type Screen = { kind: string; id?: string; draftId: string | null; draftFiles: { name: string; size: number }[]; pendingUploads: unknown[]; body: string };
		const view = { open: true, view: "editor", editor: null as unknown, files: [], returnFocus: null, load: 0, skills: { status: "idle", commands: null }, drafts: [], preview: { status: "loading", fields: null, seq: 0, pending: false }, uploads: new Map(), uploading: new Set(), lastDaily: null, fileTrash: [], fileConfirm: null, fileTrashOpen: false };
		const screen = () => view.editor as Screen;
		const els = { el: { hidden: false }, body: { replaceChildren: () => {} }, toggle: { setAttribute: () => {}, focus: () => {} }, manage: { setAttribute: () => {} }, nav: {}, title: { focus: () => {} } };
		const fns = appFunctions<{ openDraft: (id: string) => Promise<void>; saveDraft: (state: unknown) => Promise<void>; closeAgents: () => void; showAgentView: (view: string, target: string | null) => Promise<void>; queueNewAgentFiles: (files: File[]) => void }>(
			app, ["openDraft", "saveDraft", "setDraftStatus", "closeAgents", "showAgentView", "queueNewAgentFiles", "resetPreview"], {
				agentView: view, agentApi, agentEls: els, t, HTMLElement: class {}, document: { body: {}, contains: () => false, getElementById: () => null }, uiLocale: () => "ko",
				setTimeout: (fn: () => void, ms: number) => { appHandles += 1; appTimers.set(appHandles, { fn, ms }); return appHandles; }, clearTimeout: (handle: number) => { appTimers.delete(handle); },
				draftRequest: agents.draftRequest, draftLoadRequest: agents.draftLoadRequest, draftFileList: agents.draftFileList, composeSource: agents.composeSource, queuedUploadRows: agents.queuedUploadRows, editorState: agents.editorState, newDraftId: agents.newDraftId, DEFAULTS_PATH: agents.DEFAULTS_PATH, AGENTS_PATH: agents.AGENTS_PATH, DRAFT_REOPEN_WAIT_MS: agents.DRAFT_REOPEN_WAIT_MS,
				fileRows: agents.fileRows, fileTrashRows: agents.fileTrashRows, filesPath: agents.filesPath, fileTrashPath: agents.fileTrashPath, uploadQueue: () => [],
				renderAgentEditor: () => {}, redrawUploadRows: () => {}, showAgentStatus: (text: string, kind = "") => { status.push(`${kind}:${text}`); }, draftAutosave, capabilityPreview: { discard: () => {}, touch: () => {}, flush: () => {} },
			});
		controller = agents.createDraftSaver(fns.saveDraft, { delayMs: 1500, setTimer: (fn) => { handles += 1; timers.set(handles, fn); return handles; }, clearTimer: (handle) => { timers.delete(handle as number); } });
		// Draft A is open; second.txt is picked and its save goes out, held; the dialog closes and the same draft is reopened: the reopen waits, saying so.
		await fns.openDraft(idA);
		fns.queueNewAgentFiles([new File(["bbbbbb"], "second.txt")]);
		fire();
		expect(puts.map((request) => request.files.map((file) => file.name))).toEqual([["second.txt"]]);
		fns.closeAgents();
		view.open = true;
		const reopening = fns.openDraft(idA);
		await Promise.resolve();
		expect([scenario, gets, status.at(-1)]).toEqual([scenario, 1, `:${t("agents.draft.waiting")}`]);
		if (scenario === "moved-on") {
			// The user opens agent C's editor and types while the reopen is still waiting: when the save lands, the reopen does nothing.
			await fns.showAgentView("editor", "c");
			view.editor = agents.setBody(view.editor as ReturnType<typeof agents.editorState>, "unsaved\n");
			puts[0]!.deliver();
			await reopening;
			expect([screen().kind, screen().id, screen().body, gets, status.some((line) => line.startsWith("warn:"))]).toEqual(["agent", "c", "unsaved\n", 1, false]);
			continue;
		}
		// The save never answers: after the bound the draft opens from the newest state this page holds, with a note; no GET; the autosave goes on behind the stuck request.
		const bound = [...appTimers.values()];
		expect(bound.map((timer) => timer.ms)).toEqual([agents.DRAFT_REOPEN_WAIT_MS]);
		bound[0]!.fn();
		await reopening;
		expect([screen().kind, screen().draftId, screen().draftFiles, screen().pendingUploads, gets, status.at(-1)]).toEqual(["new", idA, [{ name: "second.txt", size: 6 }], [], 1, `warn:${t("agents.draft.unsettled")}`]);
		fns.queueNewAgentFiles([new File(["ccc"], "third.txt")]);
		fire();
		expect(puts.length).toBe(1);
		puts[0]!.deliver();
		await draftAutosave.idle;
		expect(puts.map((request) => request.files.map((file) => file.name))).toEqual([["second.txt"], ["third.txt"]]);
		puts[1]!.deliver();
		await draftAutosave.idle;
		expect([draftAutosave.pending, appTimers.size]).toEqual([false, 0]);
	}
});

test("agent-ux todos 14-17 fix (gate review B1): upload queues are per agent - a file picked in a second editor goes out while the first agent's upload is still in flight, the first queue runs to its end behind the open editor without touching its zone, and a file list that answers after the editor changed never lands in another editor", async () => {
	const app = read("web/app.js");
	const detail = (id: string, name: string) => ({ id, name, registry: REGISTRY, source: `---\nname: ${name}\n---\n`, fields: { name }, origins: {}, convId: `c-${id}` });
	const listed: Record<string, { path: string; type: string; size: number }[]> = { a: [], b: [] };
	// The transport holds every upload until the test answers it; `arrived` is the signal that the next request was sent.
	const requests: { path: string; name: string; answer: (result: { name: string; size: number }) => void }[] = [];
	let arrived = Promise.withResolvers<string>();
	const uploadWithProgress = (path: string, file: File) => new Promise<{ name: string; size: number }>((resolve) => {
		requests.push({ path, name: file.name, answer: resolve });
		arrived.resolve(`${path} ${file.name}`);
		arrived = Promise.withResolvers<string>();
	});
	const holds = new Map<string, ReturnType<typeof Promise.withResolvers<unknown>>>();
	const calls: string[] = [];
	const view = { open: true, view: "editor", editor: null as unknown, files: [] as { path: string }[], returnFocus: null, load: 0, skills: { status: "idle", commands: null }, drafts: [], preview: { status: "loading", fields: null, seq: 0, pending: false }, uploads: new Map<string, { name: string; status: string }[]>(), uploading: new Set<string>(), lastDaily: null, fileTrash: [], fileConfirm: null, fileTrashOpen: false, pendingUploads: [] };
	const editorId = () => (view.editor as { id?: string } | null)?.id ?? "-";
	const agentApi = async (request: { method: string; path: string }) => {
		calls.push(`${editorId()} ${request.method} ${request.path}`);
		if (holds.has(request.path)) return holds.get(request.path)!.promise;
		if (request.path === agents.DEFAULTS_PATH) return { registry: REGISTRY, source: "" };
		for (const id of ["a", "b"]) {
			if (request.path === `${agents.AGENTS_PATH}/${id}`) return detail(id, id.toUpperCase());
			if (request.path === agents.filesPath(id)) return listed[id];
			if (request.path === agents.fileTrashPath(id)) return [];
		}
		throw new Error(`unexpected ${request.method} ${request.path}`);
	};
	const { uploadAgentSources, showAgentView, uploadQueue } = appFunctions<{ uploadAgentSources: (id: string, files: File[]) => Promise<void>; showAgentView: (view: string, target: string) => Promise<void>; uploadQueue: (id: string) => { name: string; status: string }[] }>(
		app, ["uploadAgentSources", "retryAgentUpload", "setAgentUpload", "runAgentUploads", "uploadQueue", "setUploadQueue", "showAgentView", "resetPreview"], {
			// The capability preview (todo 12) is not under test here: its controller is a stub and its reset runs over the view.
			capabilityPreview: { discard: () => {}, touch: () => {}, flush: () => {} },
			agentView: view, agentApi, uploadWithProgress, t, uploadRows: agents.uploadRows, nextUpload: agents.nextUpload, advanceUpload: agents.advanceUpload, retryUpload: agents.retryUpload, uploadedLine: agents.uploadedLine,
			sourceUploadPath: agents.sourceUploadPath, filesPath: agents.filesPath, fileTrashPath: agents.fileTrashPath, fileRows: agents.fileRows, fileTrashRows: agents.fileTrashRows, editorState: agents.editorState, AGENTS_PATH: agents.AGENTS_PATH, DEFAULTS_PATH: agents.DEFAULTS_PATH,
			redrawUploadRows: (_zone: string, rows: { name: string; status: string }[]) => { calls.push(`${editorId()} rows ${rows.map((row) => `${row.name}=${row.status}`).join(",")}`); },
			showAgentStatus: (text: string, kind: string) => { calls.push(`${editorId()} status:${kind} ${text}`); }, renderAgentEditor: () => { calls.push(`${editorId()} render ${view.files.map((row) => row.path).join(",")}`); },
			draftAutosave: { flush: () => {} }, agentEls: { nav: {}, body: { replaceChildren: () => {} } },
		});
	const rows = (id: string) => uploadQueue(id).map((row) => `${row.name}=${row.status}`).join(",");
	// A's editor: two files picked, the first request goes out and is held.
	await showAgentView("editor", "a");
	let next = arrived.promise;
	const runA = uploadAgentSources("a", [new File(["aa"], "a.txt"), new File(["aaa"], "a2.txt")]);
	expect(await next).toBe("/api/agents/a/source a.txt");
	expect(rows("a")).toBe("a.txt=uploading,a2.txt=waiting");
	// B's editor opens the way the real transition does; A's queue is untouched and B's is empty.
	await showAgentView("editor", "b");
	expect(editorId()).toBe("b");
	expect(rows("a")).toBe("a.txt=uploading,a2.txt=waiting");
	expect(rows("b")).toBe("");
	// A file picked for B goes out at once, while A's request is still open: its own runner, not A's.
	next = arrived.promise;
	const runB = uploadAgentSources("b", [new File(["bb"], "b.txt")]);
	expect(await next).toBe("/api/agents/b/source b.txt");
	expect(rows("b")).toBe("b.txt=uploading");
	// A's first answer: A's runner goes on with its second file although B's editor is open, and B's zone is never redrawn with A's rows.
	next = arrived.promise;
	requests[0]!.answer({ name: "a.txt", size: 2 });
	expect(await next).toBe("/api/agents/a/source a2.txt");
	expect(rows("a")).toBe("a.txt=done,a2.txt=uploading");
	expect(calls.filter((call) => call.startsWith("b rows "))).toEqual(["b rows b.txt=waiting", "b rows b.txt=uploading"]);
	// B's answer: B's run ends in the open editor - its list is read again, the status says what was uploaded, the editor is drawn.
	listed.b = [{ path: "source/b.txt", type: "file", size: 2 }];
	requests[1]!.answer({ name: "b.txt", size: 2 });
	await runB;
	expect(rows("b")).toBe("b.txt=done");
	expect(view.files.map((row) => row.path)).toEqual(["source/b.txt"]);
	expect(calls.slice(-2)).toEqual([`b status:ok ${agents.uploadedLine([{ name: "b.txt", savedName: "b.txt", size: 2 }])}`, "b render source/b.txt"]);
	// A's last answer: A's run ends behind B's editor - no list request, no status, no drawing for A; B's list stays.
	const before = calls.length;
	listed.a = [{ path: "source/a.txt", type: "file", size: 2 }, { path: "source/a2.txt", type: "file", size: 3 }];
	requests[2]!.answer({ name: "a2.txt", size: 3 });
	await runA;
	expect(rows("a")).toBe("a.txt=done,a2.txt=done");
	expect(calls.slice(before)).toEqual([]);
	expect(view.files.map((row) => row.path)).toEqual(["source/b.txt"]);
	expect(requests.map((request) => `${request.path} ${request.name}`)).toEqual(["/api/agents/a/source a.txt", "/api/agents/b/source b.txt", "/api/agents/a/source a2.txt"]);
	// Back in A's editor the done rows are gone (its files are in the list); a new upload whose list answer arrives after the editor changed again does not land in B.
	await showAgentView("editor", "a");
	expect(rows("a")).toBe("");
	expect(view.files.map((row) => row.path)).toEqual(["source/a.txt", "source/a2.txt"]);
	const late = Promise.withResolvers<unknown>();
	holds.set(agents.filesPath("a"), late);
	next = arrived.promise;
	const runA2 = uploadAgentSources("a", [new File(["x"], "a3.txt")]);
	expect(await next).toBe("/api/agents/a/source a3.txt");
	requests[3]!.answer({ name: "a3.txt", size: 1 });
	await Promise.resolve();
	await showAgentView("editor", "b");
	const drawn = calls.length;
	late.resolve([...listed.a, { path: "source/a3.txt", type: "file", size: 1 }]);
	await runA2;
	expect(editorId()).toBe("b");
	expect(view.files.map((row) => row.path)).toEqual(["source/b.txt"]);
	expect(calls.slice(drawn)).toEqual([]);
	expect(rows("a")).toBe("a3.txt=done");
});

test("the gateway's command list for an agent conversation drops skills outside the allowlist and keeps the rest", () => {
	const hub = read("src/hub.ts");
	expect(hub).toContain("const visible = conv.agentId ? allowedAgentCommands(commands, await this.appliedSkills(conv.id, sessionId)) : commands;");
	expect(hub).toContain("report.items.filter((entry) => entry.state === \"ready\" || entry.state === \"missing_resource\")");
	const commands = [{ name: "skill:ulw-research", source: "skill" }, { name: "skill:browser", source: "skill" }, { name: "compact", source: "extension" }];
	expect(allowedAgentCommands(commands, new Set(["ulw-research"])).map((c) => c.name)).toEqual(["skill:ulw-research", "compact"]);
	expect(allowedAgentCommands(commands, new Set()).map((c) => c.name)).toEqual(["compact"]);
});

test("the page has the main row above the agent group, the header controls and the 에이전트 dialog", () => {
	const html = read("web/index.html");
	expect(html.indexOf('id="agent-group"')).toBeGreaterThan(0);
	expect(html).toContain('id="agent-list"');
	expect(html).not.toContain('id="new-agent"');
	expect(html).not.toContain("+ 에이전트</button>");
	expect(html).not.toContain('data-i18n="side.newAgent"');
	expect(mainStrings.ko["side.newAgent"]).toBe("+ 에이전트");
	expect(html).toContain('id="agent-head"');
	expect(html).toContain('id="agent-stale"');
	expect(html).not.toContain('id="agent-edit"');
	expect(html).toContain('id="agent-manage"');
	expect(html).toContain('id="toggle-agents"');
	expect(html).toContain('<aside class="layer agents" id="agents" role="dialog" aria-labelledby="agents-title" hidden>');
	for (const id of ["agents-nav-list", "agents-nav-defaults", "agents-nav-trash", "agents-close", "agents-status", "agents-body"]) expect(html).toContain(`id="${id}"`);
	expect(html).toContain('id="rotate-session"');
	// Improvement 262: the sidebar is the main row above the agent group; no "+" makes a general conversation.
	expect(html).not.toContain('id="new-conv"');
	expect(html.indexOf('id="conv-list"')).toBeGreaterThan(-1);
	expect(html.indexOf('id="conv-list"')).toBeLessThan(html.indexOf('id="agent-group"'));
});

test("app.js draws the screens from web/agents.js: sidebar group, header status and new-session button, dialog, events and the per-conversation slash list", () => {
	const app = read("web/app.js");
	expect(app).toContain('from "./agents.js"');
	expect(app).toContain("for (const c of mainConversations(state.conversations))");
	expect(app).not.toContain('type: "conversation.create"');
	expect(app).toContain("const id = shownConversation(state.conversations, requested);");
	expect(app).toContain("if (shownConversation(state.conversations, e.data.id) === e.data.id) selectConversation(e.data.id);");
	expect(app).toContain("renderAgentGroup();\n\tfor (const c of mainConversations");
	expect(app).toContain("renderAgentHeader();\n\trenderConversations();");
	expect(app).toContain('case "agent.updated":\n\t\t\treceiveAgentUpdate(e.data);');
	expect(app).toContain('case "agent.applied":\n\t\t\treceiveAgentApplied(e.conv, e.data);');
	expect(appFunction(app, "receiveAgentApplied")).toContain("writeAgents(applyAgentApplied(agentState.list, conv, data));");
	// Bug 283 (agent-ux todo 20): the header status has no click handler; the new-session button rotates after its own question.
	expect(app).not.toContain("agentEls.stale.onclick");
	expect(app).toContain('$("rotate-session").onclick = rotateCurrentSession;');
	expect(app).toContain("confirm.disabled = !deleteEnabled(deleteInput.value, editor.name);");
	expect(app).toContain("resetSlashCommands();\n\t}\n\tstate.current = id;");
	expect(app).toContain("if (conv !== state.current) return;\n\t\t\tslash.omo = list;");
	expect(app).toContain("if (result.removedConv && result.removedConv === state.current) selectConversation(\"main\");");
	expect(app).toContain("else if (result.restoredConv) selectConversation(result.restoredConv);");
	// agent-ux todo 14: uploads go through XMLHttpRequest (progress), one file at a time, through the same source/ path.
	expect(app).toContain("uploadWithProgress(sourceUploadPath(id), row.file,");
	expect(app).toContain("void loadAgents();\n\t\t\tbookmark.receive(e.data.bookmark ?? e.data.bookmarkNotice ?? null);\n\t\t\tselectConversation(");
	expect(app).toContain('editorState({ registry: defaults.registry, source: draft?.source, draftId: draft?.id ?? newDraftId(), defaultsFields: defaults.fields }, "new")');
	expect(app).toContain("const result = widgetValue(row, raw);");
	const css = read("web/style.css");
	for (const selector of [".agent-group {", ".agent-run {", ".agent-stale {", ".pe-row {", ".pe-origin {", ".inbox-dismiss {", ".pe-files {"]) expect(css).toContain(selector);
	// The running mark of an agent's row shows only while its conversation runs.
	expect([cssDeclared(css, ".agent-run", "display"), cssDeclared(css, ".agent-list li.running .agent-run", "display")]).toEqual(["none", "block"]);
	expect(cssDeclared(css, ".pe-row", "grid-template-columns", PHONE)).toBe("1fr");
	expect(css).toContain(".agents-body .text-btn, .pe-clear { min-height: 44px; }");
});

test("style.css lays the header of an agent conversation out in a row with a name that is cut, not pushed, and gives the agents dialog a width of its own", () => {
	const css = read("web/style.css");
	expect(cssDeclared(css, ".agent-head", "display")).toBe("flex");
	const name = (property: string, at = "") => cssDeclared(css, ".agent-head-name", property, at);
	expect([name("overflow"), name("text-overflow"), name("white-space")]).toEqual(["hidden", "ellipsis", "nowrap"]);
	expect(Number.parseFloat(name("max-width", PHONE))).toBeLessThan(Number.parseFloat(name("max-width")));
	const width = (selector: string) => Number(/, (\d+)px\)$/.exec(cssDeclared(css, selector, "width"))?.[1]);
	expect(width(".agents-card")).toBeGreaterThan(width(".settings-card"));
	expect(cssDeclared(css, ".pe-row", "grid-template-columns", PHONE)).toBe("1fr");
	// "Apply now" stands out from the buttons around it.
	expect(css).toContain(":is(#rotate-session, #agents-apply-now).attention { color: var(--warn-ink); background: var(--warn-wash);");
});

class HeaderNode {
	hidden = false;
	textContent = "";
	title = "";
	readonly classes = new Set<string>();
	readonly attrs = new Map<string, string>();
	readonly classList = {
		toggle: (name: string, force: boolean): boolean => {
			if (force) this.classes.add(name);
			else this.classes.delete(name);
			return force;
		},
	};
	setAttribute(name: string, value: string): void { this.attrs.set(name, value); }
	getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
}

test("agent-ux todo 20 (bug 283): the header's definition notice is a status text with a visible explanation, and the new-session button carries the action while the definition changed", () => {
	const html = read("web/index.html");
	const app = read("web/app.js");
	const css = read("web/style.css");
	registerStrings(mainStrings);
	// The notice is a status text, not a button: the warning icon, the state line and an explanation visible without a mouse (a short form on phones).
	expect(html).toContain('<span class="agent-stale-status" id="agent-stale" role="status" hidden>');
	expect(html).not.toContain('<button type="button" class="agent-stale"');
	expect(html).toContain('<span class="agent-stale-icon" aria-hidden="true">⚠</span><span class="agent-stale-text" id="agent-stale-text" data-i18n="agent.stale.changed">');
	expect(html).toContain('<span class="agent-stale-hint" data-i18n="agent.stale.hint">');
	expect(html).toContain('<span class="agent-stale-hint short" data-i18n="agent.stale.hint.short">');
	expect(html).toContain('<button type="button" class="head-btn" id="rotate-session" data-tip-keep data-i18n="head.newSession" data-i18n-tip="head.newSession.tip">');
	// The view model: stale -> the state text and the highlighted button with its own question; an unknown applied state names itself; false and main -> the normal button.
	const conv = { id: "c1", title: "면접관", threadId: null, createdAt: "2026-10-30T00:00:00.000Z", agentId: "abcdef01" };
	const agent = { id: "abcdef01", name: "면접관", description: "모의 면접", icon: null, convId: "c1", definitionSha: "sha-1", stale: false };
	const normal: agents.StaleNotice = { shown: false, textKey: null, attention: false, labelKey: "head.newSession", confirmKey: "head.newSession.confirm" };
	const apply: agents.StaleNotice = { shown: true, textKey: "agent.stale.changed", attention: true, labelKey: "head.newSession.apply", confirmKey: "head.newSession.confirm.apply" };
	expect(agents.staleNotice(agents.headerView(conv, [{ ...agent, stale: true }]))).toEqual(apply);
	expect(agents.staleNotice(agents.headerView(conv, [{ ...agent, stale: true, staleReason: "unknown" }]))).toEqual({ ...apply, textKey: "agent.stale.unknown" });
	expect(agents.staleNotice(agents.headerView(conv, [agent]))).toEqual(normal);
	expect(agents.staleNotice(agents.headerView({ ...conv, id: "main", agentId: null }, [{ ...agent, stale: true }]))).toEqual(normal);
	expect(agents.headerView(conv, [{ ...agent, stale: true, staleReason: "unknown" }]).staleReason).toBe("unknown");
	expect(agents.headerView(conv, [{ ...agent, stale: false, staleReason: "unknown" }]).staleReason).toBeNull();
	// The texts (Korean; English has the same keys) and the removed unused label.
	expect([t("agent.stale.changed"), t("agent.stale.unknown"), t("agent.stale.hint"), t("agent.stale.hint.short")])
		.toEqual(["정의가 바뀌었습니다", "정의 적용 여부를 확인할 수 없습니다", "새 세션 버튼을 누르면 바뀐 정의가 적용됩니다", "새 세션 버튼으로 적용됩니다"]);
	expect([t("head.newSession"), t("head.newSession.apply"), t("head.newSession.confirm.apply")])
		.toEqual(["새 세션", "새 세션으로 적용", "새 세션을 열어 바뀐 정의를 적용할까요? 화면 기록은 남습니다."]);
	for (const key of ["agent.stale.changed", "agent.stale.unknown", "agent.stale.hint", "agent.stale.hint.short", "head.newSession.apply", "head.newSession.confirm.apply"]) expect(mainStrings.en[key]).toBeTruthy();
	expect(mainStrings.ko["agent.staleBadge"]).toBeUndefined();
	expect(agentStrings.ko["agents.stale.label"]).toBeUndefined();
	expect("STALE_LABEL" in agents).toBe(false);
	// renderAgentHeader draws it over the real elements' interface: the status, its text, and the button's class, label and aria-label.
	const agentEls = { head: new HeaderNode(), headIcon: new HeaderNode(), headName: new HeaderNode(), stale: new HeaderNode(), staleText: new HeaderNode(), rotate: new HeaderNode() };
	const agentState = { list: [] as unknown[], loaded: true };
	let current: unknown = conv;
	const fns = appFunctions<{ renderAgentHeader(): void }>(app, ["renderAgentHeader"], {
		headerView: agents.headerView, staleNotice: agents.staleNotice, t, STALE_TITLE: agents.STALE_TITLE, currentConversation: () => current, agentState, agentEls,
	});
	const painted = () => [agentEls.head.hidden, agentEls.stale.hidden, agentEls.staleText.textContent, agentEls.rotate.classes.has("attention"), agentEls.rotate.textContent, agentEls.rotate.getAttribute("aria-label")];
	agentState.list = [{ ...agent, stale: true }];
	fns.renderAgentHeader();
	expect(painted()).toEqual([false, false, "정의가 바뀌었습니다", true, "새 세션으로 적용", "새 세션으로 적용"]);
	expect([agentEls.headName.textContent, agentEls.headIcon.textContent, agentEls.stale.title]).toEqual(["면접관", "면", agents.STALE_TITLE]);
	agentState.list = [{ ...agent, stale: true, staleReason: "unknown" }];
	fns.renderAgentHeader();
	expect(painted()).toEqual([false, false, "정의 적용 여부를 확인할 수 없습니다", true, "새 세션으로 적용", "새 세션으로 적용"]);
	agentState.list = [agent];
	fns.renderAgentHeader();
	expect(painted()).toEqual([false, true, "정의 적용 여부를 확인할 수 없습니다", false, "새 세션", "새 세션"]);
	agentState.list = [{ ...agent, stale: true }];
	current = { ...conv, id: "main", agentId: null };
	fns.renderAgentHeader();
	expect(painted()).toEqual([true, true, "정의 적용 여부를 확인할 수 없습니다", false, "새 세션", "새 세션"]);
	// The stylesheet: the highlighted button (warning edge, fill and text, the turning arrow) and the explanation's phone form.
	const highlighted = (property: string) => cssDeclared(css, ":is(#rotate-session, #agents-apply-now).attention", property);
	expect([highlighted("box-shadow"), highlighted("background"), highlighted("color")]).toEqual(["inset 0 0 0 1px var(--warn-line)", "var(--warn-wash)", "var(--warn-ink)"]);
	expect(cssDeclared(css, "#rotate-session::before", "mask")).toStartWith("var(--i-rotate-ccw)");
	expect(css).toContain(".agent-stale-status { display: flex; flex-direction: column;");
	expect(css).toContain(".agent-stale-hint.short { display: none; }");
	expect(css).toMatch(/@media \(max-width: 640px\) \{[\s\S]*\n\t\.agent-stale-status \{ flex-direction: row;[^\n]*\n\t\.agent-stale-hint \{ display: none; \}\n\t\.agent-stale-hint\.short \{ display: inline; \}\n/);
	// The list rows of the agents dialog keep their small pill (.agent-stale); nothing with that class is a control any more.
	expect(css).not.toContain(".agent-stale:hover");
	expect(css).not.toContain(".agent-stale:focus-visible");
});

test("agent-ux todo 21: 지금 적용 is offered only after a save that changed the definition of a stale agent, succeeds only on the saved sha after the rotation, names each failure, and the header button opens at once only for a stale agent conversation", async () => {
	registerStrings(mainStrings);
	const saved = { id: "abcdef01", convId: "c1", definitionSha: "sha-2", stale: true };
	const target = { agentId: "abcdef01", convId: "c1", sha: "sha-2" };
	// The button: a changed save of a stale agent only; an unchanged save, a changed save without a lagging session, or an answer without ids offers nothing.
	expect(agents.applyNowTarget({ changed: true, stale: true }, saved)).toEqual(target);
	expect(agents.applyNowTarget({ changed: false, stale: true }, saved)).toBeNull();
	expect(agents.applyNowTarget({ changed: true, stale: false }, { ...saved, stale: false })).toBeNull();
	expect(agents.applyNowTarget({ changed: true, stale: true }, { ...saved, convId: null })).toBeNull();
	expect(agents.applyNowTarget({ changed: true, stale: true }, { ...saved, definitionSha: null })).toBeNull();
	// It stays only while that agent is stale.
	const agent = { id: "abcdef01", name: "면접관", convId: "c1", definitionSha: "sha-2", stale: true };
	expect(agents.applyNowShown(target, [agent])).toBe(true);
	expect(agents.applyNowShown(target, [{ ...agent, stale: false }])).toBe(false);
	expect(agents.applyNowShown(target, [{ ...agent, id: "other" }])).toBe(false);
	expect(agents.applyNowShown(null, [agent])).toBe(false);
	// The outcome: success only for the agent.applied after session.rotated whose sha is the saved one.
	const outcome = (events: { type: string; conv: string; data?: unknown }[]) => {
		const follow = agents.applyWatch(target);
		for (const event of events) {
			const result = follow(event);
			if (result) return result;
		}
		return null;
	};
	const rotated = { type: "session.rotated", conv: "c1", data: { reason: "manual" } };
	expect(outcome([rotated, { type: "agent.applied", conv: "c1", data: { sha: "sha-2" } }])).toBe("applied");
	expect(outcome([{ type: "agent.applied", conv: "c1", data: { sha: "sha-2" } }])).toBeNull();
	expect(outcome([{ ...rotated, conv: "c2" }, { type: "agent.applied", conv: "c1", data: { sha: "sha-2" } }])).toBeNull();
	expect(outcome([rotated, { type: "agent.applied", conv: "c2", data: { sha: "sha-2" } }])).toBeNull();
	expect(outcome([rotated, { type: "agent.applied", conv: "c1", data: { sha: "sha-3" } }])).toBe("mismatch");
	expect(outcome([rotated, { type: "agent.applied", conv: "c1", data: { sha: null, mixed: true } }])).toBe("mismatch");
	expect(outcome([rotated, { type: "error", conv: "c1", data: { message: "agent_open_failed" } }])).toBe("open_failed");
	expect(outcome([{ type: "error", conv: "c1", data: { message: "진행 중이거나 확인되지 않은 작업이 있어 같은 세션을 유지합니다.", code: "turn_running" } }])).toBe("turn_running");
	expect(outcome([{ type: "error", conv: "c2", data: { message: "agent_open_failed" } }, { type: "error", conv: "c1", data: { message: "boom" } }])).toBeNull();
	// The status lines (Korean; English has the same keys).
	expect(["applied", "mismatch", "open_failed", "turn_running", "unconfirmed"].map((result) => agents.applyLine(result))).toEqual([
		"새 세션에 적용했습니다", "새 세션을 열었지만 저장한 정의와 다릅니다. 다시 저장한 뒤 적용하세요.", "새 세션을 열지 못했습니다. 다음 메시지를 보낼 때 바뀐 정의로 열립니다.",
		"답하는 중이라 지금 적용하지 못했습니다. 답이 끝난 뒤 다시 누르세요.", "적용을 확인하지 못했습니다",
	]);
	expect(agents.APPLY_WAIT_MS).toBe(30_000);
	for (const key of ["agents.apply.now", "agents.apply.done", "agents.apply.mismatch", "agents.apply.openFailed", "agents.apply.turnRunning", "agents.apply.unconfirmed"]) {
		expect(typeof agentStrings.en[key]).toBe("string");
		expect(typeof agentStrings.ko[key]).toBe("string");
	}
	expect(agentStrings.ko["agents.apply.now"]).toBe("지금 적용");
	expect(agentStrings.en["agents.apply.now"]).toBe("Apply now");
	// The header request: open:true only for an agent conversation whose definition changed; main and a current agent keep today's rotation.
	const conv = { id: "c1", title: "면접관", threadId: null, createdAt: "2026-10-30T00:00:00.000Z", agentId: "abcdef01" };
	const main = { ...conv, id: "main", agentId: null };
	expect(agents.rotateRequest("c1", agents.headerView(conv, [agent]))).toEqual({ type: "conversation.rotate", conv: "c1", open: true });
	expect(agents.rotateRequest("c1", agents.headerView(conv, [{ ...agent, stale: false }]))).toEqual({ type: "conversation.rotate", conv: "c1" });
	expect(agents.rotateRequest("main", agents.headerView(main, [agent]))).toEqual({ type: "conversation.rotate", conv: "main" });

	// app.js over the real functions: the button, the question, the subscription before the request, each line, and the header button.
	const app = read("web/app.js");
	const html = read("web/index.html");
	expect(html).toContain('<button type="button" class="text-btn attention agents-apply-now" id="agents-apply-now" data-i18n="agents.apply.now" hidden>Apply now</button>');
	expect(app).toContain("for (const wait of applyWaits) wait(e);\n\tif (reconcileAgents(e, agentState.list)) void loadAgents();\n\tif (e.seq && e.conv === state.current");
	expect(appFunction(app, "receiveAgentApplied")).toContain("renderAgentHeader();\n\trenderAgentGroup();\n\trenderApplyNow();");
	const saveFn = appFunction(app, "saveAgentEditor");
	expect(saveFn).toContain('showAgentStatus(t(!outcome.changed ? "agents.saved.unchanged" : outcome.stale ? "agents.saved" : "agents.saved.next"), "ok", applyNowTarget(outcome, body));');
	const sent: Record<string, unknown>[] = [];
	const asked: string[] = [];
	let answer = true;
	const timers: (() => void)[] = [];
	const applyWaits = new Set<(event: unknown) => void>();
	let reply: (message: Record<string, unknown>) => void = () => {};
	const button = { hidden: true, disabled: false, onclick: null };
	const status = { textContent: "", className: "" };
	const agentView = { applyNow: null as unknown };
	const agentState = { list: [agent] as unknown[] };
	const state = { current: "c1" };
	let reloads = 0;
	let current: unknown = conv;
	const fns = appFunctions<{ showAgentStatus(text: string, kind?: string, apply?: unknown): void; renderApplyNow(): void; applyAgentNow(): Promise<void>; rotateCurrentSession(): void }>(
		app, ["showAgentStatus", "renderApplyNow", "watchApply", "applyAgentNow", "confirmRotation", "rotateCurrentSession", "askForcePreview"], {
			forceView: { asked: null, refused: false, conv: null, preview: null },
			agentEls: { status, applyNow: button }, agentView, agentState, applyWaits, state, t, currentConversation: () => current, loadAgents: () => { reloads += 1; return Promise.resolve(); },
			confirm: (message: string) => { asked.push(message); return answer; },
			send: (message: Record<string, unknown>) => { sent.push(message); reply(message); return true; },
			setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; }, clearTimeout: () => {},
			applyNowShown: agents.applyNowShown, applyWatch: agents.applyWatch, applyLine: agents.applyLine, APPLY_WAIT_MS: agents.APPLY_WAIT_MS,
			headerView: agents.headerView, staleNotice: agents.staleNotice, rotateRequest: agents.rotateRequest,
		});
	const deliver = (event: unknown) => { for (const wait of applyWaits) wait(event); };
	// An unchanged save (null target) shows no button; the changed save of the stale agent does; any later status line hides it.
	fns.showAgentStatus("바뀐 정의가 없습니다.", "ok", null);
	expect(button.hidden).toBe(true);
	fns.showAgentStatus("저장했습니다. 열린 세션은 이전 정의를 씁니다.", "ok", target);
	expect([button.hidden, status.textContent, status.className]).toEqual([false, "저장했습니다. 열린 세션은 이전 정의를 씁니다.", "agents-status ok"]);
	agentState.list = [{ ...agent, stale: false }];
	fns.renderApplyNow();
	expect(button.hidden).toBe(true);
	agentState.list = [agent];
	fns.renderApplyNow();
	expect(button.hidden).toBe(false);
	// 취소 sends nothing.
	answer = false;
	await fns.applyAgentNow();
	expect([asked, sent]).toEqual([["새 세션을 열어 바뀐 정의를 적용할까요? 화면 기록은 남습니다."], []]);
	answer = true;
	// 확인: the events are subscribed before the request goes out, so an answer delivered while send runs is not missed.
	reply = () => { deliver(rotated); deliver({ type: "agent.applied", conv: "c1", data: { sha: "sha-2" } }); };
	await fns.applyAgentNow();
	expect(sent).toEqual([{ type: "conversation.rotate", conv: "c1", open: true }]);
	expect([status.textContent, status.className, button.hidden, applyWaits.size]).toEqual(["새 세션에 적용했습니다", "agents-status ok", true, 0]);
	// Whatever the outcome, the page reads the gateway's agent list once the attempt settles (T21W-B1).
	expect(reloads).toBe(1);
	// Each failure is said in the status line; only turn_running keeps the button to press again.
	const failures: [() => void, string, boolean][] = [
		[() => { deliver(rotated); deliver({ type: "agent.applied", conv: "c1", data: { sha: null, mixed: true } }); }, "새 세션을 열었지만 저장한 정의와 다릅니다. 다시 저장한 뒤 적용하세요.", true],
		[() => { deliver(rotated); deliver({ type: "error", conv: "c1", data: { message: "agent_open_failed" } }); }, "새 세션을 열지 못했습니다. 다음 메시지를 보낼 때 바뀐 정의로 열립니다.", true],
		[() => deliver({ type: "error", conv: "c1", data: { message: "held", code: "turn_running" } }), "답하는 중이라 지금 적용하지 못했습니다. 답이 끝난 뒤 다시 누르세요.", false],
		[() => { deliver(rotated); timers.at(-1)!(); }, "적용을 확인하지 못했습니다", true],
	];
	for (const [answerWith, line, hidden] of failures) {
		fns.showAgentStatus("저장했습니다. 열린 세션은 이전 정의를 씁니다.", "ok", target);
		reply = answerWith;
		await fns.applyAgentNow();
		expect([status.textContent, status.className, button.hidden, button.disabled, applyWaits.size]).toEqual([line, "agents-status error", hidden, false, 0]);
	}
	// The header new-session button: open:true for the stale agent conversation and today's request for a current agent. Main
	// first asks the gateway what holds its session (work 6f7ef2d9; test/unit/force-session-web.test.ts follows the answer).
	sent.length = 0;
	asked.length = 0;
	fns.rotateCurrentSession();
	current = main;
	state.current = "main";
	fns.rotateCurrentSession();
	current = conv;
	state.current = "c1";
	agentState.list = [{ ...agent, stale: false }];
	fns.rotateCurrentSession();
	answer = false;
	fns.rotateCurrentSession();
	expect(sent).toEqual([{ type: "conversation.rotate", conv: "c1", open: true }, { type: "conversation.force.preview", conv: "main" }, { type: "conversation.rotate", conv: "c1" }]);
	expect(asked).toEqual(["새 세션을 열어 바뀐 정의를 적용할까요? 화면 기록은 남습니다.", t("head.newSession.confirm"), t("head.newSession.confirm")]);
});

test("agent-ux todo 21 fix (gate review T21W-B1): after an apply or a header rotation settles the page reloads the gateway's agent list, so after agent_open_failed the header is plain, the next click sends a plain rotate and the failure line stays", async () => {
	registerStrings(mainStrings);
	const app = read("web/app.js");
	const conv = { id: "c1", title: "면접관", threadId: null, createdAt: "2026-10-30T00:00:00.000Z", agentId: "abcdef01" };
	const stale = { id: "abcdef01", name: "면접관", icon: null, convId: "c1", definitionSha: "sha-2", stale: true };
	const target = { agentId: "abcdef01", convId: "c1", sha: "sha-2" };
	// Which events make the page ask the gateway again: an agent conversation's rotation, any agent.applied and a failed open; main's rotation and other events do not.
	const list = [stale];
	expect(agents.reconcileAgents({ type: "session.rotated", conv: "c1", data: {} }, list)).toBe(true);
	expect(agents.reconcileAgents({ type: "agent.applied", conv: "c1", data: { sha: "sha-2" } }, list)).toBe(true);
	expect(agents.reconcileAgents({ type: "error", conv: "c1", data: { message: "agent_open_failed" } }, list)).toBe(true);
	expect(agents.reconcileAgents({ type: "session.rotated", conv: "main", data: {} }, list)).toBe(false);
	expect(agents.reconcileAgents({ type: "error", conv: "c1", data: { message: "held", code: "turn_running" } }, list)).toBe(false);
	expect(agents.reconcileAgents({ type: "notice", conv: "c1", data: { message: "agent_open_failed" } }, list)).toBe(false);
	expect(agents.reconcileAgents(null, list)).toBe(false);
	// app.js: every live event passes the reconciliation after the apply listeners.
	expect(app).toContain("for (const wait of applyWaits) wait(e);\n\tif (reconcileAgents(e, agentState.list)) void loadAgents();");
	// The real functions over a gateway whose GET /api/agents answers are held and released in a chosen order.
	const answers: { resolve: (value: unknown) => void }[] = [];
	let requests = 0;
	let landed = 0;
	const signals: { ready: () => boolean; resolve: () => void }[] = [];
	const notify = () => { for (const signal of signals.filter((s) => s.ready())) { signals.splice(signals.indexOf(signal), 1); signal.resolve(); } };
	// Exact signals, subscribed before the action: the nth list request reached the fake gateway; the nth list answer was drawn.
	const until = (ready: () => boolean) => new Promise<void>((resolve) => { if (ready()) resolve(); else signals.push({ ready, resolve }); });
	const agentApi = (request: { method: string; path: string }) => {
		if (request.method !== "GET" || request.path !== agents.AGENTS_PATH) throw new Error(`unexpected ${request.method} ${request.path}`);
		return new Promise((resolve) => { answers.push({ resolve }); requests += 1; notify(); });
	};
	const agentEls = { head: new HeaderNode(), headIcon: new HeaderNode(), headName: new HeaderNode(), stale: new HeaderNode(), staleText: new HeaderNode(), rotate: new HeaderNode(), status: { textContent: "", className: "" }, applyNow: { hidden: true, disabled: false } };
	const agentState: { list: { convId?: string }[]; loaded: boolean; writes: number } = { list: [stale], loaded: true, writes: 0 };
	const agentView = { open: true, view: "editor", applyNow: null as unknown };
	const applyWaits = new Set<(event: unknown) => void>();
	const sent: Record<string, unknown>[] = [];
	let reply: () => void = () => {};
	const fns = appFunctions<{ loadAgents(): Promise<void>; showAgentStatus(text: string, kind?: string, apply?: unknown): void; applyAgentNow(): Promise<void>; rotateCurrentSession(): void; renderAgentHeader(): void }>(
		app, ["writeAgents", "loadAgents", "renderAgentHeader", "showAgentStatus", "renderApplyNow", "watchApply", "applyAgentNow", "confirmRotation", "rotateCurrentSession"], {
			agentApi, agentEls, agentState, agentView, applyWaits, AGENTS_PATH: agents.AGENTS_PATH, t, STALE_TITLE: agents.STALE_TITLE, state: { current: "c1" }, console,
			currentConversation: () => conv, confirm: () => true, send: (message: Record<string, unknown>) => { sent.push(message); reply(); return true; },
			setTimeout: () => 1, clearTimeout: () => {}, renderAgentGroup: () => { landed += 1; notify(); }, repaintSpeaker: () => {}, renderAgentList: () => {}, refreshTargetRows: () => {},
			headerView: agents.headerView, staleNotice: agents.staleNotice, rotateRequest: agents.rotateRequest, applyNowShown: agents.applyNowShown,
			applyWatch: agents.applyWatch, applyLine: agents.applyLine, APPLY_WAIT_MS: agents.APPLY_WAIT_MS, freshListAnswer: agents.freshListAnswer,
		});
	// What onServerEvent does with each live event: the apply listeners first, then the reconciliation.
	const deliver = (event: { type: string; conv: string; data: unknown }) => {
		for (const wait of applyWaits) wait(event);
		if (agents.reconcileAgents(event, agentState.list)) void fns.loadAgents();
	};
	const header = () => [agentEls.stale.hidden, agentEls.rotate.classes.has("attention"), agentEls.rotate.textContent];
	fns.renderAgentHeader();
	expect(header()).toEqual([false, true, "새 세션으로 적용"]);
	// 지금 적용: the rotation stands, the open fails. The failure line is said; the gateway's list (stale:false, no session) is loaded and drawn.
	fns.showAgentStatus("저장했습니다. 열린 세션은 이전 정의를 씁니다.", "ok", target);
	reply = () => { deliver({ type: "session.rotated", conv: "c1", data: {} }); deliver({ type: "error", conv: "c1", data: { message: "agent_open_failed" } }); };
	await fns.applyAgentNow();
	expect(agentEls.status.textContent).toBe("새 세션을 열지 못했습니다. 다음 메시지를 보낼 때 바뀐 정의로 열립니다.");
	expect(answers.length).toBeGreaterThanOrEqual(1);
	// All requests went out at the same list stamp: the first answer to arrive lands, and the others, now older than that write, are dropped (each asked once more) - an older answer cannot win.
	const first = answers.length;
	let drawn = until(() => landed === 1);
	answers.at(-1)!.resolve([{ ...stale, stale: false, appliedSha: null }]);
	await drawn;
	const asked = until(() => requests === first + first - 1);
	for (const old of answers.slice(0, first - 1)) old.resolve([stale]);
	await asked;
	expect(landed).toBe(1);
	expect(header()).toEqual([true, false, "새 세션"]);
	expect(agentEls.status.textContent).toBe("새 세션을 열지 못했습니다. 다음 메시지를 보낼 때 바뀐 정의로 열립니다.");
	expect(agentEls.applyNow.hidden).toBe(true);
	// The next header click follows the gateway: a plain rotate.
	sent.length = 0;
	reply = () => {};
	fns.rotateCurrentSession();
	expect(sent).toEqual([{ type: "conversation.rotate", conv: "c1" }]);
	// A mismatched applied sha stays unsuccessful: the gateway still reports stale (unknown), and the header keeps the apply action.
	answers.length = 0;
	agentState.list = [stale];
	fns.showAgentStatus("저장했습니다. 열린 세션은 이전 정의를 씁니다.", "ok", target);
	reply = () => { deliver({ type: "session.rotated", conv: "c1", data: {} }); deliver({ type: "agent.applied", conv: "c1", data: { sha: null, mixed: true } }); };
	sent.length = 0;
	await fns.applyAgentNow();
	const sentNow = answers.length;
	drawn = until(() => landed === 2);
	const reasked = until(() => requests === first + first - 1 + sentNow + sentNow - 1);
	for (const answer of answers.slice(0, sentNow)) answer.resolve([{ ...stale, stale: true, staleReason: "unknown" }]);
	await Promise.all([drawn, reasked]);
	expect(agentEls.status.textContent).toBe("새 세션을 열었지만 저장한 정의와 다릅니다. 다시 저장한 뒤 적용하세요.");
	expect(header()).toEqual([false, true, "새 세션으로 적용"]);
	// A plain header rotation of an agent conversation also reloads the list.
	answers.length = 0;
	deliver({ type: "session.rotated", conv: "c1", data: {} });
	expect(answers.length).toBe(1);
	drawn = until(() => landed === 3);
	answers[0]!.resolve([{ ...stale, stale: false }]);
	await drawn;
	expect(header()).toEqual([true, false, "새 세션"]);
});

test("agent-ux todo 21 fix 2 (gate review T21W-B2): one ordering rule for every writer of the agent list - a list answer lands only when no agent.updated, save answer or agent.applied was written after its request went out, else it is asked once more", async () => {
	registerStrings(mainStrings);
	const app = read("web/app.js");
	// The rule itself: an answer is fresh only for the stamp it was sent at.
	expect([agents.freshListAnswer(3, 3), agents.freshListAnswer(2, 3), agents.freshListAnswer(4, 3)]).toEqual([true, false, false]);
	// Every writer goes through writeAgents; the save handler feeds its answer through receiveAgentUpdate; agent.applied through receiveAgentApplied.
	expect(app.match(/agentState\.list = /g)?.length).toBe(1);
	expect(appFunction(app, "writeAgents")).toContain("agentState.writes += 1;\n\tagentState.list = list;");
	expect(appFunction(app, "saveAgentEditor")).toContain("receiveAgentUpdate(body);");
	expect(app).toContain('case "agent.applied":\n\t\t\treceiveAgentApplied(e.conv, e.data);');
	const conv = { id: "c1", title: "면접관", threadId: null, createdAt: "2026-10-30T00:00:00.000Z", agentId: "abcdef01" };
	const B = { id: "abcdef01", name: "면접관", icon: null, convId: "c1", definitionSha: "sha-b", appliedSha: "sha-b", stale: false };
	const C = { ...B, name: "면접관 C", definitionSha: "sha-c", stale: true };
	type Answer = { resolve: (value: unknown) => void };
	const setup = (initial: unknown[]) => {
		const answers: Answer[] = [];
		const waiting: { count: number; resolve: () => void }[] = [];
		// Resolves once the fake gateway has received its nth list request (subscribed before the action that sends it).
		const requested = (count: number) => new Promise<void>((resolve) => {
			if (answers.length >= count) resolve();
			else waiting.push({ count, resolve });
		});
		const sent: Record<string, unknown>[] = [];
		const agentEls = { head: new HeaderNode(), headIcon: new HeaderNode(), headName: new HeaderNode(), stale: new HeaderNode(), staleText: new HeaderNode(), rotate: new HeaderNode(), status: { textContent: "", className: "" }, applyNow: { hidden: true, disabled: false } };
		const agentState = { list: initial, loaded: true, writes: 0 };
		const state = { current: "c1", conversations: [conv] };
		const fns = appFunctions<{ loadAgents(): Promise<void>; receiveAgentUpdate(data: unknown): void; receiveAgentApplied(conv: string, data: unknown): void; showAgentStatus(text: string, kind?: string, apply?: unknown): void; rotateCurrentSession(): void }>(
			app, ["writeAgents", "loadAgents", "receiveAgentUpdate", "receiveAgentApplied", "renderAgentHeader", "showAgentStatus", "renderApplyNow", "confirmRotation", "rotateCurrentSession"], {
				agentApi: (request: { method: string; path: string }) => {
					if (request.method !== "GET" || request.path !== agents.AGENTS_PATH) throw new Error(`unexpected ${request.method} ${request.path}`);
					return new Promise((resolve) => {
						answers.push({ resolve });
						for (const wait of waiting.filter((w) => answers.length >= w.count)) wait.resolve();
					});
				},
				agentEls, agentState, agentView: { open: false, view: "editor", applyNow: null }, state, AGENTS_PATH: agents.AGENTS_PATH, t, STALE_TITLE: agents.STALE_TITLE, console,
				currentConversation: () => conv, confirm: () => true, send: (message: Record<string, unknown>) => { sent.push(message); return true; },
				renderAgentGroup: () => {}, repaintSpeaker: () => {}, renderAgentList: () => {}, renderConversations: () => {}, selectConversation: () => {}, refreshTargetRows: () => {},
				headerView: agents.headerView, staleNotice: agents.staleNotice, rotateRequest: agents.rotateRequest, applyNowShown: agents.applyNowShown,
				applyAgentUpdate: agents.applyAgentUpdate, applyAgentApplied: agents.applyAgentApplied, freshListAnswer: agents.freshListAnswer,
			});
		const header = () => ({ stale: !agentEls.stale.hidden, attention: agentEls.rotate.classes.has("attention"), applyNow: !agentEls.applyNow.hidden });
		return { answers, requested, sent, agentState, fns, header };
	};
	const name = (list: unknown[]) => (list[0] as { name: string; stale: boolean });
	const writers: [string, (fns: ReturnType<typeof setup>["fns"]) => void, { name: string; stale: boolean }][] = [
		["agent.updated / save answer", (fns) => fns.receiveAgentUpdate(C), { name: "면접관 C", stale: true }],
		["agent.applied", (fns) => fns.receiveAgentApplied("c1", { sha: "sha-x" }), { name: "면접관", stale: true }],
	];
	for (const [label, write, written] of writers) {
		// Writer, then GET sent, then GET answers: the answer is newer and lands.
		let t1 = setup([B]);
		write(t1.fns);
		let load = t1.fns.loadAgents();
		t1.answers[0]!.resolve([{ ...B, name: "from GET" }]);
		await load;
		expect([label, name(t1.agentState.list).name, t1.answers.length]).toEqual([label, "from GET", 1]);
		// GET sent, then writer, then GET answers: the older answer is dropped and asked once more; that answer lands.
		t1 = setup([B]);
		load = t1.fns.loadAgents();
		write(t1.fns);
		const retried = t1.requested(2);
		t1.answers[0]!.resolve([B]);
		await retried;
		expect([label, name(t1.agentState.list).name, name(t1.agentState.list).stale]).toEqual([label, written.name, written.stale]);
		t1.answers[1]!.resolve([{ ...B, name: "fresh GET", stale: true }]);
		await load;
		expect([label, name(t1.agentState.list).name, t1.answers.length]).toEqual([label, "fresh GET", 2]);
		// GET sent, GET answers, then writer: the answer lands, the writer after it wins.
		t1 = setup([B]);
		load = t1.fns.loadAgents();
		t1.answers[0]!.resolve([{ ...B, name: "from GET" }]);
		await load;
		expect(name(t1.agentState.list).name).toBe("from GET");
		write(t1.fns);
		expect([label, name(t1.agentState.list).stale, t1.answers.length]).toEqual([label, written.stale, 1]);
	}
	// The re-request is asked once: overtaken again, it is dropped and nothing more is asked.
	const again = setup([B]);
	const againLoad = again.fns.loadAgents();
	again.fns.receiveAgentUpdate(C);
	const againRetried = again.requested(2);
	again.answers[0]!.resolve([B]);
	await againRetried;
	again.fns.receiveAgentUpdate({ ...C, name: "면접관 D" });
	again.answers[1]!.resolve([B]);
	await againLoad;
	expect([name(again.agentState.list).name, again.answers.length]).toEqual(["면접관 D", 2]);
	// The review's sequence: the post-apply GET is held, C is saved (stale), then the old GET answers with B.
	const review = setup([B]);
	void review.fns.loadAgents();
	review.fns.receiveAgentUpdate(C);
	review.fns.showAgentStatus("저장했습니다. 열린 세션은 이전 정의를 씁니다.", "ok", agents.applyNowTarget({ changed: true, stale: true }, C));
	const reviewRetried = review.requested(2);
	review.answers[0]!.resolve([B]);
	await reviewRetried;
	expect(review.header()).toEqual({ stale: true, attention: true, applyNow: true });
	review.fns.rotateCurrentSession();
	expect(review.sent).toEqual([{ type: "conversation.rotate", conv: "c1", open: true }]);
});

test("the registry's thinking options are the engine's levels and the origin labels name the three sources", () => {
	expect([...agents.THINKING_LEVELS]).toEqual(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
	expect(agents.editorFields(REGISTRY).find((f) => f.name === "thinking")?.options).toBe(agents.THINKING_LEVELS);
	expect(agents.ORIGIN_LABELS).toEqual({ package: "패키지 기본값", defaults: "공통", agent: "에이전트", none: "값 없음" });
	// agent-collaboration-292 C-10: the gateway's registry carries the collaboration group (directional targets) after skills.
	expect(agents.topLevelKeys(REGISTRY)).toEqual(["schema", "name", "description", "icon", "model", "thinking", "skills", "collaboration", "tools", "notify", "rules", "memory"]);
	expect(agents.packageDefaults(REGISTRY)).toEqual({ schema: 1, skills: [], collaboration: { targets: [] }, tools: { web: false }, notify: false, rules: { gateway: true, install: true }, memory: { maxBytes: 8192 } });
});

test("setField never changes the previous state and clearing a nested override removes its emptied parent", () => {
	const state = agents.editorState({ registry: REGISTRY }, "new");
	const next = agents.setField(state, "tools.web", true);
	expect(state.own).toEqual({});
	expect(next.own).toEqual({ tools: { web: true } });
	expect([...next.touched]).toEqual(["tools"]);
	const cleared = agents.clearField(next, "tools.web");
	expect(cleared.own).toEqual({});
	expect(agents.clearField(state, "memory.maxBytes").own).toEqual({});
	expect(agents.setField(state, "model.modelId", "x").own).toEqual({ model: { modelId: "x" } });
});

test("agent-ux todo 19 (bug 284): an agent conversation's bubbles, reference labels and sidebar profile carry the agent's name and icon; main keeps Zig", () => {
	const main = { name: "지그", iconUrl: "zigmini-profile.svg" };
	const agent = { id: "abcdef01", name: "면접관", description: "d", icon: "🎯", convId: "c1", definitionSha: "s", stale: false };
	const convs = [
		{ id: "main", title: "main", threadId: null, createdAt: "", agentId: null },
		{ id: "c1", title: "면접관", threadId: null, createdAt: "", agentId: "abcdef01" },
	];
	expect(agents.speakerView(convs[1], [agent], main)).toEqual({ agent: true, agentId: "abcdef01", name: "면접관", icon: "🎯", iconUrl: null });
	expect(agents.speakerView(convs[1], [{ ...agent, icon: null }], main)).toEqual({ agent: true, agentId: "abcdef01", name: "면접관", icon: "면", iconUrl: null });
	expect(agents.speakerView(convs[0], [agent], main)).toEqual({ agent: false, agentId: null, name: "지그", icon: null, iconUrl: "zigmini-profile.svg" });
	expect(agents.speakerView(null, [agent], main)).toEqual({ agent: false, agentId: null, name: "지그", icon: null, iconUrl: "zigmini-profile.svg" });
	// app.js: every bot row is named and pictured after the open conversation's speaker; main's profile edits stay main-only.
	const app = read("web/app.js");
	expect(app).not.toMatch(/who: agentName\b/);
	expect(app.match(/\bbotRow\(\{/g)).toHaveLength(4);
	expect(app).toContain("return messageRow({ who: view.name, icon: view.icon, bot: true, ...extra });");
	expect(app).toContain("if (bot) renderAgentAvatar(avatar, bubbleIconUrl(), icon);");
	expect(app).toContain("return speakerView(currentConversation(), agentState.list, { name: agentName, iconUrl: bubbleIconUrl() });");
	expect(app).toContain("return { ...ROLE_LABELS, assistant: speaker().name };");
	expect(app).toContain("renderAgentHeader();\n\trenderConversations();\n\trenderAgentProfile();");
	expect(app).toContain('sub.dataset.i18n = view.agent ? "profile.agentConversation" : "profile.agent";');
	expect(app).toContain("renderAgentAvatar(avatar, view.iconUrl, view.icon);");
	expect(app.match(/if \(view\.agent\) \{\n\t\topenAgents\("editor", view\.agentId\);\n\t\treturn;\n\t\}/g)).toHaveLength(2);
	expect(app).toContain("if (!speaker().agent) {\n\t\tnameAgentRows(document.querySelectorAll(\".msg:not(.mine)\"), agentName);");
	expect(app).toContain('if (!speaker().agent) iconAgentRows(document.querySelectorAll(".msg:not(.mine)"), bubbleIconUrl());');
	expect(app).toContain("iconAgentRows(document.querySelectorAll(\".msg:not(.mine)\"), null, view.icon);");
	expect([mainStrings.en["profile.agentConversation"], mainStrings.ko["profile.agentConversation"]]).toEqual(["Agent", "에이전트"]);
	expect([mainStrings.en["profile.editAgent.tip"], mainStrings.ko["profile.editAgent.tip"]]).toEqual(["Double-click to open this agent's settings", "더블클릭해서 이 에이전트 설정 열기"]);
	// An agent's own text icon fits its picture, in the sidebar's profile and beside a message.
	const css = read("web/style.css");
	for (const picture of [".agent-avatar", ".msg:not(.mine) > .avatar"]) {
		const [icon, box] = ["font-size", "width"].map((property) => Number.parseFloat(cssDeclared(css, picture, property)));
		expect(icon, picture).toBeGreaterThan(0);
		expect(icon, picture).toBeLessThan(box!);
	}
	expect([cssDeclared(css, ".avatar", "place-items"), cssDeclared(css, ".avatar", "overflow")]).toEqual(["center", "hidden"]);
});

test("agent-ux todo 19 fix (bug 284): agent metadata that arrives after the transcript, or changed on a reconnect refresh, repaints the open conversation's rows and reference labels", async () => {
	const app = read("web/app.js");
	const conversations = [
		{ id: "main", title: "main", threadId: null, createdAt: "", agentId: null },
		{ id: "c1", title: "면접관", threadId: null, createdAt: "", agentId: "abcdef01" },
	];
	const state = { conversations, current: "c1" };
	const agentState: { list: unknown[]; loaded: boolean; writes: number } = { list: [], loaded: false, writes: 0 };
	let answer: Record<string, unknown>[] = [];
	const calls = { group: 0, header: 0, profile: 0, list: 0 };
	const rows = [agentRow("면접관"), systemRow("안내"), agentRow("면접관")];
	for (const row of [rows[0]!, rows[2]!]) row.querySelector(".bot-avatar")!.textContent = "면";
	const label = new FakeEl("span");
	label.textContent = "면접관";
	const document = { querySelectorAll: (selector: string) => (selector === ".msg:not(.mine)" ? rows : selector === '[data-role="assistant"]' ? [label] : []) };
	// The real loadAgents, repaintSpeaker, speaker and currentConversation of app.js over the real speakerView and row painters; the DOM is the painted rows above.
	const fns = appFunctions<{ loadAgents: () => Promise<void>; speaker: () => agents.SpeakerView }>(app, ["writeAgents", "loadAgents", "repaintSpeaker", "speaker", "currentConversation"], {
		agentApi: async () => answer, AGENTS_PATH: "/api/agents", agentState, state, agentName: "지그", bubbleIconUrl: () => "zigmini-profile.svg",
		speakerView: agents.speakerView, nameAgentRows: profile.nameAgentRows, iconAgentRows: profile.iconAgentRows, document,
		renderAgentGroup: () => calls.group++, renderAgentHeader: () => calls.header++, renderAgentProfile: () => calls.profile++, renderAgentList: () => calls.list++, renderApplyNow: () => {}, freshListAnswer: agents.freshListAnswer,
		agentView: { open: false, view: "list" }, console: { warn: () => {} }, refreshTargetRows: () => {}, refreshCollaborationCards: () => {},
	});
	const painted = () => rows.map((row) => (row.querySelector(".msg-name.bot") ? `${row.querySelector(".msg-name.bot")!.textContent}/${row.querySelector(".bot-avatar")!.textContent}` : row.textContent));
	// Before the list arrives the speaker is the conversation title with its first letter: what the transcript above was painted with.
	expect(fns.speaker()).toEqual({ agent: true, agentId: "abcdef01", name: "면접관", icon: "면", iconUrl: null });
	expect(painted()).toEqual(["면접관/면", "안내", "면접관/면"]);
	// Deferred load: the agent list arrives after the rows were painted, carrying the agent's icon.
	answer = [{ id: "abcdef01", name: "면접관", description: "d", icon: "🎯", convId: "c1", definitionSha: "s", stale: false }];
	await fns.loadAgents();
	expect(agentState.loaded).toBe(true);
	expect(painted()).toEqual(["면접관/🎯", "안내", "면접관/🎯"]);
	expect([calls.group, calls.header, calls.profile]).toEqual([1, 1, 1]);
	// Reconnect refresh: the agent was renamed and lost its icon while this page was offline; the refreshed list repaints rows and labels.
	answer = [{ ...answer[0]!, name: "면접관 2", icon: null }];
	await fns.loadAgents();
	expect(painted()).toEqual(["면접관 2/면", "안내", "면접관 2/면"]);
	expect(label.textContent).toBe("면접관 2");
	expect(calls.profile).toBe(2);
	// A refresh while main is open leaves the rows alone (they are main's) and still redraws the profile.
	state.current = "main";
	answer = [{ ...answer[0]!, name: "면접관 3" }];
	await fns.loadAgents();
	expect(painted()).toEqual(["면접관 2/면", "안내", "면접관 2/면"]);
	expect(label.textContent).toBe("면접관 2");
	expect(calls.profile).toBe(3);
	// A refresh that is not a list (gateway error body) changes nothing.
	state.current = "c1";
	answer = { error: "x" } as unknown as Record<string, unknown>[];
	await fns.loadAgents();
	expect(painted()).toEqual(["면접관 2/면", "안내", "면접관 2/면"]);
	expect(calls.profile).toBe(3);
	// The refresh goes through the same repaint path the realtime rename uses.
	expect(appFunction(app, "loadAgents")).toContain("repaintSpeaker();");
	expect(appFunction(app, "receiveAgentUpdate")).toContain("repaintSpeaker(data?.id);");
});

/**
 * The archive section of app.js over a fake DOM (agent-ux todo 22): the dialog body, the rows renderAgentTrash draws for
 * the archive the fake gateway lists, the notice a row gets, their buttons, and every status line written. Each fetch
 * waits for the test's explicit reply, so the order of answers is the test's, never a queue's.
 */
function archiveHarness(app: string, archive: Record<string, unknown>[]) {
	class ArchiveNode {
		children: ArchiveNode[] = [];
		parent: ArchiveNode | null = null;
		dataset: Record<string, string> = {};
		className = "";
		id = "";
		type = "";
		textContent = "";
		tabIndex = 0;
		focused = 0;
		disabled = false;
		onclick: (() => unknown) | null = null;
		constructor(readonly tag: string) {}
		append(...nodes: ArchiveNode[]): void { for (const node of nodes) { node.parent = this; this.children.push(node); } }
		replaceChildren(...nodes: ArchiveNode[]): void { this.children = []; this.append(...nodes); }
		after(node: ArchiveNode): void { const siblings = this.parent!.children; node.parent = this.parent; siblings.splice(siblings.indexOf(this) + 1, 0, node); }
		remove(): void { const siblings = this.parent?.children ?? []; const at = siblings.indexOf(this); if (at >= 0) siblings.splice(at, 1); this.parent = null; }
		focus(): void { this.focused += 1; }
		*descendants(): Generator<ArchiveNode> { for (const child of this.children) { yield child; yield* child.descendants(); } }
		/** The selectors the archive section uses: `#id`, `.class`, `[data-act="x"]`, `#pe-trash-list li[data-entry|conflict]`. */
		matches(selector: string): boolean {
			if (selector.startsWith("#pe-trash-list li[data-")) return this.tag === "li" && this.parent?.id === "pe-trash-list" && selector.replace("#pe-trash-list li[data-", "").slice(0, -1) in this.dataset;
			if (selector.startsWith("#")) return this.id === selector.slice(1);
			if (selector.startsWith(".")) return this.className.split(" ").includes(selector.slice(1));
			return /^\[data-act="([a-z-]+)"\]$/.exec(selector)?.[1] === this.dataset.act;
		}
		querySelector(selector: string): ArchiveNode | null { return [...this.descendants()].find((node) => node.matches(selector)) ?? null; }
		querySelectorAll(selector: string): ArchiveNode[] { return [...this.descendants()].filter((node) => node.matches(selector)); }
	}
	const body = new ArchiveNode("div");
	const document = { createElement: (tag: string) => new ArchiveNode(tag), querySelectorAll: (selector: string) => body.querySelectorAll(selector) };
	const calls: { path: string; init: RequestInit | undefined }[] = [];
	const replies: ((status: number, body: unknown) => void)[] = [];
	const fetch = (path: string, init?: RequestInit) => {
		calls.push({ path, init });
		return new Promise<{ status: number; json: () => Promise<unknown> }>((resolve, reject) => {
			replies.push((status, answer) => (status === 0 ? reject(new TypeError("network down")) : resolve({ status, json: async () => answer })));
		});
	};
	const reply = (status: number, answer: unknown = null) => replies.shift()!(status, answer);
	const received: unknown[] = [];
	const views: string[] = [];
	const statuses: { text: string; kind: string }[] = [];
	const restoreInFlight = new Map<string, object>();
	const wanted = ["renderAgentTrash", "restoreAgent", "showRestoreConflict", "showRestoreConflictError", "restoreConflictBox", "archiveRow", "lockRestore", "peButton", "peSection", "peSpan"];
	type Fns = { renderAgentTrash: (load: number) => Promise<void>; restoreAgent: (entry: string, newId?: boolean) => Promise<void>; showRestoreConflict: (entry: string, id: string) => void };
	const fns = appFunctions<Fns>(app, wanted.filter((name) => app.includes(`function ${name}(`)), {
		fetch, document, t, uiLocale: () => "ko-KR", agentApi: async () => archive, trashRows: agents.trashRows, TRASH_PATH: agents.TRASH_PATH, EMPTY_TRASH_LINE: "보관함이 비었습니다",
		agentEls: { body }, agentView: { load: 0 }, restoreRequest: agents.restoreRequest, restoreOutcome: agents.restoreOutcome, restoreInFlight,
		receiveAgentUpdate: (detail: unknown) => received.push(detail), showAgentStatus: (text: string, kind = "") => statuses.push({ text, kind }),
		// Like the real view switch: the archive leaves the dialog body before the list is drawn.
		showAgentView: async (view: string) => { views.push(view); body.replaceChildren(); },
	});
	return {
		body, fns, calls, reply, received, views, statuses, restoreInFlight,
		list: () => body.querySelector("#pe-trash-list")!,
		notice: () => body.querySelector("#pe-trash-list li[data-conflict]"),
		button: (act: string) => body.querySelector(`[data-act="${act}"]`),
	};
}

test("the archive explains a restore conflict and offers a restore under a new id (agent-ux todo 22)", async () => {
	const app = read("web/app.js");
	// app.js registers the main dictionary at boot; the archive texts below live there.
	registerStrings(mainStrings);
	const entry = "abcdef01-2026-01-02T03:04:05.006Z";
	const path = "/api/agents/trash/abcdef01-2026-01-02T03%3A04%3A05.006Z/restore";
	// The retry asks the gateway for a fresh id; the plain restore sends no body, as before.
	expect(agents.restoreRequest(entry, { newId: true })).toEqual({ method: "POST", path, headers: { "content-type": "application/json" }, body: '{"newId":true}' });
	expect(agents.restoreRequest(entry, { newId: false })).toEqual({ method: "POST", path });
	// The row's state from the gateway's answer: 409 `exists` is the conflict notice; every other refusal stays a status line.
	expect(agents.restoreOutcome(409, { error: "exists", id: "abcdef01" })).toEqual({ kind: "conflict", id: "abcdef01" });
	expect(agents.restoreOutcome(409, { error: "exists" })).toEqual({ kind: "conflict", id: "" });
	const sample = { id: "abcdef02", name: "Second" };
	const restored = agents.restoreOutcome(200, sample);
	expect<unknown>(restored.kind === "restored" ? restored.detail : restored).toBe(sample);
	expect(agents.restoreOutcome(409, { error: "agent_busy" })).toEqual({ kind: "error", message: "진행 중인 턴이나 열린 질문이 있어 지금은 할 수 없습니다. 끝난 뒤 다시 시도하세요" });
	expect(agents.restoreOutcome(404, { error: "agent_not_found" })).toEqual({ kind: "error", message: "에이전트를 찾지 못했습니다" });
	expect(agents.restoreOutcome(200, null)).toEqual({ kind: "error", message: "요청이 거절됐습니다 (HTTP 200)" });
	expect(agents.restoreOutcome(503, null)).toEqual({ kind: "error", message: "요청이 거절됐습니다 (HTTP 503)" });
	// Both languages carry the notice, its two buttons and the result lines; the Korean notice is the plan's sentence.
	for (const key of ["agents.restore.conflict", "agents.restore.newId", "agents.restored.newId", "agents.restore.newId.failed"]) expect([typeof mainStrings.en[key], typeof mainStrings.ko[key]]).toEqual(["string", "string"]);
	expect(t("agents.restore.conflict", { id: "abcdef01" })).toBe("같은 ID(abcdef01)의 에이전트가 이미 있어 그대로 되살릴 수 없습니다. 같은 에이전트를 두 번 지운 뒤 하나를 되살린 경우에 생깁니다. 새 ID로 되살리면 둘 다 남습니다.");
	expect([mainStrings.ko["agents.restore.newId"], mainStrings.en["agents.restore.newId"]]).toEqual(["새 ID로 되살리기", "Restore under a new ID"]);

	// The archive section of app.js over the fake DOM: one archived entry drawn by renderAgentTrash.
	const h = archiveHarness(app, [{ entry, name: "면접관", description: "d", icon: "🎯" }]);
	await h.fns.renderAgentTrash(0);
	expect(h.list().children.map((li) => li.dataset.entry)).toEqual([entry]);
	// A refusal other than the conflict is the status line, as before; no notice.
	let run = h.fns.restoreAgent(entry);
	h.reply(409, { error: "agent_busy" });
	await run;
	expect([h.statuses, h.notice(), h.calls[0]!.init?.body]).toEqual([[{ text: "진행 중인 턴이나 열린 질문이 있어 지금은 할 수 없습니다. 끝난 뒤 다시 시도하세요", kind: "error" }], null, undefined]);
	// 409 `exists`: the notice sits right under the row with the cause and exactly two choices; it takes focus; nothing else changed.
	run = h.fns.restoreAgent(entry);
	h.reply(409, { error: "exists", id: "abcdef01" });
	await run;
	expect(h.list().children.map((li) => li.dataset.entry ?? li.dataset.conflict)).toEqual([entry, entry]);
	const box = h.notice()!;
	expect([box.className, box.tabIndex, box.focused]).toEqual(["inbox-dismiss pe-restore-conflict", -1, 1]);
	expect(box.querySelector(".inbox-dismiss-text")!.textContent).toBe(t("agents.restore.conflict", { id: "abcdef01" }));
	expect(box.querySelector(".pe-actions")!.children.map((b) => [b.tag, b.textContent, b.dataset.act, b.className])).toEqual([["button", "새 ID로 되살리기", "restore-new-id", "text-btn primary"], ["button", "취소", "restore-cancel", "text-btn"]]);
	expect([h.statuses.length, h.received, h.views]).toEqual([1, [], []]);
	// 취소 removes the notice; a second 409 replaces rather than stacks it.
	h.button("restore-cancel")!.onclick!();
	expect(h.list().children.map((li) => li.dataset.entry)).toEqual([entry]);
	for (let again = 0; again < 2; again += 1) {
		run = h.fns.restoreAgent(entry);
		h.reply(409, { error: "exists", id: "abcdef01" });
		await run;
	}
	expect(h.list().children.length).toBe(2);
	// The button's retry sends `{ newId: true }` and is locked while it runs; its refusal stays inside the notice, next to the button.
	const retry = h.button("restore-new-id")!;
	const pending = retry.onclick!() as Promise<void>;
	expect(retry.disabled).toBe(true);
	h.reply(404, { error: "agent_not_found" });
	await pending;
	expect(retry.disabled).toBe(false);
	expect(h.calls.at(-1)).toEqual({ path, init: { method: "POST", headers: { "content-type": "application/json" }, body: '{"newId":true}' } });
	expect(h.notice()!.querySelector(".pe-error")!.textContent).toBe("새 ID로 되살리지 못했습니다: 에이전트를 찾지 못했습니다");
	expect([h.statuses.length, h.views]).toEqual([1, []]);
	// A successful retry reports the new id's name and returns to the list, like a plain restore does.
	const ok = retry.onclick!() as Promise<void>;
	h.reply(200, { id: "abcdef02", name: "Second", convId: "c2" });
	await ok;
	expect([h.statuses.at(-1), h.received, h.views]).toEqual([{ text: "새 ID로 되살렸습니다: Second", kind: "ok" }, [{ id: "abcdef02", name: "Second", convId: "c2" }], ["list"]]);
	run = h.fns.restoreAgent(entry);
	h.reply(200, { id: "abcdef01", name: "면접관", convId: "c1" });
	await run;
	expect(h.statuses.at(-1)).toEqual({ text: "\"면접관\"을(를) 되살렸습니다", kind: "ok" });
	// A network failure is the status line.
	run = h.fns.restoreAgent(entry);
	h.reply(0);
	await run;
	expect(h.statuses.at(-1)).toEqual({ text: "network down", kind: "error" });
});

test("a restore owns its archive entry until the reply: the row and a notice drawn meanwhile stay locked, and a stale reply never overwrites the result (gate review T22-B1)", async () => {
	const app = read("web/app.js");
	registerStrings(mainStrings);
	const entry = "abcdef01-2026-01-02T03:04:05.006Z";
	const h = archiveHarness(app, [{ entry, name: "면접관", description: "d", icon: "🎯" }]);
	await h.fns.renderAgentTrash(0);
	// The row's 되살리기 answers 409: the notice opens and the entry is free again.
	const open = h.fns.restoreAgent(entry);
	h.reply(409, { error: "exists", id: "abcdef01" });
	await open;
	expect([h.notice() !== null, h.calls.length, h.restoreInFlight.size]).toEqual([true, 1, 0]);
	// The retry under a new id is pending: the entry is owned and both the row's 되살리기 and the retry are locked.
	const retry = h.button("restore-new-id")!;
	const first = retry.onclick!() as Promise<void>;
	expect([h.calls.length, h.calls[1]!.init?.body, retry.disabled, h.button("restore")!.disabled, h.restoreInFlight.has(entry)]).toEqual([2, '{"newId":true}', true, true, true]);
	// Meanwhile the row's 되살리기 (the reviewer's step) and the locked retry start nothing.
	await h.button("restore")!.onclick!();
	await retry.onclick!();
	expect(h.calls.length).toBe(2);
	// Meanwhile a notice drawn again (another 409 reaching the screen, a redraw) comes up locked and starts nothing.
	h.fns.showRestoreConflict(entry, "abcdef01");
	const replaced = h.button("restore-new-id")!;
	expect([replaced === retry, replaced.disabled]).toEqual([false, true]);
	await replaced.onclick!();
	expect(h.calls.length).toBe(2);
	// Meanwhile 취소 removes the notice; the row stays locked and still starts nothing.
	h.button("restore-cancel")!.onclick!();
	await h.button("restore")!.onclick!();
	expect([h.notice(), h.button("restore")!.disabled, h.calls.length]).toEqual([null, true, 2]);
	// The pending reply succeeds: one update, one success line, the list view, the entry released; no other request exists to overwrite it.
	h.reply(200, { id: "abcdef02", name: "Second", convId: "c2" });
	await first;
	expect([h.statuses, h.received, h.views, h.restoreInFlight.size]).toEqual([[{ text: "새 ID로 되살렸습니다: Second", kind: "ok" }], [{ id: "abcdef02", name: "Second", convId: "c2" }], ["list"], 0]);
	// A reply whose request no longer owns its entry is dropped whatever it says: here the ownership goes away, then to another request, while the retry is pending.
	await h.fns.renderAgentTrash(0);
	expect(h.button("restore")!.disabled).toBe(false);
	const orphaned = h.fns.restoreAgent(entry, true);
	h.restoreInFlight.delete(entry);
	h.reply(404, { error: "agent_not_found" });
	await orphaned;
	const superseded = h.fns.restoreAgent(entry, true);
	h.restoreInFlight.set(entry, {});
	h.reply(200, { id: "abcdef03", name: "Third", convId: "c3" });
	await superseded;
	expect([h.calls.length, h.statuses.length, h.received.length, h.views, h.notice()]).toEqual([4, 1, 1, ["list"], null]);
	// A row drawn while its entry is owned comes up locked.
	await h.fns.renderAgentTrash(0);
	expect(h.button("restore")!.disabled).toBe(true);
});

test("agent-ux int: a brand-new create screen without a name shows what the new agent can do, the same values creating it answers, and unreadable YAML still shows the unavailable line", async () => {
	// A new agent starts managed with no grant (src/agent/api.ts), so its box lists no tool until the owner adds one.
	const keys = (fields: Record<string, unknown>) => { const result = agents.capabilities(fields, { mode: "managed", blocked: false, granted: [], waiting: [], baseline: [] }); return { can: result.can.map((item) => item.key), cannot: result.cannot.map((item) => item.key) }; };
	const m = await loadApi(join(ROOT, "src"));
	await apiFixture(m, async ({ api }) => {
		const send = async (req: { method: string; path: string; headers?: Record<string, string>; body?: string }) => { const res = await api.handle(new Request(`http://fixture.invalid${req.path}`, { method: req.method, headers: req.headers, body: req.body }), true); return { status: res.status, body: await res.json() }; };
		const json = { "content-type": "application/json" };
		expect((await send({ method: "PUT", path: "/api/agents/defaults", headers: json, body: JSON.stringify({ source: "---\n{tools: {web: true}}\n---\n" }) })).status).toBe(200);
		const defaults = (await send({ method: "GET", path: "/api/agents/defaults" })).body;
		// Given a fresh create screen: no name, no description, nothing touched.
		const fresh = agents.editorState({ registry: defaults.registry, draftId: "freshcreate1", defaultsFields: defaults.fields }, "new");
		expect(agents.validateEditor(fresh).map((error) => error.name)).toEqual(["name", "description"]);
		// When the box asks the gateway, then it is ready with the real values (web from defaults.md), not the unavailable line.
		const req = agents.previewRequest(fresh);
		expect(JSON.parse(req.body!)).toEqual({ source: agents.composeSource(fresh), kind: "new" });
		const shown = agents.previewState((await send(req)).body);
		expect(shown.status).toBe("ready");
		expect(keys(shown.fields!)).toEqual({ can: ["ask"], cannot: ["shell", "source", "outside", "works", "others", "read", "write", "history", "web", "skills"] });
		// A permission changed before the name is written moves the box at once.
		const off = agents.setField(fresh, "tools.web", false);
		expect(keys(agents.previewState((await send(agents.previewRequest(off))).body).fields!).cannot).toContain("web");
		// Once named and created, the gateway answers the same permission values the box showed.
		const named = agents.setField(agents.setField(fresh, "name", "Fresh"), "description", "d");
		const created = await send(agents.saveRequest(named));
		expect(created.status).toBe(201);
		const { name: _name, description: _description, ...rest } = created.body.fields;
		expect(rest).toEqual(shown.fields);
		// Unreadable YAML typed into the other-settings box still gives the unavailable line; an existing agent's text is sent without kind.
		expect(agents.previewState((await send(agents.previewRequest(agents.setUnknownRaw(fresh, "tools: [\n")))).body).status).toBe("unavailable");
		const detail = (await send({ method: "GET", path: `/api/agents/${created.body.id}` })).body;
		expect(JSON.parse(agents.previewRequest(agents.editorState(detail, "agent")).body!)).toEqual({ source: agents.composeSource(agents.editorState(detail, "agent")) });
	});
});

// ---- Improvement 348: the dedicated model is chosen from the gateway's model list (A06, A07); app.js wiring over a fake DOM. ----

/** A DOM element as renderEditorRow needs it: children, attributes, listeners, the select/option properties; `all()` walks the subtree. */
class ModelEl {
	readonly children: ModelEl[] = [];
	readonly attrs = new Map<string, string>();
	readonly listeners = new Map<string, (() => void)[]>();
	readonly dataset: Record<string, string> = {};
	className = ""; id = ""; textContent = ""; htmlFor = ""; label = ""; value = ""; type = ""; disabled = false; required = false; selected = false; hidden = false;
	onclick: (() => void) | null = null;
	constructor(readonly tag: string, text = "", value = "") { this.textContent = text; this.value = value; }
	append(...nodes: ModelEl[]): void { this.children.push(...nodes); }
	setAttribute(name: string, value: string): void { this.attrs.set(name, String(value)); }
	getAttribute(name: string): string | null { return this.attrs.get(name) ?? null; }
	removeAttribute(name: string): void { this.attrs.delete(name); }
	addEventListener(type: string, fn: () => void): void { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
	fire(type: string): void { for (const fn of this.listeners.get(type) ?? []) fn(); }
	all(): ModelEl[] { return this.children.flatMap((child) => [child, ...child.all()]); }
}
class ModelOption extends ModelEl { constructor(text: string, value: string) { super("option", text, value); } }

const MODEL_OPTIONS = [
	{ provider: "provider-a", id: "model-x", name: "Model X (A)" },
	{ provider: "provider-b", id: "model-x", name: "Model X (B)" },
	{ provider: "fake", id: "fake-1", name: "Fake 1" },
];

type ModelsState = { status: string; options: unknown[] | null; load: number };

/** renderEditorRow of app.js over the fake DOM, with the editor's collaborators as spies; commitEditor stores the next state like the page does. */
function modelRowRig(editor: ReturnType<typeof agents.editorState>, models: ModelsState) {
	registerStrings(mainStrings);
	const app = read("web/app.js");
	const commits: ReturnType<typeof agents.editorState>[] = [];
	const loads: number[] = [];
	const refreshes: string[] = [];
	const agentView = { load: 3, open: true, view: "editor", editor, models };
	const document = { createElement: (tag: string) => new ModelEl(tag) };
	const fns = appFunctions<{ renderEditorRow(row: unknown): ModelEl }>(app, ["renderEditorRow", "peSpan", "peButton"], {
		document, Option: ModelOption, t, agentView,
		commitEditor: (next: ReturnType<typeof agents.editorState>) => { commits.push(next); agentView.editor = next; },
		refreshEditorRow: (_wrap: ModelEl, name: string) => { refreshes.push(name); },
		peClearButton: () => new ModelEl("button", "clear"), renderSwitch: () => {}, renderSkillsControl: () => new ModelEl("div"), renderTargetsControl: () => new ModelEl("div"),
		widgetValue: agents.widgetValue, setField: agents.setField, editorRows: agents.editorRows, modelSelection: agents.modelSelection, modelSelectValue: agents.modelSelectValue,
		loadModelOptions: () => { loads.push(agentView.load); agentView.models = { status: "loading", options: null, load: agentView.load }; },
		refreshModelRows: () => { refreshes.push("rows"); },
		PROVIDER_LABELS: { "provider-a": "Provider A" },
	});
	const row = () => {
		const found = agents.editorRows(agentView.editor).find((r) => r.kind === "field" && r.name === "model");
		if (!found) throw new Error("model row missing");
		return found;
	};
	const render = () => {
		const wrap = fns.renderEditorRow(row());
		const select = wrap.all().find((el) => el.tag === "select");
		if (!select) throw new Error("model select missing");
		const status = wrap.all().find((el) => el.tag === "p" && el.className === "pe-skills-status") ?? null;
		return { wrap, select, status, retry: wrap.all().find((el) => el.tag === "button" && el.id === "pe-field-model-retry") ?? null, entries: select.children.filter((c) => c.tag === "option"), groups: select.children.filter((c) => c.tag === "optgroup").map((g) => [g.label, g.children.map((o) => [o.value, o.textContent])]) };
	};
	return { agentView, commits, loads, refreshes, render, app };
}

test("improvement 348 (A06): the model row is one select #pe-field-model over the header's provider groups with no provider text field; a choice commits the exact provider/id pair in one change, the empty entry clears it in one change, and the preview and draft requests never carry half a pair", () => {
	const fresh = agents.setField(agents.setField(agents.editorState({ registry: REGISTRY, draftId: "abcdefghijkl" }, "new"), "name", "요약가"), "description", "d");
	const rig = modelRowRig(fresh, { status: "ready", options: MODEL_OPTIONS, load: 3 });
	const first = rig.render();
	expect([first.select.id, first.select.className, first.select.disabled, first.select.value, first.status]).toEqual(["pe-field-model", "pe-input pe-select pe-model-select", false, "", null]);
	expect(first.wrap.dataset.field).toBe("model");
	expect(first.wrap.all().filter((el) => el.tag === "input" || el.tag === "textarea")).toEqual([]);
	expect(first.entries.map((o) => [o.value, o.textContent, o.disabled])).toEqual([["", "(상속)", false]]);
	expect(first.groups).toEqual([["Provider A", [["provider-a/model-x", "Model X (A)"]]], ["provider-b", [["provider-b/model-x", "Model X (B)"]]], ["fake", [["fake/fake-1", "Fake 1"]]]]);
	// The list of this editor load is already here: no second request.
	expect(rig.loads).toEqual([]);
	// Choosing the same id under each provider in turn: one commit per choice, the chosen provider's pair, both keys in the source.
	first.select.value = "provider-a/model-x";
	first.select.fire("change");
	expect([rig.commits.length, agents.fieldAt(rig.agentView.editor.own, "model")]).toEqual([1, { provider: "provider-a", modelId: "model-x" }]);
	first.select.value = "provider-b/model-x";
	first.select.fire("change");
	expect([rig.commits.length, agents.fieldAt(rig.agentView.editor.own, "model"), rig.refreshes]).toEqual([2, { provider: "provider-b", modelId: "model-x" }, ["model", "model"]]);
	expect(first.select.getAttribute("aria-invalid")).toBeNull();
	const pairLines = "model:\n  provider: provider-b\n  modelId: model-x\n";
	expect(frontmatter(agents.composeSource(rig.agentView.editor))).toContain(pairLines.trimEnd());
	expect(parseAgentDefinition(agents.composeSource(rig.agentView.editor)).fields.model).toEqual({ provider: "provider-b", modelId: "model-x" });
	// What the box and the autosave would send after each commit: both halves or none, never one.
	for (const state of rig.commits) {
		for (const body of [agents.previewRequest(state).body, agents.draftRequest(state).body]) {
			if (typeof body !== "string") throw new TypeError("request body missing");
			const payload: unknown = JSON.parse(body);
			if (typeof payload !== "object" || payload === null || !("source" in payload) || typeof payload.source !== "string") throw new TypeError("request source missing");
			const source = payload.source;
			expect(/^model:\n  provider: \S+\n  modelId: \S+$/m.test(source) || !/^model/m.test(source)).toBe(true);
		}
	}
	// Drawn again, the chosen entry is the selected one and the empty entry now clears; clearing is one commit that removes the override.
	const chosen = rig.render();
	expect([chosen.select.value, chosen.entries.map((o) => o.textContent)]).toEqual(["provider-b/model-x", ["(지우기)"]]);
	chosen.select.value = "";
	chosen.select.fire("change");
	expect([rig.commits.length, agents.fieldAt(rig.agentView.editor.own, "model"), rig.agentView.editor.touched.has("model")]).toEqual([3, undefined, true]);
	// A value the list does not carry is refused on the row and commits nothing.
	chosen.select.value = "ghost/ghost-9";
	chosen.select.fire("change");
	expect([rig.commits.length, chosen.select.getAttribute("aria-invalid"), chosen.wrap.all().find((el) => el.className === "pe-error")?.textContent]).toEqual([3, "true", "목록에 있는 모델을 고르세요"]);
	// The row asks for the list once when its editor load has none yet.
	rig.agentView.models = { status: "idle", options: null, load: -1 };
	const asking = rig.render();
	expect([rig.loads, asking.select.disabled, asking.status?.children.map((c) => c.textContent)]).toEqual([[3], true, ["모델 목록을 불러오는 중입니다…"]]);
	expect(rig.render().select.disabled).toBe(true);
	expect(rig.loads).toEqual([3]);
});

test("improvement 348 (A07): a failed, empty or loading model list disables the model select alone with a status line and retry, keeps the saved pair as a selected disabled entry and every other edit, and a pair outside the list or half of one is shown by its identity", () => {
	const source = "---\nname: 면접관\ndescription: d\nmodel:\n  provider: provider-b\n  modelId: model-x\n---\nbody\n";
	const detail = { id: "abcdef01", name: "면접관", source, registry: REGISTRY, fields: { name: "면접관", description: "d", model: { provider: "provider-b", modelId: "model-x" } }, origins: { name: "agent", description: "agent", model: "agent" }, defaultsFields: {} };
	const edited = agents.setField(agents.editorState(detail, "agent"), "description", "edited");
	for (const [models, state, text, retried] of [
		[{ status: "failed", options: null, load: 3 }, "failed", "모델 목록을 불러오지 못했습니다.", true],
		[{ status: "loading", options: null, load: 3 }, "loading", "모델 목록을 불러오는 중입니다…", false],
		[{ status: "ready", options: [], load: 3 }, "empty", "사용할 수 있는 모델이 없습니다.", true],
	] as const) {
		const rig = modelRowRig(edited, { ...models, options: models.options === null ? null : [...models.options] });
		const view = rig.render();
		expect([state, view.select.disabled, view.select.value, view.entries.map((o) => [o.value, o.textContent, o.disabled])]).toEqual([state, true, "saved", [["", "(지우기)", false], ["saved", "provider-b/model-x", true]]]);
		expect([state, view.groups, view.status?.children[0]?.textContent, view.select.getAttribute("aria-describedby"), view.status?.getAttribute("role")]).toEqual([state, [], text, "pe-field-model-status", "status"]);
		expect([state, view.retry !== null]).toEqual([state, retried]);
		if (view.retry) {
			view.retry.onclick?.();
			expect([state, rig.loads, rig.refreshes]).toEqual([state, [3], ["rows"]]);
		}
		// Nothing was committed: the saved pair and the edited description stay exactly as they were.
		expect([state, rig.commits, agents.fieldAt(rig.agentView.editor.own, "model"), rig.agentView.editor.own.description, rig.agentView.editor.dirty]).toEqual([state, [], { provider: "provider-b", modelId: "model-x" }, "edited", true]);
	}
	// A loaded list without the saved pair: choosing is open, the saved pair is a disabled selected entry that says it is not in the list.
	const ghostDetail = { ...detail, source: source.replace("provider-b", "ghost").replace("model-x", "ghost-9"), fields: { ...detail.fields, model: { provider: "ghost", modelId: "ghost-9" } } };
	const ghost = modelRowRig(agents.editorState(ghostDetail, "agent"), { status: "ready", options: MODEL_OPTIONS, load: 3 }).render();
	expect([ghost.select.disabled, ghost.select.value, ghost.entries.map((o) => [o.value, o.textContent, o.disabled]), ghost.groups.length, ghost.status]).toEqual([false, "saved", [["", "(지우기)", false], ["saved", "ghost/ghost-9 (목록에 없음)", true]], 3, null]);
	// Half a pair (a legacy entry) names its id and that it cannot be checked; choosing from the list replaces it with a whole pair in one commit.
	const halfDetail = { ...detail, source: "---\nname: 면접관\ndescription: d\nmodel:\n  modelId: model-x\n---\nbody\n", fields: { ...detail.fields, model: { modelId: "model-x" } } };
	const halfRig = modelRowRig(agents.editorState(halfDetail, "agent"), { status: "ready", options: MODEL_OPTIONS, load: 3 });
	const half = halfRig.render();
	expect([half.select.value, half.entries[1]?.textContent, half.entries[1]?.disabled]).toEqual(["saved", "?/model-x (확인 불가)", true]);
	half.select.value = "provider-a/model-x";
	half.select.fire("change");
	expect([halfRig.commits.length, agents.fieldAt(halfRig.agentView.editor.own, "model"), agents.validateEditor(halfRig.agentView.editor)]).toEqual([1, { provider: "provider-a", modelId: "model-x" }, []]);
	// Drawing the row never touches the state while the list is not ready, whatever the saved pair is.
	expect(modelRowRig(agents.editorState(halfDetail, "agent"), { status: "failed", options: null, load: 3 }).render().entries[1]?.textContent).toBe("?/model-x (확인 불가)");
});

test("improvement 348 (A07): the model list answer lands only on the editor load that asked; an editor opened meanwhile asks again and the late answer, success or failure, is dropped", async () => {
	const app = read("web/app.js");
	const held: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
	const requests: unknown[] = [];
	const agentApi = (request: unknown) => { requests.push(request); return new Promise((resolve, reject) => { held.push({ resolve, reject }); }); };
	const refreshed: string[] = [];
	const applied = { resolvers: [] as (() => void)[] };
	const agentView = { load: 5, open: true, editor: {}, models: { status: "idle", options: null as unknown[] | null, load: -1 } };
	const fns = appFunctions<{ loadModelOptions(): void }>(app, ["loadModelOptions"], {
		agentApi, agentView, refreshModelRows: () => { refreshed.push(`${agentView.models.status}:${(agentView.models.options?.[0] as { provider?: string } | undefined)?.provider ?? "-"}@${agentView.models.load}`); for (const resolve of applied.resolvers.splice(0)) resolve(); },
	});
	const nextRefresh = () => new Promise<void>((resolve) => applied.resolvers.push(resolve));
	fns.loadModelOptions();
	expect([agentView.models, requests]).toEqual([{ status: "loading", options: null, load: 5 }, [{ method: "GET", path: "/api/model" }]]);
	// Another editor opened before the answer: it asks for its own list.
	agentView.load = 6;
	fns.loadModelOptions();
	expect([agentView.models.load, held.length]).toEqual([6, 2]);
	// The late answer of load 5 is dropped; the answer of load 6 lands and redraws the row once.
	const landed = nextRefresh();
	held[0]!.resolve({ options: [{ provider: "stale", id: "s", name: "s" }] });
	held[1]!.resolve({ options: [{ provider: "fresh", id: "f", name: "f" }] });
	await landed;
	expect([agentView.models, refreshed]).toEqual([{ status: "ready", options: [{ provider: "fresh", id: "f", name: "f" }], load: 6 }, ["ready:fresh@6"]]);
	// The same for a failure: a late refusal does not mark the new editor's list failed, the current one does (and only the row is redrawn, no state is touched).
	agentView.load = 7;
	fns.loadModelOptions();
	agentView.load = 8;
	fns.loadModelOptions();
	const failed = nextRefresh();
	held[2]!.reject(Object.assign(new Error("요청이 거절됐습니다 (HTTP 503)"), { status: 503 }));
	held[3]!.reject(Object.assign(new Error("요청이 거절됐습니다 (HTTP 503)"), { status: 503 }));
	await failed;
	expect([agentView.models, refreshed.length, agentView.editor]).toEqual([{ status: "failed", options: null, load: 8 }, 2, {}]);
	// A late success after a failure of the current load does not revive it either.
	agentView.load = 9;
	fns.loadModelOptions();
	agentView.load = 10;
	fns.loadModelOptions();
	const settled = nextRefresh();
	held[5]!.reject(new Error("down"));
	await settled;
	expect([agentView.models, refreshed.length]).toEqual([{ status: "failed", options: null, load: 10 }, 3]);
	held[4]!.resolve({ options: [{ provider: "late", id: "l", name: "l" }] });
	// An answer without a list is an empty list, never a guess. Its chain was queued after the late success above, so when it lands that
	// success has run its course: one redraw for this load, none for the late one.
	agentView.load = 11;
	fns.loadModelOptions();
	const empty = nextRefresh();
	held[6]!.resolve({ current: null });
	await empty;
	expect([agentView.models, refreshed.length, refreshed.at(-1)]).toEqual([{ status: "ready", options: [], load: 11 }, 4, "ready:-@11"]);
});

test("improvement 348: both dictionaries carry the model row's status, retry, entry and refusal lines and app.js wires the row, the list loader and the row refresh", async () => {
	for (const lang of ["en", "ko"] as const) {
		for (const key of ["agents.model.loading", "agents.model.failed", "agents.model.empty", "agents.model.retry", "agents.model.keep", "agents.model.outside", "agents.model.partial", "agents.error.model.option", "agents.field.model.help", "agents.validation.model.pair"]) {
			expect([lang, key, typeof agentStrings[lang][key as keyof typeof agentStrings.en]]).toEqual([lang, key, "string"]);
		}
	}
	const app = read("web/app.js");
	const row = appFunction(app, "renderEditorRow");
	// The row commits through the one apply path (one setField per change) with the list-resolved pair, and asks for the list of its own editor load.
	expect(row).toContain('} else if (row.widget === "model-select") {');
	expect(row).toContain("if (agentView.models.load !== agentView.load) loadModelOptions();");
	expect(row).toContain("const chosen = modelSelectValue(agentView.models.options, input.value);");
	expect(row).toContain('apply(chosen.error ? input.value : chosen.value ?? "");');
	expect(row.split("commitEditor(setField(agentView.editor, row.name, result.value));").length - 1).toBe(1);
	expect(appFunction(app, "refreshModelRows")).toContain('#pe-form .pe-row[data-field="model"]');
	expect(appFunction(app, "loadModelOptions")).toContain('agentApi({ method: "GET", path: "/api/model" })');
	// The header's own selector is not touched by the editor's list: it keeps its own loader and change handler.
	expect(app).toContain("modelSelect.onchange = async () => {");
	// Given separate main and designated-conversation headers using the actual app code.
	const mainHeader = wireModelHeader(app, "main");
	const agentHeader = wireModelHeader(app, "agent-a");
	// When each header reads its own model state.
	await Promise.all([mainHeader.read(mainModel), agentHeader.read(scopedModel("agent-a"))]);
	// Then main keeps the no-query GET while the agent uses its scoped GET and designation.
	expect(mainHeader.requests.map(request => [request.url, request.init?.method ?? "GET"]))
		.toEqual([["/api/model", "GET"]]);
	expect(agentHeader.requests.map(request => [request.url, request.init?.method ?? "GET"]))
		.toEqual([["/api/model?conv=agent-a", "GET"]]);
	expect([mainHeader.select.value, mainHeader.select.disabled]).toEqual(["provider-a/model-x", false]);
	expect([agentHeader.select.value, agentHeader.select.disabled]).toEqual(["provider-b/model-x", true]);
});

for (const guard of GUARDS) test(`agent web guard: ${guard.name}`, async () => await guard.run(modules));
