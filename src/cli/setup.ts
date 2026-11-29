import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { isatty } from "node:tty";
import { dirname, join, resolve } from "node:path";
import { engine, ENGINE_PACKAGE } from "../engine/index.ts";
import { installEngine } from "../engine/install.ts";
import { ensureInstallRules, INSTALL_RULES_FILE } from "../agent-rules.ts";
import { ensureConsent, EXIT_DECLINED, loadNotice, type PermissionNotice } from "../consent/consent.ts";
import { type InstallKind, installKind } from "../runtime/install-kind.ts";
import { agentDir as defaultAgentDir, providerCount } from "../model-accounts.ts";
import type { Env, RuntimePaths } from "../runtime/paths.ts";
import { writeVoiceSetting } from "../voice-setting.ts";
import { parseConfigEnv, startCommand, systemContext, systemDeps } from "./launchd.ts";
import { isLanguage, LANGUAGE_QUESTION, type Language, localize, message, resolveLanguage, saveLanguage } from "./messages.ts";
import { SYSTEM_NETWORK, type Network } from "../enroll.ts";
import {
	ACCESS_CHOICES, type AccessChoice, type AccessRecord, appPortEnv, isAccessChoice, parseDomain, pingAccess, type PingResult, proxyGuide, readAccess,
	resolveAccess, systemTailscale, type TailscaleRun, writeAccess,
} from "./access.ts";

export { ACCESS_CHOICES, type AccessChoice };

/**
 * `zigmini setup` (plan Todo 10): one idempotent pass over the install steps. The platform, Bun, the engine
 * installer, launchd start and the terminal come in through `SetupDeps`, so tests drive the same code.
 */

export const MIN_BUN = [1, 4] as const;
export const PERMISSION_PRESET = "full-access";
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;

export interface SetupOptions {
	readonly nonInteractive: boolean;
	readonly acceptLicense: boolean;
	readonly engineOnly: boolean;
	readonly access?: AccessChoice;
	readonly domain?: string;
	readonly notionTokenFile?: string;
	readonly agentDir?: string;
	readonly lang?: Language;
}

export interface Platform { readonly platform: string; readonly arch: string; readonly bunVersion: string }

