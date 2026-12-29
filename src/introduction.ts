import { fileURLToPath } from "node:url";
import type { Language } from "./cli/messages.ts";
import { readUiLanguage } from "./ui-language.ts";

/**
 * Improvement 886: main can introduce zigmini. What it says and how it uses the manual is in one file per UI language, which main
 * reads only when the user asks. Main's instructions carry just the line below, and a work session carries nothing.
 */
const INTRODUCTION_FILES: Readonly<Record<Language, string>> = {
	en: fileURLToPath(new URL("../assets/agent/introduction.md", import.meta.url)),
	ko: fileURLToPath(new URL("../assets/agent/introduction.ko.md", import.meta.url)),
};

/**
 * The line that points main to the file of the language in Settings. It is made for every turn, so a language change reaches an open
 * conversation; an engine skill would keep the language the session started with. Nothing else in it may vary between turns: the
 * model provider reads the instructions from its cache only while they stay the same.
 */
export function introductionPrompt(home: string): string {
	return `When the user asks what you or zigmini are or can do, how a zigmini feature works, or where the manual is, first read ${INTRODUCTION_FILES[readUiLanguage(home)]} and follow it. Do not introduce yourself otherwise.`;
}
