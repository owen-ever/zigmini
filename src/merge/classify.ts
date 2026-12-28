/**
 * Merge check without a new test run (work 3680071a). When the target branch moves after a work's final test, the work
 * compares the tree it tested with the tree a merge would produce now; when only documentation or version values differ,
 * the full test does not need to run again. The merge turn uses the same classification (classifyChanges) for the
 * "docs only" value of its entries and notices.
 *
 * Version values (operator decision 2026-12-11): a release commit changes only version values (the top-level "version"
 * of a package.json, versionCode and versionName of a build.gradle or build.gradle.kts, in any folder) and documentation.
 * Such a commit changes no code, so it must not make every work test the same code twice. A file counts as version-only
 * only when every changed line is such a value (and, for package.json, nothing else in the parsed object differs);
 * anything else, including an added or deleted file, is code.
 *
 * Documentation tests (bug 643): some tests read documentation files (README.md and docs/setup.md for the command names,
 * every linked Markdown file for its links, the diagram schema in docs/, the manuals). A documentation change merged with
 * no test at all broke dev (README.md, merge fee4968b). A repository lists those tests in test/doc-tests.json, with the
 * documentation that no test reads (`untested`). A change to any other documentation file then gives the verdict
 * doc_tests: run only the listed tests, which take seconds, not the full test. A repository without the file keeps the
 * old rule (every documentation change needs no test).
 *
 * Tests outside the full test (bug 774): the full test type-checks all of test/ but runs only some of its folders, so a change to a
 * test in another folder made every work run it again for nothing. A repository names those folders in the same list
 * (`outsideFullTest`), with the commands that check a change there. When nothing else but documentation and version values changed,
 * the verdict is outside_full_test: run the listed commands. It has its own exit code, because an agent that does not know it must
 * not read it as "no test needed". Whatever is not certain (a deleted or renamed file, a file that other code uses) stays code.
 */

/**
 * Documentation paths: top-level *.md, docs/, .omo/, and *.md under android/ or host/. Tests may read some of them; see
 * DOC_TESTS_FILE.
 */
export function isDocPath(path: string): boolean {
	if (path.startsWith("docs/") || path.startsWith(".omo/")) return true;
	if (!path.endsWith(".md")) return false;
	if (!path.includes("/")) return true;
	return path.startsWith("android/") || path.startsWith("host/");
}

/** The repository's list of documentation tests (bug 643), read from the tree a merge would produce. */
export const DOC_TESTS_FILE = "test/doc-tests.json";

export interface DocTests {
	/** Test files to run when documentation that a test reads changed. */
	readonly tests: readonly string[];
	/** Documentation that no test or runtime code reads: a folder ending in "/" or one file path. */
	readonly untested: readonly string[];
	/** Bug 774: the test folders that the full test does not run. Without it every change there is code. */
	readonly outsideFullTest?: OutsideFullTest;
}

/** Commands take their test files where they say {file} (one command for each file), {files} (all paths) or {names} (all file names). */
export interface OutsideFullTest {
	/** The type check of the full test: it reads these folders too. */
	readonly typecheck: string;
	/** Each folder, ending in "/", with the command that runs test files of it. */
	readonly folders: Readonly<Record<string, string>>;
	/** The folder of the full test whose files may use files of `folders`, and the command that runs test files of it. */
	readonly unitFolder: string;
	readonly unitCommand: string;
	/** Test files that read every file of the repository, so no name in them tells that they read a changed one. */
	readonly readers: readonly string[];
}

const DOC_TEST_FILE = /^test\/[^\s]+\.test\.ts$/;

function pathList(value: unknown, field: string): string[] {
	if (!Array.isArray(value) || !value.every((item) => typeof item === "string" && item !== "" && !item.includes(".."))) {
		throw new Error(`doc_tests_invalid:${field}`);
	}
	return [...value] as string[];
}

const TEST_FILES_SLOT = /\{(?:file|files|names)\}/;

function parseOutside(value: unknown): OutsideFullTest {
	const invalid = new Error("doc_tests_invalid:outsideFullTest");
	const { typecheck, folders, unitFolder, unitCommand, readers } = (value ?? {}) as Record<string, unknown>;
	const isFolder = (path: unknown): path is string => typeof path === "string" && /^[\w./-]+\/$/.test(path) && !path.includes("..");
	const runsFiles = (command: unknown): command is string => typeof command === "string" && TEST_FILES_SLOT.test(command);
	if (typeof typecheck !== "string" || typecheck === "" || !isFolder(unitFolder) || !runsFiles(unitCommand)) throw invalid;
	const commands = Object.entries(folders ?? {});
	// A folder that holds the list itself would let a change to the list pass without the full test.
	if (commands.length === 0 || !commands.every(([folder, command]) => isFolder(folder) && !DOC_TESTS_FILE.startsWith(folder) && runsFiles(command))) throw invalid;
	const files = pathList(readers, "outsideFullTest");
	if (!files.every((file) => DOC_TEST_FILE.test(file))) throw invalid;
	return { typecheck, folders: folders as Record<string, string>, unitFolder, unitCommand, readers: files };
}

