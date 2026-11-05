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
import * as profile from "../../web/profile.js";
import { GUARDS } from "./agent-web.guards.ts";
import { fixture as apiFixture, load as loadApi } from "./agent-api.guards.ts";
import { agentRow, FakeEl, systemRow } from "./profile-web.guards.ts";
import { appFunction, appFunctions } from "./settings-i18n-web.guards.ts";

// The expectations below are the Korean texts; English uses the same keys.
setLanguage("ko");

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const modules = { agents, hub: async () => ({ allowedAgentCommands }) };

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
	// Every registry row but the hidden schema row is drawn; a forbidden row is drawn read-only (agent-ux todo 8).
	expect(rows.map((r) => r.name)).toEqual(registry.filter((f) => f.name !== "schema").map((f) => f.name));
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
	// The on/off rows and the prohibited rows never use a checkbox; the only checkboxes are the multi-select skills list (todo 10).
	const toggleBranch = appFunction(app, "renderEditorRow").split("renderSkillsControl(")[0]!;
	expect(toggleBranch).not.toContain('input.type = "checkbox";');
	expect(appFunction(app, "renderForbiddenRow")).not.toContain("checkbox");
	expect(app.split('input.type = "checkbox";').length - 1).toBe(1);
	expect(appFunction(app, "renderSkillsControl")).toContain('input.type = "checkbox";');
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

test("agent-ux todo 11: the create screen autosaves a draft through a trailing debounce on an injected scheduler, the create request carries the draft id, and a draft reopens into the editor", () => {
	// A fake scheduler: timers are queued and fired by the test, so call counts are exact without fake timers or sleeps.
	const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
	const saved: string[] = [];
	const autosave = agents.createDraftAutosave<string>((state) => { saved.push(state); }, {
		delayMs: 1500, setTimer: (fn, ms) => { timers.push({ fn, ms, cleared: false }); return timers.length - 1; }, clearTimer: (handle) => { timers[handle as number]!.cleared = true; },
	});
	const fire = (index: number) => { const timer = timers[index]!; if (!timer.cleared) timer.fn(); };
	autosave.touch("s1");
	autosave.touch("s2");
	autosave.touch("s3");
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
	autosave.touch("s4");
	expect(autosave.flush()).toBe(true);
	expect(saved).toEqual(["s3", "s4"]);
	expect(timers[3]!.cleared).toBe(true);
	fire(3);
	expect(saved).toEqual(["s3", "s4"]);
	// stop drops a pending state without saving it.
	autosave.touch("s5");
	autosave.stop();
	expect(autosave.pending).toBe(false);
	fire(4);
	expect(saved).toEqual(["s3", "s4"]);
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
	expect(app).toContain("const draftAutosave = createDraftAutosave(saveDraft);");
	expect(appFunction(app, "saveDraft")).toContain("agentApi(draftRequest(state, state.draftFiles ?? []))");
	expect(appFunction(app, "renderAgentList")).toContain('t("agents.draft.open", { count: drafts.length })');
	expect(appFunction(app, "showAgentView")).toContain('editorState({ registry: defaults.registry, source: draft?.source, draftId: draft?.id ?? newDraftId(), defaultsFields: defaults.fields }, "new")');
	expect(appFunction(app, "saveAgentEditor")).toContain("draftAutosave.stop();");
	expect(appFunction(app, "closeAgents")).toContain("draftAutosave.flush();");
	expect(read("web/style.css")).toContain(".pe-draft-status {");
});

