// Bug 643: test/doc-tests.json lists the tests that read repository documentation. zigmini merge-check asks a work to run
// them when such documentation changed (verdict doc_tests, exit 4) instead of running no test at all. These guards keep the
// list complete: every code file whose text names a repository documentation path (or points at the docs folder, or lists
// tracked files) must be a listed test, a module that a listed test imports, or an exception below with its reason.
// The check reads text, not runs: a path assembled at run time from pieces is not seen.
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DOC_TESTS_FILE, isDocPath, parseDocTests, untestedDoc } from "../../src/merge/classify.ts";

const ROOT = join(import.meta.dir, "../..");
const CODE = /\.(?:ts|tsx|js|mjs|cjs)$/;
const CODE_ROOTS = /^(?:bin|host|scripts|src|test|web)\//;
/** A path from a source file to the repository docs folder: "../docs", "../../docs/", or join(dir, "..", "docs"). */
const DOCS_DIR = /\.\.\/docs\b|["'`]\.\.["'`]\s*,\s*["'`]docs["'`]/;
const LS_FILES = /\bls-files\b/;
/** This guard holds the patterns it looks for, so the scan skips it. */
const SELF = "test/unit/doc-tests.test.ts";

/** A module that reads documentation through a listed test: the reader's path and the listed test that imports it. */
const READ_VIA: Readonly<Record<string, string>> = {
	"scripts/package-shape.ts": "test/unit/package-shape.test.ts",
	"src/manual.ts": "test/unit/manual.test.ts",
	"test/unit/fresh-install-check.guards.ts": "test/unit/fresh-install-check.test.ts",
	"test/unit/manual.guards.ts": "test/unit/manual.test.ts",
	"test/unit/package-shape.guards.ts": "test/unit/package-shape.test.ts",
};

const TEMP_REPO = "writes or checks a file of that name in its own temporary repository or home, not the repository's file";
/** Code that names documentation but needs no documentation test. `names` are the exact references the scan finds. */
const NOT_READ: Readonly<Record<string, { readonly names: readonly string[]; readonly reason: string }>> = {
	"host/omo-check/source/export.ts": { names: ["ls-files"], reason: "looks for new files in an engine checkout, which a source patch cannot add; reads no documentation text" },
	"scripts/engine-pack.ts": { names: ["README.md"], reason: "writes the README.md of the npm package it makes in a temporary folder; reads no file of the repository's documentation" },
	"scripts/mirror-release.ts": { names: ["README.md"], reason: "writes and uploads the README.md of another repository, made in a folder of its own; reads no file of this repository's documentation" },
	"scripts/mutation-select.ts": { names: ["ls-files"], reason: "lists untracked files to pick mutation targets; reads no documentation text" },
	"src/omo-check-instructions.ts": { names: ["README.md", "host/omo-check/patches/README.md"], reason: "instruction text that tells an agent which file to read; the code reads nothing" },
	"src/security/git-guard.ts": { names: ["ls-files"], reason: "the git guard lists files of the user's repository at run time" },
	"src/security/repo-scan.ts": { names: ["ls-files"], reason: "zigmini scan: the private data check that runs before every dev merge, documentation-only ones too" },
	"test/contract/git-guard-recommit.contract.test.ts": { names: ["README.md"], reason: TEMP_REPO },
	"test/contract/git-guard-subagent.contract.test.ts": { names: ["README.md"], reason: TEMP_REPO },
	"test/contract/git-guard-work.contract.test.ts": { names: ["README.md"], reason: TEMP_REPO },
	"test/contract/git-guard.contract.test.ts": { names: ["README.md"], reason: TEMP_REPO },
	"test/contract/guard-dialog-reopen.contract.test.ts": { names: ["README.md"], reason: TEMP_REPO },
	"test/contract/manual.contract.test.ts": { names: ["docs-dir"], reason: "starts a gateway and compares /api/manual with the files, so any manual text passes; test/unit/manual.test.ts (listed) checks that both files exist" },
	"test/contract/update-cleanup.contract.test.ts": { names: ["AGENTS.md"], reason: TEMP_REPO },
	"test/engine-source/evidence-keep-records.guards.ts": { names: ["ls-files"], reason: "text of the engine line a mutation changes; the guard's repositories are temporary" },
	"test/engine-source/init-deep-advisor.guards.ts": { names: ["AGENTS.md", "README.md"], reason: TEMP_REPO },
	"test/fixtures/init-deep-model.ts": { names: ["AGENTS.md"], reason: TEMP_REPO },
	"test/fixtures/question-card-markdown-web-qa.ts": { names: ["docs/manual.md"], reason: "manual browser QA script, not part of test:all; the name is question text" },
	"test/mutation/private-strings.test.ts": { names: ["ls-files"], reason: "names a source line of repo-scan.ts whose mutant changes nothing; reads no documentation text" },
	"test/unit/engine-store.guards.ts": { names: ["README.md"], reason: "an argument in a made-up list of processes; no file is read" },
	"test/unit/git-guard-memory.test.ts": { names: ["README.md"], reason: TEMP_REPO },
	"test/unit/git-guard.test.ts": { names: ["README.md"], reason: TEMP_REPO },
	"test/unit/heavy-slot.guards.ts": { names: ["README.md"], reason: TEMP_REPO },
	"test/unit/http-answers-gateway.ts": { names: ["docs/manual.md"], reason: "makes the gateway it starts slow to find the file; any manual text passes" },
	"test/unit/merge-check.guards.ts": { names: ["README.md", "README.ko.md", "android/README.ko.md", "docs/operator.ko.md", "docs/patch-notes-next.md",
		"host/omo-check/patches/README.md"], reason: "names in temporary repositories and in path tables for the classifier" },
	"test/unit/merge-turn.guards.ts": { names: ["docs/operator.md"], reason: TEMP_REPO },
	"test/unit/mirrors.guards.ts": { names: ["README.md"], reason: "a file name in temporary folders and in made-up engine packs" },
	"test/unit/no-real-trash.test.ts": { names: ["ls-files"], reason: "reads only tracked code files (its CODE pattern), never documentation" },
	"test/unit/private-strings.test.ts": { names: ["AGENTS.md", "README.md", "docs/security-check.md", "host/omo-check/patches/README.md"], reason: "the same private data check as zigmini scan, which runs before every dev merge, documentation-only ones too" },
	"test/unit/profile-prompt.test.ts": { names: ["AGENTS.md"], reason: TEMP_REPO },
	"test/unit/skill-commands.guards.ts": { names: ["README.md", "ls-files"], reason: "a file name in a made-up engine package in a temporary folder, and an example of a command in a skill; reads no file of the repository" },
	"test/unit/update-cleanup.guards.ts": { names: ["AGENTS.md"], reason: TEMP_REPO },
	"test/unit/engine-pack.guards.ts": { names: ["README.md"], reason: "a file name in the npm package it makes in a temporary folder" },
	"test/unit/release-pack.guards.ts": { names: ["THIRD_PARTY_NOTICES.md", "docs/manual.ko.md", "docs/manual.md"], reason: "file names of a fake package it builds in a temporary folder" },
};