/** Parses test/doc-tests.json; throws doc_tests_invalid:<field> when it is not the expected shape. */
export function parseDocTests(text: string): DocTests {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new Error("doc_tests_invalid:json");
	}
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("doc_tests_invalid:json");
	const { tests, untested, outsideFullTest } = value as Record<string, unknown>;
	const list = { tests: pathList(tests, "tests"), untested: pathList(untested, "untested") };
	if (list.tests.length === 0 || !list.tests.every((file) => DOC_TEST_FILE.test(file))) throw new Error("doc_tests_invalid:tests");
	return outsideFullTest === undefined ? list : { ...list, outsideFullTest: parseOutside(outsideFullTest) };
}

/** True when no listed test reads documentation path `path`. */
export function untestedDoc(list: DocTests, path: string): boolean {
	return list.untested.some((entry) => entry.endsWith("/") ? path.startsWith(entry) : path === entry);
}

export type MergeVerdict = "same" | "docs_only" | "doc_tests" | "outside_full_test" | "code" | "conflict";

export interface MergeCheckResult {
	verdict: MergeVerdict;
	files: string[];
	docs: string[];
	/** The documentation files among `docs` that a listed documentation test reads. */
	docTests: string[];
	/** The documentation tests to run: the list's tests when `docTests` is not empty, else none. */
	tests: string[];
	/** package.json and build.gradle(.kts) files whose changes are only version values. */
	versions: string[];
	code: string[];
	/** Only with the verdict outside_full_test: the changed files in folders the full test does not run (then `code` is empty). */
	outside?: string[];
	/** Only with the verdict outside_full_test: every command to run, the documentation tests included. */
	run?: string[];
	conflicts: string[];
}

export const MERGE_CHECK_EXIT = { noRetest: 0, retest: 1, error: 2, conflict: 3, docTests: 4, outsideFullTest: 5 } as const;

export function verdictExit(verdict: MergeVerdict): number {
	switch (verdict) {
		case "same":
		case "docs_only":
			return MERGE_CHECK_EXIT.noRetest;
		case "doc_tests":
			return MERGE_CHECK_EXIT.docTests;
		case "outside_full_test":
			return MERGE_CHECK_EXIT.outsideFullTest;
		case "code":
			return MERGE_CHECK_EXIT.retest;
		case "conflict":
			return MERGE_CHECK_EXIT.conflict;
	}
}

async function git(repo: string, args: readonly string[], timeout?: number): Promise<{ code: number; text: string; lines: string[]; stderr: string }> {
	const child = Bun.spawn(["git", "-C", repo, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout,
		env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, windowsHide: true });
	const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	return { code, text: stdout, lines: stdout.split("\n").map((line) => line.trim()).filter((line) => line !== ""), stderr: stderr.trim() };
}

function gitError(args: readonly string[], code: number, stderr: string): Error {
	return new Error(`git ${args.join(" ")} failed with exit ${code}: ${stderr}`);
}

export async function gitLines(repo: string, args: readonly string[], timeout?: number): Promise<string[]> {
	const result = await git(repo, args, timeout);
	if (result.code !== 0) throw gitError(args, result.code, result.stderr);
	return result.lines;
}

export const FETCH_TIMEOUT_MS = 30_000;
/** Bug 765: the work watcher holds an alert to main until these local reads end, so they must end. */
const CARRIES_TIMEOUT_MS = 10_000;

/** Whether commit `tip` is in the history of `ref`. */
async function holds(repo: string, ref: string, tip: string): Promise<boolean> {
	const args = ["merge-base", "--is-ancestor", tip, ref];
	const { code, stderr } = await git(repo, args, CARRIES_TIMEOUT_MS);
	if (code > 1) throw gitError(args, code, stderr);
	return code === 0;
}

/**
 * Bug 765: whether `branch` brings the last commit of branch `part`, made after `since` (ISO time), into `target` when it merges. A commit
 * that the target already holds is in every branch made from it since, so it proves nothing. Two branches on one commit hold each other,
 * so neither carries the other. Throws when git can't tell.
 */
