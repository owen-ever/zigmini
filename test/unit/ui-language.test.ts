import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import * as lang from "../../src/ui-language.ts";
import * as web from "../../web/i18n.js";
import { dictionaryFiles, dictionaryProblems, MAC_WORDS, NOT_ON_WINDOWS, OTHER_ON_WINDOWS, WINDOWS_KEY } from "./i18n-dictionaries.ts";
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

test("improvement 700: every dictionary text is unchanged on a Mac, and on a Windows PC no text it can show names the Mac", async () => {
	const exempt = new Set<string>();
	const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((match) => match[0]).sort();
	try {
		for (const file of dictionaryFiles()) {
			const dict = (await import(file)).default as Record<"en" | "ko", Record<string, string>>;
			web.registerStrings(dict);
			for (const lang of web.UI_LANGUAGES) {
				web.setLanguage(lang, null);
				for (const [key, original] of Object.entries(dict[lang])) {
					const name = `${basename(file)}:${lang}:${key}`;
					if (key.endsWith(WINDOWS_KEY)) {
						const plain = key.slice(0, -WINDOWS_KEY.length);
						const mac = dict[lang][plain];
						if (!(plain in OTHER_ON_WINDOWS)) expect(mac, name).toMatch(MAC_WORDS);
						expect(placeholders(original), name).toEqual(placeholders(mac!));
						continue;
					}
					web.setWindows(false);
					expect(web.t(key), name).toBe(original);
					web.setWindows(true);
					const shown = web.t(key);
					if (key in NOT_ON_WINDOWS && MAC_WORDS.test(shown)) exempt.add(key);
					else expect(shown, name).not.toMatch(MAC_WORDS);
					if (!MAC_WORDS.test(original) && !(key in OTHER_ON_WINDOWS)) expect(shown, name).toBe(original);
				}
			}
		}
	} finally {
		web.setWindows(false);
		web.setLanguage("en", null);
	}
	// An exception that no text needs any more has to go.
	expect([...exempt].sort()).toEqual(Object.keys(NOT_ON_WINDOWS).sort());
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
