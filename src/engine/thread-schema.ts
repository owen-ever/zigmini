import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const WORKER = join("node_modules", "omo-ai", "plugin", "extensions", "gateway-store-worker.mjs");

function stringEnd(text: string, start: number): number {
	const quote = text[start];
	for (let i = start + 1; i < text.length; i++) {
		if (text[i] === "\\") i++;
		else if (text[i] === quote) return i;
	}
	throw new Error("migration_list_unclosed_string");
}

/** Counts top-level migration entries without evaluating the installed engine's code. */
export function countElements(text: string, open: number): number | null {
	let depth = 1;
	let commas = 0;
	let content = false;
	for (let i = open + 1; i < text.length; i++) {
		const ch = text[i]!;
		if (ch === '"' || ch === "'" || ch === "`") {
			i = stringEnd(text, i);
			content = true;
		} else if (ch === "[" || ch === "{" || ch === "(") {
			depth++;
			content = true;
		} else if (ch === "]" || ch === "}" || ch === ")") {
			depth--;
			if (depth === 0) return content ? commas + 1 : 0;
		} else if (ch === "," && depth === 1) commas++;
		else if (ch.trim() !== "") content = true;
	}
	return null;
}

/** An engine zigmini builds states the number in its engine.json; an engine of npm has only the list in its minified worker. */
export function supportedSchema(installDir: string): number {
	const info = join(installDir, "engine.json");
	if (existsSync(info)) {
		const stated = (JSON.parse(readFileSync(info, "utf8")) as { readonly threadSchema?: unknown } | null)?.threadSchema;
		if (!Number.isSafeInteger(stated) || (stated as number) < 1) throw new Error("schema_invalid:engine.json");
		return stated as number;
	}
	const text = readFileSync(join(installDir, WORKER), "utf8");
	const check = /if\(([\w$]+)>([\w$]+)\.length\)throw new [\w$]+\(\1,\2\.length\)/.exec(text);
	if (!check) throw new Error(`schema_check_not_found:${WORKER}`);
	const list = check[2]!.replaceAll("$", "\\$");
	const declaration = new RegExp(`(?:var|let|const|,)\\s*${list}=\\[`).exec(text);
	if (!declaration) throw new Error(`migration_list_not_found:${check[2]}`);
	const count = countElements(text, declaration.index + declaration[0].length - 1);
	if (count === null) throw new Error(`migration_list_unclosed:${check[2]}`);
	return count;
}
