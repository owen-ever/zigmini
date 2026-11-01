import { expect, test } from "bun:test";
import { YAML } from "bun";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import * as personas from "../../web/personas.js";
import { PERSONA_FIELDS as GATEWAY_FIELDS, registryMetadata, type PersonaField } from "../../src/persona/fields.ts";
import { mergePersonaDefinition, parsePersonaDefinition, PersonaDefinitionError } from "../../src/persona/definition.ts";
import { allowedPersonaCommands } from "../../src/hub.ts";
import { GUARDS } from "./persona-web.guards.ts";

// The expectations below are the Korean texts; English uses the same keys.
setLanguage("ko");

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const modules = { personas, hub: async () => ({ allowedPersonaCommands }) };

const frontmatter = (source: string) => /^---\n([\s\S]*?)\n---\n/.exec(source)?.[1] ?? "";
/** The registry as the API sends it (the detail and defaults answers call the same function). */
const REGISTRY = registryMetadata();

test("editor fields come from the registry the gateway sends: a new registry row renders as a widget without a web change", () => {
	const added: PersonaField[] = [
		{ name: "greeting", type: "string", default: "안녕", required: false, merge: "replace", applies: "extension", widget: "text", forbidden: false },
		{ name: "limits", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false },
		{ name: "limits.turns", type: "integer", default: 20, required: false, merge: "replace", applies: "extension", widget: "number", forbidden: false },
		{ name: "limits.raw", type: "boolean", default: undefined, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: true },
	];
	// The same function the API answers with, given one more registry row; web/personas.js is not changed for it.
	const registry = registryMetadata([...GATEWAY_FIELDS, ...added]);
	const source = "---\nname: 면접관\ndescription: d\nlimits:\n  turns: 3\n---\nbody\n";
	const state = personas.editorState({ id: "abcdef01", name: "면접관", source, registry, fields: { name: "면접관", description: "d", greeting: "안녕", limits: { turns: 3 } }, origins: { name: "persona", description: "persona", limits: "persona", "limits.turns": "persona" } }, "persona");
	const rows = personas.editorRows(state);
	expect(rows.map((r) => r.name)).toEqual(registry.filter((f) => !f.forbidden).map((f) => f.name));
	expect(rows.find((r) => r.name === "greeting")).toEqual({ kind: "field", name: "greeting", label: "greeting", help: "", widget: "text", type: "string", required: false, value: "안녕", own: false, origin: "package", originLabel: "패키지 기본값", clearable: false, unparsed: false });
	expect(rows.find((r) => r.name === "limits")).toEqual({ kind: "group", name: "limits", label: "limits", help: "" });
	expect(rows.find((r) => r.name === "limits.turns")).toMatchObject({ kind: "field", widget: "number", value: 3, own: true, origin: "persona", clearable: true });
	expect(state.unknownRaw).toBe("");
	// The new rows take part in editing, saving and pre-validation like every registry row.
	const turns = rows.find((r) => r.kind === "field" && r.name === "limits.turns");
	expect(turns && turns.kind === "field" ? personas.widgetValue(turns, " 7 ") : null).toEqual({ value: 7 });
	const edited = personas.setField(personas.setField(state, "greeting", "hi"), "limits.turns", 7);
	const saved = personas.composeSource(edited);
	expect(saved).toBe("---\nname: 면접관\ndescription: d\ngreeting: hi\nlimits:\n  turns: 7\n---\nbody\n");
	expect(parsePersonaDefinition(saved).fields).toEqual({ name: "면접관", description: "d", greeting: "hi", limits: { turns: 7 } });
	expect(personas.validateEditor(personas.setField(state, "limits.raw", true)).map((e) => e.name)).toEqual(["limits.raw"]);
	// Without the extra rows the gateway's registry decides: the same key is unknown and stays raw YAML.
	const plain = personas.editorState({ id: "abcdef01", name: "면접관", source, registry: REGISTRY, fields: {}, origins: {} }, "persona");
	expect(plain.unknownRaw).toBe("limits:\n  turns: 3\n");
	expect(personas.editorRows(plain).some((r) => r.name === "limits" || r.name === "limits.turns")).toBe(false);
	// Every production row has a Korean label; the forbidden rows are sent marked and never drawn.
	for (const field of personas.editorFields(REGISTRY)) expect(field.label).not.toBe(field.name);
	expect(REGISTRY.filter((f) => f.forbidden).map((f) => f.name)).toEqual(["tools.bash", "tools.eval"]);
	expect(personas.editorRows(plain).some((r) => r.name === "tools.bash" || r.name === "tools.eval")).toBe(false);
});

