import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Shared check for web/i18n/<area>.js dictionaries: both languages must have the same keys and no blank string.

export const WEB_I18N_DIR = join(import.meta.dir, "../../web/i18n");

export function dictionaryProblems(dict: unknown): string[] {
	const body = typeof dict === "object" && dict !== null ? dict as Record<string, unknown> : {};
	const problems: string[] = [];
	const sides: Record<string, Record<string, unknown>> = {};
	for (const lang of ["en", "ko"]) {
		const side = body[lang];
		if (typeof side !== "object" || side === null) { problems.push(`missing:${lang}`); sides[lang] = {}; continue; }
		sides[lang] = side as Record<string, unknown>;
		for (const [key, value] of Object.entries(side)) {
			if (typeof value !== "string" || value.trim() === "") problems.push(`blank:${lang}:${key}`);
		}
	}
	for (const [lang, other] of [["en", "ko"], ["ko", "en"]] as const) {
		for (const key of Object.keys(sides[lang]!)) if (!(key in sides[other]!)) problems.push(`only-${lang}:${key}`);
	}
	return problems.sort();
}

export function dictionaryFiles(dir = WEB_I18N_DIR): string[] {
	return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".js")).sort().map((name) => join(dir, name)) : [];
}
