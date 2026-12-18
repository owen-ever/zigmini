// OpenUI method B: docs/zigmini-diagram.schema.json is the one format source. The web parser limits, the
// per-request agent rule line, the manual and the shared cases (method A) are all checked against it here.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DIAGRAM_LIMITS, validateDiagram } from "../../web/diagram.js";

const ROOT = join(import.meta.dir, "../..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Schema = { readonly [key: string]: Json };
const schema = JSON.parse(read("docs/zigmini-diagram.schema.json")) as Schema;
const cases = JSON.parse(read("android/core/src/test/resources/diagram-conformance.json")) as {
	valid: { name: string; body?: Json; bodyText?: string; padTo?: number }[];
	invalid: { name: string; body?: Json; bodyText?: string; padTo?: number; reason: string; path: string; min?: number; max?: number }[];
};

const defs = schema.$defs as Record<string, Schema>;
const deref = (node: Schema): Schema => {
	if (typeof node.$ref !== "string") return node;
	const { $ref, ...rest } = node;
	return { ...deref(defs[$ref.replace("#/$defs/", "")] as Schema), ...rest };
};
const at = (node: Schema, ...path: string[]): Schema =>
	path.reduce((current, key) => deref(((key === "items" ? current.items : (current.properties as Record<string, Schema>)[key]) as Schema)), deref(node));

// Only the keywords this schema uses. Anything else is a schema change this walker must learn first.
const KNOWN = new Set(["$schema", "title", "description", "$ref", "$defs", "oneOf", "type", "const", "required",
	"additionalProperties", "properties", "items", "minItems", "maxItems", "minLength", "maxLength", "pattern"]);
function accepts(node: Schema, value: Json): boolean {
	const s = deref(node);
	for (const key of Object.keys(s)) if (!KNOWN.has(key) && !key.startsWith("x-zigmini-")) throw new Error(`schema_keyword_unknown:${key}`);
	if (Array.isArray(s.oneOf)) return s.oneOf.filter((option) => accepts(option as Schema, value)).length === 1;
	if (s.const !== undefined && value !== s.const) return false;
	const kind = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
	if (s.type !== undefined && s.type !== kind) return false;
	if (typeof value === "string") {
		const length = [...value].length;
		if (typeof s.minLength === "number" && length < s.minLength) return false;
		if (typeof s.maxLength === "number" && length > s.maxLength) return false;
		if (typeof s.pattern === "string" && !new RegExp(s.pattern, "u").test(value)) return false;
	}
	if (Array.isArray(value)) {
		if (typeof s.minItems === "number" && value.length < s.minItems) return false;
		if (typeof s.maxItems === "number" && value.length > s.maxItems) return false;
		if (s.items && !value.every((item) => accepts(s.items as Schema, item))) return false;
	}
	if (kind === "object") {
		const object = value as Record<string, Json>;
		const properties = (s.properties ?? {}) as Record<string, Schema>;
		if (Array.isArray(s.required) && !s.required.every((key) => Object.hasOwn(object, key as string))) return false;
		for (const [key, item] of Object.entries(object)) {
			if (!Object.hasOwn(properties, key)) { if (s.additionalProperties === false) return false; continue; }
			if (!accepts(properties[key] as Schema, item)) return false;
		}
	}
	return true;
}

const body = (c: { body?: Json; bodyText?: string; padTo?: number }) => {
	const text = c.bodyText ?? JSON.stringify(c.body);
	return c.padTo === undefined ? text : text.padEnd(c.padTo, " ");
};
const v2 = defs.v2 as Schema;
const num = (value: Json | undefined): number => {
	if (typeof value !== "number") throw new Error("schema_limit_missing");
	return value;
};
const limits = {
	body: num(schema["x-zigmini-body-max"]), depth: num(schema["x-zigmini-depth-max"]),
	title: num(at(v2, "title").maxLength),
	groups: num(at(v2, "groups").maxItems), groupLabel: num(at(v2, "groups", "items", "label").maxLength),
	nodesMin: num(at(v2, "nodes").minItems), nodes: num(at(v2, "nodes").maxItems), nodeLabel: num(at(v2, "nodes", "items", "label").maxLength),
	edges: num(at(v2, "edges").maxItems), edgeLabel: num(at(v2, "edges", "items", "label").maxLength),
};

// The compact signature agents read in the per-request rule. Optional keys carry "?"; boolean flags show the one
// value worth writing ("true"), because writing false costs characters and changes nothing.
function signature(): string {
	const keys = (node: Schema, nested: Record<string, string> = {}) => {
		const s = deref(node);
		const required = (s.required ?? []) as string[];
		return Object.keys(s.properties as Record<string, Schema>).map((key) => {
			const sub = at(s, key);
			const name = `"${key}"${required.includes(key) ? "" : "?"}`;
			if (nested[key] !== undefined) return `${name}:${nested[key]}`;
			if (sub.const !== undefined) return `${name}:${String(sub.const)}`;
			return sub.type === "boolean" ? `${name}:true` : name;
		}).join(",");
	};
	const list = (key: string) => `[{${keys(at(v2, key, "items"))}}]`;
	return `{${keys(v2, { groups: list("groups"), nodes: list("nodes"), edges: list("edges") })}}`;
}
const limitLine = () => `nodes ${limits.nodesMin}~${limits.nodes}, edges 0~${limits.edges}, groups 0~${limits.groups}, `
	+ `title ${limits.title}, groups.label ${limits.groupLabel}, nodes.label ${limits.nodeLabel}, edges.label ${limits.edgeLabel}`;

test("the web parser limits are the schema limits", () => {
	expect(DIAGRAM_LIMITS).toEqual(limits);
});

test("every valid shared case matches the schema and the web parser", () => {
	for (const c of cases.valid) {
		expect([c.name, c.bodyText === undefined ? accepts(schema, c.body as Json) : true]).toEqual([c.name, true]);
		expect([c.name, "diagram" in validateDiagram(body(c))]).toEqual([c.name, true]);
	}
});

test("the schema rejects every shared case whose reason is a shape rule", () => {
	const shape = new Set(["version", "missing", "key", "type", "text", "count"]);
	const checked = cases.invalid.filter((c) => shape.has(c.reason) && c.body !== undefined && c.padTo === undefined);
	expect(checked.length).toBeGreaterThan(25);
	for (const c of checked) expect([c.name, accepts(schema, c.body as Json)]).toEqual([c.name, false]);
});

test("the shared cases hold every schema limit at its maximum and one past it", () => {
	const accepted = cases.valid.map((c) => body(c));
	const rejected = new Map(cases.invalid.map((c) => [`${c.reason}:${c.path.replace(/\[\d+\]/g, "[]")}:${c.max ?? ""}`, c]));
	expect(accepted.some((text) => text.length === limits.body)).toBe(true);
	for (const key of ["text:title:80", "text:groups[].label:32", "text:nodes[].label:48", "text:edges[].label:24",
		"count:groups:8", "count:nodes:16", "count:edges:24", "size::"]) expect([key, rejected.has(key)]).toEqual([key, true]);
	const max = cases.valid.find((c) => c.name === "v2 every limit at its maximum")?.body as Record<string, Json[] | string>;
	expect([...max.title as string].length).toBe(limits.title);
	expect([(max.groups as Json[]).length, (max.nodes as Json[]).length, (max.edges as Json[]).length])
		.toEqual([limits.groups, limits.nodes, limits.edges]);
});

test("the per-request agent rule states the schema signature and limits", () => {
	const rule = read("assets/agent/gateway-request-rules.md");
	expect(rule).toContain(`\`${signature()}\``);
	expect(rule).toContain(limitLine());
});

test("the manuals show the schema limits and link the format source", () => {
	for (const [file, rows] of [
		["docs/manual.md", [`| Nodes | ${limits.nodesMin} to ${limits.nodes} |`, `| Edges | 0 to ${limits.edges} |`, `| Groups | 0 to ${limits.groups} |`,
			`| Title | ${limits.title} characters |`, `| Group label | ${limits.groupLabel} characters |`, `| Node label | ${limits.nodeLabel} characters |`,
			`| Edge label | ${limits.edgeLabel} characters |`, `| Whole JSON body | ${limits.body.toLocaleString("en-US")} UTF-16 code units |`]],
		["docs/manual.ko.md", [`| 노드 | ${limits.nodesMin}~${limits.nodes}개 |`, `| 연결 | 0~${limits.edges}개 |`, `| 묶음 | 0~${limits.groups}개 |`,
			`| 제목 | ${limits.title}자 |`, `| 묶음 이름 | ${limits.groupLabel}자 |`, `| 노드 이름 | ${limits.nodeLabel}자 |`,
			`| 연결 이름 | ${limits.edgeLabel}자 |`, `| JSON 본문 전체 | UTF-16 코드 단위 ${limits.body.toLocaleString("en-US")}개 |`]],
	] as const) {
		const text = read(file);
		for (const row of rows) expect([file, row, text.includes(row)]).toEqual([file, row, true]);
		expect(text).toContain("zigmini-diagram.schema.json");
	}
});
