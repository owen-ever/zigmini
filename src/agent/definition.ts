import { YAML } from "bun";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { AGENT_FIELDS, type AgentField } from "./fields.ts";
import type { ToolKey } from "./tool-permission-types.ts";

export const AGENT_MAX_BYTES = 32768;
export const AGENT_SCHEMA = 1;
export type DefinitionKind = "agent" | "defaults";
export type FieldOrigin = "package" | "defaults" | "agent";
export type DefinitionFields = Readonly<Record<string, unknown>>;

export interface AgentDefinition {
	readonly fields: DefinitionFields;
	readonly body: string;
	readonly kind: DefinitionKind;
	/** Original source allows an untouched definition (including unknown YAML) to save byte for byte. */
	readonly source?: string;
}

export interface MergedAgentDefinition {
	readonly fields: DefinitionFields;
	readonly body: string;
	readonly defaultsBody: string;
	readonly origins: Readonly<Record<string, FieldOrigin>>;
	readonly sha: string;
}

export class AgentDefinitionError extends Error {
	constructor(readonly field: string, message: string) {
		super(`${field}: ${message}`);
		this.name = "AgentDefinitionError";
	}
}

function object(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function at(fields: DefinitionFields, path: string): unknown {
	let value: unknown = fields;
	for (const key of path.split(".")) {
		if (!object(value) || !Object.hasOwn(value, key)) return undefined;
		value = value[key];
	}
	return value;
}

function matches(value: unknown, type: AgentField["type"]): boolean {
	switch (type) {
		case "string": return typeof value === "string";
		case "integer": return typeof value === "number" && Number.isSafeInteger(value);
		case "boolean": return typeof value === "boolean";
		case "object": return object(value);
		case "strings": return Array.isArray(value) && value.every((item) => typeof item === "string");
	}
}

/** Canonical JSON also rejects recursive YAML aliases and non-JSON scalars at the input boundary. */
function canonical(value: unknown, ancestors = new Set<object>()): string {
	if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
	if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
	if (typeof value !== "object" || value === null || ancestors.has(value)) throw new AgentDefinitionError("frontmatter", "expected acyclic JSON-compatible YAML");
	ancestors.add(value);
	const result = Array.isArray(value)
		? `[${value.map((item) => canonical(item, ancestors)).join(",")}]`
		: `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(Reflect.get(value, key), ancestors)}`).join(",")}}`;
	ancestors.delete(value);
	return result;
}

export function validateAgentFields(fields: DefinitionFields, kind: DefinitionKind = "agent"): void {
	canonical(fields);
	for (const field of AGENT_FIELDS) {
		const value = at(fields, field.name);
		const present = value !== undefined;
		if (field.forbidden && present) throw new AgentDefinitionError(field.name, "forbidden");
		if (kind === "defaults" && field.required && present) throw new AgentDefinitionError(field.name, "not allowed in defaults");
		if (kind === "agent" && field.required && !present) throw new AgentDefinitionError(field.name, "required");
		if (present && !matches(value, field.type)) throw new AgentDefinitionError(field.name, `expected ${field.type}`);
		if (field.required && typeof value === "string" && !value.trim()) throw new AgentDefinitionError(field.name, "required");
	}
	const description = fields.description;
	if (typeof description === "string" && [...description].length > 120) throw new AgentDefinitionError("description", "maximum 120 characters");
	const maxBytes = at(fields, "memory.maxBytes");
	if (typeof maxBytes === "number" && (maxBytes < 0 || maxBytes > 32768)) throw new AgentDefinitionError("memory.maxBytes", "expected 0..32768");
	const schema = fields.schema;
	if (schema !== undefined && schema !== AGENT_SCHEMA) throw new AgentDefinitionError("schema", "unsupported version");
	const targets = at(fields, "collaboration.targets");
	if (Array.isArray(targets) && (targets.some(id => typeof id !== "string" || !/^[a-f0-9]{8}$/.test(id)) || new Set(targets).size !== targets.length))
		throw new AgentDefinitionError("collaboration.targets", "expected distinct stable agent IDs");
}

/** Save/admission callers supply their current catalogue; names never substitute for stable IDs. */
export function validateCollaborationTargets(input: { readonly agentId: string | null; readonly fields: DefinitionFields; readonly knownIds: ReadonlySet<string> }): void {
	const targets = at(input.fields, "collaboration.targets");
	if (!Array.isArray(targets)) return;
	if (targets.some(id => id === input.agentId || !input.knownIds.has(id)))
		throw new AgentDefinitionError("collaboration.targets", "self or unknown agent");
}

/** Read-time migration seam. A missing schema is the original v1 format; never mutates the caller's object. */
export function migrateAgentFields(fields: DefinitionFields): DefinitionFields {
	return { ...fields };
}

/** The frontmatter as YAML reads it and the body, before any field check (the size, the --- block and an object are checked). */
export function readAgentFrontmatter(source: string): { readonly fields: Record<string, unknown>; readonly body: string } {
	if (Buffer.byteLength(source, "utf8") > AGENT_MAX_BYTES) throw new AgentDefinitionError("file", "maximum 32768 bytes");
	const match = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(source);
	if (!match || match.index !== 0) throw new AgentDefinitionError("frontmatter", "expected --- YAML frontmatter");
	let parsed: unknown;
	try {
		parsed = YAML.parse(match[1] ?? "");
	} catch (error) {
		throw new AgentDefinitionError("frontmatter", error instanceof Error ? error.message : String(error));
	}
	if (parsed === null) parsed = {};
	if (!object(parsed)) throw new AgentDefinitionError("frontmatter", "expected an object");
	return { fields: parsed, body: source.slice(match[0].length) };
}

export function parseAgentDefinition(source: string, kind: DefinitionKind = "agent"): AgentDefinition {
	const { fields, body } = readAgentFrontmatter(source);
	validateAgentFields(fields, kind);
	return { fields: migrateAgentFields(fields), body, kind, source };
}

export function serializeAgentDefinition(definition: AgentDefinition): string {
	validateAgentFields(definition.fields, definition.kind);
	let header = YAML.stringify(definition.fields, null, 2);
	if (definition.source !== undefined) {
		const original = parseAgentDefinition(definition.source, definition.kind);
		if (canonical(original.fields) === canonical(definition.fields) && original.body === definition.body) return definition.source;
		// Keep unchanged top-level YAML entries verbatim, including unknown fields, comments and scalar styles.
		const frontmatter = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(definition.source)?.[1] ?? "";
		const starts = [...frontmatter.matchAll(/^[^\s#].*$/gm)];
		const entries = starts.map((start, index) => frontmatter.slice(start.index, starts[index + 1]?.index));
		const retained = new Map<string, string>();
		for (const entry of entries) {
			const value: unknown = YAML.parse(entry);
			if (!object(value)) continue;
			// A flow-style root map can hold several fields in one entry; it cannot be reused per key.
			if (Object.keys(value).length !== 1) continue;
			for (const key of Object.keys(value)) {
				if (Object.hasOwn(definition.fields, key) && canonical(value[key]) === canonical(definition.fields[key])) retained.set(key, entry);
			}
		}
		header = Object.keys(definition.fields).map((key) => retained.get(key) ?? `${YAML.stringify({ [key]: definition.fields[key] }, null, 2).trimEnd()}\n`).join("");
	}
	const result = `---\n${header.trimEnd()}\n---\n${definition.body}`;
	if (Buffer.byteLength(result, "utf8") > AGENT_MAX_BYTES) throw new AgentDefinitionError("file", "maximum 32768 bytes");
	return result;
}

function set(fields: Record<string, unknown>, keys: readonly string[], value: unknown): void {
	let target = fields;
	for (const key of keys.slice(0, -1)) {
		const child = target[key];
		if (object(child)) target = child;
		else {
			const next: Record<string, unknown> = {};
			Object.defineProperty(target, key, { value: next, enumerable: true, writable: true, configurable: true });
			target = next;
		}
	}
	const last = keys.at(-1);
	if (last !== undefined) Object.defineProperty(target, last, { value, enumerable: true, writable: true, configurable: true });
}

export interface LegacyScopeGrant {
	readonly toolKey: ToolKey;
	readonly operations: readonly string[];
	readonly resources: readonly string[];
}

/** One existing (pre-294) scope the owner confirms or declines on its own. `source` says where it came from. */
export interface LegacyScopeItem {
	readonly id: "knowledge_read" | "knowledge_write" | "history_search" | "web";
	readonly source: "implicit" | "defaults" | "agent";
	readonly grants: readonly LegacyScopeGrant[];
}

/**
 * Legacy grants name the tool, not a registration: the gateway has no engine tool schema to digest. A digest that never
 * matches a real registration makes the catalog hold such a grant as tool_changed, so its first use asks the owner again
 * for the exact registration instead of silently binding one.
 */
export const LEGACY_REGISTRATION = "legacy:unbound";

const legacyKey = (sourceKind: ToolKey["sourceKind"], ownerId: string, originalName: string): ToolKey =>
	({ sourceKind, ownerId, originalName, registrationDigest: LEGACY_REGISTRATION });

/**
 * The scopes an existing agent has today (plan C9), as a list for the migration card. The implicit knowledge read (whole
 * knowledge/, source/ stays read-only), write (outputs/, notes/, MEMORY.md) and own history search are always listed.
 * Web is listed only for an explicit boolean `tools.web: true` from defaults.md or agent.md, with that source. Unknown
 * YAML keys, other values and the package default never add a scope, and skills never widen tools.
 */
export function legacyToolScopes(merged: { readonly fields: DefinitionFields; readonly origins: Readonly<Record<string, string>> }, knowledgeRoot: string): LegacyScopeItem[] {
	const writable = [join(knowledgeRoot, "MEMORY.md"), join(knowledgeRoot, "notes"), join(knowledgeRoot, "outputs")].map((path) => `path:${path}`);
	const items: LegacyScopeItem[] = [
		{ id: "knowledge_read", source: "implicit", grants: [{ toolKey: legacyKey("builtin", "engine", "read"), operations: ["read", "list"], resources: [`path:${knowledgeRoot}`] }] },
		{ id: "knowledge_write", source: "implicit", grants: ["write", "edit"].map((name) => ({ toolKey: legacyKey("builtin", "engine", name), operations: ["write"], resources: writable })) },
		{ id: "history_search", source: "implicit", grants: [{ toolKey: legacyKey("gateway", "gateway", "zgw_agent_history_search"), operations: ["search"], resources: [] }] },
	];
	const origin = merged.origins["tools.web"];
	if (at(merged.fields, "tools.web") === true && (origin === "defaults" || origin === "agent")) {
		items.push({ id: "web", source: origin, grants: [{ toolKey: legacyKey("builtin", "engine", "web_search"), operations: ["search"], resources: ["provider:engine/web_search"] }] });
	}
	return items;
}

export function mergeAgentDefinition(agent: AgentDefinition, defaults?: AgentDefinition): MergedAgentDefinition {
	validateAgentFields(agent.fields);
	if (defaults) validateAgentFields(defaults.fields, "defaults");
	const fields: Record<string, unknown> = {};
	const origins: Record<string, FieldOrigin> = {};
	for (const field of AGENT_FIELDS) {
		if (field.default !== undefined) set(fields, field.name.split("."), structuredClone(field.default));
	}
	const apply = (input: DefinitionFields, origin: FieldOrigin, prefix: readonly string[] = []): void => {
		for (const [key, value] of Object.entries(input)) {
			const path = [...prefix, key];
			const name = path.join(".");
			const field = AGENT_FIELDS.find((row) => row.name === name && row.name.split(".").length === path.length);
			if (field) origins[name] = origin;
			if (field?.merge === "keys" && object(value)) apply(value, origin, path);
			else set(fields, path, structuredClone(value));
		}
	};
	apply(structuredClone(fields), "package");
	if (defaults) apply(defaults.fields, "defaults");
	apply(agent.fields, "agent");
	const defaultsBody = defaults?.body ?? "";
	const body = [defaultsBody, agent.body].filter(Boolean).join("\n\n");
	const sha = createHash("sha256").update(canonical({ fields, body })).digest("hex");
	return { fields, body, defaultsBody, origins, sha };
}