test("the YAML subset reader returns what the gateway's YAML writes for registry-shaped definitions", () => {
	const shapes = [
		{ schema: 1, name: "면접관", description: "공고 회사의 면접관 역할", icon: "🎯", model: { provider: "anthropic", modelId: "claude-sonnet-x" }, thinking: "medium", skills: ["ulw-research", "a b"], tools: { web: true }, notify: false, rules: { gateway: true, install: false }, memory: { maxBytes: 8192 }, extra: { nested: [1, 2, { x: "y: z" }] }, weird: "true", num: "123", empty: "", quoted: 'he said "hi" #not comment', list: [], obj: {} },
		{ name: "a", description: "multi\nline\ntext", skills: [], tools: {}, n: null, neg: -3, f: 1.5, b: false, s: "it's", s2: "with 'quotes' and \"double\"", s3: "- dash", s4: "# hash", s5: "colon: here", s6: " leading space", s7: "trailing ", uni: "한글\t탭" },
		{ name: "deep", description: "d", m: { a: { b: { c: [{ d: 1 }, [2, 3], "e"] } } } },
	];
	for (const shape of shapes) {
		expect(personas.parseYaml(YAML.stringify(shape, null, 2))).toEqual(shape);
		const emitted = Object.entries(shape).map(([key, value]) => personas.emitEntry(key, value)).join("");
		expect(YAML.parse(emitted)).toEqual(shape);
		expect(personas.parseYaml(emitted)).toEqual(shape);
	}
});

test("a hand-written definition splits into entries, round-trips byte for byte when untouched, and saves what the gateway accepts after edits", () => {
	const source = [
		"---", "# leading comment", "schema: 1", "name: 면접관   # trailing comment", 'description: "공고 회사의 면접관 역할로 모의 면접"',
		"model: { provider: anthropic, modelId: claude-sonnet-x }", "skills: [ulw-research, 'quoted skill']", "tools:", "  web: true",
		"rules: { gateway: true, install: true }", "memory: { maxBytes: 8192 }", "custom_key: some value", "other:", "  - a", "  - b: 1", "    c: 2",
		"block: |", "  line one", "  line two", "---", "너는 면접관이다.", "",
	].join("\n");
	const state = personas.editorState({ id: "abcdef01", name: "면접관", source, registry: REGISTRY, fields: {}, origins: {} }, "persona");
	expect(personas.splitSource(source).entries.map((e) => e.key)).toEqual(["schema", "name", "description", "model", "skills", "tools", "rules", "memory", "custom_key", "other", "block"]);
	expect(state.unknownRaw).toBe("custom_key: some value\nother:\n  - a\n  - b: 1\n    c: 2\nblock: |\n  line one\n  line two\n");
	expect([...state.unparsed]).toEqual([]);
	expect(personas.composeSource(state)).toBe(source);
	let edited = personas.setField(state, "tools.web", false);
	edited = personas.setField(edited, "name", "면접관 2: 심화");
	edited = personas.setField(edited, "skills", ["x", "true", "1", "a, b"]);
	const saved = personas.composeSource(edited);
	const definition = parsePersonaDefinition(saved);
	expect(definition.fields).toEqual({ ...(YAML.parse(frontmatter(source)) as Record<string, unknown>), tools: { web: false }, name: "면접관 2: 심화", skills: ["x", "true", "1", "a, b"] });
	expect(definition.body).toBe("너는 면접관이다.\n");
	expect(saved).toContain("custom_key: some value\nother:\n  - a\n");
});

