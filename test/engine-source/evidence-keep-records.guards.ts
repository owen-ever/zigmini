import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { brotliCompressSync, gzipSync, zstdCompressSync } from "node:zlib";
import { Database } from "bun:sqlite";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The evidence-keep-records patch: the engine deletes .omo/evidence folders older than 30 days at session start. The patch
// keeps a folder with a git-tracked file, with a conversation or token-usage record, and every folder it cannot check.
// Everything here runs in temporary folders and temporary repositories.
const NAME = "evidence-keep-records";
const COMPONENTS = "packages/omo-codex/plugin/components";
const SWEEP = COMPONENTS + "/ulw-loop/src/evidence-retention.ts";
const COMPONENT = "packages/omo-senpi/src/components/evidence-retention/index.ts";

interface Result {
	readonly removed: string[];
	readonly kept?: { readonly path: string; readonly reason: string }[];
	readonly failed: { readonly path: string; readonly message: string }[];
}
interface Options {
	readonly retentionDays: number;
	readonly now: number;
	readonly homeDirs?: readonly string[];
	readonly limitMs?: number;
	readonly signal?: AbortSignal;
}
type Sweep = (repoRoot: string, options: Options) => Result | Promise<Result>;
export interface Modules {
	readonly sweep: Sweep;
	readonly component: string;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, [SWEEP]);
	return { sweep: modules[SWEEP]!.sweepExpiredEvidence as Sweep, component: source.read(COMPONENT), targets: source.targets };
}

const DAY = 86_400_000;
const NOW = Date.now();
const GIT = Bun.which("git")!;
type Content = string | Uint8Array;

function age(path: string, days: number): void {
	const at = new Date(NOW - days * DAY);
	if (lstatSync(path).isSymbolicLink()) return;
	if (lstatSync(path).isDirectory()) for (const name of readdirSync(path)) age(join(path, name), days);
	utimesSync(path, at, at);
}

