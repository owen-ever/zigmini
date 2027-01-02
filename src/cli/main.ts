import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isatty } from "node:tty";
import { type LaunchdContext, type LaunchdDeps, restartCommand, startCommand, statusCommand, stopCommand, systemContext, systemDeps, UPDATER_COMMAND } from "./launchd.ts";
import { cliGate, consentCommand, consentSummary, EXIT_DECLINED, loadNotice, type PermissionNotice } from "../consent/consent.ts";
import { type InstallKind, installKind } from "../runtime/install-kind.ts";
import { rulesCommand } from "./rules.ts";
import { doctorCommand, systemDoctorDeps } from "./doctor.ts";
import { stdinPrompt, systemSetupDeps } from "./setup.ts";
import { SETUP_PROGRAM, setupEntry, setupProgram } from "./setup-window.ts";
import { systemFirewallDeps } from "./windows-firewall.ts";
import { pairCommand } from "./pair.ts";
import { message, resolveLanguage } from "./messages.ts";
import { setupHint } from "./setup-hint.ts";
import { helperCommand, updateCommand } from "../update/cli.ts";
import { handoffCommand } from "../update/handoff-system.ts";
import { HANDOFF_COMMAND } from "../update/strategy.ts";
import { ROTATE_COMMAND, ROTATE_RUN_COMMAND, rotateCommand } from "./rotate-main.ts";
import { EXIT_USAGE, parseMigrateArgs, parseMigrateRunArgs, runMigrate, runMigrateRun, systemMigrateDeps, systemMigrateRunDeps } from "./migrate.ts";
import { parseImportArgs, runImport, systemImportDeps } from "./security-import.ts";
import { parseScanArgs, prepareScan, reportScan, resolveScanBaseline, runScan, scanBaselinePaths, scanRepository, syncHashes,
	type ResolvedScanBaseline, type ScanResult } from "./scan.ts";
import { SCAN_DISABLED_EXIT, scanDisabledNotice } from "../repo-security-setting.ts";
import { probeRevision } from "../security/revision-probe.ts";
import { scanCacheFile } from "../security/scan-cache.ts";
import { runMergeCheck } from "./merge-check.ts";
import { heavyCommand } from "./heavy.ts";
import { gitWorks, useOwnGit } from "../engine/own-git.ts";
import { isWindows, type PlatformFeature, unsupportedFeature } from "../runtime/platform.ts";
import type { Text } from "../server-text.ts";

export const HELP = message("ko", isWindows() ? "helpWindows" : "help");

export interface CliResult {
	readonly code: number;
	readonly out: string;
	readonly err: string;
}

export function packageVersion(root = join(import.meta.dir, "../..")): string {
	const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown };
	if (typeof pkg.version !== "string") throw new Error("package_version_missing");
	return pkg.version;
}

export function runCli(argv: readonly string[], version: string): CliResult {
	const [first] = argv;
	if (first === "--version" || first === "-v") return { code: 0, out: `${version}\n`, err: "" };
	if (first === undefined || first === "--help" || first === "-h") return { code: 0, out: HELP, err: "" };
	return { code: 2, out: "", err: `알 수 없는 명령: ${first}\n\n${HELP}` };
}

/** Improvement 700, Windows only: makes the `zigmini` command itself (src/supervisor/account.ts). Run once with Bun right after `bun add -g zigmini`. */
const INSTALL_COMMAND = "install-command";

/** Improvement 700: the commands the Windows version leaves out, with the feature whose sentence answers them. */
const WINDOWS_LEFT_OUT: ReadonlyMap<string, PlatformFeature> = new Map([
	["migrate", "migrate"], ["migrate-run", "migrate"],
]);

/** The sentence that refuses `command` on this platform, or null when the command runs here. */
export function unsupportedCommand(command: string | undefined, platform: string = process.platform): Text | null {
	const feature = command === undefined ? undefined : WINDOWS_LEFT_OUT.get(command);
	return feature === undefined ? null : unsupportedFeature(feature, platform);
}

export async function runCommand(argv: readonly string[], deps: LaunchdDeps, ctx: LaunchdContext): Promise<number | null> {
	const [command, ...rest] = argv;
	const usage = (): number => {
		deps.err(`잘못된 인자: ${argv.join(" ")}\n\n${HELP}`);
		return 2;
	};
	if (command === "start") return rest.length === 0 ? await startCommand(deps, ctx) : usage();
	if (command === "status") return rest.length === 0 ? await statusCommand(deps, ctx) : usage();
	if (command === "stop") {
		if (rest.length === 0) return await stopCommand(deps, ctx, false);
		return rest.length === 1 && rest[0] === "--uninstall" ? await stopCommand(deps, ctx, true) : usage();
	}
	if (command === "restart") return rest.length <= 1 ? await restartCommand(deps, ctx, rest[0]) : usage();
	if (command === "pair") {
		const apk = rest.length === 1 && rest[0] === "--apk";
		if (rest.length !== 0 && !apk) return usage();
		return await pairCommand({ lang: resolveLanguage(ctx.paths.home, ctx.env), fetch: (url, init) => fetch(url, init), webPort: ctx.paths.ports.web, now: Date.now, out: deps.out, err: deps.err,
			firewall: systemFirewallDeps(ctx.paths.run), ...(isatty(0) ? { ask: stdinPrompt() } : {}) }, apk);
	}
	return null;
}

