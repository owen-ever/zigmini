#!/usr/bin/env bun
// Isolated fresh-install check (npm distribution plan, Todo 32). It builds QA tarballs of the committed tree (HEAD),
// follows the install order of the public setup guide (docs/setup.md) in a throwaway account-like home, and checks the installed gateway end to end:
// Bun install and PATH, `bun add -g`, consent decline and accept, setup, health, doctor, QR enrollment, APK download,
// `/usage`, an update N -> N+1, a failing update that rolls back, the GC report, and `zigmini stop --uninstall`.
// Isolation: temp HOME, ZIGMINI_HOME, BUN_INSTALL and TMPDIR under ~/.zigmini/qa/zigmini-qa-32-<id> (QA_ROOT; never /tmp, the
// OS temp folder or the production files of ~/.zigmini; cleanup deletes the run folder and keeps its
// conversations and token usage in ~/.zigmini/qa/records), ports 18640-18645, launchd labels
// com.zigmini.qa-32.<id>.*, a fake model and a fake agent folder. It never touches the user's home, Bun or launchd jobs.
// Bug 396: the setup guide steps install Bun in the temp home only to check those steps. Every zigmini command after them
// runs with the service Bun: the Bun that the production updater's launchd plist runs (chooseServiceBun), so the launchd
// jobs (gateway, bridge, updater, and the engines they start) run a binary that macOS already allowed. macOS TCC keeps the
// network volume consent per binary path; the run folder's Bun was a new path every run, so every run asked again, and
// an unanswered prompt blocked the run.
// Every step prints one line and lands in the result JSON. `--cleanup <id>` removes what a killed run left behind.
// Improvement 393: `--release-gate --candidate <tgz>` is the pre-publish check that scripts/release-publish.ts runs before
// `npm publish`. It installs the candidate tarball in a clean isolated account (setup, health omo ready, same version),
// then installs the previous good npm version the same way and updates it to the candidate with `zigmini update` (the
// generation handoff); the update passes only when the new version comes up with omo ready and nothing rolled back.
// Plan web-onboarding-login todo 11: the release gate also runs the page path (scenario "page") in its own isolated account: an
// agent folder without the pre-written fake key that loads test/fixtures/fake-oauth-provider.ts as an extension (so /api/health
// accounts.ready starts false), `zigmini setup --no-open` driven through the printed setup page URL (decline: exit 3 and no install
// home; then agree, license, engine install, start), the gateway /setup page, a key for zgw-fake-key through /api/accounts/key,
// and accounts.ready true. The stdin path (scenario "fresh") is unchanged.
// Exit codes: 0 every step passed (and the cleanup is clean), 1 a step failed, 2 usage error.
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseApkManifest, type ApkManifest } from "../src/app-download.ts";
import { agentLabel, parseConfigEnv, plistPath } from "../src/cli/launchd.ts";
import { SETUP_COOKIE, SETUP_HEADER } from "../src/cli/onboarding-server.ts";
import { bunAtLeast, mergeConfigEnv } from "../src/cli/setup.ts";
import { DEFAULT_LAUNCHD_PREFIX } from "../src/runtime/paths.ts";
import { CONSENT_QUESTION, CONSENT_WORD, EXIT_DECLINED } from "../src/consent/consent.ts";
import { compareVersions, parseVersion, registryUrl } from "../src/update/check.ts";
import { tarEntry } from "../src/update/target.ts";
import { DOCUMENT_ASSET_DIR, findDocumentPackViolations, findEnginePackViolations, findPackViolations, probeDocumentDir, readEnginePackageFiles } from "./package-shape.ts";
import { tildeHome } from "../src/security/terms.ts";
import { gradleVersion } from "./release-pack.ts";
import { readAppIdentity, trustOnly } from "../src/app-tls.ts";

export const TODO = 32;
export const DIR_PREFIX = "zigmini-qa-32-";
export const LABEL_ROOT = "com.zigmini.qa-32";
/** Every run folder lives here (operator decision 2026-11-20): not /tmp, not the OS temp folder, not a protected folder. */
export const QA_ROOT = join(homedir(), ".zigmini", "qa");
export const PORT_BASE = 18640;
export const PORT_LIMIT = 18660;
export const PRODUCTION_PORTS: readonly number[] = [8700, 8701, 18990, 8787, 23244, 23245];
export const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
export const ALLOWED_ZGW = ["ZGW_PORT", "ZGW_LAN_PORT", "ZGW_LAN_TLS_PORT", "ZGW_OMO_PORT", "ZGW_STT_PORT", "ZGW_TTS_PORT"] as const;
/** Setup guide (docs/setup.md) install step 5: appends the lines the Bun installer writes; when ~/.zshrc is missing, it creates the file. */
export const ZSHRC_BUN_APPEND = `printf '\\n# bun\\nexport BUN_INSTALL="$HOME/.bun"\\nexport PATH="$BUN_INSTALL/bin:$PATH"\\n' >> ~/.zshrc`;
export const APP_USER_AGENT = "zigmini-android/qa-32";
export const BROKEN_MAIN = "throw new Error(\"zigmini qa-32: broken build for the rollback check\");\n";
export const EXIT_OK = 0;
export const EXIT_FAILED = 1;
export const EXIT_USAGE = 2;
export const USAGE = `사용법:
  bun scripts/fresh-install-check.ts [--apk <파일>] [--with-voice] [--out <결과 JSON>]
  bun scripts/fresh-install-check.ts --from-registry <버전> [--with-voice] [--out <결과 JSON>]
  bun scripts/fresh-install-check.ts --release-gate --candidate <tgz> [--out <결과 JSON>]
  bun scripts/fresh-install-check.ts --schema-update --baseline-package <tgz> --candidate-package <tgz> --baseline-engine <dir> --candidate-engine <dir> --out <JSON>
  bun scripts/fresh-install-check.ts --cleanup <id>`;

const MINUTE = 60_000;

export type Options =
	| { readonly mode: "run"; readonly withVoice: boolean; readonly apk: string | null; readonly fromRegistry: string | null; readonly out: string | null }
	| SchemaUpdateOptions
	| ReleaseGateOptions
	| { readonly mode: "cleanup"; readonly id: string };

export interface ReleaseGateOptions { readonly mode: "release-gate"; readonly candidate: string; readonly out: string | null }

/** The release gate's scenarios, each in its own isolated account: the stdin setup, the setup page, and the update from the baseline. */
export const GATE_SCENARIOS = ["fresh", "page", "update"] as const;
export type GateScenarioName = typeof GATE_SCENARIOS[number];

/** Improvement 393: published versions known to be broken, each with its bug; the update check never starts from them. */
export const BROKEN_VERSIONS_FILE = "scripts/release-broken-versions.json";
export const GATE_EVIDENCE_DIR = ".omo/evidence/release-gate";
/** What the old `zigmini update` prints before it reads an answer (src/update/cli.ts): the consent word and the schema `y`. */
export const UPDATE_PROMPTS: readonly { readonly name: string; readonly match: string; readonly answer: string }[] = [
	{ name: "consent", match: CONSENT_QUESTION, answer: CONSENT_WORD },
	{ name: "schema", match: "계속하려면 y를 입력하세요", answer: "y" },
];

export function parseReleaseGateArgs(argv: readonly string[]): ReleaseGateOptions | string {
	let candidate: string | null = null;
	let out: string | null = null;
	for (let i = 1; i < argv.length; i += 2) {
		const name = argv[i];
		const value = argv[i + 1];
		if (name !== "--candidate" && name !== "--out") return `알 수 없는 옵션: ${String(name)}`;
		if (value === undefined || value === "" || value.startsWith("--")) return `${name} 에 값이 필요합니다`;
		if (name === "--candidate") candidate = value;
		else out = value;
	}
	if (candidate === null) return "--release-gate 에는 --candidate <tgz> 가 필요합니다";
	return { mode: "release-gate", candidate, out };
}

/** `{ "<version>": "<bug and reason>" }`; a string is the reason the file is not valid. */
export function parseBrokenVersions(text: string): Readonly<Record<string, string>> | string {
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return "broken_versions_not_json";
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return "broken_versions_not_object";
	for (const [version, reason] of Object.entries(parsed)) {
		if (parseVersion(version) === null) return `broken_versions_bad_version: ${version}`;
		if (typeof reason !== "string" || reason.trim() === "") return `broken_versions_no_reason: ${version}`;
	}
	return parsed as Record<string, string>;
}

export interface BaselineChoice {
	readonly version: string;
	readonly latest: string;
	readonly skipped: readonly { readonly version: string; readonly reason: string }[];
}

/**
 * The previous good version the update check starts from (improvement 393): walk the published versions down from the
 * `latest` dist-tag, keep only versions lower than the candidate, and take the first one not in the broken list.
 * A string is the reason no baseline exists.
 */
export function chooseBaseline(candidate: string, doc: unknown, broken: Readonly<Record<string, string>>): BaselineChoice | string {
	if (parseVersion(candidate) === null) return `candidate_version_invalid: ${candidate}`;
	const record = typeof doc === "object" && doc !== null ? doc as { "dist-tags"?: { latest?: unknown }; versions?: unknown } : {};
	const latest = record["dist-tags"]?.latest;
	if (typeof latest !== "string" || parseVersion(latest) === null) return "registry_latest_missing";
	const published = typeof record.versions === "object" && record.versions !== null ? Object.keys(record.versions) : [];
	const below = published
		.filter((version) => compareVersions(version, latest) !== null && compareVersions(version, latest)! <= 0 && compareVersions(version, candidate) === -1)
		.sort((a, b) => compareVersions(b, a)!);
	const skipped: { version: string; reason: string }[] = [];
	for (const version of below) {
		const reason = broken[version];
		if (reason === undefined) return { version, latest, skipped };
		skipped.push({ version, reason });
	}
	return `baseline_missing: latest ${latest}, 후보 ${below.length}개가 모두 고장 목록에 있거나 검사할 버전 ${candidate}보다 낮은 버전이 없습니다`;
}

/** The answer for a prompt the update output shows more often than it was answered, or null. */
export function promptAnswer(output: string, answered: readonly string[]): { readonly name: string; readonly answer: string } | null {
	for (const prompt of UPDATE_PROMPTS) {
		const seen = output.split(prompt.match).length - 1;
		const done = answered.filter((name) => name === prompt.name).length;
		if (seen > done) return { name: prompt.name, answer: prompt.answer };
	}
	return null;
}

export interface SchemaUpdateOptions {
	readonly mode: "schema-update";
	readonly baselinePackage: string;
	readonly candidatePackage: string;
	readonly baselineEngine: string;
	readonly candidateEngine: string;
	readonly out: string;
}

export function parseSchemaUpdateArgs(argv: readonly string[]): SchemaUpdateOptions | string {
	const values = new Map<string, string>();
	const names = ["--baseline-package", "--candidate-package", "--baseline-engine", "--candidate-engine", "--out"];
	for (let index = 1; index < argv.length; index += 2) {
		const name = argv[index];
		const value = argv[index + 1];
		if (name === undefined || !names.includes(name) || values.has(name)) return "schema_update_unknown_or_duplicate_option";
		if (value === undefined || value === "" || value.startsWith("--")) return "schema_update_missing_value";
		values.set(name, value);
	}
	const baselinePackage = values.get("--baseline-package");
	const candidatePackage = values.get("--candidate-package");
	const baselineEngine = values.get("--baseline-engine");
	const candidateEngine = values.get("--candidate-engine");
	const out = values.get("--out");
	if (!baselinePackage || !candidatePackage || !baselineEngine || !candidateEngine || !out) return "schema_update_explicit_inputs_required";
	return { mode: "schema-update", baselinePackage, candidatePackage, baselineEngine, candidateEngine, out };
}

export interface Ports { readonly web: number; readonly app: number; readonly appTls: number; readonly bridge: number; readonly stt: number; readonly tts: number; readonly model: number }

export interface Layout {
	readonly id: string;
	readonly root: string;
	readonly home: string;
	readonly zigminiHome: string;
	readonly agentDir: string;
	readonly bunInstall: string;
	readonly work: string;
	readonly launchAgents: string;
	readonly labelPrefix: string;
	readonly ports: Ports;
}

export type StepStatus = "pass" | "fail" | "skip";

export interface StepResult {
	readonly name: string;
	readonly status: StepStatus;
	readonly ms: number;
	readonly detail: string;
}

export interface CleanupState {
	readonly labels: readonly string[];
	readonly plists: readonly string[];
	readonly processes: readonly string[];
	readonly ports: readonly number[];
	readonly dirs: readonly string[];
}

export function isRunId(id: string): boolean {
	return /^\d{14}$/.test(id);
}

