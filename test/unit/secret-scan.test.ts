import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as scan from "../../scripts/secret-scan.ts";
import { ALLOW, GITHUB_TOKEN, GUARDS, PRIVATE_EMAIL, ROOT, RULES } from "./secret-scan.guards.ts";

for (const guard of GUARDS) test(`secret-scan guard: ${guard.name}`, () => guard.run({ scan }));

const SCRIPT = join(ROOT, "scripts/secret-scan.ts");
const rules = scan.compileRules(RULES);
const allow = scan.validateAllow(ALLOW);
const random40 = "Qw7Zp2Lk9Xr4Tb6Nm1Vc8Hs3Jd5Fg0AyUe4Io2P";

const SAMPLES: Record<string, string> = {
	"private-key": `${"-----BEGIN "}OPENSSH PRIVATE KEY-----`,
	"github-token": GITHUB_TOKEN,
	"npm-token": `np${"m_"}${"Ab3dEf6hIj".repeat(3)}Kl9nOp`,
	"anthropic-key": `sk-${"ant-"}api03-${random40}`,
	"openai-key": `sk-${"proj-"}${random40}`,
	"notion-token": `nt${"n_"}${random40}x`,
	"slack-token": `xo${"xb-"}1234567890-abcdefghij`,
	"slack-webhook": `https://hooks.${"slack"}.com/services/T0000/B0000/${random40}`,
	"aws-access-key": `AK${"IA"}ABCDEFGHIJKLMNOP`,
	"jwt": `ey${"J"}hbGciOiJIUzI1NiJ9.ey${"J"}zdWIiOiIxMjM0NTY3ODkwIn0.${random40}`,
	"high-entropy-assignment": `api_key = "${random40}"`,
	"email": PRIVATE_EMAIL,
	"ipv4": `100.64.${"12"}.34`,
	"user-home-path": `/Users/${"alice"}/project`,
	"ssh-public-key": `ssh-${"ed25519"} ${"AAAAC3Nza".repeat(5)}`,
	"ipv6-internal": ["fd12", "3456", "", "7"].join(":"),
	"internal-host": ["owner-fixture", "lan"].join("."),
	"internal-url": `http://${"owner-fixture"}:9123/path`,
	"adb-device": ["adb-fixtureSerial-random", "_adb-tls-connect", "_tcp"].join("."),
	"device-serial": `serial = "${"fixtureSerial42"}"`,
	"tailscale-key": `ts${"key-auth-"}${random40}`,
	"gcp-api-key": `AI${"za"}${"A1b2C".repeat(7)}`,
	"credential-assignment": `password=${"fixture-password-42"}`,
	"authorization": `Authorization: ${"Bearer"} fixture-session42`,
	"cookie-header": `Cookie: ${"sid"}=fixtureSession42`,
	"phone-number": ["010", "9876", "5432"].join("-"),
};

test("every rule has one sample and each sample is found by exactly its own rule", () => {
	expect(Object.keys(SAMPLES).sort()).toEqual(RULES.map((rule) => rule.id).sort());
	for (const [id, sample] of Object.entries(SAMPLES)) {
		const hits = scan.scanLine(`x ${sample} y`, rules, allow).map((hit) => hit.rule);
		expect([id, hits]).toEqual([id, [id]]);
	}
});

test("a file path assigned to a token-like name is not a high-entropy secret", () => {
	expect(scan.scanLine(`const tokenFile = "/opt/zgw/secrets/omo-token-a1b2c3d4-e5f6-7890.txt";`, rules, allow)).toEqual([]);
	expect(scan.scanLine(`authPath: "/srv/zgw/agent/auth-${random40}.json"`, rules, allow)).toEqual([]);
});

test("an anthropic key is not also reported as an openai key", () => {
	expect(scan.scanLine(SAMPLES["anthropic-key"]!, rules, allow).map((hit) => hit.rule)).toEqual(["anthropic-key"]);
});

test("rules and allow files reject invalid entries without echoing values", () => {
	expect(() => scan.compileRules([{ id: "bad", severity: "secret", pattern: "(" }])).toThrow("secret_scan_rule_invalid:bad");
	expect(() => scan.compileRules([{ id: "bad", severity: "loud" as "secret", pattern: "x" }])).toThrow("secret_scan_rule_invalid:bad");
	expect(() => scan.validateAllow([{ value: GITHUB_TOKEN, reason: "" }])).toThrow("secret_scan_allow_invalid:0");
});

function tempDir(): string {
	return mkdtempSync(join(tmpdir(), "zgw-secret-scan-test-"));
}

