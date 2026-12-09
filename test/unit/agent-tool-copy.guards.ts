import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Shipped copy shared by the web and the Android app: the Android tool card and tool error words equal the web's in English and Korean.
// The tree is a parameter so the mutation run checks a mutated copy (test/mutation/agent-tool-copy.test.ts).

export interface Modules { readonly root: string }

const SCREENS = "android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt";

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: SCREENS, anchor: "\"screens.tool.actionTitle\" to (", lines: 7 },
	{ file: SCREENS, anchor: "// A tool access refusal in plain words (core toolErrorText)", lines: 46 },
];

export async function load(_src: string, root: string): Promise<Modules> {
	return { root };
}

function webValues(root: string, key: string, dictionary = "decisions"): string[] {
	const text = readFileSync(join(root, `web/i18n/${dictionary}.js`), "utf8");
	return [...text.matchAll(new RegExp(`"${key.replaceAll(".", "\\.")}": "([^"]*)"`, "g"))].map((match) => match[1]!);
}
function androidValues(root: string, key: string): string[] {
	const text = readFileSync(join(root, SCREENS), "utf8");
	const at = text.indexOf(`"${key}" to (`);
	if (at < 0) return [];
	const entry = text.slice(at, text.indexOf("),", at));
	return [...entry.matchAll(/"([^"]*)"/g)].map((match) => match[1]!).slice(1);
}

const ACTION_CARD: readonly [web: string, android: string][] = [
	["decisions.tool.action.title", "screens.tool.actionTitle"], ["decisions.tool.action.duration", "screens.tool.actionDuration"],
	["decisions.tool.action.note", "screens.tool.actionNote"], ["decisions.tool.action.restriction", "screens.tool.actionRestriction"],
];
// The error keys the Android dictionary had when the copy was checked; a key lost from the file fails instead of shrinking the check.
const ERROR_KEYS = ["response", "principal", "digest", "blocked", "grant", "gone", "policy", "forbidden", "operation", "invalid", "epoch", "duplicate",
	"missing", "generic", "network"];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the Android action card copy equals the web action card copy in English and Korean", run: ({ root }) => {
		for (const [web, android] of ACTION_CARD) {
			strictEqual(webValues(root, web).length, 2, web);
			deepStrictEqual(androidValues(root, android), webValues(root, web), android);
		}
	} },
	{ name: "every Android tool error text equals the web text it copies in English and Korean (F2-r2 R1)", run: ({ root }) => {
		const keys = [...readFileSync(join(root, SCREENS), "utf8").matchAll(/"screens\.tool\.error\.(\w+)" to \(/g)].map((match) => match[1]!);
		deepStrictEqual(keys, ERROR_KEYS);
		for (const key of keys) {
			const web = key === "network" ? webValues(root, "agents.tool.error.network", "agents") : webValues(root, `decisions.tool.error.${key}`);
			strictEqual(web.length, 2, key);
			ok(web.every((text) => text.length > 0), key);
			deepStrictEqual(androidValues(root, `screens.tool.error.${key}`), web, key);
		}
	} },
];
