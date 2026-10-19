import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as consent from "../../src/consent/consent.ts";
import * as hint from "../../src/cli/setup-hint.ts";
import { HELP } from "../../src/cli/main.ts";
import { GUARDS } from "./setup-hint.guards.ts";
import { MAC_PRELOAD, macToolsDir } from "./mac-platform.ts";

const modules = { hint, consent };
const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(modules));

test("the help names zigmini setup as the first step on its first lines", () => {
	expect(HELP.split("\n").slice(0, 3).join("\n")).toContain("`zigmini setup`");
});

const macTools = macToolsDir();
const roots: string[] = [macTools];
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });

// The child sees this checkout as Bun's global folder, so installKind() answers "npm" exactly as for `bun add -g`.
function npmEnv() {
	const root = mkdtempSync(join(tmpdir(), "zgw-setup-hint-cli-"));
	roots.push(root);
	const home = join(root, "home");
	const env: Record<string, string> = {
		PATH: `${macTools}:${process.env.PATH ?? "/usr/bin:/bin"}`,
		HOME: join(root, "user"),
		ZIGMINI_HOME: home,
		BUN_INSTALL_GLOBAL_DIR: ROOT,
		ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-setup-hint.unit",
		ZGW_PORT: "18770",
		ZGW_OMO_PORT: "18772",
		ZGW_STT_PORT: "18773",
		ZGW_TTS_PORT: "18774",
		ZGW_HEAVY_SLOTS: "off",
	};
	return { home, env };
}

function cli(args: readonly string[], env: Record<string, string>) {
	const out = Bun.spawnSync([process.execPath, "--preload", MAC_PRELOAD, join(ROOT, "src/cli/main.ts"), ...args],
		{ env, stdin: new Uint8Array(), stdout: "pipe", stderr: "pipe", timeout: 30_000 });
	return { code: out.exitCode, stdout: out.stdout.toString(), stderr: out.stderr.toString() };
}

test("before setup the real CLI shows the hint first for no command, status and start, and creates no home", () => {
	const { home, env } = npmEnv();
	const bare = cli([], env);
	expect(bare.code).toBe(0);
	expect(bare.stderr.startsWith(hint.SETUP_HINT)).toBe(true);
	expect(bare.stdout).toBe(HELP);
	for (const command of ["status", "start"]) {
		const run = cli([command], env);
		expect(run.stderr.startsWith(hint.SETUP_HINT)).toBe(true);
	}
	expect(existsSync(home)).toBe(false);
});

test("before setup --version and --help print no hint", () => {
	const { env } = npmEnv();
	for (const args of [["--version"], ["--help"], ["-v"], ["-h"]]) {
		const run = cli(args, env);
		expect(run.code).toBe(0);
		expect(run.stderr).toBe("");
	}
});

test("after setup the real CLI prints no hint", () => {
	const { home, env } = npmEnv();
	const notice = consent.loadNotice();
	consent.writeConsent(home, consent.newRecord(notice, "9.9.9-test", new Date("2026-10-19T00:00:00.000Z")));
	writeFileSync(join(home, "config.env"), "ZGW_OMO_PERMISSION_PRESET=full-access\n");
	const bare = cli([], env);
	expect(bare.stderr).toBe("");
	expect(bare.stdout).toBe(HELP);
	expect(cli(["status"], env).stderr).not.toContain(hint.SETUP_HINT);
});