/** The text without comments: block comments, and line comments that start a line or follow a space or punctuation (not a URL). */
export function withoutComments(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[\s;{}(),])\/\/.*$/gm, "$1");
}

/** The documentation references in code `text`: each name of `docs` it contains, "docs-dir" and "ls-files", sorted. */
export function docReferences(text: string, docs: readonly string[]): string[] {
	const code = withoutComments(text);
	const names = docs.filter((doc) => code.includes(doc));
	if (DOCS_DIR.test(code)) names.push("docs-dir");
	if (LS_FILES.test(code)) names.push("ls-files");
	return names.sort();
}

function tracked(): string[] {
	const run = Bun.spawnSync(["git", "-C", ROOT, "ls-files", "-z"], { env: { ...process.env, GIT_MASTER: "1" } });
	if (run.exitCode !== 0) throw new Error(`git ls-files failed: ${run.stderr.toString()}`);
	return run.stdout.toString().split("\0").filter((path) => path !== "");
}

const list = parseDocTests(readFileSync(join(ROOT, DOC_TESTS_FILE), "utf8"));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function referencing(): Map<string, string[]> {
	const files = tracked();
	const docs = files.filter((path) => isDocPath(path) && !untestedDoc(list, path));
	const found = new Map<string, string[]>();
	for (const path of files) {
		if (path === SELF || !CODE.test(path) || !CODE_ROOTS.test(path) || !existsSync(join(ROOT, path))) continue;
		const names = docReferences(read(path), docs);
		if (names.length > 0) found.set(path, names);
	}
	return found;
}

test("the scan finds names, the docs folder and file lists, and skips comments", () => {
	const docs = ["README.md", "docs/setup.md"];
	expect(docReferences('read(join(ROOT, "docs/setup.md")); // see README.md', docs)).toEqual(["docs/setup.md"]);
	expect(docReferences('/** README.md */\nconst DOCS = join(import.meta.dir, "../../docs");', docs)).toEqual(["docs-dir"]);
	expect(docReferences('join(import.meta.dir, "..", "docs")', docs)).toEqual(["docs-dir"]);
	expect(docReferences('spawn(["git", "ls-files"]); fetch("https://example.com/README.md")', docs)).toEqual(["README.md", "ls-files"]);
	expect(docReferences('const glob = "src/**/*.ts"; writeFileSync("README.md", "x");', docs)).toEqual(["README.md"]);
	expect(docReferences('const x = "docs"; // ../docs', docs)).toEqual([]);
});

