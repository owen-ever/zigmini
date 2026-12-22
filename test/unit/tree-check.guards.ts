import { deepStrictEqual, rejects, strictEqual, throws } from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 405 (scripts/tree-check.ts). They take the module as a parameter so the mutation run can
// execute them against a mutated copy.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "scripts/tree-check.ts";
export const STATE_FILE = "src/runtime/tree-state.ts";
export type Modules = typeof import("../../scripts/tree-check.ts");

const temp = () => realpathSync(mkdtempSync(join(tmpdir(), "zgw-tree-check-")));

async function git(root: string, ...args: string[]): Promise<void> {
	const child = Bun.spawn(["git", "-C", root, "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", ...args],
		{ stdout: "pipe", stderr: "pipe" });
	const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	if (code !== 0) throw new Error(`fixture_git_failed:${args[0]}:${code}:${stderr.trim()}`);
}

async function repository(): Promise<string> {
	const root = temp();
	writeFileSync(join(root, "tracked.txt"), "one\n");
	writeFileSync(join(root, ".gitignore"), "ignored.txt\n");
	await git(root, "init", "-q");
	await git(root, "add", "tracked.txt", ".gitignore");
	await git(root, "commit", "-q", "--no-verify", "-m", "fixture");
	return root;
}

const shot = (m: Modules, status: string, digests: Record<string, string> = {}) => m.snapshot(m.parseStatus(status), (path) => digests[path] ?? "d0");

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "status rows keep the two letters and the whole path, and a malformed row fails", run: (m) => {
		deepStrictEqual(m.parseStatus(""), []);
		deepStrictEqual(m.parseStatus(" M a.ts\0?? .omo/evidence/x y.json\0?? b\0"),
			[{ code: " M", path: "a.ts" }, { code: "??", path: ".omo/evidence/x y.json" }, { code: "??", path: "b" }]);
		for (const bad of ["??", "?? ", "??x a"]) throws(() => m.parseStatus(`${bad}\0`), { message: `tree_check_status_invalid:${bad}` });
	} },
	{ name: "a run that adds, removes, restages or rewrites a listed file is a change, an unchanged checkout is not", run: (m) => {
		const before = shot(m, " M a.ts\0?? old.json\0");
		deepStrictEqual(m.changedPaths(before, shot(m, " M a.ts\0?? old.json\0")), []);
		deepStrictEqual(m.changedPaths(before, shot(m, " M a.ts\0?? old.json\0?? new.json\0")), ["new.json"]);
		// Bug 405: the test rewrote an already changed file; only its content tells.
		deepStrictEqual(m.changedPaths(before, shot(m, " M a.ts\0?? old.json\0", { "a.ts": "d1" })), ["a.ts"]);
		deepStrictEqual(m.changedPaths(before, shot(m, "?? old.json\0")), ["a.ts"]);
		deepStrictEqual(m.changedPaths(shot(m, " M a\0"), shot(m, "M  a\0")), ["a"]);
		deepStrictEqual(m.changedPaths(shot(m, ""), shot(m, "?? z\0 M b\0MM a\0")), ["a", "b", "z"]);
		deepStrictEqual([...m.snapshot(m.parseStatus(" M a\0"), (path) => `h-${path}`)], [["a", " M h-a"]]);
	} },
	{ name: "the report names every changed path with its state before and after, and only a clean passing run exits 0", run: (m) => {
		deepStrictEqual(m.report(shot(m, " M a\0"), shot(m, " M a\0")), ["TREE_CHECK result clean"]);
		deepStrictEqual(m.report(shot(m, " M a\0"), shot(m, " M a\0?? n.json\0", { a: "d1" })),
			["TREE_CHECK changed a before=.M after=.M", "TREE_CHECK changed n.json before=clean after=??", "TREE_CHECK result changed=2"]);
		deepStrictEqual(m.report(shot(m, ""), shot(m, " D gone\0")), ["TREE_CHECK changed gone before=clean after=.D", "TREE_CHECK result changed=1"]);
		deepStrictEqual([m.exitCode(0, []), m.exitCode(0, ["a"]), m.exitCode(3, []), m.exitCode(3, ["a"])], [0, 1, 3, 3]);
	} },
	{ name: "a file's digest is its sha256, a missing path or a directory has a marker, and another read error fails", run: (m) => {
		const root = temp();
		try {
			writeFileSync(join(root, "x"), "abc");
			mkdirSync(join(root, "nested"));
			writeFileSync(join(root, "locked"), "secret");
			chmodSync(join(root, "locked"), 0o000);
			strictEqual(m.digest(root, "x"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
			deepStrictEqual([m.digest(root, "missing"), m.digest(root, "nested")], ["enoent", "eisdir"]);
			throws(() => m.digest(root, "locked"), { code: "EACCES" });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "a snapshot lists changed tracked and new untracked files one by one, not ignored ones, and needs a repository", run: async (m) => {
		const root = await repository();
		const plain = temp();
		try {
			strictEqual((await m.take(root)).size, 0);
			writeFileSync(join(root, "tracked.txt"), "two\n");
			mkdirSync(join(root, "sub"));
			writeFileSync(join(root, "sub/new.json"), "{}");
			writeFileSync(join(root, "ignored.txt"), "x");
			const after = await m.take(root);
			deepStrictEqual([...after.entries()].sort(), [["sub/new.json", `?? ${m.digest(root, "sub/new.json")}`], ["tracked.txt", ` M ${m.digest(root, "tracked.txt")}`]]);
			await rejects(m.take(plain), /^Error: tree_check_git_failed:/);
		} finally {
			rmSync(root, { recursive: true, force: true });
			rmSync(plain, { recursive: true, force: true });
		}
	} },
	{ name: "514: a snapshot can leave out a folder of the work tree, also when taken from a sub folder", run: async (m) => {
		const root = await repository();
		try {
			mkdirSync(join(root, ".omo"));
			mkdirSync(join(root, "sub"));
			writeFileSync(join(root, ".omo/run.json"), "{}");
			writeFileSync(join(root, "tracked.txt"), "two\n");
			deepStrictEqual([...(await m.take(root)).keys()].sort(), [".omo/run.json", "tracked.txt"]);
			deepStrictEqual([...(await m.take(root, [".omo"])).keys()], ["tracked.txt"]);
			deepStrictEqual([...(await m.take(join(root, "sub"), [".omo"])).entries()], [["tracked.txt", ` M ${m.digest(root, "tracked.txt")}`]]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "a run fails when the command changed the checkout, keeps a failing command's code, and passes when it left it as it was", run: async (m) => {
		const root = await repository();
		const lines: string[] = [];
		const log = (line: string) => { lines.push(line); };
		const runs = async (script: string) => { lines.length = 0; return await m.run(root, ["sh", "-c", script], log, "ignore"); };
		try {
			strictEqual(await runs("true"), 0);
			deepStrictEqual(lines, ["TREE_CHECK before rows=0", "TREE_CHECK result clean"]);
			strictEqual(await runs("printf two > tracked.txt; mkdir -p .omo/evidence; printf x > .omo/evidence/run.json; printf y > ignored.txt"), 1);
			deepStrictEqual(lines, ["TREE_CHECK before rows=0", "TREE_CHECK changed .omo/evidence/run.json before=clean after=??",
				"TREE_CHECK changed tracked.txt before=clean after=.M", "TREE_CHECK result changed=2"]);
			// The checkout is dirty now: leaving it as it is passes, rewriting an already changed file fails.
			strictEqual(await runs("true"), 0);
			deepStrictEqual(lines, ["TREE_CHECK before rows=2", "TREE_CHECK result clean"]);
			strictEqual(await runs("printf three > tracked.txt; exit 3"), 3);
			deepStrictEqual(lines, ["TREE_CHECK before rows=2", "TREE_CHECK changed tracked.txt before=.M after=.M", "TREE_CHECK result changed=1"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function changedPaths", "export function report", "export function exitCode", "export async function run"].map((anchor) => ({ file: SCRIPT_FILE, anchor })),
	// Improvement 514 todo 8: the snapshot moved to the shipped package so the heavy-slot runner can take it too.
	...["export function parseStatus", "export function snapshot", "export function digest", "export async function take"].map((anchor) => ({ file: STATE_FILE, anchor })),
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, SCRIPT_FILE)) as Modules;
