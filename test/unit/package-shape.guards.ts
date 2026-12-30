import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the package shape (scripts/package-shape.ts) and the launcher (bin/zigmini). They take the code
// under test as a parameter so the mutation run can execute them against a mutated copy. The launcher guards use fake
// `uname` and `bun` programs on PATH, in temp directories only.

export const ROOT = join(import.meta.dir, "..", "..");
export const SHAPE_FILE = "scripts/package-shape.ts";
export const BIN_FILE = "bin/zigmini";
export type Shape = typeof import("../../scripts/package-shape.ts");

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: SHAPE_FILE, anchor: "export const MAX_PACKED_BYTES", lines: 1 },
	...["export function parsePack", "function forbidden", "export function findPackViolations", "export function findManifestViolations"]
		.map((anchor) => ({ file: SHAPE_FILE, anchor })),
];

const MAX = 60 * 1024 * 1024;
const REQUIRED = ["bin/zigmini", "src/main.ts", "src/cli/main.ts", "web/index.html", "host/omo-bridge/bridge.ts", "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md", "web/theme.css", "web/icons.css", "web/logo.css", "web/setup-steps.css", "web/logo.js", "web/logo-bi.js", "web/zig.js",
	"web/zigmini-tab.svg", "host/omo-check/patches/LICENSE.md", "docs/manual.md", "docs/manual.ko.md",
	"assets/agent/gateway-rules.md", "assets/agent/gateway-request-rules.md",
	"assets/agent/introduction.md", "assets/agent/introduction.ko.md", "src/security/repo-scan.ts",
	"web/vendor/pretendard-1.3.9/pretendardvariable.css", "web/vendor/pretendard-1.3.9/woff2/PretendardVariable.woff2", "web/vendor/pretendard-1.3.9/LICENSE.txt"];
const GOOD_PKG: Record<string, unknown> = {
	name: "zigmini", bin: { zigmini: "bin/zigmini" }, files: ["bin/", "src/"], license: "Apache-2.0",
	os: ["darwin", "win32"], cpu: ["arm64", "x64"], engines: { bun: ">=1.4.0" }, scripts: { test: "bun test" },
};

export const SHAPE_GUARDS: readonly Guard<Shape>[] = [
	{
		name: "a complete small package has no violations and the limits are the plan's",
		run: (shape) => {
			strictEqual(shape.MAX_PACKED_BYTES, MAX);
			deepStrictEqual([...shape.REQUIRED_FILES], REQUIRED);
			deepStrictEqual(shape.findPackViolations({ files: [...REQUIRED, "web/vendor/ort-wasm-simd-threaded.wasm", "src/contest.ts"], size: MAX }), []);
		},
	},
	{
		name: "each missing required file is reported by name",
		run: (shape) => {
			for (const file of REQUIRED) {
				deepStrictEqual(shape.findPackViolations({ files: REQUIRED.filter((f) => f !== file), size: 1 }), [`missing: ${file}`]);
			}
		},
	},
	{
		name: "forbidden paths are reported and near-miss names are not",
		run: (shape) => {
			const bad = ["android/app/x.kt", ".omo/plans/p.md", "test/unit/a.test.ts", "docs/a.md", "docs/manual.md.bak", "docs/patch-notes-next.md", ".github/workflows/ci.yml", ".githooks/pre-push",
				"secrets/token", "host/secrets/x", "a/secrets", "a/b/secrets/c/d.txt", "data/gateway.sqlite", "deep/dir/gateway.sqlite", "Dockerfile", "compose.yaml", ".dockerignore", "host/omo-bridge/bridge.test.ts", "src/a.test.mts", "sub/Dockerfile"];
			for (const path of bad) deepStrictEqual(shape.findPackViolations({ files: [...REQUIRED, path], size: 1 }), [`forbidden: ${path}`]);
			const fine = ["tests-helper.md", "src/contest.ts", "src/Dockerfile.md", "web/docs.html", "src/sqlite.ts", "src/atest.ts", "src/secretsmanager.ts", "my-secrets.md"];
			deepStrictEqual(shape.findPackViolations({ files: [...REQUIRED, ...fine], size: 1 }), []);
		},
	},
	{
		name: "the size limit is inclusive and one byte over is reported",
		run: (shape) => {
			deepStrictEqual(shape.findPackViolations({ files: REQUIRED, size: MAX }), []);
			deepStrictEqual(shape.findPackViolations({ files: REQUIRED, size: MAX + 1 }), [`too_large: ${MAX + 1} > ${MAX}`]);
		},
	},
	{
		name: "manifest fields that decide installability are checked one by one",
		run: (shape) => {
			deepStrictEqual(shape.findManifestViolations(GOOD_PKG), []);
			const broken: [Record<string, unknown>, string][] = [
				[{ name: "other" }, "name must be zigmini"],
				[{ private: true }, "private must not be true"],
				[{ bin: {} }, "bin.zigmini must be bin/zigmini"],
				[{ bin: undefined }, "bin.zigmini must be bin/zigmini"],
				[{ license: "MIT" }, "license must be Apache-2.0"],
				[{ os: ["darwin", "linux"] }, "os must be [darwin, win32]"],
				[{ os: ["darwin"] }, "os must be [darwin, win32]"],
				[{ cpu: ["x64"] }, "cpu must be [arm64, x64]"],
				[{ engines: { bun: ">=1.0.0" } }, "engines.bun must be >=1.4.0"],
				[{ engines: undefined }, "engines.bun must be >=1.4.0"],
				[{ files: [] }, "files allow list is required"],
				[{ files: undefined }, "files allow list is required"],
			];
			for (const [change, message] of broken) deepStrictEqual(shape.findManifestViolations({ ...GOOD_PKG, ...change }), [message]);
			deepStrictEqual(shape.findManifestViolations({ ...GOOD_PKG, scripts: undefined }), []);
		},
	},
	{
		name: "the license must be exactly the SPDX id Apache-2.0, so npm and GitHub show an OSI license",
		run: (shape) => {
			for (const license of ["apache-2.0", "Apache 2.0", "Apache-2.0 OR MIT", "(Apache-2.0)", " Apache-2.0", "SEE LICENSE IN LICENSE.md", "", undefined]) {
				deepStrictEqual(shape.findManifestViolations({ ...GOOD_PKG, license }), ["license must be Apache-2.0"], String(license));
			}
			deepStrictEqual(shape.findManifestViolations({ ...GOOD_PKG, license: "Apache-2.0" }), []);
		},
	},
	{
		name: "install-time scripts are rejected",
		run: (shape) => {
			for (const name of ["preinstall", "install", "postinstall", "prepare", "prepublish", "prepublishOnly"]) {
				deepStrictEqual(shape.findManifestViolations({ ...GOOD_PKG, scripts: { [name]: "x" } }), [`install-time script not allowed: ${name}`]);
			}
		},
	},
	{
		name: "npm pack output is parsed and anything else is refused",
		run: (shape) => {
			deepStrictEqual(shape.parsePack(JSON.stringify([{ files: [{ path: "a" }, { path: "b/c" }], size: 7 }])), { files: ["a", "b/c"], size: 7 });
			for (const text of ["[]", "{}", JSON.stringify([{ files: [] }]), JSON.stringify([{ size: 1 }]), JSON.stringify([{ files: "x", size: 1 }])]) {
				throws(() => shape.parsePack(text), /pack_output_unrecognized/);
			}
			throws(() => shape.parsePack("not json"));
		},
	},
];