function cli(args: string[], cwd: string, env: Record<string, string> = {}) {
	const run = Bun.spawnSync(["bun", SCRIPT, ...args], { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, ...env } });
	return { code: run.exitCode, out: run.stdout.toString(), err: run.stderr.toString() };
}

function git(cwd: string, ...args: string[]): void {
	const run = Bun.spawnSync(["git", "-c", "commit.gpgsign=false", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	if (run.exitCode !== 0) throw new Error(run.stderr.toString());
}

function repoWith(files: Record<string, string>, message: string): string {
	const dir = tempDir();
	git(dir, "init", "-q");
	git(dir, "config", "user.name", "Test");
	git(dir, "config", "user.email", `test${"@"}example.com`);
	for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
	git(dir, "add", "-A");
	git(dir, "commit", "-q", "-m", message);
	return dir;
}

test("history: a credential in a diff fails with a redacted report and the raw value never appears", () => {
	const dir = repoWith({ "config.txt": `token: ${GITHUB_TOKEN}\n`, "notes.txt": `mail ${PRIVATE_EMAIL}\n` }, "add config");
	try {
		const run = cli(["--history"], dir);
		expect(run.code).toBe(1);
		const report = JSON.parse(run.out) as ReturnType<typeof scan.runScan>;
		expect(report.findings.map((f) => [f.rule, f.severity, f.file, f.line, f.redacted])).toEqual([
			["github-token", "secret", "config.txt", 1, scan.redact(GITHUB_TOKEN)],
			["email", "personal", "notes.txt", 1, scan.redact(PRIVATE_EMAIL)],
		]);
		expect(report.counts).toMatchObject({ total: 2, failing: 1, secret: 1, personal: 1 });
		expect(run.out + run.err).not.toContain(GITHUB_TOKEN);
		expect(run.out + run.err).not.toContain(PRIVATE_EMAIL);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("history: personal values alone are reported with exit 0, and the author email is not scanned", () => {
	const dir = repoWith({ "notes.txt": `ip 100.64.${"12"}.34\n` }, "notes");
	try {
		git(dir, "commit", "-q", "--allow-empty", "-m", "second", `--author=Alice <${PRIVATE_EMAIL}>`);
		const run = cli(["--history"], dir);
		expect(run.code).toBe(0);
		const report = JSON.parse(run.out) as ReturnType<typeof scan.runScan>;
		expect(report.inputs).toEqual({ history: { commits: 2 } });
		expect(report.findings.map((f) => f.rule)).toEqual(["ipv4"]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("history: a credential in a commit message fails", () => {
	const dir = repoWith({ "a.txt": "plain\n" }, `oops ${GITHUB_TOKEN}`);
	try {
		const run = cli(["--history"], dir);
		expect(run.code).toBe(1);
		expect((JSON.parse(run.out) as ReturnType<typeof scan.runScan>).findings.map((f) => [f.field, f.rule])).toEqual([["message", "github-token"]]);
		expect(run.out).not.toContain(GITHUB_TOKEN);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("pack: npm json list and bun dry-run output fail on personal values; binaries are skipped", () => {
	const dir = tempDir();
	try {
		mkdirSync(join(dir, "src"));
		writeFileSync(join(dir, "src/a.ts"), `const host = "100.64.${"12"}.34";\n`);
		writeFileSync(join(dir, "src/clean.ts"), "export const x = 1;\n");
		writeFileSync(join(dir, "blob.bin"), new Uint8Array([1, 0, 2]));
		writeFileSync(join(dir, "npm.json"), JSON.stringify([{ files: [{ path: "src/a.ts" }, { path: "src/clean.ts" }, { path: "blob.bin" }] }]));
		writeFileSync(join(dir, "bun.txt"), "bun pack v1.4.2\n\npacked 1KB src/clean.ts\npacked 1KB src/a.ts\n");
		const npm = cli(["--pack", "npm.json"], dir);
		expect(npm.code).toBe(1);
		const report = JSON.parse(npm.out) as ReturnType<typeof scan.runScan>;
		expect(report.findings.map((f) => [f.source, f.rule, f.file, f.line])).toEqual([["pack", "ipv4", "src/a.ts", 1]]);
		expect(report.skipped).toEqual(["pack:blob.bin"]);
		expect(cli(["--pack", "bun.txt"], dir).code).toBe(1);
		writeFileSync(join(dir, "clean.txt"), "src/clean.ts\n");
		expect(cli(["--pack", "clean.txt"], dir).code).toBe(0);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("pack: a tarball is extracted, scanned under package/ and the temp copy is removed", () => {
	const dir = tempDir();
	try {
		mkdirSync(join(dir, "package/src"), { recursive: true });
		writeFileSync(join(dir, "package/src/key.ts"), `export const k = "${GITHUB_TOKEN}";\n`);
		Bun.spawnSync(["tar", "-czf", join(dir, "pkg.tgz"), "-C", dir, "package"]);
		mkdirSync(join(dir, "tmp"));
		const ok = cli(["--pack", "pkg.tgz"], dir, { TMPDIR: join(dir, "tmp") });
		expect(ok.code).toBe(1);
		expect((JSON.parse(ok.out) as ReturnType<typeof scan.runScan>).findings.map((f) => [f.rule, f.file])).toEqual([["github-token", "src/key.ts"]]);
		expect([...new Bun.Glob("*").scanSync({ cwd: join(dir, "tmp"), onlyFiles: false })]).toEqual([]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("pack: shared byte scanning retains binary secrets with secret severity", () => {
	const dir = tempDir();
	try {
		writeFileSync(join(dir, "blob.bin"), Buffer.concat([Buffer.from([0]), Buffer.from(GITHUB_TOKEN)]));
		writeFileSync(join(dir, "pack.txt"), "blob.bin\n");
		const report = scan.runScan(scan.parseArgs(["--pack", "pack.txt"], dir), () => null);
		expect(report.findings.map((hit) => [hit.rule, hit.severity, hit.file])).toEqual([["github-token", "secret", "blob.bin"]]);
		expect(report.counts).toMatchObject({ total: 1, failing: 1, secret: 1, personal: 0 });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("input errors exit 2: no input, unknown flag, missing pack entry, missing apk sources", () => {
	const dir = tempDir();
	try {
		writeFileSync(join(dir, "list.txt"), "nope.ts\n");
		expect(cli([], dir)).toMatchObject({ code: 2, err: expect.stringContaining("secret_scan_usage") });
		expect(cli(["--bogus"], dir)).toMatchObject({ code: 2, err: expect.stringContaining("unknown argument --bogus") });
		expect(cli(["--pack"], dir)).toMatchObject({ code: 2, err: expect.stringContaining("--pack needs a value") });
		expect(cli(["--pack", "list.txt"], dir)).toMatchObject({ code: 2, err: expect.stringContaining("secret_scan_pack_missing:nope.ts") });
		expect(cli(["--apk-sources"], dir)).toMatchObject({ code: 2, err: expect.stringContaining("secret_scan_apk_sources_missing:android/app/src/main") });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("apk sources: both Android main trees are scanned and --out writes the report", () => {
	const dir = tempDir();
	try {
		for (const sub of scan.APK_SOURCE_DIRS) mkdirSync(join(dir, sub), { recursive: true });
		writeFileSync(join(dir, "android/app/src/main/A.kt"), `val s = "http://100.64.${"12"}.34:8701"\nval c = this@Main.context\n`);
		writeFileSync(join(dir, "android/core/src/main/B.kt"), "val ok = \"10.0.2.2\"\n");
		const run = cli(["--apk-sources", "--out", "report.json"], dir);
		expect(run.code).toBe(1);
		expect(run.out).toContain("total=1 failing=1");
		const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8")) as ReturnType<typeof scan.runScan>;
		expect(report.inputs).toEqual({ apkSources: { files: 2 } });
		expect(report.findings.map((f) => [f.source, f.rule, f.file, f.line])).toEqual([["apk-sources", "ipv4", "android/app/src/main/A.kt", 1]]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("gitleaks: missing binary is recorded as not_installed; a present one is parsed without its secret fields", () => {
	expect(scan.runGitleaks("history", ["detect"], () => null)).toEqual({ target: "history", status: "not_installed" });
	const dir = tempDir();
	try {
		const fake = join(dir, "gitleaks");
		writeFileSync(fake, `#!/bin/sh\nwhile [ "$1" != "--report-path" ]; do shift; done\nprintf '[{"RuleID":"github-pat","File":"a.txt","StartLine":3,"Commit":"abc","Secret":"REDACTED","Match":"x"}]' > "$2"\nexit 1\n`);
		chmodSync(fake, 0o755);
		expect(scan.runGitleaks("history", ["detect"], () => fake)).toEqual({ target: "history", status: "ran", exitCode: 1,
			findings: [{ rule: "github-pat", file: "a.txt", line: 3, commit: "abc" }] });
		writeFileSync(fake, "#!/bin/sh\nexit 3\n");
		expect(scan.runGitleaks("history", ["detect"], () => fake)).toEqual({ target: "history", status: "failed", exitCode: 3 });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