/**
 * Improvement 700: refuses a left-out command before `run`, which holds every branch that builds system dependencies. On
 * Windows no such command may reach a Mac program or the consent gate. Resolves to the exit code of a refusal, or null.
 */
export async function runEntry(argv: string[], run: (argv: string[]) => Promise<void>, env: LaunchdContext["env"] = process.env,
	err: (text: string) => void = (text) => { process.stderr.write(text); }, platform: string = process.platform): Promise<number | null> {
	const refused = unsupportedCommand(argv[0], platform);
	if (refused !== null) {
		const ctx = systemContext(env);
		err(`${refused[resolveLanguage(ctx.paths.home, ctx.env)]}\n`);
		return 2;
	}
	await run(argv);
	return null;
}

interface Invocation {
	readonly argv: readonly string[];
	readonly deps: LaunchdDeps;
	readonly ctx: LaunchdContext;
	readonly kind: InstallKind;
	readonly notice: () => PermissionNotice;
}

export interface Command {
	/** Whether it asks the gateway on its web port. Each one that does needs a case in test/unit/cli-ports.test.ts (bug 838). */
	readonly webPort: boolean;
	/** Answers without the hint to run `zigmini setup` first. */
	readonly early?: true;
	/** The exit code, or null for arguments that make it no command. */
	readonly run: (call: Invocation) => Promise<number | null>;
}

const refused = (deps: LaunchdDeps, refusal: string | null): boolean => {
	if (refusal !== null) deps.err(`${refusal}\n`);
	return refusal !== null;
};

async function runScanCommand({ argv, deps, ctx }: Invocation): Promise<number> {
	const lang = resolveLanguage(ctx.paths.home, ctx.env);
	const disabled = scanDisabledNotice(ctx.paths.repoSecurityCheckFile, argv.slice(1), lang);
	if (disabled !== null) {
		deps.err(`${disabled}\n`);
		return SCAN_DISABLED_EXIT;
	}
	const options = parseScanArgs(argv.slice(1), process.cwd(), lang);
	return await runScan<ResolvedScanBaseline, ScanResult>(options, {
		lang, out: deps.out, err: deps.err,
		prepare: (scanOptions) => prepareScan(scanOptions, scanBaselinePaths(scanOptions, ctx.env)),
		baseline: (scanOptions) => resolveScanBaseline(scanOptions, { env: ctx.env, lang, err: deps.err }),
		revision: (baseline) => probeRevision(baseline, { port: ctx.paths.ports.web }),
		scan: (scanOptions, target, baseline) => scanRepository(scanOptions, target, baseline, { file: scanCacheFile(ctx.paths.home), err: deps.err }),
		syncHashes,
		report: (report, scanOptions, result) => reportScan(report, scanOptions, result, deps.out),
	});
}

async function runSecurity({ argv, deps, ctx }: Invocation): Promise<number> {
	const options = argv[1] === "import-baseline" ? parseImportArgs(argv.slice(2)) : "zigmini security import-baseline [--from <file>] [--dry-run]";
	if (typeof options === "string") {
		deps.err(`${options}\n\n${HELP}`);
		return 2;
	}
	return await runImport(options, systemImportDeps(ctx.env));
}

async function runMigration({ argv, deps }: Invocation): Promise<number> {
	const home = process.env.HOME || "";
	const options = argv[0] === "migrate" ? parseMigrateArgs(argv.slice(1), home) : parseMigrateRunArgs(argv.slice(1), home);
	if (typeof options === "string") {
		deps.err(`${options}\n\n${HELP}`);
		return EXIT_USAGE;
	}
	return argv[0] === "migrate" ? await runMigrate(options, systemMigrateDeps()) : await runMigrateRun(options, systemMigrateRunDeps());
}

async function runConsent({ argv, deps, ctx, kind, notice }: Invocation): Promise<number> {
	if (argv.length !== 1) {
		deps.err(`잘못된 인자: ${argv.join(" ")}\n\n${HELP}`);
		return 2;
	}
	const consent = { home: ctx.paths.home, kind, notice, zigminiVersion: packageVersion(), now: () => new Date() };
	return await consentCommand(consent, { prompt: stdinPrompt(), out: deps.out, err: deps.err }, () => stopCommand(deps, ctx, false));
}

async function runRotation({ argv, deps, ctx, kind, notice }: Invocation): Promise<number> {
	if (argv.includes("--restart") && refused(deps, cliGate("restart", ctx.paths.home, kind, notice))) return EXIT_DECLINED;
	return await rotateCommand(argv[0] === ROTATE_RUN_COMMAND ? [...argv.slice(1), "--foreground"] : argv.slice(1), deps, ctx);
}