test("a known entry the reader cannot parse is kept verbatim until the user changes that field", () => {
	const source = "---\nname: &anchor 면접관\ndescription: d\n---\nbody\n";
	const state = personas.editorState({ id: "abcdef01", name: "면접관", source, registry: REGISTRY, fields: { name: "면접관", description: "d" }, origins: { name: "persona", description: "persona" } }, "persona");
	expect([...state.unparsed]).toEqual(["name"]);
	expect(state.own.name).toBeUndefined();
	const row = personas.editorRows(state).find((r) => r.kind === "field" && r.name === "name");
	expect(row && row.kind === "field" ? [row.value, row.unparsed, row.origin] : null).toEqual(["면접관", true, "persona"]);
	expect(personas.composeSource(state)).toBe(source);
	const fixed = personas.setField(state, "name", "면접관");
	expect(personas.composeSource(fixed)).toBe("---\nname: 면접관\ndescription: d\n---\nbody\n");
});

test("a new persona composes a definition the gateway accepts and merges with its registry defaults", () => {
	let state = personas.editorState({ registry: REGISTRY }, "new");
	expect(state.body).toBe(personas.NEW_PERSONA_BODY);
	expect(personas.validateEditor(state).map((e) => e.name)).toEqual(["name", "description"]);
	state = personas.setField(state, "name", "면접관");
	state = personas.setField(state, "description", "공고 회사의 면접관 역할로 모의 면접");
	state = personas.setField(state, "icon", "🎯");
	state = personas.setField(state, "tools.web", true);
	state = personas.setField(state, "skills", ["ulw-research"]);
	state = personas.setField(state, "memory.maxBytes", 4096);
	expect(personas.validateEditor(state)).toEqual([]);
	const request = personas.saveRequest(state);
	expect([request.method, request.path]).toEqual(["POST", "/api/personas"]);
	const { source } = JSON.parse(request.body!) as { source: string };
	const merged = mergePersonaDefinition(parsePersonaDefinition(source));
	expect(merged.fields).toMatchObject({ name: "면접관", icon: "🎯", tools: { web: true }, skills: ["ulw-research"], memory: { maxBytes: 4096 }, rules: { gateway: true, install: true } });
	expect(merged.origins["tools.web"]).toBe("persona");
	expect(merged.origins["rules.gateway"]).toBe("package");
	expect(() => parsePersonaDefinition(JSON.parse(personas.saveRequest(personas.setField(state, "tools.bash", true)).body!).source)).toThrow(PersonaDefinitionError);
});

test("the defaults editor hides name and description, labels its own values 공통, and saves what the gateway accepts as defaults", () => {
	const detail = { source: "---\nskills: [ulw-research]\nrules:\n  install: false\n---\n공통 지시문\n", registry: REGISTRY };
	const state = personas.editorState(detail, "defaults");
	const rows = personas.editorRows(state).filter((r) => r.kind === "field");
	expect(rows.map((r) => r.name)).not.toContain("name");
	expect(rows.map((r) => r.name)).not.toContain("description");
	expect(rows.find((r) => r.name === "skills")).toMatchObject({ value: ["ulw-research"], origin: "defaults", originLabel: "공통", clearable: true });
	expect(rows.find((r) => r.name === "rules.install")).toMatchObject({ value: false, origin: "defaults" });
	expect(rows.find((r) => r.name === "rules.gateway")).toMatchObject({ value: true, origin: "package", originLabel: "패키지 기본값" });
	const request = personas.saveRequest(personas.setField(state, "notify", true));
	expect([request.method, request.path]).toEqual(["PUT", "/api/personas/defaults"]);
	const definition = parsePersonaDefinition(JSON.parse(request.body!).source, "defaults");
	expect(definition.fields).toEqual({ skills: ["ulw-research"], rules: { install: false }, notify: true });
	expect(definition.body).toBe("공통 지시문\n");
	expect(() => parsePersonaDefinition(JSON.parse(personas.saveRequest(personas.setField(state, "name", "x")).body!).source, "defaults")).toThrow(PersonaDefinitionError);
});

