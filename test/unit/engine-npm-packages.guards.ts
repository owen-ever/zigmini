import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as InstallFolder from "../../src/engine/install-folder.ts";
import type * as NpmPackages from "../../src/engine/npm-packages.ts";
import type * as PidAlive from "../../src/runtime/pid-alive.ts";
import { contentOf } from "../fixtures/engine-artifact-install.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 998: which packages from npm an engine has and whether they are whole (src/engine/npm-packages.ts), and the folders that installs
// leave (src/engine/install-folder.ts).

export type Modules = typeof NpmPackages & typeof InstallFolder & typeof PidAlive;

async function inFolder(run: (folder: string) => unknown): Promise<void> {
	const folder = mkdtempSync(join(tmpdir(), "zgw-engine-npm-"));
	try {
		await run(folder);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}
function put(folder: string, files: Readonly<Record<string, string>>): void {
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(folder, path)), { recursive: true });
		writeFileSync(join(folder, path), text);
	}
}
const lockOf = (packages: Readonly<Record<string, readonly [string, object]>>) =>
	JSON.stringify({ lockfileVersion: 1, packages: Object.fromEntries(Object.entries(packages).map(([path, [id, info]]) => [path, [id, "", info, "sha512-x"]])) });
const MAC = { platform: "darwin", arch: "arm64" }, PC = { platform: "win32", arch: "x64" };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-lock-file-gives-the-folder-of-each-package-from-npm-and-none-of-the-engine's-own", run: (m) => {
		// As Bun writes it: comments and trailing commas are allowed.
		const lock = `{ "packages": { "omo-ai": ["omo-ai@packs/a.tgz", {}, "sha512-x"], "@code-yeongyu/senpi": ["@code-yeongyu/senpi@packs/b.tgz", {}, "sha512-x"],
			"a": ["a@1.0.0", "", {}, "sha512-x"], "@b/c": ["@b/c@2.0.0-beta.1", "", { "os": "darwin", "cpu": "arm64" }, "sha512-x"], "a/@b/c/d": ["d@3.0.0", "", {}, "sha512-x"], } }`;
		deepStrictEqual(m.npmPackages(lock).map(({ folder, id }) => [folder, id]), [
			["node_modules/a", "a@1.0.0"], ["node_modules/@b/c", "@b/c@2.0.0-beta.1"], ["node_modules/a/node_modules/@b/c/node_modules/d", "d@3.0.0"]]);
	} },
	{ name: "a-package-belongs-on-the-systems-that-it-names-or-does-not-leave-out", run: (m) => {
		for (const [limits, mac, pc] of [
			[{}, true, true], [{ os: "darwin" }, true, false], [{ os: "darwin", cpu: "x64" }, false, false], [{ cpu: "x64" }, false, true], [{ os: ["linux", "win32"], cpu: ["x64", "arm64"] }, false, true],
			[{ os: "none" }, false, false], [{ os: "!win32" }, true, false], [{ os: ["!win32", "!linux"] }, true, false], [{ cpu: ["!ia32"] }, true, true],
		] as const) {
			const one = { folder: "node_modules/a", id: "a@1.0.0", ...limits };
			deepStrictEqual([m.belongsOn(one, MAC.platform, MAC.arch), m.belongsOn(one, PC.platform, PC.arch)], [mac, pc], JSON.stringify(limits));
		}
	} },
	{ name: "the-content-of-a-package-is-every-name-and-byte-of-it-and-not-the-packages-below", run: (m) => inFolder((folder) => {
		const files = { "package.json": "{}\n", "lib/b.js": "b\n", "lib/a.js": "", "lib-more.js": "\u00e9\n", "lib/deep/er.js": "x" };
		put(folder, files);
		const whole = m.packageContent(folder);
		strictEqual(whole, contentOf(files));
		put(folder, { "node_modules/other/index.js": "other\n", "lib/node_modules/x.js": "x" });
		strictEqual(m.packageContent(folder), whole);
		for (const [path, text] of [["lib/b.js", "c\n"], ["lib/b.js", ""], ["lib/new.js", ""], ["lib/a.js", null]] as const) {
			if (text === null) rmSync(join(folder, path)); else put(folder, { [path]: text });
			strictEqual(m.packageContent(folder) === whole, false, path);
			rmSync(join(folder, "lib"), { recursive: true });
			put(folder, files);
			strictEqual(m.packageContent(folder), whole);
		}
	}) },
	{ name: "the-first-package-that-is-missing-changed-or-unknown-is-named-and-those-of-other-systems-are-not-asked-for", run: (m) => inFolder(async (folder) => {
		const text = { "index.js": "x\n" }, contents = { "a@1.0.0": contentOf(text), "b@1.0.0": contentOf(text), "mac@1.0.0": contentOf(text), "pc@1.0.0": contentOf(text) };
		writeFileSync(join(folder, "bun.lock"), lockOf({ a: ["a@1.0.0", {}], "a/b": ["b@1.0.0", {}], mac: ["mac@1.0.0", { os: "darwin" }], pc: ["pc@1.0.0", { os: "win32" }] }));
		put(folder, { "node_modules/a/index.js": "x\n", "node_modules/a/node_modules/b/index.js": "x\n", "node_modules/mac/index.js": "x\n" });
		strictEqual(await m.damagedPackage(folder, contents, undefined, MAC), null);
		strictEqual(await m.damagedPackage(folder, contents, undefined, PC), "node_modules/pc");
		strictEqual(await m.damagedPackage(folder, { ...contents, "mac@1.0.0": contentOf({}) }, undefined, MAC), "node_modules/mac");
		const { "b@1.0.0": _, ...unknown } = contents;
		strictEqual(await m.damagedPackage(folder, unknown, undefined, MAC), "node_modules/a/node_modules/b");
		put(folder, { "node_modules/a/node_modules/b/index.js": "y\n" });
		strictEqual(await m.damagedPackage(folder, contents, undefined, MAC), "node_modules/a/node_modules/b");
		const stop = new AbortController();
		const asked = m.damagedPackage(folder, contents, stop.signal, MAC);
		stop.abort(new Error("stopped"));
		await rejects(asked, /^Error: stopped$/);
	}) },
	{ name: "what-ended-installs-left-goes-and-everything-else-stays", run: (m) => inFolder(async (omo) => {
		await m.removeLeftovers(join(omo, "missing"));
		const gone = [".1.0.0-install-aB12cD", ".0.0.6-beta-install-aB12cD-replaced", ".0.0.6-beta-install-41-aB12cD", ".0.0.6-beta-install-41-aB12cD-replaced"];
		const kept = [".0.0.6-beta-install-42-aB12cD", ".0.0.6-beta-install-42-aB12cD-replaced", "0.0.6-beta", "current", ".current-1-2", ".smoke-aB12cD", ".1.0.0-zgw-aB12cD", "a-install-aB12cD"];
		for (const name of [...gone, ...kept]) put(join(omo, name), { "engine/index.js": "x" });
		const asked: number[] = [];
		await m.removeLeftovers(omo, (pid) => { asked.push(pid); return pid === 42; }, "darwin");
		deepStrictEqual([readdirSync(omo).sort(), [...new Set(asked)].sort()], [[...kept].sort(), [41, 42]]);
		const own = m.installFolder(omo, "0.0.7-beta");
		strictEqual(own.startsWith(join(omo, `.0.0.7-beta-install-${process.pid}-`)), true);
		await m.removeLeftovers(omo);
		strictEqual(existsSync(own), true);
		deepStrictEqual([m.pidAlive(process.pid), m.pidAlive(2 ** 30)], [true, false]);
	}) },
	{ name: "a-folder-that-another-install-removes-meanwhile-is-no-error-and-the-others-still-go", run: (m) => inFolder(async (omo) => {
		const names = [41, 43].map((pid) => `.0.0.6-beta-install-${pid}-aB12cD`);
		for (const platform of ["win32", "darwin"]) {
			for (const name of names) put(join(omo, name), { "index.js": "x" });
			await m.removeLeftovers(omo, (pid) => {
				if (pid === 41) rmSync(join(omo, names[0]!), { recursive: true });
				return false;
			}, platform);
			deepStrictEqual(readdirSync(omo), []);
		}
	}) },
	{ name: "on-windows-a-folder-that-a-program-runs-from-stays-whole-until-the-program-has-ended", run: (m) => inFolder(async (omo) => {
		const name = ".0.0.6-beta-install-41-aB12cD-replaced", folder = join(omo, name), gone = () => false;
		for (const program of ["bin/tool.EXE", "a.dll", "a.node"]) {
			put(folder, { "a/index.js": "x", "z/index.js": "x", [program]: "a program" });
			// What a program runs or has loaded refuses to be written, on Windows alone; so does a file without the right to write.
			chmodSync(join(folder, program), 0o444);
			strictEqual(m.programRuns(folder, "win32"), true);
			await m.removeLeftovers(omo, gone, "win32");
			strictEqual(existsSync(join(folder, "a/index.js")) && existsSync(join(folder, "z/index.js")), true);
			chmodSync(join(folder, program), 0o644);
			strictEqual(m.programRuns(folder, "win32"), false);
			await m.removeLeftovers(omo, gone, "win32");
			strictEqual(existsSync(folder), false);
		}
		put(folder, { "index.js": "x", "a.node": "a program" });
		for (const file of ["index.js", "a.node"]) chmodSync(join(folder, file), 0o444);
		strictEqual(m.programRuns(folder, "darwin"), false);
		chmodSync(join(folder, "a.node"), 0o644);
		strictEqual(m.programRuns(folder, "win32"), false, "only programs and libraries are looked at");
	}) },
	...(process.platform === "win32" ? [] : [{ name: "a-folder-that-cannot-go-now-is-no-error-of-the-install-and-only-on-a-mac-one-of-the-start", run: (m: Modules) => inFolder(async (omo) => {
		const name = ".0.0.6-beta-install-41-aB12cD", folder = join(omo, name);
		m.removeInstallFolder(join(omo, "missing"));
		// A file in a folder that may not change, and a folder in one: two codes for the same refusal.
		for (const locked of [folder, omo]) {
			put(folder, { "index.js": "x" });
			chmodSync(locked, 0o555);
			try {
				for (const platform of ["win32", "darwin"]) {
					m.removeInstallFolder(folder, platform, 0);
					strictEqual(existsSync(folder), true);
				}
				await m.removeLeftovers(omo, () => false, "win32");
				await rejects(m.removeLeftovers(omo, () => false, "darwin"), /EACCES|ENOTEMPTY/);
			} finally {
				chmodSync(locked, 0o755);
			}
			m.removeInstallFolder(folder);
			strictEqual(existsSync(folder), false);
		}
	}) }]),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function npmPackages(", "function allows(", "export function belongsOn(", "export function packageContent(", "export async function damagedPackage("].map((anchor) => ({ file: "src/engine/npm-packages.ts", anchor })),
	{ file: "src/engine/install-folder.ts", anchor: "const LEFTOVER =", lines: 1 },
	...["export function installFolder(", "export function programRuns(", "export function removeInstallFolder(", "export async function removeLeftovers("].map((anchor) => ({ file: "src/engine/install-folder.ts", anchor })),
	{ file: "src/runtime/pid-alive.ts", anchor: "export function pidAlive(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	...await import(join(src, "engine/npm-packages.ts")),
	...await import(join(src, "engine/install-folder.ts")),
	...await import(join(src, "runtime/pid-alive.ts")),
});
