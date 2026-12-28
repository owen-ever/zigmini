import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as MigrateModule from "../../src/cli/migrate.ts";
import type * as InstallModule from "../../src/voice/install.ts";
import { newRecord, writeConsent } from "../../src/consent/consent.ts";
import { parseConfigEnv } from "../../src/cli/launchd.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for plan Todo 30 (src/cli/migrate.ts). They take the module as a parameter so the mutation run
// can execute them against a mutated copy of src/. The old home, the checkout and the new home are temp folders; the
// scripts, the CLI, health, ports, Docker and launchd are fakes that record their calls.

export interface Modules { readonly migrate: typeof MigrateModule; readonly install: typeof InstallModule }
type RunDeps = MigrateModule.MigrateRunDeps;

export const NOTICE = { version: 1, text: "qa 권한 안내" } as const;
export const PINNED = "5.1.30";
export const UV = "/opt/qa/bin/uv";
export const LEGACY_PATH = "/opt/qa/bin:/usr/local/bin:/usr/bin:/bin";
/** LEGACY_PATH as config.env gets it (bug 98): Bun's folder first, then the old folders that pass setup's launchd PATH rule. */
export const SERVICE_PATH = `/b/bin:${LEGACY_PATH}`;
export const PORTS = { ZGW_PORT: "18600", ZGW_LAN_PORT: "18601", ZGW_OMO_PORT: "18602", ZGW_STT_PORT: "18603", ZGW_TTS_PORT: "18604" } as const;
export const PREFIX = "com.zigmini.qa-30";

export const COMPOSE = `services:
  gateway:
    build:
      context: .
    image: zigmini-gateway:dev
    ports:
      - "127.0.0.1:\${ZGW_WEB_PORT:-8700}:8700"
    environment:
      ZGW_LAN_PORT: 8701
      ZGW_OMO_URL: ws://host.docker.internal:\${ZGW_OMO_PORT:-18990}
      ZGW_OMO_TOKEN_FILE: /run/secrets/omo-ws-token
      ZGW_OMO_CWD: \${ZGW_OMO_CWD:-\${HOME}}
      ZGW_OMO_SESSION_DIR: \${HOME}/.zigmini-gateway/omo-agent/sessions
      ZGW_OMO_PERMISSION_PRESET: full-access
      ZGW_MEDIA_HOST_DIR: \${HOME}/.zigmini-gateway/gateway-data/media
      ZGW_STT_BASE_URL: http://host.docker.internal:\${ZGW_STT_PORT:-8787}/v1
      ZGW_TTS_MODEL: Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit
      ZGW_TTS_VOICE: "\${ZGW_TTS_VOICE:-sohee}"
      ZGW_EMPTY: \${ZGW_NOT_SET}
    volumes:
      - \${HOME}/.zigmini-gateway/gateway-data:/data
    restart: unless-stopped
  other:
    environment:
      OTHER_ONLY: yes
volumes:
  data: {}
`;

export interface Box {
	readonly root: string;
	readonly user: string;
	readonly from: string;
	readonly checkout: string;
	readonly home: string;
	readonly deps: RunDeps;
	readonly calls: string[];
	readonly out: string[];
	readonly err: string[];
	clock: number;
}

export interface BoxOptions {
	readonly health?: readonly (MigrateModule.Health | null)[];
	readonly busyPorts?: readonly number[];
	readonly docker?: boolean;
	readonly consent?: boolean;
	readonly engineTarget?: string | null;
	readonly uv?: string | null;
	readonly voice?: "on" | "off";
	readonly fail?: readonly string[];
	readonly voiceProblem?: string | null;
	readonly enroll?: boolean;
	readonly env?: Readonly<Record<string, string>>;
	readonly servicePath?: string | null;
	readonly db?: "ok" | "garbage" | "missing" | "index-corrupt";
	readonly idleMaxMs?: number;
	readonly rollbackMaxMs?: number;
}

