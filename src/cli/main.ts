import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isatty } from "node:tty";
import { type LaunchdContext, type LaunchdDeps, restartCommand, startCommand, statusCommand, stopCommand, systemContext, systemDeps, UPDATER_COMMAND } from "./launchd.ts";
import { cliGate, consentCommand, consentSummary, EXIT_DECLINED, loadNotice } from "../consent/consent.ts";
import { installKind } from "../runtime/install-kind.ts";
import { rulesCommand } from "./rules.ts";
import { doctorCommand, systemDoctorDeps } from "./doctor.ts";
import { setupCommand, stdinPrompt, systemSetupDeps } from "./setup.ts";
import { systemFirewallDeps } from "./firewall.ts";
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
	["migrate", "migrate"], ["migrate-run", "migrate"], ["heavy", "heavy"],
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
 * Windows no such command may reach a Mac program, the consent gate or a heavy slot. Resolves to the exit code of a refusal, or null.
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

async function runSystem(argv: string[]): Promise<void> {
	if (argv[0] === "setup") process.exit(await setupCommand(argv.slice(1), () => systemSetupDeps(packageVersion()), HELP));
	if (argv[0] === "security") {
		const options = argv[1] === "import-baseline" ? parseImportArgs(argv.slice(2)) : "zigmini security import-baseline [--from <file>] [--dry-run]";
		if (typeof options === "string") {
			process.stderr.write(`${options}\n\n${HELP}`);
			process.exit(2);
		}
		process.exit(await runImport(options, systemImportDeps()));
	}
	if (argv[0] === "scan") {
		const deps = systemDeps();
		const ctx = systemContext();
		const lang = resolveLanguage(ctx.paths.home, ctx.env);
		const disabled = scanDisabledNotice(ctx.paths.repoSecurityCheckFile, argv.slice(1), lang);
		if (disabled !== null) {
			deps.err(`${disabled}\n`);
			process.exit(SCAN_DISABLED_EXIT);
		}
		const options = parseScanArgs(argv.slice(1), process.cwd(), lang);
		process.exit(await runScan<ResolvedScanBaseline, ScanResult>(options, {
			lang, out: deps.out, err: deps.err,
			prepare: (scanOptions) => prepareScan(scanOptions, scanBaselinePaths(scanOptions, ctx.env)),
			baseline: (scanOptions) => resolveScanBaseline(scanOptions, { env: ctx.env, lang, err: deps.err }),
			revision: (baseline) => probeRevision(baseline, { env: ctx.env }),
			scan: (scanOptions, target, baseline) => scanRepository(scanOptions, target, baseline, { file: scanCacheFile(ctx.paths.home), err: deps.err }),
			syncHashes,
			report: (report, scanOptions, result) => reportScan(report, scanOptions, result, deps.out),
		}));
	}
	if (argv[0] === "migrate" || argv[0] === "migrate-run") {
		const home = process.env.HOME || "";
		const options = argv[0] === "migrate" ? parseMigrateArgs(argv.slice(1), home) : parseMigrateRunArgs(argv.slice(1), home);
		if (typeof options === "string") {
			process.stderr.write(`${options}\n\n${HELP}`);
			process.exit(EXIT_USAGE);
		}
		process.exit(argv[0] === "migrate" ? await runMigrate(options, systemMigrateDeps()) : await runMigrateRun(options, systemMigrateRunDeps()));
	}
	if (argv[0] === "merge-check") process.exit(await runMergeCheck(argv.slice(1), { cwd: process.cwd(), out: (t) => process.stdout.write(t), err: (t) => process.stderr.write(t) }));
	// Before the consent gate: the gate exits 0 on a refusal without running anything, so a wrapped test would look green.
	if (argv[0] === "heavy") process.exit(await heavyCommand(argv.slice(1)));
	const deps = systemDeps();
	const ctx = systemContext();
	// Before the consent gate and the setup hint: the install guide runs it first, so that the user can type `zigmini setup`.
	if (isWindows() && argv.length === 1 && argv[0] === INSTALL_COMMAND) process.exit(await (await import("../supervisor/commands.ts")).commandStep(deps, ctx));
	const kind = installKind();
	const notice = () => loadNotice();
	const hint = setupHint(argv[0], ctx.paths.home, kind);
	if (hint !== null) deps.err(`${hint}\n\n`);
	if (argv[0] === "rules") {
		const lang = resolveLanguage(ctx.paths.home, ctx.env);
		process.exit(rulesCommand(argv.slice(1), { home: ctx.paths.home, lang: lang === "en" ? "en" : "ko", out: deps.out, err: deps.err }));
	}
	if (argv[0] === "consent") {
		if (argv.length !== 1) {
			deps.err(`잘못된 인자: ${argv.join(" ")}\n\n${HELP}`);
			process.exit(2);
		}
		const consent = { home: ctx.paths.home, kind, notice, zigminiVersion: packageVersion(), now: () => new Date() };
		process.exit(await consentCommand(consent, { prompt: stdinPrompt(), out: deps.out, err: deps.err }, () => stopCommand(deps, ctx, false)));
	}
	if (argv[0] === "doctor") {
		const refusal = argv.includes("--fix") ? cliGate("restart", ctx.paths.home, kind, notice) : null;
		if (refusal !== null) {
			deps.err(`${refusal}\n`);
			process.exit(EXIT_DECLINED);
		}
		process.exit(await doctorCommand(argv.slice(1), systemDoctorDeps(deps, ctx, kind), ctx));
	}
	if (argv[0] === UPDATER_COMMAND) process.exit(await helperCommand(deps, ctx));
	if (argv[0] === HANDOFF_COMMAND) process.exit(await handoffCommand(deps, ctx, argv.slice(1)));
	if (argv[0] === ROTATE_COMMAND || argv[0] === ROTATE_RUN_COMMAND) {
		const refusal = argv.includes("--restart") ? cliGate("restart", ctx.paths.home, kind, notice) : null;
		if (refusal !== null) {
			deps.err(`${refusal}\n`);
			process.exit(EXIT_DECLINED);
		}
		const args = argv[0] === ROTATE_RUN_COMMAND ? [...argv.slice(1), "--foreground"] : argv.slice(1);
		process.exit(await rotateCommand(args, deps, ctx));
	}
	if (argv[0] === "update") {
		process.exit(await updateCommand(argv.slice(1), { webPort: ctx.paths.ports.web, fetch: (url, init) => fetch(url, init), prompt: stdinPrompt(),
			out: deps.out, err: deps.err, sleep: (ms) => Bun.sleep(ms), now: Date.now }));
	}
	const refusal = cliGate(argv[0], ctx.paths.home, kind, notice);
	if (refusal !== null) {
		deps.err(`${refusal}\n`);
		process.exit(0);
	}
	if (argv.length === 1 && argv[0] === "status") deps.out(`${consentSummary(ctx.paths.home, kind, notice)}\n`);
	const code = await runCommand(argv, deps, ctx);
	if (code !== null) process.exit(code);
	const result = runCli(argv, packageVersion());
	process.stdout.write(result.out);
	process.stderr.write(result.err);
	process.exit(result.code);
}

if (import.meta.main) {
	const refused = await runEntry(process.argv.slice(2), runSystem);
	if (refused !== null) process.exit(refused);
}