export async function carries(repo: string, target: string, branch: string, part: string, since: string): Promise<boolean> {
	const [tip = "", at = ""] = await gitLines(repo, ["log", "-1", "--format=%H%n%cI", part, "--"], CARRIES_TIMEOUT_MS);
	const [head] = await gitLines(repo, ["rev-parse", "--verify", `${branch}^{commit}`], CARRIES_TIMEOUT_MS);
	if (head === tip || !(Date.parse(at) > Date.parse(since))) return false;
	return await holds(repo, branch, tip) && !await holds(repo, await knownTarget(repo, target), tip);
}

export type MergeLog = (line: string) => void;
const stderrLog: MergeLog = (line) => console.error(line);

/** The remote-tracking name of target branch `target` ("dev" or "origin/dev"), without its origin/ prefix. */
function targetName(target: string): string {
	return target.startsWith("origin/") ? target.slice("origin/".length) : target;
}

/** The ref of target branch `target` as this repository knows it now: its remote-tracking ref, or the target itself without one. */
async function knownTarget(repo: string, target: string): Promise<string> {
	const remote = `refs/remotes/origin/${targetName(target)}`;
	const known = await git(repo, ["rev-parse", "--verify", "--quiet", `${remote}^{commit}`]);
	return known.code === 0 ? remote : target;
}

/**
 * Bug 402: the ref that stands for target branch `target` ("dev" or "origin/dev"). Works push to origin from their
 * worktrees and nothing moves the shared repository's local branch, so the comparison base is the remote-tracking ref
 * refs/remotes/origin/<name>, fetched first. A failed fetch is logged and the existing remote-tracking ref is used; the
 * target is returned unchanged only when that ref does not exist (no remote, or not a remote branch).
 */
export async function resolveTarget(repo: string, target: string, log: MergeLog = stderrLog): Promise<string> {
	const name = targetName(target);
	const remote = `refs/remotes/origin/${name}`;
	const hasOrigin = await git(repo, ["config", "--get", "remote.origin.url"]);
	if (hasOrigin.code === 0) {
		const fetched = await git(repo, ["fetch", "--quiet", "--no-tags", "origin", `+refs/heads/${name}:${remote}`], FETCH_TIMEOUT_MS);
		if (fetched.code !== 0) log(`merge: git fetch origin ${name} failed with exit ${fetched.code}: ${fetched.stderr}; using the existing ${remote} if present`);
	}
	return knownTarget(repo, target);
}

/**
 * Changed paths by kind. `docs`, `versions` and `code` split the paths; `docTests` is the part of `docs` that a listed
 * documentation test reads, and `tests` the documentation tests to run for them (both empty without test/doc-tests.json).
 */
export interface ChangeSplit { docs: string[]; docTests: string[]; tests: string[]; versions: string[]; code: string[] }

/** A "version": "<value>" JSON line; whether it was the top-level key is checked on the parsed files. */
const PACKAGE_VERSION_LINE = /^\s*"version"\s*:\s*"[^"\\]*"\s*,?\s*$/;
/** A versionCode integer or versionName string assignment, Kotlin (`versionCode = 51`) or Groovy (`versionCode 51`). */
const GRADLE_VERSION_LINE = /^\s*(?:versionCode(?:\s*=\s*|\s+)\d+|versionName(?:\s*=\s*|\s+)"[^"\\]*")\s*$/;

/** The added and removed lines of `path` between two tree-ishes (hunk bodies only, without +/-), or null when git fails. */
async function changedLines(repo: string, from: string, to: string, path: string): Promise<string[] | null> {
	const result = await git(repo, ["diff", "-U0", "--no-color", from, to, "--", path]);
	if (result.code !== 0) return null;
	const lines: string[] = [];
	let hunk = false;
	for (const line of result.text.split("\n")) {
		if (line.startsWith("@@")) hunk = true;
		else if (hunk && (line.startsWith("+") || line.startsWith("-"))) lines.push(line.slice(1));
	}
	return lines;
}

/** The text of `path` in tree-ish `rev`, or null when it does not exist there (added or deleted) or git fails. */
async function blob(repo: string, rev: string, path: string): Promise<string | null> {
	const result = await git(repo, ["cat-file", "blob", `${rev}:${path}`]);
	return result.code === 0 ? result.text : null;
}

/** The parsed package.json object without its top-level version, or null when the text is not a JSON object (then it is code). */
function withoutVersion(text: string): Record<string, unknown> | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
	const { version: _version, ...rest } = value as Record<string, unknown>;
	return rest;
}