/** UTC yyyymmddhhmmss: digits only, so it is safe in paths, labels and versions. */
export function makeRunId(now: Date): string {
	return now.toISOString().replace(/\D/g, "").slice(0, 14);
}

export function parseArgs(argv: readonly string[]): Options | string {
	if (argv[0] === "--schema-update") return parseSchemaUpdateArgs(argv);
	if (argv[0] === "--release-gate") return parseReleaseGateArgs(argv);
	if (argv[0] === "--cleanup") {
		if (argv.length !== 2) return "--cleanup 에는 실행 id 하나만 줍니다";
		const id = argv[1]!;
		return isRunId(id) ? { mode: "cleanup", id } : `실행 id 형식(RUN_ID 줄의 숫자)이 아닙니다: ${id}`;
	}
	let withVoice = false;
	let apk: string | null = null;
	let fromRegistry: string | null = null;
	let out: string | null = null;
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i]!;
		if (arg === "--with-voice") {
			withVoice = true;
			continue;
		}
		if (arg !== "--apk" && arg !== "--from-registry" && arg !== "--out") return `알 수 없는 옵션: ${arg}`;
		const value = argv[i + 1];
		if (value === undefined || value === "" || value.startsWith("--")) return `${arg} 에 값이 필요합니다`;
		if (arg === "--apk") apk = value;
		else if (arg === "--from-registry") fromRegistry = value;
		else out = value;
		i++;
	}
	if (fromRegistry !== null && parseVersion(fromRegistry) === null) return `--from-registry 에는 버전이 필요합니다: ${fromRegistry}`;
	if (fromRegistry !== null && apk !== null) return "--apk 는 --from-registry 와 함께 쓰지 않습니다(레지스트리 패키지의 APK를 씁니다)";
	return { mode: "run", withVoice, apk, fromRegistry, out };
}

export function layout(id: string, qaRoot: string = QA_ROOT): Layout {
	const root = join(qaRoot, `${DIR_PREFIX}${id}`);
	const home = join(root, "home");
	return {
		id,
		root,
		home,
		zigminiHome: join(home, ".zigmini"),
		agentDir: join(home, ".omo", "agent"),
		bunInstall: join(home, ".bun"),
		work: join(root, "work"),
		launchAgents: join(home, "Library", "LaunchAgents"),
		labelPrefix: `${LABEL_ROOT}.${id}`,
		// appTls is app + 1, the default: an update started by an older version does not hand ZGW_LAN_TLS_PORT on. authGatePort is + 6.
		ports: { web: PORT_BASE, app: PORT_BASE + 7, appTls: PORT_BASE + 8, bridge: PORT_BASE + 2, stt: PORT_BASE + 3, tts: PORT_BASE + 4, model: PORT_BASE + 5 },
	};
}

/** N, N+1 and a failing N+2: prerelease identifiers compare numerically, so they sort in this order. */
export function qaVersions(id: string): { readonly base: string; readonly next: string; readonly broken: string } {
	return { base: `0.0.0-qa.${id}.1`, next: `0.0.0-qa.${id}.2`, broken: `0.0.0-qa.${id}.3` };
}

/**
 * The environment of a "new terminal" in the isolated account: built from nothing, so no ZGW_HOME (which points at the
 * production home on this Mac), no Homebrew node/npm and no user Bun leak in. BUN_INSTALL and the Bun PATH come from the
 * ~/.zshrc lines that setup guide install step 5 writes (ZSHRC_BUN_APPEND).
 */
export function shellEnv(l: Layout, base: Readonly<Record<string, string | undefined>>): Record<string, string> {
	return {
		HOME: l.home,
		USER: base.USER ?? "",
		LOGNAME: base.LOGNAME ?? base.USER ?? "",
		SHELL: "/bin/zsh",
		PATH: SYSTEM_PATH,
		TMPDIR: `${join(l.root, "tmp")}/`,
		LANG: "en_US.UTF-8",
		TERM: "dumb",
		ZIGMINI_HOME: l.zigminiHome,
		ZIGMINI_LAUNCHD_PREFIX: l.labelPrefix,
		ZGW_PORT: String(l.ports.web),
		ZGW_LAN_PORT: String(l.ports.app),
		ZGW_LAN_TLS_PORT: String(l.ports.appTls),
		ZGW_OMO_PORT: String(l.ports.bridge),
		ZGW_STT_PORT: String(l.ports.stt),
		ZGW_TTS_PORT: String(l.ports.tts),
	};
}

/** Why an environment is not isolated; empty when every path, port and label is a QA one. Checked before each command. */
export function isolationProblems(env: Readonly<Record<string, string>>, l: Layout): string[] {
	const problems: string[] = [];
	const inside = (path: string | undefined) => path !== undefined && path.startsWith(`${l.root}/`);
	for (const key of Object.keys(env)) {
		if (key.startsWith("ZGW_") && !(ALLOWED_ZGW as readonly string[]).includes(key)) problems.push(`leaked_variable: ${key}`);
	}
	if (!inside(env.HOME)) problems.push("home_not_isolated");
	if (!inside(env.ZIGMINI_HOME)) problems.push("zigmini_home_not_isolated");
	if (env.BUN_INSTALL !== undefined && env.BUN_INSTALL !== l.bunInstall) problems.push("bun_install_not_isolated");
	if (!inside(env.TMPDIR)) problems.push("tmpdir_not_isolated");
	if (!(env.ZIGMINI_LAUNCHD_PREFIX ?? "").startsWith(`${LABEL_ROOT}.`)) problems.push("launchd_prefix_not_isolated");
	for (const key of ALLOWED_ZGW) {
		const port = Number(env[key]);
		if (!Number.isInteger(port) || port < PORT_BASE || port > PORT_LIMIT || PRODUCTION_PORTS.includes(port)) problems.push(`port_not_isolated: ${key}`);
	}
	if ((env.PATH ?? "").split(":").some((dir) => !SYSTEM_PATH.split(":").includes(dir))) problems.push("path_not_system_only");
	return problems;
}

export function labelsWithPrefix(listText: string, prefix: string): string[] {
	const labels: string[] = [];
	for (const line of listText.split("\n")) {
		const label = line.split("\t").at(-1)?.trim() ?? "";
		if (label === prefix || label.startsWith(`${prefix}.`)) labels.push(label);
	}
	return labels;
}

/** Long token-like runs (tokens, credentials, link secrets) become their first 4 characters and length; run folder names stay. */
export function redact(text: string): string {
	return text.replace(/[A-Za-z0-9_-]{32,}/g, (match) => /^zigmini-qa-32-\d{14}(?:-bun)?$/.test(match) ? match : `<redacted ${match.slice(0, 4)} len=${match.length}>`);
}

export function outputTail(text: string, count: number): string {
	const lines = text.split("\n").filter((line) => line.trim() !== "" && !/^[\s█▀▄]+$/.test(line));
	return redact(lines.slice(-count).join("\n"));
}

export function enrollUrl(payload: unknown): string | null {
	if (typeof payload !== "string") return null;
	let parsed: URL;
	try {
		parsed = new URL(payload);
	} catch {
		return null;
	}
	if (parsed.protocol !== "zigmini:") return null;
	const url = parsed.searchParams.get("u");
	return url !== null && /^https?:\/\/[^/]+$/.test(url) ? url : null;
}

export function usageMessage(frame: string): string | null {
	let msg: { type?: unknown; data?: { kind?: unknown; message?: unknown } };
	try {
		msg = JSON.parse(frame);
	} catch {
		return null;
	}
	if (msg.type !== "notice" || msg.data?.kind !== "usage") return null;
	const message = msg.data.message;
	return typeof message === "string" && message.trim() !== "" ? message : null;
}

/** Required steps that did not pass or skip. A step that has not run counts as not passed. */
export function blockedBy(steps: readonly StepResult[], requires: readonly string[]): string[] {
	return requires.filter((name) => {
		const status = steps.find((step) => step.name === name)?.status;
		return status !== "pass" && status !== "skip";
	});
}

export function summarize(steps: readonly StepResult[]): { readonly ok: boolean; readonly passed: number; readonly failed: number; readonly skipped: number } {
	const count = (status: StepStatus) => steps.filter((step) => step.status === status).length;
	const failed = count("fail");
	const passed = count("pass");
	return { ok: failed === 0 && passed > 0, passed, failed, skipped: count("skip") };
}

export function cleanupProblems(state: CleanupState): string[] {
	return [
		...state.labels.map((label) => `launchd_label_left: ${label}`),
		...state.plists.map((plist) => `plist_left: ${plist}`),
		...state.processes.map((process) => `process_left: ${process}`),
		...state.ports.map((port) => `port_in_use: ${port}`),
		...state.dirs.map((dir) => `dir_left: ${dir}`),
	];
}

/**
 * Bug 644: the processes of one run, never found by command-line text. A process belongs to the run when its working
 * folder is the run folder or inside it (every process the run starts gets a cwd there: the fake model and the auth gate
 * l.work, the setup-guide shells l.home, the launchd jobs and their engines the isolated home), or when it descends from
 * such a process. Text search matched any process whose arguments held the run id, such as another run's `pgrep` for the
 * same id, and the cleanup sent it SIGTERM and SIGKILL. The caller and its ancestors are never included.
 * `cwds` is `lsof -d cwd -Fpn` output, `table` is `ps -axo pid=,ppid=` output, `root` is the run folder's real path.
 */
export function runProcessIds(cwds: string, table: string, root: string, self: number): number[] {
	const parent = new Map<number, number>();
	for (const row of table.trim().split("\n")) {
		const [pid, ppid] = row.trim().split(/\s+/).map(Number);
		parent.set(pid!, ppid!);
	}
	const owned = new Set<number>();
	for (const record of cwds.split(/^p/m).slice(1)) {
		const [pid, ...fields] = record.split("\n");
		if (fields.some((field) => field === `n${root}` || field.startsWith(`n${root}/`))) owned.add(Number(pid));
	}
	for (let grew = true; grew;) {
		grew = false;
		for (const [child, up] of parent) {
			if (owned.has(up) && !owned.has(child)) {
				owned.add(child);
				grew = true;
			}
		}
	}
	for (let up: number | undefined = self; up !== undefined; up = parent.get(up)) owned.delete(up);
	return [...owned].sort((a, b) => a - b);
}

/** The fake model agent folder (docs/operator.md, contract harness): one OpenAI-compatible provider on 127.0.0.1. */
export function fakeAgentFiles(modelPort: number): Record<string, string> {
	return {
		"models.json": `${JSON.stringify({ providers: { fake: { baseUrl: `http://127.0.0.1:${modelPort}/v1`, api: "openai-completions", apiKey: "fake", models: [{ id: "fake-1", reasoning: true }] } } }, null, 2)}\n`,
		"settings.json": `${JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-1", disabledBuiltinExtensions: ["mcp"] }, null, 2)}\n`,
		"auth.json": `${JSON.stringify({ fake: { type: "api_key", key: "fake" } }, null, 2)}\n`,
	};
}

/** Todo 11: the page path's auth gate (test/fixtures/fake-oauth-provider.ts run as a script) listens next to the fake model. */
export function authGatePort(l: Layout): number {
	return l.ports.model + 1;
}

/** Todo 11: the page path's agent folder: no key at all, the fake sign-in providers loaded as an extension, so accounts.ready starts false. */
export function pageAgentFiles(extension: string, provider: string, model: string): Record<string, string> {
	return {
		"models.json": `${JSON.stringify({ providers: {} })}\n`,
		"settings.json": `${JSON.stringify({ defaultProvider: provider, defaultModel: model, disabledBuiltinExtensions: ["mcp"], extensions: [extension] })}\n`,
		"auth.json": `${JSON.stringify({})}\n`,
	};
}

/**
 * Todo 11: config.env of the page path, written after the declined run (that run must leave no install home). The services get
 * these lines (serviceEnvironment merges config.env), so the engine's fake providers find their auth gate and login state.
 */
export function pageConfigEnv(l: Layout): string {
	return `HOME=${l.home}\nZGW_FAKE_AUTH_URL=http://127.0.0.1:${authGatePort(l)}\nZGW_FAKE_AUTH_STATE=${join(l.work, "fake-auth-state.json")}\n`;
}

/** The one-time setup page URL `zigmini setup` prints (src/cli/onboarding-server.ts), or null. */
export function pageStartUrl(output: string): string | null {
	const found = /http:\/\/127\.0\.0\.1:\d+\/start\?token=[0-9a-f]+/.exec(output);
	return found === null ? null : found[0];
}

/** Bug 396: the production updater's launchd plist (read only); its program is the Bun macOS already allowed. */
export function productionUpdaterPlist(userHome: string): string {
	return plistPath(userHome, agentLabel(DEFAULT_LAUNCHD_PREFIX, "updater"));
}

