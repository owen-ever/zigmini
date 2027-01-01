import { deepStrictEqual, match, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 1004: senpi starts the server without the bootstrap that installs sg in other editions of OMO.
const NAME = "ast-grep-first-use", PATCH = patchFile("omo", NAME);
const MCP = "packages/ast-grep-mcp/src/mcp.ts", UTILS = "packages/utils/src/ast-grep", SKILL = "packages/shared-skills/skills/ast-grep";
const PROVISION = `${UTILS}/sg-provisioner.ts`, RESOLVE = `${UTILS}/sg-resolver.ts`;
const SLUG = `${process.platform}-${process.arch}`;
// The first launch may take longer than the version probe. Only the search works.
const PROGRAM = `#!/bin/sh
[ "$1" = run ] || exit 2
echo '{"file":"a.js","text":"console.log(7)","range":{"start":{"line":0,"column":0},"end":{"line":0,"column":14},"byteOffset":{"start":0,"end":14}}}'
`;
interface Download { readonly targetDir: string; readonly signal?: AbortSignal }
type Move = (from: string, to: string) => Promise<void>;
type Server = (request: unknown, options: unknown) => Promise<{ result: { content: [{ text: string }]; tools?: unknown[] } }>;
interface Answer { ok: boolean; matches?: { text: string }[]; error?: { code: string; message: string; details: { hints?: string[] } } }
export interface Modules {
	readonly server: Server;
	readonly other: Server;
	readonly provision: (options: Download & { fetchImpl: () => Promise<Response>; releaseAssets: unknown }, move?: Move) => Promise<string>;
	readonly resolve: (options: unknown) => { found: boolean; path?: string };
	readonly installer: string;
	readonly archive: Uint8Array<ArrayBuffer>;
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const placed = await importPlaced(source, [MCP, PROVISION, RESOLVE]), other = await importPlaced(source, [MCP]);
	writeFileSync(join(source.tree, "sg"), PROGRAM);
	const zip = Bun.spawnSync(["zip", "-q", "-", "sg"], { cwd: source.tree, env: process.env });
	if (zip.exitCode !== 0) throw new Error(`ast_grep_archive_failed:${zip.stderr}`);
	return {
		server: placed[MCP]!.handleAstGrepMcpRequest as Server, other: other[MCP]!.handleAstGrepMcpRequest as Server,
		provision: placed[PROVISION]!.provisionSgBinary as Modules["provision"], resolve: placed[RESOLVE]!.resolveSgBinarySync as Modules["resolve"],
		installer: join(source.tree, SKILL, "install.sh"), archive: new Uint8Array(zip.stdout), targets: source.targets,
	};
}

interface Computer {
	readonly home: string;
	readonly bin: string;
	readonly calls: Download[];
	readonly search: (server?: Server, options?: object) => Promise<Answer>;
	readonly options: object;
	reply: () => Promise<Response>;
	move?: Move;
}

async function computer(m: Modules, use: (c: Computer) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-1004-"))), bin = join(home, "runtime/ast-grep", SLUG);
	const saved = process.env.OMO_HOME, calls: Download[] = [];
	const asset = { url: "https://example.org/sg.zip", sha256: new Bun.CryptoHasher("sha256").update(m.archive).digest("hex") };
	const options = {
		resolveSgPath() { throw new Error("not found"); },
		provisionSgBinary(input: Download) {
			calls.push(input);
			return m.provision({ ...input, fetchImpl: c.reply, releaseAssets: { [SLUG]: asset } }, c.move);
		},
	};
	const c: Computer = {
		home, bin, calls, options, reply: async () => new Response(m.archive),
		async search(server = m.server, overrides = {}) {
			const args = { language: "javascript", pattern: "console.log($A)", paths: ["a.js"], workdir: home };
			const response = await server({ id: 1, method: "tools/call", params: { name: "search", arguments: args } }, { ...options, ...overrides });
			return JSON.parse(response.result.content[0].text) as Answer;
		},
	};
	process.env.OMO_HOME = home;
	try { await use(c); } finally {
		if (saved === undefined) delete process.env.OMO_HOME; else process.env.OMO_HOME = saved;
		rmSync(home, { recursive: true, force: true });
	}
}

function found(answer: Answer): void {
	deepStrictEqual([answer.ok, answer.matches?.map(({ text }) => text), answer.error], [true, ["console.log(7)"], undefined]);
}

function failed(answer: Answer, cause: RegExp): void {
	deepStrictEqual([answer.ok, answer.error?.code], [false, "BINARY_NOT_FOUND"]);
	match(answer.error!.message, cause);
}

function competing(c: Computer, code: string, content: string): void {
	c.move = async (from, to) => {
		strictEqual(readFileSync(from, "utf8"), PROGRAM);
		strictEqual(existsSync(to), false);
		writeFileSync(to, content, { mode: 0o755 });
		throw Object.assign(new Error(`${code}: cannot replace`), { code });
	};
}

export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "first search runs the verified download without a probe", run: (m) => computer(m, async (c) => {
		const signal = new AbortController().signal;
		found(await c.search(m.server, { signal }));
		strictEqual(c.calls.length, 1);
		strictEqual(c.calls[0]!.targetDir, c.bin);
		strictEqual(c.calls[0]!.signal, signal);
	}) },
	{ name: "two searches share one download", run: (m) => computer(m, async (c) => {
		const answers = await Promise.all([c.search(), c.search()]);
		strictEqual(c.calls.length, 1);
		answers.forEach(found);
	}) },
	{ name: "two servers publish one complete program", run: (m) => computer(m, async (c) => {
		const answers = await Promise.all([c.search(), c.search(m.other)]);
		strictEqual(c.calls.length, 2);
		answers.forEach(found);
		deepStrictEqual(readdirSync(c.bin), ["sg"]);
		strictEqual(readFileSync(join(c.bin, "sg"), "utf8"), PROGRAM);
	}) },
	{ name: "a locked identical program wins the rename race", async run(m) {
		for (const code of ["EPERM", "EACCES", "EBUSY"]) await computer(m, async (c) => {
			competing(c, code, PROGRAM);
			found(await c.search());
			deepStrictEqual(readdirSync(c.bin), ["sg"]);
		});
	} },
	{ name: "different bytes or an unrelated rename error stop the search", async run(m) {
		for (const [code, content] of [["EBUSY", PROGRAM.slice(0, -1) + " "], ["EIO", PROGRAM]] as const) await computer(m, async (c) => {
			competing(c, code, content);
			failed(await c.search(), new RegExp(code));
			deepStrictEqual(readdirSync(c.bin), ["sg"]);
		});
	} },
	...(["HTTP 404", "checksum mismatch", "unwritable directory", "network offline"] as const).map((reason): Guard<Modules> => ({
		name: `${reason} is reported and the next call retries`, run: (m) => computer(m, async (c) => {
			const reply = c.reply;
			if (reason === "unwritable directory") writeFileSync(join(c.home, "runtime"), "not a directory");
			else c.reply = async () => {
				if (reason === "network offline") throw new Error(reason);
				return reason === "HTTP 404" ? new Response(null, { status: 404 }) : new Response("changed");
			};
			const answer = await c.search();
			failed(answer, reason === "unwritable directory" ? /ENOTDIR|EEXIST/ : new RegExp(reason));
			strictEqual(existsSync(join(c.bin, "sg")), false);
			if (reason === "unwritable directory") rmSync(join(c.home, "runtime"));
			c.reply = reply;
			found(await c.search());
			strictEqual(c.calls.length, 2);
		}),
	})),
	{ name: "tools find the installer cache on POSIX and Windows", run: (m) => computer(m, async (c) => {
		for (const [platform, env, directory, file] of [
			["darwin", {}, ".cache", "sg"], ["linux", { XDG_CACHE_HOME: join(c.home, "xdg") }, "xdg", "ast-grep"],
			["win32", { LOCALAPPDATA: join(c.home, "local") }, "local", "sg.exe"], ["win32", {}, "AppData/Local", "ast-grep.exe"],
		] as const) {
			const program = join(c.home, directory, "omo-ast-grep/bin", file);
			const options = { platform, homeDir: c.home, cache: false, which: () => null,
				fileExists: (path: string) => path === program, runVersionProbeSync: () => "ast-grep 0.45.0" };
			strictEqual(m.resolve({ ...options, env }).path, program);
			strictEqual(m.resolve({ ...options, env: { ...env, OMO_AST_GREP_BIN_DIR: c.home } }).found, false);
		}
	}) },
	{ name: "pip outside PATH falls through to GitHub", run: (m) => computer(m, async (c) => {
		const path = join(c.home, "bin");
		mkdirSync(path);
		for (const name of ["mktemp", "mkdir", "rm", "mv", "chmod"]) symlinkSync(Bun.which(name)!, join(path, name));
		const stub = (name: string, body: string) => writeFileSync(join(path, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
		stub("uname", '[ "$1" = -s ] && echo Darwin || echo arm64');
		stub("pip3", 'echo installed > "$HOME/sg"; chmod +x "$HOME/sg"');
		stub("curl", 'echo "$2" > "$4"');
		stub("unzip", 'mkdir -p "$4"; mv "$2" "$4/sg"');
		const result = Bun.spawnSync(["/bin/bash", m.installer], { env: { PATH: path, HOME: c.home, TMPDIR: c.home }, cwd: c.home });
		strictEqual(result.exitCode, 0, result.stderr.toString());
		strictEqual(readFileSync(join(c.home, "sg"), "utf8"), "installed\n");
		match(result.stderr.toString(), /pip.*not found/i);
		match(readFileSync(join(c.home, ".cache/omo-ast-grep/bin/sg"), "utf8"), /releases\/download\/0\.45\.0\/app-aarch64-apple-darwin.zip/);
	}) },
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "initialize, list and unknown tools never install", run: (m) => computer(m, async (c) => {
		await m.server({ id: 1, method: "initialize" }, c.options);
		strictEqual((await m.server({ id: 2, method: "tools/list" }, c.options)).result.tools?.length, 3);
		const reply = await m.server({ id: 3, method: "tools/call", params: { name: "unknown" } }, c.options);
		match(reply.result.content[0].text, /INVALID_ARGUMENT/);
		strictEqual(c.calls.length, 0);
	}) },
	{ name: "a found program needs no download", run: (m) => computer(m, async (c) => {
		const path = join(c.home, "sg");
		writeFileSync(path, PROGRAM, { mode: 0o755 });
		found(await c.search(m.server, { resolveSgPath: () => path }));
		strictEqual(c.calls.length, 0);
	}) },
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "only the server, utilities and bundled skill change", run: ({ targets }) => deepStrictEqual([...targets].sort(), [
		MCP, PROVISION, `${UTILS}/sg-candidates.ts`, `${UTILS}/sg-install-hints.ts`, `${SKILL}/install.sh`, `${SKILL}/install.ps1`,
		`${SKILL}/SKILL.md`, `${SKILL}/references/install.md`,
	].sort()) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["+  if (pending)", "+    downloads.delete(", "+    const root = options.platform", "+    directories.push(join(root",
		"+      if (!locked", "+    if ast_grep_present;", "+      sgPath = await"].map((anchor) => ({ file: PATCH, anchor, lines: 1 })),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "separate-downloads", pattern: /if \(pending\)/g, replace: () => "if (false)" },
	{ name: "retain-failure", pattern: /downloads.delete\(targetDir\)/g, replace: () => "void targetDir" },
	{ name: "other-cache", pattern: /"omo-ast-grep"/g, replace: () => '"other"' },
	{ name: "trust-pip", pattern: /if ast_grep_present;/g, replace: () => "if true;" },
	{ name: "skip-install", pattern: /await downloadSg\(options\)/g, replace: () => "resolveSgPath(options)" },
];
