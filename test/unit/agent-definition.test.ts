import { expect, test } from "bun:test";
import * as definition from "../../src/agent/definition.ts";
import * as fields from "../../src/agent/fields.ts";
import { BASE, GUARDS } from "./agent-definition.guards.ts";

for (const guard of GUARDS) test(`agent definition guard: ${guard.name}`, () => guard.run({ ...definition, ...fields }));

test("the registry hides schema and raw-only collaboration configuration from generic widgets", () => {
	// Given the field registry; when the API builds its metadata rows.
	const rows = fields.registryMetadata();
	// Then agent targets cannot be rendered as the unrelated skill picker.
	expect(rows.filter((row) => row.hidden === true).map((row) => row.name)).toEqual(["schema", "collaboration", "collaboration.targets"]);
	expect(rows.filter((row) => Object.hasOwn(row, "hidden")).map((row) => row.name)).toEqual(["schema", "collaboration", "collaboration.targets"]);
});

test("parses the design definition and body without file IO", () => {
	const source = "---\nschema: 1\nname: Interviewer\ndescription: Practice\nicon: target\nmodel: { provider: fake, modelId: test }\nthinking: medium\nskills: [research]\ntools: { web: true }\nnotify: true\nrules: { gateway: true, install: false }\nmemory: { maxBytes: 16384 }\n---\nRole\n";
	const parsed = definition.parseAgentDefinition(source);
	expect(parsed.fields.model).toEqual({ provider: "fake", modelId: "test" });
	expect(parsed.fields.tools).toEqual({ web: true });
	expect(parsed.body).toBe("Role\n");
});

test("round-trips unknown YAML fields and body byte for byte", () => {
	const source = BASE.replace("---\nRole", "future: { mode: 'kept', values: [1, false] } # future setting\n---\nRole");
	const parsed = definition.parseAgentDefinition(source);
	expect(definition.serializeAgentDefinition(parsed)).toBe(source);
});

test("preserves unknown YAML entries verbatim when a known field changes", () => {
	const source = BASE.replace("---\nRole", "future: # retained\n  mode: 'kept'\n  values: [1, false]\n---\nRole");
	const parsed = definition.parseAgentDefinition(source);
	const saved = definition.serializeAgentDefinition({ ...parsed, fields: { ...parsed.fields, name: "Coach" } });
	expect(saved).toContain("future: # retained\n  mode: 'kept'\n  values: [1, false]\n");
	expect(definition.parseAgentDefinition(saved).fields.name).toBe("Coach");
});

test("keeps five edited saves byte-stable with unknown YAML text verbatim", () => {
	const source = "---\nname: First\nfuture: # retained\n  mode: 'kept'\n\n  values: [1, false]\n\n# next entry\ndescription: Practice\n---\nRole\n";
	let saved = source;
	for (let index = 0; index < 5; index++) {
		const parsed = definition.parseAgentDefinition(saved);
		const name = index % 2 === 0 ? "Other" : "First";
		saved = definition.serializeAgentDefinition({ ...parsed, fields: { ...parsed.fields, name } });
		expect(saved).toBe(source.replace("name: First", `name: ${name}`));
	}
});

test("serializes edits to a flow-style root map without duplicating entries", () => {
	const parsed = definition.parseAgentDefinition("---\n{ name: Interviewer, description: Practice, future: 4 }\n---\nRole");
	const saved = definition.serializeAgentDefinition({ ...parsed, fields: { ...parsed.fields, name: "Coach" } });
	expect(definition.parseAgentDefinition(saved).fields).toEqual({ name: "Coach", description: "Practice", future: 4 });
});

test("preserves unknown nested values on edits and does not mutate inputs during merge", () => {
	const parsed = definition.parseAgentDefinition(BASE.replace("---\nRole", "tools: { web: true, future: { keep: yes } }\n---\nRole"));
	const before = structuredClone(parsed.fields);
	const merged = definition.mergeAgentDefinition(parsed);
	expect(merged.fields.tools).toEqual({ web: true, future: { keep: "yes" } });
	expect(parsed.fields).toEqual(before);
	const saved = definition.serializeAgentDefinition({ ...parsed, fields: { ...parsed.fields, tools: { web: false, future: { keep: "yes" } } } });
	expect(definition.parseAgentDefinition(saved).fields.tools).toEqual({ web: false, future: { keep: "yes" } });
});

