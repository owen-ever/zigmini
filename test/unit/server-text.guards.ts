import { strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as OwnerGuardModule from "../../src/owner-guard.ts";
import type * as ServerTextModule from "../../src/server-text.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the server text helper (src/server-text.ts, improvement 253).

export interface Modules {
	readonly text: typeof ServerTextModule;
	readonly owner: typeof OwnerGuardModule;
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
	{ name: "improvement-700-a-text-with-a-windows-wording-uses-it-on-windows-only", run: async (m) => {
		const place = { en: "On the Mac {n}", ko: "맥에서 {n}", windows: { en: "On the PC {n}", ko: "PC에서 {n}" } };
		const refused = async () => (await (await m.owner.macOnly(new Request("http://127.0.0.1/"), false, { ownerRefusal: () => null }))!.json() as { message: string }).message;
		try {
			for (const [platform, en, ko] of [["darwin", "On the Mac 1", "맥에서 1"], ["win32", "On the PC 1", "PC에서 1"], ["linux", "On the Mac 1", "맥에서 1"]] as const) {
				m.text.setServerPlatform(platform);
				strictEqual(m.text.say(place, { n: 1 }), en);
				strictEqual(m.text.textIn("ko", place, { n: 1 }), ko);
				strictEqual(m.text.say(GREETING, { name: "A", count: 2 }), "Hello A, 2 new");
				strictEqual(await refused(), `This is only accepted in the gateway web page on the ${platform === "win32" ? "PC" : "Mac"} itself (http://127.0.0.1)`);
			}
		} finally {
			m.text.setServerPlatform(process.platform);
		}
	} },
	{ name: "text-of-any-language-is-recognized", run: (m) => {
		strictEqual(m.text.isTextOf("Hello {name}, {count} new", GREETING), true);
		strictEqual(m.text.isTextOf("{name}님, 새 항목 {count}개", GREETING), true);
		strictEqual(m.text.isTextOf("Hello", GREETING), false);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/server-text.ts", anchor: "let platform: string", lines: 1 },
	{ file: "src/server-text.ts", anchor: "export function setServerPlatform(" },
	{ file: "src/server-text.ts", anchor: "export function textIn(" },
	{ file: "src/server-text.ts", anchor: "export function isTextOf(" },
	{ file: "src/server-text.ts", anchor: "export function say(" },
];

export const load = async (src: string): Promise<Modules> => ({ text: await import(join(src, "server-text.ts")), owner: await import(join(src, "owner-guard.ts")) }) as Modules;