export interface SetupDeps {
	readonly lang?: Language;
	readonly platform: Platform;
	readonly env: Env;
	readonly paths: RuntimePaths;
	readonly bunPath: string;
	readonly installEngine: (options: { home: string; agentDir: string; acceptLicense: boolean; engineOnly: boolean; confirmLicense?: (summary: string, path: string) => Promise<boolean> }) => Promise<string>;
	readonly globalOmoVersion: () => Promise<string | null>;
	readonly installGlobalOmo: (version: string) => Promise<void>;
	/** The executable checked or installed above; injected installers may keep the plain omo command. */
	readonly globalOmoCommand?: () => string;
	readonly providerCount: (agent: string) => number;
	readonly start: () => Promise<number>;
	readonly prompt: (question: string) => Promise<string | null>;
	readonly network: Network;
	readonly tailscale: () => TailscaleRun;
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

const VALUE_FLAGS = { "--access": "access", "--domain": "domain", "--notion-token-file": "notionTokenFile", "--agent-dir": "agentDir", "--lang": "lang" } as const;
const BOOLEAN_FLAGS = { "--non-interactive": "nonInteractive", "--accept-license": "acceptLicense", "--engine-only": "engineOnly" } as const;

export function parseSetupArgs(argv: readonly string[], lang: Language = "en"): SetupOptions | string {
	const options: Record<string, string | boolean> = { nonInteractive: false, acceptLicense: false, engineOnly: false };
	for (let i = 0; i < argv.length; i++) {
		const flag = argv[i]!;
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
	if (platform.platform !== "darwin" || platform.arch !== "arm64") {
		return message(lang, "platform", { ...platform });
	}
	if (!bunAtLeast(platform.bunVersion)) return message(lang, "bunVersion", { min: MIN_BUN.join("."), version: platform.bunVersion });
	return null;
}

/** launchd does not see the shell PATH: Bun's folder first, then the shell's folders minus package and personal OMO folders (host/launchd/install.sh). */
export function servicePath(bunDir: string, shellPath: string, userHome: string, isDir: (path: string) => boolean): string {
	const folders: string[] = [bunDir];
	for (const dir of shellPath.split(":")) {
		if (dir === "" || dir.includes("/node_modules/") || dir === join(userHome, ".omo") || dir.startsWith(`${join(userHome, ".omo")}/`)) continue;
		if (folders.includes(dir) || !isDir(dir)) continue;
		folders.push(dir);
	}
	return folders.join(":");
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

/** Never throws: the engine's pinned launcher path (or the ZGW_OMO_BIN test candidate), whether or not it exists yet. */
export function loginHint(agent: string, home: string, bunPath: string, env: Env, lang: Language = "en"): string {
	const assignments = Object.entries(engine.env(agent)).map(([key, value]) => `${key}=${quote(value)}`).join(" ");
	const bin = env.ZGW_OMO_BIN || join(home, "omo", "current", "node_modules", ".bin", "omo");
	return message(lang, "loginHint", { command: `env ${assignments} ${quote(bunPath)} ${quote(bin)}` });
}

/** Login uses stock OMO; the gateway continues to use its separate, patched engine. */
export function stockOmoVersion(version = engine.pinnedVersion()): string {
	return version.replace(/-zgw(?:\.\d+)?$/, "");
}

async function loginStep(options: SetupOptions, deps: SetupDeps, agent: string, dedicated: boolean): Promise<void> {
	const lang = deps.lang ?? "en";
	const version = stockOmoVersion();
	let global = true;
	try {
		const current = await deps.globalOmoVersion();
		let install = current === null;
		if (current !== null && current !== version) {
			if (!options.nonInteractive) {
				const answer = await deps.prompt(message(lang, "globalOverwrite", { current, version }));
				install = answer?.trim().toLowerCase() === "y";
			}
			if (!install) deps.out(message(lang, "globalKeep", { current, version }));
		}
		if (install) await deps.installGlobalOmo(version);
		if (current === version || install) deps.out(message(lang, "globalDone", { version }));
	} catch (error) {
		global = false;
		deps.err(message(lang, "globalFailed", { error: error instanceof Error ? error.message : String(error) }));
	}
	let providers = deps.providerCount(agent);
	if (providers >= 1) {
		deps.out(message(lang, "providers", { count: providers }));
		return;
	}
	const command = quote(deps.globalOmoCommand?.() ?? "omo");
	const hint = global
		? message(lang, "loginHint", { command: dedicated ? `env OMO_CODING_AGENT_DIR=${quote(agent)} ${command}` : command })
		: loginHint(agent, deps.paths.home, deps.bunPath, deps.env, lang);
	deps.out(message(lang, "loginBlock", { hint }));
	if (options.nonInteractive) return;
	for (;;) {
		const answer = await deps.prompt(message(lang, "loginWait"));
		if (answer === null || answer.trim().toLowerCase() === "s") {
			deps.out(message(lang, "loginWarning"));
			return;
		}
		providers = deps.providerCount(agent);
		if (providers >= 1) {
			deps.out(message(lang, "providers", { count: providers }));
			return;
		}
		deps.out(message(lang, "loginPending"));
	}
}

function ensureDir(path: string, mode?: number): void {
	mkdirSync(path, { recursive: true });
	if (mode !== undefined) chmodSync(path, mode);
}

function writeSecret(path: string, value: string): void {
	writeFileSync(path, value, { mode: 0o600 });
	chmodSync(path, 0o600);
}

async function engineStep(options: SetupOptions, deps: SetupDeps): Promise<number> {
	const lang = deps.lang ?? "en";
	const confirmLicense = options.nonInteractive ? undefined : async (summary: string) => {
		deps.out(`${localize(summary, lang)}\n`);
		const answer = await deps.prompt(message(lang, "engineLicense"));
		return answer?.trim().toLowerCase() === "y";
	};
	try {
		// Findings 214-217: the candidate is checked against the store of the agent folder the bridge will use.
		const configFile = join(deps.paths.home, "config.env");
		const dedicated = options.agentDir ?? (existsSync(configFile) ? parseConfigEnv(readFileSync(configFile, "utf8")).ZGW_OMO_AGENT_DIR : undefined);
		const agentDir = dedicated ? resolve(dedicated) : defaultAgentDir(deps.env);
		const target = await deps.installEngine({ home: deps.paths.home, agentDir, acceptLicense: options.acceptLicense, engineOnly: options.engineOnly, confirmLicense });
		deps.out(message(lang, "engineDone", { target }));
		return 0;
	} catch (error) {
		const detail = localize(error instanceof Error ? error.message : String(error), lang);
		deps.err(detail === "engine_license_declined"
			? message(lang, "engineDeclined")
			: message(lang, "engineFailed", { error: detail }));
		return EXIT_FAILED;
	}
}

async function notionStep(options: SetupOptions, deps: SetupDeps): Promise<number> {
	const lang = deps.lang ?? "en";
	const file = deps.paths.notionTokenFile;
	let token: string | null = null;
	if (options.notionTokenFile !== undefined) {
		try {
			token = readFileSync(options.notionTokenFile, "utf8").trim();
		} catch {
			deps.err(message(lang, "notionFile", { path: options.notionTokenFile }));
			return EXIT_FAILED;
		}
	} else if (!options.nonInteractive && !existsSync(file)) {
		token = (await deps.prompt(message(lang, "notionPrompt")))?.trim() ?? "";
	}
	if (token) {
		ensureDir(dirname(file), 0o700);
		writeSecret(file, token);
	}
	deps.out(message(lang, "notionState", { state: message(lang, existsSync(file) ? "tokenOn" : "tokenOff") }));
	return 0;
}

/** The "외부 접속" step: a new choice is resolved and saved; without one, the saved choice is kept (or asked for interactively). */
async function accessStep(options: SetupOptions, deps: SetupDeps): Promise<AccessRecord | null | number> {
	const lang = deps.lang ?? "en";
	let choice = options.access;
	let domain = options.domain;
	if (choice === undefined) {
		const saved = readAccess(deps.paths.home);
		if (saved !== null && saved !== "invalid") {
			deps.out(message(lang, "accessSaved", { ...saved }));
			return saved;
		}
		if (options.nonInteractive) return null;
		const answer = (await deps.prompt(message(lang, "accessPrompt", { choices: ACCESS_CHOICES.join("/") })))?.trim() ?? "";
		if (answer === "") {
			deps.out(message(lang, "accessNone"));
			return null;
		}
		if (!isAccessChoice(answer)) {
			deps.err(message(lang, "accessInvalid", { choices: ACCESS_CHOICES.join(", "), answer }));
			return EXIT_USAGE;
		}
		choice = answer;
		if (choice === "domain") domain = (await deps.prompt(message(lang, "domainPrompt")))?.trim() ?? "";
	}
	const resolved = resolveAccess(choice, domain, deps.paths.ports.app, deps, lang);
	if (!resolved.ok) {
		deps.err(message(lang, "accessFailed", { error: resolved.message }));
		return EXIT_FAILED;
	}
	writeAccess(deps.paths.home, resolved.record);
	deps.out(message(lang, "accessDone", { ...resolved.record, port: deps.paths.ports.app }));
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
	deps.err(message(lang, "domainWarning", { url: access.url, detail: result.detail, guide: proxyGuide(access.url, deps.paths.ports.app, lang) }));
}

export async function runSetup(options: SetupOptions, deps: SetupDeps): Promise<number> {
	let lang = options.lang ?? resolveLanguage(deps.paths.home, deps.env);
	if (!options.nonInteractive && options.lang === undefined) {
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

	for (const dir of [paths.home, paths.data, paths.logs, paths.omo, paths.sessions]) ensureDir(dir);
	for (const dir of [paths.secrets, paths.run]) ensureDir(dir, 0o700);
	deps.out(message(lang, "home", { path: paths.home }));
	if (ensureInstallRules(paths.home)) deps.out(message(lang, "rules", { path: join(paths.home, INSTALL_RULES_FILE) }));

	if (!existsSync(paths.omoTokenFile)) writeSecret(paths.omoTokenFile, deps.randomToken());
	chmodSync(paths.omoTokenFile, 0o600);

	const engineCode = await engineStep(options, deps);
	if (engineCode !== 0) return engineCode;
	saveLanguage(paths.home, lang);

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
	await loginStep(options, deps, agent, Boolean(dedicated));

	const notionCode = await notionStep(options, deps);
	if (notionCode !== 0) return notionCode;

	const access = await accessStep(options, deps);
	if (typeof access === "number") return access;

	const updates: Record<string, string> = { ZGW_OMO_PERMISSION_PRESET: PERMISSION_PRESET };
	if (options.agentDir !== undefined) updates.ZGW_OMO_AGENT_DIR = agent;
	if (config.PATH === undefined) updates.PATH = servicePath(dirname(deps.bunPath), deps.env.PATH ?? "", deps.env.HOME || homedir(), deps.isDir);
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

export function systemSetupDeps(zigminiVersion: string, env: Env = process.env): SetupDeps {
	const ctx = systemContext(env);
	let globalBin: string | null = null;
	return {
		platform: { platform: process.platform, arch: process.arch, bunVersion: Bun.version },
		env,
		paths: ctx.paths,
		bunPath: ctx.bunPath,
		installEngine: (options) => installEngine(options),
		globalOmoVersion: async () => {
			const bin = env.BUN_INSTALL ? join(env.BUN_INSTALL, "bin/omo") : Bun.which("omo", { PATH: env.PATH });
			if (!bin || !existsSync(bin)) return null;
			const proc = Bun.spawn([ctx.bunPath, bin, "--version"], { env: { ...env }, stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(10_000) });
			const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
			const version = /^omo\s+(\S+)/.exec(stdout.trim())?.[1];
			if (code !== 0 || version === undefined) throw new Error(stderr.trim() || "global_omo_version_unknown");
			globalBin = bin;
			return version;
		},
		installGlobalOmo: async (version) => {
			const proc = Bun.spawn([ctx.bunPath, "add", "-g", `${ENGINE_PACKAGE}@${version}`], { env: { ...env }, stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(180_000) });
			const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
			if (code !== 0) throw new Error(stderr.trim() || stdout.trim() || `bun_add_exit_${code}`);
			globalBin = join(env.BUN_INSTALL || join(env.HOME || homedir(), ".bun"), "bin/omo");
		},
		globalOmoCommand: () => globalBin === null || Bun.which("omo", { PATH: env.PATH }) === globalBin ? "omo" : globalBin,
		providerCount,
		start: () => {
			const deps = systemDeps();
			const lang = resolveLanguage(ctx.paths.home, env);
			return startCommand({ ...deps, out: (text) => deps.out(localize(text, lang)), err: (text) => deps.err(localize(text, lang)) }, ctx);
		},
		prompt: stdinPrompt(),
		network: SYSTEM_NETWORK,
		tailscale: systemTailscale,
		ping: (url) => pingAccess((target, init) => fetch(target, init), url, undefined, resolveLanguage(ctx.paths.home, env)),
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
