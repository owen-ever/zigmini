import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as shape from "../../scripts/package-shape.ts";
import { HELP, packageVersion, runCli } from "../../src/cli/main.ts";
import { LAUNCHER_GUARDS, ROOT, SHAPE_GUARDS } from "./package-shape.guards.ts";

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as Record<string, unknown>;

test("package.json describes an installable public package", () => {
	expect(shape.findManifestViolations(pkg)).toEqual([]);
});

test("npm pack --dry-run of this repository has every required file and no forbidden one", () => {
	const info = shape.packDryRun(ROOT);
	expect(shape.findPackViolations(info)).toEqual([]);
});

test("a test file added to the files allow list makes the shape check fail", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-pack-"));
	try {
		mkdirSync(join(dir, "test"));
		writeFileSync(join(dir, "test/x.test.ts"), "export {};\n");
		writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "zigmini", version: "0.0.0", files: ["test/"] }));
		const info = shape.packDryRun(dir);
		expect(shape.findPackViolations(info)).toContain("forbidden: test/x.test.ts");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("packDryRun fails loudly when npm cannot pack the directory", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-pack-"));
	try {
		writeFileSync(join(dir, "package.json"), "{ not json");
		expect(() => shape.packDryRun(dir)).toThrow(/npm_pack_failed/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the shipped license files exist and name the right terms", () => {
	expect(readFileSync(join(ROOT, "LICENSE.md"), "utf8")).toContain("Sustainable Use License");
	const notices = readFileSync(join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
	for (const name of ["omo-ai", "senpi", "marked", "DOMPurify", "onnxruntime-web", "Silero VAD", "vad-web", "three"]) expect(notices).toContain(name);
});

test("the CLI answers --version with the package version and --help with the usage", () => {
	const version = packageVersion();
	expect(version).toBe(pkg.version as string);
	expect(runCli(["--version"], version)).toEqual({ code: 0, out: `${version}\n`, err: "" });
	expect(runCli(["-v"], version).out).toBe(`${version}\n`);
	expect(runCli(["--help"], version)).toEqual({ code: 0, out: HELP, err: "" });
	expect(runCli([], version).out).toBe(HELP);
});

test("the CLI refuses an unknown command with exit code 2 and no stdout", () => {
	const result = runCli(["bogus"], "1.0.0");
	expect(result.code).toBe(2);
	expect(result.out).toBe("");
	expect(result.err).toContain("bogus");
});

test("bin/zigmini --version prints the package.json version through Bun", () => {
	const run = Bun.spawnSync([join(ROOT, "bin/zigmini"), "--version"], { stdout: "pipe", stderr: "pipe" });
	expect(run.exitCode).toBe(0);
	expect(run.stdout.toString()).toBe(`${pkg.version as string}\n`);
});

test("bin/zigmini without Bun on PATH exits 127 with the install hint", () => {
	const run = Bun.spawnSync(["/bin/sh", join(ROOT, "bin/zigmini"), "--version"], { env: { PATH: "/usr/bin:/bin" }, stdout: "pipe", stderr: "pipe" });
	expect(run.exitCode).toBe(127);
	expect(run.stderr.toString()).toContain("https://bun.sh/install");
});

test("package.json has no install-time script and bin/zigmini is executable", () => {
	const scripts = Object.keys((pkg.scripts ?? {}) as object);
	for (const name of shape.FORBIDDEN_SCRIPTS) expect(scripts).not.toContain(name);
	expect(statSync(join(ROOT, "bin/zigmini")).mode & 0o111).toBe(0o111);
});

for (const guard of SHAPE_GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(shape));
for (const guard of LAUNCHER_GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run({ script: join(ROOT, "bin/zigmini") }));
