import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// C8 shipped copy: the Android one-shot action card shows exactly the web card's en/ko wording.
const ROOT = join(import.meta.dir, "../..");
const pairs: [web: string, android: string][] = [
	["decisions.tool.action.title", "screens.tool.actionTitle"], ["decisions.tool.action.duration", "screens.tool.actionDuration"],
	["decisions.tool.action.note", "screens.tool.actionNote"], ["decisions.tool.action.restriction", "screens.tool.actionRestriction"],
];

function webValues(key: string): string[] {
	const text = readFileSync(join(ROOT, "web/i18n/decisions.js"), "utf8");
	return [...text.matchAll(new RegExp(`"${key.replaceAll(".", "\\.")}": "([^"]*)"`, "g"))].map((match) => match[1]!);
}
function androidValues(key: string): string[] {
	const text = readFileSync(join(ROOT, "android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt"), "utf8");
	const at = text.indexOf(`"${key}" to (`);
	if (at < 0) return [];
	const entry = text.slice(at, text.indexOf("),", at));
	return [...entry.matchAll(/"([^"]*)"/g)].map((match) => match[1]!).slice(1);
}

test("the Android action card copy equals the web action card copy in English and Korean", () => {
	for (const [web, android] of pairs) {
		expect(webValues(web)).toHaveLength(2);
		expect(androidValues(android)).toEqual(webValues(web));
	}
});
