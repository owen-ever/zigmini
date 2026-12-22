import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

test("the packed file list ships the slot engine of src/ and not the repository copy in host/", () => {
	const files = shape.packDryRun(ROOT).files;
	expect(files).toContain("src/heavy-slot.ts");
	expect(files).not.toContain("host/heavy-slot.ts");
});

test("every file that `zigmini heavy` imports, directly or not, stays in src/ and is in the packed file list", () => {
	const packed = new Set(shape.packDryRun(ROOT).files);
	const seen = new Set<string>();
	const todo = ["src/cli/heavy.ts"];
	while (todo.length > 0) {
		const file = todo.pop() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		expect(packed.has(file), `${file} is packed`).toBe(true);
		for (const match of readFileSync(join(ROOT, file), "utf8").matchAll(/(?:from|import\()\s*"(\.[^"]+)"/g)) {
			const target = join(dirname(file), match[1] as string);
			expect(target.startsWith("src/"), `${file} imports ${match[1]}`).toBe(true);
			todo.push(target);
		}
	}
	expect(seen.has("src/heavy-slot.ts")).toBe(true);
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
	// LICENSE is the unchanged text of https://www.apache.org/licenses/LICENSE-2.0.txt, so GitHub detects Apache-2.0.
	expect(new Bun.CryptoHasher("sha256").update(readFileSync(join(ROOT, "LICENSE"))).digest("hex"))
		.toBe("cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30");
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

// bin/zigmini stops with 2 on anything but an Apple Silicon Mac before it looks for Bun, so these two tests put a fake
// `uname` that reports Darwin arm64 first on PATH; they then check the same behavior on macOS and on the Linux CI runner.
function withMacUname<T>(run: (fakes: string) => T): T {
	const fakes = mkdtempSync(join(tmpdir(), "zgw-uname-"));
	try {
		writeFileSync(join(fakes, "uname"), '#!/bin/sh\ncase "$1" in -s) echo Darwin ;; -m) echo arm64 ;; esac\n');
		chmodSync(join(fakes, "uname"), 0o755);
		return run(fakes);
	} finally {
		rmSync(fakes, { recursive: true, force: true });
	}
}

test("bin/zigmini --version prints the package.json version through Bun", () => {
	const run = withMacUname((fakes) => Bun.spawnSync([join(ROOT, "bin/zigmini"), "--version"],
		{ env: { ...process.env, PATH: `${fakes}:${dirname(process.execPath)}:/usr/bin:/bin` }, stdout: "pipe", stderr: "pipe" }));
	expect(run.exitCode).toBe(0);
	expect(run.stdout.toString()).toBe(`${pkg.version as string}\n`);
});

test("bin/zigmini without Bun on PATH exits 127 with the install hint", () => {
	const run = withMacUname((fakes) => Bun.spawnSync(["/bin/sh", join(ROOT, "bin/zigmini"), "--version"],
		{ env: { PATH: `${fakes}:/usr/bin:/bin` }, stdout: "pipe", stderr: "pipe" }));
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
