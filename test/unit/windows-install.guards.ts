import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Link from "../../src/runtime/engine-link.ts";
import type * as Installer from "../../src/engine/install.ts";
import type * as MoveFolder from "../../src/runtime/move-folder.ts";
import type * as Handoff from "../../src/update/handoff.ts";
import type * as OmoVersion from "../../src/housekeeping/collectors/omo-version.ts";
import type { GcDeps, GcRoots } from "../../src/housekeeping/collectors/shared.ts";
import { taskkillCommand } from "../../src/runtime/windows-process.ts";
import { installFixture } from "../fixtures/engine-install.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

/** Improvement 700: the Windows branches of the engine install and the omo/current link, driven on a Mac by passing the platform. */
export type Modules = typeof Link & typeof Installer & typeof MoveFolder & typeof Handoff & typeof OmoVersion;

const CURRENT = "C:\\z\\omo\\current";
const SHIM = join("node_modules", ".bin", "senpi.cmd");

function errno(code: string): Error {
	return Object.assign(new Error(code), { code });
}

/** A junction store: `links` maps a junction to its absolute target; every call is recorded in order. */
function junctions(links: Map<string, string>, failLink?: (target: string) => boolean) {
	const calls: string[] = [];
	const io: Link.JunctionIo = {
		read: (path) => {
			calls.push(`read ${path}`);
			const target = links.get(path);
			if (target === undefined) throw errno("ENOENT");
			return target;
		},
		link: (target, path) => {
			calls.push(`link ${target} ${path}`);
			if (failLink?.(target)) throw errno("EPERM");
			links.set(path, target);
		},
		unlink: (path) => {
			calls.push(`unlink ${path}`);
			links.delete(path);
		},
	};
	return { io, calls };
}

/** A rename that fails with `codes` in turn and then works, with a clock that only sleeping moves. */
function folderIo(codes: readonly string[]) {
	let clock = 0;
	const renames: string[] = [];
	const sleeps: number[] = [];
	const io: MoveFolder.FolderIo = {
		rename: (from, to) => {
			renames.push(`${from}>${to}`);
			const code = codes[renames.length - 1];
			if (code !== undefined) throw errno(code);
		},
		sleep: (ms) => { sleeps.push(ms); clock += ms; },
		now: () => clock,
	};
	return { io, renames, sleeps };
}

function scratch(run: (root: string) => void): void {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-win-install-")));
	try { run(root); } finally { rmSync(root, { recursive: true, force: true }); }
}

