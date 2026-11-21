import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Bug 384: code must not ask Finder to delete or trash through AppleScript. Finder queued such requests while it emptied
// the Trash and later showed the operator a password prompt. Tests trash with test/fixtures/owned-trash.ts instead.
const ROOT = join(import.meta.dir, "../..");
const CODE = /\.(?:ts|tsx|js|mjs|cjs|sh|py|kts|gradle|swift|applescript|scpt)$/;
const FINDER = /tell\s+application\s+\\?["']Finder\\?["']/i;
const OSASCRIPT = /\bosascript\b/;
const ALLOWED: Readonly<Record<string, string>> = {
	"src/housekeeping/trash.ts": "product fallback when /usr/bin/trash is missing (macOS before 15); main decides its change (bug 384)",
	"test/unit/housekeeping-trash.test.ts": "pins the argv of the product fallback above",
	"test/unit/housekeeping-engine.guards.ts": "pins the argv of the product fallback above",
	"test/unit/no-finder-trash.test.ts": "this guard holds the patterns it looks for",
};

async function trackedCode(): Promise<string[]> {
	const child = Bun.spawn(["git", "-C", ROOT, "ls-files", "-z"], { stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_MASTER: "1" } });
	const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
	if (code !== 0) throw new Error("git_ls_files_failed");
	return out.split("\0").filter((path) => CODE.test(path) && !path.startsWith(".omo/"));
}

test("no tracked code calls Finder or osascript outside the listed exceptions", async () => {
	const files = await trackedCode();
	expect(files.length).toBeGreaterThan(100);
	const found = files.filter((path) => !(path in ALLOWED)).filter((path) => {
		const text = readFileSync(join(ROOT, path), "utf8");
		return FINDER.test(text) || OSASCRIPT.test(text);
	});
	expect(found).toEqual([]);
});

test("every exception still exists and still needs its exception", async () => {
	const files = new Set(await trackedCode());
	const stale = Object.keys(ALLOWED).filter((path) => {
		if (!files.has(path)) return true;
		const text = readFileSync(join(ROOT, path), "utf8");
		return !(FINDER.test(text) || OSASCRIPT.test(text));
	});
	expect(stale).toEqual([]);
});

test("the patterns catch the Finder delete forms the fixtures used", () => {
	for (const line of [
		'Bun.spawn(["osascript", "-e", `tell application "Finder" to delete POSIX file ${root}`])',
		"osascript -e 'tell application \"Finder\"' -e 'delete POSIX file \"/tmp/zgw-x\"'",
		'["on run argv", "tell application \\"Finder\\" to delete (POSIX file (item 1 of argv))", "end run"]',
	]) expect(FINDER.test(line), line).toBe(true);
	expect(OSASCRIPT.test("/usr/bin/osascript")).toBe(true);
	expect(OSASCRIPT.test("/usr/bin/trash")).toBe(false);
});
