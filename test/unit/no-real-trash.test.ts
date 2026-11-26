import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { moveToTrash } from "../../src/housekeeping/trash.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Bug 384: code must not ask Finder to delete or trash through AppleScript. Finder queued such requests while it emptied
// the Trash and later showed the operator a password prompt.
// Bug 450: tests and check scripts must not move what they made into the operator's Trash (~/.Trash or /usr/bin/trash).
// One test:all run moved about 7.4 GiB there. Tests remove their own temp folders with test/fixtures/owned-temp.ts.
const ROOT = join(import.meta.dir, "../..");
const CODE = /\.(?:ts|tsx|js|mjs|cjs|sh|py|kts|gradle|swift|applescript|scpt)$/;
const FINDER = /tell\s+application\s+\\?["']Finder\\?["']/i;
const OSASCRIPT = /\bosascript\b/;
const REAL_TRASH = /\/usr\/bin\/trash\b|\.Trash\b/;
const FINDER_ALLOWED: Readonly<Record<string, string>> = {
	"src/housekeeping/trash.ts": "product fallback when /usr/bin/trash is missing (macOS before 15); main decides its change (bug 384)",
	"test/unit/housekeeping-trash.test.ts": "pins the argv of the product fallback above",
	"test/unit/housekeeping-engine.guards.ts": "pins the argv of the product fallback above",
	"test/unit/no-real-trash.test.ts": "this guard holds the patterns it looks for",
};
const REAL_TRASH_ALLOWED: Readonly<Record<string, string>> = {
	"scripts/fresh-install-check.ts": "pre-publish install check, not a test: its run folder is in ~/.zigmini/qa, outside the temp roots, once per publish",
	"test/fixtures/agent-collaboration-web-qa.ts": "manual browser QA: the browser saves its files in ~/Downloads, outside the temp roots",
	"test/unit/housekeeping-trash.test.ts": "pins the argv of the product trash command with fake tools and never runs it",
	"test/unit/no-real-trash.test.ts": "this guard holds the patterns it looks for",
};
const testCode = (path: string) => path.startsWith("test/") || path.startsWith("scripts/");

async function trackedCode(): Promise<string[]> {
	const child = Bun.spawn(["git", "-C", ROOT, "ls-files", "-z"], { stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_MASTER: "1" } });
	const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
	if (code !== 0) throw new Error("git_ls_files_failed");
	return out.split("\0").filter((path) => CODE.test(path) && !path.startsWith(".omo/"));
}

const finderCall = (text: string) => FINDER.test(text) || OSASCRIPT.test(text);
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

test("no tracked code calls Finder or osascript outside the listed exceptions", async () => {
	const files = await trackedCode();
	expect(files.length).toBeGreaterThan(100);
	expect(files.filter((path) => !(path in FINDER_ALLOWED) && finderCall(read(path)))).toEqual([]);
});

test("no tracked test or check script names the real Trash outside the listed exceptions", async () => {
	const files = (await trackedCode()).filter(testCode);
	expect(files.length).toBeGreaterThan(100);
	expect(files.filter((path) => !(path in REAL_TRASH_ALLOWED) && REAL_TRASH.test(read(path)))).toEqual([]);
});

test("every exception still exists and still needs its exception", async () => {
	const files = new Set(await trackedCode());
	const stale = [
		...Object.keys(FINDER_ALLOWED).filter((path) => !files.has(path) || !finderCall(read(path))),
		...Object.keys(REAL_TRASH_ALLOWED).filter((path) => !files.has(path) || !testCode(path) || !REAL_TRASH.test(read(path))),
	];
	expect(stale).toEqual([]);
});

test("the patterns catch the Finder and Trash forms the fixtures used", () => {
	for (const line of [
		'Bun.spawn(["osascript", "-e", `tell application "Finder" to delete POSIX file ${root}`])',
		"osascript -e 'tell application \"Finder\"' -e 'delete POSIX file \"/tmp/zgw-x\"'",
		'["on run argv", "tell application \\"Finder\\" to delete (POSIX file (item 1 of argv))", "end run"]',
	]) expect(FINDER.test(line), line).toBe(true);
	expect(OSASCRIPT.test("/usr/bin/osascript")).toBe(true);
	expect(OSASCRIPT.test("/usr/bin/trash")).toBe(false);
	for (const line of [
		'renameSync(temp, join(homedir(), ".Trash", `${basename(temp)}-${Date.now()}`));',
		'const child = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });',
		'trash = Path(os.environ["HOME"]) / ".Trash"',
	]) expect(REAL_TRASH.test(line), line).toBe(true);
	for (const line of ['join(home, "agents", ".trash")', 'import { moveToTrash } from "../../src/housekeeping/trash.ts";', '".Trashcan"']) {
		expect(REAL_TRASH.test(line), line).toBe(false);
	}
});

test("bug 450: in a test the product trash command is refused, so the file stays where the test made it", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-real-trash-refused-"));
	try {
		const file = join(dir, "made-by-test.txt");
		writeFileSync(file, "x");
		const result = await moveToTrash(file, "temp-dir");
		expect(result.ok).toBe(false);
		expect(result.error).toStartWith("trash_exit_97: real_trash_refused_in_tests: ");
		expect(existsSync(file)).toBe(true);
	} finally {
		removeOwnedTemp(dir);
	}
});