test("agent-ux todo 11 fix (gate review B1, B2): one autosave request on the wire and the latest state after it, a stale answer leaves the status line alone, creation waits for the wire before its request, and a closed draft is said so without losing the text", async () => {
	// A fake scheduler and deferred answers give explicit reply ordering: no sleeps, no fake timers.
	const timers: { fn: () => void; cleared: boolean }[] = [];
	const fire = () => { for (const timer of timers.filter((timer) => !timer.cleared)) { timer.cleared = true; timer.fn(); } };
	const wire: { state: string; resolve: () => void; reject: (error: Error) => void }[] = [];
	const states = () => wire.map((request) => request.state);
	const autosave = agents.createDraftAutosave<string>((state) => new Promise<void>((resolve, reject) => { wire.push({ state, resolve, reject }); }), {
		delayMs: 1500, setTimer: (fn) => { timers.push({ fn, cleared: false }); return timers.length - 1; }, clearTimer: (handle) => { timers[handle as number]!.cleared = true; },
	});
	// B1: A goes out; B's quiet period ends while A is still on the wire, so B waits and goes out after A answered (the server ends with B).
	autosave.touch("A");
	fire();
	expect(states()).toEqual(["A"]);
	autosave.touch("B");
	fire();
	expect(states()).toEqual(["A"]);
	expect(autosave.pending).toBe(true);
	wire[0]!.resolve();
	await autosave.idle;
	expect(states()).toEqual(["A", "B"]);
	expect(autosave.pending).toBe(false);
	// A refused answer frees the wire the same way.
	autosave.touch("C");
	fire();
	expect(states()).toEqual(["A", "B"]);
	wire[1]!.reject(new Error("413"));
	await autosave.idle;
	expect(states()).toEqual(["A", "B", "C"]);
	// A change while a state waits behind the wire supersedes it and restarts the quiet period: only the newest goes out, after its own timer.
	autosave.touch("D");
	fire();
	autosave.touch("E");
	wire[2]!.resolve();
	await autosave.idle;
	expect(states()).toEqual(["A", "B", "C"]);
	fire();
	expect(states()).toEqual(["A", "B", "C", "E"]);
	// flush while a request is on the wire queues the state behind it.
	autosave.touch("F");
	expect(autosave.flush()).toBe(true);
	expect(states()).toEqual(["A", "B", "C", "E"]);
	wire[3]!.resolve();
	await autosave.idle;
	expect(states()).toEqual(["A", "B", "C", "E", "F"]);
	// B2: stop() drops what waits and resolves only once the wire is clear; nothing goes out after it, and the controller works again afterwards.
	autosave.touch("G");
	fire();
	let stopped = false;
	const stopping = autosave.stop().then(() => { stopped = true; });
	expect(autosave.pending).toBe(false);
	await Promise.resolve();
	expect(stopped).toBe(false);
	wire[4]!.resolve();
	await stopping;
	expect(states()).toEqual(["A", "B", "C", "E", "F"]);
	await autosave.stop();
	autosave.touch("H");
	fire();
	expect(states()).toEqual(["A", "B", "C", "E", "F", "H"]);
	wire[5]!.resolve();
	await autosave.idle;
	// A save that answers at once (no promise) never holds the wire: the next state goes out as soon as its own timer fires.
	const plain: string[] = [];
	const plainTimers: (() => void)[] = [];
	const sync = agents.createDraftAutosave<string>((state) => { plain.push(state); }, { delayMs: 1500, setTimer: (fn) => plainTimers.push(fn) - 1, clearTimer: () => {} });
	sync.touch("x");
	plainTimers[0]!();
	sync.touch("y");
	plainTimers[1]!();
	expect(plain).toEqual(["x", "y"]);
	expect(sync.pending).toBe(false);
	// app.js saveDraft: the status line belongs to the open editor's draft; a 409 draft_closed shows its line, keeps the text and ends the autosave of that id.
	registerStrings(mainStrings);
	const app = read("web/app.js");
	const statusEl = { textContent: "", className: "" };
	const paths: string[] = [];
	let answer: () => Promise<unknown> = async () => ({});
	const view: { editor: (ReturnType<typeof agents.editorState> & { draftFiles?: unknown }) | null } = { editor: null };
	const { saveDraft } = appFunctions<{ saveDraft: (state: unknown) => Promise<void> }>(app, ["saveDraft", "setDraftStatus"], {
		t, agentApi: async (request: { path: string }) => { paths.push(request.path); return answer(); }, draftRequest: agents.draftRequest, uiLocale: () => "ko", agentView: view,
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
	const createView = { editor: named, drafts: [{ id: "xxxxxxxxxxxx", name: "면접관", updatedAt: "" }, { id: "zzzzzzzzzzzz", name: null, updatedAt: "" }] };
	const { saveAgentEditor } = appFunctions<{ saveAgentEditor: () => Promise<void> }>(app, ["saveAgentEditor"], {
		agentView: createView, validateEditor: agents.validateEditor, unchangedSource: agents.unchangedSource, showAgentStatus: () => {}, t, saveRequest: agents.saveRequest,
		editorState: agents.editorState, receiveAgentUpdate: () => {}, systemLine: () => {}, saveOutcome: agents.saveOutcome, renderAgentEditor: () => {}, saveErrorLine: agents.saveErrorLine,
		document: { getElementById: () => null },
		agentApi: async (request: { method: string; body?: string }) => { order.push(`${request.method} draftId=${JSON.parse(request.body ?? "{}").draftId}`); return { id: "abcdef01", name: "면접관", convId: "c1" }; },
		draftAutosave: { stop: () => { order.push("stop"); return clear; } },
		closeAgents: () => { order.push("close"); },
	});
	const creating = saveAgentEditor();
	await Promise.resolve();
	expect(order).toEqual(["stop"]);
	release();
	await creating;
	expect(order).toEqual(["stop", "POST draftId=xxxxxxxxxxxx", "close"]);
	expect(createView.drafts.map((draft) => draft.id)).toEqual(["zzzzzzzzzzzz"]);
});

test("agent-ux todo 12: the can/cannot box follows the merged values (web on/off x notify on/off), counts the allowed skills, and app.js draws it under the note and refreshes it on every change", () => {
	const keys = (merged: Record<string, unknown>) => { const result = agents.capabilities(merged); return { can: result.can.map((item) => item.key), cannot: result.cannot.map((item) => item.key) }; };
	expect(keys({ tools: { web: true }, notify: true, skills: ["a", "b"] })).toEqual({ can: ["read", "write", "history", "ask", "web", "skills", "notify"], cannot: ["shell", "source", "outside", "works", "others"] });
	expect(keys({ tools: { web: true }, notify: false, skills: ["a"] })).toEqual({ can: ["read", "write", "history", "ask", "web", "skills"], cannot: ["shell", "source", "outside", "works", "others"] });
	expect(keys({ tools: { web: false }, notify: true, skills: ["a"] })).toEqual({ can: ["read", "write", "history", "ask", "skills", "notify"], cannot: ["shell", "source", "outside", "works", "others", "web"] });
	expect(keys({ tools: { web: false }, notify: false, skills: [] })).toEqual({ can: ["read", "write", "history", "ask"], cannot: ["shell", "source", "outside", "works", "others", "web", "skills"] });
	expect(keys({})).toEqual(keys({ tools: { web: false }, notify: false, skills: [] }));
	// Texts: the skill count and names, the no-skills line, and a tooltip on every item, in both languages.
	const two = agents.capabilities({ tools: { web: true }, notify: true, skills: ["ulw-research", "browser"] });
	expect(two.can.find((item) => item.key === "skills")?.text).toBe("허용 스킬 2개: ulw-research, browser");
	expect(agents.capabilities({ skills: [] }).cannot.find((item) => item.key === "skills")?.text).toBe("스킬 사용 (허용 스킬 없음)");
	expect(two.can.find((item) => item.key === "write")?.text).toBe("outputs/·notes/·MEMORY.md 쓰기");
	expect(two.cannot.find((item) => item.key === "shell")?.text).toBe("셸·코드 실행");
	for (const item of [...two.can, ...two.cannot]) { expect(item.text.trim().length).toBeGreaterThan(0); expect(item.tip.trim().length).toBeGreaterThan(0); }
	setLanguage("en");
	try {
		const en = agents.capabilities({ tools: { web: false }, notify: false, skills: [] });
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
	expect(agents.previewState({ status: "loading", fields: null }, { valid: true, fields: { tools: { web: true } }, origins: {} })).toEqual(ready);
	expect(agents.previewState(ready, { valid: false, error: "invalid_agent_definition", field: "frontmatter" })).toEqual({ status: "unavailable", fields: null });
	for (const answer of [null, undefined, "x", { valid: "true", fields: {} }, { valid: true }, { valid: true, fields: "x" }]) {
		expect(agents.previewState(ready, answer)).toEqual(ready);
		expect(agents.previewState({ status: "loading", fields: null }, answer)).toEqual({ status: "unavailable", fields: null });
		expect(agents.previewState({ status: "unavailable", fields: null }, answer)).toEqual({ status: "unavailable", fields: null });
	}
	expect([agents.PREVIEW_PATH, agents.PREVIEW_DELAY_MS]).toEqual(["/api/agents/preview", 300]);
	for (const language of ["ko", "en"] as const) for (const key of ["agents.cap.title", "agents.cap.can", "agents.cap.cannot", "agents.cap.loading", "agents.cap.unavailable"]) expect(typeof mainStrings[language][key]).toBe("string");
	expect(mainStrings.ko["agents.cap.unavailable"]).toBe("설정을 읽을 수 없어 미리 볼 수 없습니다.");
	// app.js: the box is drawn from the preview state; every change touches the preview controller (the draft autosave's scheduler); no permission is computed in the browser.
	const app = read("web/app.js");
	expect(app).toContain("const capabilityPreview = createDraftAutosave(requestPreview, { delayMs: PREVIEW_DELAY_MS });");
	expect(appFunction(app, "commitEditor")).toContain("capabilityPreview.touch(next);");
	const box = appFunction(app, "renderCapabilities");
	expect(box).toContain("capabilities(preview.fields)");
	expect(box).toContain('box.id = "pe-capabilities";');
	expect(box).toContain('li.setAttribute("data-tip-keep", "");\n\t\t\tli.setAttribute("data-tip", item.tip);');
	expect(box).toContain('t(preview.status === "loading" ? "agents.cap.loading" : "agents.cap.unavailable")');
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
	const keys = (fields: Record<string, unknown>) => { const result = agents.capabilities(fields); return { can: result.can.map((item) => item.key), cannot: result.cannot.map((item) => item.key) }; };
	const m = await loadApi(join(ROOT, "src"));
	await apiFixture(m, async ({ api, files, hub }) => {
		const json = { "content-type": "application/json" };
		const send = async (req: { method: string; path: string; headers?: Record<string, string>; body?: string }) => { const res = await api.handle(new Request(`http://fixture.invalid${req.path}`, { method: req.method, headers: req.headers, body: req.body }), true); return { status: res.status, body: await res.json() }; };
		const detailOf = async (id: string) => (await send({ method: "GET", path: `/api/agents/${id}` })).body;
		const shown = async (state: State) => agents.previewState({ status: "loading", fields: null }, (await send(agents.previewRequest(state))).body);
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
	const fns = appFunctions<{ requestPreview: (state: unknown) => Promise<void>; renderCapabilities: () => Node; refreshCapabilities: () => void }>(app, ["requestPreview", "renderCapabilities", "refreshCapabilities"],
		{ agentView, agentApi, document, t, capabilities: agents.capabilities, previewRequest: agents.previewRequest, previewState: agents.previewState });
	const state = (body: string) => agents.setBody(agents.editorState({ registry: REGISTRY, draftId: "abcdefghijkl" }, "new"), body);
	const source = (body: string) => agents.composeSource(state(body));
	const caps = (box: Node) => ({ busy: box.getAttribute("aria-busy"), state: box.dataset.state, line: box.find("pe-cap-line").map((node) => node.textContent), can: box.find("pe-cap can").flatMap((column) => column.children[1]!.children.map((li) => li.dataset.cap)) });
	// Before the first answer the box says it is checking.
	expect(caps(fns.renderCapabilities())).toEqual({ busy: "true", state: "loading", line: ["할 수 있는 일을 확인하는 중입니다…"], can: [] });
	// Two requests in flight (the controller never lets this happen, but the sequence rule holds anyway): the older answer is dropped, the newer applied.
	const first = fns.requestPreview(state("A\n"));
	const second = fns.requestPreview(state("B\n"));
	answers.get(source("A\n"))!.resolve({ valid: true, fields: { tools: { web: true } }, origins: {} });
	await first;
	expect([agentView.preview.status, agentView.preview.seq, boxes.length]).toEqual(["loading", 2, 0]);
	answers.get(source("B\n"))!.resolve({ valid: true, fields: { notify: true }, origins: {} });
	await second;
	expect([agentView.preview.status, agentView.preview.fields, agentView.preview.pending, boxes.length]).toEqual(["ready", { notify: true }, false, 1]);
	expect(caps(boxes[0]!)).toMatchObject({ busy: "false", state: "ready", line: [], can: ["read", "write", "history", "ask", "notify"] });
	// While a newer request is on the wire the last valid answer stays, marked busy: the request marks it itself, since the controller sends a queued
	// state right after an answer cleared the mark. A failed request keeps the last valid answer too.
	const third = fns.requestPreview(state("C\n"));
	expect([agentView.preview.pending, agentView.preview.fields, busy.at(-1)]).toEqual([true, { notify: true }, "aria-busy=true"]);
	expect(caps(fns.renderCapabilities())).toMatchObject({ busy: "true", state: "ready", can: ["read", "write", "history", "ask", "notify"] });
	answers.get(source("C\n"))!.reject(Object.assign(new Error("network down"), { network: true }));
	await third;
	expect([agentView.preview.status, agentView.preview.fields, agentView.preview.pending, boxes.length]).toEqual(["ready", { notify: true }, false, 2]);
	// Text the gateway refuses shows the line instead of the old columns.
	const fourth = fns.requestPreview(state("D\n"));
	answers.get(source("D\n"))!.resolve({ valid: false, error: "invalid_agent_definition", field: "frontmatter" });
	await fourth;
	expect(caps(boxes[2]!)).toEqual({ busy: "false", state: "unavailable", line: ["설정을 읽을 수 없어 미리 볼 수 없습니다."], can: [] });
	// An answer for an editor that was closed or replaced meanwhile (the load moved on) changes nothing.
	const fifth = fns.requestPreview(state("E\n"));
	agentView.load += 1;
	answers.get(source("E\n"))!.resolve({ valid: true, fields: { tools: { web: true } }, origins: {} });
	await fifth;
	expect([agentView.preview.status, boxes.length]).toEqual(["unavailable", 3]);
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
	expect(saveFn).toContain('showAgentStatus(t(!outcome.changed ? "agents.saved.unchanged" : outcome.stale ? "agents.saved" : "agents.saved.next"), "ok");');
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
	expect(rows[3]).toEqual({ path: "source/resume.md", type: "file", size: 1200, depth: 1, name: "resume.md", label: "1.2KB", source: true });
	expect(rows[1]).toMatchObject({ type: "directory", label: "폴더", depth: 1, source: false });
	expect(agents.fileRows(undefined)).toEqual([]);
});

test("the gateway's command list for an agent conversation drops skills outside the allowlist and keeps the rest", () => {
	const hub = read("src/hub.ts");
	expect(hub).toContain("const visible = conv.agentId ? allowedAgentCommands(commands, this.agentSkills(conv.agentId)) : commands;");
	expect(hub).toContain("mergeAgentDefinition(files.read(agentId), files.readDefaults()).fields.skills");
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
	expect(html).toContain('<aside class="settings agents" id="agents" role="dialog" aria-labelledby="agents-title" hidden>');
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
	expect(app).toContain('case "agent.applied":\n\t\t\tagentState.list = applyAgentApplied(agentState.list, e.conv, e.data);');
	// Bug 283 (agent-ux todo 20): the header status has no click handler; the new-session button rotates after its own question.
	expect(app).not.toContain("agentEls.stale.onclick");
	expect(app).toContain('$("rotate-session").onclick = () => {\n\tif (!confirm(t(staleNotice(headerView(currentConversation(), agentState.list)).confirmKey))) return;\n\tsend({ type: "conversation.rotate", conv: state.current });\n};');
	expect(app).toContain("confirm.disabled = !deleteEnabled(deleteInput.value, editor.name);");
	expect(app).toContain("resetSlashCommands();\n\t}\n\tstate.current = id;");
	expect(app).toContain("if (conv !== state.current) return;\n\t\t\tslash.omo = list;");
	expect(app).toContain("if (result.removedConv && result.removedConv === state.current) selectConversation(\"main\");");
	expect(app).toContain("else if (result.restoredConv) selectConversation(result.restoredConv);");
	expect(app).toContain('agentApi({ method: "POST", path: sourceUploadPath(id), body: form })');
	expect(app).toContain("void loadAgents();\n\t\t\tselectConversation(");
	expect(app).toContain('editorState({ registry: defaults.registry, source: draft?.source, draftId: draft?.id ?? newDraftId(), defaultsFields: defaults.fields }, "new")');
	expect(app).toContain("const result = widgetValue(row, raw);");
	const css = read("web/style.css");
	for (const selector of [".agent-group {", ".agent-list li .agent-run {", ".agent-head {", ".agent-stale {", ".agents-card {", ".pe-row {", ".pe-origin {", ".pe-delete {", ".pe-files {"]) expect(css).toContain(selector);
	expect(css).toContain("@media (max-width: 640px) {\n\t.agent-head-name { max-width: 120px; }\n\t.pe-row { grid-template-columns: 1fr; }");
	expect(css).toContain(".agents-body .text-btn, .pe-clear { min-height: 44px; }");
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
	expect(html).toContain('<button class="text-btn" id="rotate-session" data-tip-keep data-i18n="head.newSession" data-i18n-tip="head.newSession.tip">');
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
	// The stylesheet: the highlighted button (warning border and fill, ↻) and the explanation's phone form.
	expect(css).toContain(".text-btn.attention { box-shadow: inset 0 0 0 1px var(--warn); background: var(--warn-soft); color: var(--warn); font-weight: 600; }");
	expect(css).toContain('.text-btn.attention::before { content: "\\21BB"; margin-right: 4px; }');
	expect(css).toContain(".agent-stale-status { display: flex; flex-direction: column;");
	expect(css).toContain(".agent-stale-hint.short { display: none; }");
	expect(css).toMatch(/@media \(max-width: 640px\) \{[\s\S]*\n\t\.agent-stale-status \{ flex-direction: row;[^\n]*\n\t\.agent-stale-hint \{ display: none; \}\n\t\.agent-stale-hint\.short \{ display: inline; \}\n/);
	// The list rows of the agents dialog keep their small pill (.agent-stale); nothing with that class is a control any more.
	expect(css).not.toContain(".agent-stale:hover");
	expect(css).not.toContain(".agent-stale:focus-visible");
});

test("the registry's thinking options are the engine's levels and the origin labels name the three sources", () => {
	expect([...agents.THINKING_LEVELS]).toEqual(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
	expect(agents.editorFields(REGISTRY).find((f) => f.name === "thinking")?.options).toBe(agents.THINKING_LEVELS);
	expect(agents.ORIGIN_LABELS).toEqual({ package: "패키지 기본값", defaults: "공통", agent: "에이전트", none: "값 없음" });
	expect(agents.topLevelKeys(REGISTRY)).toEqual(["schema", "name", "description", "icon", "model", "thinking", "skills", "tools", "notify", "rules", "memory"]);
	expect(agents.packageDefaults(REGISTRY)).toEqual({ schema: 1, skills: [], tools: { web: false }, notify: false, rules: { gateway: true, install: true }, memory: { maxBytes: 8192 } });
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
	expect(read("web/style.css")).toContain(".bot-avatar, .agent-avatar { font-size: 18px; line-height: 1; }");
});

test("agent-ux todo 19 fix (bug 284): agent metadata that arrives after the transcript, or changed on a reconnect refresh, repaints the open conversation's rows and reference labels", async () => {
	const app = read("web/app.js");
	const conversations = [
		{ id: "main", title: "main", threadId: null, createdAt: "", agentId: null },
		{ id: "c1", title: "면접관", threadId: null, createdAt: "", agentId: "abcdef01" },
	];
	const state = { conversations, current: "c1" };
	const agentState: { list: unknown[]; loaded: boolean } = { list: [], loaded: false };
	let answer: Record<string, unknown>[] = [];
	const calls = { group: 0, header: 0, profile: 0, list: 0 };
	const rows = [agentRow("면접관"), systemRow("안내"), agentRow("면접관")];
	for (const row of [rows[0]!, rows[2]!]) row.querySelector(".bot-avatar")!.textContent = "면";
	const label = new FakeEl("span");
	label.textContent = "면접관";
	const document = { querySelectorAll: (selector: string) => (selector === ".msg:not(.mine)" ? rows : selector === '[data-role="assistant"]' ? [label] : []) };
	// The real loadAgents, repaintSpeaker, speaker and currentConversation of app.js over the real speakerView and row painters; the DOM is the painted rows above.
	const fns = appFunctions<{ loadAgents: () => Promise<void>; speaker: () => agents.SpeakerView }>(app, ["loadAgents", "repaintSpeaker", "speaker", "currentConversation"], {
		agentApi: async () => answer, AGENTS_PATH: "/api/agents", agentState, state, agentName: "지그", bubbleIconUrl: () => "zigmini-profile.svg",
		speakerView: agents.speakerView, nameAgentRows: profile.nameAgentRows, iconAgentRows: profile.iconAgentRows, document,
		renderAgentGroup: () => calls.group++, renderAgentHeader: () => calls.header++, renderAgentProfile: () => calls.profile++, renderAgentList: () => calls.list++,
		agentView: { open: false, view: "list" }, console: { warn: () => {} },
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

for (const guard of GUARDS) test(`agent web guard: ${guard.name}`, async () => await guard.run(modules));