export function legacyFixture(root: string, options: BoxOptions = {}): { user: string; from: string; checkout: string } {
	const user = join(root, "user");
	const from = join(user, ".zigmini-gateway");
	const checkout = join(root, "checkout");
	for (const dir of [join(from, "gateway-data", "media"), join(from, "gateway-data", "transcripts"), join(from, "secrets"), join(from, "omo-agent", "sessions"), checkout]) mkdirSync(dir, { recursive: true });
	const db = join(from, "gateway-data", "gateway.sqlite");
	if ((options.db ?? "ok") === "ok") {
		const sqlite = new Database(db);
		sqlite.run("CREATE TABLE sessions (id TEXT PRIMARY KEY, session_path TEXT NOT NULL)");
		sqlite.query("INSERT INTO sessions VALUES (?, ?)").run("s1", join(from, "omo-agent", "sessions", "s1.jsonl"));
		sqlite.close();
	} else if (options.db === "index-corrupt") {
		const sqlite = new Database(db);
		sqlite.run("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
		sqlite.run("CREATE INDEX iv ON t(v)");
		for (let i = 0; i < 20; i++) sqlite.query("INSERT INTO t (v) VALUES (?)").run(`key-${String(i).padStart(3, "0")}`);
		const { rootpage } = sqlite.query("SELECT rootpage FROM sqlite_master WHERE name = 'iv'").get() as { rootpage: number };
		const { page_size } = sqlite.query("PRAGMA page_size").get() as { page_size: number };
		sqlite.close();
		const bytes = readFileSync(db);
		const page = bytes.subarray((rootpage - 1) * page_size, rootpage * page_size);
		page[page.indexOf(Buffer.from("key-007")) + 6] = "X".charCodeAt(0);
		writeFileSync(db, bytes);
	} else if (options.db === "garbage") writeFileSync(db, "this is not a sqlite database at all, just text ".repeat(20));
	writeFileSync(join(from, "gateway-data", "voice-setting"), `${options.voice ?? "on"}\n`);
	writeFileSync(join(from, "gateway-data", "media", "a.jpg"), "jpeg");
	writeFileSync(join(from, "gateway-data", "transcripts", "t.jsonl"), "{}\n");
	writeFileSync(join(from, "secrets", "omo-ws-token"), "qa-token-value-0001", { mode: 0o600 });
	chmodSync(join(from, "secrets", "omo-ws-token"), 0o600);
	writeFileSync(join(from, "secrets", "notion-token"), "", { mode: 0o640 });
	chmodSync(join(from, "secrets", "notion-token"), 0o640);
	chmodSync(join(from, "secrets"), 0o700);
	writeFileSync(join(from, "omo-agent", "sessions", "s1.jsonl"), "{\"type\":\"session\"}\n");
	for (const name of [`${PINNED}-zgw`, PINNED, "5.0.0", `${PINNED}-zgw.10`, `${PINNED}-zgw.0`]) {
		mkdirSync(join(from, "omo", name, "node_modules", ".bin"), { recursive: true });
		writeFileSync(join(from, "omo", name, "node_modules", ".bin", "omo"), `#!/bin/sh\necho ${name}\n`);
	}
	symlinkSync("../omo-ai/bin", join(from, "omo", `${PINNED}-zgw`, "node_modules", "omo-link"));
	const target = options.engineTarget === undefined ? `${PINNED}-zgw` : options.engineTarget;
	if (target !== null) symlinkSync(target, join(from, "omo", "current"));
	writeFileSync(join(checkout, "compose.yaml"), COMPOSE);
	return { user, from, checkout };
}

export function box(options: BoxOptions = {}): Box & { cleanup(): void } {
	const root = mkdtempSync(join(tmpdir(), "zgw-cli-migrate-"));
	const { user, from, checkout } = legacyFixture(root, options);
	const home = join(root, "new-home");
	if (options.consent ?? true) writeConsent(home, newRecord(NOTICE, "0.0.0-qa", new Date("2026-10-15T00:00:00Z")));
	const calls: string[] = [];
	const out: string[] = [];
	const err: string[] = [];
	const health = [...(options.health ?? [{ status: 200, busy: false, omo: "ready" }])];
	const fail = new Set(options.fail ?? []);
	const env = { HOME: user, ZIGMINI_HOME: home, ZGW_HOME: from, ZGW_DATA_DIR: join(from, "gateway-data"), ZIGMINI_LAUNCHD_PREFIX: PREFIX, ...PORTS, ...options.env };
	let migrate: typeof MigrateModule | null = null;
	const result: Box & { cleanup(): void } = {
		root, user, from, checkout, home, calls, out, err, clock: 0,
		deps: undefined as unknown as RunDeps,
		cleanup: () => rmSync(root, { recursive: true, force: true }),
	};
	const deps: RunDeps = {
		paths: undefined as unknown as RunDeps["paths"],
		env,
		userHome: user,
		packageRoot: "/pkg",
		bunPath: "/b/bin/bun",
		isDir: (path) => !path.includes("missing"),
		uid: 501,
		pinnedEngine: PINNED,
		notice: () => NOTICE,
		dockerRunning: (dir) => { calls.push(`docker:${dir}`); return options.docker ?? false; },
		portBusy: async (port) => (options.busyPorts ?? []).includes(port),
		legacyServicePath: (plist) => { calls.push(`plist:${plist}`); return options.servicePath === undefined ? LEGACY_PATH : options.servicePath; },
		which: (command) => command === "uv" ? (options.uv === undefined ? UV : options.uv) : null,
		installEngine: async (dir) => { calls.push(`installEngine:${dir}`); return `${PINNED}-zgw`; },
		now: () => new Date("2026-10-15T12:34:56.789Z"),
		out: (text) => { out.push(text); },
		err: (text) => { err.push(text); },
		health: async () => { calls.push("health"); return health.length > 1 ? health.shift()! : health[0]!; },
		sleep: async (ms) => { calls.push(`sleep:${ms}`); await new Promise((resolve) => setTimeout(resolve, 0)); result.clock += ms; },
		clock: () => result.clock,
		idlePollMs: 10,
		idleMaxMs: options.idleMaxMs ?? 1000,
		rollbackMaxMs: options.rollbackMaxMs ?? 100,
		runScript: async (dir, script, args) => { const call = `script:${script}${args.length ? ` ${args.join(" ")}` : ""}`; calls.push(call); strictEqual(dir, checkout); return fail.has(call) ? 1 : 0; },
		zigmini: async (args) => { const call = `zigmini:${args.join(" ")}`; calls.push(call); return fail.has(call) ? 1 : 0; },
		voiceCheck: async () => { calls.push("voiceCheck"); return options.voiceProblem ?? null; },
		enrollPing: async (domain) => { calls.push(`enroll:${domain}`); return options.enroll ?? true; },
		selfCleanup: () => { calls.push("selfCleanup"); },
	};
	Object.defineProperty(result, "deps", { get: () => {
		if (migrate === null) throw new Error("bind modules first");
		return deps;
	} });
	(result as { bind?: (m: typeof MigrateModule) => void }).bind = (m) => {
		migrate = m;
		(deps as { paths: RunDeps["paths"] }).paths = m.targetPaths(env);
	};
	return result;
}

export async function withBox(m: Modules, options: BoxOptions, body: (b: Box) => Promise<void> | void): Promise<void> {
	const b = box(options);
	(b as unknown as { bind: (mod: typeof MigrateModule) => void }).bind(m.migrate);
	try {
		await body(b);
	} finally {
		b.cleanup();
	}
}

/** sha256 over every entry's relative path, type, mode bits and content (link target for symlinks). */
export function treeHash(dir: string): string {
	const hash = createHash("sha256");
	const visit = (path: string, rel: string): void => {
		const stat = lstatSync(path);
		hash.update(`${rel}\0${stat.mode & 0o7777}\0`);
		if (stat.isSymbolicLink()) hash.update(`link:${readlinkSync(path)}`);
		else if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name), `${rel}/${name}`);
		else hash.update(readFileSync(path));
		hash.update("\n");
	};
	visit(dir, ".");
	return hash.digest("hex");
}

const BASE = (b: Box) => ({ from: b.from, checkout: b.checkout, dryRun: false, acceptLicense: false });
const text = (lines: readonly string[]) => lines.join("");

