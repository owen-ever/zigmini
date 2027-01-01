import { chmodSync, existsSync, mkdirSync, readFileSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { isatty } from "node:tty";
import { dirname, join, resolve } from "node:path";
import { engine, engineExecutable } from "../engine/index.ts";
import { engineBuildId } from "../engine/build-id.ts";
import { ensureGit, gitWorks, ownGitPath, useOwnGit } from "../engine/own-git.ts";
import { ENGINE_LICENSE_PATH, engineLicenseAccepted, type EnginePhase, installEngine, manifestOf, readEngineLicense } from "../engine/install.ts";
// As a whole: a gateway of 4.0.1-beta or older that is being updated has an install.ts in memory without recordEngineLicense.
import * as engineInstall from "../engine/install.ts";
import { hasLicenseReceipt } from "../engine/license-receipt.ts";
import { ensureInstallRules, INSTALL_RULES_FILE } from "../agent-rules.ts";
import { ensureConsent, EXIT_DECLINED, loadNotice, type PermissionNotice, startRefusal } from "../consent/consent.ts";
import { type DoneStep, type Onboarding, type OnboardingSpec, type SetupPhase, startOnboarding } from "./onboarding-server.ts";
import { type InstallKind, installKind } from "../runtime/install-kind.ts";
import { readEngineLink } from "../runtime/engine-link.ts";
import { pidAlive } from "../runtime/pid-alive.ts";
import { isWindows, platformPath, platformSupported, unsupportedFeature } from "../runtime/platform.ts";
import { agentDir as defaultAgentDir, providerCount } from "../model-accounts.ts";
import type { Env, RuntimePaths } from "../runtime/paths.ts";
import { writeVoiceSetting } from "../voice-setting.ts";
import { badPort, parseConfigEnv, startCommand, systemContext, systemDeps } from "./launchd.ts";
import { isLanguage, LANGUAGE_FILE, LANGUAGE_QUESTION, type Language, localize, message, resolveLanguage, saveLanguage } from "./messages.ts";
import { engineInUse } from "./engine-in-use.ts";
import { SYSTEM_NETWORK, type Network } from "../enroll.ts";
import { choseHomeWifi, phonePorts, phoneUrl, portNumbers } from "../phone-ports.ts";
import {
	ACCESS_CHOICES, ACCESS_PATH, type AccessChoice, type AccessRecord, appPortEnv, parseDomain, PING_TIMEOUT_MS, pingAccess, type PingResult, proxyGuide, readAccess,
	resolveAccess, systemTailscale, type TailscaleRun, writeAccess,
} from "./access.ts";
import { firewallAskStep, type FirewallDeps, systemFirewallDeps } from "./windows-firewall.ts";
import { addShortcut, desktopFolder } from "./desktop-shortcut.ts";

export { ACCESS_CHOICES, type AccessChoice };

/**
 * `zigmini setup` (plan Todo 10): one idempotent pass over the install steps. The platform, Bun, the engine
 * installer, launchd start and the terminal come in through `SetupDeps`, so tests drive the same code.
 * Plan web-onboarding-login todo 6: an interactive setup asks nothing in the terminal; the language, consent, license and
 * engine install happen on a browser page (onboarding-server.ts), model login on the gateway's /setup page, and no global
 * omo is installed (D4). `--non-interactive` and `--engine-only` keep their terminal behavior.
 */

export const MIN_BUN = [1, 4] as const;
export const PERMISSION_PRESET = "full-access";
/** What the guides ask for. The installed files take about half of it; the rest is for the downloads and for what zigmini writes later. */
export const NEEDED_BYTES = 3_000_000_000;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
export const EXIT_INTERRUPTED = 130;

export interface SetupOptions {
	readonly nonInteractive: boolean;
	readonly acceptLicense: boolean;
	readonly engineOnly: boolean;
	readonly access?: AccessChoice;
	readonly domain?: string;
	readonly agentDir?: string;
	readonly lang?: Language;
	readonly noOpen?: boolean;
	/** The command ends once the page is open (setup-window.ts), for an AI that runs it and would wait for its end. */
	readonly detach?: boolean;
}

export interface Platform {
	readonly platform: string;
	readonly arch: string;
	readonly bunVersion: string;
}

export interface SetupDeps {
	readonly lang?: Language;
	readonly platform: Platform;
	readonly env: Env;
	readonly paths: RuntimePaths;
	readonly bunPath: string;
	readonly installEngine: (options: {
		home: string; agentDir: string; acceptLicense: boolean; engineOnly: boolean; confirmLicense?: (summary: string, path: string) => Promise<boolean>;
		onPhase?: (phase: EnginePhase) => void; signal?: AbortSignal;
	}) => Promise<string>;
	/** Whether a Git that the engine can use is there already: one of this computer, or the one an earlier setup brought. */
	readonly gitReady: (home: string) => boolean;
	/** Brings Git when none is ready (src/engine/own-git.ts). Before the engine, whose check calls git: a Mac without one answers with a window. */
	readonly ensureGit: (request: { home: string; signal?: AbortSignal; onStart: () => void }) => Promise<void>;
	/** The free space where the install home is or will be. */
	readonly freeBytes: (path: string) => number;
	/** Whether <home>/omo/current is the pinned engine build, so an interactive setup can skip its page. */
	readonly engineReady: (home: string) => boolean;
	readonly onboarding: (spec: OnboardingSpec) => Onboarding | { readonly busy: number };
	/** Runs `openCommand`; false when it failed. */
	readonly openUrl: (url: string) => Promise<boolean>;
	/** Runs the handler on SIGINT/SIGTERM until the returned function removes it. */
	readonly onInterrupt: (handler: () => void) => () => void;
	/** Where the setup page's lock lives: never the install home, which is off limits before consent (G1). */
	readonly tempDir: string;
	readonly providerCount: (agent: string) => number;
	/** Puts the web page on the desktop (src/cli/desktop-shortcut.ts). Null when there was nothing to do. */
	readonly addShortcut: () => Promise<string | null>;
	readonly start: () => Promise<number>;
	readonly prompt: (question: string) => Promise<string | null>;
	readonly network: Network;
	readonly tailscale: () => TailscaleRun;
	/** Improvement 700: the Windows firewall in front of the app port. */
	readonly firewall?: FirewallDeps;
	readonly ping: (url: string) => Promise<PingResult>;
	readonly isDir: (path: string) => boolean;
	readonly randomToken: () => string;
	readonly installKind: InstallKind;
	readonly notice: () => PermissionNotice;
	readonly zigminiVersion: string;
	readonly now: () => Date;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
}

const VALUE_FLAGS = { "--access": "access", "--domain": "domain", "--agent-dir": "agentDir", "--lang": "lang" } as const;
const BOOLEAN_FLAGS = { "--non-interactive": "nonInteractive", "--accept-license": "acceptLicense", "--engine-only": "engineOnly", "--no-open": "noOpen", "--detach": "detach" } as const;

export function parseSetupArgs(argv: readonly string[], lang: Language = "en"): SetupOptions | string {
	const options: Record<string, string | boolean> = { nonInteractive: false, acceptLicense: false, engineOnly: false };
	for (let i = 0; i < argv.length; i++) {
		const flag = argv[i]!;
		// Improvement 686: zigmini no longer connects to Notion; a script that still passes the old option stops here before setup changes anything.
		if (flag === "--notion-token-file") return message(lang, "notionRemoved");
		if (flag in BOOLEAN_FLAGS) {
			options[BOOLEAN_FLAGS[flag as keyof typeof BOOLEAN_FLAGS]] = true;
			continue;
		}
		if (!(flag in VALUE_FLAGS)) return message(lang, "unknownOption", { flag });
		const value = argv[i + 1];
		if (value === undefined || value === "" || value.startsWith("--")) return message(lang, "missingValue", { flag });
		if (/[\0\n\r]/.test(value)) return message(lang, "badValue", { flag });
		options[VALUE_FLAGS[flag as keyof typeof VALUE_FLAGS]] = value;
		i++;
	}
	if (options.lang !== undefined && !isLanguage(options.lang)) return message(lang, "badLanguage");
	if (options.access !== undefined && !(ACCESS_CHOICES as readonly unknown[]).includes(options.access)) return message(lang, "badAccess", { choices: ACCESS_CHOICES.join(", ") });
	if (options.domain !== undefined && options.access !== "domain") return message(lang, "domainTogether");
	if (options.access === "domain" && options.domain === undefined) return message(lang, "domainRequired");
	if (typeof options.domain === "string") {
		const domain = parseDomain(options.domain, lang);
		if ("error" in domain) return domain.error;
	}
	return options as unknown as SetupOptions;
}

export function bunAtLeast(version: string, min: readonly [number, number] = MIN_BUN): boolean {
	const match = /^(\d+)\.(\d+)/.exec(version);
	if (!match) return false;
	const major = Number(match[1]);
	const minor = Number(match[2]);
	return major > min[0] || (major === min[0] && minor >= min[1]);
}

export function platformProblem(platform: Platform, lang: Language = "en"): string | null {
	if (!platformSupported(platform.platform, platform.arch)) {
		return message(lang, isWindows(platform.platform) ? "platformWindows" : "platform", { platform: platform.platform, arch: platform.arch });
	}
	if (!bunAtLeast(platform.bunVersion)) return message(lang, "bunVersion", { min: MIN_BUN.join("."), version: platform.bunVersion });
	return null;
}

/** Asked before the first download, which would otherwise run for minutes and then fail. An engine that is there needs no more room. */
function checkRoom(deps: SetupDeps): void {
	if (deps.engineReady(deps.paths.home)) return;
	const free = deps.freeBytes(deps.paths.home);
	if (free < NEEDED_BYTES) throw new Error(`setup_disk_low: ${(free / 1e9).toFixed(1)} GB free, ${NEEDED_BYTES / 1e9} GB needed`);
}

/** launchd does not see the shell PATH: Bun's folder first, then the shell's folders minus package and personal OMO folders (host/launchd/install.sh). */
export function servicePath(bunDir: string, shellPath: string, userHome: string, isDir: (path: string) => boolean, platform: string = process.platform): string {
	const path = platformPath(platform);
	// Windows folder names ignore case and take either slash, so `C:\Tools` and `c:/tools` are one folder there.
	const key = (dir: string) => isWindows(platform) ? path.normalize(dir).toLowerCase() : dir;
	const omo = key(path.join(userHome, ".omo"));
	const folders: string[] = [bunDir];
	for (const dir of shellPath.split(path.delimiter)) {
		if (dir === "" || key(dir).includes(`${path.sep}node_modules${path.sep}`) || key(dir) === omo || key(dir).startsWith(`${omo}${path.sep}`)) continue;
		if (folders.some((folder) => key(folder) === key(dir)) || !isDir(dir)) continue;
		folders.push(dir);
	}
	return folders.join(path.delimiter);
}

/** The command that opens `url` in the default browser: macOS `open`, the Windows URL handler (no `start`, which needs a shell). */
export function openCommand(url: string, platform: string = process.platform): string[] {
	return isWindows(platform) ? ["rundll32", "url.dll,FileProtocolHandler", url] : ["open", url];
}

/** Sets the given keys, keeps every other line (comments included) as it was; an unchanged key keeps its line. */
export function mergeConfigEnv(text: string, updates: Readonly<Record<string, string>>): string {
	const lines = text === "" ? [] : text.replace(/\n$/, "").split("\n");
	const done = new Set<string>();
	const merged = lines.map((line) => {
		const trimmed = line.trim();
		const key = trimmed.slice(0, trimmed.indexOf("="));
		if (!trimmed.includes("=") || !(key in updates)) return line;
		done.add(key);
		return `${key}=${updates[key]}`;
	});
	for (const [key, value] of Object.entries(updates)) if (!done.has(key)) merged.push(`${key}=${value}`);
	return merged.length === 0 ? "" : `${merged.join("\n")}\n`;
}

function quote(text: string): string {
	return /^[\w./=:-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`;
}

/**
 * The command that starts the engine in a terminal, on Windows in PowerShell. Never throws: the engine's pinned launcher path (or the
 * ZGW_OMO_BIN test candidate), whether or not it exists yet.
 */
export function loginCommand(agent: string, home: string, bunPath: string, env: Env, platform: string = process.platform): string {
	const bin = env.ZGW_OMO_BIN || engineExecutable(join(home, "omo", "current"), platform);
	const settings = Object.entries(engine.env(agent));
	if (isWindows(platform)) {
		const literal = (text: string) => `'${text.replaceAll("'", "''")}'`;
		return `${settings.map(([key, value]) => `$env:${key}=${literal(value)}; `).join("")}& ${literal(bunPath)} ${literal(bin)}`;
	}
	return `env ${settings.map(([key, value]) => `${key}=${quote(value)}`).join(" ")} ${quote(bunPath)} ${quote(bin)}`;
}

/** `zigmini doctor` shows it as the terminal alternative to the web login. */
export function loginHint(agent: string, home: string, bunPath: string, env: Env, lang: Language = "en"): string {
	return message(lang, "loginHint", { command: loginCommand(agent, home, bunPath, env) });
}

/** The gateway's page where model accounts are signed in (todo 7 serves it). */
export function setupPageUrl(webPort: number): string {
	return `http://127.0.0.1:${webPort}/setup`;
}

/** Model login moved to the gateway web page (todo 6, D4): setup reports the accounts or points there, and never waits. */
function accountStep(deps: SetupDeps, agent: string): void {
	const lang = deps.lang ?? "en";
	const providers = deps.providerCount(agent);
	if (providers >= 1) deps.out(message(lang, "providers", { count: providers }));
	else deps.out(message(lang, "loginBlock", { hint: message(lang, "setupLogin", { url: setupPageUrl(deps.paths.ports.web) }) }));
}

function ensureDir(path: string, mode?: number): void {
	mkdirSync(path, { recursive: true });
	if (mode !== undefined) chmodSync(path, mode);
}

function writeSecret(path: string, value: string): void {
	writeFileSync(path, value, { mode: 0o600 });
	chmodSync(path, 0o600);
}

/** Findings 214-217: the candidate is checked against the store of the agent folder the bridge will use. */
function engineAgentDir(options: SetupOptions, deps: SetupDeps): string {
	const configFile = join(deps.paths.home, "config.env");
	const dedicated = options.agentDir ?? (existsSync(configFile) ? parseConfigEnv(readFileSync(configFile, "utf8")).ZGW_OMO_AGENT_DIR : undefined);
	return dedicated ? resolve(dedicated) : defaultAgentDir(deps.env);
}

async function engineStep(options: SetupOptions, deps: SetupDeps): Promise<number> {
	const lang = deps.lang ?? "en";
	// Only for a text that is not accepted yet. The summary comes last, right above the question or the note, because the whole text fills more than one screen.
	const showLicense = (summary: string) => {
		deps.out(`\n${readEngineLicense()}\n${localize(summary, lang)}\n`);
		if (hasLicenseReceipt(deps.paths.home)) deps.out(message(lang, "engineLicenseRenewed"));
	};
	if (options.acceptLicense && !engineLicenseAccepted(deps.paths.home)) {
		showLicense(message(lang, "engineSummary", { path: ENGINE_LICENSE_PATH }));
		deps.out(message(lang, "engineLicenseByFlag"));
	}
	const confirmLicense = options.nonInteractive ? undefined : async (summary: string) => {
		showLicense(summary);
		const answer = await deps.prompt(message(lang, "engineLicense"));
		return answer?.trim().toLowerCase() === "y";
	};
	// Improvement 700: on Windows both steps take long enough to look like a hang. A Mac's output stays as it was.
	const progress: { readonly [phase in EnginePhase]?: "engineDownloading" | "engineChecking" } = isWindows(deps.platform.platform) ? { download: "engineDownloading", check: "engineChecking" } : {};
	const stop = new AbortController();
	let off: (() => void) | undefined;
	const onPhase = (phase: EnginePhase) => {
		// From the download on a Ctrl+C has something to clean up. Before it, at the question about the license, it ends the command as ever.
		off ??= deps.onInterrupt(() => stop.abort(new Error("setup_stopped")));
		const key = progress[phase];
		if (key !== undefined) deps.out(message(lang, key));
	};
	try {
		if (!options.engineOnly) checkRoom(deps);
		const agentDir = engineAgentDir(options, deps);
		await deps.ensureGit({ home: deps.paths.home, signal: stop.signal, onStart: () => deps.out(message(lang, "gitDownloading")) }).catch((error: unknown) => {
			stop.signal.throwIfAborted();
			// An update installs its engine with this step, and it must not go back to the old version for want of Git (note 1014).
			if (!options.engineOnly) throw error;
			deps.err(message(lang, "gitLater", { error: error instanceof Error ? error.message : String(error) }));
		});
		const target = await deps.installEngine({ home: deps.paths.home, agentDir, acceptLicense: options.acceptLicense, engineOnly: options.engineOnly, confirmLicense, onPhase, signal: stop.signal });
		deps.out(message(lang, "engineDone", { target }));
		return 0;
	} catch (error) {
		if (stop.signal.aborted) {
			deps.err(message(lang, "engineStopped"));
			return EXIT_INTERRUPTED;
		}
		const detail = localize(error instanceof Error ? error.message : String(error), lang);
		deps.err(detail === "engine_license_declined"
			? message(lang, "engineDeclined")
			: message(lang, "engineFailed", { error: detail }));
		return EXIT_FAILED;
	} finally {
		off?.();
	}
}

/** The "외부 접속" step: a new choice (--access) is resolved and saved; without one, the saved choice is kept. The web chooses it later (todo 12). */
async function accessStep(options: SetupOptions, deps: SetupDeps): Promise<AccessRecord | null | number> {
	const lang = deps.lang ?? "en";
	const choice = options.access;
	if (choice === undefined) {
		const saved = readAccess(deps.paths.home);
		if (saved === null || saved === "invalid") return null;
		deps.out(message(lang, "accessSaved", { choice: saved.choice, url: phoneUrl(saved, deps.paths.ports.appTls) }));
		return saved;
	}
	const resolved = resolveAccess(choice, options.domain, deps.paths.ports.app, deps, lang, deps.platform.platform);
	if (!resolved.ok) {
		deps.err(message(lang, "accessFailed", { error: resolved.message }));
		return EXIT_FAILED;
	}
	writeAccess(deps.paths.home, resolved.record);
	deps.out(message(lang, "accessDone", { choice, url: phoneUrl(resolved.record, deps.paths.ports.appTls), port: deps.paths.ports.app }));
	return resolved.record;
}

/** A domain is checked only once the services are up; a failure keeps the install and points at the proxy and doctor. */
async function domainCheckStep(access: AccessRecord | null, deps: SetupDeps): Promise<void> {
	const lang = deps.lang ?? "en";
	if (access?.choice !== "domain") return;
	const result = await deps.ping(access.url);
	if (result.ok) {
		deps.out(message(lang, "domainOk", { url: access.url }));
		return;
	}
	deps.err(message(lang, "domainWarning", { url: access.url, detail: result.detail, guide: proxyGuide(access.url, deps.paths.ports.app, lang, deps.platform.platform) }));
}

export async function runSetup(options: SetupOptions, deps: SetupDeps): Promise<number> {
	let lang = options.lang ?? resolveLanguage(deps.paths.home, deps.env);
	// The setup page asks for the language itself; only the interactive engine-only run keeps the terminal question.
	if (!options.nonInteractive && options.engineOnly && options.lang === undefined) {
		for (;;) {
			const answer = await deps.prompt(LANGUAGE_QUESTION);
			if (answer === null || answer.trim() === "") break;
			if (answer.trim() === "1" || answer.trim() === "en") { lang = "en"; break; }
			if (answer.trim() === "2" || answer.trim() === "ko") { lang = "ko"; break; }
			deps.err(message(lang, "chooseLanguage"));
		}
	}
	deps = { ...deps, lang };
	const problem = platformProblem(deps.platform, lang);
	if (problem !== null) {
		deps.err(`${problem}\n`);
		return EXIT_USAGE;
	}
	const { paths } = deps;
	// The start would refuse it too, but only after the engine download, and the app port is written to config.env before that.
	const port = options.engineOnly ? null : badPort(paths);
	if (port !== null) {
		deps.err(message(lang, "badPort", { port }));
		return EXIT_FAILED;
	}
	if (!options.nonInteractive && !options.engineOnly) return await browserSetup(options, deps);
	const consent = { home: paths.home, kind: deps.installKind, notice: deps.notice, zigminiVersion: deps.zigminiVersion, now: deps.now };
	if (!await ensureConsent(consent, { ...deps, out: (text) => deps.out(localize(text, lang)), prompt: (question) => deps.prompt(localize(question, lang)) })) {
		deps.err(`${message(lang, "consentDeclined")}\n`);
		return EXIT_DECLINED;
	}
	if (options.engineOnly) {
		ensureDir(paths.omo);
		const code = await engineStep(options, deps);
		if (code === 0) saveLanguage(paths.home, lang);
		return code;
	}

	prepareHome(deps);
	const engineCode = await engineStep(options, deps);
	if (engineCode !== 0) return engineCode;
	saveLanguage(paths.home, lang);
	return await finishSetup(options, deps);
}

function prepareHome(deps: SetupDeps): void {
	const lang = deps.lang ?? "en";
	const { paths } = deps;
	for (const dir of [paths.home, paths.data, paths.logs, paths.omo, paths.sessions]) ensureDir(dir);
	for (const dir of [paths.secrets, paths.run]) ensureDir(dir, 0o700);
	deps.out(message(lang, "home", { path: paths.home }));
	if (ensureInstallRules(paths.home)) deps.out(message(lang, "rules", { path: join(paths.home, INSTALL_RULES_FILE) }));
	if (!existsSync(paths.omoTokenFile)) writeSecret(paths.omoTokenFile, deps.randomToken());
	chmodSync(paths.omoTokenFile, 0o600);
}

/** Prints the page address and opens it; over SSH, or when `open` failed, also how to reach it another way (G5). */
export async function showPage(options: SetupOptions, deps: SetupDeps, url: string, port: number, line: string): Promise<void> {
	const lang = deps.lang ?? "en";
	deps.out(line);
	const opened = options.noOpen === true ? true : await deps.openUrl(url);
	if (!opened || Boolean(deps.env.SSH_CONNECTION)) deps.out(message(lang, isWindows(deps.platform.platform) ? "pageRemoteWindows" : "pageRemote", { port }));
}

/** Setup has done its work by now, so a desktop that takes no file is only told. */
async function shortcutStep(deps: SetupDeps): Promise<void> {
	const lang = deps.lang ?? "en";
	try {
		if (await deps.addShortcut() !== null) deps.out(message(lang, "shortcutMade"));
	} catch (error) {
		deps.err(message(lang, "shortcutFailed", { error: error instanceof Error ? error.message : String(error) }));
	}
}

const DONE_LABEL = { consent: "stepConsent", license: "stepLicense", engine: "stepEngine" } as const satisfies Record<DoneStep, string>;

/**
 * The interactive path: consent, license and engine on the setup page, then the remaining steps without prompts. A home that
 * already has a valid consent, license receipt and the pinned engine skips the page and goes to the gateway's /setup page.
 */
async function browserSetup(options: SetupOptions, deps: SetupDeps): Promise<number> {
	let lang = deps.lang ?? "en";
	const { paths } = deps;
	const webUrl = setupPageUrl(paths.ports.web);
	const consentNeeded = startRefusal(paths.home, deps.installKind, deps.notice) !== null;
	const licenseNeeded = !options.acceptLicense && !engineLicenseAccepted(paths.home);
	const finish = async (chosen: Language): Promise<number> => {
		lang = chosen;
		deps = { ...deps, lang };
		prepareHome(deps);
		saveLanguage(paths.home, lang);
		return await finishSetup(options, deps);
	};
	if (!consentNeeded && !licenseNeeded && deps.engineReady(paths.home)) {
		const code = await finish(lang);
		if (code === 0) await showPage(options, deps, webUrl, paths.ports.web, message(lang, "setupPage", { url: webUrl }));
		return code;
	}
	const page = deps.onboarding({
		home: paths.home,
		lang,
		consent: consentNeeded ? { home: paths.home, kind: deps.installKind, notice: deps.notice, zigminiVersion: deps.zigminiVersion, now: deps.now } : null,
		licenseNeeded,
		languageKnown: !consentNeeded && existsSync(join(paths.home, LANGUAGE_FILE)),
		saveLanguage: (chosen) => {
			ensureDir(paths.home);
			saveLanguage(paths.home, chosen);
		},
		saveLicense: () => engineInstall.recordEngineLicense(paths.home),
		licenseSummary: (chosen) => localize(message("ko", "engineSummary", { path: ENGINE_LICENSE_PATH }), chosen),
		licenseText: () => readEngineLicense(),
		install: async (request) => {
			checkRoom(deps);
			await deps.ensureGit({ home: paths.home, signal: request.signal, onStart: () => request.onPhase("git" satisfies SetupPhase) });
			return await deps.installEngine({ home: paths.home, agentDir: engineAgentDir(options, deps), acceptLicense: options.acceptLicense || request.acceptLicense,
				engineOnly: false, onPhase: request.onPhase, signal: request.signal });
		},
		finish: async (chosen) => {
			const code = await finish(chosen);
			if (code === 0) await shortcutStep(deps);
			return code;
		},
		webUrl,
		windows: isWindows(deps.platform.platform),
		git: !deps.gitReady(paths.home),
		randomToken: deps.randomToken,
		lock: { dir: deps.tempDir, pid: process.pid, alive: pidAlive },
	});
	if ("busy" in page) {
		deps.err(message(lang, "pageBusy", { pid: page.busy }));
		return EXIT_FAILED;
	}
	const off = deps.onInterrupt(() => { void page.stop(); });
	try {
		await showPage(options, deps, page.url, page.port, message(lang, "pageOpen", { url: page.url }));
		const outcome = await page.outcome;
		const chosen = outcome.lang;
		if (outcome.kind === "finished") return outcome.code;
		if (outcome.kind === "declined") {
			deps.err(`${message(chosen, "consentDeclined")}\n`);
			return EXIT_DECLINED;
		}
		if (outcome.kind === "license_declined") {
			deps.err(message(chosen, "pageLicenseDeclined"));
			return EXIT_FAILED;
		}
		const steps = outcome.done.map((step) => message(chosen, DONE_LABEL[step])).join(", ");
		deps.err(message(chosen, "pageStopped", { steps: steps === "" ? message(chosen, "stepNone") : steps }));
		return EXIT_INTERRUPTED;
	} finally {
		off();
		await page.close();
	}
}

/** The steps after the engine: config.env, access, voice, launchd start, and where to go next. */
async function finishSetup(options: SetupOptions, deps: SetupDeps): Promise<number> {
	const lang = deps.lang ?? "en";
	const { paths } = deps;
	const configFile = join(paths.home, "config.env");
	const text = existsSync(configFile) ? readFileSync(configFile, "utf8") : "";
	let config: Record<string, string>;
	try {
		config = parseConfigEnv(text);
	} catch (error) {
		deps.err(`${localize((error as Error).message, lang)}\n`);
		return EXIT_FAILED;
	}

	const dedicated = options.agentDir ?? config.ZGW_OMO_AGENT_DIR;
	const agent = dedicated ? resolve(dedicated) : defaultAgentDir(deps.env);
	if (options.agentDir !== undefined) ensureDir(agent, 0o700);
	deps.out(message(lang, "agent", { path: agent, kind: message(lang, dedicated ? "dedicated" : "shared") }));
	accountStep(deps, agent);

	const accessBefore = readAccess(paths.home);
	const access = await accessStep(options, deps);
	if (typeof access === "number") return access;

	const updates: Record<string, string> = { ZGW_OMO_PERMISSION_PRESET: PERMISSION_PRESET };
	if (options.agentDir !== undefined) updates.ZGW_OMO_AGENT_DIR = agent;
	if (config.PATH === undefined) updates.PATH = servicePath(dirname(deps.bunPath), deps.env.PATH ?? "", deps.env.HOME || homedir(), deps.isDir, deps.platform.platform);
	if (access !== null) Object.assign(updates, appPortEnv(paths.ports.app));
	const merged = mergeConfigEnv(text, updates);
	if (merged !== text) writeFileSync(configFile, merged, { mode: 0o600 });
	chmodSync(configFile, 0o600);

	if (!existsSync(paths.voiceSettingFile)) writeVoiceSetting(paths.voiceSettingFile, false);
	deps.out(message(lang, "voice", { state: message(lang, readFileSync(paths.voiceSettingFile, "utf8").trim() === "off" ? "off" : "on") }));

	const started = await deps.start();
	if (started !== 0) {
		deps.err(message(lang, "startFailed", { path: paths.logs }));
		return started;
	}
	deps.out(message(lang, "setupDone", { port: paths.ports.web }));
	await domainCheckStep(access, deps);
	// After the start: the running gateway acts on the answer, whenever it comes.
	if (options.access !== undefined && deps.firewall !== undefined) {
		const { app, appTls } = paths.ports;
		const ports = phonePorts({ appPort: app, access, encryptedPhone: false, platform: deps.platform.platform });
		await firewallAskStep(portNumbers(ports, app, appTls), choseHomeWifi(accessBefore) && choseHomeWifi(access), deps.firewall, lang, deps);
	}
	phoneStep(access, deps);
	return 0;
}

/**
 * Terminal font metrics can break QR scanning. Direct the user to the real web settings sections instead.
 */
function phoneStep(access: AccessRecord | null, deps: SetupDeps): void {
	const lang = deps.lang ?? "en";
	if (access === null) deps.out(`${message(lang, "setupAccessGuidance")}\n`);
	deps.out(message(lang, "webQrGuide", { port: deps.paths.ports.web }));
}

/**
 * Answers questions with lines of the input `open` returns. The input is opened at the first question and from then
 * on read as it arrives, so a setup that never asks never reads stdin. Bug 441: on a terminal, text typed before a
 * question was shown (an Enter pressed during the silent engine install, a paste of several answers) is dropped when
 * the question is written, so only a line typed after the question answers it. Piped input (`--non-interactive`,
 * scripts) keeps every line in order. Returns null at the end of input.
 */
export function linePrompt(open: () => ReadableStream<Uint8Array>, write: (text: string) => void, terminal: boolean): (question: string) => Promise<string | null> {
	const lines: string[] = [];
	let partial = "";
	let ended = false;
	let started = false;
	let waiting: (() => void) | null = null;
	const wake = () => {
		const resolve = waiting;
		waiting = null;
		resolve?.();
	};
	const read = async () => {
		const decoder = new TextDecoder();
		for await (const chunk of open()) {
			partial += decoder.decode(chunk, { stream: true });
			let newline: number;
			while ((newline = partial.indexOf("\n")) !== -1) {
				lines.push(partial.slice(0, newline));
				partial = partial.slice(newline + 1);
			}
			wake();
		}
		partial += decoder.decode();
		if (partial !== "") lines.push(partial);
		partial = "";
		ended = true;
		wake();
	};
	return async (question) => {
		if (!started) {
			started = true;
			void read();
		}
		if (terminal) {
			lines.length = 0;
			partial = "";
		}
		write(question);
		while (lines.length === 0 && !ended) await new Promise<void>((resolve) => { waiting = resolve; });
		return lines.shift() ?? null;
	};
}

export function stdinPrompt(): (question: string) => Promise<string | null> {
	return linePrompt(() => Bun.stdin.stream(), (text) => { process.stdout.write(text); }, isatty(0));
}

/** The pinned engine build is what <home>/omo/current points at and its launcher exists. */
export function pinnedEngineReady(home: string, version = engine.pinnedVersion(), platform: string = process.platform): boolean {
	const current = join(home, "omo", "current");
	try {
		return readEngineLink(current, platform) === engineBuildId(version, manifestOf(version)) && existsSync(engineExecutable(current, platform));
	} catch {
		return false;
	}
}

function freeBytes(path: string): number {
	if (!existsSync(path) && dirname(path) !== path) return freeBytes(dirname(path));
	const { bavail, bsize } = statfsSync(path);
	return bavail * bsize;
}

/** PowerShell tells where the desktop is; its first start on a new PC can take this long while the antivirus program looks at it. */
const DESKTOP_MS = 30_000;

export function systemSetupDeps(zigminiVersion: string, env: Env = process.env): SetupDeps {
	const ctx = systemContext(env);
	return {
		platform: { platform: process.platform, arch: process.arch, bunVersion: Bun.version },
		env: ctx.env,
		paths: ctx.paths,
		bunPath: ctx.bunPath,
		installEngine: (options) => installEngine({ ...options, inUse: (id) => engineInUse(ctx, options.agentDir, id) }),
		gitReady: (home) => ownGitPath(home) !== null || gitWorks(ctx.env),
		ensureGit: async (request) => {
			await ensureGit({ ...request, env: ctx.env });
			useOwnGit(request.home);
		},
		freeBytes,
		engineReady: (home) => pinnedEngineReady(home),
		onboarding: startOnboarding,
		openUrl: async (url) => {
			try {
				return await Bun.spawn(openCommand(url), { stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true }).exited === 0;
			} catch {
				return false;
			}
		},
		onInterrupt: (handler) => {
			process.on("SIGINT", handler);
			process.on("SIGTERM", handler);
			return () => {
				process.off("SIGINT", handler);
				process.off("SIGTERM", handler);
			};
		},
		tempDir: tmpdir(),
		providerCount,
		addShortcut: () => addShortcut(ctx.paths.home, `http://127.0.0.1:${ctx.paths.ports.web}/`, () => desktopFolder(ctx.env, ctx.userHome, (command) => systemFirewallDeps("").run(command, DESKTOP_MS))),
		start: () => {
			const deps = systemDeps();
			// Read again: setup has written config.env since.
			const now = systemContext(env);
			const lang = resolveLanguage(now.paths.home, now.env);
			return startCommand({ ...deps, out: (text) => deps.out(localize(text, lang)), err: (text) => deps.err(localize(text, lang)) }, now);
		},
		prompt: stdinPrompt(),
		network: SYSTEM_NETWORK,
		tailscale: systemTailscale,
		firewall: systemFirewallDeps(ctx.paths.run),
		ping: async (url) => {
			// A Mac's gateway that ran with home Wi-Fi opens the app port for the domain saved just now when it is asked for the choice, and by itself
			// only within a minute. If it does not answer, the ping below reports that the domain leads nowhere.
			if (!isWindows()) await fetch(`http://127.0.0.1:${ctx.paths.ports.web}${ACCESS_PATH}`, { signal: AbortSignal.timeout(PING_TIMEOUT_MS) }).catch(() => null);
			return await pingAccess((target, init) => fetch(target, init), url, undefined, resolveLanguage(ctx.paths.home, ctx.env));
		},
		isDir: (path) => {
			try {
				return statSync(path).isDirectory();
			} catch {
				return false;
			}
		},
		randomToken: () => randomBytes(32).toString("hex"),
		installKind: installKind(),
		notice: () => loadNotice(),
		zigminiVersion,
		now: () => new Date(),
		out: (text) => { process.stdout.write(text); },
		err: (text) => { process.stderr.write(text); },
	};
}

export async function setupCommand(argv: readonly string[], deps: () => SetupDeps, usage: string): Promise<number> {
	const runtime = deps();
	const at = argv.indexOf("--lang");
	const requested = at < 0 ? undefined : argv[at + 1];
	const lang = isLanguage(requested) ? requested : resolveLanguage(runtime.paths.home, runtime.env);
	const options = parseSetupArgs(argv, lang);
	if (typeof options === "string") {
		process.stderr.write(`${options}\n\n${localize(usage, lang)}`);
		return EXIT_USAGE;
	}
	return await runSetup(options, runtime);
}
