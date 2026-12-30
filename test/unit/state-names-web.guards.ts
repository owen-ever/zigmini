import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 938: the web page and the Android app write the states of a work in their own dictionaries, and four English names had
// drifted apart. These guards read both and compare them, so neither can change a name or gain a state alone. No name is
// written here: the dictionaries are the only source.
// Unmutated in test:all (state-names-web.test.ts); against seeded mutants in test/mutation/state-names-web.test.ts.

const KOTLIN = "android/core/src/main/kotlin/dev/zigmini/core/strings";
/** The names on the work cards and at the head of a work conversation, and the names in the inbox. */
const CARD = { web: "workstatus", webPrefix: "workstatus.state.", app: "WorkStatusUiStrings", appPrefix: "workstate." };
const INBOX = { web: "decisions", webPrefix: "decisions.work.", app: "ScreensStrings", appPrefix: "screens.workStatus." };
/** The inbox words these two for the person who reads it: an answer is what it asks for, and "unknown" is not a check in progress. */
const OWN_INBOX_WORDING = new Set(["waiting_input", "unknown"]);

type Names = Readonly<Record<string, { readonly en: string; readonly ko: string }>>;
export interface Modules {
	readonly card: { readonly web: Names; readonly app: Names };
	readonly inbox: { readonly web: Names; readonly app: Names };
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	// The English and the Korean line of each web dictionary that holds state names.
	{ file: "web/i18n/workstatus.js", anchor: '"workstatus.state.running": "In progress"', lines: 1 },
	{ file: "web/i18n/workstatus.js", anchor: '"workstatus.state.running": "진행 중"', lines: 1 },
	{ file: "web/i18n/decisions.js", anchor: '"decisions.work.running": "In progress"', lines: 1 },
	{ file: "web/i18n/decisions.js", anchor: '"decisions.work.running": "실행 중"', lines: 1 },
	{ file: `${KOTLIN}/WorkStatusUiStrings.kt`, anchor: '"workstate.Running"', lines: 13 },
	{ file: `${KOTLIN}/ScreensStrings.kt`, anchor: '"screens.workStatus.submitted"', lines: 8 },
];

/** A changed English name, Korean name or state key, on either side. */
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "web-name", pattern: /(?<="(?:workstatus\.state|decisions\.work)\.[a-z_]+": ")[^"]+/g, replace: (m) => `${m}?` },
	{ name: "web-state", pattern: /(?<="(?:workstatus\.state|decisions\.work)\.)[a-z_]+(?=": )/g, replace: (m) => `${m}_other` },
	{ name: "app-english", pattern: /(?<=" to \(")[^"]+/g, replace: (m) => `${m}?` },
	{ name: "app-korean", pattern: /(?<=[^(]" to ")[^"]+/g, replace: (m) => `${m}?` },
	{ name: "app-state", pattern: /(?<="(?:workstate|screens\.workStatus)\.)[A-Za-z_]+(?=" to )/g, replace: (m) => `${m}Other` },
];

async function webNames(root: string, file: string, prefix: string): Promise<Names> {
	const dictionary = (await import(join(root, "web/i18n", `${file}.js`))).default as Record<"en" | "ko", Record<string, string>>;
	const states = (lang: "en" | "ko") => Object.keys(dictionary[lang]).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
	const all = new Set([...states("en"), ...states("ko")]);
	return Object.fromEntries([...all].map((state) => [state, { en: dictionary.en[prefix + state]!, ko: dictionary.ko[prefix + state]! }]));
}

/** The app keys a state by its enum name (WaitingInput); the web and the gateway say waiting_input. */
const wireState = (state: string) => state.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();

function appNames(root: string, file: string, prefix: string): Names {
	const source = readFileSync(join(root, KOTLIN, `${file}.kt`), "utf8");
	const key = prefix.replaceAll(".", "\\.");
	const entries = [...source.matchAll(new RegExp(`^\\s*"${key}(\\w+)" to \\("([^"]*)" to "([^"]*)"\\),`, "gm"))];
	// An entry written another way would otherwise drop out of the comparison without a word.
	strictEqual(entries.length, source.match(new RegExp(`"${key}\\w+" to`, "g"))?.length, `${file}.kt: every ${prefix} entry is read`);
	return Object.fromEntries(entries.map(([, state, en, ko]) => [wireState(state!), { en: en!, ko: ko! }]));
}

function sameNames({ web, app }: { web: Names; app: Names }): void {
	ok(Object.keys(web).length > 0, "the web states are read");
	deepStrictEqual(Object.keys(web).sort(), Object.keys(app).sort(), "both sides name the same states");
	for (const state of Object.keys(web)) deepStrictEqual(web[state], app[state], `${state} has one English and one Korean name`);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-web-card-and-the-app-card-name-every-state-alike", run: (m) => sameNames(m.card) },
	{ name: "the-web-inbox-and-the-app-inbox-name-every-state-alike", run: (m) => sameNames(m.inbox) },
	{ name: "the-inbox-says-the-english-name-of-the-card", run: (m) => {
		for (const side of ["web", "app"] as const) {
			const shared = Object.keys(m.inbox[side]).filter((state) => state in m.card[side] && !OWN_INBOX_WORDING.has(state));
			ok(shared.length > 0, `${side}: the inbox and the cards share states`);
			for (const state of shared) strictEqual(m.inbox[side][state]!.en, m.card[side][state]!.en, `${side}: ${state}`);
		}
	} },
];

export const load = async (_src: string, root: string): Promise<Modules> => {
	const both = async (names: typeof CARD) => ({ web: await webNames(root, names.web, names.webPrefix), app: appNames(root, names.app, names.appPrefix) });
	return { card: await both(CARD), inbox: await both(INBOX) };
};