class Project {
	readonly evidence: string;
	constructor(readonly root: string) {
		this.evidence = join(root, ".omo/evidence");
		mkdirSync(this.evidence, { recursive: true });
	}
	folder(name: string, files: Readonly<Record<string, Content>>, days = 40): string {
		const path = join(this.evidence, name);
		for (const [file, content] of Object.entries(files)) {
			mkdirSync(dirname(join(path, file)), { recursive: true });
			writeFileSync(join(path, file), content);
		}
		age(path, days);
		return path;
	}
	git(...args: string[]): void {
		const env = { PATH: process.env.PATH, HOME: this.root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
		execFileSync(GIT, ["-C", this.root, "-c", "user.name=guard", "-c", "user.email=guard@example.com", ...args], { env, stdio: "pipe" });
	}
}

async function inProject(run: (project: Project, sandbox: string) => void | Promise<void>, inside = "project"): Promise<void> {
	const sandbox = mkdtempSync(join(tmpdir(), "zgw-evidence-keep-"));
	try {
		await run(new Project(join(sandbox, inside)), sandbox);
	} finally {
		rmSync(sandbox, { recursive: true, force: true });
	}
}

/** Runs with a stand-in git first on PATH; GIT in the script is the real one. */
async function withGit(sandbox: string, script: string | null, run: () => Promise<void>): Promise<void> {
	const bin = join(sandbox, "bin");
	mkdirSync(bin);
	if (script !== null) writeFileSync(join(bin, "git"), "#!/bin/sh\nGIT='" + GIT + "'\n" + script + "\n", { mode: 0o755 });
	const saved = process.env.PATH;
	process.env.PATH = script === null ? bin : bin + ":" + saved;
	try {
		await run();
	} finally {
		process.env.PATH = saved;
	}
}

const sweepOld = async (sweep: Sweep, project: Project, extra: Partial<Options> = {}) =>
	await sweep(project.root, { retentionDays: 30, now: NOW, ...extra });
const reasons = (result: Result) => Object.fromEntries((result.kept ?? []).map(({ path, reason }) => [path.replace(".omo/evidence/", ""), reason]));

/** Each named content alone in an expired folder: all folders stay, with the reason. */
async function keepsEach(sweep: Sweep, contents: Readonly<Record<string, readonly [file: string, content: Content]>>, reason: string): Promise<void> {
	await inProject(async (project) => {
		for (const [name, [file, content]] of Object.entries(contents)) project.folder(name, { "notes.txt": "all checks passed\n", [file]: content });
		const result = await sweepOld(sweep, project);
		for (const name of Object.keys(contents)) ok(existsSync(join(project.evidence, name)), "deleted: " + name);
		deepStrictEqual(reasons(result), Object.fromEntries(Object.keys(contents).map((name) => [name, reason])));
		deepStrictEqual([result.removed, result.failed], [[], []]);
	});
}

const lines = (...values: unknown[]) => values.map((value) => JSON.stringify(value) + "\n").join("");
const CLAUDE = lines({ parentUuid: null, type: "user", message: { role: "user", content: "hello" }, sessionId: "s1" });
const USAGE = lines({ at: 1, usage: { input_tokens: 12, output_tokens: 3 } });
const PLAIN = "PASS 12 tests\nmax_tokens: 4096\nthe token budget: 200\n" + lines({ type: "module", name: "x", exit: 0 });
const CONVERSATIONS = {
	"senpi-header": ["a", lines({ type: "session", version: 3, id: "x", cwd: "/work" })],
	"senpi-message": ["b.jsonl", lines({ type: "message", id: "1", message: { role: "assistant", content: [] } })],
	"claude-code": ["c.log", CLAUDE],
	"codex-rollout": ["d.txt", lines({ timestamp: "t", type: "response_item", payload: { type: "reasoning" } })],
	"codex-history": ["e", lines(Object.fromEntries([["session_id", "0a-1"], ["ts", 17], ["text", "hello"]]))],
	"provider-stream": ["f.sse", "event: x\ndata: " + lines({ type: "content_block_delta", index: 0 })],
	"provider-response": ["g.json", JSON.stringify({ id: "x", object: "chat.completion", choices: [] }, null, 2)],
	"escaped-in-json": ["h.json", JSON.stringify({ frame: JSON.stringify({ role: "user", content: "hello" }) })],
	"html-export": ["i.html", '<script id="session-data" type="application/json">e30=</script>'],
	"plain-transcript": ["j.md", "Hello there\n\n**Assistant:** Hello\n"],
	"deep-below": ["k/l/m/n.jsonl", CLAUDE],
} as const;
const TOKENS = {
	"snake-case": ["a.json", USAGE],
	"camel-case": ["b.json", lines({ inputTokens: 12, outputTokens: 3 })],
	"openai": ["c.json", lines({ prompt_tokens: 1, completion_tokens: 2 })],
	"gemini": ["d.json", lines({ usageMetadata: { promptTokenCount: 4 } })],
	"senpi-usage": ["e.json", lines({ usage: { input: 5, output: 6, cacheRead: 0 } })],
	"log-line": ["f.log", "12:00 done total_tokens=1234 ms=9\n"],
	"markdown-table": ["g.md", "| total tokens | 1,234 |\n"],
	"csv-header": ["h.csv", "run,input_tokens,output_tokens\n1,2,3\n"],
	"codex-summary": ["i.txt", "tokens used\n1,234\n"],
	"prose": ["j.txt", "Finished with 12.3k output tokens.\n"],
} as const;

const PNG = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(3000, 0xf1)]);
const zip = Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(200, 0xee)]);

