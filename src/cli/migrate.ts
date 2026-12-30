import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { consentState, loadNotice, type PermissionNotice, readConsent } from "../consent/consent.ts";
import { engineOmo } from "../engine/build-id.ts";
import { installEngine } from "../engine/install.ts";
import { readEngineLink, setEngineLink } from "../runtime/engine-link.ts";
import { type Env, LEGACY_HOME, type RuntimePaths, runtimePaths } from "../runtime/paths.ts";
import { readVoiceSetting } from "../voice-setting.ts";
import { voiceLayout } from "../voice/install.ts";
import { HEALTH_REQUEST_MS } from "./launchd.ts";
import { ACCESS_CHOICES, type AccessChoice, mergeConfigEnv, servicePath } from "./setup.ts";

/**
 * `zigmini migrate` and `zigmini migrate-run` (plan Todo 30): move this Mac's Docker install (~/LEGACY_HOME) to a
 * host install by copying, never moving. The old gateway-data/ and secrets/ stay byte for byte; the OMO session folder
 * keeps its old absolute path because the DB stores it. Everything that touches the system comes in through deps.
 */

export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
export const STATE_FILE = "migrate-state.json";
export const RESULT_FILE = "migrate-result.json";
export const LEGACY_LABEL = "com.zigmini.gateway";
export const IDLE_POLL_MS = 10_000;
export const IDLE_MAX_MS = 60 * 60_000;
/** Bug 105: the old start.sh runs deploy.sh (unit tests, image build, up to 600 s health wait) before the old gateway is ready. */
export const ROLLBACK_WAIT_MS = 20 * 60_000;
export const OLD_NOT_READY = "옛 게이트웨이가 준비되지 않았습니다(health 200, omo ready)";
export const UNFINISHED_MESSAGE = "이전 시도가 끝나지 않았습니다. 결과를 확인하세요";
export const FINISHED_MESSAGE = "이전을 이미 한 번 실행했습니다. 다시 하려면 결과를 확인하고 상태 파일을 옮기세요";
/** Outcomes that changed nothing, so the one-shot job may run again (bug 102). */
export const RETRYABLE_OUTCOMES: readonly RunOutcome[] = ["not_idle", "refused"];
export const RUNNING_MESSAGE = "옛 게이트웨이가 실행 중입니다. 먼저 사용자 허가를 받고 ./stop.sh 로 멈추세요";
export const CONSENT_MESSAGE = "유효한 권한 동의 기록이 없습니다. 먼저 `zigmini consent`를 실행하세요";
/** Variables of the old shell that name old locations; the target home ignores them. */
export const LEGACY_PATH_VARIABLES = ["ZGW_HOME", "ZGW_DATA_DIR", "ZGW_TRANSCRIPT_DIR", "ZGW_MEDIA_DIR",
	"ZGW_VOICE_SETTING_FILE", "ZGW_OMO_TOKEN_FILE", "ZGW_OMO_SOCKET", "ZGW_OMO_SESSION_DIR"] as const;

export interface MigrateOptions {
	readonly from: string;
	readonly checkout: string;
	readonly dryRun: boolean;
	readonly acceptLicense: boolean;
}

export interface MigrateRunOptions extends MigrateOptions {
	readonly access?: AccessChoice;
	readonly domain?: string;
}

export interface MigrateDeps {
	/** The target (new) home's paths, built by `targetPaths`. */
	readonly paths: RuntimePaths;
	readonly env: Env;
	readonly userHome: string;
	readonly packageRoot: string;
	readonly uid: number;
	readonly pinnedEngine: string;
	/** The Bun binary; its folder leads the launchd PATH (bug 98). */
	readonly bunPath: string;
	readonly isDir: (path: string) => boolean;
	readonly notice: () => PermissionNotice;
	readonly dockerRunning: (checkout: string) => boolean;
	readonly portBusy: (port: number) => Promise<boolean>;
	/** EnvironmentVariables.PATH of the old com.zigmini.gateway plist, or null. */
	readonly legacyServicePath: (plist: string) => string | null;
	readonly which: (command: string) => string | null;
	readonly installEngine: (home: string) => Promise<string>;
	readonly now: () => Date;
	readonly out: (text: string) => void;
	readonly err: (text: string) => void;
}

export interface Health { readonly status: number; readonly busy: boolean | null; readonly omo?: string | null }

