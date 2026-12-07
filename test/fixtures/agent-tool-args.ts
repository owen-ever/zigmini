import { createHash } from "node:crypto";

/** The `args:` resource of a grant naming exact arguments: the same digest as agentArgsDigest of the t08 engine patch (dispatch.js). */
function canonical(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(canonical);
	if (value && typeof value === "object")
		return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical((value as Record<string, unknown>)[key])]));
	return value;
}

export const argsDigest = (args: unknown) => createHash("sha256").update(JSON.stringify(canonical(args ?? null))).digest("hex");