/** True when `path` is a package.json or build.gradle(.kts) that exists on both sides and changed only in version values. */
async function versionOnly(repo: string, from: string, to: string, path: string): Promise<boolean> {
	const name = path.slice(path.lastIndexOf("/") + 1);
	const pattern = name === "package.json" ? PACKAGE_VERSION_LINE : name === "build.gradle" || name === "build.gradle.kts" ? GRADLE_VERSION_LINE : null;
	if (pattern === null) return false;
	const [before, after, lines] = await Promise.all([blob(repo, from, path), blob(repo, to, path), changedLines(repo, from, to, path)]);
	if (before === null || after === null || lines === null || lines.length === 0) return false;
	if (!lines.every((line) => pattern.test(line))) return false;
	if (pattern === GRADLE_VERSION_LINE) return true;
	const old = withoutVersion(before);
	const now = withoutVersion(after);
	return old !== null && now !== null && Bun.deepEquals(old, now);
}

/**
 * Splits changed `paths` between tree-ishes `from` and `to` into documentation, version-only files and code, in input
 * order. The documentation test list is read from `to`, the tree the change leads to.
 */
export async function classifyChanges(repo: string, from: string, to: string, paths: readonly string[]): Promise<ChangeSplit> {
	const [kinds, listText] = await Promise.all([
		Promise.all(paths.map(async (path): Promise<"docs" | "versions" | "code"> =>
			isDocPath(path) ? "docs" : await versionOnly(repo, from, to, path) ? "versions" : "code")),
		blob(repo, to, DOC_TESTS_FILE),
	]);
	const split: ChangeSplit = { docs: [], docTests: [], tests: [], versions: [], code: [] };
	paths.forEach((path, index) => split[kinds[index]!].push(path));
	if (listText === null) return split;
	const list = parseDocTests(listText);
	split.docTests = split.docs.filter((path) => !untestedDoc(list, path));
	if (split.docTests.length > 0) split.tests = [...list.tests];
	return split;
}

const TEST_FILE = /\.test\.ts$/;
/** A line that holds only a comment. Naming a file there does not use it. */
const COMMENT_LINE = /^\s*(?:\/\/|\*(?!\/)|\/\*(?!.*\*\/)).*$/gm;

/**
 * Whether the text of file `user` names file `path`: its folder and name, as one path or as two arguments of join(), with or without
 * the extension, or its name alone in a file below the same folder. A name that is put together at run time is not seen.
 */
export function namesFile(user: string, text: string, path: string): boolean {
	const [folder, name] = [path.slice(0, path.lastIndexOf("/")), path.slice(path.lastIndexOf("/") + 1)];
	const literal = (part: string) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const near = user.startsWith(`${folder}/`) ? "|[\"'`](?:\\.\\.?/)*" : "";
	return new RegExp(`(?:${literal(folder.slice(folder.lastIndexOf("/") + 1))}(?:/|["'\`]\\s*,\\s*["'\`])${near})${literal(name.replace(/\.[cm]?[jt]sx?$/, ""))}(?![\\w-])`)
		.test(text.replace(COMMENT_LINE, ""));
}

/** The files of `tree` that name `path`, without documentation. */
async function usersOf(repo: string, tree: string, path: string): Promise<string[]> {
	const args = ["grep", "-l", "-I", "-F", "-e", path.slice(path.lastIndexOf("/") + 1).replace(/\.[cm]?[jt]sx?$/, ""), tree];
	const { code, lines, stderr } = await git(repo, args);
	// git grep also exits 1, like without a match, when it can't read a file; a user of the path could be in there.
	if (stderr !== "") throw gitError(args, code, stderr);
	const files = lines.map((line) => line.slice(tree.length + 1)).filter((file) => !isDocPath(file));
	const texts = await Promise.all(files.map((file) => blob(repo, tree, file)));
	return files.filter((file, index) => namesFile(file, texts[index] ?? "", path));
}

/**
 * The test files that a change of `path` can break: itself, and every test that names it, directly or through a helper file. Null when
 * a file outside `scope` uses it, or when no test does: then only the full test can tell.
 */
async function testsOf(repo: string, tree: string, path: string, scope: readonly string[]): Promise<string[] | null> {
	const reached = [path];
	for (const file of reached) {
		if (file !== path && TEST_FILE.test(file)) continue;
		for (const user of await usersOf(repo, tree, file)) {
			if (!scope.some((folder) => user.startsWith(folder))) return null;
			if (!reached.includes(user)) reached.push(user);
		}
	}
	const tests = reached.filter((file) => TEST_FILE.test(file));
	return tests.length === 0 ? null : tests;
}