function tar(files: Readonly<Record<string, Content>>): Buffer {
	const folder = mkdtempSync(join(tmpdir(), "zgw-evidence-tar-"));
	try {
		for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
		return execFileSync("tar", ["--format", "ustar", "-cf", "-", "-C", folder, ...Object.keys(files)], { env: { PATH: process.env.PATH, COPYFILE_DISABLE: "1" } });
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

function database(): Buffer {
	const folder = mkdtempSync(join(tmpdir(), "zgw-evidence-db-"));
	try {
		const db = new Database(join(folder, "x"));
		db.run("CREATE TABLE a (b INTEGER)");
		db.close();
		return readFileSync(join(folder, "x"));
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a folder with a git-tracked file stays, committed or only staged, also below ulw and in another letter case",
		run: ({ sweep }) => inProject(async (project) => {
			for (const name of ["committed", "staged", "ulw/session-1", "Upper"]) project.folder(name, { "sub/a.txt": "ok\n" });
			project.git("init", "-q");
			project.git("add", "-f", ".omo/evidence/committed", ".omo/evidence/ulw", ".omo/evidence/Upper");
			project.git("commit", "-q", "-m", "evidence");
			project.git("add", "-f", ".omo/evidence/staged");
			project.git("update-index", "--force-remove", ".omo/evidence/Upper/sub/a.txt");
			project.git("update-index", "--add", "--cacheinfo", "100644,e69de29bb2d1d6434b8b29ae775ad8c2e48c5391,.omo/evidence/UPPER/sub/a.txt");
			project.folder("ulw/session-2", { "a.txt": "ok\n" });
			project.folder("untracked", { "a.txt": "ok\n" });
			const result = await sweepOld(sweep, project);
			for (const name of ["committed", "staged", "ulw/session-1", "Upper"]) ok(existsSync(join(project.evidence, name, "sub/a.txt")), "deleted: " + name);
			deepStrictEqual(reasons(result), { committed: "tracked", staged: "tracked", "ulw/session-1": "tracked", Upper: "tracked" });
			deepStrictEqual([...result.removed].sort(), [".omo/evidence/ulw/session-2", ".omo/evidence/untracked"]);
		}),
	},
	{
		name: "tracked files are found in a project inside a larger repository and in a linked worktree",
		async run({ sweep }) {
			await inProject(async (project, sandbox) => {
				const outer = new Project(join(sandbox, "outer"));
				project.folder("tracked", { "a.txt": "ok\n" });
				outer.git("init", "-q");
				outer.git("add", "-f", "packages/app/.omo/evidence/tracked");
				outer.git("commit", "-q", "-m", "evidence");
				project.folder("untracked", { "a.txt": "ok\n" });
				const nested = await sweepOld(sweep, project);
				ok(existsSync(join(project.evidence, "tracked/a.txt")));
				deepStrictEqual(nested.removed, [".omo/evidence/untracked"]);
				outer.git("worktree", "add", "-q", join(sandbox, "linked"));
				const linked = new Project(join(sandbox, "linked/packages/app"));
				age(join(linked.evidence, "tracked"), 40);
				linked.folder("untracked", { "a.txt": "ok\n" });
				const result = await sweepOld(sweep, linked);
				ok(existsSync(join(linked.evidence, "tracked/a.txt")));
				deepStrictEqual([result.removed, reasons(result)], [[".omo/evidence/untracked"], { tracked: "tracked" }]);
			}, "outer/packages/app");
		},
	},
	{
		name: "a repository of its own inside the folder keeps it",
		run: ({ sweep }) => inProject(async (project) => {
			const path = project.folder("clone", { "work/.git/HEAD": "ref: refs/heads/main\n", "work/a.txt": "ok\n" });
			const result = await sweepOld(sweep, project);
			ok(existsSync(path));
			deepStrictEqual(reasons(result), { clone: "tracked" });
		}),
	},
	{ name: "an untracked conversation record keeps its folder, whatever the file is called", run: ({ sweep }) => keepsEach(sweep, CONVERSATIONS, "record") },
	{ name: "an untracked token-usage record keeps its folder in every usual spelling", run: ({ sweep }) => keepsEach(sweep, TOKENS, "record") },
	{ name: "a SQLite database keeps its folder", run: ({ sweep }) => keepsEach(sweep, { database: ["state.bin", database()] }, "record") },
	{
		name: "a record inside compressed data or a tar archive keeps its folder",
		run: ({ sweep }) => keepsEach(sweep, {
			gzip: ["a.gz", gzipSync(CLAUDE)],
			"gzip-second-member": ["b", Buffer.concat([gzipSync(PLAIN), gzipSync(USAGE)])],
			zstd: ["c.zst", zstdCompressSync(CLAUDE)],
			brotli: ["d.br", brotliCompressSync(USAGE)],
			tar: ["e.tar", tar({ "first.png": PNG, "plain.txt": PLAIN, "last.jsonl": CLAUDE })],
			"tar-gzip": ["f.tgz", gzipSync(tar({ "plain.txt": PLAIN, "inner.gz": gzipSync(USAGE) }))],
		}, "record"),
	},
	{
		name: "a record at the end of a large file is found, also across the border of two reads",
		async run({ sweep }) {
			const contents: Record<string, readonly [string, Content]> = { end: ["a.log", "plain line\n".repeat(700_000) + CLAUDE] };
			for (const shift of [2, 6, 10, 14]) contents["border-" + shift] = ["b.log", "x".repeat(65_536 - shift) + '"role": "user"' + "y".repeat(100)];
			await keepsEach(sweep, contents, "record");
		},
	},
	{
		name: "content nobody can look into keeps its folder",
		async run({ sweep }) {
			const zstd = zstdCompressSync(PLAIN);
			await keepsEach(sweep, {
				"unknown-archive": ["a.zip", zip],
				"utf-16": ["b.txt", Buffer.from("plain text", "utf16le")],
				"not-utf-8": ["c.txt", Buffer.from("caf\xe9 plain\n", "latin1")],
				encrypted: ["d.asc", "-----BEGIN PGP MESSAGE-----\n\nabcd\n"],
				"cut-gzip": ["e.gz", gzipSync(PLAIN).subarray(0, -6)],
				"cut-zstd": ["f.zst", zstd.subarray(0, -5)],
				"zstd-and-more": ["g.zst", Buffer.concat([zstd, Buffer.from("more")])],
				"brotli-and-more": ["h.br", Buffer.concat([brotliCompressSync(PLAIN), brotliCompressSync(CLAUDE)])],
				"not-brotli": ["i.br", "plain\n"],
				"archive-in-tar": ["j.tar", tar({ "a.zip": zip })],
			}, "unknown");
			await inProject(async (project) => {
				const path = project.folder("locked", { "a.txt": "plain\n" });
				chmodSync(join(path, "a.txt"), 0);
				const result = await sweepOld(sweep, project);
				ok(existsSync(path));
				deepStrictEqual(reasons(result), { locked: "unknown" });
			});
		},
	},
	{
		name: "a git that fails, is missing or does not answer keeps every expired folder",
		async run({ sweep }) {
			for (const [script, extra] of [["exit 128", {}], [null, {}], ["exec sleep 60", { limitMs: 300 }]] as const) {
				await inProject(async (project, sandbox) => {
					project.git("init", "-q");
					const path = project.folder("old", { "a.txt": "plain\n" });
					await withGit(sandbox, script, async () => {
						const result = await sweepOld(sweep, project, extra);
						ok(existsSync(path), String(script));
						deepStrictEqual([result.removed, reasons(result)], [[], { old: "unknown" }]);
					});
				});
			}
			await inProject(async (project) => {
				const path = project.folder("old", { "a.txt": "plain\n" });
				mkdirSync(join(project.root, ".git"));
				const result = await sweepOld(sweep, project);
				ok(existsSync(path), "broken repository");
				deepStrictEqual(reasons(result), { old: "unknown" });
			});
		},
	},
	{
		name: "nothing is deleted once the time limit is up or the session has ended",
		async run({ sweep }) {
			for (const extra of [{ limitMs: 0 }, { signal: AbortSignal.abort() }]) {
				await inProject(async (project) => {
					const paths = ["one", "two"].map((name) => project.folder(name, { "a.txt": "plain\n" }));
					const result = await sweepOld(sweep, project, extra);
					for (const path of paths) ok(existsSync(path));
					deepStrictEqual([result.removed, Object.values(reasons(result))], [[], ["time-limit"]]);
				});
			}
		},
	},
	{
		name: "a folder that changes during the check stays, also when the old time is put back",
		async run({ sweep }) {
			const old = "touch -t 200001010000 ";
			const changes = [["echo new > late.txt; " + old + "late.txt .", "changed"], ["echo other > a.txt; " + old + "a.txt", "changed"], ["rm a.txt; " + old + ".", "unknown"]] as const;
			for (const [change, reason] of changes) {
				await inProject(async (project, sandbox) => {
					project.git("init", "-q");
					const path = project.folder("old", { "a.txt": "plain\n", "b.txt": "plain\n" });
					await withGit(sandbox, "(cd '" + path + "' && " + change + ')\nexec "$GIT" "$@"', async () => {
						const result = await sweepOld(sweep, project);
						ok(existsSync(join(path, "b.txt")), change);
						deepStrictEqual([result.removed, reasons(result)], [[], { old: reason }]);
					});
				});
			}
		},
	},
	{
		name: "a project without git keeps only the folders with records",
		run: ({ sweep }) => inProject(async (project) => {
			const record = project.folder("record", { "a.jsonl": CLAUDE });
			project.folder("plain", { "a.txt": PLAIN });
			const result = await sweepOld(sweep, project);
			ok(existsSync(record));
			deepStrictEqual([result.removed, reasons(result)], [[".omo/evidence/plain"], { record: "record" }]);
		}),
	},
	{
		name: "git is asked once per sweep, only for an expired folder, and a second sweep of the project does not run beside the first",
		run: ({ sweep }) => inProject(async (project, sandbox) => {
			project.git("init", "-q");
			project.folder("recent", { "a.txt": "plain\n" }, 3);
			const [calls, started, go] = ["calls", "started", "go"].map((name) => join(sandbox, name)) as [string, string, string];
			writeFileSync(calls, "");
			execFileSync("mkfifo", [started, go]);
			await withGit(sandbox, "echo call >> '" + calls + "'\necho x > '" + started + "'\nread x < '" + go + "'\nexec \"$GIT\" \"$@\"", async () => {
				await sweepOld(sweep, project);
				strictEqual(readFileSync(calls, "utf8"), "");
				for (const name of ["one", "two", "three"]) project.folder(name, { "a.txt": "plain\n" });
				const first = sweepOld(sweep, project);
				// The engine without the patch deletes before it returns and never asks git.
				ok(existsSync(join(project.evidence, "one")));
				await readFile(started);
				const second = await sweepOld(sweep, project);
				deepStrictEqual(second, { removed: [], kept: [], failed: [] });
				await writeFile(go, "x\n");
				strictEqual((await first).removed.length, 3);
			});
			strictEqual(readFileSync(calls, "utf8"), "call\n");
		}),
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an expired folder with none of these is deleted, a younger one stays",
		run: ({ sweep }) => inProject(async (project) => {
			project.git("init", "-q");
			project.folder("plain", { "a.txt": PLAIN, "sub/b.log": "", "c.gz": gzipSync(PLAIN), "d.br": brotliCompressSync(PLAIN), "e.zst": zstdCompressSync(PLAIN), "f.tar": tar({ "a.txt": PLAIN, "b.png": PNG }) });
			project.folder("ulw/session", { "a.txt": PLAIN });
			const young = project.folder("young", { "a.txt": PLAIN }, 29);
			const mixed = project.folder("mixed", { "a.txt": PLAIN, "b.txt": PLAIN });
			age(join(mixed, "b.txt"), 2);
			const result = await sweepOld(sweep, project);
			deepStrictEqual([...result.removed].sort(), [".omo/evidence/plain", ".omo/evidence/ulw/session"]);
			deepStrictEqual(result.failed, []);
			deepStrictEqual(readdirSync(project.evidence).sort(), ["mixed", "ulw", "young"]);
			ok(existsSync(young));
		}),
	},
	{
		name: "a folder of old screenshots and videos is deleted",
		run: ({ sweep }) => inProject(async (project) => {
			const media = (offset: number, magic: string) => Buffer.concat([Buffer.alloc(offset, 1), Buffer.from(magic, "latin1"), Buffer.alloc(200, 0)]);
			project.folder("screens", { "a.png": PNG, "b.jpg": media(0, "\xff\xd8\xff"), "c.webp": media(8, "WEBP"), "d.mp4": media(4, "ftypisom"), "e.webm": media(0, "\x1a\x45\xdf\xa3"), "f.gif": media(0, "GIF89a"), "g.pdf": media(0, "%PDF-1.7"), "h.png.gz": gzipSync(PNG) });
			deepStrictEqual((await sweepOld(sweep, project)).removed, [".omo/evidence/screens"]);
			strictEqual(existsSync(join(project.evidence, "screens")), false);
		}),
	},
	{
		name: "retention 0 and the home folder delete nothing",
		run: ({ sweep }) => inProject(async (project) => {
			const path = project.folder("old", { "a.txt": PLAIN });
			for (const extra of [{ retentionDays: 0 }, { homeDirs: [project.root] }]) deepStrictEqual((await sweepOld(sweep, project, extra)).removed, []);
			ok(existsSync(path));
		}),
	},
	{
		name: "a link inside an expired folder goes as a link, and a linked evidence folder is not swept",
		run: ({ sweep }) => inProject(async (project, sandbox) => {
			const outside = join(sandbox, "outside");
			mkdirSync(join(outside, "old"), { recursive: true });
			appendFileSync(join(outside, "old/a.jsonl"), CLAUDE);
			age(outside, 40);
			const holder = join(project.evidence, "holder");
			mkdirSync(holder);
			symlinkSync(outside, join(holder, "out"));
			// The link itself is new, so the sweep looks from 40 days later.
			age(holder, 40);
			deepStrictEqual((await sweepOld(sweep, project, { now: NOW + 40 * DAY })).removed, [".omo/evidence/holder"]);
			rmSync(project.evidence, { recursive: true });
			symlinkSync(outside, project.evidence);
			deepStrictEqual((await sweepOld(sweep, project)).removed, []);
			strictEqual(readFileSync(join(outside, "old/a.jsonl"), "utf8"), CLAUDE);
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "the patch changes the sweep, its two callers and their tests, and the session start waits for the sweep off the first paint",
		run({ component, targets }) {
			deepStrictEqual([...targets].sort(), [
				COMPONENTS + "/ulw-execute-continuation/src/cli.ts",
				COMPONENTS + "/ulw-execute-continuation/src/evidence-retention-hook.ts",
				SWEEP,
				COMPONENTS + "/ulw-loop/test/evidence-retention.test.ts",
				COMPONENT.replace("index.ts", "index.test.ts"),
				COMPONENT,
			].sort());
			ok(component.includes('deferUntilAfterFirstPaint(ctx, "evidence retention", () => sweep(cwd, ctx, shutdown.signal))'));
			ok(component.includes("await sweepExpiredEvidence("));
		},
	},
];

const PATCH = patchFile("omo", NAME);
const at = (anchor: string): MutationRegion => ({ file: PATCH, anchor: "+" + anchor, lines: 1 });
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	at('\tconst holdsTracked = tracked.has(folderKey(folder)) || entries.some((entry) => entry.name === ".git");'),
	at('\tif (tracked === undefined) return "unknown";'),
	at("\t\tafter !== undefined &&"),
	at('\t\t\tif (await fileHoldsRecord(entry, limit)) return "record";'),
	at('\t\t\treturn "unknown";'),
	at("\tif (head.startsWith(SQLITE)) return true;"),
	at('\t\tif (chunk.includes(0)) throw new Error("binary content");'),
	at('\t\tif (transform.bytesWritten !== given) throw new Error("data after the end of the compressed stream");'),
	at("\t\tif (this.signal?.aborted === true || performance.now() >= this.end)"),
	at('\tif (code !== 0) throw new Error("git ls-files failed");'),
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "check-dropped", pattern: /^\+\t+if \((?:chunk\.includes|transform\.bytesWritten|code !== 0).*$/g, replace: () => "+" },
	{ name: "reason-dropped", pattern: /return "(?:record|unknown)";/g, replace: () => "return undefined;" },
];
