import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { engine } from "../engine/index.ts";
import { installEngine } from "../engine/install.ts";
import { ensureInstallRules, INSTALL_RULES_FILE } from "../agent-rules.ts";
import { DECLINED_MESSAGE, ensureConsent, EXIT_DECLINED, loadNotice, type PermissionNotice } from "../consent/consent.ts";
import { type InstallKind, installKind } from "../runtime/install-kind.ts";
import { agentDir as defaultAgentDir, providerCount } from "../model-accounts.ts";
import type { Env, RuntimePaths } from "../runtime/paths.ts";
import { writeVoiceSetting } from "../voice-setting.ts";
import { parseConfigEnv, startCommand, systemContext, systemDeps } from "./launchd.ts";
import { apkFailureLine, apkQr, enrollmentQr, pairFailureLine } from "./pair.ts";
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
}

export interface Platform { readonly platform: string; readonly arch: string; readonly bunVersion: string }

export interface SetupDeps {
	readonly platform: Platform;
	readonly env: Env;
	readonly paths: RuntimePaths;
	readonly bunPath: string;
	readonly installEngine: (options: { home: string; acceptLicense: boolean; engineOnly: boolean; confirmLicense?: (summary: string, path: string) => Promise<boolean> }) => Promise<string>;
	readonly start: () => Promise<number>;
	/** The phone enrollment QR text after the services are up (plan Todo 15); rejects when the gateway gives no token. */
	readonly enrollQr: () => Promise<string>;
	/** The app download QR shown before the enrollment QR (plan Todo 20); rejects when the gateway serves no APK. */
	readonly apkQr: () => Promise<string>;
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

const VALUE_FLAGS = { "--access": "access", "--domain": "domain", "--notion-token-file": "notionTokenFile", "--agent-dir": "agentDir" } as const;
const BOOLEAN_FLAGS = { "--non-interactive": "nonInteractive", "--accept-license": "acceptLicense", "--engine-only": "engineOnly" } as const;

export function parseSetupArgs(argv: readonly string[]): SetupOptions | string {
	const options: Record<string, string | boolean> = { nonInteractive: false, acceptLicense: false, engineOnly: false };
	for (let i = 0; i < argv.length; i++) {
		const flag = argv[i]!;
		if (flag in BOOLEAN_FLAGS) {
			options[BOOLEAN_FLAGS[flag as keyof typeof BOOLEAN_FLAGS]] = true;
			continue;
		}
		if (!(flag in VALUE_FLAGS)) return `알 수 없는 옵션: ${flag}`;
		const value = argv[i + 1];
		if (value === undefined || value === "" || value.startsWith("--")) return `${flag} 에 값이 필요합니다`;
		if (/[\0\n\r]/.test(value)) return `${flag} 값에 줄바꿈이나 NUL 문자를 쓸 수 없습니다`;
		options[VALUE_FLAGS[flag as keyof typeof VALUE_FLAGS]] = value;
		i++;
	}
	if (options.access !== undefined && !(ACCESS_CHOICES as readonly unknown[]).includes(options.access)) return `--access 는 ${ACCESS_CHOICES.join(", ")} 중 하나입니다`;
	if (options.domain !== undefined && options.access !== "domain") return "--domain 은 --access domain 과 함께 씁니다";
	if (options.access === "domain" && options.domain === undefined) return "--access domain 에는 --domain <https://주소> 가 필요합니다";
	if (typeof options.domain === "string") {
		const domain = parseDomain(options.domain);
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

export function platformProblem(platform: Platform): string | null {
	if (platform.platform !== "darwin" || platform.arch !== "arm64") {
		return `zigmini는 Apple Silicon(arm64) 맥에서만 동작합니다. (이 기기: ${platform.platform} ${platform.arch})`;
	}
	if (!bunAtLeast(platform.bunVersion)) return `zigmini에는 Bun ${MIN_BUN.join(".")} 이상이 필요합니다. (지금: ${platform.bunVersion}) \`bun upgrade\`로 올리세요.`;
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
export function loginHint(agent: string, home: string, bunPath: string, env: Env): string {
	const assignments = Object.entries(engine.env(agent)).map(([key, value]) => `${key}=${quote(value)}`).join(" ");
	const bin = env.ZGW_OMO_BIN || join(home, "omo", "current", "node_modules", ".bin", "omo");
	return `모델 계정에 로그인하세요: 터미널에서 \`env ${assignments} ${quote(bunPath)} ${quote(bin)}\`를 실행한 뒤 \`/login\`을 입력합니다.`;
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
	const confirmLicense = options.nonInteractive ? undefined : async (summary: string) => {
		deps.out(`${summary}\n`);
		const answer = await deps.prompt("엔진 라이선스에 동의하면 y를 입력하세요: ");
		return answer?.trim().toLowerCase() === "y";
	};
	try {
		const target = await deps.installEngine({ home: deps.paths.home, acceptLicense: options.acceptLicense, engineOnly: options.engineOnly, confirmLicense });
		deps.out(`엔진: ${target} 설치와 기본 동작 확인을 마쳤습니다.\n`);
		return 0;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		deps.err(message === "engine_license_declined"
			? "엔진 라이선스에 동의하지 않아 설치를 멈췄습니다. 비대화 설치는 --accept-license 가 필요합니다.\n"
			: `엔진 설치 실패: ${message}\n`);
		return EXIT_FAILED;
	}
}

async function notionStep(options: SetupOptions, deps: SetupDeps): Promise<number> {
	const file = deps.paths.notionTokenFile;
	let token: string | null = null;
	if (options.notionTokenFile !== undefined) {
		try {
			token = readFileSync(options.notionTokenFile, "utf8").trim();
		} catch {
			deps.err(`Notion 토큰 파일을 읽지 못했습니다: ${options.notionTokenFile}\n`);
			return EXIT_FAILED;
		}
	} else if (!options.nonInteractive && !existsSync(file)) {
		token = (await deps.prompt("Notion 토큰(비우면 일정 기능 꺼짐): "))?.trim() ?? "";
	}
	if (token) {
		ensureDir(dirname(file), 0o700);
		writeSecret(file, token);
	}
	deps.out(`Notion 일정: ${existsSync(file) ? "켜짐(토큰 있음)" : "꺼짐(토큰 없음)"}\n`);
	return 0;
}

/** The "외부 접속" step: a new choice is resolved and saved; without one, the saved choice is kept (or asked for interactively). */
async function accessStep(options: SetupOptions, deps: SetupDeps): Promise<AccessRecord | null | number> {
	let choice = options.access;
	let domain = options.domain;
	if (choice === undefined) {
		const saved = readAccess(deps.paths.home);
		if (saved !== null && saved !== "invalid") {
			deps.out(`외부 접속: ${saved.choice} ${saved.url} (바꾸려면 --access)\n`);
			return saved;
		}
		if (options.nonInteractive) return null;
		const answer = (await deps.prompt(`외부 접속을 고르세요 [${ACCESS_CHOICES.join("/")}, 비우면 맥 안에서만]: `))?.trim() ?? "";
		if (answer === "") {
			deps.out("외부 접속: 고르지 않음(웹은 맥 안에서만 엽니다. 폰은 나중에 `zigmini setup --access`로 엽니다)\n");
			return null;
		}
		if (!isAccessChoice(answer)) {
			deps.err(`외부 접속은 ${ACCESS_CHOICES.join(", ")} 중 하나입니다: ${answer}\n`);
			return EXIT_USAGE;
		}
		choice = answer;
		if (choice === "domain") domain = (await deps.prompt("자기 도메인 주소(https://...): "))?.trim() ?? "";
	}
	const resolved = resolveAccess(choice, domain, deps.paths.ports.app, deps);
	if (!resolved.ok) {
		deps.err(`외부 접속을 정하지 못했습니다.\n${resolved.message}\n`);
		return EXIT_FAILED;
	}
	writeAccess(deps.paths.home, resolved.record);
	deps.out(`외부 접속: ${resolved.record.choice} ${resolved.record.url} (앱 포트 ${deps.paths.ports.app}, 폰 등록 QR이 이 주소를 씁니다)\n`);
	return resolved.record;
}

/** A domain is checked only once the services are up; a failure keeps the install and points at the proxy and doctor. */
async function domainCheckStep(access: AccessRecord | null, deps: SetupDeps): Promise<void> {
	if (access?.choice !== "domain") return;
	const result = await deps.ping(access.url);
	if (result.ok) {
		deps.out(`외부 접속 확인: ${access.url}/api/enroll/ping 응답 정상\n`);
		return;
	}
	deps.err(`경고: ${access.url} 에서 게이트웨이에 닿지 못했습니다(${result.detail}). 설치는 그대로 두었습니다.\n${proxyGuide(access.url, deps.paths.ports.app)}\n`);
}

export async function runSetup(options: SetupOptions, deps: SetupDeps): Promise<number> {
	const problem = platformProblem(deps.platform);
	if (problem !== null) {
		deps.err(`${problem}\n`);
		return EXIT_USAGE;
	}
	const { paths } = deps;
	const consent = { home: paths.home, kind: deps.installKind, notice: deps.notice, zigminiVersion: deps.zigminiVersion, now: deps.now };
	if (!await ensureConsent(consent, deps)) {
		deps.err(`${DECLINED_MESSAGE}\n`);
		return EXIT_DECLINED;
	}
	if (options.engineOnly) {
		ensureDir(paths.omo);
		return await engineStep(options, deps);
	}

	for (const dir of [paths.home, paths.data, paths.logs, paths.omo, paths.sessions]) ensureDir(dir);
	for (const dir of [paths.secrets, paths.run]) ensureDir(dir, 0o700);
	deps.out(`홈 폴더: ${paths.home}\n`);
	if (ensureInstallRules(paths.home)) deps.out(`이 설치의 규칙 파일: ${join(paths.home, INSTALL_RULES_FILE)} (비어 있음)\n`);

	if (!existsSync(paths.omoTokenFile)) writeSecret(paths.omoTokenFile, deps.randomToken());
	chmodSync(paths.omoTokenFile, 0o600);

	const engineCode = await engineStep(options, deps);
	if (engineCode !== 0) return engineCode;

	const configFile = join(paths.home, "config.env");
	const text = existsSync(configFile) ? readFileSync(configFile, "utf8") : "";
	let config: Record<string, string>;
	try {
		config = parseConfigEnv(text);
	} catch (error) {
		deps.err(`${(error as Error).message}\n`);
		return EXIT_FAILED;
	}

	const dedicated = options.agentDir ?? config.ZGW_OMO_AGENT_DIR;
	const agent = dedicated ? resolve(dedicated) : defaultAgentDir(deps.env);
	if (options.agentDir !== undefined) ensureDir(agent, 0o700);
	deps.out(`에이전트 폴더: ${agent}${dedicated ? " (전용)" : " (공유)"}\n`);
	const providers = providerCount(agent);
	deps.out(providers > 0 ? `모델 계정: 로그인됨(제공자 ${providers}개)\n` : `${loginHint(agent, paths.home, deps.bunPath, deps.env)}\n`);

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
	deps.out(`음성: ${readFileSync(paths.voiceSettingFile, "utf8").trim() === "off" ? "꺼짐" : "켜짐"} (웹·앱 설정에서 바꿉니다)\n`);

	const started = await deps.start();
	if (started !== 0) {
		deps.err(`서비스 시작에 실패했습니다. \`zigmini status\`와 로그 폴더 ${paths.logs}를 확인하세요.\n`);
		return started;
	}
	deps.out(`설치를 마쳤습니다.\n  웹: http://127.0.0.1:${paths.ports.web}\n  상태 확인: zigmini status\n  멈추기: zigmini stop\n`);
	await domainCheckStep(access, deps);
	await enrollStep(deps);
	return 0;
}

/**
 * The last step: the app download QR, then the phone enrollment QR. The services are already up, so a failure here is a
 * hint, not a failed setup.
 */
async function enrollStep(deps: SetupDeps): Promise<void> {
	try {
		deps.out(`\n${await deps.apkQr()}`);
	} catch (error) {
		deps.out(`${apkFailureLine(error)} 게이트웨이가 준비되면 \`zigmini pair --apk\`로 다시 만듭니다.\n`);
	}
	try {
		deps.out(`\n${await deps.enrollQr()}`);
	} catch (error) {
		deps.out(`${pairFailureLine(error)} 게이트웨이가 준비되면 \`zigmini pair\`로 다시 만듭니다.\n`);
	}
}

async function* stdinLines(): AsyncGenerator<string> {
	let buffered = "";
	for await (const chunk of Bun.stdin.stream()) {
		buffered += new TextDecoder().decode(chunk);
		let newline: number;
		while ((newline = buffered.indexOf("\n")) !== -1) {
			yield buffered.slice(0, newline);
			buffered = buffered.slice(newline + 1);
		}
	}
	if (buffered !== "") yield buffered;
}

export function stdinPrompt(): (question: string) => Promise<string | null> {
	const lines = stdinLines();
	return async (question) => {
		process.stdout.write(question);
		const next = await lines.next();
		return next.done ? null : next.value;
	};
}

export function systemSetupDeps(zigminiVersion: string, env: Env = process.env): SetupDeps {
	const ctx = systemContext(env);
	return {
		platform: { platform: process.platform, arch: process.arch, bunVersion: Bun.version },
		env,
		paths: ctx.paths,
		bunPath: ctx.bunPath,
		installEngine: (options) => installEngine(options),
		start: () => startCommand(systemDeps(), ctx),
		enrollQr: () => enrollmentQr((url, init) => fetch(url, init), ctx.paths.ports.web, Date.now),
		apkQr: () => apkQr((url, init) => fetch(url, init), ctx.paths.ports.web, Date.now),
		prompt: stdinPrompt(),
		network: SYSTEM_NETWORK,
		tailscale: systemTailscale,
		ping: (url) => pingAccess((target, init) => fetch(target, init), url),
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
	const options = parseSetupArgs(argv);
	if (typeof options === "string") {
		process.stderr.write(`${options}\n\n${usage}`);
		return EXIT_USAGE;
	}
	return await runSetup(options, deps());
}