test("requests carry the persona id, the trash entry and the typed name the gateway compares", () => {
	expect(personas.saveRequest(personas.editorState({ id: "abcdef01", name: "x", source: "---\nname: x\ndescription: y\n---\n", registry: REGISTRY, fields: {}, origins: {} }, "persona"))).toMatchObject({ method: "PUT", path: "/api/personas/abcdef01" });
	expect(personas.deleteRequest("abcdef01", "면접관")).toEqual({ method: "POST", path: "/api/personas/abcdef01/delete", headers: { "content-type": "application/json" }, body: '{"name":"면접관"}' });
	expect(personas.cloneRequest("abcdef01")).toEqual({ method: "POST", path: "/api/personas/abcdef01/clone" });
	expect(personas.restoreRequest("abcdef01-2026-10-30T05:00:00.000Z")).toEqual({ method: "POST", path: "/api/personas/trash/abcdef01-2026-10-30T05%3A00%3A00.000Z/restore" });
	expect(personas.filesPath("abcdef01")).toBe("/api/personas/abcdef01/files");
	expect(personas.sourceUploadPath("abcdef01")).toBe("/api/personas/abcdef01/source");
});

test("knowledge file rows sort by path, label folders and sizes, and mark the source/ tree", () => {
	const rows = personas.fileRows([{ path: "source/resume.md", type: "file", size: 1200 }, { path: "source", type: "directory", size: 0 }, { path: "MEMORY.md", type: "file", size: 0 }, { path: "notes/daily", type: "directory", size: 0 }]);
	expect(rows.map((r) => r.path)).toEqual(["MEMORY.md", "notes/daily", "source", "source/resume.md"]);
	expect(rows[3]).toEqual({ path: "source/resume.md", type: "file", size: 1200, depth: 1, name: "resume.md", label: "1.2KB", source: true });
	expect(rows[1]).toMatchObject({ type: "directory", label: "폴더", depth: 1, source: false });
	expect(personas.fileRows(undefined)).toEqual([]);
});

test("the gateway's command list for a persona conversation drops skills outside the allowlist and keeps the rest", () => {
	const hub = read("src/hub.ts");
	expect(hub).toContain("const visible = conv.personaId ? allowedPersonaCommands(commands, this.personaSkills(conv.personaId)) : commands;");
	expect(hub).toContain("mergePersonaDefinition(files.read(personaId), files.readDefaults()).fields.skills");
	const commands = [{ name: "skill:ulw-research", source: "skill" }, { name: "skill:browser", source: "skill" }, { name: "compact", source: "extension" }];
	expect(allowedPersonaCommands(commands, new Set(["ulw-research"])).map((c) => c.name)).toEqual(["skill:ulw-research", "compact"]);
	expect(allowedPersonaCommands(commands, new Set()).map((c) => c.name)).toEqual(["compact"]);
});

test("the page has the persona group above the conversation list, the header controls and the 페르소나 dialog", () => {
	const html = read("web/index.html");
	expect(html.indexOf('id="persona-group"')).toBeGreaterThan(0);
	expect(html.indexOf('id="persona-group"')).toBeLessThan(html.indexOf('id="conv-list"'));
	expect(html).toContain('id="persona-list"');
	expect(html).not.toContain('id="new-persona"');
	expect(html).not.toContain("+ 페르소나</button>");
	expect(html).not.toContain('data-i18n="side.newPersona"');
	expect(mainStrings.ko["side.newPersona"]).toBe("+ 페르소나");
	expect(html).toContain('id="persona-head"');
	expect(html).toContain('id="persona-stale"');
	expect(html).not.toContain('id="persona-edit"');
	expect(html).toContain('id="persona-manage"');
	expect(html).toContain('id="toggle-personas"');
	expect(html).toContain('<aside class="settings personas" id="personas" role="dialog" aria-labelledby="personas-title" hidden>');
	for (const id of ["personas-nav-list", "personas-nav-defaults", "personas-nav-trash", "personas-close", "personas-status", "personas-body"]) expect(html).toContain(`id="${id}"`);
	expect(html).toContain('id="rotate-session"');
});

