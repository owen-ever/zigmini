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
	expect(app).not.toContain('input.type = "checkbox";');
	expect(app).toContain('input.setAttribute("role", "switch");\n\t\trenderSwitch(input, row.value === true);');
	expect(app).toContain("if (row.kind === \"forbidden\") {");
	expect(app).toContain('toggle.setAttribute("aria-disabled", "true");\n\ttoggle.disabled = true;');
	expect(app).toContain('toggle.setAttribute("aria-describedby", helpId);');
	expect(app).toContain('help.className = "pe-help";');
	expect(read("web/style.css")).toContain(".pe-note, .pe-help {");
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
	expect(state.body).toBe(agents.NEW_AGENT_BODY);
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

test("app.js draws the screens from web/agents.js: sidebar group, header badge rotating the session, dialog, events and the per-conversation slash list", () => {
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
	expect(app).toContain('agentEls.stale.onclick = () => send({ type: "conversation.rotate", conv: state.current });');
	expect(app).toContain("confirm.disabled = !deleteEnabled(deleteInput.value, editor.name);");
	expect(app).toContain("resetSlashCommands();\n\t}\n\tstate.current = id;");
	expect(app).toContain("if (conv !== state.current) return;\n\t\t\tslash.omo = list;");
	expect(app).toContain("if (result.removedConv && result.removedConv === state.current) selectConversation(\"main\");");
	expect(app).toContain("else if (result.restoredConv) selectConversation(result.restoredConv);");
	expect(app).toContain('agentApi({ method: "POST", path: sourceUploadPath(id), body: form })');
	expect(app).toContain("void loadAgents();\n\t\t\tselectConversation(");
	expect(app).toContain('agentView.editor = editorState({ registry: defaults.registry }, "new");');
	expect(app).toContain("const result = widgetValue(row, raw);");
	const css = read("web/style.css");
	for (const selector of [".agent-group {", ".agent-list li .agent-run {", ".agent-head {", ".agent-stale {", ".agents-card {", ".pe-row {", ".pe-origin {", ".pe-delete {", ".pe-files {"]) expect(css).toContain(selector);
	expect(css).toContain("@media (max-width: 640px) {\n\t.agent-head-name { max-width: 120px; }\n\t.pe-row { grid-template-columns: 1fr; }");
	expect(css).toContain(".agents-body .text-btn, .agent-stale, .pe-clear { min-height: 44px; }");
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
