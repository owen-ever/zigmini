import { deepStrictEqual, match, ok, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as SearchPath from "../../src/runtime/search-path.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { engineVariable } from "./bridge-heavy-slots.guards.ts";

// Bug 1085: programs that were installed after zigmini (src/runtime/search-path.ts). The guards take the module as a parameter so
// test/mutation/search-path.test.ts runs them against mutated copies of src/. The shells are the real ones, with a home of the test.

export interface Modules { readonly path: typeof SearchPath; readonly root: string }

export const load = async (src: string, root: string): Promise<Modules> => ({ path: await import(join(src, "runtime/search-path.ts")), root });

async function withHome(body: (home: string) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-search-path-")));
	try {
		await body(home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

/** Until every process that the settings started with the pipe as its output is gone; the bound only ends a failed run. */
function allGone(pipe: string): Promise<number> {
	return Bun.spawn(["/bin/cat", pipe], { stdin: "ignore", stdout: "ignore", timeout: 15_000 }).exited;
}

/** Needs the shells of a Mac. */
export const MAC_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the shell of the user tells the PATH of a new terminal, whatever its settings print, ask or leave running", run: async ({ path }) => {
		for (const [shell, file] of [["/bin/zsh", ".zshrc"], ["/bin/bash", ".bash_profile"]] as const) {
			await withHome(async (home) => {
				const pipe = join(home, "pipe");
				strictEqual(Bun.spawnSync(["/usr/bin/mkfifo", pipe]).exitCode, 0);
				const env = { SHELL: shell, HOME: home, PATH: "/usr/bin:/bin" };
				writeFileSync(join(home, file), 'echo "PATH=/printed"\nread answer\nexport PATH="$HOME/late folder:$PATH"\n');
				const plain = (await path.shellPath(env, home)).split(":");
				strictEqual(plain[0], join(home, "late folder"));
				ok(plain.includes("/bin") && !plain.includes("/printed"), plain.join(":"));
				writeFileSync(join(home, file), 'sleep 600 > "$HOME/pipe" &\nexport PATH="$HOME/second:$PATH"\n');
				const gone = allGone(pipe);
				strictEqual((await path.shellPath(env, home)).split(":")[0], join(home, "second"));
				strictEqual(await gone, 0);
			});
		}
	} },
	{ name: "settings that fail or never end give no PATH, and nothing that they started is left", run: async ({ path }) => {
		await withHome(async (home) => {
			const env = { SHELL: "/bin/zsh", HOME: home, PATH: "/usr/bin:/bin" };
			strictEqual(await path.shellPath({ ...env, SHELL: undefined }, home), "");
			writeFileSync(join(home, ".zshrc"), "exit 3\n");
			await rejects(path.shellPath(env, home), /zsh ended without one \(3\)/);
			const pipe = join(home, "pipe");
			strictEqual(Bun.spawnSync(["/usr/bin/mkfifo", pipe]).exitCode, 0);
			// It also ignores the signal of a closed terminal.
			writeFileSync(join(home, ".zshrc"), '/bin/sh -c "trap \'\' HUP; exec sleep 600" > "$HOME/pipe"\n');
			const gone = allGone(pipe);
			await rejects(path.shellPath(env, home, 3_000), /zsh ended without one \(SIGKILL\)/);
			strictEqual(await gone, 0);
		});
	} },
	{ name: "the bridge starts the engine with the saved PATH, then the folders that are new, then Aside's", run: async (m) => {
		await withHome(async (home) => {
			for (const folder of ["early", "late"]) mkdirSync(join(home, folder));
			writeFileSync(join(home, ".zshrc"), 'export PATH="$HOME/late:$HOME/missing:$HOME/early:$PATH"\n');
			const saved = [join(home, "early"), "/usr/bin", "/bin"];
			const folders = (await engineVariable(m, home, "PATH", { SHELL: "/bin/zsh", PATH: saved.join(":") })).split(":");
			const start = folders.indexOf(saved[0]!);
			deepStrictEqual(folders.slice(start, start + 4), [...saved, join(home, "late")]);
			ok(folders.indexOf(join(home, ".local/bin")) > start + 3, folders.join(":"));
			ok(!folders.includes(join(home, "missing")) && folders.lastIndexOf(saved[0]!) === start, folders.join(":"));
		});
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a folder is added once, and empty, package, personal OMO and missing ones are left out", run: ({ path }) => {
		const dirs = new Set(["/b", "/opt/homebrew/bin", "/usr/bin", "/u/.omox", "/u/.omo", "/u/.omo/bin", "/p/node_modules/q/.bin"]);
		const isDir = (dir: string) => dirs.has(dir);
		strictEqual(path.servicePath("/b", "/usr/bin::/u/.omo/bin:/opt/homebrew/bin:/p/node_modules/q/.bin:/u/.omo:/missing:/usr/bin:/b:/u/.omox", "/u", isDir, "darwin"),
			"/b:/usr/bin:/opt/homebrew/bin:/u/.omox");
		strictEqual(path.servicePath("/b", "", "/u", isDir, "darwin"), "/b");
		// What is there already stays as it is, also where a new folder would be left out.
		strictEqual(path.servicePath("/missing:/u/.omo/bin:/b", "/usr/bin:/missing", "/u", isDir, "darwin"), "/missing:/u/.omo/bin:/b:/usr/bin");
	} },
	{ name: "Windows splits on ';' and compares folders without case; the Mac keeps ':' and exact names", run: ({ path }) => {
		const winDirs = new Set(["C:\\Bun", "C:\\Windows\\System32", "C:\\Tools", "c:\\tools"]);
		const isWinDir = (dir: string) => winDirs.has(dir);
		strictEqual(path.servicePath("C:\\Bun", "C:\\Windows\\System32;;C:\\Users\\u\\.OMO\\bin;C:\\p\\Node_Modules\\x\\.bin;C:\\p/node_modules/y;C:\\USERS\\U\\.omo;C:\\Tools;c:\\tools;C:\\Users\\u\\.omox;c:\\bun", "C:\\Users\\u",
			(dir) => isWinDir(dir) || dir === "C:\\Users\\u\\.omox", "win32"), "C:\\Bun;C:\\Windows\\System32;C:\\Tools;C:\\Users\\u\\.omox");
		strictEqual(path.servicePath("C:\\Bun", "", "C:\\Users\\u", isWinDir, "win32"), "C:\\Bun");
		// Each left-out folder exists, so only its own rule keeps it out.
		strictEqual(path.servicePath("C:\\Bun", ";C:\\p\\node_modules\\.bin;C:\\Users\\u\\.omo;C:\\Users\\u\\.omo\\bin;C:\\Tools", "C:\\Users\\u", () => true, "win32"), "C:\\Bun;C:\\Tools");
		const macDirs = new Set(["/usr/bin", "/U/.OMO/bin", "/Usr/bin", "/x;y"]);
		strictEqual(path.servicePath("/b", "/usr/bin:/U/.OMO/bin:/Usr/bin:/u/.omo/bin:/x;y", "/u", (dir) => macDirs.has(dir), "darwin"), "/b:/usr/bin:/U/.OMO/bin:/Usr/bin:/x;y");
	} },
	{ name: "each start puts the new folders of the user's PATH and Aside's behind the saved ones, also when the PATH can not be read", run: async ({ path }) => {
		const log: string[] = [];
		const start = async (platform: string, home: string, env: Record<string, string | undefined>, userPath: () => string, folders: readonly string[]) => {
			await path.addNewFolders(env, platform, { home, isDir: (dir) => folders.includes(dir), userPath, log: (line) => { log.push(line); } });
			return env.PATH;
		};
		// Aside's folder need not exist. When the user's PATH has it, it stands where it stands there.
		strictEqual(await start("darwin", "/h", { PATH: "/h/a:/bin" }, () => "/h/new:/h/gone:/h/a", ["/h/new", "/h/a"]), "/h/a:/bin:/h/new:/h/.local/bin");
		strictEqual(await start("darwin", "/h", { PATH: "/bin" }, () => "/h/.local/bin:/h/new", ["/h/new"]), "/bin:/h/.local/bin:/h/new");
		const win = ["C:\\new", "C:\\gone", "D:\\data\\Aside\\CLI\\current"] as const;
		strictEqual(await start("win32", "C:\\h", { PATH: "C:\\Bun", LocalAppData: "D:\\data" }, () => `${win[0]};${win[1]}`, [win[0]]), `C:\\Bun;${win[0]};${win[2]}`);
		strictEqual(await start("win32", "C:\\h", { PATH: "C:\\Bun" }, () => "", []), "C:\\Bun;C:\\h\\AppData\\Local\\Aside\\CLI\\current");
		deepStrictEqual(log, []);
		strictEqual(await start("darwin", "/h", { PATH: "/bin" }, () => { throw new Error("no shell"); }, []), "/bin:/h/.local/bin");
		match(log.join("\n"), /no shell/);
		// Without a PATH a child gets the system's.
		strictEqual(await start("darwin", "/h", {}, () => "/h/new", ["/h/new"]), undefined);
	} },
	{ name: "only a folder counts as one", run: async ({ path }) => {
		await withHome(async (home) => {
			writeFileSync(join(home, "file"), "");
			deepStrictEqual([home, join(home, "file"), join(home, "missing")].map(path.isFolder), [true, false, false]);
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/search-path.ts", anchor: "export function isFolder(" },
	{ file: "src/runtime/search-path.ts", anchor: "export function servicePath(" },
	{ file: "src/runtime/search-path.ts", anchor: "export function asideFolder(" },
	{ file: "src/runtime/search-path.ts", anchor: "export async function shellPath(" },
	{ file: "src/runtime/search-path.ts", anchor: "export async function addNewFolders(" },
	{ file: "host/omo-bridge/bridge.ts", anchor: "await addNewFolders();", lines: 1 },
];