export interface Launcher { readonly script: string }

function fakeProgram(dir: string, name: string, body: string): void {
	writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
	chmodSync(join(dir, name), 0o755);
}

interface Sandbox { readonly dir: string; readonly pkg: string; readonly fakes: string; readonly script: string }

function sandbox(launcher: Launcher): Sandbox {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-bin-")));
	const pkg = join(dir, "pkg");
	mkdirSync(join(pkg, "bin"), { recursive: true });
	const script = join(pkg, "bin/zigmini");
	copyFileSync(launcher.script, script);
	chmodSync(script, 0o755);
	const fakes = join(dir, "fakes");
	mkdirSync(fakes);
	return { dir, pkg, fakes, script };
}

function launch(box: Sandbox, uname: { s: string; m: string }, withBun: boolean, args: string[], via = box.script) {
	fakeProgram(box.fakes, "uname", `case "$1" in -s) echo ${uname.s} ;; -m) echo ${uname.m} ;; esac`);
	if (withBun) fakeProgram(box.fakes, "bun", 'echo "BUN $*"');
	const run = Bun.spawnSync(["/bin/sh", via, ...args], { env: { PATH: `${box.fakes}:/usr/bin:/bin` }, stdout: "pipe", stderr: "pipe", timeout: 10_000 });
	return { code: run.exitCode, out: run.stdout.toString(), err: run.stderr.toString() };
}

const MAC = { s: "Darwin", m: "arm64" };

export const LAUNCHER_GUARDS: readonly Guard<Launcher>[] = [
	{
		name: "a missing Bun stops with 127 and the install hint",
		run: (launcher) => {
			const box = sandbox(launcher);
			try {
				const run = launch(box, MAC, false, ["--version"]);
				strictEqual(run.code, 127);
				ok(run.err.includes("https://bun.sh/install"), run.err);
				strictEqual(run.out, "");
			} finally { rmSync(box.dir, { recursive: true, force: true }); }
		},
	},
	{
		name: "an unsupported platform stops with 2 before Bun is looked for",
		run: (launcher) => {
			const box = sandbox(launcher);
			try {
				for (const uname of [{ s: "Linux", m: "arm64" }, { s: "Darwin", m: "x86_64" }, { s: "Linux", m: "x86_64" }]) {
					for (const withBun of [true, false]) {
						const run = launch(box, uname, withBun, ["--version"]);
						strictEqual(run.code, 2, `${uname.s} ${uname.m} bun=${withBun}`);
						ok(run.err.includes(`${uname.s} ${uname.m}`), run.err);
						strictEqual(run.out, "");
					}
				}
			} finally { rmSync(box.dir, { recursive: true, force: true }); }
		},
	},
	{
		name: "the launcher runs src/cli/main.ts of its own package with the arguments, also through symlinks",
		run: (launcher) => {
			const box = sandbox(launcher);
			try {
				const expected = `BUN ${box.pkg}/src/cli/main.ts a b\n`;
				const direct = launch(box, MAC, true, ["a", "b"]);
				strictEqual(direct.code, 0, direct.err);
				strictEqual(direct.out, expected);
				mkdirSync(join(box.dir, "links"));
				symlinkSync("../pkg/bin/zigmini", join(box.dir, "links/relative"));
				symlinkSync(box.script, join(box.dir, "links/absolute"));
				symlinkSync("relative", join(box.dir, "links/chained"));
				for (const name of ["relative", "absolute", "chained"]) {
					const run = launch(box, MAC, true, ["a", "b"], join(box.dir, "links", name));
					strictEqual(run.out, expected, name);
				}
			} finally { rmSync(box.dir, { recursive: true, force: true }); }
		},
	},
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Shape> => await import(join(root, SHAPE_FILE)) as Shape;
