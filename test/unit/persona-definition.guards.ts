import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as Definition from "../../src/persona/definition.ts";
import type * as Fields from "../../src/persona/fields.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Modules = typeof Definition & typeof Fields;
export const BASE = "---\nname: Interviewer\ndescription: Practice\n---\nRole\n";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/persona/definition.ts", anchor: "export function validatePersonaFields" },
	{ file: "src/persona/definition.ts", anchor: "export function parsePersonaDefinition" },
	{ file: "src/persona/definition.ts", anchor: "export function mergePersonaDefinition" },
	{ file: "src/persona/definition.ts", anchor: "header = Object.keys(definition.fields)", lines: 1 },
	{ file: "src/persona/fields.ts", anchor: "export const PERSONA_FIELDS", lines: 21 },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "edited-saves-retain-exact-entry-separators", run(m) {
		const source = "---\nname: First\ndescription: Practice\nfuture: { mode: 'kept' } # retained\n---\nRole\n";
		let saved = source;
		for (let index = 0; index < 5; index++) {
			const parsed = m.parsePersonaDefinition(saved);
			const name = index % 2 === 0 ? "Other" : "First";
			saved = m.serializePersonaDefinition({ ...parsed, fields: { ...parsed.fields, name } });
			strictEqual(saved, source.replace("name: First", `name: ${name}`));
		}
	} },
	{ name: "file-byte-boundary", run(m) {
		const boundary = BASE + "x".repeat(32768 - Buffer.byteLength(BASE));
		strictEqual(m.parsePersonaDefinition(boundary).body.length, boundary.length - BASE.indexOf("Role"));
		throws(() => m.parsePersonaDefinition(boundary + "x"), /file/);
		throws(() => m.parsePersonaDefinition(BASE + "가".repeat(11000)), /file/);
	} },
	{ name: "identity-required-and-forbidden-in-defaults", run(m) {
		for (const key of ["name", "description"]) {
			throws(() => m.parsePersonaDefinition(BASE.replace(new RegExp(`^${key}:.*\\n`, "m"), "")), new RegExp(key));
			throws(() => m.parsePersonaDefinition(`---\n${key}: x\n---\n`, "defaults"), new RegExp(key));
			throws(() => m.parsePersonaDefinition(BASE.replace(new RegExp(`${key}:.*`), `${key}: " "`)), new RegExp(key));
		}
		m.parsePersonaDefinition("---\n{}\n---\n", "defaults");
	} },
	{ name: "forbidden-tool-presence-not-truthiness", run(m) {
		for (const key of ["bash", "eval"]) for (const value of ["true", "false", "null"]) {
			throws(() => m.parsePersonaDefinition(BASE.replace("---\nRole", `tools: { ${key}: ${value} }\n---\nRole`)), new RegExp(`tools.${key}`));
		}
	} },
	{ name: "description-character-boundary", run(m) {
		m.parsePersonaDefinition(BASE.replace("Practice", "x".repeat(120)));
		m.parsePersonaDefinition(BASE.replace("Practice", "😀".repeat(120)));
		throws(() => m.parsePersonaDefinition(BASE.replace("Practice", "x".repeat(121))), /description/);
	} },
	{ name: "memory-byte-boundary", run(m) {
		for (const n of [0, 8192, 32768]) m.parsePersonaDefinition(BASE.replace("---\nRole", `memory: { maxBytes: ${n} }\n---\nRole`));
		for (const n of [-1, 32769, 1.5]) throws(() => m.parsePersonaDefinition(BASE.replace("---\nRole", `memory: { maxBytes: ${n} }\n---\nRole`)), /memory.maxBytes/);
	} },
	{ name: "registry-defaults-and-object-merge", run(m) {
		const packageOnly = m.mergePersonaDefinition(m.parsePersonaDefinition(BASE));
		deepStrictEqual(packageOnly.fields.rules, { gateway: true, install: true });
		deepStrictEqual(packageOnly.fields.skills, []);
		const persona = m.parsePersonaDefinition(BASE.replace("---\nRole", "skills: []\nrules: { install: true }\n---\nRole"));
		const defaults = m.parsePersonaDefinition("---\nrules: { gateway: false, install: false }\nskills: [research]\n---\nCommon", "defaults");
		const merged = m.mergePersonaDefinition(persona, defaults);
		deepStrictEqual(merged.fields.rules, { gateway: false, install: true });
		deepStrictEqual(merged.fields.skills, []);
		deepStrictEqual(merged.fields.tools, { web: false });
		deepStrictEqual(merged.fields.memory, { maxBytes: 8192 });
		strictEqual(merged.fields.notify, false);
		strictEqual(merged.fields.schema, 1);
		strictEqual(merged.origins["rules.gateway"], "defaults");
		strictEqual(merged.origins["rules.install"], "persona");
		strictEqual(merged.origins["memory.maxBytes"], "package");
		strictEqual(merged.origins.schema, "package");
		strictEqual(merged.body, "Common\n\nRole\n");
	} },
	{ name: "non-keys-fields-keep-object-values-whole", run(m) {
		const persona = m.parsePersonaDefinition(BASE.replace("---\nRole", "future: {}\nextra: { inner: { deep: 1 }, list: [1] }\ntools: {}\n---\nRole"));
		const defaults = m.parsePersonaDefinition("---\nextra: { stale: true }\n---\n", "defaults");
		const merged = m.mergePersonaDefinition(persona, defaults);
		strictEqual(Object.hasOwn(merged.fields, "future"), true);
		deepStrictEqual(merged.fields.future, {});
		// An unregistered object replaces as a whole: no key from defaults survives and no nested origin is invented.
		deepStrictEqual(merged.fields.extra, { inner: { deep: 1 }, list: [1] });
		deepStrictEqual(merged.fields.tools, { web: false });
		deepStrictEqual(Object.keys(merged.origins).filter((key) => key.startsWith("future") || key.startsWith("extra")), []);
		strictEqual(merged.origins.tools, "persona");
	} },
	{ name: "non-object-frontmatter-rejected-as-frontmatter", run(m) {
		for (const kind of ["persona", "defaults"] as const) for (const root of ["[]", "[a]", "text", "5"]) {
			throws(() => m.parsePersonaDefinition(`---\n${root}\n---\n`, kind), /frontmatter: expected an object/);
		}
	} },
	{ name: "malformed-types-and-frontmatter", run(m) {
		for (const source of ["", " \n" + BASE, "---\n[]\n---\n", "---\nx: [\n---\n"]) throws(() => m.parsePersonaDefinition(source));
		for (const line of ["schema: 2", "skills: [1]", "notify: yes", "tools: true", "model: { provider: 3 }", "memory: { maxBytes: '8192' }"]) {
			throws(() => m.parsePersonaDefinition(BASE.replace("---\nRole", `${line}\n---\nRole`)));
		}
	} },
	{ name: "registry-complete-metadata", run(m) {
		strictEqual(m.PERSONA_FIELDS.length, 19);
		for (const row of m.PERSONA_FIELDS) {
			strictEqual(row.required, row.name === "name" || row.name === "description");
			strictEqual(row.forbidden, row.name === "tools.bash" || row.name === "tools.eval");
			strictEqual(row.merge, ["model", "tools", "rules", "memory"].includes(row.name) ? "keys" : "replace");
		}
	} },
];

export async function load(src: string): Promise<Modules> {
	return { ...await import(join(src, "persona/definition.ts")), ...await import(join(src, "persona/fields.ts")) };
}