test("app.js draws the screens from web/personas.js: sidebar group, header badge rotating the session, dialog, events and the per-conversation slash list", () => {
	const app = read("web/app.js");
	expect(app).toContain('from "./personas.js"');
	expect(app).toContain("for (const c of mainConversations(state.conversations))");
	expect(app).toContain("renderPersonaGroup();\n\tfor (const c of mainConversations");
	expect(app).toContain("renderPersonaHeader();\n\trenderConversations();");
	expect(app).toContain('case "persona.updated":\n\t\t\treceivePersonaUpdate(e.data);');
	expect(app).toContain('case "persona.applied":\n\t\t\tpersonaState.list = applyPersonaApplied(personaState.list, e.conv, e.data);');
	expect(app).toContain('personaEls.stale.onclick = () => send({ type: "conversation.rotate", conv: state.current });');
	expect(app).toContain("confirm.disabled = !deleteEnabled(deleteInput.value, editor.name);");
	expect(app).toContain("resetSlashCommands();\n\t}\n\tstate.current = id;");
	expect(app).toContain("if (conv !== state.current) return;\n\t\t\tslash.omo = list;");
	expect(app).toContain("if (result.removedConv && result.removedConv === state.current) selectConversation(\"main\");");
	expect(app).toContain("else if (result.restoredConv) selectConversation(result.restoredConv);");
	expect(app).toContain('personaApi({ method: "POST", path: sourceUploadPath(id), body: form })');
	expect(app).toContain("void loadPersonas();\n\t\t\tselectConversation(");
	expect(app).toContain('personaView.editor = editorState({ registry: defaults.registry }, "new");');
	expect(app).toContain("const result = widgetValue(row, raw);");
	const css = read("web/style.css");
	for (const selector of [".persona-group {", ".persona-list li .persona-run {", ".persona-head {", ".persona-stale {", ".personas-card {", ".pe-row {", ".pe-origin {", ".pe-delete {", ".pe-files {"]) expect(css).toContain(selector);
	expect(css).toContain("@media (max-width: 640px) {\n\t.persona-head-name { max-width: 120px; }\n\t.pe-row { grid-template-columns: 1fr; }");
	expect(css).toContain(".personas-body .text-btn, .persona-stale, .pe-clear { min-height: 44px; }");
});

test("the registry's thinking options are the engine's levels and the origin labels name the three sources", () => {
	expect([...personas.THINKING_LEVELS]).toEqual(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
	expect(personas.editorFields(REGISTRY).find((f) => f.name === "thinking")?.options).toBe(personas.THINKING_LEVELS);
	expect(personas.ORIGIN_LABELS).toEqual({ package: "패키지 기본값", defaults: "공통", persona: "페르소나", none: "값 없음" });
	expect(personas.topLevelKeys(REGISTRY)).toEqual(["schema", "name", "description", "icon", "model", "thinking", "skills", "tools", "notify", "rules", "memory"]);
	expect(personas.packageDefaults(REGISTRY)).toEqual({ schema: 1, skills: [], tools: { web: false }, notify: false, rules: { gateway: true, install: true }, memory: { maxBytes: 8192 } });
});

test("setField never changes the previous state and clearing a nested override removes its emptied parent", () => {
	const state = personas.editorState({ registry: REGISTRY }, "new");
	const next = personas.setField(state, "tools.web", true);
	expect(state.own).toEqual({});
	expect(next.own).toEqual({ tools: { web: true } });
	expect([...next.touched]).toEqual(["tools"]);
	const cleared = personas.clearField(next, "tools.web");
	expect(cleared.own).toEqual({});
	expect(personas.clearField(state, "memory.maxBytes").own).toEqual({});
	expect(personas.setField(state, "model.modelId", "x").own).toEqual({ model: { modelId: "x" } });
});

for (const guard of GUARDS) test(`persona web guard: ${guard.name}`, async () => await guard.run(modules));