/**
 * The service Bun from the production updater plist's program: its real path (TCC records the resolved binary path, and
 * Bun reports process.execPath resolved, so the test plists then name exactly this file). It never depends on the run,
 * so every run uses the same binary. A string is the reason there is no usable service Bun; the check then stops.
 */
export function chooseServiceBun(program: string | null, realPath: (path: string) => string | null, versionOf: (bun: string) => string): { readonly path: string; readonly version: string } | string {
	if (program === null || program === "") return "service_bun_unknown: the production updater plist has no program";
	if (!program.startsWith("/")) return `service_bun_not_absolute: ${program}`;
	const path = realPath(program);
	if (path === null) return `service_bun_missing: ${program}`;
	const version = versionOf(path);
	if (!bunAtLeast(version)) return `service_bun_too_old: ${path} ${version || "(no version)"}`;
	return { path, version };
}

/**
 * A zigmini command in the isolated shell. The installed launcher (bin/zigmini, a sh script) runs the first `bun` on PATH,
 * so the service Bun folder goes first for this one command; the temp home's ~/.zshrc PATH stays as the setup guide wrote it.
 */
export function zigminiCommand(serviceBun: string, args: string): string {
	return `PATH=${quote(dirname(serviceBun))}:"$PATH" zigmini ${args}`;
}

const REPO = join(import.meta.dir, "..");

interface Output { readonly code: number; readonly stdout: string; readonly stderr: string; readonly timedOut: boolean }

class StepFailure extends Error {}

function fail(message: string): never {
	throw new StepFailure(message);
}

async function exec(cmd: readonly string[], options: { cwd?: string; env?: Record<string, string>; stdin?: string; timeoutMs: number }): Promise<Output> {
	const proc = Bun.spawn([...cmd], {
		cwd: options.cwd, env: options.env ?? (process.env as Record<string, string>),
		stdin: options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin), stdout: "pipe", stderr: "pipe",
	});
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		proc.kill("SIGKILL");
	}, options.timeoutMs);
	const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	clearTimeout(timer);
	return { code, stdout, stderr, timedOut };
}

function execSync(cmd: readonly string[]): Output {
	const out = Bun.spawnSync([...cmd], { stdout: "pipe", stderr: "pipe" });
	return { code: out.exitCode ?? -1, stdout: out.stdout.toString(), stderr: out.stderr.toString(), timedOut: false };
}

