import { expect, test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./memo-copy-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
const read = (path: string) => Bun.file(join(ROOT, path)).text();

for (const guard of GUARDS) test(`memo copy guard: ${guard.name}`, () => guard.run(modules));

test("the memo's head has one copy button after the one for images, and it waits for words", async () => {
	const head = (await read("web/index.html")).match(/<div class="memo-head">.*<\/div>/)?.[0] ?? "";
	expect(head).toMatch(/id="memo-add-image"[^>]*>[^<]+<\/button><button class="text-btn" id="memo-copy" type="button" data-i18n="memo\.copy" disabled>Copy<\/button><\/div>$/);
});

test("the button says what the app's says, in both languages", async () => {
	const { getLanguage, setLanguage, t } = modules.i18n;
	const app = await read("android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt");
	const before = getLanguage();
	try {
		for (const word of ["copy", "copied"]) {
			const [, en, ko] = app.match(new RegExp(`"screens\\.memo\\.${word}" to \\("([^"]+)" to "([^"]+)"\\)`)) ?? [];
			expect(en).toBeString();
			for (const [language, words] of [["en", en], ["ko", ko]] as const) {
				setLanguage(language, null as unknown as Document);
				expect(t(`memo.${word}`)).toBe(words!);
			}
		}
	} finally {
		setLanguage(before, null as unknown as Document);
	}
});
