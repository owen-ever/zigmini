import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as Definition from "../../src/agent/definition.ts";
import type * as Fields from "../../src/agent/fields.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Modules = typeof Definition & typeof Fields;
export const BASE = "---\nname: Interviewer\ndescription: Practice\n---\nRole\n";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/definition.ts", anchor: "export function validateAgentFields" },
	{ file: "src/agent/definition.ts", anchor: "export function parseAgentDefinition" },
	{ file: "src/agent/definition.ts", anchor: "export function mergeAgentDefinition" },
	{ file: "src/agent/definition.ts", anchor: "header = Object.keys(definition.fields)", lines: 1 },
	{ file: "src/agent/fields.ts", anchor: "export const AGENT_FIELDS", lines: 21 },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "edited-saves-retain-exact-entry-separators", run(m) {
		const source = "---\nname: First\ndescription: Practice\nfuture: { mode: 'kept' } # retained\n---\nRole\n";
		let saved = source;
		for (let index = 0; index < 5; index++) {
			const parsed = m.parseAgentDefinition(saved);
			const name = index % 2 === 0 ? "Other" : "First";
			saved = m.serializeAgentDefinition({ ...parsed, fields: { ...parsed.fields, name } });
			strictEqual(saved, source.replace("name: First", `name: ${name}`));
		}
	} },
	{ name: "file-byte-boundary", run(m) {
		const boundary = BASE + "x".repeat(32768 - Buffer.byteLength(BASE));
		strictEqual(m.parseAgentDefinition(boundary).body.length, boundary.length - BASE.indexOf("Role"));
		throws(() => m.parseAgentDefinition(boundary + "x"), /file/);
		throws(() => m.parseAgentDefinition(BASE + "가".repeat(11000)), /file/);
	} },
	{ name: "identity-required-and-forbidden-in-defaults", run(m) {
		for (const key of ["name", "description"]) {
			throws(() => m.parseAgentDefinition(BASE.replace(new RegExp(`^${key}:.*\\n`, "m"), "")), new RegExp(key));
			throws(() => m.parseAgentDefinition(`---\n${key}: x\n---\n`, "defaults"), new RegExp(key));
			throws(() => m.parseAgentDefinition(BASE.replace(new RegExp(`${key}:.*`), `${key}: " "`)), new RegExp(key));
		}
		m.parseAgentDefinition("---\n{}\n---\n", "defaults");
	} },
	{ name: "forbidden-tool-presence-not-truthiness", run(m) {
		for (const key of ["bash", "eval"]) for (const value of ["true", "false", "null"]) {
			throws(() => m.parseAgentDefinition(BASE.replace("---\nRole", `tools: { ${key}: ${value} }\n---\nRole`)), new RegExp(`tools.${key}`));
		}
	} },
	{ name: "description-character-boundary", run(m) {
		m.parseAgentDefinition(BASE.replace("Practice", "x".repeat(120)));
		m.parseAgentDefinition(BASE.replace("Practice", "😀".repeat(120)));
		throws(() => m.parseAgentDefinition(BASE.replace("Practice", "x".repeat(121))), /description/);
	} },
	{ name: "memory-byte-boundary", run(m) {
		for (const n of [0, 8192, 32768]) m.parseAgentDefinition(BASE.replace("---\nRole", `memory: { maxBytes: ${n} }\n---\nRole`));
		for (const n of [-1, 32769, 1.5]) throws(() => m.parseAgentDefinition(BASE.replace("---\nRole", `memory: { maxBytes: ${n} }\n---\nRole`)), /memory.maxBytes/);
	} },
	{ name: "registry-defaults-and-object-merge", run(m) {
		const packageOnly = m.mergeAgentDefinition(m.parseAgentDefinition(BASE));
		deepStrictEqual(packageOnly.fields.rules, { gateway: true, install: true });
		deepStrictEqual(packageOnly.fields.skills, []);
		const agent = m.parseAgentDefinition(BASE.replace("---\nRole", "skills: []\nrules: { install: true }\n---\nRole"));
		const defaults = m.parseAgentDefinition("---\nrules: { gateway: false, install: false }\nskills: [research]\n---\nCommon", "defaults");
		const merged = m.mergeAgentDefinition(agent, defaults);
		deepStrictEqual(merged.fields.rules, { gateway: false, install: true });
		deepStrictEqual(merged.fields.skills, []);
		deepStrictEqual(merged.fields.tools, { web: false });
		deepStrictEqual(merged.fields.memory, { maxBytes: 8192 });
		strictEqual(merged.fields.notify, false);
		strictEqual(merged.fields.schema, 1);
		strictEqual(merged.origins["rules.gateway"], "defaults");
		strictEqual(merged.origins["rules.install"], "agent");
		strictEqual(merged.origins["memory.maxBytes"], "package");
		strictEqual(merged.origins.schema, "package");
		strictEqual(merged.body, "Common\n\nRole\n");
	} },
	{ name: "non-keys-fields-keep-object-values-whole", run(m) {
		const agent = m.parseAgentDefinition(BASE.replace("---\nRole", "future: {}\nextra: { inner: { deep: 1 }, list: [1] }\ntools: {}\n---\nRole"));
		const defaults = m.parseAgentDefinition("---\nextra: { stale: true }\n---\n", "defaults");
		const merged = m.mergeAgentDefinition(agent, defaults);
		strictEqual(Object.hasOwn(merged.fields, "future"), true);
		deepStrictEqual(merged.fields.future, {});
		// An unregistered object replaces as a whole: no key from defaults survives and no nested origin is invented.
		deepStrictEqual(merged.fields.extra, { inner: { deep: 1 }, list: [1] });
		deepStrictEqual(merged.fields.tools, { web: false });
		deepStrictEqual(Object.keys(merged.origins).filter((key) => key.startsWith("future") || key.startsWith("extra")), []);
		strictEqual(merged.origins.tools, "agent");
	} },
	{ name: "non-object-frontmatter-rejected-as-frontmatter", run(m) {
		for (const kind of ["agent", "defaults"] as const) for (const root of ["[]", "[a]", "text", "5"]) {
			throws(() => m.parseAgentDefinition(`---\n${root}\n---\n`, kind), /frontmatter: expected an object/);
		}
	} },
	{ name: "malformed-types-and-frontmatter", run(m) {
		for (const source of ["", " \n" + BASE, "---\n[]\n---\n", "---\nx: [\n---\n"]) throws(() => m.parseAgentDefinition(source));
		for (const line of ["schema: 2", "skills: [1]", "notify: yes", "tools: true", "model: { provider: 3 }", "memory: { maxBytes: '8192' }"]) {
			throws(() => m.parseAgentDefinition(BASE.replace("---\nRole", `${line}\n---\nRole`)));
		}
	} },
	{ name: "collaboration-targets-are-distinct-stable-ids", run(m) {
		// Given/When: distinct eight-hex stable IDs are a valid target list.
		const targets = (list: string) => BASE.replace("---\nRole", `collaboration: { targets: ${list} }\n---\nRole`);
		deepStrictEqual(m.parseAgentDefinition(targets("['aaaaaaaa', 'bbbbbbbb']")).fields.collaboration, { targets: ["aaaaaaaa", "bbbbbbbb"] });
		deepStrictEqual(m.parseAgentDefinition(targets("[]")).fields.collaboration, { targets: [] });
		// Then: a repeated ID, a name, or a wrong-length ID is rejected on the targets field.
		for (const list of ["['aaaaaaaa', 'aaaaaaaa']", "['Interviewer']", "['aaaaaaa']", "['AAAAAAAA']"]) {
			throws(() => m.parseAgentDefinition(targets(list)), /collaboration\.targets: expected distinct stable agent IDs/);
		}
	} },
	{ name: "registry-complete-metadata", run(m) {
		strictEqual(m.AGENT_FIELDS.length, 21);
		for (const row of m.AGENT_FIELDS) {
			strictEqual(row.required, row.name === "name" || row.name === "description");
			strictEqual(row.forbidden, row.name === "tools.bash" || row.name === "tools.eval");
			// Hidden rows are gateway-written and never drawn by the editor.
			strictEqual(row.hidden === true, ["schema", "collaboration", "collaboration.targets"].includes(row.name));
			strictEqual(row.merge, ["model", "tools", "rules", "memory", "collaboration"].includes(row.name) ? "keys" : "replace");
		}
	} },
];

export async function load(src: string): Promise<Modules> {
	return { ...await import(join(src, "agent/definition.ts")), ...await import(join(src, "agent/fields.ts")) };
}