function sha256(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function uid(): number {
	return process.getuid?.() ?? 501;
}

function launchdLabels(prefix: string): string[] {
	return labelsWithPrefix(execSync(["launchctl", "list"]).stdout, prefix);
}

/** `pid command` lines of the run's processes (runProcessIds); without the run folder no process can work in it. */
function processesOf(l: Layout, skip: readonly number[]): string[] {
	if (!existsSync(l.root)) return [];
	const cwds = execSync(["lsof", "-a", "-u", String(uid()), "-d", "cwd", "-Fpn"]).stdout;
	const pids = runProcessIds(cwds, execSync(["ps", "-axo", "pid=,ppid="]).stdout, realpathSync(l.root), process.pid).filter((pid) => !skip.includes(pid));
	if (pids.length === 0) return [];
	return execSync(["ps", "-o", "pid=,command=", "-p", pids.join(",")]).stdout.split("\n").map((line) => line.trim()).filter((line) => line !== "");
}

function busyPorts(ports: readonly number[]): number[] {
	return ports.filter((port) => execSync(["lsof", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"]).stdout.trim() !== "");
}

function plistsOf(l: Layout): string[] {
	if (!existsSync(l.launchAgents)) return [];
	return readdirSync(l.launchAgents).filter((name) => name.startsWith(`${l.labelPrefix}.`)).map((name) => join(l.launchAgents, name));
}

function allPorts(l: Layout): number[] {
	return [...Object.values(l.ports), authGatePort(l)];
}

function cleanupState(l: Layout, skip: readonly number[]): CleanupState {
	return {
		labels: launchdLabels(l.labelPrefix),
		plists: plistsOf(l),
		processes: processesOf(l, skip),
		ports: busyPorts(allPorts(l)),
		dirs: [l.root, l.bunInstall].filter((dir) => existsSync(dir)),
	};
}

/** Session logs and databases: the conversations of a run and the tokens they used. */
const RECORD = /\.(?:jsonl|sqlite|db)(?:-(?:wal|shm))?$/;

/** The record files below `dir` as relative paths. Links are not followed, and installed packages hold no records of the run. */
export function recordFiles(dir: string, at = ""): string[] {
	return readdirSync(join(dir, at), { withFileTypes: true }).flatMap((entry) => {
		const path = join(at, entry.name);
		if (entry.isDirectory()) return entry.name === "node_modules" || entry.name === ".bun" ? [] : recordFiles(dir, path);
		return entry.isFile() && RECORD.test(entry.name) ? [path] : [];
	});
}

/**
 * Bug 776: deletes the run folder. Every check before a publish used to leave it, a whole install, in the operator's Trash. Its
 * records are copied to `records` beside it first; ~/.zigmini is no folder that macOS asks permission for. The folder stays, and
 * the returned problem says why, when it is a link to another place or a copy is not the same as its original.
 */
export function removeRun(l: Layout, note: (line: string) => void, copy: (from: string, to: string) => void = copyFileSync): string[] {
	const qa = dirname(l.root);
	if (realpathSync(l.root) !== join(realpathSync(qa), `${DIR_PREFIX}${l.id}`)) return [`run_folder_not_own: ${l.root}`];
	const files = recordFiles(l.root);
	const records = join(qa, "records", `${basename(l.root)}-${Date.now()}`);
	for (const file of files) {
		const from = join(l.root, file), to = join(records, file);
		mkdirSync(dirname(to), { recursive: true });
		copy(from, to);
		if (!readFileSync(from).equals(readFileSync(to))) return [`record_not_kept: ${from}`];
	}
	if (files.length > 0) note(`records ${files.length} -> ${records}`);
	rmSync(l.root, { recursive: true });
	note(`delete ${l.root}`);
	return [];
}

/**
 * Removes everything a run with this id may have left: launchd jobs first (so KeepAlive cannot restart what is killed),
 * then the run's processes (runProcessIds: working in the run folder, or their children), then the run folders. Ports
 * are only reported: a listener that is not this run's process is not touched. `--cleanup <id>` has no pid record of the
 * killed run, so it finds the processes the same way; a process outside the run folder gets no signal.
 */
export async function cleanupRun(l: Layout, log: (line: string) => void): Promise<{ readonly ok: boolean; readonly actions: string[]; readonly problems: string[] }> {
	const actions: string[] = [];
	const note = (line: string) => {
		actions.push(line);
		log(line);
	};
	for (const label of launchdLabels(l.labelPrefix)) {
		const out = execSync(["launchctl", "bootout", `gui/${uid()}/${label}`]);
		note(`bootout ${label} -> ${out.code}`);
	}
	for (const signal of ["TERM", "KILL"] as const) {
		const pids = processesOf(l, [process.pid]).map((line) => Number(line.split(" ")[0]));
		if (pids.length === 0) break;
		for (const pid of pids) {
			try {
				process.kill(pid, `SIG${signal}`);
				note(`kill -${signal} ${pid}`);
			} catch {
				note(`kill -${signal} ${pid} (already gone)`);
			}
		}
		const deadline = Date.now() + 10_000;
		while (Date.now() < deadline && processesOf(l, [process.pid]).length > 0) await Bun.sleep(250);
	}
	// A process still working in the run folder keeps it: its files are not deleted under it.
	const left = processesOf(l, [process.pid]);
	const kept: string[] = [];
	// The plists and the Bun folder are inside the run folder, so deleting that one folder removes all of them.
	if (left.length === 0 && existsSync(l.root)) {
		try {
			kept.push(...removeRun(l, note));
		} catch (error) {
			kept.push(`run_folder_kept: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	const problems = [...cleanupProblems({ ...cleanupState(l, [process.pid]), processes: left }), ...kept];
	return { ok: problems.length === 0, actions, problems };
}

interface Tarball { readonly version: string; readonly file: string; readonly sha256: string; readonly size: number }

/** Improvement 393: one of the two pre-publish scenarios, with the candidate tarball and (for the update) its baseline. */
interface GateScenario { readonly scenario: GateScenarioName; readonly candidate: Tarball; readonly baseline: BaselineChoice | null }

interface RunState {
	readonly options: Extract<Options, { mode: "run" }>;
	readonly l: Layout;
	readonly versions: ReturnType<typeof qaVersions>;
	readonly startedAt: string;
	readonly outFile: string;
	readonly steps: StepResult[];
	apk: (ApkManifest & { readonly source: string; readonly size: number }) | null;
	tarballs: Tarball[];
	/** Bug 396: the production updater's Bun (service-bun step); every zigmini command and so every launchd job uses it. */
	serviceBun: string | null;
	fakeModel: ReturnType<typeof Bun.spawn> | null;
	/** Todo 11: the page path's auth gate in front of the fake model. */
	authGate?: ReturnType<typeof Bun.spawn>;
	cleanup: { ok: boolean; actions: string[]; problems: string[] } | null;
	gate?: GateScenario;
	diagnostics?: Record<string, string>;
}

function writeResult(state: RunState, finished: boolean): void {
	const summary = summarize(state.steps);
	const result = {
		task: TODO,
		id: state.l.id,
		mode: state.gate !== undefined ? `release-gate-${state.gate.scenario}` : state.options.fromRegistry === null ? "tarball" : "registry",
		startedAt: state.startedAt,
		finishedAt: finished ? new Date().toISOString() : null,
		ok: finished && summary.ok && state.cleanup?.ok === true,
		summary,
		versions: state.gate !== undefined ? { candidate: state.gate.candidate.version, baseline: state.gate.baseline?.version ?? null }
			: state.options.fromRegistry === null ? state.versions : { base: state.options.fromRegistry },
		baseline: state.gate?.baseline ?? undefined,
		isolation: {
			root: state.l.root, home: state.l.home, zigminiHome: state.l.zigminiHome, bunInstall: state.l.bunInstall, serviceBun: state.serviceBun,
			agentDir: state.l.agentDir, launchdPrefix: state.l.labelPrefix, ports: state.l.ports,
			note: "config.env에 HOME=<임시 홈>을 미리 넣어 launchd 서비스도 임시 홈(공유 에이전트 폴더 포함)을 씁니다",
		},
		apk: state.apk,
		tarballs: state.tarballs.map(({ version, sha256: hash, size }) => ({ version, sha256: hash, size })),
		steps: state.steps,
		diagnostics: state.diagnostics,
		cleanup: state.cleanup,
	};
	mkdirSync(dirname(state.outFile), { recursive: true });
	writeFileSync(state.outFile, tildeHome(`${JSON.stringify(result, null, 2)}\n`));
}

async function step(state: RunState, name: string, requires: readonly string[], body: () => Promise<string | null>): Promise<void> {
	const started = performance.now();
	console.log(`STEP ${name} start`);
	let status: StepStatus = "pass";
	let detail: string;
	const blocked = blockedBy(state.steps, requires);
	if (blocked.length > 0) {
		status = "fail";
		detail = `blocked: ${blocked.join(", ")}`;
	} else {
		try {
			const result = await body();
			if (result === null) {
				status = "skip";
				detail = "skipped";
			} else detail = result;
		} catch (error) {
			status = "fail";
			detail = error instanceof Error ? error.message : String(error);
		}
	}
	const ms = Math.round(performance.now() - started);
	state.steps.push({ name, status, ms, detail: redact(detail) });
	console.log(`STEP ${name} ${status} ${ms}ms ${redact(detail).split("\n")[0]}`);
	writeResult(state, false);
}

async function zsh(state: RunState, command: string, options: { stdin?: string; timeoutMs: number; extra?: Record<string, string>; interactive?: boolean }): Promise<Output> {
	const env = { ...shellEnv(state.l, process.env), ...options.extra };
	const problems = isolationProblems(env, state.l);
	if (problems.length > 0) fail(`격리 환경이 아닙니다: ${problems.join(", ")}`);
	return await exec(["/bin/zsh", options.interactive === false ? "-c" : "-ic", command], { cwd: state.l.home, env, stdin: options.stdin, timeoutMs: options.timeoutMs });
}

function expectCode(out: Output, code: number, what: string): void {
	if (out.timedOut) fail(`${what}: 시간 초과\n${outputTail(out.stdout + out.stderr, 15)}`);
	if (out.code !== code) fail(`${what}: 종료 코드 ${out.code} (기대 ${code})\n${outputTail(out.stdout + out.stderr, 15)}`);
}

function quote(text: string): string {
	return `'${text.replaceAll("'", `'\\''`)}'`;
}

async function http(url: string, init: BunFetchRequestInit = {}): Promise<{ status: number; body: unknown; bytes: Uint8Array }> {
	const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
	const bytes = new Uint8Array(await res.arrayBuffer());
	let body: unknown = null;
	try {
		body = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		body = null;
	}
	return { status: res.status, body, bytes };
}

/** Todo 11: what the setup page's own script holds after the one-time URL: its origin and the zgw_setup cookie. */
export interface SetupPage { readonly origin: string; readonly cookie: string }

export function setupCookie(setCookie: string | null): string | null {
	const pair = setCookie?.split(";")[0]?.trim() ?? "";
	if (!pair.startsWith(`${SETUP_COOKIE}=`)) return null;
	return pair.length > SETUP_COOKIE.length + 1 ? pair : null;
}

/** The headers a same-origin fetch of the page's script carries; the page server checks every one of them. */
export function setupHeaders(page: SetupPage): Record<string, string> {
	return { cookie: page.cookie, [SETUP_HEADER]: "1", origin: page.origin, "sec-fetch-site": "same-origin", "content-type": "application/json" };
}

/** Opens the printed URL the way a browser does: the one-time token is exchanged for the cookie by a 303 to the page. */
export async function openSetupPage(url: string): Promise<SetupPage> {
	const res = await fetch(url, { redirect: "manual", headers: { "sec-fetch-site": "none" }, signal: AbortSignal.timeout(30_000) });
	const cookie = setupCookie(res.headers.get("set-cookie"));
	if (res.status !== 303 || cookie === null) fail(`설정 화면 토큰 교환 실패: HTTP ${res.status}`);
	return { origin: new URL(url).origin, cookie };
}

/** One call of the page's script: GET without input, POST with a JSON body otherwise. */
export async function setupCall(page: SetupPage, path: string, input?: unknown, timeoutMs = MINUTE): Promise<{ status: number; body: Record<string, unknown> | null }> {
	const init: RequestInit = input === undefined ? { headers: setupHeaders(page) } : { method: "POST", headers: setupHeaders(page), body: JSON.stringify(input) };
	const res = await fetch(`${page.origin}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
	const body: unknown = await res.json().catch(() => null);
	return { status: res.status, body: typeof body === "object" && body !== null ? body as Record<string, unknown> : null };
}

function web(state: RunState, path: string): string {
	return `http://127.0.0.1:${state.l.ports.web}${path}`;
}

async function waitHealth(state: RunState, ok: (body: Record<string, unknown>) => boolean, ms: number): Promise<Record<string, unknown> | null> {
	const deadline = Date.now() + ms;
	let last: Record<string, unknown> | null = null;
	while (Date.now() < deadline) {
		try {
			const res = await http(web(state, "/api/health"));
			last = res.body as Record<string, unknown>;
			if (res.status === 200 && ok(last)) return last;
		} catch {
			last = null;
		}
		await Bun.sleep(1000);
	}
	return last;
}

/** Bug 396: a zigmini command run by the service Bun; the steps after service-bun use only this. */
function zig(state: RunState, args: string): string {
	if (state.serviceBun === null) fail("서비스 Bun이 없습니다(service-bun 단계가 실패했거나 실행되지 않음)");
	return zigminiCommand(state.serviceBun, args);
}

/** The launchd plists of this run whose program is not the service Bun (bug 396), as `<plist>: <program>`. */
function plistBunProblems(state: RunState): string[] {
	return plistsOf(state.l).flatMap((plist) => {
		const program = execSync(["plutil", "-extract", "ProgramArguments.0", "raw", "-o", "-", plist]).stdout.trim();
		return program === state.serviceBun ? [] : [`${basename(plist)}: ${program}`];
	});
}

async function installedVersion(state: RunState): Promise<string> {
	const out = await zsh(state, zig(state, "--version"), { timeoutMs: MINUTE });
	expectCode(out, 0, "zigmini --version");
	return out.stdout.trim();
}

async function updateStatusVersion(state: RunState): Promise<unknown> {
	return ((await http(web(state, "/api/update/status"))).body as { current?: unknown } | null)?.current;
}

async function buildApk(state: RunState): Promise<string> {
	if (state.options.apk !== null) return state.options.apk;
	// The debug key of the Android build volume (plan decision: debug key until the release key swap before publishing).
	const sign = join(REPO, "android", "dist", `.qa-sign-${state.l.id}`);
	mkdirSync(sign, { recursive: true });
	chmodSync(sign, 0o700);
	writeFileSync(join(sign, "store.pass"), "android", { mode: 0o600 });
	writeFileSync(join(sign, "key.pass"), "android", { mode: 0o600 });
	try {
		const out = await exec(["bash", join(REPO, "android/build.sh"), "release"], {
			cwd: REPO, timeoutMs: 40 * MINUTE,
			env: { ...process.env as Record<string, string>, ZIGMINI_ANDROID_KEYSTORE: "volume:zigmini-android-home/debug.keystore",
				ZIGMINI_ANDROID_KEY_ALIAS: "androiddebugkey", ZIGMINI_ANDROID_STORE_PASSWORD_FILE: join(sign, "store.pass"),
				ZIGMINI_ANDROID_KEY_PASSWORD_FILE: join(sign, "key.pass") },
		});
		expectCode(out, 0, "./android/build.sh release");
	} finally {
		rmSync(sign, { recursive: true, force: true });
	}
	return join(REPO, "android/dist/zigmini.apk");
}

async function packOne(state: RunState, stage: string, version: string): Promise<Tarball> {
	const pkgFile = join(stage, "package.json");
	const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as Record<string, unknown>;
	pkg.version = version;
	writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`);
	const file = join(state.l.work, "pkgs", `zigmini-${version}.tgz`);
	mkdirSync(dirname(file), { recursive: true });
	const out = await exec([process.execPath, "pm", "pack", "--filename", file, "--ignore-scripts", "--quiet"], { cwd: stage, timeoutMs: 5 * MINUTE });
	expectCode(out, 0, `bun pm pack ${version}`);
	const list = execSync(["/usr/bin/tar", "-tzf", file]);
	expectCode(list, 0, "tar -tzf");
	const files = list.stdout.split("\n").filter((line) => line.startsWith("package/") && !line.endsWith("/")).map((line) => line.slice("package/".length));
	const bytes = readFileSync(file);
	const violations = [...findPackViolations({ files, size: bytes.length }), ...findDocumentPackViolations({ files, size: bytes.length }),
		...findEnginePackViolations({ files, size: bytes.length }, readEnginePackageFiles(stage))];
	if (violations.length > 0) fail(`패키지 모양 검사 실패(${version}): ${violations.join("; ")}`);
	const apk = execSync(["/usr/bin/tar", "-xzOf", file, "package/assets/android/zigmini.apk"]);
	if (apk.code !== 0 || sha256(Bun.spawnSync(["/usr/bin/tar", "-xzOf", file, "package/assets/android/zigmini.apk"]).stdout) !== state.apk?.sha256) {
		fail(`tarball(${version})의 APK가 매니페스트 sha256과 다릅니다`);
	}
	return { version, file, sha256: sha256(bytes), size: bytes.length };
}

async function packStep(state: RunState): Promise<string | null> {
	if (state.options.fromRegistry !== null) return null;
	const apkFile = await buildApk(state);
	if (!existsSync(apkFile)) fail(`APK가 없습니다: ${apkFile}`);
	const stage = join(state.l.work, "stage");
	mkdirSync(stage, { recursive: true });
	const archive = await exec(["bash", "-c", `set -o pipefail; git -C ${quote(REPO)} archive --format=tar HEAD | tar -x -C ${quote(stage)}`], { timeoutMs: 5 * MINUTE });
	expectCode(archive, 0, "git archive HEAD");
	const head = execSync(["git", "-C", REPO, "rev-parse", "HEAD"]).stdout.trim();
	const android = gradleVersion(readFileSync(join(stage, "android/app/build.gradle.kts"), "utf8"));
	if (android === null) fail("android/app/build.gradle.kts의 versionCode·versionName을 읽지 못했습니다");
	const apkBytes = readFileSync(apkFile);
	const manifest = parseApkManifest({ versionCode: android.versionCode, versionName: android.versionName, sha256: sha256(apkBytes) });
	if (manifest === null) fail("APK 매니페스트가 올바르지 않습니다");
	state.apk = { ...manifest, source: apkFile, size: apkBytes.length };
	mkdirSync(join(stage, "assets/android"), { recursive: true });
	copyFileSync(apkFile, join(stage, "assets/android/zigmini.apk"));
	writeFileSync(join(stage, "assets/android/zigmini.apk.json"), `${JSON.stringify(manifest, null, 2)}\n`);
	state.tarballs.push(await packOne(state, stage, state.versions.base));
	state.tarballs.push(await packOne(state, stage, state.versions.next));
	writeFileSync(join(stage, "src/main.ts"), BROKEN_MAIN);
	state.tarballs.push(await packOne(state, stage, state.versions.broken));
	rmSync(stage, { recursive: true, force: true });
	return `HEAD ${head.slice(0, 12)}, APK sha256 ${manifest.sha256.slice(0, 12)} (${manifest.versionName}), ${state.tarballs.map((t) => `${t.version} ${t.size}B`).join(", ")}`;
}

function tarball(state: RunState, version: string): string {
	const found = state.tarballs.find((t) => t.version === version);
	if (found === undefined) fail(`tarball ${version}이 없습니다`);
	return found.file;
}

async function fakeModelStep(state: RunState): Promise<string> {
	const { l } = state;
	for (const dir of [l.home, l.agentDir, l.zigminiHome, l.work]) mkdirSync(dir, { recursive: true });
	chmodSync(l.agentDir, 0o700);
	for (const [name, text] of Object.entries(fakeAgentFiles(l.ports.model))) writeFileSync(join(l.agentDir, name), text, { mode: 0o600 });
	// launchd gives its jobs the real HOME; this line in config.env (merged into the plists) keeps the services in the temp home.
	writeFileSync(join(l.zigminiHome, "config.env"), `HOME=${l.home}\n`, { mode: 0o600 });
	await startFakeModel(state);
	return `가짜 모델 127.0.0.1:${l.ports.model} (pid ${state.fakeModel?.pid}), 에이전트 폴더 ${l.agentDir}`;
}

/** A program of test/fixtures that the run starts for itself, and the file its error output goes to. */
export interface RunProgram { readonly child: ReturnType<typeof Bun.spawn>; readonly errors: string }

const START_LIMIT_MS = 15_000;
const START_POLL_MS = 250;

/**
 * Bug 789: `file` as one file in `dir`, together with every file it imports. The run used to copy the file alone, so the fake model died at
 * its first line once it imported a file beside it, and no release could be published. The name stays, although the text is JavaScript now.
 */
export async function bundleProgram(file: string, dir: string): Promise<string> {
	const { outputs } = await Bun.build({ entrypoints: [file], target: "bun" });
	const script = join(dir, basename(file));
	writeFileSync(script, await outputs[0]!.text());
	return script;
}

/** Works in the run folder, which is how `--cleanup <id>` finds it (runProcessIds). */
export function startProgram(l: Layout, script: string, env: Readonly<Record<string, string>>): RunProgram {
	const errors = `${script}.err`;
	const child = Bun.spawn([process.execPath, script], {
		cwd: l.work, env: { PATH: SYSTEM_PATH, HOME: l.home, ...env }, stdin: "ignore", stdout: "ignore", stderr: Bun.file(errors),
	});
	return { child, errors };
}

/** Looks until the program listens. One that ends before that fails the step at once, with its exit code and its own words (bug 789). */
export async function waitListening({ child, errors }: RunProgram, port: number, what: string, limitMs = START_LIMIT_MS): Promise<void> {
	for (let waited = 0; ; waited += START_POLL_MS) {
		const ended = child.exitCode ?? child.signalCode;
		if (ended !== null) fail(`${what}이 포트를 열기 전에 끝났습니다(종료 ${ended}): ${outputTail(readFileSync(errors, "utf8"), 12).replaceAll("\n", " / ")}`);
		if (busyPorts([port]).length === 1) return;
		if (waited >= limitMs) fail(`${what}이 ${port} 포트에서 응답하지 않습니다`);
		await Promise.race([child.exited, Bun.sleep(START_POLL_MS)]);
	}
}

async function startFakeModel(state: RunState): Promise<void> {
	const { l } = state;
	const program = startProgram(l, await bundleProgram(join(REPO, "test/fixtures/fake-model.ts"), l.work),
		{ FAKE_MODEL_PORT: String(l.ports.model), FAKE_MODEL_LOG: join(l.work, "fake-model.jsonl") });
	state.fakeModel = program.child;
	await waitListening(program, l.ports.model, "가짜 모델");
}

async function bunInstallStep(state: RunState): Promise<string> {
	// 설치 안내서 설치 4: the official installer without BUN_INSTALL, so Bun goes to ~/.bun as on a user's Mac. The isolated home
	// starts without ~/.zshrc, so the installer changes no file. Not interactive: nothing reads ~/.zshrc here.
	const out = await zsh(state, "curl -fsSL https://bun.sh/install | bash", { timeoutMs: 10 * MINUTE, interactive: false });
	expectCode(out, 0, "curl -fsSL https://bun.sh/install | bash");
	const bun = join(state.l.bunInstall, "bin", "bun");
	if (!existsSync(bun)) fail(`Bun 실행 파일이 없습니다: ${bun}`);
	// 설치 안내서 설치 5: `ls ~/.zshrc`; when the file is missing, the setup guide's printf command writes the Bun lines.
	const listed = await zsh(state, "ls ~/.zshrc", { timeoutMs: MINUTE, interactive: false });
	let how = "설치 스크립트가 ~/.zshrc에 PATH 설정";
	if (listed.code !== 0) {
		if (!listed.stderr.includes("No such file or directory")) fail(`ls ~/.zshrc: ${outputTail(listed.stdout + listed.stderr, 5)}`);
		expectCode(await zsh(state, ZSHRC_BUN_APPEND, { timeoutMs: MINUTE, interactive: false }), 0, "설치 안내서 설치 5 printf");
		how = "~/.zshrc가 없어 설치 안내서 설치 5의 printf로 PATH 설정";
	}
	const zshrc = readFileSync(join(state.l.home, ".zshrc"), "utf8");
	if (!zshrc.includes("export BUN_INSTALL=\"$HOME/.bun\"")) fail("~/.zshrc에 BUN_INSTALL·PATH 설정 줄이 없습니다");
	return `Bun을 ${bun}에 설치, ${how}`;
}

async function bunVersionStep(state: RunState): Promise<string> {
	// 설치 안내서 설치 7, in a new terminal that reads ~/.zshrc (설치 6 only covers the current one). node and npm must not be reachable (Bun only).
	const out = await zsh(state, "bun --version; command -v bun; command -v node || echo NO_NODE; command -v npm || echo NO_NPM", { timeoutMs: MINUTE });
	expectCode(out, 0, "bun --version");
	const [version, path, node, npm] = out.stdout.trim().split("\n").slice(-4);
	if (!bunAtLeast(version ?? "")) fail(`Bun ${version}은 1.4.0보다 낮습니다`);
	if (path !== join(state.l.bunInstall, "bin", "bun")) fail(`새 터미널의 bun이 격리 설치가 아닙니다: ${path}`);
	if (node !== "NO_NODE" || npm !== "NO_NPM") fail(`새 터미널에서 node 또는 npm이 보입니다: ${node} ${npm}`);
	return `bun ${version} (${path}), node·npm 없음`;
}

function bunVersionOf(bun: string): string {
	try {
		return execSync([bun, "--version"]).stdout.trim();
	} catch {
		return "";
	}
}

function realPathOrNull(path: string): string | null {
	try {
		return realpathSync(path);
	} catch {
		return null;
	}
}

async function serviceBunStep(state: RunState): Promise<string> {
	// Bug 396: the setup guide Bun of this run folder stays for the setup guide checks; launchd gets the production updater's Bun.
	const plist = productionUpdaterPlist(homedir());
	const read = existsSync(plist) ? execSync(["plutil", "-extract", "ProgramArguments.0", "raw", "-o", "-", plist]) : null;
	const choice = chooseServiceBun(read?.code === 0 ? read.stdout.trim() : null, realPathOrNull, bunVersionOf);
	if (typeof choice === "string") fail(`${choice} (${tildeHome(plist)})`);
	state.serviceBun = choice.path;
	return `서비스 Bun ${choice.path} (bun ${choice.version}, 운영 업데이터 plist의 프로그램과 같은 파일)`;
}

async function addStep(state: RunState): Promise<string> {
	// 설치 안내서 설치 8·9: `bun add -g zigmini`, then `zigmini --version` (the QA tarball, or the registry version with --from-registry).
	const spec = state.options.fromRegistry === null ? tarball(state, state.versions.base) : `zigmini@${state.options.fromRegistry}`;
	const out = await zsh(state, `bun add -g ${quote(spec)}`, { timeoutMs: 10 * MINUTE });
	expectCode(out, 0, "bun add -g");
	const where = await zsh(state, "command -v zigmini", { timeoutMs: MINUTE });
	expectCode(where, 0, "command -v zigmini");
	if (where.stdout.trim() !== join(state.l.bunInstall, "bin", "zigmini")) fail(`zigmini가 격리 Bun 폴더에 없습니다: ${where.stdout.trim()}`);
	const version = await installedVersion(state);
	const expected = state.options.fromRegistry ?? state.versions.base;
	if (version !== expected) fail(`zigmini --version ${version} (기대 ${expected})`);
	return `zigmini ${version} 설치(${where.stdout.trim()})`;
}

const SETUP = "setup --non-interactive --accept-license --access lan";

async function documentHelperStep(state: RunState): Promise<string> {
	// The installed copy, started directly with no compiler on PATH: both helpers must launch from the package as shipped.
	const dir = join(state.l.bunInstall, "install/global/node_modules/zigmini", DOCUMENT_ASSET_DIR);
	const { problems, report } = probeDocumentDir(dir);
	if (problems.length > 0 || report === null) fail(`문서 도우미 검사 실패: ${problems.join("; ")}`);
	return `문서 도우미 실행 확인, OCR ${report.ocrLanguages.join("·")} (revision ${report.ocrRevision})`;
}

async function declineStep(state: RunState): Promise<string> {
	const out = await zsh(state, zig(state, SETUP), { stdin: "아니요\n", timeoutMs: 2 * MINUTE });
	expectCode(out, EXIT_DECLINED, "동의 거부 setup");
	const installed = [join(state.l.zigminiHome, "consent.json"), join(state.l.zigminiHome, "omo"), join(state.l.zigminiHome, "data")].filter((path) => existsSync(path));
	if (installed.length > 0) fail(`동의하지 않았는데 만들어졌습니다: ${installed.join(", ")}`);
	if (plistsOf(state.l).length > 0 || launchdLabels(state.l.labelPrefix).length > 0) fail("동의하지 않았는데 launchd 에이전트가 생겼습니다");
	return `종료 코드 ${EXIT_DECLINED}, 동의 기록·엔진·데이터·launchd 없음`;
}

async function setupStep(state: RunState): Promise<string> {
	// 설치 안내서 설치 15 (묻지 않는 설치): the consent word on standard input.
	const out = await zsh(state, zig(state, SETUP), { stdin: `${CONSENT_WORD}\n`, timeoutMs: 25 * MINUTE });
	expectCode(out, 0, "zigmini setup");
	const labels = launchdLabels(state.l.labelPrefix);
	for (const name of ["gateway", "bridge"]) {
		if (!labels.includes(`${state.l.labelPrefix}.${name}`)) fail(`launchd 라벨이 없습니다: ${state.l.labelPrefix}.${name}`);
		const home = execSync(["plutil", "-extract", "EnvironmentVariables.HOME", "raw", "-o", "-", join(state.l.launchAgents, `${state.l.labelPrefix}.${name}.plist`)]);
		if (home.stdout.trim() !== state.l.home) fail(`${name} plist의 HOME이 임시 홈이 아닙니다: ${home.stdout.trim()}`);
	}
	const wrongBun = plistBunProblems(state);
	if (wrongBun.length > 0) fail(`plist의 프로그램이 서비스 Bun이 아닙니다: ${wrongBun.join("; ")}`);
	const engine = out.stdout.split("\n").find((line) => /^(?:엔진|Engine):/.test(line));
	if (engine === undefined) fail("setup 출력에 엔진 설치 줄이 없습니다");
	return `setup 종료 코드 0, ${engine.trim()}, 라벨 ${labels.join(", ")} (plist HOME=임시 홈, 프로그램=서비스 Bun)`;
}

async function healthStep(state: RunState): Promise<string> {
	const body = await waitHealth(state, (b) => b.omo === "ready", 2 * MINUTE);
	if (body?.omo !== "ready") fail(`health가 준비되지 않았습니다: ${JSON.stringify(body)}`);
	return `omo=${String(body.omo)} voice=${String(body.voice)} providers=${String(body.providers)}`;
}

async function doctorStep(state: RunState): Promise<string> {
	const out = await zsh(state, zig(state, "doctor --json"), { timeoutMs: 3 * MINUTE });
	let report: { ok?: unknown; items?: { status?: unknown; name?: unknown; id?: unknown; detail?: unknown }[] };
	try {
		report = JSON.parse(out.stdout);
	} catch {
		fail(`doctor --json 출력이 JSON이 아닙니다 (종료 코드 ${out.code})\n${outputTail(out.stdout + out.stderr, 10)}`);
	}
	const bad = (report.items ?? []).filter((item) => item.status === "bad").map((item) => JSON.stringify(item));
	if (out.code !== 0 || report.ok !== true) fail(`doctor 이상 (종료 코드 ${out.code}): ${bad.join("; ")}`);
	return `ok=true, 항목 ${report.items?.length ?? 0}개`;
}

/** The encrypted port registers a phone only after it was allowed on the computer; the button of the web page calls the same route. */
async function allowedOnComputer(state: RunState, url: string, tls: BunFetchRequestInit, pending: unknown): Promise<Awaited<ReturnType<typeof http>>> {
	const { claim, code } = pending as { claim: string; code: string };
	const ask = () => http(`${url}/api/enroll/request`, { ...tls, headers: { "user-agent": APP_USER_AGENT, authorization: `Bearer ${claim}` } });
	const waiting = await ask();
	if ((waiting.body as { state?: unknown } | null)?.state !== "pending") fail(`허용 전 요청 상태가 pending이 아닙니다: HTTP ${waiting.status}`);
	const request = ((await http(web(state, "/api/devices"))).body as { id: string; code: string; status: string }[]).find((row) => row.status === "pending" && row.code === code);
	if (request === undefined) fail("기기 목록에 폰의 요청이 없습니다");
	const allowed = await http(web(state, `/api/devices/${request.id}/approve`), { method: "POST" });
	if (allowed.status !== 200) fail(`요청 허용 실패: HTTP ${allowed.status}`);
	return await ask();
}

async function enrollStep(state: RunState): Promise<string> {
	const minted = await http(web(state, "/api/enroll/tokens"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: "qa-32" }) });
	const token = (minted.body as { token?: unknown } | null)?.token;
	const url = enrollUrl((minted.body as { payload?: unknown } | null)?.payload);
	if (minted.status !== 200 || typeof token !== "string" || url === null) fail(`등록 토큰 발급 실패: HTTP ${minted.status}`);
	const app = { "user-agent": APP_USER_AGENT, "content-type": "application/json" };
	// The encrypted port shows the certificate this install made; a version before it gives an http address.
	const identity = url.startsWith("https:") ? readAppIdentity(join(state.l.zigminiHome, "secrets")) : null;
	if (url.startsWith("https:") && identity === null) fail("앱 주소가 https인데 app-tls.json이 없습니다");
	const tls = identity === null ? {} : { tls: trustOnly(identity) };
	const exchange = () => http(`${url}/api/enroll/exchange`, { ...tls, method: "POST", headers: app, body: JSON.stringify({ token, deviceName: "qa-32", model: "qa" }) });
	const traded = await exchange();
	const answer = traded.status === 202 ? await allowedOnComputer(state, url, tls, traded.body) : traded;
	const credential = (answer.body as { credential?: unknown } | null)?.credential;
	if (answer.status !== 200 || typeof credential !== "string") fail(`토큰 교환 실패: HTTP ${answer.status}`);
	const replay = await exchange();
	if (replay.status !== 410) fail(`같은 토큰 두 번째 교환이 410이 아닙니다: HTTP ${replay.status}`);
	const authorized = await http(`${url}/api/gateway`, { ...tls, headers: { "user-agent": APP_USER_AGENT, authorization: `Bearer ${credential}` } });
	if (authorized.status !== 200 || typeof (authorized.body as { gatewayId?: unknown } | null)?.gatewayId !== "string") fail(`Bearer /api/gateway HTTP ${authorized.status}`);
	const anonymous = await http(`${url}/api/gateway`, { ...tls, headers: { "user-agent": APP_USER_AGENT } });
	if (anonymous.status !== 401) fail(`인증 없는 /api/gateway가 401이 아닙니다: HTTP ${anonymous.status}`);
	return `앱 주소 ${url}, 토큰 ${token.slice(0, 4)}…(${token.length}), 인증 값 ${credential.slice(0, 4)}…(${credential.length}), 재사용 410, Bearer 200, 인증 없음 401`;
}

async function apkStep(state: RunState): Promise<string> {
	const link = await http(web(state, "/api/app/download-link"), { method: "POST" });
	const url = (link.body as { url?: unknown } | null)?.url;
	const error = (link.body as { error?: unknown } | null)?.error;
	// This check runs before the release is published, so with home Wi-Fi the gateway must refuse to name a file GitHub does not have.
	if (link.status === 503 && (error === "apk_release_missing" || error === "apk_release_differs")) return `GitHub 릴리스에 같은 앱이 없어 주소를 주지 않음 (${error})`;
	if (link.status !== 200 || typeof url !== "string") fail(`내려받기 링크 발급 실패: HTTP ${link.status}`);
	const download = await http(url);
	const hash = sha256(download.bytes);
	const expected = state.apk?.sha256 ?? (link.body as { sha256?: unknown }).sha256;
	if (download.status !== 200 || hash !== expected) fail(`APK 내려받기 HTTP ${download.status}, sha256 ${hash.slice(0, 12)} (기대 ${String(expected).slice(0, 12)})`);
	if (url.startsWith("https://github.com/")) return `APK ${download.bytes.length}B sha256 ${hash.slice(0, 12)} 일치 (GitHub 릴리스)`;
	const noToken = await http(url.replace(/\?t=.*$/, ""));
	if (noToken.status !== 403) fail(`토큰 없는 APK 요청이 403이 아닙니다: HTTP ${noToken.status}`);
	return `APK ${download.bytes.length}B sha256 ${hash.slice(0, 12)} 일치, 토큰 없음 403`;
}

async function usageStep(state: RunState): Promise<string> {
	const ws = new WebSocket(`ws://127.0.0.1:${state.l.ports.web}/ws`);
	try {
		const answer = await new Promise<string>((resolve, reject) => {
			const timer = setTimeout(() => reject(new StepFailure("30초 안에 /usage 응답이 없습니다")), 30_000);
			ws.onerror = () => reject(new StepFailure("웹소켓 연결 실패"));
			ws.onopen = () => ws.send(JSON.stringify({ type: "hello", data: { client: "qa-32", version: "0" } }));
			ws.onmessage = (event) => {
				const frame = String(event.data);
				const parsed = JSON.parse(frame) as { type?: string; data?: { conversations?: { id?: unknown }[] } };
				if (parsed.type === "state.snapshot") {
					const conv = parsed.data?.conversations?.[0]?.id;
					ws.send(JSON.stringify({ type: "input.text", conv: typeof conv === "string" ? conv : "main", data: { text: "/usage" } }));
					return;
				}
				const message = usageMessage(frame);
				if (message !== null) {
					clearTimeout(timer);
					resolve(message);
				}
			};
		});
		return `/usage 응답 ${answer.length}자: ${answer.split("\n")[0]}`;
	} finally {
		ws.close();
	}
}

async function voiceStep(state: RunState): Promise<string | null> {
	if (!state.options.withVoice) return null;
	const started = await http(web(state, "/api/settings/voice/install"), { method: "POST" });
	if (started.status !== 202) fail(`음성 설치 시작 HTTP ${started.status}: ${JSON.stringify(started.body)}`);
	const deadline = Date.now() + 90 * MINUTE;
	let last = "";
	while (Date.now() < deadline) {
		const status = (await http(web(state, "/api/settings/voice/install"))).body as { installed?: unknown; progress?: { state?: unknown; step?: unknown; message?: unknown; error?: unknown } } | null;
		const line = `${String(status?.progress?.state)} ${String(status?.progress?.step)}`;
		if (line !== last) console.log(`STEP voice-install progress ${line}`);
		last = line;
		if (status?.installed === true) return `음성 설치 완료(${line})`;
		if (status?.progress?.state === "failed") fail(`음성 설치 실패: ${String(status.progress.error ?? status.progress.message)}`);
		await Bun.sleep(5000);
	}
	fail("음성 설치가 90분 안에 끝나지 않았습니다");
}

async function useUpdateSource(state: RunState, file: string): Promise<void> {
	const configFile = join(state.l.zigminiHome, "config.env");
	writeFileSync(configFile, mergeConfigEnv(readFileSync(configFile, "utf8"), { ZIGMINI_UPDATE_SOURCE: file }), { mode: 0o600 });
	const out = await zsh(state, zig(state, "start"), { timeoutMs: 5 * MINUTE });
	expectCode(out, 0, "zigmini start (ZIGMINI_UPDATE_SOURCE 반영)");
}

async function updateStep(state: RunState): Promise<string | null> {
	if (state.options.fromRegistry !== null) return null;
	const { next } = state.versions;
	await useUpdateSource(state, tarball(state, next));
	const out = await zsh(state, zig(state, `update ${next}`), { timeoutMs: 20 * MINUTE });
	expectCode(out, 0, `zigmini update ${next}`);
	const version = await installedVersion(state);
	const current = await updateStatusVersion(state);
	const health = await waitHealth(state, (b) => b.omo === "ready", 2 * MINUTE);
	if (version !== next || current !== next || health?.omo !== "ready") fail(`업데이트 뒤 버전 ${version}, 게이트웨이 ${String(current)}, omo=${String(health?.omo)} (기대 ${next}, ready)`);
	const wrongBun = plistBunProblems(state);
	if (wrongBun.length > 0) fail(`업데이트 뒤 plist의 프로그램이 서비스 Bun이 아닙니다: ${wrongBun.join("; ")}`);
	return `${state.versions.base} → ${next}, omo=ready`;
}

async function rollbackStep(state: RunState): Promise<string | null> {
	if (state.options.fromRegistry !== null) return null;
	const { next, broken } = state.versions;
	await useUpdateSource(state, tarball(state, broken));
	const out = await zsh(state, zig(state, `update ${broken}`), { timeoutMs: 20 * MINUTE });
	expectCode(out, EXIT_FAILED, `실패하는 zigmini update ${broken}`);
	const result = ((await http(web(state, "/api/update/state"))).body as { result?: { ok?: unknown; rolledBack?: unknown; from?: unknown; to?: unknown } | null } | null)?.result;
	if (result?.ok !== false || result.rolledBack !== true) fail(`되돌리기 결과가 아닙니다: ${JSON.stringify(result)}`);
	const version = await installedVersion(state);
	const health = await waitHealth(state, (b) => b.omo === "ready", 2 * MINUTE);
	const current = await updateStatusVersion(state);
	if (version !== next || current !== next || health?.omo !== "ready") fail(`되돌린 뒤 버전 ${version}, 게이트웨이 ${String(current)}, omo=${String(health?.omo)} (기대 ${next}, ready)`);
	return `${next} → ${broken} 실패, 자동 되돌리기(rolledBack=true), ${next} omo=ready`;
}

async function gcStep(state: RunState): Promise<string> {
	const report = await http(web(state, "/api/gc"));
	const body = report.body as { kind?: unknown; total?: unknown; bytes?: unknown; counts?: unknown; candidates?: unknown } | null;
	if (report.status !== 200 || body?.kind !== "npm" || typeof body.total !== "number" || typeof body.bytes !== "number" || !Array.isArray(body.candidates) || typeof body.counts !== "object") {
		fail(`GC 보고 형식이 아닙니다: HTTP ${report.status} ${JSON.stringify(body)?.slice(0, 200)}`);
	}
	return `kind=npm, 후보 ${body.total}개 ${body.bytes}B, ${JSON.stringify(body.counts)}`;
}

async function uninstallStep(state: RunState): Promise<string> {
	const stop = await zsh(state, zig(state, "stop --uninstall"), { timeoutMs: 3 * MINUTE });
	expectCode(stop, 0, "zigmini stop --uninstall");
	const skip = [process.pid, ...(state.fakeModel === null ? [] : [state.fakeModel.pid])];
	const left = cleanupProblems({ ...cleanupState(state.l, skip), ports: busyPorts([state.l.ports.web, state.l.ports.app, state.l.ports.appTls, state.l.ports.bridge]), dirs: [] });
	if (left.length > 0) fail(`stop --uninstall 뒤에 남은 것: ${left.join("; ")}`);
	// 설치 안내서 제거 2·3.
	const remove = await zsh(state, "bun remove -g zigmini && rm -rf ~/.zigmini && ! command -v zigmini", { timeoutMs: 3 * MINUTE });
	expectCode(remove, 0, "bun remove -g zigmini, rm -rf ~/.zigmini");
	if (existsSync(state.l.zigminiHome)) fail("~/.zigmini가 남았습니다");
	return "라벨·plist·프로세스·포트 0, 패키지와 ~/.zigmini 삭제";
}

const SIGN_IN_FIXTURE = "test/fixtures/fake-oauth-provider.ts";
type FakeAuth = typeof import("../test/fixtures/fake-oauth-provider.ts");
const fakeAuth = async (): Promise<FakeAuth> => await import(join(REPO, SIGN_IN_FIXTURE)) as FakeAuth;

/**
 * Todo 11, page path: the agent folder without a key that loads the fake sign-in providers (one file in the run folder, as the
 * engine extension and as the auth gate script), the fake model and the gate in front of it. No install home yet.
 */
async function pageFakeAuthStep(state: RunState): Promise<string> {
	const { l } = state;
	for (const dir of [l.home, l.agentDir, l.work]) mkdirSync(dir, { recursive: true });
	chmodSync(l.agentDir, 0o700);
	const fixture = await fakeAuth();
	const extension = await bundleProgram(join(REPO, SIGN_IN_FIXTURE), l.work);
	for (const [name, text] of Object.entries(pageAgentFiles(extension, fixture.FAKE_KEY_PROVIDER, fixture.FAKE_AUTH_MODEL))) writeFileSync(join(l.agentDir, name), text, { mode: 0o600 });
	await startFakeModel(state);
	const gate = authGatePort(l);
	const program = startProgram(l, extension,
		{ FAKE_AUTH_PORT: String(gate), FAKE_AUTH_UPSTREAM: `http://127.0.0.1:${l.ports.model}`, FAKE_AUTH_LOG: join(l.work, "fake-auth.jsonl") });
	state.authGate = program.child;
	await waitListening(program, gate, "가짜 로그인 관문");
	if (existsSync(l.zigminiHome)) fail("페이지 경로 준비 뒤에 설치 홈이 있습니다");
	return `키 없는 에이전트 폴더(확장 ${fixture.FAKE_OAUTH_PROVIDER}, ${fixture.FAKE_KEY_PROVIDER}), 가짜 모델 ${l.ports.model}, 관문 ${gate}`;
}

interface PageSetupRun { readonly url: string; readonly done: Promise<Output>; readonly kill: () => void }

/** `zigmini setup --no-open` in a new terminal of the isolated account; resolves when it printed the setup page URL. */
async function startPageSetup(state: RunState): Promise<PageSetupRun> {
	const env = shellEnv(state.l, process.env);
	const problems = isolationProblems(env, state.l);
	if (problems.length > 0) fail(`격리 환경이 아닙니다: ${problems.join(", ")}`);
	const proc = Bun.spawn(["/bin/zsh", "-ic", zig(state, PAGE_SETUP)], { cwd: state.l.home, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		proc.kill("SIGKILL");
	}, 30 * MINUTE);
	const printed = Promise.withResolvers<string | null>();
	let stdout = "";
	const readOut = (async () => {
		const decoder = new TextDecoder();
		for await (const chunk of proc.stdout) {
			stdout += decoder.decode(chunk, { stream: true });
			const url = pageStartUrl(stdout);
			if (url !== null) printed.resolve(url);
		}
		printed.resolve(null);
	})();
	const done = (async (): Promise<Output> => {
		const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited, readOut]);
		clearTimeout(timer);
		return { code, stdout, stderr, timedOut };
	})();
	const url = await printed.promise;
	if (url === null) {
		const out = await done;
		fail(`setup이 설정 화면 주소를 출력하지 않았습니다 (종료 코드 ${out.code})\n${outputTail(out.stdout + out.stderr, 15)}`);
	}
	return { url, done, kill: () => proc.kill("SIGTERM") };
}

/** Runs the page steps; any failure ends the setup process before the step fails, so nothing keeps the page server open. */
async function drivePage<T>(run: PageSetupRun, body: (page: SetupPage) => Promise<T>): Promise<T> {
	try {
		return await body(await openSetupPage(run.url));
	} catch (error) {
		run.kill();
		await run.done;
		throw error;
	}
}

function expectStep(res: { status: number; body: Record<string, unknown> | null }, status: number, step: string | null, what: string): void {
	if (res.status !== status || (step !== null && res.body?.step !== step)) fail(`${what}: HTTP ${res.status} ${JSON.stringify(res.body)}`);
}

const PAGE_SETUP = "setup --no-open";

async function pageDeclineStep(state: RunState): Promise<string> {
	const run = await startPageSetup(state);
	await drivePage(run, async (page) => {
		expectStep(await setupCall(page, "/api/setup/language", { lang: "en" }), 200, "consent", "언어 선택");
		// The page's "Do not agree" button sends an empty answer (web/onboarding-bootstrap/app.js).
		const declined = await setupCall(page, "/api/setup/consent", { answer: "" });
		if (declined.status !== 200 || declined.body?.code !== "declined") fail(`동의 거부: HTTP ${declined.status} ${JSON.stringify(declined.body)}`);
	});
	const out = await run.done;
	expectCode(out, EXIT_DECLINED, "페이지에서 동의 거부한 setup");
	if (existsSync(state.l.zigminiHome)) fail(`동의하지 않았는데 설치 홈이 만들어졌습니다: ${readdirSync(state.l.zigminiHome).join(", ")}`);
	if (plistsOf(state.l).length > 0 || launchdLabels(state.l.labelPrefix).length > 0) fail("동의하지 않았는데 launchd 에이전트가 생겼습니다");
	return `설정 화면 주소 출력, 동의 거부 → 종료 코드 ${EXIT_DECLINED}, 설치 홈·launchd 없음`;
}

async function pageSetupStep(state: RunState): Promise<string> {
	const { l } = state;
	mkdirSync(l.zigminiHome, { recursive: true, mode: 0o700 });
	writeFileSync(join(l.zigminiHome, "config.env"), pageConfigEnv(l), { mode: 0o600 });
	const run = await startPageSetup(state);
	const phases: string[] = [];
	const started = await drivePage(run, async (page) => {
		expectStep(await setupCall(page, "/api/setup/language", { lang: "en" }), 200, "consent", "언어 선택");
		expectStep(await setupCall(page, "/api/setup/consent", { answer: CONSENT_WORD }), 200, "license", "동의");
		expectStep(await setupCall(page, "/api/setup/license", { accept: true }), 200, "install", "엔진 라이선스");
		expectStep(await setupCall(page, "/api/setup/install", {}), 202, "install", "엔진 설치 시작");
		const deadline = Date.now() + 20 * MINUTE;
		for (;;) {
			const now = await setupCall(page, "/api/setup/state");
			const phase = now.body?.phase;
			if (typeof phase === "string" && phases.at(-1) !== phase) phases.push(phase);
			if (now.body?.installing === false) {
				expectStep(now, 200, "start", `엔진 설치 끝(오류 ${String(now.body?.error)})`);
				break;
			}
			if (Date.now() > deadline) fail(`엔진 설치가 20분 안에 끝나지 않았습니다 (단계 ${phases.join(",")})`);
			await Bun.sleep(1000);
		}
		return await setupCall(page, "/api/setup/start", {}, 15 * MINUTE);
	});
	const out = await run.done;
	expectCode(out, 0, `zigmini ${PAGE_SETUP}`);
	if (started.body?.ok !== true || started.body.url !== web(state, "/setup")) fail(`시작 응답이 성공이 아닙니다: HTTP ${started.status} ${JSON.stringify(started.body)}`);
	const labels = launchdLabels(l.labelPrefix);
	for (const name of ["gateway", "bridge"]) {
		if (!labels.includes(`${l.labelPrefix}.${name}`)) fail(`launchd 라벨이 없습니다: ${l.labelPrefix}.${name}`);
		const home = execSync(["plutil", "-extract", "EnvironmentVariables.HOME", "raw", "-o", "-", join(l.launchAgents, `${l.labelPrefix}.${name}.plist`)]);
		if (home.stdout.trim() !== l.home) fail(`${name} plist의 HOME이 임시 홈이 아닙니다: ${home.stdout.trim()}`);
	}
	const wrongBun = plistBunProblems(state);
	if (wrongBun.length > 0) fail(`plist의 프로그램이 서비스 Bun이 아닙니다: ${wrongBun.join("; ")}`);
	return `페이지에서 언어·동의·라이선스·엔진 설치(${phases.join("→")})·시작, setup 종료 코드 0, 다음 주소 ${String(started.body.url)}, 라벨 ${labels.join(", ")}`;
}

async function pageGatewayStep(state: RunState): Promise<string> {
	const res = await fetch(web(state, "/setup"), { signal: AbortSignal.timeout(30_000) });
	const type = res.headers.get("content-type") ?? "";
	await res.arrayBuffer();
	if (res.status !== 200 || !type.startsWith("text/html")) fail(`게이트웨이 /setup: HTTP ${res.status} ${type}`);
	const health = await waitHealth(state, (b) => b.omo === "ready" && typeof b.accounts === "object" && b.accounts !== null, 3 * MINUTE);
	const accounts = health?.accounts as { ready?: unknown; needsAttention?: unknown } | undefined;
	if (health?.omo !== "ready" || accounts?.ready !== false) fail(`로그인 전 health가 omo=ready, accounts.ready=false가 아닙니다: ${JSON.stringify(health)}`);
	return `/setup HTTP 200 (${type.split(";")[0]}), omo=ready, accounts.ready=false, providers=${String(health.providers)}`;
}

async function pageSignInStep(state: RunState): Promise<string> {
	const { FAKE_KEY, FAKE_KEY_PROVIDER } = await fakeAuth();
	const res = await fetch(web(state, "/api/accounts/key"), {
		method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: FAKE_KEY_PROVIDER, key: FAKE_KEY }), signal: AbortSignal.timeout(MINUTE),
	});
	const text = await res.text();
	if (text.includes(FAKE_KEY)) fail("키 등록 응답에 키가 들어 있습니다");
	if (res.status !== 200) fail(`키 등록: HTTP ${res.status} ${text.slice(0, 300)}`);
	const health = await waitHealth(state, (b) => (b.accounts as { ready?: unknown } | undefined)?.ready === true, 2 * MINUTE);
	if ((health?.accounts as { ready?: unknown } | undefined)?.ready !== true) fail(`키 등록 뒤 accounts.ready가 true가 아닙니다: ${JSON.stringify(health)}`);
	const logs = join(state.l.zigminiHome, "logs");
	const names = existsSync(logs) ? readdirSync(logs) : [];
	const leaked = names.filter((name) => readFileSync(join(logs, name)).includes(FAKE_KEY));
	if (leaked.length > 0) fail(`키가 로그에 남았습니다: ${leaked.join(", ")}`);
	return `${FAKE_KEY_PROVIDER} 키 등록 HTTP 200 (${text.slice(0, 80)}), accounts.ready=true, 키는 응답·로그(${names.length}개)에 없음`;
}

/** Update logs and the error lines of the service logs, kept in the result before cleanup removes the run folder. */
function gateDiagnostics(l: Layout): Record<string, string> {
	const found: Record<string, string> = {};
	const sources: readonly [string, (text: string) => string[]][] = [
		[join(l.zigminiHome, "update"), (text) => text.split("\n").slice(-40)],
		[join(l.zigminiHome, "logs"), (text) => text.split("\n").filter((line) => /Cannot find module|error|FAILED|rollback|handoff/i.test(line)).slice(-20)],
	];
	for (const [dir, pick] of sources) {
		if (!existsSync(dir)) continue;
		for (const name of readdirSync(dir).filter((file) => file.endsWith(".log")).sort()) {
			const lines = pick(readFileSync(join(dir, name), "utf8")).filter((line) => line.trim() !== "");
			if (lines.length > 0) found[`${basename(dir)}/${name}`] = redact(lines.join("\n"));
		}
	}
	return found;
}

async function finalCleanup(state: RunState): Promise<void> {
	const started = performance.now();
	console.log("STEP cleanup start");
	if (state.gate !== undefined && state.steps.some((item) => item.status === "fail")) state.diagnostics = gateDiagnostics(state.l);
	for (const child of [state.fakeModel, state.authGate]) {
		if (child === null || child === undefined) continue;
		child.kill("SIGTERM");
		await child.exited;
	}
	state.cleanup = await cleanupRun(state.l, (line) => console.log(`  cleanup: ${line}`));
	const ms = Math.round(performance.now() - started);
	const status: StepStatus = state.cleanup.ok ? "pass" : "fail";
	const detail = state.cleanup.ok ? `정리 확인: 라벨·plist·프로세스·포트·폴더 0 (동작 ${state.cleanup.actions.length}개)` : state.cleanup.problems.join("; ");
	state.steps.push({ name: "cleanup", status, ms, detail });
	console.log(`STEP cleanup ${status} ${ms}ms ${detail}`);
}

async function preflightStep(l: Layout): Promise<string> {
	const env = shellEnv(l, process.env);
	const problems = isolationProblems(env, l);
	const busy = busyPorts(allPorts(l));
	const labels = launchdLabels(LABEL_ROOT);
	if (problems.length > 0 || busy.length > 0 || labels.length > 0 || existsSync(l.root) || existsSync(l.bunInstall)) {
		fail(`격리 조건 실패: ${[...problems, ...busy.map((p) => `port_in_use: ${p}`), ...labels.map((x) => `label_exists: ${x}`)].join(", ") || "run folder exists"}`);
	}
	mkdirSync(l.work, { recursive: true });
	mkdirSync(join(l.root, "tmp"), { recursive: true });
	return `홈 ${l.home}, BUN_INSTALL ${l.bunInstall}, 포트 ${PORT_BASE}-${PORT_BASE + 8}, 라벨 ${l.labelPrefix}.*`;
}

/** Improvement 393: `bun add -g <spec>` in the isolated account, then the installed command and its version. */
async function gateInstallStep(state: RunState, spec: string, expected: string): Promise<string> {
	const out = await zsh(state, `bun add -g ${quote(spec)}`, { timeoutMs: 10 * MINUTE });
	expectCode(out, 0, `bun add -g ${spec}`);
	const where = await zsh(state, "command -v zigmini", { timeoutMs: MINUTE });
	expectCode(where, 0, "command -v zigmini");
	if (where.stdout.trim() !== join(state.l.bunInstall, "bin", "zigmini")) fail(`zigmini가 격리 Bun 폴더에 없습니다: ${where.stdout.trim()}`);
	const version = await installedVersion(state);
	if (version !== expected) fail(`zigmini --version ${version} (기대 ${expected})`);
	return `zigmini ${version} 설치(${spec.startsWith("/") ? basename(spec) : spec})`;
}

/** The running gateway, its engine and the installed command all report the expected version. */
async function readyVersionStep(state: RunState, expected: string): Promise<string> {
	const health = await waitHealth(state, (body) => body.omo === "ready", 3 * MINUTE);
	const current = await updateStatusVersion(state);
	const version = await installedVersion(state);
	if (health?.omo !== "ready" || current !== expected || version !== expected) {
		fail(`health omo=${String(health?.omo)}, 게이트웨이 ${String(current)}, zigmini --version ${version} (기대 ready, ${expected})`);
	}
	return `omo=ready, 게이트웨이 ${expected}, zigmini --version ${version}`;
}

/** `zigmini update <version>` in a new terminal, answering the consent and schema prompts the way the operator would. */
async function answeredUpdate(state: RunState, version: string): Promise<Output & { readonly answered: readonly string[] }> {
	const env = shellEnv(state.l, process.env);
	const problems = isolationProblems(env, state.l);
	if (problems.length > 0) fail(`격리 환경이 아닙니다: ${problems.join(", ")}`);
	const proc = Bun.spawn(["/bin/zsh", "-ic", zig(state, `update ${quote(version)}`)], { cwd: state.l.home, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		proc.kill("SIGKILL");
	}, 20 * MINUTE);
	const answered: string[] = [];
	let stdout = "";
	const readOut = (async () => {
		const decoder = new TextDecoder();
		for await (const chunk of proc.stdout) {
			stdout += decoder.decode(chunk, { stream: true });
			for (let next = promptAnswer(stdout, answered); next !== null; next = promptAnswer(stdout, answered)) {
				answered.push(next.name);
				proc.stdin.write(`${next.answer}\n`);
				proc.stdin.flush();
			}
		}
	})();
	const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited, readOut]);
	clearTimeout(timer);
	proc.stdin.end();
	return { code, stdout, stderr, timedOut, answered };
}

/** Improvement 393 (b): the baseline's own `zigmini update` moves to the candidate tarball through the generation handoff. */
async function gateUpdateStep(state: RunState): Promise<string> {
	const candidate = state.gate!.candidate;
	await useUpdateSource(state, candidate.file);
	// Baseline setup with --access lan writes the isolated app port to config.env.
	const appPort = () => parseConfigEnv(readFileSync(join(state.l.zigminiHome, "config.env"), "utf8")).ZGW_LAN_PORT;
	const before = appPort();
	if (before !== String(state.l.ports.app)) fail("기준 설치가 격리 설정 ZGW_LAN_PORT를 기록하지 않았습니다");
	const out = await answeredUpdate(state, candidate.version);
	await waitHealth(state, () => true, 2 * MINUTE);
	const result = ((await http(web(state, "/api/update/state")).catch(() => null))?.body as { result?: { ok?: unknown; rolledBack?: unknown; to?: unknown; message?: unknown } | null } | null)?.result ?? null;
	const seen = `답한 질문 ${out.answered.join(",") || "없음"}, 결과 ${JSON.stringify(result)}`;
	if (out.timedOut || out.code !== 0) fail(`zigmini update ${candidate.version}: ${out.timedOut ? "시간 초과" : `종료 코드 ${out.code}`}, ${seen}\n${outputTail(out.stdout + out.stderr, 15)}`);
	if (result?.ok !== true || result.rolledBack !== false || result.to !== candidate.version) fail(`업데이트 결과가 성공이 아닙니다: ${seen}`);
	const wrongBun = plistBunProblems(state);
	if (wrongBun.length > 0) fail(`업데이트 뒤 plist의 프로그램이 서비스 Bun이 아닙니다: ${wrongBun.join("; ")}`);
	const ready = await readyVersionStep(state, candidate.version);
	if (appPort() !== before) fail("업데이트 뒤 격리 설정 ZGW_LAN_PORT가 바뀌었습니다");
	return `${state.gate!.baseline?.version} → ${candidate.version}, ${seen}, ${ready}, ZGW_LAN_PORT 보존`;
}

async function runGateScenario(gate: GateScenario, id: string, outFile: string): Promise<{ readonly ok: boolean; readonly failed: readonly string[] }> {
	const l = layout(id);
	const options = { mode: "run", withVoice: false, apk: null, fromRegistry: null, out: outFile } as const;
	const state: RunState = { options, l, versions: qaVersions(id), startedAt: new Date().toISOString(), outFile, steps: [], apk: null, tarballs: [gate.candidate], serviceBun: null, fakeModel: null, cleanup: null, gate };
	console.log(`GATE ${gate.scenario} RUN_ID ${id} RESULT ${outFile}`);
	console.log(`정리 명령(중단되었을 때): bun scripts/fresh-install-check.ts --cleanup ${id}`);
	try {
		await step(state, "preflight", [], () => preflightStep(l));
		// Both first steps create the run's home, the cwd of every shell command that follows.
		if (gate.scenario === "page") await step(state, "page-fake-auth", ["preflight"], () => pageFakeAuthStep(state));
		else await step(state, "fake-model", ["preflight"], () => fakeModelStep(state));
		await step(state, "readme-1-bun-install", ["preflight"], () => bunInstallStep(state));
		await step(state, "readme-2-new-terminal", ["readme-1-bun-install"], () => bunVersionStep(state));
		await step(state, "service-bun", ["readme-2-new-terminal"], () => serviceBunStep(state));
		if (gate.scenario === "page") {
			await step(state, "install-candidate", ["readme-2-new-terminal", "service-bun"], () => gateInstallStep(state, gate.candidate.file, gate.candidate.version));
			await step(state, "page-consent-decline", ["install-candidate", "page-fake-auth"], () => pageDeclineStep(state));
			await step(state, "page-setup", ["page-consent-decline"], () => pageSetupStep(state));
			await step(state, "page-gateway-setup", ["page-setup"], () => pageGatewayStep(state));
			await step(state, "page-sign-in", ["page-gateway-setup"], () => pageSignInStep(state));
		} else if (gate.scenario === "fresh") {
			await step(state, "install-candidate", ["readme-2-new-terminal", "service-bun"], () => gateInstallStep(state, gate.candidate.file, gate.candidate.version));
			await step(state, "readme-4-setup", ["install-candidate", "fake-model"], () => setupStep(state));
			await step(state, "candidate-ready", ["readme-4-setup"], () => readyVersionStep(state, gate.candidate.version));
		} else {
			const base = gate.baseline!.version;
			await step(state, "install-baseline", ["readme-2-new-terminal", "service-bun"], () => gateInstallStep(state, `zigmini@${base}`, base));
			await step(state, "readme-4-setup", ["install-baseline", "fake-model"], () => setupStep(state));
			await step(state, "baseline-ready", ["readme-4-setup"], () => readyVersionStep(state, base));
			await step(state, "update-to-candidate", ["baseline-ready"], () => gateUpdateStep(state));
		}
	} finally {
		await finalCleanup(state);
		writeResult(state, true);
	}
	const summary = summarize(state.steps);
	console.log(`GATE ${gate.scenario} RESULT_OK ${summary.ok && state.cleanup?.ok === true} passed=${summary.passed} failed=${summary.failed}`);
	return {
		ok: summary.ok && state.cleanup?.ok === true,
		failed: state.steps.filter((item) => item.status === "fail").map((item) => `${item.name}: ${item.detail.split("\n")[0]}`),
	};
}

export interface GateOutcome { readonly ok: boolean; readonly evidence: string; readonly problems: readonly string[] }

/**
 * Improvement 393: the pre-publish install and update check of one candidate tarball. Both scenarios always run (so one
 * run shows every failure), each in its own isolated account that is cleaned up whatever happens. The summary JSON lists
 * the candidate, the baseline rule's choice and each scenario's result file.
 */
export async function runReleaseGate(options: ReleaseGateOptions, now: Date = new Date()): Promise<GateOutcome> {
	const id = makeRunId(now);
	const problems: string[] = [];
	const pkgText = existsSync(options.candidate) ? tarEntry(options.candidate, "package/package.json") : null;
	let version: unknown = null;
	try {
		version = pkgText === null ? null : (JSON.parse(pkgText) as { version?: unknown }).version;
	} catch {
		version = null;
	}
	const evidence = resolve(options.out ?? join(REPO, GATE_EVIDENCE_DIR, typeof version === "string" ? version : "unknown", `${id}.json`));
	const summary: Record<string, unknown> = { improvement: 393, id, startedAt: now.toISOString() };
	const finish = (ok: boolean): GateOutcome => {
		Object.assign(summary, { finishedAt: new Date().toISOString(), ok, problems });
		mkdirSync(dirname(evidence), { recursive: true });
		writeFileSync(evidence, tildeHome(`${JSON.stringify(summary, null, 2)}\n`));
		return { ok, evidence, problems };
	};
	if (typeof version !== "string" || parseVersion(version) === null) {
		problems.push(`candidate_unreadable: ${basename(options.candidate)}의 package.json 버전을 읽지 못했습니다`);
		return finish(false);
	}
	const bytes = readFileSync(options.candidate);
	const candidate: Tarball = { version, file: resolve(options.candidate), sha256: sha256(bytes), size: bytes.length };
	summary.candidate = { version, file: basename(candidate.file), sha256: candidate.sha256, size: candidate.size };
	const broken = parseBrokenVersions(readFileSync(join(REPO, BROKEN_VERSIONS_FILE), "utf8"));
	if (typeof broken === "string") {
		problems.push(`${BROKEN_VERSIONS_FILE}: ${broken}`);
		return finish(false);
	}
	let doc: unknown = null;
	try {
		const res = await fetch(registryUrl(process.env), { signal: AbortSignal.timeout(30_000) });
		if (res.ok) doc = await res.json();
		else problems.push(`registry_http: ${res.status}`);
	} catch (error) {
		problems.push(`registry_unreachable: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (problems.length > 0) return finish(false);
	const baseline = chooseBaseline(version, doc, broken);
	if (typeof baseline === "string") {
		problems.push(baseline);
		return finish(false);
	}
	summary.baseline = baseline;
	console.log(`RELEASE_GATE candidate ${version} sha256 ${candidate.sha256.slice(0, 12)}, baseline ${baseline.version} (latest ${baseline.latest}, 건너뜀 ${baseline.skipped.map((item) => item.version).join(",") || "없음"})`);
	const stem = evidence.replace(/\.json$/, "");
	const scenarios: Record<string, { ok: boolean; result: string }> = {};
	for (const [index, scenario] of GATE_SCENARIOS.entries()) {
		const outcome = await runGateScenario({ scenario, candidate, baseline: scenario === "update" ? baseline : null },
			makeRunId(new Date(now.getTime() + index * 1000)), `${stem}-${scenario}.json`);
		scenarios[scenario] = { ok: outcome.ok, result: relative(dirname(evidence), `${stem}-${scenario}.json`) };
		problems.push(...outcome.failed.map((line) => `${scenario} ${line}`));
	}
	summary.scenarios = scenarios;
	return finish(Object.values(scenarios).every((scenario) => scenario.ok));
}

export async function runCheck(options: Extract<Options, { mode: "run" }>, now: Date = new Date()): Promise<number> {
	const id = makeRunId(now);
	const l = layout(id);
	const outFile = options.out ?? join(REPO, ".omo/evidence/npm-distribution/fresh-install", `${id}.json`);
	const state: RunState = { options, l, versions: qaVersions(id), startedAt: now.toISOString(), outFile, steps: [], apk: null, tarballs: [], serviceBun: null, fakeModel: null, cleanup: null };
	console.log(`RUN_ID ${id}`);
	console.log(`PID ${process.pid}`);
	console.log(`RESULT ${outFile}`);
	console.log(`정리 명령(중단되었을 때): bun scripts/fresh-install-check.ts --cleanup ${id}`);
	try {
		await step(state, "preflight", [], () => preflightStep(l));
		await step(state, "pack", ["preflight"], () => packStep(state));
		await step(state, "fake-model", ["preflight"], () => fakeModelStep(state));
		await step(state, "readme-1-bun-install", ["preflight"], () => bunInstallStep(state));
		await step(state, "readme-2-new-terminal", ["readme-1-bun-install"], () => bunVersionStep(state));
		await step(state, "service-bun", ["readme-2-new-terminal"], () => serviceBunStep(state));
		await step(state, "readme-3-bun-add", ["pack", "readme-2-new-terminal", "service-bun"], () => addStep(state));
		await step(state, "document-helpers", ["readme-3-bun-add"], () => documentHelperStep(state));
		await step(state, "consent-decline", ["readme-3-bun-add", "fake-model"], () => declineStep(state));
		await step(state, "readme-4-setup", ["consent-decline"], () => setupStep(state));
		await step(state, "health", ["readme-4-setup"], () => healthStep(state));
		await step(state, "doctor", ["readme-4-setup"], () => doctorStep(state));
		await step(state, "enroll", ["readme-4-setup"], () => enrollStep(state));
		await step(state, "apk-download", ["readme-4-setup"], () => apkStep(state));
		await step(state, "usage", ["readme-4-setup"], () => usageStep(state));
		await step(state, "voice", ["readme-4-setup"], () => voiceStep(state));
		await step(state, "update", ["readme-4-setup"], () => updateStep(state));
		await step(state, "update-rollback", ["update"], () => rollbackStep(state));
		await step(state, "gc", ["readme-4-setup"], () => gcStep(state));
		await step(state, "uninstall", ["readme-3-bun-add"], () => uninstallStep(state));
	} finally {
		await finalCleanup(state);
		writeResult(state, true);
	}
	const summary = summarize(state.steps);
	console.log(`RESULT_OK ${summary.ok} passed=${summary.passed} failed=${summary.failed} skipped=${summary.skipped} ${outFile}`);
	return summary.ok ? EXIT_OK : EXIT_FAILED;
}

export async function main(argv: readonly string[]): Promise<number> {
	const options = parseArgs(argv);
	if (typeof options === "string") {
		console.error(`${options}\n\n${USAGE}`);
		return EXIT_USAGE;
	}
	if (options.mode === "release-gate") {
		const outcome = await runReleaseGate(options);
		for (const problem of outcome.problems) console.log(`RELEASE_GATE_PROBLEM ${redact(problem)}`);
		console.log(`RELEASE_GATE ok=${outcome.ok} ${tildeHome(outcome.evidence)}`);
		return outcome.ok ? EXIT_OK : EXIT_FAILED;
	}
	if (options.mode === "cleanup") {
		const result = await cleanupRun(layout(options.id), (line) => console.log(line));
		console.log(JSON.stringify({ id: options.id, ...result }, null, 2));
		return result.ok ? EXIT_OK : EXIT_FAILED;
	}
	if (options.mode === "schema-update") {
		const { runSchemaUpdate } = await import("../test/fixtures/schema-update-handoff.ts");
		const controlFile = process.env.ZGW_SCHEMA_QA_WEB_CONTROL_FILE;
		if (controlFile) {
			const { inspectIncompatibleUpdate } = await import("../test/fixtures/schema-update-web.ts");
			return await runSchemaUpdate(options, (context) => inspectIncompatibleUpdate(context, controlFile));
		}
		return await runSchemaUpdate(options);
	}
	return await runCheck(options);
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
