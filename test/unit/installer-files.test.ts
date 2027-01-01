import { expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// Improvement 1026: the two files that a person opens to install zigmini. Nothing else reads their texts, so a missing one shows only on that person's screen.
const ROOT = join(import.meta.dir, "../../installer");
const cmd = readFileSync(join(ROOT, "windows/zigmini-setup.cmd"), "utf8");
const sh = readFileSync(join(ROOT, "mac/zigmini-setup.sh"), "utf8");
/** Columns in a console: Hangul takes two. */
const columns = (text: string) => [...text].reduce((sum, sign) => sum + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7a3]/.test(sign) ? 2 : 1), 0);
const keys = (found: Iterable<RegExpMatchArray>, lang: string) => [...new Set([...found].filter((hit) => hit[1] === lang).map((hit) => hit[2]))].sort();

test("the Windows file has lines that cmd.exe can jump in, and texts that fit in its window", () => {
	expect(cmd).not.toMatch(/[^\r]\n/);
	const texts = [...cmd.matchAll(/^#(?:en|ko)\.\w+\|(.*)\r$/gm)].map((hit) => hit[1]!);
	expect(texts.length).toBeGreaterThan(40);
	expect(texts.filter((text) => columns(text) > 78)).toEqual([]);
});

test("each text that the Windows file shows is there in both languages", () => {
	const texts = (lang: string) => keys(cmd.matchAll(/^#(en|ko)\.(\w+)\|./gm), lang);
	const shown = [...new Set([...cmd.matchAll(/^\s*(?:if .*?)?call :(?:say|stop) (\w+)/gm)].map((hit) => hit[1]))].sort();
	expect(texts("ko")).toEqual(texts("en"));
	expect(shown).toEqual(texts("en"));
});

test("each text that the Mac file shows is there in both languages, and the file can be run", () => {
	const texts = (lang: string) => keys(sh.matchAll(/^\t\t(en|ko)\.(\w+)\) echo "./gm), lang);
	const shown = [...new Set([...sh.matchAll(/\b(?:say|stop) ([a-z]+)/g)].map((hit) => hit[1]))].sort();
	expect(texts("ko")).toEqual(texts("en"));
	expect(shown).toEqual(texts("en"));
	expect(statSync(join(ROOT, "mac/zigmini-setup.sh")).mode & 0o111).toBe(0o111);
});

test("both files bring the same version of Bun", () => {
	const version = (text: string) => /BUN_VERSION=(\d+\.\d+\.\d+)/.exec(text)?.[1];
	expect(version(cmd)).toBeDefined();
	expect(version(cmd)).toBe(version(sh));
});

test("the command that brings zigmini gives up a line that stands still, as the download of Bun does", () => {
	expect(cmd).toMatch(/\r\nset "BUN_CONFIG_HTTP_IDLE_TIMEOUT=30"\r\n"%BUN%" add -g /);
	expect(sh).toMatch(/\tBUN_CONFIG_HTTP_IDLE_TIMEOUT=30 "\$BUN" add -g /);
	for (const text of [cmd, sh]) expect(text).toContain("--speed-limit 1 --speed-time 60");
});
