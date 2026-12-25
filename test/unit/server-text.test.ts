import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as owner from "../../src/owner-guard.ts";
import * as text from "../../src/server-text.ts";
import { MAC_WORDS } from "./i18n-dictionaries.ts";
import { GUARDS } from "./server-text.guards.ts";

for (const guard of GUARDS) test(`server text guard: ${guard.name}`, () => guard.run({ owner, text }));

/** The server texts that name the Mac and that a Windows PC never sends, by file and first words. The command line's own table (src/cli/messages.ts) has its Windows rows. */
const MAC_ONLY_TEXTS = [
	// Windows has neither feature, and the sentence says so there.
	"runtime/platform.ts: Moving an old installation is a Mac feat", "runtime/platform.ts: The heavy command queue is a developer t",
	// A Windows gateway registers no service watch (src/cli/launchd.ts ensureWatchAgent).
	"server-text.ts: {services}: macOS had lost the registrat",
	// Windows refuses a scheduled script before its card opens (script_unsupported).
	"server-text.ts: If you allow this, the script runs at ea",
];

test("improvement 700: every server text that names the Mac has a Windows wording that does not, except the listed Mac-only ones", () => {
	const src = join(import.meta.dir, "../../src");
	const string = '"((?:[^"\\\\]|\\\\.)*)"';
	const pair = new RegExp(`\\ben: ${string},\\s*ko: ${string},?\\s*(?:windows: \\{\\s*en: ${string},\\s*ko: ${string})?`, "g");
	const bare: string[] = [];
	let worded = 0;
	for (const file of [...new Bun.Glob("**/*.ts").scanSync(src)].map((name) => name.replaceAll("\\", "/")).sort()) {
		if (file === "cli/messages.ts") continue;
		for (const [, en, ko, windowsEn, windowsKo] of readFileSync(join(src, file), "utf8").matchAll(pair)) {
			if (!MAC_WORDS.test(en!) && !MAC_WORDS.test(ko!)) continue;
			if (windowsEn === undefined || windowsKo === undefined) { bare.push(`${file}: ${en!.slice(0, 40)}`); continue; }
			worded++;
			expect(`${windowsEn} ${windowsKo}`).not.toMatch(MAC_WORDS);
		}
	}
	expect(bare.sort()).toEqual([...MAC_ONLY_TEXTS].sort());
	expect(worded).toBeGreaterThan(0);
});

test("the gateway reads the saved UI language for server text before it serves anything", () => {
	const main = readFileSync(join(import.meta.dir, "../../src/main.ts"), "utf8");
	const at = main.indexOf("setServerLanguage(() => readUiLanguage(runtimeHome()));");
	expect(at).toBeGreaterThan(0);
	expect(at).toBeLessThan(main.indexOf("Bun.serve<Conn>("));
});