test("the documentation test list names existing tests, and each untested entry matches a tracked file", () => {
	const files = tracked();
	expect(list.tests.filter((file) => !existsSync(join(ROOT, file)))).toEqual([]);
	expect(list.untested.filter((entry) => !files.some((path) => untestedDoc({ tests: [], untested: [entry] }, path)))).toEqual([]);
	expect(list.untested.filter((entry) => !files.some((path) => isDocPath(path) && untestedDoc({ tests: [], untested: [entry] }, path)))).toEqual([]);
});

/** Full-test files that list files of a repository or name a folder outside the full test, but read no file of ours there. */
const NOT_A_READER: Readonly<Record<string, string>> = {
	"test/unit/ci-workflow.test.ts": "checks that the command of test:all does not name the folder",
	"test/unit/doc-links.test.ts": "lists Markdown files only",
	"test/unit/heavy-slot.guards.ts": "makes a folder of that name in its own temporary project",
	"test/unit/mutation-select.guards.ts": "makes a folder of that name in its own temporary repository",
	"test/unit/skill-commands.guards.ts": "the name is in an example of a command that the build changes; nothing runs it",
};

// Bug 774: these keep outsideFullTest of the list true. The private data check (test/unit/private-strings.test.ts) reads every file as
// well, but it is no reader there: zigmini scan does the same check before every dev merge.
test("the folders outside the full test are really outside it, and their commands use scripts that exist", () => {
	const { typecheck, folders, unitFolder, unitCommand, readers } = list.outsideFullTest!;
	const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
	const files = tracked();
	expect(scripts["test:all"]).toEndWith("'tsc --noEmit && bun scripts/test-split.ts unit && bun scripts/test-split.ts contract'");
	expect(Object.keys(folders).filter((folder) => /^test\/(?:unit|contract)\//.test(folder) || !files.some((path) => path.startsWith(folder)))).toEqual([]);
	expect(files.some((path) => path.startsWith(unitFolder))).toBe(true);
	expect(readers.filter((file) => !files.includes(file))).toEqual([]);
	const used = [typecheck, unitCommand, ...Object.values(folders)].flatMap((command) => [...command.matchAll(/bun run ([\w:-]+)/g)].map((match) => match[1]!));
	expect(used).toContain("typecheck");
	expect(used.filter((name) => !(name in scripts))).toEqual([]);
	expect([...folders["test/engine-source/"]!.matchAll(/bun (test\/\S+\.ts)/g)].map((match) => existsSync(join(ROOT, match[1]!)))).toEqual([true]);
});

test("every full-test file that reads the whole tree or a folder outside the full test is a listed reader or an exception", () => {
	const { folders, readers } = list.outsideFullTest!;
	const names = Object.keys(folders).map((folder) => folder.slice("test/".length, -1)).join("|");
	const wholeFolder = new RegExp(`\\bls-files\\b|(?:test|\\.\\.)/(?:${names})/?(?:["'\`]|\\$\\{)`);
	const found = tracked().filter((path) => /^test\/(?:unit|contract)\/.*\.ts$/.test(path) && existsSync(join(ROOT, path)) && wholeFolder.test(withoutComments(read(path))));
	expect(found.filter((path) => !(path in NOT_A_READER))).toEqual([...readers].sort());
	expect(Object.keys(NOT_A_READER).filter((path) => !found.includes(path))).toEqual([]);
});

test("every code file that names repository documentation is a listed test, read through one, or a listed exception", () => {
	const found = referencing();
	expect(found.size).toBeGreaterThan(10);
	const unlisted: string[] = [];
	for (const [path, names] of found) {
		if (list.tests.includes(path) || path in READ_VIA) continue;
		const allowed = NOT_READ[path]?.names ?? [];
		const extra = names.filter((name) => !allowed.includes(name));
		if (extra.length > 0) unlisted.push(`${path}: ${extra.join(", ")}`);
	}
	expect(unlisted).toEqual([]);
});

test("every exception still holds: readers are imported by a listed test, and each listed name is still there", () => {
	const found = referencing();
	const stale: string[] = [];
	for (const [reader, via] of Object.entries(READ_VIA)) {
		const name = reader.slice(reader.lastIndexOf("/"));
		if (!list.tests.includes(via) || !read(via).includes(name) || !found.has(reader)) stale.push(`${reader} via ${via}`);
	}
	for (const [path, { names }] of Object.entries(NOT_READ)) {
		const now = found.get(path) ?? [];
		const gone = names.filter((name) => !now.includes(name));
		if (gone.length > 0 || list.tests.includes(path)) stale.push(`${path}: ${gone.join(", ") || "listed test"}`);
	}
	expect(stale).toEqual([]);
});