/** `command` with `files` in its {file}, {files} or {names} place; no command without files. */
function commandsFor(command: string, files: readonly string[]): string[] {
	if (files.length === 0) return [];
	if (command.includes("{file}")) return files.map((file) => command.replace("{file}", `./${file}`));
	return [command.replace("{files}", files.map((file) => `./${file}`).join(" ")).replace("{names}", files.map((file) => file.slice(file.lastIndexOf("/") + 1)).join(" "))];
}

/**
 * Bug 774: the commands that check the changed files `code` when all of them are in folders the full test does not run, else null (the
 * full test is needed). `docTests` are the documentation tests to run with them. The list is read from `tree`, like the documentation tests.
 */
async function outsideRun(repo: string, tree: string, code: readonly string[], docTests: readonly string[]): Promise<string[] | null> {
	const listText = await blob(repo, tree, DOC_TESTS_FILE);
	const list = listText === null ? undefined : parseDocTests(listText).outsideFullTest;
	if (list === undefined) return null;
	const folders = Object.keys(list.folders);
	// The commands are for a shell, so a path with any other character is left to the full test.
	if (!code.every((path) => /^[\w./-]+$/.test(path) && folders.some((folder) => path.startsWith(folder)))) return null;
	const tests = new Set<string>();
	for (const path of code) {
		const found = await blob(repo, tree, path) === null ? null : await testsOf(repo, tree, path, [...folders, list.unitFolder]);
		if (found === null) return null;
		for (const file of found) tests.add(file);
	}
	const below = (folder: string) => [...tests].filter((file) => file.startsWith(folder));
	const unit = [...new Set([...below(list.unitFolder), ...list.readers, ...docTests])].sort();
	return [list.typecheck, ...folders.flatMap((folder) => commandsFor(list.folders[folder]!, below(folder).sort())), ...commandsFor(list.unitCommand, unit)];
}

/**
 * Files the branch changes since its merge base with the target (resolved to its remote-tracking ref, bug 402), and the
 * ones among them that are code by classifyChanges (the merge turn's "docs only" value).
 */
export async function branchChanges(repo: string, target: string, branch: string, log?: MergeLog): Promise<{ files: string[]; code: string[] }> {
	const base = await resolveTarget(repo, target, log);
	const [mergeBase] = await gitLines(repo, ["merge-base", base, branch]);
	const files = await gitLines(repo, ["diff", "--name-only", mergeBase!, branch]);
	return { files, code: (await classifyChanges(repo, mergeBase!, branch, files)).code };
}

export async function mergeCheck(options: { repo: string; tested: string; branch?: string; target?: string; log?: MergeLog }): Promise<MergeCheckResult> {
	const branch = options.branch ?? "HEAD";
	const target = await resolveTarget(options.repo, options.target ?? "origin/dev", options.log);
	const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", branch, target];
	const merged = await git(options.repo, args);
	// git also exits 1 with no output for an unknown ref; a real conflict always prints the merged tree first.
	if (merged.code === 1 && merged.lines.length > 0) {
		const conflicts = [...new Set(merged.lines.slice(1))];
		return { verdict: "conflict", files: conflicts, docs: [], docTests: [], tests: [], versions: [], code: [], conflicts };
	}
	if (merged.code !== 0) throw gitError(args, merged.code, merged.stderr);
	const tree = merged.lines[0]!;
	const from = `${options.tested}^{tree}`;
	// Bug 774: with rename detection git names only the new path, and a file that left its folder would go unseen.
	const files = await gitLines(options.repo, ["diff", "--name-only", "--no-renames", from, tree]);
	const { docs, docTests, tests, versions, code } = await classifyChanges(options.repo, from, tree, files);
	const run = code.length > 0 ? await outsideRun(options.repo, tree, code, tests) : null;
	if (run !== null) return { verdict: "outside_full_test", files, docs, docTests, tests, versions, code: [], outside: code, run, conflicts: [] };
	const verdict: MergeVerdict = files.length === 0 ? "same" : code.length > 0 ? "code" : docTests.length > 0 ? "doc_tests" : "docs_only";
	return { verdict, files, docs, docTests, tests, versions, code, conflicts: [] };
}

export function summaryLine(result: MergeCheckResult): string {
	return `MERGE_CHECK_SUMMARY ${JSON.stringify({ verdict: result.verdict, files: result.files.length, docs: result.docs.length, code: result.code,
		versions: result.versions, docTests: result.docTests, tests: result.tests, outside: result.outside, run: result.run })}`;
}