export interface MigrateRunDeps extends MigrateDeps {
	readonly health: () => Promise<Health | null>;
	readonly sleep: (ms: number) => Promise<void>;
	readonly clock: () => number;
	readonly idlePollMs: number;
	readonly idleMaxMs: number;
	/** How long the rollback waits for the old gateway (ROLLBACK_WAIT_MS). */
	readonly rollbackMaxMs: number;
	/** Runs a script of the old checkout (stop.sh, start.sh, host/launchd/*.sh); resolves to its exit code. */
	readonly runScript: (checkout: string, script: string, args: readonly string[]) => Promise<number>;
	/** Runs this package's CLI (setup, start, doctor, stop --uninstall); resolves to its exit code. */
	readonly zigmini: (args: readonly string[]) => Promise<number>;
	/** null when the adopted STT/TTS agents run and answer /health, else the problem. */
	readonly voiceCheck: () => Promise<string | null>;
	readonly enrollPing: (domain: string) => Promise<boolean>;
	/** Removes and boots out the one-shot launchd job that runs migrate-run; called last. */
	readonly selfCleanup: () => void;
}

export interface StepRecord { readonly name: string; readonly ok: boolean; readonly ms: number; readonly detail?: string }
export type RunOutcome = "migrated" | "rolled_back" | "rollback_failed" | "not_idle" | "refused";

function parseCommon(argv: readonly string[], userHome: string, extra: Readonly<Record<string, string>>): Record<string, string | boolean> | string {
	const options: Record<string, string | boolean> = { from: join(userHome, LEGACY_HOME), checkout: join(userHome, "Developer", "zigmini-gateway"), dryRun: false, acceptLicense: false };
	const values: Record<string, string> = { "--from": "from", "--checkout": "checkout", ...extra };
	for (let i = 0; i < argv.length; i++) {
		const flag = argv[i]!;
		if (flag === "--dry-run") { options.dryRun = true; continue; }
		if (flag === "--accept-license") { options.acceptLicense = true; continue; }
		if (!(flag in values)) return `알 수 없는 옵션: ${flag}`;
		const value = argv[i + 1];
		if (value === undefined || value === "" || value.startsWith("--")) return `${flag} 에 값이 필요합니다`;
		if (/[\0\n\r]/.test(value)) return `${flag} 값에 줄바꿈이나 NUL 문자를 쓸 수 없습니다`;
		options[values[flag]!] = value;
		i++;
	}
	options.from = resolve(options.from as string);
	options.checkout = resolve(options.checkout as string);
	return options;
}

export function parseMigrateArgs(argv: readonly string[], userHome: string): MigrateOptions | string {
	const options = parseCommon(argv, userHome, {});
	return typeof options === "string" ? options : options as unknown as MigrateOptions;
}

export function parseMigrateRunArgs(argv: readonly string[], userHome: string): MigrateRunOptions | string {
	const options = parseCommon(argv, userHome, { "--access": "access", "--domain": "domain" });
	if (typeof options === "string") return options;
	if (options.access !== undefined && !(ACCESS_CHOICES as readonly unknown[]).includes(options.access)) return `--access 는 ${ACCESS_CHOICES.join(", ")} 중 하나입니다`;
	if (options.domain !== undefined && options.access !== "domain") return "--domain 은 --access domain 과 함께 씁니다";
	if (options.access === "domain" && !/^https:\/\/[^\s/]+/.test(String(options.domain ?? ""))) return "--access domain 에는 --domain <https://주소> 가 필요합니다";
	// migrate-run always installs the engine when needed: its setup step accepts the license too (plan Todo 36 (e)).
	return { ...options, acceptLicense: true } as unknown as MigrateRunOptions;
}

/** The new home's paths: ZIGMINI_HOME or ~/.zigmini. The old shell's ZGW_HOME and per-path variables name the old install, so they are ignored. */
export function targetPaths(env: Env, exists: (path: string) => boolean = existsSync): RuntimePaths {
	const clean: Record<string, string | undefined> = { ...env };
	for (const name of LEGACY_PATH_VARIABLES) delete clean[name];
	return runtimePaths(clean, exists);
}

const VARIABLE = /\$\{([^${}:]*)(?::-([^${}]*))?\}/;

/**
 * `${NAME}`, `${NAME:-default}` (nested) like docker compose; an unset or empty name without a default is empty.
 * The innermost reference is replaced first; a replaced value's `$`, `{` and `}` are held as control characters (not
 * found in configuration values) so the value is not read again. An unclosed `${` stays literal.
 */
export function interpolate(text: string, env: Env): string {
	let result = text;
	for (let match = VARIABLE.exec(result); match !== null; match = VARIABLE.exec(result)) {
		const value = env[match[1]!] || (match[2] ?? "");
		result = result.slice(0, match.index) + value.replaceAll("$", "\0").replaceAll("{", "\x01").replaceAll("}", "\x02") + result.slice(match.index + match[0].length);
	}
	return result.replaceAll("\0", "$").replaceAll("\x01", "{").replaceAll("\x02", "}");
}

