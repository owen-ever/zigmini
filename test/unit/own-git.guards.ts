import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as ArtifactModule from "../../src/engine/artifact-install.ts";
import type * as GitModule from "../../src/engine/own-git.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 1027: the Git that setup brings to a computer without one (src/engine/own-git.ts) and its pinned download. The guards take
// the modules as parameters so test/mutation/own-git.test.ts runs them against mutated copies of src/. Nothing comes from the internet.

/** [src] is the folder of the modules: the real command line runs from it in a child. */
export interface Modules { readonly git: typeof GitModule; readonly artifact: typeof ArtifactModule; readonly src: string }
type Platform = "win32" | "darwin";

/** What the Git in the fake pack prints: where it was told its parts are, and its arguments. */
const FAKE_GIT = '#!/bin/sh\necho "$GIT_EXEC_PATH|$GIT_TEMPLATE_DIR|$*"\n';

/** A computer without Git. The Windows paths of the module name files of this test under their Mac form. */
async function withComputer(m: Modules, platform: Platform, changes: Partial<GitModule.GitIo>, body: (computer: {
	readonly home: string; readonly tools: string; readonly calls: { fetched: string[]; ran: (readonly string[])[]; started: number }; readonly io: GitModule.GitIo;
	readonly bring: (env?: Record<string, string>, signal?: AbortSignal) => Promise<void>;
}) => Promise<void>): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-own-git-"));
	const home = join(root, "home");
	const calls = { fetched: [] as string[], ran: [] as (readonly string[])[], started: 0 };
	const put = (file: string, text: string) => {
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, text, { mode: 0o755 });
	};
	const io: GitModule.GitIo = {
		exists: (path) => existsSync(path.replaceAll("\\", "/")),
		which: () => null,
		developerTools: () => false,
		fetch: async ({ url }, to) => { calls.fetched.push(url); put(to, "pack"); },
		run: async (command) => {
			calls.ran.push(command);
			if (command.at(-1) === "--version") return "git version 2.56.1\n";
			put(platform === "win32" ? join(command[2]!.slice(2), "cmd/git.exe") : join(command.at(-1)!, "bin/git"), FAKE_GIT);
			return "";
		},
		...changes,
	};
	try {
		await body({ home, tools: join(home, "tools"), calls, io,
			bring: (env = {}, signal) => m.git.ensureGit({ home, env, onStart: () => { calls.started++; }, ...(signal === undefined ? {} : { signal }) }, platform, io) });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a computer without Git gets one below the install home, once, and nothing else stays there", run: async (m) => {
		for (const [platform, host] of [["win32", "github.com/git-for-windows/"], ["darwin", "github.com/desktop/dugite-native/"]] as const) {
			await withComputer(m, platform, {}, async ({ home, tools, calls, io, bring }) => {
				strictEqual(m.git.ownGitPath(home, platform, io.exists), null);
				await bring();
				strictEqual(calls.fetched.length, 1);
				ok(calls.fetched[0]!.startsWith(`https://${host}`), calls.fetched.join());
				deepStrictEqual(readdirSync(tools), ["git"]);
				const [unpack, version] = calls.ran;
				if (platform === "win32") deepStrictEqual([unpack!.length, unpack![1], unpack![2]!.startsWith(`-o${tools}`)], [3, "-y", true]);
				else deepStrictEqual([unpack![0], unpack![1], unpack![3]], ["/usr/bin/tar", "-xzf", "-C"]);
				strictEqual(version![1], "--version");
				strictEqual(m.git.ownGitPath(home, platform, io.exists)?.replaceAll("\\", "/"), join(tools, "git/cmd"));
				await bring();
				deepStrictEqual([calls.fetched.length, calls.started], [1, 1]);
			});
		}
	} },
	{ name: "the Git of a Mac is told where its parts are, also after its folder has moved, and passes its arguments on", run: async (m) => withComputer(m, "darwin", {}, async ({ tools, bring }) => {
		await bring();
		const out = Bun.spawnSync([join(tools, "git/cmd/git"), "commit", "-m", "two words"], { env: { PATH: "/usr/bin:/bin" } });
		strictEqual(out.stdout.toString(), `${tools}/git/libexec/git-core|${tools}/git/share/git-core/templates|commit -m two words\n`);
	}) },
	{ name: "a Git that works stays in use: on Windows one with Bash, on a Mac one that is more than Apple's offer", run: async (m) => {
		const bash = "C:\\Program Files\\Git\\bin\\bash.exe";
		await withComputer(m, "win32", { exists: (path) => path === bash }, async ({ calls, io, bring }) => {
			strictEqual(m.git.gitWorks({ ProgramFiles: "C:\\Program Files" }, "win32", io), true);
			strictEqual(m.git.gitWorks({ ProgramFiles: "D:\\" }, "win32", { ...io, which: () => "C:\\git.exe" }), false);
			await bring({ ProgramFiles: "C:\\Program Files" });
			deepStrictEqual([calls.fetched, calls.started], [[], 0]);
		});
		await withComputer(m, "darwin", {}, async ({ io }) => {
			const works = (which: string | null, developerTools: () => boolean) => m.git.gitWorks({ PATH: "/p" }, "darwin", { ...io, which: (path) => path === "/p" ? which : null, developerTools });
			strictEqual(works(null, () => true), false);
			strictEqual(works("/usr/bin/git", () => false), false);
			strictEqual(works("/usr/bin/git", () => true), true);
			strictEqual(works("/opt/homebrew/bin/git", () => { throw new Error("must_not_ask"); }), true);
		});
	} },
	{ name: "the own Git stands in front on PATH for what the bridge and the gateway start; without one PATH stays as it is", run: async (m) => {
		for (const [platform, separator] of [["win32", ";"], ["darwin", ":"]] as const) {
			await withComputer(m, platform, {}, async ({ home, io, bring }) => {
				const env: Record<string, string | undefined> = { PATH: "/first" };
				m.git.useOwnGit(home, env, platform, io.exists);
				strictEqual(env.PATH, "/first");
				await bring();
				const folder = m.git.ownGitPath(home, platform, io.exists)!;
				m.git.useOwnGit(home, env, platform, io.exists);
				strictEqual(env.PATH, `${folder}${separator}/first`);
				env.PATH = ["/first", folder, "/last"].join(separator);
				m.git.useOwnGit(home, env, platform, io.exists);
				strictEqual(env.PATH, [folder, "/first", "/last"].join(separator));
				const empty: Record<string, string | undefined> = {};
				m.git.useOwnGit(home, empty, platform, io.exists);
				strictEqual(empty.PATH, folder);
			});
		}
	} },
	{ name: "a command in a terminal without Git uses the own one, and where the terminal finds a Git that works that one stays in use", run: async (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-own-git-"));
		try {
			const [home, other, repo, used] = [join(root, "home"), join(root, "other"), join(root, "repo"), join(root, "used")];
			const mac = process.platform === "darwin";
			// Bug 1078: on a Mac the git on PATH may be Apple's /usr/bin/git, which the sandbox below does not start. A copy of the real one does.
			let git = Bun.which("git")!;
			if (mac) {
				const real = join(Bun.spawnSync([git, "--exec-path"]).stdout.toString().trim(), "git");
				git = join(root, "real/git");
				mkdirSync(dirname(git));
				copyFileSync(real, git);
			}
			for (const [folder, name] of [[join(home, "tools/git/cmd"), "own"], [other, "other"]] as const) {
				mkdirSync(folder, { recursive: true });
				writeFileSync(join(folder, "git"), `#!/bin/sh\necho ${name} >> "${used}"\nexec "${git}" "$@"\n`, { mode: 0o755 });
			}
			writeFileSync(join(root, "list"), "nothing-of-this-is-there\n");
			writeFileSync(join(root, "elsewhere.ts"), 'Object.defineProperty(process, "platform", { value: "linux" });\n');
			for (const args of [["init", "-q", "-b", "dev", repo], ["-C", repo, "-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-q", "--allow-empty", "-m", "one"]]) {
				strictEqual(Bun.spawnSync([git, ...args]).exitCode, 0);
			}
			// A Mac without Apple's developer tools: xcode-select finds none, and /usr/bin/git can not open Apple's window.
			const noTools = ["/usr/bin/sandbox-exec", "-p", '(version 1)(allow default)(deny process-exec (literal "/usr/bin/git"))'
				+ '(deny file-read* (subpath "/Library/Developer/CommandLineTools") (subpath "/Applications/Xcode.app") (literal "/private/var/db/xcode_select_link"))'];
			const cases: { path: string; used: string; wrap?: string[]; preload?: string[] }[] = [{ path: join(root, "empty"), used: "own" }, { path: other, used: "other" }];
			if (mac) {
				// Every other system, Windows too, only looks whether PATH has a Git. Linux shows that here, because its paths are those of a Mac.
				const preload = ["--preload", join(root, "elsewhere.ts")];
				cases.push({ path: "/usr/bin:/bin", used: "own", wrap: noTools }, { path: "/usr/bin:/bin", used: "" },
					{ path: join(root, "empty"), used: "own", preload }, { path: other, used: "other", preload });
			} else console.log("NOT RUN: the cases of bug 1078 (a Mac with and without the developer tools) need a Mac");
			for (const { path, used: expected, wrap = [], preload = [] } of cases) {
				for (const command of [["merge-check", "--repo", repo, "--tested", "HEAD", "--target", "dev"], ["scan", repo, "--scope", "tracked"]]) {
					const child = Bun.spawn([...wrap, process.execPath, ...preload, join(m.src, "cli/main.ts"), ...command], { stdin: "ignore", stdout: "pipe", stderr: "pipe",
						env: { HOME: root, TMPDIR: tmpdir(), PATH: path, LANG: "en_US.UTF-8", ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.own-git", ZGW_PORT: "9", ZIGMINI_PRIVATE_STRINGS: join(root, "list") } });
					const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
					const what = `${command[0]} on PATH ${path}${wrap.length > 0 ? " without developer tools" : ""}${preload.length > 0 ? " on another system" : ""}`;
					strictEqual(code, 0, `${what}: ${out}${err}`);
					strictEqual(existsSync(used) ? [...new Set(readFileSync(used, "utf8").trim().split("\n"))].join() : "", expected, what);
					rmSync(used, { force: true });
				}
			}
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	} },
	{ name: "a pack that does not unpack or run, a stop and an unknown system leave no Git and no folder behind", run: async (m) => {
		for (const [changes, error] of [
			[{ run: async () => "" }, /git_does_not_run/],
			[{ run: async () => { throw new Error("git_unpack_failed:2"); } }, /git_unpack_failed:2/],
			[{ fetch: async () => { throw new Error("download_failed: github.com: wrong_sha256"); } }, /wrong_sha256/],
		] as const) {
			await withComputer(m, "darwin", changes, async ({ home, tools, io, bring }) => {
				await rejects(bring(), error);
				deepStrictEqual(readdirSync(tools), []);
				strictEqual(m.git.ownGitPath(home, "darwin", io.exists), null);
			});
		}
		await withComputer(m, "darwin", {}, async ({ home, calls, io }) => {
			await rejects(m.git.ensureGit({ home, env: {} }, "linux", io), /git_platform_unsupported:linux/);
			deepStrictEqual([calls.fetched, existsSync(home)], [[], false]);
		});
		const stop = new AbortController();
		const seen: (AbortSignal | undefined)[] = [];
		await withComputer(m, "darwin", { fetch: async (_file, _to, signal) => { seen.push(signal); } }, async ({ bring }) => { await bring({}, stop.signal); });
		deepStrictEqual(seen, [stop.signal]);
	} },
	{ name: "a pinned download counts only with exactly its bytes, and its error names the host and the cause", run: async (m) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-pinned-"));
		const bytes = "exactly these bytes";
		const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => new URL(request.url).pathname === "/file" ? new Response(bytes) : new Response("", { status: 404 }) });
		const at = (path: string) => `http://127.0.0.1:${server.port}${path}`;
		const file = join(root, "file");
		try {
			await m.artifact.fetchPinned({ url: at("/file"), size: bytes.length, sha256 }, file);
			strictEqual(readFileSync(file, "utf8"), bytes);
			const host = `127\\.0\\.0\\.1:${server.port}`;
			for (const [pinned, cause] of [
				[{ url: at("/file"), size: bytes.length, sha256: "0".repeat(64) }, "wrong_sha256"],
				[{ url: at("/file"), size: bytes.length + 1, sha256 }, "wrong_size"],
				[{ url: at("/file"), size: bytes.length - 1, sha256 }, "too_many_bytes"],
				[{ url: at("/none"), size: bytes.length, sha256 }, "http_404"],
			] as const) await rejects(m.artifact.fetchPinned(pinned, file), new RegExp(`^Error: download_failed: ${host}: ${cause}`));
			const stopped = AbortSignal.abort(new Error("setup_stopped"));
			await rejects(m.artifact.fetchPinned({ url: at("/file"), size: bytes.length, sha256 }, file, stopped), /setup_stopped/);
		} finally {
			await server.stop(true);
			rmSync(root, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/own-git.ts", anchor: "function programFolder(" },
	{ file: "src/engine/own-git.ts", anchor: "export function ownGitPath(" },
	{ file: "src/engine/own-git.ts", anchor: "export function useOwnGit(" },
	{ file: "src/engine/own-git.ts", anchor: "export function gitWorks(" },
	{ file: "src/engine/own-git.ts", anchor: "export async function ensureGit(" },
	{ file: "src/engine/artifact-install.ts", anchor: "export async function fetchPinned(" },
	{ file: "src/cli/main.ts", anchor: 'if (process.platform === "darwin" ? !gitWorks(', lines: 1 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string): Promise<Modules> => ({
	git: await import(join(src, "engine/own-git.ts")),
	artifact: await import(join(src, "engine/artifact-install.ts")),
	src,
});
