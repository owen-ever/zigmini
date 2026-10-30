export interface PersonaField {
	readonly name: string;
	readonly type: "string" | "integer" | "boolean" | "object" | "strings";
	readonly default: unknown;
	readonly required: boolean;
	readonly merge: "replace" | "keys";
	readonly applies: "gateway" | "extension";
	readonly widget: "text" | "textarea" | "number" | "toggle" | "model" | "select" | "skills" | "group";
	readonly forbidden: boolean;
}

/** The registry owns defaults, validation types and editor metadata. Undefined means no package override. */
export const PERSONA_FIELDS: readonly PersonaField[] = [
	{ name: "schema", type: "integer", default: 1, required: false, merge: "replace", applies: "gateway", widget: "number", forbidden: false },
	{ name: "name", type: "string", default: undefined, required: true, merge: "replace", applies: "gateway", widget: "text", forbidden: false },
	{ name: "description", type: "string", default: undefined, required: true, merge: "replace", applies: "gateway", widget: "textarea", forbidden: false },
	{ name: "icon", type: "string", default: undefined, required: false, merge: "replace", applies: "gateway", widget: "text", forbidden: false },
	{ name: "model", type: "object", default: undefined, required: false, merge: "keys", applies: "extension", widget: "model", forbidden: false },
	{ name: "model.provider", type: "string", default: undefined, required: false, merge: "replace", applies: "extension", widget: "text", forbidden: false },
	{ name: "model.modelId", type: "string", default: undefined, required: false, merge: "replace", applies: "extension", widget: "text", forbidden: false },
	{ name: "thinking", type: "string", default: undefined, required: false, merge: "replace", applies: "extension", widget: "select", forbidden: false },
	{ name: "skills", type: "strings", default: [], required: false, merge: "replace", applies: "extension", widget: "skills", forbidden: false },
	{ name: "tools", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false },
	{ name: "tools.web", type: "boolean", default: false, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: false },
	{ name: "tools.bash", type: "boolean", default: undefined, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: true },
	{ name: "tools.eval", type: "boolean", default: undefined, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: true },
	{ name: "notify", type: "boolean", default: false, required: false, merge: "replace", applies: "gateway", widget: "toggle", forbidden: false },
	{ name: "rules", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false },
	{ name: "rules.gateway", type: "boolean", default: true, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: false },
	{ name: "rules.install", type: "boolean", default: true, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: false },
	{ name: "memory", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false },
	{ name: "memory.maxBytes", type: "integer", default: 8192, required: false, merge: "replace", applies: "extension", widget: "number", forbidden: false },
];

/**
 * The registry rows as the persona API sends them with every definition answer (`registry` in GET /api/personas/:id and
 * /api/personas/defaults). The web editor draws its widgets from these rows, so a new registry row needs no web change.
 * Forbidden rows are sent marked, so the editor can refuse them before the gateway does.
 */
export function registryMetadata(rows: readonly PersonaField[] = PERSONA_FIELDS): PersonaField[] {
	return rows.map(({ name, type, default: value, required, merge, applies, widget, forbidden }) => ({ name, type, default: value, required, merge, applies, widget, forbidden }));
}