/** The commands of runCommand, behind the consent gate. */
async function runService({ argv, deps, ctx, kind, notice }: Invocation): Promise<number | null> {
	if (refused(deps, cliGate(argv[0], ctx.paths.home, kind, notice))) return 0;
	if (argv.length === 1 && argv[0] === "status") deps.out(`${consentSummary(ctx.paths.home, kind, notice)}\n`);
	return await runCommand(argv, deps, ctx);
}

/** Every command there is, the internal ones too: runSystem starts nothing else. */
export const COMMANDS: ReadonlyMap<string, Command> = new Map(Object.entries({
	setup: { webPort: true, early: true, run: ({ argv }) => setupEntry(argv.slice(1), () => systemSetupDeps(packageVersion()), HELP) },
	[SETUP_PROGRAM]: { webPort: true, early: true, run: ({ argv }) => setupProgram(argv.slice(1), () => systemSetupDeps(packageVersion()), HELP) },
	start: { webPort: true, run: runService },
	stop: { webPort: false, run: runService },
	restart: { webPort: true, run: runService },
	status: { webPort: true, run: runService },
	pair: { webPort: true, run: runService },
	doctor: { webPort: true, run: async ({ argv, deps, ctx, kind, notice }) => {
		if (argv.includes("--fix") && refused(deps, cliGate("restart", ctx.paths.home, kind, notice))) return EXIT_DECLINED;
		return await doctorCommand(argv.slice(1), systemDoctorDeps(deps, ctx, kind), ctx);
	} },
	update: { webPort: true, run: ({ argv, deps, ctx }) => updateCommand(argv.slice(1), { webPort: ctx.paths.ports.web, fetch: (url, init) => fetch(url, init), prompt: stdinPrompt(),
		out: deps.out, err: deps.err, sleep: (ms) => Bun.sleep(ms), now: Date.now }) },
	consent: { webPort: false, run: runConsent },
	rules: { webPort: false, run: async ({ argv, deps, ctx }) =>
		rulesCommand(argv.slice(1), { home: ctx.paths.home, lang: resolveLanguage(ctx.paths.home, ctx.env) === "en" ? "en" : "ko", out: deps.out, err: deps.err }) },
	scan: { webPort: true, early: true, run: runScanCommand },
	security: { webPort: true, early: true, run: runSecurity },
	"merge-check": { webPort: false, early: true, run: ({ argv, deps }) => runMergeCheck(argv.slice(1), { cwd: process.cwd(), out: deps.out, err: deps.err }) },
	// Without the consent gate: the gate exits 0 on a refusal without running anything, so a wrapped test would look green.
	heavy: { webPort: false, early: true, run: ({ argv }) => heavyCommand(argv.slice(1)) },
	// migrate-run asks the old install, on the port of the terminal, and then writes that port to config.env (systemMigrateDeps).
	migrate: { webPort: false, early: true, run: runMigration },
	"migrate-run": { webPort: false, early: true, run: runMigration },
	[ROTATE_COMMAND]: { webPort: true, run: runRotation },
	[ROTATE_RUN_COMMAND]: { webPort: true, run: runRotation },
	// Without the consent gate and the setup hint: the install guide runs it first, so that the user can type `zigmini setup`.
	[INSTALL_COMMAND]: { webPort: false, early: true, run: async ({ argv, deps, ctx }) =>
		isWindows() && argv.length === 1 ? await (await import("../supervisor/commands.ts")).commandStep(deps, ctx) : null },
	[UPDATER_COMMAND]: { webPort: true, run: ({ deps, ctx }) => helperCommand(deps, ctx) },
	[HANDOFF_COMMAND]: { webPort: true, run: ({ argv, deps, ctx }) => handoffCommand(deps, ctx, argv.slice(1)) },
} satisfies Record<string, Command>));

async function runSystem(argv: string[]): Promise<void> {
	const deps = systemDeps();
	const ctx = systemContext();
	const kind = installKind();
	const command = COMMANDS.get(argv[0] ?? "");
	const hint = command?.early ? null : setupHint(argv[0], ctx.paths.home, kind);
	if (hint !== null) deps.err(`${hint}\n\n`);
	// Bugs 1077 and 1078: a terminal of a computer without Git does not know the one that setup brought, and on such a Mac it finds only
	// /usr/bin/git, which just opens Apple's offer. A Git that works stays in use.
	if (process.platform === "darwin" ? !gitWorks(process.env) : Bun.which("git") === null) useOwnGit(ctx.paths.home);
	const code = await command?.run({ argv, deps, ctx, kind, notice: () => loadNotice() }) ?? null;
	if (code !== null) process.exit(code);
	const result = runCli(argv, packageVersion());
	process.stdout.write(result.out);
	process.stderr.write(result.err);
	process.exit(result.code);
}

if (import.meta.main) {
	const code = await runEntry(process.argv.slice(2), runSystem);
	if (code !== null) process.exit(code);
}
