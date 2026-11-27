import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as consent from "../../src/consent/consent.ts";
import * as setup from "../../src/cli/setup.ts";
import * as kind from "../../src/runtime/install-kind.ts";
import { GUARDS } from "./consent.guards.ts";
import { MAC_PRELOAD, macToolsDir } from "./mac-platform.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

const modules = { consent, setup, kind };
const ROOT = join(import.meta.dir, "../..");
// Every notice version pins the sha256 of its text. Changing the text needs a new version and a new line here.
const NOTICE_HISTORY: Readonly<Record<number, string>> = {
	1: "8150f4d9f79e4c51e3fd0ee2dbf9e4d8c22c99e78b899bee3b65aba6e9872503",
};

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

test("the shipped notice text matches the sha256 pinned for its version", () => {
	const notice = consent.loadNotice();
	expect(consent.noticeSha256(notice.text)).toBe(NOTICE_HISTORY[notice.version]!);
	expect(Math.max(...Object.keys(NOTICE_HISTORY).map(Number))).toBe(notice.version);
});

test("package.json carries the same notice for the registry document", () => {
	const notice = consent.loadNotice();
	const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { zigmini?: { permissionNotice?: unknown }; scripts?: Record<string, string> };
	expect(pkg.zigmini?.permissionNotice).toEqual({ version: notice.version, sha256: consent.noticeSha256(notice.text), text: notice.text });
	expect(Object.keys(pkg.scripts ?? {}).filter((name) => /^(pre|post)install$/.test(name))).toEqual([]);
});

const macTools = macToolsDir();
const roots: string[] = [macTools];
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });

// The child sees this checkout as Bun's global folder, so installKind() answers "npm" exactly as for `bun add -g`.
function npmEnv(extra: Record<string, string> = {}) {
	const root = mkdtempSync(join(tmpdir(), "zgw-consent-cli-"));
	roots.push(root);
	const home = join(root, "home");
	const user = join(root, "user");
	const env: Record<string, string> = {
		PATH: process.env.PATH ?? "/usr/bin:/bin",
		HOME: user,
		ZIGMINI_HOME: home,
		BUN_INSTALL_GLOBAL_DIR: ROOT,
		ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-38.unit",
		ZGW_PORT: "18760",
		ZGW_OMO_PORT: "18762",
		ZGW_STT_PORT: "18763",
		ZGW_TTS_PORT: "18764",
		ZGW_HEAVY_SLOTS: "off",
		...testTrashEnv(join(root, "test-trash")),
		...extra,
	};
	return { root, home, user, env };
}

function run(args: readonly string[], env: Record<string, string>, stdin = "") {
	const out = Bun.spawnSync([process.execPath, ...args], { env, stdin: new TextEncoder().encode(stdin), stdout: "pipe", stderr: "pipe", timeout: 30_000 });
	return { code: out.exitCode, stdout: out.stdout.toString(), stderr: out.stderr.toString() };
}

// The real CLI runs on the controlled Apple Silicon platform (mac-platform.ts) on macOS and on the Linux CI runner.
function cli(args: readonly string[], env: Record<string, string>, stdin = "") {
	return run(["--preload", MAC_PRELOAD, join(ROOT, "src/cli/main.ts"), ...args], { ...env, PATH: `${macTools}:${env.PATH}` }, stdin);
}

const gate = () => consent.gateMessage(consent.loadNotice().version);

test("an npm gateway without consent logs the refusal, opens no port and exits 0 before touching the home", () => {
	const box = npmEnv();
	const out = run([join(ROOT, "src/main.ts")], box.env);
	expect(out.code).toBe(0);
	expect(out.stderr).toContain(gate());
	expect(out.stdout).not.toContain("listening");
	expect(existsSync(box.home)).toBe(false);
});

test("an npm gateway with a record for an older notice version is refused too", () => {
	const box = npmEnv();
	consent.writeConsent(box.home, { ...consent.newRecord(consent.loadNotice(), "0.0.0", new Date(0)), noticeVersion: 0 });
	const out = run([join(ROOT, "src/main.ts")], box.env);
	expect(out.code).toBe(0);
	expect(out.stderr).toContain(gate());
	expect(readdirSync(box.home)).toEqual(["consent.json"]);
});