export function expectedUpdates(b: Box, path: string | null = SERVICE_PATH, lanHost = "0.0.0.0"): Record<string, string> {
	const home = b.home;
	const updates: Record<string, string> = {
		ZGW_LAN_PORT: "18601",
		ZGW_OMO_URL: "ws://127.0.0.1:18602",
		ZGW_OMO_TOKEN_FILE: join(home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: b.user,
		ZGW_OMO_SESSION_DIR: join(b.from, "omo-agent", "sessions"),
		ZGW_OMO_PERMISSION_PRESET: "full-access",
		ZGW_MEDIA_HOST_DIR: join(home, "data", "media"),
		ZGW_STT_BASE_URL: "http://127.0.0.1:18603/v1",
		ZGW_TTS_MODEL: "Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit",
		ZGW_TTS_VOICE: "sohee",
		ZGW_PORT: "18600",
		ZGW_LAN_HOST: lanHost,
		ZGW_OMO_PORT: "18602",
		ZGW_STT_PORT: "18603",
		ZGW_TTS_PORT: "18604",
	};
	if (path !== null) updates.PATH = path;
	return updates;
}

const SUCCESS_CALLS = (b: Box) => [
	"script:stop.sh",
	`docker:${b.checkout}`,
	"script:host/launchd/install.sh --uninstall",
	"script:host/launchd/install-voice-watch.sh --uninstall",
	"zigmini:setup --non-interactive --accept-license --access domain --domain https://qa.example.test",
	"zigmini:start",
	"zigmini:doctor --json",
	"voiceCheck",
	"enroll:https://qa.example.test",
	"selfCleanup",
];
const ROLLBACK_CALLS = ["zigmini:stop --uninstall", "script:host/launchd/install.sh", "script:host/launchd/install-voice-watch.sh"];
const RUN = (b: Box) => ({ ...BASE(b), acceptLicense: true, access: "domain" as const, domain: "https://qa.example.test" });
const noPlist = (calls: readonly string[]) => calls.filter((call) => !call.startsWith("plist:"));
const readResult = (b: Box) => JSON.parse(readFileSync(join(b.home, "migrate-result.json"), "utf8")) as { outcome: string; rolledBack: boolean; steps: { name: string; ok: boolean; detail?: string }[] };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "migrate arguments: defaults, flags, and refusals", run: ({ migrate }) => {
		deepStrictEqual(migrate.parseMigrateArgs([], "/u"), { from: "/u/.zigmini-gateway", checkout: "/u/Developer/zigmini-gateway", dryRun: false, acceptLicense: false });
		deepStrictEqual(migrate.parseMigrateArgs(["--from", "/old", "--checkout", "/repo", "--dry-run", "--accept-license"], "/u"), { from: "/old", checkout: "/repo", dryRun: true, acceptLicense: true });
		strictEqual(migrate.parseMigrateArgs(["--access", "lan"], "/u"), "알 수 없는 옵션: --access");
		strictEqual(migrate.parseMigrateArgs(["--from"], "/u"), "--from 에 값이 필요합니다");
		strictEqual(migrate.parseMigrateArgs(["--from", ""], "/u"), "--from 에 값이 필요합니다");
		strictEqual(migrate.parseMigrateArgs(["--from", "--dry-run"], "/u"), "--from 에 값이 필요합니다");
		strictEqual(migrate.parseMigrateArgs(["--from", "/a\nb"], "/u"), "--from 값에 줄바꿈이나 NUL 문자를 쓸 수 없습니다");
		strictEqual(migrate.parseMigrateArgs(["--from", "/a\rb"], "/u"), "--from 값에 줄바꿈이나 NUL 문자를 쓸 수 없습니다");
		strictEqual(migrate.parseMigrateArgs(["--from", "/a\0b"], "/u"), "--from 값에 줄바꿈이나 NUL 문자를 쓸 수 없습니다");
		strictEqual((migrate.parseMigrateArgs(["--from", "rel/old"], "/u") as MigrateModule.MigrateOptions).from, join(process.cwd(), "rel/old"));
	} },
	{ name: "migrate-run arguments: access and domain checks, license accepted", run: ({ migrate }) => {
		deepStrictEqual(migrate.parseMigrateRunArgs(["--access", "domain", "--domain", "https://dm.example.test"], "/u"),
			{ from: "/u/.zigmini-gateway", checkout: "/u/Developer/zigmini-gateway", dryRun: false, acceptLicense: true, access: "domain", domain: "https://dm.example.test" });
		strictEqual((migrate.parseMigrateRunArgs(["--access", "lan"], "/u") as MigrateModule.MigrateRunOptions).access, "lan");
		strictEqual((migrate.parseMigrateRunArgs([], "/u") as MigrateModule.MigrateRunOptions).acceptLicense, true);
		strictEqual(migrate.parseMigrateRunArgs(["--access", "wifi"], "/u"), "--access 는 tailscale, lan, domain 중 하나입니다");
		strictEqual(migrate.parseMigrateRunArgs(["--access", "lan", "--domain", "https://x.test"], "/u"), "--domain 은 --access domain 과 함께 씁니다");
		strictEqual(migrate.parseMigrateRunArgs(["--domain", "https://x.test"], "/u"), "--domain 은 --access domain 과 함께 씁니다");
		strictEqual(migrate.parseMigrateRunArgs(["--access", "domain"], "/u"), "--access domain 에는 --domain <https://주소> 가 필요합니다");
		strictEqual(migrate.parseMigrateRunArgs(["--access", "domain", "--domain", "http://x.test"], "/u"), "--access domain 에는 --domain <https://주소> 가 필요합니다");
		strictEqual(migrate.parseMigrateRunArgs(["--bogus"], "/u"), "알 수 없는 옵션: --bogus");
	} },
	{ name: "the target home ignores the old shell's ZGW_HOME and per-path variables", run: ({ migrate }) => {
		const env: Record<string, string> = { HOME: "/u", ZGW_PORT: "18600", ZIGMINI_LAUNCHD_PREFIX: PREFIX };
		for (const name of migrate.LEGACY_PATH_VARIABLES) env[name] = `/u/.zigmini-gateway/${name}`;
		const paths = migrate.targetPaths(env, () => false);
		strictEqual(paths.home, "/u/.zigmini");
		strictEqual(paths.data, "/u/.zigmini/data");
		strictEqual(paths.sessions, "/u/.zigmini/sessions");
		strictEqual(paths.omoTokenFile, "/u/.zigmini/secrets/omo-ws-token");
		strictEqual(paths.voiceSettingFile, "/u/.zigmini/data/voice-setting");
		strictEqual(paths.bridgeSocket, "/u/.zigmini/run/omo-rpc.sock");
		strictEqual(paths.transcripts, "/u/.zigmini/data/transcripts");
		strictEqual(paths.media, "/u/.zigmini/data/media");
		strictEqual(paths.ports.web, 18600);
		strictEqual(paths.launchdPrefix, PREFIX);
		strictEqual(migrate.targetPaths({ ...env, ZIGMINI_HOME: "/n" }, () => false).home, "/n");
		strictEqual(env.ZGW_HOME, "/u/.zigmini-gateway/ZGW_HOME");
	} },
	{ name: "compose interpolation: nested defaults, set values, empty as unset", run: ({ migrate }) => {
		strictEqual(migrate.interpolate("${A:-${B}}/x", { B: "/b" }), "/b/x");
		strictEqual(migrate.interpolate("${A:-${B}}/x", { A: "/a", B: "/b" }), "/a/x");
		strictEqual(migrate.interpolate("${A:-${B:-deep}}", {}), "deep");
		strictEqual(migrate.interpolate("${A:-d}", { A: "" }), "d");
		strictEqual(migrate.interpolate("${A}", {}), "");
		strictEqual(migrate.interpolate("pre-${A}-post", { A: "v" }), "pre-v-post");
		strictEqual(migrate.interpolate("no vars $ {x}", {}), "no vars $ {x}");
		strictEqual(migrate.interpolate("${A}${B}", { A: "1", B: "2" }), "12");
		strictEqual(migrate.interpolate("ws://h:${P:-18990}", { P: "18602" }), "ws://h:18602");
		strictEqual(migrate.interpolate("x${A", { A: "v" }), "x${A");
		strictEqual(migrate.interpolate("${:-d}", {}), "d");
		strictEqual(migrate.interpolate("${A}", { A: "${A}" }), "${A}");
		strictEqual(migrate.interpolate("${A:-${B}}", { B: "c${d}" }), "c${d}");
	} },
	{ name: "compose parsing reads services.gateway.environment only", run: ({ migrate }) => {
		const env = migrate.composeEnvironment(COMPOSE);
		deepStrictEqual(Object.keys(env), ["ZGW_LAN_PORT", "ZGW_OMO_URL", "ZGW_OMO_TOKEN_FILE", "ZGW_OMO_CWD", "ZGW_OMO_SESSION_DIR", "ZGW_OMO_PERMISSION_PRESET",
			"ZGW_MEDIA_HOST_DIR", "ZGW_STT_BASE_URL", "ZGW_TTS_MODEL", "ZGW_TTS_VOICE", "ZGW_EMPTY"]);
		strictEqual(env.ZGW_TTS_VOICE, "${ZGW_TTS_VOICE:-sohee}");
		strictEqual(env.ZGW_OMO_URL, "ws://host.docker.internal:${ZGW_OMO_PORT:-18990}");
		strictEqual(env.ZGW_LAN_PORT, "8701");
		deepStrictEqual(migrate.composeEnvironment("services:\n  other:\n    environment:\n      A: 1\n"), {});
		deepStrictEqual(migrate.composeEnvironment("services:\n  gateway:\n    environment:\n      A: 'q'\n      # c\n\n      B:\n  next:\n    environment:\n      C: 3\n"), { A: "q", B: "" });
		deepStrictEqual(migrate.composeEnvironment("x:\n  gateway:\n    environment:\n      A: 1\n"), {});
		deepStrictEqual(migrate.composeEnvironment("services:\n   gateway:\n      environment:\n         A:1\n         B: \"two\"\n      ports:\n         C: 3\n   other:\n      environment:\n         D: 4\n"), { A: "1", B: "two" });
	} },
	{ name: "host values replace container paths and addresses and move old data paths", run: ({ migrate }) => {
		const paths = migrate.targetPaths({ HOME: "/u", ZIGMINI_HOME: "/n" }, () => false);
		const from = "/u/.zigmini-gateway";
		strictEqual(migrate.hostValue("/data", from, paths), "/n/data");
		strictEqual(migrate.hostValue("/data/media", from, paths), "/n/data/media");
		strictEqual(migrate.hostValue("/database", from, paths), "/database");
		strictEqual(migrate.hostValue("/run/secrets/omo-ws-token", from, paths), "/n/secrets/omo-ws-token");
		strictEqual(migrate.hostValue("ws://host.docker.internal:18990", from, paths), "ws://127.0.0.1:18990");
		strictEqual(migrate.hostValue("/u/.zigmini-gateway/gateway-data/media", from, paths), "/n/data/media");
		strictEqual(migrate.hostValue("/u/.zigmini-gateway/gateway-data", from, paths), "/n/data");
		strictEqual(migrate.hostValue("/u/.zigmini-gateway/secrets/notion-token", from, paths), "/n/secrets/notion-token");
		strictEqual(migrate.hostValue("/u/.zigmini-gateway/omo-agent/sessions", from, paths), "/u/.zigmini-gateway/omo-agent/sessions");
		strictEqual(migrate.hostValue("full-access", from, paths), "full-access");
	} },
	{ name: "config.env values: compose non-container values, this Mac's ports, session path and PATH", run: async (m) => {
		await withBox(m, {}, (b) => {
			deepStrictEqual(m.migrate.configUpdates(m.migrate.composeEnvironment(COMPOSE), BASE(b), b.deps), expectedUpdates(b));
			deepStrictEqual(b.calls, [`plist:${join(b.user, "Library", "LaunchAgents", "com.zigmini.gateway.plist")}`]);
		});
		await withBox(m, { servicePath: null, env: { ZGW_LAN_BIND: "192.0.2.5", ZGW_TTS_VOICE: "ryan" } }, (b) => {
			const expected = { ...expectedUpdates(b, null, "192.0.2.5"), ZGW_TTS_VOICE: "ryan" };
			deepStrictEqual(m.migrate.configUpdates(m.migrate.composeEnvironment(COMPOSE), BASE(b), b.deps), expected);
		});
		await withBox(m, { servicePath: "" }, (b) => {
			strictEqual("PATH" in m.migrate.configUpdates({}, BASE(b), b.deps), false);
		});
	} },
	{ name: "the voice plan adopts STT and TTS with the found uv, not mlx-serve", run: async (m) => {
		await withBox(m, {}, (b) => {
			deepStrictEqual(m.migrate.voicePlan(UV, b.from, b.deps), {
				adopted: true,
				from: b.from,
				servers: [
					{ name: "stt", label: `${PREFIX}.stt`, port: 18603, command: [UV, "run", "server.py"], cwd: "/pkg/host/stt-server", env: { STT_PORT: "18603" } },
					{ name: "tts", label: `${PREFIX}.tts`, port: 18604, command: [UV, "run", "server.py"], cwd: "/pkg/host/tts-server", env: { TTS_PORT: "18604" } },
				],
				models: [
					{ server: "stt", id: "mlx-community/whisper-large-v3-turbo", location: join(b.user, ".cache", "huggingface", "hub") },
					{ server: "tts", id: "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit", location: join(b.user, ".mlx-serve", "models", "mlx-community", "Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit") },
				],
			});
		});
	} },
	{ name: "the old engine is reused only at the pinned version", run: async (m) => {
		await withBox(m, {}, (b) => strictEqual(m.migrate.reusableEngine(b.from, PINNED), `${PINNED}-zgw`));
		await withBox(m, { engineTarget: PINNED }, (b) => strictEqual(m.migrate.reusableEngine(b.from, PINNED), PINNED));
		await withBox(m, { engineTarget: "5.0.0" }, (b) => strictEqual(m.migrate.reusableEngine(b.from, PINNED), null));
		await withBox(m, { engineTarget: null }, (b) => strictEqual(m.migrate.reusableEngine(b.from, PINNED), null));
		await withBox(m, { engineTarget: "5.1.30-zgw-x" }, (b) => strictEqual(m.migrate.reusableEngine(b.from, PINNED), null));
		await withBox(m, { engineTarget: `${PINNED}-zgw.10` }, (b) => strictEqual(m.migrate.reusableEngine(b.from, PINNED), `${PINNED}-zgw.10`));
		await withBox(m, { engineTarget: `${PINNED}-zgw.0` }, (b) => strictEqual(m.migrate.reusableEngine(b.from, PINNED), null));
		await withBox(m, {}, (b) => {
			rmSync(join(b.from, "omo", `${PINNED}-zgw`), { recursive: true });
			strictEqual(m.migrate.reusableEngine(b.from, PINNED), null);
		});
		// An engine with a version of its own says in engine.json which OMO it is based on.
		for (const [omo, reused] of [[PINNED, "0.0.1-beta"], ["5.0.0", null]] as const) {
			await withBox(m, { engineTarget: "0.0.1-beta" }, (b) => {
				mkdirSync(join(b.from, "omo/0.0.1-beta"));
				writeFileSync(join(b.from, "omo/0.0.1-beta/engine.json"), JSON.stringify({ upstream: { omo } }));
				strictEqual(m.migrate.reusableEngine(b.from, PINNED), reused);
			});
		}
	} },
	{ name: "preflight passes a stopped old install and names each problem", run: async (m) => {
		await withBox(m, {}, async (b) => deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), []));
		await withBox(m, { busyPorts: [18600, 18602, 18603] }, async (b) => deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), [`${m.migrate.RUNNING_MESSAGE} (사용 중인 포트: 18600, 18602)`]));
		await withBox(m, { busyPorts: [18601] }, async (b) => deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), [`${m.migrate.RUNNING_MESSAGE} (사용 중인 포트: 18601)`]));
		await withBox(m, { docker: true }, async (b) => deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), [m.migrate.RUNNING_MESSAGE]));
		await withBox(m, { consent: false }, async (b) => deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), [m.migrate.CONSENT_MESSAGE]));
		await withBox(m, {}, async (b) => {
			writeConsent(b.home, { ...newRecord(NOTICE, "0.0.0-qa", new Date()), noticeVersion: 2 });
			deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), [m.migrate.CONSENT_MESSAGE]);
		});
		await withBox(m, {}, async (b) => {
			mkdirSync(b.deps.paths.data, { recursive: true });
			deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), []);
			writeFileSync(join(b.deps.paths.data, "x"), "");
			deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), [`새 홈에 이미 데이터가 있습니다: ${b.deps.paths.data}`]);
			rmSync(b.deps.paths.data, { recursive: true });
			writeFileSync(b.deps.paths.data, "not a folder");
			deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), [`새 홈에 이미 데이터가 있습니다: ${b.deps.paths.data}`]);
		});
		await withBox(m, {}, async (b) => {
			rmSync(join(b.checkout, "compose.yaml"));
			deepStrictEqual(await m.migrate.preflight(BASE(b), b.deps), [`compose.yaml 을 찾지 못했습니다: ${b.checkout} (--checkout)`]);
		});
		await withBox(m, {}, async (b) => {
			const problems = await m.migrate.preflight({ ...BASE(b), from: join(b.root, "nothing") }, b.deps);
			deepStrictEqual(problems, [`옛 홈이 아닙니다(gateway-data 없음): ${join(b.root, "nothing")}`]);
			const inside = await m.migrate.preflight({ ...BASE(b), from: b.home }, { ...b.deps });
			ok(inside.includes(`새 홈(${b.home})이 옛 홈과 겹칩니다. ZIGMINI_HOME 을 옛 홈 밖으로 정하세요`), inside.join("|"));
			const parent = await m.migrate.preflight({ ...BASE(b), from: b.root }, b.deps);
			ok(parent.some((problem) => problem.includes("겹칩니다")), parent.join("|"));
			const sibling = await m.migrate.preflight({ ...BASE(b), from: `${b.home}-old` }, b.deps);
			ok(!sibling.some((problem) => problem.includes("겹칩니다")), sibling.join("|"));
		});
	} },
	{ name: "migrate copies data, secrets, engine and voice plan and leaves the old home byte for byte", run: async (m) => {
		await withBox(m, {}, async (b) => {
			const paths = b.deps.paths;
			writeFileSync(join(b.home, "config.env"), "# keep\nZGW_KEEP=1\nZGW_PORT=9999\n");
			mkdirSync(join(b.home, "voice"));
			const data = treeHash(join(b.from, "gateway-data"));
			const secrets = treeHash(join(b.from, "secrets"));
			const whole = treeHash(b.from);
			strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 0, text(b.err));
			strictEqual(treeHash(join(b.from, "gateway-data")), data);
			strictEqual(treeHash(join(b.from, "secrets")), secrets);
			strictEqual(treeHash(b.from), whole);
			strictEqual(treeHash(paths.data), data);
			strictEqual(statSync(join(paths.secrets, "omo-ws-token")).mode & 0o777, 0o600);
			strictEqual(statSync(join(paths.secrets, "notion-token")).mode & 0o777, 0o640);
			strictEqual(statSync(paths.secrets).mode & 0o777, 0o700);
			strictEqual(readFileSync(join(paths.secrets, "omo-ws-token"), "utf8"), "qa-token-value-0001");
			const config = readFileSync(join(b.home, "config.env"), "utf8");
			ok(config.startsWith("# keep\nZGW_KEEP=1\nZGW_PORT=18600\n"), config);
			deepStrictEqual(parseConfigEnv(config), { ZGW_KEEP: "1", ...expectedUpdates(b) });
			strictEqual(statSync(join(b.home, "config.env")).mode & 0o777, 0o600);
			const session = new Database(join(paths.data, "gateway.sqlite"), { readonly: true });
			const row = session.query("SELECT session_path FROM sessions").get() as { session_path: string };
			session.close();
			strictEqual(row.session_path, join(parseConfigEnv(config).ZGW_OMO_SESSION_DIR!, "s1.jsonl"));
			ok(existsSync(row.session_path));
			strictEqual(readlinkSync(join(paths.omo, "current")), `${PINNED}-zgw`);
			ok(existsSync(join(paths.omo, `${PINNED}-zgw`, "node_modules", ".bin", "omo")));
			ok(existsSync(join(paths.omo, PINNED, "node_modules", ".bin", "omo")));
			strictEqual(existsSync(join(paths.omo, "5.0.0")), false);
			strictEqual(readlinkSync(join(paths.omo, `${PINNED}-zgw`, "node_modules", "omo-link")), "../omo-ai/bin");
			const voice = m.install.voiceLayout(paths.voice);
			strictEqual(readFileSync(join(paths.voice, "migrate-plan.json"), "utf8"), `${JSON.stringify(m.migrate.voicePlan(UV, b.from, b.deps), null, "\t")}\n`);
			strictEqual(voice.migratePlan, join(paths.voice, "migrate-plan.json"));
			// Bug 679: the plan is not the voice install's "finished" marker, so the moved home still offers the voice install.
			strictEqual(existsSync(voice.installed), false);
			strictEqual(m.install.voiceInstalled(voice), false);
			strictEqual(readFileSync(paths.voiceSettingFile, "utf8"), "on\n");
			deepStrictEqual(noPlist(b.calls), [`docker:${b.checkout}`]);
			ok(text(b.out).includes(`되돌리기: zigmini stop --uninstall → ${join(b.checkout, "host/launchd/install.sh")} → ${join(b.checkout, "host/launchd/install-voice-watch.sh")}\n`), text(b.out));
			strictEqual(b.err.length, 0);
		});
	} },
	{ name: "a different old engine needs --accept-license and then the installer", run: async (m) => {
		await withBox(m, { engineTarget: "5.0.0" }, async (b) => {
			strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 1);
			strictEqual(existsSync(b.deps.paths.data), false);
			strictEqual(existsSync(join(b.home, "config.env")), false);
			ok(text(b.err).includes("--accept-license"), text(b.err));
			strictEqual(await m.migrate.runMigrate({ ...BASE(b), acceptLicense: true }, b.deps), 0, text(b.err));
			deepStrictEqual(noPlist(b.calls).filter((call) => call.startsWith("installEngine")), [`installEngine:${b.home}`]);
			strictEqual(existsSync(join(b.deps.paths.omo, "current")), false);
		});
		await withBox(m, {}, async (b) => {
			rmSync(join(b.from, "omo", PINNED), { recursive: true });
			mkdirSync(join(b.deps.paths.omo, `${PINNED}-zgw`), { recursive: true });
			writeFileSync(join(b.deps.paths.omo, `${PINNED}-zgw`, "kept"), "already here");
			strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 0, text(b.err));
			deepStrictEqual(readdirSync(join(b.deps.paths.omo, `${PINNED}-zgw`)), ["kept"]);
			strictEqual(existsSync(join(b.deps.paths.omo, PINNED)), false);
			strictEqual(readlinkSync(join(b.deps.paths.omo, "current")), `${PINNED}-zgw`);
		});
		await withBox(m, {}, async (b) => {
			mkdirSync(b.deps.paths.omo, { recursive: true });
			writeFileSync(join(b.deps.paths.omo, "current"), "not a link");
			strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 1);
			ok(text(b.err).includes("engine_current_not_symlink"), text(b.err));
		});
	} },
	{ name: "a failing step removes what migrate created and restores config.env", run: async (m) => {
		for (const options of [{ uv: null }, { db: "garbage" as const }, { db: "missing" as const }, { db: "index-corrupt" as const }]) {
			await withBox(m, options, async (b) => {
				writeFileSync(join(b.home, "config.env"), "ZGW_KEEP=1\n");
				const whole = treeHash(b.from);
				strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 1, JSON.stringify(options));
				strictEqual(existsSync(b.deps.paths.data), false);
				strictEqual(existsSync(b.deps.paths.secrets), false);
				strictEqual(existsSync(join(b.deps.paths.omo, `${PINNED}-zgw`)), false);
				strictEqual(readFileSync(join(b.home, "config.env"), "utf8"), "ZGW_KEEP=1\n");
				strictEqual(treeHash(b.from), whole);
				ok(text(b.err).includes("새 홈에 만든 것을 지웠습니다"), text(b.err));
			});
		}
		await withBox(m, { uv: null }, async (b) => {
			strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 1);
			strictEqual(existsSync(join(b.home, "config.env")), false);
			ok(text(b.err).includes("uv 를 PATH 에서 찾지 못했습니다"), text(b.err));
		});
		await withBox(m, { db: "missing" }, async (b) => {
			strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 1);
			ok(text(b.err).includes("옛 DB가 없습니다"), text(b.err));
		});
		await withBox(m, { db: "index-corrupt" }, async (b) => {
			strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 1);
			ok(text(b.err).includes("복사본 integrity_check 실패: row 8 missing from index iv"), text(b.err));
		});
		await withBox(m, {}, async (b) => {
			mkdirSync(b.deps.paths.secrets, { recursive: true });
			strictEqual(await m.migrate.runMigrate(BASE(b), { ...b.deps, which: () => null }), 1);
			ok(existsSync(b.deps.paths.secrets), "a secrets folder that existed before stays");
		});
	} },
	{ name: "a running old gateway refuses migrate without writing anything", run: async (m) => {
		await withBox(m, { busyPorts: [18600] }, async (b) => {
			const before = readdirSync(b.home).sort();
			strictEqual(await m.migrate.runMigrate(BASE(b), b.deps), 1);
			deepStrictEqual(readdirSync(b.home).sort(), before);
			ok(text(b.err).includes(m.migrate.RUNNING_MESSAGE), text(b.err));
			ok(text(b.err).startsWith("이전하지 않았습니다."), text(b.err));
		});
	} },
	{ name: "dry-run prints the plan and the preflight result and writes nothing", run: async (m) => {
		await withBox(m, { busyPorts: [18600] }, async (b) => {
			const before = treeHash(b.home);
			strictEqual(await m.migrate.runMigrate({ ...BASE(b), dryRun: true }, b.deps), 0);
			strictEqual(treeHash(b.home), before);
			const out = text(b.out);
			ok(out.includes(`ZGW_OMO_SESSION_DIR=${join(b.from, "omo-agent", "sessions")}`), out);
			ok(out.includes(`4. 엔진: ${join(b.from, "omo", `${PINNED}-zgw`)} 복사`), out);
			ok(out.includes("사전 조건: 미통과"), out);
			ok(out.includes(m.migrate.RUNNING_MESSAGE), out);
		});
		await withBox(m, { engineTarget: "5.0.0" }, async (b) => {
			strictEqual(await m.migrate.runMigrate({ ...BASE(b), dryRun: true }, b.deps), 0);
			ok(text(b.out).includes("사전 조건: 통과"), text(b.out));
			ok(text(b.out).includes("설치기로 설치 (--accept-license 필요)"), text(b.out));
			strictEqual(existsSync(b.deps.paths.data), false);
		});
	} },
	{ name: "the idle wait polls on the interval until busy:false or the limit", run: async ({ migrate }) => {
		const run = async (answers: (MigrateModule.Health | null)[], poll: number, max: number) => {
			let clock = 0;
			let calls = 0;
			const idle = await migrate.waitIdle({ health: async () => { if (++calls > 50) throw new Error("the idle wait did not stop at its limit"); return answers.length > 1 ? answers.shift()! : answers[0]!; },
				sleep: async (ms) => { await new Promise((resolve) => setTimeout(resolve, 0)); clock += ms; }, clock: () => clock }, poll, max);
			return { idle, calls, clock };
		};
		deepStrictEqual(await run([{ status: 200, busy: false }], 10, 30), { idle: true, calls: 1, clock: 0 });
		deepStrictEqual(await run([{ status: 200, busy: true }, null, { status: 200, busy: false }], 10, 30), { idle: true, calls: 3, clock: 20 });
		deepStrictEqual(await run([{ status: 200, busy: true }], 10, 30), { idle: false, calls: 4, clock: 30 });
		deepStrictEqual(await run([{ status: 503, busy: false }], 10, 30), { idle: false, calls: 4, clock: 30 });
		deepStrictEqual(await run([{ status: 200, busy: null }], 10, 30), { idle: false, calls: 4, clock: 30 });
		strictEqual(migrate.IDLE_POLL_MS, 10_000);
		strictEqual(migrate.IDLE_MAX_MS, 3_600_000);
	} },
	{ name: "an unfinished state file blocks a second migrate-run", run: async (m) => {
		await withBox(m, {}, (b) => {
			strictEqual(m.migrate.unfinishedRun(b.home), false);
			writeFileSync(join(b.home, "migrate-state.json"), JSON.stringify({ done: true }));
			strictEqual(m.migrate.unfinishedRun(b.home), false);
			writeFileSync(join(b.home, "migrate-state.json"), JSON.stringify({ done: false }));
			strictEqual(m.migrate.unfinishedRun(b.home), true);
			writeFileSync(join(b.home, "migrate-state.json"), JSON.stringify({ done: "yes" }));
			strictEqual(m.migrate.unfinishedRun(b.home), true);
			writeFileSync(join(b.home, "migrate-state.json"), "{broken");
			strictEqual(m.migrate.unfinishedRun(b.home), true);
		});
		await withBox(m, {}, async (b) => {
			writeFileSync(join(b.home, "migrate-state.json"), JSON.stringify({ done: false }));
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			deepStrictEqual(b.calls, ["selfCleanup"]);
			ok(text(b.err).includes(m.migrate.UNFINISHED_MESSAGE), text(b.err));
			strictEqual(existsSync(join(b.home, "migrate-result.json")), false);
		});
	} },
	{ name: "migrate-run waits through busy answers and runs every step in order", run: async (m) => {
		await withBox(m, { health: [{ status: 200, busy: true }, { status: 200, busy: true }, { status: 200, busy: false }] }, async (b) => {
			const whole = treeHash(join(b.from, "gateway-data"));
			const unfinished: boolean[] = [];
			const during = { ...b.deps, health: async () => { unfinished.push(m.migrate.unfinishedRun(b.home)); return await b.deps.health(); } };
			strictEqual(await m.migrate.runMigrateRun(RUN(b), during), 0, text(b.err));
			deepStrictEqual(unfinished, [true, true, true]);
			deepStrictEqual(noPlist(b.calls), ["health", "sleep:10", "health", "sleep:10", "health", ...SUCCESS_CALLS(b)]);
			const result = readResult(b);
			strictEqual(result.outcome, "migrated");
			strictEqual(result.rolledBack, false);
			deepStrictEqual(result.steps.map((s) => [s.name, s.ok]), [["consent", true], ["idle", true], ["stop_old", true], ["backup", true], ["migrate", true],
				["uninstall_old_launchd", true], ["setup", true], ["start", true], ["doctor", true], ["voice", true], ["enroll_ping", true]]);
			strictEqual(JSON.parse(readFileSync(join(b.home, "migrate-state.json"), "utf8")).done, true);
			strictEqual(m.migrate.unfinishedRun(b.home), false);
			const backup = join(b.user, ".zigmini-gateway-backup-20261015-123456", "gateway-data");
			strictEqual(treeHash(backup), whole);
			strictEqual(treeHash(join(b.from, "gateway-data")), whole);
			strictEqual(treeHash(b.deps.paths.data), whole);
		});
		await withBox(m, { voice: "off" }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun({ ...RUN(b), access: undefined, domain: undefined }, b.deps), 0, text(b.err));
			ok(!b.calls.includes("voiceCheck"));
			ok(!b.calls.some((call) => call.startsWith("enroll:")));
			ok(b.calls.includes("zigmini:setup --non-interactive --accept-license"), b.calls.join("|"));
		});
		await withBox(m, {}, async (b) => {
			strictEqual(await m.migrate.runMigrateRun({ ...RUN(b), access: "lan", domain: undefined }, b.deps), 0, text(b.err));
			ok(b.calls.includes("zigmini:setup --non-interactive --accept-license --access lan"), b.calls.join("|"));
		});
	} },
	{ name: "migrate-run that never sees idle stops with not_idle and touches nothing", run: async (m) => {
		await withBox(m, { health: [{ status: 200, busy: true }], idleMaxMs: 30 }, async (b) => {
			const whole = treeHash(b.from);
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			deepStrictEqual(b.calls, ["health", "sleep:10", "health", "sleep:10", "health", "sleep:10", "health", "selfCleanup"]);
			strictEqual(treeHash(b.from), whole);
			const result = readResult(b);
			strictEqual(result.outcome, "not_idle");
			strictEqual(result.rolledBack, false);
			deepStrictEqual(result.steps.map((s) => [s.name, s.ok, s.detail]), [["consent", true, undefined], ["idle", false, "not_idle"]]);
			strictEqual(existsSync(b.deps.paths.data), false);
		});
		await withBox(m, { consent: false }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			deepStrictEqual(b.calls, ["selfCleanup"]);
			strictEqual(readResult(b).outcome, "refused");
		});
	} },
	{ name: "a failed step after the stop rolls back to the old install", run: async (m) => {
		for (const fail of ["zigmini:setup --non-interactive --accept-license --access domain --domain https://qa.example.test", "script:stop.sh", "zigmini:doctor --json"]) {
			await withBox(m, { fail: [fail] }, async (b) => {
				const whole = treeHash(join(b.from, "gateway-data"));
				strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
				const at = SUCCESS_CALLS(b).indexOf(fail);
				deepStrictEqual(noPlist(b.calls), ["health", ...SUCCESS_CALLS(b).slice(0, at + 1), ...ROLLBACK_CALLS, "health", "selfCleanup"]);
				const result = readResult(b);
				strictEqual(result.outcome, "rolled_back");
				strictEqual(result.rolledBack, true);
				strictEqual(result.steps.at(-1)!.name, "rollback");
				strictEqual(result.steps.at(-1)!.ok, true);
				ok(result.steps.at(-2)!.detail!.includes("종료 코드 1"), JSON.stringify(result.steps));
				strictEqual(treeHash(join(b.from, "gateway-data")), whole);
				ok(text(b.out).includes("통과: consent\n"), text(b.out));
				ok(text(b.out).includes(`실패: ${result.steps.at(-2)!.name} - ${result.steps.at(-2)!.detail}\n`), text(b.out));
			});
		}
		await withBox(m, { voiceProblem: "stt down" }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			deepStrictEqual(readResult(b).steps.find((s) => s.name === "voice"), { name: "voice", ok: false, ms: 0, detail: "stt down" });
			strictEqual(readResult(b).outcome, "rolled_back");
		});
		await withBox(m, { enroll: false }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			strictEqual(readResult(b).steps.find((s) => s.name === "enroll_ping")!.detail, "https://qa.example.test/api/enroll/ping 응답 없음");
		});
		await withBox(m, { busyPorts: [18601] }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			strictEqual(readResult(b).steps.find((s) => s.name === "migrate")!.detail, "zigmini migrate 종료 코드 1");
			ok(!b.calls.some((call) => call.startsWith("zigmini:setup")));
		});
		await withBox(m, { fail: ["zigmini:start"], health: [{ status: 200, busy: false }, { status: 503, busy: null }], rollbackMaxMs: 50 }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			const result = readResult(b);
			strictEqual(result.outcome, "rollback_failed");
			strictEqual(result.rolledBack, true);
			strictEqual(result.steps.at(-1)!.detail, m.migrate.OLD_NOT_READY);
			strictEqual(b.calls.filter((call) => call === "health").length, 1 + 6);
			strictEqual(b.calls.filter((call) => call === "sleep:10").length, 5);
		});
		await withBox(m, { fail: ["zigmini:start"], health: [{ status: 200, busy: false }, { status: 503, busy: null }, { status: 503, busy: null }, { status: 200, busy: null, omo: "ready" }] }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			strictEqual(readResult(b).outcome, "rolled_back");
			strictEqual(b.calls.filter((call) => call === "health").length, 4);
		});
	} },
	{ name: "bug 105: the rollback registers the old agent once and never runs start.sh itself", run: async (m) => {
		await withBox(m, { fail: ["zigmini:start"] }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			const calls = noPlist(b.calls);
			deepStrictEqual(calls.slice(calls.indexOf("zigmini:start") + 1),
				["zigmini:stop --uninstall", "script:host/launchd/install.sh", "script:host/launchd/install-voice-watch.sh", "health", "selfCleanup"]);
			strictEqual(readResult(b).outcome, "rolled_back");
		});
		deepStrictEqual(m.migrate.rollbackCommands("/c"), ["zigmini stop --uninstall", "/c/host/launchd/install.sh", "/c/host/launchd/install-voice-watch.sh"]);
	} },
	{ name: "bug 105: the rollback waits for omo ready, not only HTTP 200, and only after install.sh succeeded", run: async (m) => {
		const connecting = { status: 200, busy: null, omo: "connecting" };
		await withBox(m, { fail: ["zigmini:start"], health: [{ status: 200, busy: false }, connecting, connecting, { status: 200, busy: null, omo: "ready" }] }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			strictEqual(readResult(b).outcome, "rolled_back");
			strictEqual(b.calls.filter((call) => call === "health").length, 4);
		});
		await withBox(m, { fail: ["zigmini:start"], health: [{ status: 200, busy: false }, connecting], rollbackMaxMs: 30 }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			const result = readResult(b);
			deepStrictEqual([result.outcome, result.steps.at(-1)!.detail], ["rollback_failed", m.migrate.OLD_NOT_READY]);
			strictEqual(b.calls.filter((call) => call === "health").length, 1 + 4);
		});
		await withBox(m, { fail: ["zigmini:start", "script:host/launchd/install.sh"] }, async (b) => {
			strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
			const result = readResult(b);
			deepStrictEqual([result.outcome, result.steps.at(-1)!.detail], ["rollback_failed", "install.sh 종료 코드 1"]);
			strictEqual(b.calls.filter((call) => call === "health").length, 1);
		});
		const wait = async (answers: (MigrateModule.Health | null)[], maxMs: number) => {
			let clock = 0;
			let calls = 0;
			const ready = await m.migrate.waitReady({ health: async () => { if (++calls > 50) throw new Error("the ready wait did not stop at its limit"); return answers.length > 1 ? answers.shift()! : answers[0]!; },
				sleep: async (ms) => { clock += ms; }, clock: () => clock }, 10, maxMs);
			return { ready, calls, clock };
		};
		deepStrictEqual(await wait([{ status: 200, busy: true, omo: "ready" }], 30), { ready: true, calls: 1, clock: 0 });
		deepStrictEqual(await wait([null, { status: 503, busy: null, omo: "ready" }, { status: 200, busy: null, omo: "ready" }], 30), { ready: true, calls: 3, clock: 20 });
		deepStrictEqual(await wait([{ status: 200, busy: false }], 30), { ready: false, calls: 4, clock: 30 });
		strictEqual(m.migrate.ROLLBACK_WAIT_MS, 20 * 60_000);
	} },
	{ name: "bug 98: the old plist PATH goes through setup's launchd PATH rule", run: async (m) => {
		await withBox(m, {}, (b) => {
			const deps = { ...b.deps, legacyServicePath: () => `${b.user}/.omo/agent/bin:/x/node_modules/omo-ai/node_modules/.bin::/usr/bin:/opt/missing/bin:${b.user}/.omo:/usr/bin:/bin` };
			strictEqual(m.migrate.configUpdates({}, BASE(b), deps).PATH, "/b/bin:/usr/bin:/bin");
		});
	} },
	{ name: "bug 102: every migrate-run exit unregisters the one-shot job and a finished run does not run again", run: async (m) => {
		for (const outcome of ["migrated", "rolled_back", "rollback_failed"]) {
			await withBox(m, {}, async (b) => {
				writeFileSync(join(b.home, "migrate-state.json"), JSON.stringify({ done: true, outcome }));
				strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 1);
				deepStrictEqual(b.calls, ["selfCleanup"]);
				ok(text(b.err).includes(`${m.migrate.FINISHED_MESSAGE} (${outcome})`), text(b.err));
			});
		}
		for (const outcome of ["not_idle", "refused"]) {
			await withBox(m, {}, async (b) => {
				writeFileSync(join(b.home, "migrate-state.json"), JSON.stringify({ done: true, outcome }));
				strictEqual(await m.migrate.runMigrateRun(RUN(b), b.deps), 0, text(b.err));
				strictEqual(b.calls.filter((call) => call === "selfCleanup").length, 1);
			});
		}
		await withBox(m, {}, async (b) => {
			const crashing = { ...b.deps, out: (line: string) => { if (line.startsWith("migrate-run 결과")) throw new Error("qa_crash"); } };
			await rejects(m.migrate.runMigrateRun(RUN(b), crashing), /qa_crash/);
			deepStrictEqual([b.calls.at(-1), b.calls.filter((call) => call === "selfCleanup").length], ["selfCleanup", 1]);
		});
		strictEqual(m.migrate.finishedOutcome("/nonexistent-qa-home"), null);
		// bug 135: finishedOutcome needs BOTH done === true and a string outcome; a state with only one of them is unfinished.
		await withBox(m, {}, (b) => {
			const read = (state: unknown) => {
				writeFileSync(join(b.home, "migrate-state.json"), JSON.stringify(state));
				return m.migrate.finishedOutcome(b.home);
			};
			strictEqual(read({ done: true, outcome: "migrated" }), "migrated");
			strictEqual(read({ outcome: "rolled_back" }), null);
			strictEqual(read({ done: false, outcome: "rolled_back" }), null);
			strictEqual(read({ done: "true", outcome: "migrated" }), null);
			strictEqual(read({ done: true }), null);
			strictEqual(read({ done: true, outcome: 1 }), null);
		});
	} },
	{ name: "migrate-run dry-run prints the sequence and calls nothing", run: async (m) => {
		await withBox(m, {}, async (b) => {
			strictEqual(await m.migrate.runMigrateRun({ ...RUN(b), dryRun: true }, b.deps), 0);
			deepStrictEqual(noPlist(b.calls), [`docker:${b.checkout}`]);
			ok(text(b.out).startsWith("migrate-run 계획: 유휴 대기(0.01초마다"), text(b.out));
			ok(text(b.out).includes("이전 계획"), text(b.out));
			strictEqual(existsSync(join(b.home, "migrate-state.json")), false);
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/migrate.ts", anchor: "function parseCommon(" },
	{ file: "src/cli/migrate.ts", anchor: "export function parseMigrateRunArgs(" },
	{ file: "src/cli/migrate.ts", anchor: "export function targetPaths(" },
	{ file: "src/cli/migrate.ts", anchor: "export function interpolate(" },
	{ file: "src/cli/migrate.ts", anchor: "export function composeEnvironment(" },
	{ file: "src/cli/migrate.ts", anchor: "function under(" },
	{ file: "src/cli/migrate.ts", anchor: "export function hostValue(" },
	{ file: "src/cli/migrate.ts", anchor: "export function configUpdates(" },
	{ file: "src/cli/migrate.ts", anchor: "export function reusableEngine(" },
	{ file: "src/cli/migrate.ts", anchor: "function hasEntries(" },
	{ file: "src/cli/migrate.ts", anchor: "export async function preflight(" },
	{ file: "src/cli/migrate.ts", anchor: "export function integrity(" },
	{ file: "src/cli/migrate.ts", anchor: "function linkCurrent(" },
	{ file: "src/cli/migrate.ts", anchor: "export async function runMigrate(" },
	{ file: "src/cli/migrate.ts", anchor: "export async function waitIdle(" },
	{ file: "src/cli/migrate.ts", anchor: "export function unfinishedRun(" },
	{ file: "src/cli/migrate.ts", anchor: "export async function runMigrateRun(" },
	{ file: "src/cli/migrate.ts", anchor: "async function runOnce(" },
	{ file: "src/cli/migrate.ts", anchor: "export async function waitReady(" },
	{ file: "src/cli/migrate.ts", anchor: "export function finishedOutcome(" },
	{ file: "src/cli/migrate.ts", anchor: "export function rollbackCommands(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	migrate: await import(join(src, "cli", "migrate.ts")) as Modules["migrate"],
	install: await import(join(src, "voice", "install.ts")) as Modules["install"],
});