test("hash is stable across nested key order but changes with values and instructions", () => {
	const a = definition.parseAgentDefinition(BASE.replace("---\nRole", "tools: { web: true, future: { a: 1, b: 2 } }\n---\nRole"));
	const b = definition.parseAgentDefinition(BASE.replace("---\nRole", "tools: { future: { b: 2, a: 1 }, web: true }\n---\nRole"));
	const sha = definition.mergeAgentDefinition(a).sha;
	expect(sha).toMatch(/^[a-f0-9]{64}$/);
	expect(definition.mergeAgentDefinition(b).sha).toBe(sha);
	expect(definition.mergeAgentDefinition({ ...a, body: "Changed" }).sha).not.toBe(sha);
	expect(definition.mergeAgentDefinition({ ...a, fields: { ...a.fields, notify: true } }).sha).not.toBe(sha);
});

test("defaults and agent override package values and record each leaf origin", () => {
	const defaults = definition.parseAgentDefinition("---\nnotify: true\ntools: { web: true }\nmodel: { provider: fake, modelId: common }\n---\nCommon", "defaults");
	const agent = definition.parseAgentDefinition(BASE.replace("---\nRole", "model: { modelId: special }\nnotify: false\n---\nRole"));
	const merged = definition.mergeAgentDefinition(agent, defaults);
	expect(merged.fields.model).toEqual({ provider: "fake", modelId: "special" });
	expect(merged.fields.notify).toBe(false);
	expect(merged.origins["tools.web"]).toBe("defaults");
	expect(merged.origins["model.provider"]).toBe("defaults");
	expect(merged.origins["model.modelId"]).toBe("agent");
	expect(merged.origins.name).toBe("agent");
});

test("rejects malformed documents, unsupported schemas and invalid registered types", () => {
	for (const source of ["name: x", " \n" + BASE, "---\n[one, two]\n---\n", "---\nx: [\n---\n"]) {
		expect(() => definition.parseAgentDefinition(source)).toThrow(/frontmatter/);
	}
	for (const line of ["schema: 2", "schema: null", "skills: [1]", "notify: yes", "tools: true", "rules: { install: 1 }", "model: { provider: 1 }", "memory: { maxBytes: '8192' }", "thinking: 1", "icon: 4"]) {
		expect(() => definition.parseAgentDefinition(BASE.replace("---\nRole", `${line}\n---\nRole`))).toThrow(definition.AgentDefinitionError);
	}
});

test("serialization validates forbidden keys and the final UTF-8 size", () => {
	const parsed = definition.parseAgentDefinition(BASE);
	expect(() => definition.serializeAgentDefinition({ ...parsed, fields: { ...parsed.fields, tools: { eval: false } } })).toThrow(/tools.eval/);
	expect(() => definition.serializeAgentDefinition({ ...parsed, body: "x".repeat(32769) })).toThrow(/file/);
});

test("schema hook keeps source unchanged and supports CRLF frontmatter", () => {
	const source = BASE.replaceAll("\n", "\r\n");
	const parsed = definition.parseAgentDefinition(source);
	expect(definition.serializeAgentDefinition(parsed)).toBe(source);
	expect(definition.migrateAgentFields(parsed.fields)).toEqual(parsed.fields);
	expect(definition.migrateAgentFields(parsed.fields)).not.toBe(parsed.fields);
});

test("rejects recursive YAML and treats prototype-looking unknown keys as data", () => {
	expect(() => definition.parseAgentDefinition(BASE.replace("---\nRole", "future: &loop { self: *loop }\n---\nRole"))).toThrow();
	const parsed = definition.parseAgentDefinition(BASE.replace("---\nRole", "__proto__: { polluted: true }\n---\nRole"));
	const merged = definition.mergeAgentDefinition(parsed);
	expect(Object.hasOwn(merged.fields, "__proto__")).toBe(true);
	expect(Reflect.get({}, "polluted")).toBeUndefined();
});

test("unknown dotted keys cannot overwrite registered nested settings during merge", () => {
	const parsed = definition.parseAgentDefinition(BASE.replace("---\nRole", "'tools.web': true\n'memory.maxBytes': 999999\n---\nRole"));
	const merged = definition.mergeAgentDefinition(parsed);
	expect(merged.fields.tools).toEqual({ web: false });
	expect(merged.fields.memory).toEqual({ maxBytes: 8192 });
	expect(merged.fields["tools.web"]).toBe(true);
	expect(merged.fields["memory.maxBytes"]).toBe(999999);
	expect(merged.origins["tools.web"]).toBe("package");
});