test("an npm bridge without consent exits 0 before creating its folders, pid file or token", () => {
	const box = npmEnv();
	const out = run([join(ROOT, "host/omo-bridge/bridge.ts")], box.env);
	expect(out.code).toBe(0);
	expect(out.stderr).toContain(gate());
	expect(existsSync(box.home)).toBe(false);
});

test("zigmini start and restart refuse without consent with the gate message and exit 0, writing no plist", () => {
	const box = npmEnv();
	for (const command of ["start", "restart"]) {
		const out = cli([command], box.env);
		expect(out.code).toBe(0);
		expect(out.stdout).not.toContain("준비됨");
		expect(out.stderr).toContain(gate());
		expect(existsSync(join(box.user, "Library", "LaunchAgents"))).toBe(false);
	}
});

test("npm setup through the real CLI declines Enter with exit 3 and creates no home", () => {
	const box = npmEnv();
	const out = cli(["setup", "--lang", "ko", "--non-interactive", "--accept-license", "--access", "lan"], box.env, "\n");
	expect(out.code).toBe(3);
	expect(out.stdout).toContain(consent.loadNotice().text);
	expect(out.stderr).toContain(consent.DECLINED_MESSAGE);
	expect(existsSync(box.home)).toBe(false);
	expect(existsSync(join(box.user, "Library", "LaunchAgents"))).toBe(false);
});

test("zigmini consent through the real CLI records 동의 with 0600, status shows it, and a decline removes it", () => {
	const box = npmEnv();
	const yes = cli(["consent"], box.env, "동의\n");
	expect(yes.code).toBe(0);
	expect(readdirSync(box.home)).toEqual(["consent.json"]);
	expect(statSync(join(box.home, "consent.json")).mode & 0o777).toBe(0o600);
	const record = consent.readConsent(box.home)!;
	expect(record.noticeVersion).toBe(consent.loadNotice().version);
	expect(consent.startRefusal(box.home, "npm", () => consent.loadNotice())).toBeNull();
	const status = cli(["status"], box.env);
	expect(status.stdout).toContain(`권한 동의: 동의함(안내문 버전 ${record.noticeVersion}, ${record.acceptedAt})`);
	const no = cli(["consent"], box.env, "\n");
	expect(no.code).toBe(3);
	expect(existsSync(join(box.home, "consent.json"))).toBe(false);
	expect(cli(["consent", "--yes"], box.env).code).toBe(2);
});

test("setup through a symlinked Bun global folder is still an npm install and asks for consent", () => {
	const box = npmEnv();
	const link = join(box.root, "bun-link");
	symlinkSync(ROOT, link);
	const out = cli(["setup", "--lang", "ko", "--non-interactive", "--accept-license"], { ...box.env, BUN_INSTALL_GLOBAL_DIR: link }, "\n");
	expect(out.code).toBe(3);
	expect(out.stdout).toContain(consent.CONSENT_QUESTION);
	expect(existsSync(box.home)).toBe(false);
});

test("a checkout is not gated: zigmini consent refuses with exit 2 and writes nothing", () => {
	const box = npmEnv();
	const env = { ...box.env };
	delete env.BUN_INSTALL_GLOBAL_DIR;
	const out = cli(["consent"], env, "동의\n");
	expect(out.code).toBe(2);
	expect(existsSync(box.home)).toBe(false);
	expect(consent.startRefusal(box.home, "checkout", () => { throw new Error("never"); })).toBeNull();
});

test("no consent-skipping option exists: --non-interactive --accept-license still reads the answer", () => {
	const box = npmEnv();
	const out = cli(["setup", "--non-interactive", "--accept-license"], box.env, "");
	expect(out.code).toBe(3);
	expect(setup.parseSetupArgs(["--accept-consent"])).toBeTypeOf("string");
	expect(setup.parseSetupArgs(["--yes"])).toBeTypeOf("string");
});