/** services.gateway.environment of compose.yaml as written (values not yet interpolated). */
export function composeEnvironment(yaml: string): Record<string, string> {
	const result: Record<string, string> = {};
	let section: "none" | "services" | "gateway" | "environment" = "none";
	let serviceIndent = Number.POSITIVE_INFINITY;
	let envIndent = Number.POSITIVE_INFINITY;
	for (const raw of yaml.split("\n")) {
		const line = raw.trim();
		if (line === "" || line.startsWith("#")) continue;
		const indent = raw.length - raw.trimStart().length;
		if (indent === 0) { section = line === "services:" ? "services" : "none"; continue; }
		if (section === "environment" && indent <= envIndent) section = "gateway";
		if (section === "gateway" && indent <= serviceIndent) section = "services";
		if (section === "services" && line === "gateway:") { section = "gateway"; serviceIndent = indent; continue; }
		if (section === "gateway" && line === "environment:") { section = "environment"; envIndent = indent; continue; }
		if (section !== "environment") continue;
		const entry = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
		if (entry !== null) result[entry[1]!] = entry[2]!.replace(/^(["'])(.*)\1$/, "$2");
	}
	return result;
}

function under(root: string, path: string): string | null {
	if (path === root) return "";
	return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : null;
}

/** A compose value as the host install needs it: container paths and host.docker.internal become host values; old data/secrets paths move to the new home. */
export function hostValue(value: string, from: string, paths: RuntimePaths): string {
	const swapped = value.replaceAll("host.docker.internal", "127.0.0.1");
	const moves: readonly [string, string][] = [["/data", paths.data], ["/run/secrets", paths.secrets],
		[join(from, "gateway-data"), paths.data], [join(from, "secrets"), paths.secrets]];
	for (const [root, target] of moves) {
		const rest = under(root, swapped);
		if (rest !== null) return rest === "" ? target : join(target, rest);
	}
	return swapped;
}

/** Everything config.env gets: the compose values first, then this Mac's values, which win. */
export function configUpdates(compose: Readonly<Record<string, string>>, options: MigrateOptions, deps: MigrateDeps): Record<string, string> {
	const env = { ...deps.env, HOME: deps.userHome };
	const updates: Record<string, string> = {};
	for (const [key, raw] of Object.entries(compose)) {
		const value = hostValue(interpolate(raw, env), options.from, deps.paths);
		if (value !== "") updates[key] = value;
	}
	const { ports } = deps.paths;
	Object.assign(updates, {
		ZGW_OMO_SESSION_DIR: join(options.from, "omo-agent", "sessions"),
		ZGW_PORT: String(ports.web),
		ZGW_LAN_PORT: String(ports.app),
		ZGW_LAN_HOST: deps.env.ZGW_LAN_BIND || "0.0.0.0",
		ZGW_OMO_PORT: String(ports.bridge),
		ZGW_STT_PORT: String(ports.stt),
		ZGW_TTS_PORT: String(ports.tts),
	});
	const path = deps.legacyServicePath(join(deps.userHome, "Library", "LaunchAgents", `${LEGACY_LABEL}.plist`));
	// Bug 98: the old plist PATH can hold personal folders; it goes through setup's launchd PATH rule.
	if (path) updates.PATH = servicePath(dirname(deps.bunPath), path, deps.userHome, deps.isDir);
	return updates;
}

export interface VoicePlan {
	readonly adopted: true;
	readonly from: string;
	readonly servers: readonly { name: "stt" | "tts"; label: string; port: number; command: readonly string[]; cwd: string; env: Readonly<Record<string, string>> }[];
	readonly models: readonly { server: "stt" | "tts"; id: string; location: string }[];
}

/** The STT (8787) and TTS (23245) servers voice_apply starts, as launchd agents setup registers. mlx-serve (23244) is not adopted. */
export function voicePlan(uv: string, from: string, deps: MigrateDeps): VoicePlan {
	const { ports, launchdPrefix } = deps.paths;
	return {
		adopted: true,
		from,
		servers: [
			{ name: "stt", label: `${launchdPrefix}.stt`, port: ports.stt, command: [uv, "run", "server.py"], cwd: join(deps.packageRoot, "host", "stt-server"), env: { STT_PORT: String(ports.stt) } },
			{ name: "tts", label: `${launchdPrefix}.tts`, port: ports.tts, command: [uv, "run", "server.py"], cwd: join(deps.packageRoot, "host", "tts-server"), env: { TTS_PORT: String(ports.tts) } },
		],
		models: [
			{ server: "stt", id: "mlx-community/whisper-large-v3-turbo", location: join(deps.userHome, ".cache", "huggingface", "hub") },
			{ server: "tts", id: "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit", location: join(deps.userHome, ".mlx-serve", "models", "mlx-community", "Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit") },
		],
	};
}

/** The engine folder `<from>/omo/current` points to, when it is based on the pinned OMO version. */
export function reusableEngine(from: string, pinned: string): string | null {
	const link = readEngineLink(join(from, "omo", "current"));
	if (link === null) return null;
	const target = basename(link);
	const folder = join(from, "omo", target);
	return existsSync(folder) && engineOmo(folder) === pinned ? target : null;
}

export function rollbackCommands(checkout: string): string[] {
	// install.sh's plist has RunAtLoad: registering it runs start.sh once, so start.sh is not run again (bug 105).
	return ["zigmini stop --uninstall", join(checkout, "host/launchd/install.sh"), join(checkout, "host/launchd/install-voice-watch.sh")];
}

/** A missing path is empty; a file where the data folder should be counts as data. */
function hasEntries(path: string): boolean {
	if (!existsSync(path)) return false;
	return !statSync(path).isDirectory() || readdirSync(path).length > 0;
}

/** Problems that stop migrate before it writes anything; empty when it may run. */
export async function preflight(options: MigrateOptions, deps: MigrateDeps): Promise<string[]> {
	const problems: string[] = [];
	const { paths } = deps;
	if (!existsSync(join(options.from, "gateway-data"))) problems.push(`옛 홈이 아닙니다(gateway-data 없음): ${options.from}`);
	if (under(options.from, paths.home) !== null || under(paths.home, options.from) !== null) problems.push(`새 홈(${paths.home})이 옛 홈과 겹칩니다. ZIGMINI_HOME 을 옛 홈 밖으로 정하세요`);
	if (hasEntries(paths.data)) problems.push(`새 홈에 이미 데이터가 있습니다: ${paths.data}`);
	if (!existsSync(join(options.checkout, "compose.yaml"))) problems.push(`compose.yaml 을 찾지 못했습니다: ${options.checkout} (--checkout)`);
	if (consentState(readConsent(paths.home), deps.notice()).kind !== "valid") problems.push(CONSENT_MESSAGE);
	const busy: number[] = [];
	for (const port of [paths.ports.web, paths.ports.app, paths.ports.bridge]) if (await deps.portBusy(port)) busy.push(port);
	if (deps.dockerRunning(options.checkout) || busy.length > 0) problems.push(`${RUNNING_MESSAGE}${busy.length > 0 ? ` (사용 중인 포트: ${busy.join(", ")})` : ""}`);
	return problems;
}

function copyTree(source: string, target: string): void {
	cpSync(source, target, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, errorOnExist: true, force: false });
}

export function integrity(file: string): string {
	const db = new Database(file);
	try {
		const rows = db.query("PRAGMA integrity_check").all() as { integrity_check: string }[];
		return rows.map((row) => row.integrity_check).join("; ");
	} finally {
		db.close();
	}
}

function linkCurrent(omoDir: string, target: string): void {
	const current = join(omoDir, "current");
	if (existsSync(current) && !lstatSync(current).isSymbolicLink()) throw new Error("engine_current_not_symlink");
	setEngineLink(current, target);
}

function printPlan(options: MigrateOptions, deps: MigrateDeps, updates: Readonly<Record<string, string>>, engineTarget: string | null): void {
	const { paths } = deps;
	deps.out(`이전 계획 (${options.from} → ${paths.home}, 옛 폴더는 바꾸지 않음)\n`);
	deps.out(`  1. 복사: ${join(options.from, "gateway-data")} → ${paths.data}, 복사본 PRAGMA integrity_check\n`);
	deps.out(`  2. 복사(권한 유지): ${join(options.from, "secrets")} → ${paths.secrets}\n`);
	deps.out(`  3. 설정: ${join(paths.home, "config.env")}\n`);
	for (const [key, value] of Object.entries(updates)) deps.out(`     ${key}=${value}\n`);
	deps.out(engineTarget === null
		? `  4. 엔진: 옛 엔진이 고정 버전 ${deps.pinnedEngine} 엔진이 아니라 설치기로 설치${options.acceptLicense ? "" : " (--accept-license 필요)"}\n`
		: `  4. 엔진: ${join(options.from, "omo", engineTarget)} 복사, current → ${engineTarget}\n`);
	deps.out(`  5. 음성 넘겨받기: voice-setting 유지, ${paths.launchdPrefix}.stt(${paths.ports.stt})·${paths.launchdPrefix}.tts(${paths.ports.tts}) 계획 → ${voiceLayout(paths.voice).migratePlan} (mlx-serve 23244는 넘겨받지 않음)\n`);
	deps.out(`  6. 되돌리기: ${rollbackCommands(options.checkout).join(" → ")}\n`);
}

/** `zigmini migrate`: preflight, then steps (1)~(6). On failure, what this run created in the new home is removed. */
export async function runMigrate(options: MigrateOptions, deps: MigrateDeps): Promise<number> {
	const { paths } = deps;
	const composeFile = join(options.checkout, "compose.yaml");
	const compose = existsSync(composeFile) ? composeEnvironment(readFileSync(composeFile, "utf8")) : {};
	const updates = configUpdates(compose, options, deps);
	const engineTarget = reusableEngine(options.from, deps.pinnedEngine);
	const problems = await preflight(options, deps);
	if (options.dryRun) {
		printPlan(options, deps, updates, engineTarget);
		deps.out(problems.length === 0 ? "사전 조건: 통과\n" : `사전 조건: 미통과\n${problems.map((problem) => `  - ${problem}\n`).join("")}`);
		return 0;
	}
	if (problems.length > 0) {
		deps.err(`이전하지 않았습니다.\n${problems.map((problem) => `  - ${problem}\n`).join("")}`);
		return EXIT_FAILED;
	}
	if (engineTarget === null && !options.acceptLicense) {
		deps.err(`옛 엔진은 고정 버전 ${deps.pinnedEngine} 엔진이 아닙니다. 설치하려면 --accept-license 를 붙이세요\n`);
		return EXIT_FAILED;
	}
	const created: string[] = [];
	const configFile = join(paths.home, "config.env");
	const configBefore = existsSync(configFile) ? readFileSync(configFile, "utf8") : null;
	try {
		mkdirSync(paths.home, { recursive: true });
		created.push(paths.data);
		copyTree(join(options.from, "gateway-data"), paths.data);
		const db = join(paths.data, "gateway.sqlite");
		if (!existsSync(db)) throw new Error(`옛 DB가 없습니다: ${join(options.from, "gateway-data", "gateway.sqlite")}`);
		const check = integrity(db);
		if (check !== "ok") throw new Error(`복사본 integrity_check 실패: ${check}`);
		deps.out(`1. 데이터 복사와 integrity_check: ok (${paths.data})\n`);

		if (existsSync(join(options.from, "secrets"))) {
			if (!existsSync(paths.secrets)) created.push(paths.secrets);
			copyTree(join(options.from, "secrets"), paths.secrets);
		}
		deps.out(`2. secrets 복사(권한 유지): ${paths.secrets}\n`);

		writeFileSync(configFile, mergeConfigEnv(configBefore ?? "", updates), { mode: 0o600 });
		chmodSync(configFile, 0o600);
		deps.out(`3. 설정: ${configFile} (${Object.keys(updates).length}개 값)\n`);

		mkdirSync(paths.omo, { recursive: true });
		if (engineTarget !== null) {
			for (const name of new Set([engineTarget, deps.pinnedEngine])) {
				const source = join(options.from, "omo", name);
				const target = join(paths.omo, name);
				if (!existsSync(source) || existsSync(target)) continue;
				created.push(target);
				copyTree(source, target);
			}
			linkCurrent(paths.omo, engineTarget);
			deps.out(`4. 엔진: ${engineTarget} 복사\n`);
		} else {
			deps.out(`4. 엔진: 설치기로 ${await deps.installEngine(paths.home)} 설치\n`);
		}

		const uv = deps.which("uv");
		if (uv === null) throw new Error("uv 를 PATH 에서 찾지 못했습니다(음성 서버 넘겨받기에 필요)");
		mkdirSync(paths.voice, { recursive: true });
		const plan = voicePlan(uv, options.from, deps);
		// Bug 679: the plan has its own file name. installed.json is the voice install's "finished" marker; a plan written
		// there made the gateway report voice as installed without uv, server files or models.
		const planFile = voiceLayout(paths.voice).migratePlan;
		writeFileSync(planFile, `${JSON.stringify(plan, null, "\t")}\n`);
		deps.out(`5. 음성 넘겨받기 계획: ${planFile} (음성 ${readVoiceSetting(paths.voiceSettingFile) ? "켜짐" : "꺼짐"} 유지)\n`);
	} catch (error) {
		for (const path of created.reverse()) if (existsSync(path)) rmSync(path, { recursive: true });
		if (configBefore === null) rmSync(configFile, { force: true });
		else writeFileSync(configFile, configBefore, { mode: 0o600 });
		deps.err(`이전 실패: ${error instanceof Error ? error.message : String(error)}\n새 홈에 만든 것을 지웠습니다. 옛 폴더는 그대로입니다.\n`);
		return EXIT_FAILED;
	}
	deps.out(`6. 이전을 마쳤습니다. 옛 폴더 ${options.from} 는 그대로입니다.\n   되돌리기: ${rollbackCommands(options.checkout).join(" → ")}\n   (이전 뒤 생긴 기록은 옛 DB에 없습니다)\n`);
	return 0;
}

/** Waits until /api/health reports busy:false, polling every `pollMs` for at most `maxMs`. */
export async function waitIdle(deps: Pick<MigrateRunDeps, "health" | "sleep" | "clock">, pollMs: number, maxMs: number): Promise<boolean> {
	const deadline = deps.clock() + maxMs;
	for (;;) {
		const health = await deps.health();
		if (health !== null && health.status === 200 && health.busy === false) return true;
		if (deps.clock() + pollMs > deadline) return false;
		await deps.sleep(pollMs);
	}
}

/** Waits until /api/health answers 200 with omo ready, polling every `pollMs` for at most `maxMs` (bug 105). */
export async function waitReady(deps: Pick<MigrateRunDeps, "health" | "sleep" | "clock">, pollMs: number, maxMs: number): Promise<boolean> {
	const deadline = deps.clock() + maxMs;
	for (;;) {
		const health = await deps.health();
		if (health !== null && health.status === 200 && health.omo === "ready") return true;
		if (deps.clock() + pollMs > deadline) return false;
		await deps.sleep(pollMs);
	}
}

interface RunState { readonly startedAt: string; done: boolean; outcome?: RunOutcome; readonly steps: StepRecord[] }

/** True when an earlier migrate-run left a state file without its done mark (an unreadable file counts as unfinished). */
export function unfinishedRun(home: string): boolean {
	const file = join(home, STATE_FILE);
	if (!existsSync(file)) return false;
	try {
		return (JSON.parse(readFileSync(file, "utf8")) as { done?: unknown }).done !== true;
	} catch {
		return true;
	}
}

/** The outcome of an earlier migrate-run that finished, or null when none finished (bug 102). */
export function finishedOutcome(home: string): RunOutcome | null {
	try {
		const state = JSON.parse(readFileSync(join(home, STATE_FILE), "utf8")) as { done?: unknown; outcome?: unknown };
		return state.done === true && typeof state.outcome === "string" ? state.outcome as RunOutcome : null;
	} catch {
		return null;
	}
}

function writeJson(file: string, value: unknown): void {
	mkdirSync(dirname(file), { recursive: true });
	const tmp = `${file}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
	renameSync(tmp, file);
}

/**
 * `zigmini migrate-run` (plan Todo 36 (a)~(h)): wait idle, stop the old install, back up, migrate, remove the old
 * launchd agents, set up, start and check. Any failure after the stop rolls back to the old install (g).
 */
export async function runMigrateRun(options: MigrateRunOptions, deps: MigrateRunDeps): Promise<number> {
	if (options.dryRun) {
		deps.out(`migrate-run 계획: 유휴 대기(${deps.idlePollMs / 1000}초마다, 최대 ${deps.idleMaxMs / 60_000}분) → ./stop.sh → gateway-data 백업 → migrate → 옛 launchd 해제 → zigmini setup → start·doctor·음성·접속 확인 → 실패하면 되돌리기(${rollbackCommands(options.checkout).join(" → ")})\n`);
		return await runMigrate(options, deps);
	}
	// Bug 102: the one-shot launchd job runs at every login while registered, so every exit path unregisters it.
	try {
		return await runOnce(options, deps);
	} finally {
		deps.selfCleanup();
	}
}

async function runOnce(options: MigrateRunOptions, deps: MigrateRunDeps): Promise<number> {
	const { paths } = deps;
	if (unfinishedRun(paths.home)) {
		deps.err(`${UNFINISHED_MESSAGE}: ${join(paths.home, STATE_FILE)}, ${join(paths.home, RESULT_FILE)}\n`);
		return EXIT_FAILED;
	}
	const previous = finishedOutcome(paths.home);
	if (previous !== null && !RETRYABLE_OUTCOMES.includes(previous)) {
		deps.err(`${FINISHED_MESSAGE} (${previous}): ${join(paths.home, STATE_FILE)}, ${join(paths.home, RESULT_FILE)}\n`);
		return EXIT_FAILED;
	}
	const state: RunState = { startedAt: deps.now().toISOString(), done: false, steps: [] };
	const finish = (outcome: RunOutcome, code: number): number => {
		state.done = true;
		state.outcome = outcome;
		writeJson(join(paths.home, STATE_FILE), state);
		writeJson(join(paths.home, RESULT_FILE), { outcome, rolledBack: outcome === "rolled_back" || outcome === "rollback_failed", startedAt: state.startedAt, finishedAt: deps.now().toISOString(), steps: state.steps });
		deps.out(`migrate-run 결과: ${outcome} (${join(paths.home, RESULT_FILE)})\n`);
		return code;
	};
	const step = async (name: string, action: () => Promise<string | null>): Promise<boolean> => {
		const started = deps.clock();
		let problem: string | null;
		try {
			problem = await action();
		} catch (error) {
			problem = error instanceof Error ? error.message : String(error);
		}
		state.steps.push({ name, ok: problem === null, ms: Math.round(deps.clock() - started), ...(problem === null ? {} : { detail: problem }) });
		writeJson(join(paths.home, STATE_FILE), state);
		deps.out(`${problem === null ? "통과" : "실패"}: ${name}${problem === null ? "" : ` - ${problem}`}\n`);
		return problem === null;
	};
	const exit = (code: number, what: string) => code === 0 ? null : `${what} 종료 코드 ${code}`;

	writeJson(join(paths.home, STATE_FILE), state);
	if (!await step("consent", async () => consentState(readConsent(paths.home), deps.notice()).kind === "valid" ? null : CONSENT_MESSAGE)) return finish("refused", EXIT_FAILED);
	if (!await step("idle", async () => await waitIdle(deps, deps.idlePollMs, deps.idleMaxMs) ? null : "not_idle")) return finish("not_idle", EXIT_FAILED);

	const stamp = deps.now().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
	const backup = join(dirname(options.from), `${basename(options.from)}-backup-${stamp}`);
	const forward: readonly [string, () => Promise<string | null>][] = [
		["stop_old", async () => exit(await deps.runScript(options.checkout, "stop.sh", []), "./stop.sh")],
		["backup", async () => { copyTree(join(options.from, "gateway-data"), join(backup, "gateway-data")); return null; }],
		["migrate", async () => exit(await runMigrate(options, deps), "zigmini migrate")],
		["uninstall_old_launchd", async () => exit(await deps.runScript(options.checkout, "host/launchd/install.sh", ["--uninstall"]), "install.sh --uninstall")
			?? exit(await deps.runScript(options.checkout, "host/launchd/install-voice-watch.sh", ["--uninstall"]), "install-voice-watch.sh --uninstall")],
		["setup", async () => exit(await deps.zigmini(["setup", "--non-interactive", "--accept-license", ...(options.access ? ["--access", options.access] : []),
			...(options.domain ? ["--domain", options.domain] : [])]), "zigmini setup")],
		["start", async () => exit(await deps.zigmini(["start"]), "zigmini start")],
		["doctor", async () => exit(await deps.zigmini(["doctor", "--json"]), "zigmini doctor --json")],
		["voice", async () => readVoiceSetting(paths.voiceSettingFile) ? await deps.voiceCheck() : null],
		["enroll_ping", async () => options.domain === undefined || await deps.enrollPing(options.domain) ? null : `${options.domain}/api/enroll/ping 응답 없음`],
	];
	for (const [name, action] of forward) {
		if (await step(name, action)) continue;
		const rolledBack = await step("rollback", async () => {
			const problems: string[] = [];
			const record = (problem: string | null) => { if (problem !== null) problems.push(problem); };
			record(exit(await deps.zigmini(["stop", "--uninstall"]), "zigmini stop --uninstall"));
			// Registering install.sh's plist (RunAtLoad) runs start.sh once; running it here too started it twice (bug 105).
			const installed = exit(await deps.runScript(options.checkout, "host/launchd/install.sh", []), "install.sh");
			record(installed);
			record(exit(await deps.runScript(options.checkout, "host/launchd/install-voice-watch.sh", []), "install-voice-watch.sh"));
			if (installed === null && !await waitReady(deps, deps.idlePollMs, deps.rollbackMaxMs)) problems.push(OLD_NOT_READY);
			return problems.length === 0 ? null : problems.join(", ");
		});
		return finish(rolledBack ? "rolled_back" : "rollback_failed", EXIT_FAILED);
	}
	return finish("migrated", 0);
}

function run(command: readonly string[], cwd?: string): { code: number; stdout: string } {
	try {
		const result = Bun.spawnSync([...command], { cwd, stdout: "pipe", stderr: "pipe", windowsHide: true });
		return { code: result.exitCode, stdout: result.stdout.toString() };
	} catch {
		return { code: 127, stdout: "" };
	}
}

async function inherit(command: readonly string[], cwd: string): Promise<number> {
	const child = Bun.spawn([...command], { cwd, stdout: "inherit", stderr: "inherit", stdin: "ignore", windowsHide: true });
	return await child.exited;
}

/**
 * The ports are the terminal's and not those of a config.env in the new home (systemContext): the old install, which migrate-run waits
 * for first, runs on them, and migrate then writes them to config.env for the new one.
 */
export function systemMigrateDeps(env: Env = process.env): MigrateDeps {
	const packageRoot = join(import.meta.dir, "../..");
	return {
		paths: targetPaths(env),
		env,
		userHome: env.HOME || homedir(),
		packageRoot,
		uid: process.getuid?.() ?? 501,
		pinnedEngine: (JSON.parse(readFileSync(join(packageRoot, "src/engine/compat.json"), "utf8")) as { omo: string }).omo,
		bunPath: process.execPath,
		isDir: (path) => {
			try {
				return statSync(path).isDirectory();
			} catch {
				return false;
			}
		},
		notice: () => loadNotice(),
		dockerRunning: (checkout) => {
			const out = run(["docker", "compose", "-f", join(checkout, "compose.yaml"), "ps", "-q", "gateway"], checkout);
			return out.code === 0 && out.stdout.trim() !== "";
		},
		portBusy: async (port) => {
			try {
				const socket = await Promise.race([
					Bun.connect({ hostname: "127.0.0.1", port, socket: { data() {} } }),
					Bun.sleep(2000).then(() => { throw new Error("connect_timeout"); }),
				]);
				socket.end();
				return true;
			} catch (error) {
				return error instanceof Error && error.message === "connect_timeout";
			}
		},
		legacyServicePath: (plist) => {
			if (!existsSync(plist)) return null;
			const out = run(["plutil", "-extract", "EnvironmentVariables.PATH", "raw", "-o", "-", plist]);
			return out.code === 0 && out.stdout.trim() !== "" ? out.stdout.trim() : null;
		},
		which: (command) => Bun.which(command),
		installEngine: (home) => installEngine({ home, acceptLicense: true }),
		now: () => new Date(),
		out: (text) => { process.stdout.write(text); },
		err: (text) => { process.stderr.write(text); },
	};
}

export function systemMigrateRunDeps(env: Env = process.env): MigrateRunDeps {
	const base = systemMigrateDeps(env);
	const label = `${base.paths.launchdPrefix}.migrate-once`;
	const webHealth = async (url: string): Promise<boolean> => {
		try {
			return (await fetch(url, { signal: AbortSignal.timeout(5000) })).status === 200;
		} catch {
			return false;
		}
	};
	return {
		...base,
		health: async () => {
			try {
				const response = await fetch(`http://127.0.0.1:${base.paths.ports.web}/api/health`, { signal: AbortSignal.timeout(HEALTH_REQUEST_MS) });
				const body = await response.json().catch(() => ({})) as { busy?: unknown; omo?: unknown };
				return { status: response.status, busy: typeof body.busy === "boolean" ? body.busy : null, omo: typeof body.omo === "string" ? body.omo : null };
			} catch {
				return null;
			}
		},
		sleep: (ms) => Bun.sleep(ms),
		clock: () => performance.now(),
		idlePollMs: IDLE_POLL_MS,
		idleMaxMs: IDLE_MAX_MS,
		rollbackMaxMs: ROLLBACK_WAIT_MS,
		runScript: (checkout, script, args) => inherit(["/bin/bash", join(checkout, script), ...args], checkout),
		zigmini: (args) => inherit([process.execPath, join(base.packageRoot, "src/cli/main.ts"), ...args], base.paths.home),
		voiceCheck: async () => {
			for (const name of ["stt", "tts"] as const) {
				const agent = `${base.paths.launchdPrefix}.${name}`;
				if (run(["launchctl", "print", `gui/${base.uid}/${agent}`]).code !== 0) return `${agent} 가 launchd 에 없습니다`;
				const port = base.paths.ports[name];
				if (!await webHealth(`http://127.0.0.1:${port}/health`)) return `127.0.0.1:${port}/health 가 200이 아닙니다`;
			}
			return null;
		},
		enrollPing: (domain) => webHealth(`${domain.replace(/\/$/, "")}/api/enroll/ping`),
		selfCleanup: () => {
			rmSync(join(base.userHome, "Library", "LaunchAgents", `${label}.plist`), { force: true });
			run(["launchctl", "bootout", `gui/${base.uid}/${label}`]);
		},
	};
}
