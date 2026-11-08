/** T1-only JSON Schema vocabulary. This is not a production parser or authorizer. */
export type Schema =
	| { readonly oneOf: readonly Schema[] }
	| { readonly type: "null" }
	| { readonly type: "object"; readonly properties: Readonly<Record<string, Schema>>; readonly required: readonly string[]; readonly additionalProperties: boolean }
	| { readonly type: "array"; readonly items: Schema; readonly minItems: number; readonly maxItems: number; readonly uniqueItems?: boolean }
	| { readonly type: "string"; readonly minLength?: number; readonly maxLength?: number; readonly pattern?: string; readonly enum?: readonly string[] }
	| { readonly type: "integer"; readonly minimum: number; readonly maximum: number }
	| { readonly type: "boolean"; readonly enum?: readonly boolean[] };

export const text: Schema = { type: "string", minLength: 1 };
export const uuid: Schema = { type: "string", pattern: "^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$" };
export const sha: Schema = { type: "string", pattern: "^[0-9a-f]{64}$" };
export const revision: Schema = { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
export const integer = (maximum: number): Schema => ({ type: "integer", minimum: 1, maximum });
export const choices = (...values: readonly string[]): Schema => ({ type: "string", enum: values });
/** Canonical positive decimal strings up to an inclusive native integer magnitude. */
function positiveDecimal(maximum: string): string {
	const alternatives = [maximum];
	for (let length = 1; length < maximum.length; length++) alternatives.push(`[1-9][0-9]{${length - 1}}`);
	for (let index = 0; index < maximum.length; index++) {
		const digit = Number(maximum[index]);
		const first = index === 0 ? 1 : 0;
		if (digit > first) alternatives.push(`${maximum.slice(0, index)}[${first}-${digit - 1}][0-9]{${maximum.length - index - 1}}`);
	}
	return `(?:${alternatives.join("|")})`;
}
export function decimal(minimum: string, maximum: string): Schema {
	const positive = positiveDecimal(maximum);
	const negative = minimum.startsWith("-") ? `|-${positiveDecimal(minimum.slice(1))}` : "";
	return { type: "string", pattern: `^(?:0|${positive}${negative})$` };
}
export const list = (items: Schema, maxItems: number) => ({ type: "array", items, minItems: 0, maxItems } as const satisfies Schema);
export const idSet = (items: Schema, maxItems: number): Schema => ({ ...list(items, maxItems), uniqueItems: true });
export function object(properties: Readonly<Record<string, Schema>>, required: readonly string[] = Object.keys(properties)): Schema {
	return { type: "object", properties, required, additionalProperties: false };
}

export function accepts(schema: Schema, value: unknown): boolean {
	if ("oneOf" in schema) return schema.oneOf.filter(part => accepts(part, value)).length === 1;
	switch (schema.type) {
		case "null": return value === null;
		case "object": {
			if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
			if (!schema.required.every(key => Object.hasOwn(value, key))) return false;
			return Object.entries(value).every(([key, item]) => {
				const child = Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
				return child === undefined ? schema.additionalProperties : accepts(child, item);
			});
		}
		case "array":
			return Array.isArray(value) && value.length >= schema.minItems && value.length <= schema.maxItems
				&& (!schema.uniqueItems || new Set(value.map(item => JSON.stringify(item))).size === value.length)
				&& value.every(item => accepts(schema.items, item));
		case "string":
			return typeof value === "string" && [...value].length >= (schema.minLength ?? 0)
				&& [...value].length <= (schema.maxLength ?? Number.MAX_SAFE_INTEGER)
				&& (schema.pattern === undefined || new RegExp(schema.pattern, "u").test(value))
				&& (schema.enum === undefined || schema.enum.includes(value));
		case "integer":
			return typeof value === "number" && Number.isSafeInteger(value) && value >= schema.minimum && value <= schema.maximum;
		case "boolean":
			return typeof value === "boolean" && (schema.enum === undefined || schema.enum.includes(value));
		default: {
			const exhaustive: never = schema;
			return exhaustive;
		}
	}
}