function engineRoot(root: string): string {
	const candidate = join(root, "candidate");
	mkdirSync(join(candidate, "node_modules", "omo-ai", "bin"), { recursive: true });
	mkdirSync(join(candidate, "node_modules", ".bin"), { recursive: true });
	writeFileSync(join(candidate, "node_modules", "omo-ai", "bin", "omo.js"), "");
	symlinkSync("../omo-ai/bin/omo.js", join(candidate, "node_modules", ".bin", "omo"));
	return candidate;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "windows-switch-removes-only-the-junction-and-links-the-absolute-folder",
		run(m) {
			const { io, calls } = junctions(new Map([[CURRENT, "\\\\?\\C:\\z\\omo\\5.0-zgw\\"]]));
			m.switchJunction(CURRENT, "5.1-zgw", io);
			deepStrictEqual(calls, [`read ${CURRENT}`, `unlink ${CURRENT}`, `link C:\\z\\omo\\5.1-zgw ${CURRENT}`]);
		},
	},
	{
		name: "windows-sets-the-engine-link-as-a-junction-to-a-full-path",
		run: (m) => scratch((root) => {
			const current = join(root, "current");
			m.setEngineLink(current, "5.1-zgw", "win32");
			// This Mac makes a plain link of it; its target is the full Windows form, never the bare name of a Mac link.
			deepStrictEqual([readlinkSync(current) === "5.1-zgw", m.readEngineLink(current, "win32")], [false, "5.1-zgw"]);
		}),
	},
	{
		name: "windows-failed-junction-puts-the-old-link-back",
		run(m) {
			const links = new Map([[CURRENT, "C:\\z\\omo\\5.0-zgw"]]);
			const { io, calls } = junctions(links, (target) => target.endsWith("5.1-zgw"));
			throws(() => m.switchJunction(CURRENT, "5.1-zgw", io), { code: "EPERM" });
			deepStrictEqual(calls.at(-1), `link C:\\z\\omo\\5.0-zgw ${CURRENT}`);
			strictEqual(links.get(CURRENT), "C:\\z\\omo\\5.0-zgw");
		},
	},
	{
		name: "windows-missing-link-is-made-without-a-removal",
		run(m) {
			const { io, calls } = junctions(new Map());
			m.switchJunction(CURRENT, "5.1-zgw", io);
			deepStrictEqual(calls, [`read ${CURRENT}`, `link C:\\z\\omo\\5.1-zgw ${CURRENT}`]);
		},
	},
	{
		name: "windows-current-that-is-no-link-is-never-removed",
		run(m) {
			const { io, calls } = junctions(new Map());
			throws(() => m.switchJunction(CURRENT, "5.1-zgw", { ...io, read: () => { throw errno("EINVAL"); } }), { code: "EINVAL" });
			deepStrictEqual(calls, []);
		},
	},
	{
		name: "windows-link-reads-back-as-its-last-path-part",
		run(m) {
			strictEqual(m.engineLinkName("\\\\?\\C:\\z\\omo\\5.1-zgw\\", "win32"), "5.1-zgw");
			strictEqual(m.engineLinkName("C:\\z\\omo\\5.1-zgw", "win32"), "5.1-zgw");
		},
	},
	{
		name: "mac-link-keeps-the-raw-value-and-switches-by-rename",
		run(m) {
			strictEqual(m.engineLinkName("../omo/5.1-zgw", "darwin"), "../omo/5.1-zgw");
			scratch((root) => {
				const current = join(root, "current");
				strictEqual(m.readEngineLink(current, "darwin"), null);
				strictEqual(m.engineFolderName(current, "darwin"), null);
				m.setEngineLink(current, "5.0-zgw", "darwin");
				m.setEngineLink(current, "5.1-zgw", "darwin");
				strictEqual(readlinkSync(current), "5.1-zgw");
				strictEqual(m.readEngineLink(current, "darwin"), "5.1-zgw");
				strictEqual(m.engineFolderName(current, "win32"), "5.1-zgw");
				deepStrictEqual(readdirSync(root), ["current"]);
				mkdirSync(join(root, "5.1-zgw"));
				symlinkSync("current", join(root, "again"));
				strictEqual(m.engineFolderName(join(root, "again"), "darwin"), "5.1-zgw");
			});
		},
	},
	{
		name: "windows-folder-move-retries-a-held-file-for-a-bounded-time",
		run(m) {
			const { io, renames, sleeps } = folderIo(["EBUSY", "EPERM", "EACCES"]);
			m.moveFolder("a", "b", io, "win32");
			strictEqual(renames.length, 4);
			deepStrictEqual(sleeps, [50, 100, 200]);
		},
	},
	{
		name: "windows-folder-move-gives-up-at-the-bound-and-on-other-errors",
		run(m) {
			const held = folderIo(Array(100).fill("EBUSY"));
			throws(() => m.moveFolder("a", "b", held.io, "win32"), { code: "EBUSY" });
			strictEqual(held.sleeps.reduce((sum, ms) => sum + ms, 0) <= m.MOVE_RETRY_MS, true);
			strictEqual(held.sleeps.reduce((sum, ms) => sum + ms, 0) > m.MOVE_RETRY_MS - 1000, true);
			const missing = folderIo(["ENOENT"]);
			throws(() => m.moveFolder("a", "b", missing.io, "win32"), { code: "ENOENT" });
			strictEqual(missing.renames.length, 1);
		},
	},
	{
		name: "mac-folder-move-never-retries",
		run(m) {
			const { io, renames } = folderIo(["EBUSY"]);
			throws(() => m.moveFolder("a", "b", io, "darwin"), { code: "EBUSY" });
			strictEqual(renames.length, 1);
		},
	},
	{
		name: "windows-candidate-starts-from-omo-js-and-refuses-an-escape",
		run(m) {
			scratch((root) => {
				const candidate = engineRoot(root);
				const script = join(candidate, "node_modules", "omo-ai", "bin", "omo.js");
				strictEqual(m.candidateExecutable(candidate, "win32"), script);
				rmSync(script);
				writeFileSync(join(root, "outside.js"), "");
				symlinkSync(join(root, "outside.js"), script);
				throws(() => m.candidateExecutable(candidate, "win32"), { message: "engine_candidate_executable_escape" });
			});
		},
	},
	{
		name: "mac-candidate-starts-from-the-bin-link",
		run(m) {
			scratch((root) => {
				const candidate = engineRoot(root);
				strictEqual(m.candidateExecutable(candidate, "darwin"), join(candidate, "node_modules", "omo-ai", "bin", "omo.js"));
				rmSync(join(candidate, "node_modules", ".bin", "omo"));
				throws(() => m.candidateExecutable(candidate, "darwin"), { code: "ENOENT" });
			});
		},
	},
	{
		name: "windows-smoke-env-sets-userprofile-once-and-drops-rpc-host-variables",
		run(m) {
			const env = m.smokeEnv("S", { Path: "p", userprofile: "old", home: "old", RPC_HOST_ID: "1" }, "win32");
			deepStrictEqual(Object.keys(env).filter((key) => key.toUpperCase() === "USERPROFILE" || key.toUpperCase() === "HOME"), ["HOME", "USERPROFILE"]);
			strictEqual(env.USERPROFILE, "S");
			strictEqual(env.HOME, "S");
			strictEqual(env.Path, "p");
			strictEqual("RPC_HOST_ID" in env, false);
		},
	},
	{
		name: "mac-smoke-env-is-the-caller-env-with-the-scratch-home",
		run(m) {
			deepStrictEqual(m.smokeEnv("S", { PATH: "p", HOME: "old", OMO_RPC_SOCKET_X: "1" }, "darwin"), {
				PATH: "p", HOME: "S", OMO_CODING_AGENT_DIR: join("S", "agent"), SENPI_CODING_AGENT_DIR: join("S", "agent"),
				OMO_MEMORY_HOME: join("S", "memory"), DO_NOT_TRACK: "1",
			});
		},
	},
	{
		name: "smoke-engine-ends-by-taskkill-on-windows-and-sigterm-on-a-mac",
		run(m) {
			deepStrictEqual(m.smokeStopCommand(42, "win32"), taskkillCommand(42));
			strictEqual(m.smokeStopCommand(42, "darwin"), null);
		},
	},
	{
		name: "windows-build-gets-a-senpi-cmd-when-new-and-when-reused",
		run(m) {
			const f = installFixture();
			try {
				strictEqual(m.buildPatched("1.0.0", f.omo, f.patches, "win32"), "1.0.0-zgw");
				strictEqual(readFileSync(join(f.candidate, SHIM), "utf8"), '@bun "%~dp0..\\@code-yeongyu\\senpi\\dist\\cli.js" %*\r\n');
				strictEqual(existsSync(join(f.stock, SHIM)), false);
				rmSync(join(f.candidate, SHIM));
				strictEqual(m.buildPatched("1.0.0", f.omo, f.patches, "win32"), "1.0.0-zgw");
				strictEqual(existsSync(join(f.candidate, SHIM)), true);
			} finally { f.clean(); }
		},
	},
	{
		name: "mac-build-gets-no-senpi-cmd",
		run(m) {
			const f = installFixture();
			try {
				m.buildPatched("1.0.0", f.omo, f.patches, "darwin");
				m.buildPatched("1.0.0", f.omo, f.patches, "darwin");
				deepStrictEqual(readdirSync(join(f.candidate, "node_modules", ".bin")), ["omo"]);
			} finally { f.clean(); }
		},
	},
	{
		name: "handoff-snapshot-name-takes-the-last-part-on-both-platforms",
		run(m) {
			strictEqual(m.snapshotName("C:\\z\\generations\\1.2.0-abc\\", "win32"), "1.2.0-abc");
			strictEqual(m.snapshotName("~/generations/1.2.0-abc/", "darwin"), "1.2.0-abc");
			strictEqual(m.snapshotName("a\\b", "darwin"), "a\\b");
			strictEqual(m.snapshotName(null, "win32"), null);
		},
	},
	{
		name: "windows-cleanup-never-offers-the-engine-the-junction-points-to",
		async run(m) {
			const roots = { omo: join("z", "omo"), update: join("z", "update") } as GcRoots;
			const deps = {
				now: () => 10,
				readlink: () => "C:\\z\\omo\\5.1-zgw",
				list: () => ["5.1-zgw", "5.0-zgw", "4.9-zgw"].map((name, index) => ({ name, type: "dir", mtimeMs: 3 - index })),
				readText: () => "5.0-zgw\n",
				commands: () => [],
			} as unknown as GcDeps;
			deepStrictEqual((await m.omoCandidates(roots, deps, "win32")).map((candidate) => candidate.target), [join("z", "omo", "4.9-zgw")]);
			const mac = { ...deps, readlink: () => "5.1-zgw" } as GcDeps;
			deepStrictEqual((await m.omoCandidates(roots, mac, "darwin")).map((candidate) => candidate.target), [join("z", "omo", "4.9-zgw")]);
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/engine-link.ts", anchor: "export function engineLinkName(" },
	{ file: "src/runtime/engine-link.ts", anchor: "export function readEngineLink(" },
	{ file: "src/runtime/engine-link.ts", anchor: "export function switchJunction(" },
	{ file: "src/runtime/engine-link.ts", anchor: "export function setEngineLink(" },
	{ file: "src/runtime/move-folder.ts", anchor: "export function moveFolder(" },
	{ file: "src/engine/install.ts", anchor: "export function smokeEnv(" },
	{ file: "src/engine/install.ts", anchor: "export function smokeStopCommand(" },
	{ file: "src/engine/install.ts", anchor: "return rel !== \"..\"", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "export function writeEngineShim(" },
	{ file: "src/engine/install.ts", anchor: "writeEngineShim(dest, platform);", lines: 1 },
	{ file: "src/engine/install.ts", anchor: "writeEngineShim(partial, platform);", lines: 1 },
	{ file: "src/update/handoff.ts", anchor: "export function snapshotName(" },
	{ file: "src/housekeeping/collectors/omo-version.ts", anchor: "const current = linkTarget(", lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	...await import(join(src, "runtime/engine-link.ts")),
	...await import(join(src, "engine/install.ts")),
	...await import(join(src, "runtime/move-folder.ts")),
	...await import(join(src, "update/handoff.ts")),
	...await import(join(src, "housekeeping/collectors/omo-version.ts")),
});
