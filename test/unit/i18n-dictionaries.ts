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

/** Improvement 700: the words that belong to a Mac (맥락, "context", does not), and the ending of a key that holds the Windows wording. */
export const MAC_WORDS = /\bMacs?\b|macOS|Terminal app|press Return|[Kk]eychain|맥(?!락)|터미널 앱|Return 키|키체인/;
export const WINDOWS_KEY = "@windows";

/** The texts that name the Mac and need no Windows wording, because a Windows PC never shows them. The reason is the value. */
export const NOT_ON_WINDOWS: Readonly<Record<string, string>> = {
	"head.voiceInstall.tip": "voice is not in the Windows version, so the install button stays hidden",
	"tour.step.aside": "Aside runs on Macs only, so the tour leaves the step out on Windows",
	"gc.reason.no_macos_trash": "moveToTrash answers this only on a Mac; Windows has its own Recycle Bin reasons",
	"schedules.field.scriptNote": "the note under a script, and the form cannot choose a script on Windows",
	"documents.title": "the file picker never opens without the file attachment capability, which Windows does not have",
	"documents.host_access_denied": "an error of a selected file, and no file can be selected on Windows",
	"documents.entry.host_access_denied": "a row of the file picker, which never opens on Windows",
};

/** The texts with a Windows wording for another reason than the word Mac. The reason is the value. */
export const OTHER_ON_WINDOWS: Readonly<Record<string, string>> = {
	"qrSlot.unset": "after the choice, a Windows PC may still wait for an administrator's approval",
};

export function dictionaryFiles(dir = WEB_I18N_DIR): string[] {
	return existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith(".js")).sort().map((name) => join(dir, name)) : [];
}
