import { strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as ServerTextModule from "../../src/server-text.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the server text helper (src/server-text.ts, improvement 253).

export interface Modules {
	readonly text: typeof ServerTextModule;
}

const GREETING = { en: "Hello {name}, {count} new", ko: "{name}님, 새 항목 {count}개" } as const;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-default-language-is-english-until-main-sets-a-source", run: (m) => {
		strictEqual(m.text.serverLanguage(), "en");
		strictEqual(m.text.say(GREETING, { name: "A", count: 2 }), "Hello A, 2 new");
	} },
	{ name: "the-source-is-read-each-time-text-is-made", run: (m) => {
		let lang: "en" | "ko" = "ko";
		m.text.setServerLanguage(() => lang);
		try {
			strictEqual(m.text.serverLanguage(), "ko");
			strictEqual(m.text.say(GREETING, { name: "A", count: 0 }), "A님, 새 항목 0개");
			lang = "en";
			strictEqual(m.text.say(GREETING, { name: "B", count: 1 }), "Hello B, 1 new");
		} finally {
			m.text.setServerLanguage(() => "en");
		}
	} },
	{ name: "placeholders-without-a-value-stay-as-written", run: (m) => {
		strictEqual(m.text.textIn("en", GREETING, { name: "C" }), "Hello C, {count} new");
		strictEqual(m.text.textIn("ko", GREETING), "{name}님, 새 항목 {count}개");
		strictEqual(m.text.textIn("en", { en: "{toString}", ko: "" }), "{toString}");
		strictEqual(m.text.textIn("en", { en: "x{a}y{a}", ko: "" }, { a: "-" }), "x-y-");
	} },
	{ name: "text-of-any-language-is-recognized", run: (m) => {
		strictEqual(m.text.isTextOf("Hello {name}, {count} new", GREETING), true);
		strictEqual(m.text.isTextOf("{name}님, 새 항목 {count}개", GREETING), true);
		strictEqual(m.text.isTextOf("Hello", GREETING), false);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/server-text.ts", anchor: "export function textIn(" },
	{ file: "src/server-text.ts", anchor: "export function isTextOf(" },
	{ file: "src/server-text.ts", anchor: "export function say(" },
];

export const load = async (src: string): Promise<Modules> => ({ text: await import(join(src, "server-text.ts")) }) as Modules;
