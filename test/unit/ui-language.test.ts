import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as lang from "../../src/ui-language.ts";
import * as web from "../../web/i18n.js";
import { dictionaryFiles, dictionaryProblems } from "./i18n-dictionaries.ts";
import { GUARDS } from "./ui-language.guards.ts";

for (const guard of GUARDS) test(`ui language guard: ${guard.name}`, () => guard.run({ lang, web }));

const ROOT = join(import.meta.dir, "../..");

test("the gateway serves the language setting on both ports and broadcasts ui-language.updated", () => {
	const main = readFileSync(join(ROOT, "src/main.ts"), "utf8");
	const handler = main.slice(main.indexOf("async function handle(req: Request"), main.indexOf("async function runtimeApi("));
	expect(handler).toContain("if (url.pathname === UI_LANGUAGE_PATH)");
	expect(handler).toContain("handleUiLanguage(req, runtimeHome(),");
	expect(handler).toMatch(/conv: "\*", type: UI_LANGUAGE_EVENT, data: \{ language \}/);
});

test("every web/i18n dictionary has the same non-blank keys in English and Korean", async () => {
	for (const file of dictionaryFiles()) {
		const dict = (await import(file)).default;
		expect({ file: basename(file), problems: dictionaryProblems(dict) }).toEqual({ file: basename(file), problems: [] });
	}
});

test("the dictionary check reports missing sides, blank strings and keys in only one language", () => {
	expect(dictionaryProblems({ en: { "a.x": "X", "a.y": "Y" }, ko: { "a.x": "엑스", "a.z": " " } }))
		.toEqual(["blank:ko:a.z", "only-en:a.y", "only-ko:a.z"]);
	expect(dictionaryProblems({ en: { "a.x": "X" } })).toEqual(["missing:ko", "only-en:a.x"]);
	expect(dictionaryProblems(null)).toEqual(["missing:en", "missing:ko"]);
	expect(dictionaryProblems({ en: { "a.x": "X" }, ko: { "a.x": "엑스" } })).toEqual([]);
});

test("web/i18n.d.ts declares every export of web/i18n.js", () => {
	const types = readFileSync(join(ROOT, "web/i18n.d.ts"), "utf8");
	for (const name of Object.keys(web)) expect(types).toMatch(new RegExp(`export (?:const|function) ${name}\\b`));
});
