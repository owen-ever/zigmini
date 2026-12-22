import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type * as InstallKindModule from "../../src/runtime/install-kind.ts";
import type * as PathsModule from "../../src/runtime/paths.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for plan Todo 2 (src/runtime/paths.ts, src/runtime/install-kind.ts). They take the modules as
// parameters so the mutation run can execute them against a mutated copy of src/. node:assert keeps a killed mutant
// from failing the test.

export interface Modules { readonly paths: typeof PathsModule; readonly kind: typeof InstallKindModule }

const never = () => false;
const legacyAt = (home: string) => (path: string) => path === `${home}/gateway-data`;

export const TODAY_LEGACY = {
	home: "/u/.zigmini-gateway", layout: "legacy",
	agents: "/u/.zigmini-gateway/agents",
	data: "/u/.zigmini-gateway/gateway-data",
	transcripts: "/u/.zigmini-gateway/gateway-data/transcripts",
	media: "/u/.zigmini-gateway/gateway-data/media",
	backups: "/u/.zigmini-gateway/gateway-data/backups",
	scheduleFile: "/u/.zigmini-gateway/gateway-data/schedule.json",
	voiceSettingFile: "/u/.zigmini-gateway/gateway-data/voice-setting",
	securityCheckFile: "/u/.zigmini-gateway/gateway-data/security-check",
	repoSecurityCheckFile: "/u/.zigmini-gateway/gateway-data/repo-security-check",
	mainGoalFile: "/u/.zigmini-gateway/gateway-data/main-goal",
	autoCleanFile: "/u/.zigmini-gateway/gateway-data/auto-clean.json",
	formalVerificationFile: "/u/.zigmini-gateway/gateway-data/formal-verification.json",
	formalToolsDir: "/u/.zigmini-gateway/formal-tools",
	logs: "/u/.zigmini-gateway/logs",
	secrets: "/u/.zigmini-gateway/secrets",
	omoTokenFile: "/u/.zigmini-gateway/secrets/omo-ws-token",
	notionTokenFile: "/u/.zigmini-gateway/secrets/notion-token",
	run: "/u/.zigmini-gateway/run",
	slot: "a",
	bridgeSocket: "/u/.zigmini-gateway/run/omo-rpc.sock",
	bridgePidFile: "/u/.zigmini-gateway/run/omo-bridge.pid",
	maintenanceFile: "/u/.zigmini-gateway/run/maintenance.json",
	slotsFile: "/u/.zigmini-gateway/run/runtime-slots.json",
	generations: "/u/.zigmini-gateway/generations",
	omo: "/u/.zigmini-gateway/omo",
	omoCurrent: "/u/.zigmini-gateway/omo/current",
	sessions: "/u/.zigmini-gateway/omo-agent/sessions",
	voice: "/u/.zigmini-gateway/voice",
	launchdPrefix: "com.zigmini",
	ports: { web: 8700, app: 8701, bridge: 18990, stt: 8787, tts: 23245 },
} as const;

export const FRESH_INSTALL = {
	home: "/u/.zigmini", layout: "current",
	agents: "/u/.zigmini/agents",
	data: "/u/.zigmini/data",
	transcripts: "/u/.zigmini/data/transcripts",
	media: "/u/.zigmini/data/media",
	backups: "/u/.zigmini/data/backups",
	scheduleFile: "/u/.zigmini/data/schedule.json",
	voiceSettingFile: "/u/.zigmini/data/voice-setting",
	securityCheckFile: "/u/.zigmini/data/security-check",
	repoSecurityCheckFile: "/u/.zigmini/data/repo-security-check",
	mainGoalFile: "/u/.zigmini/data/main-goal",
	autoCleanFile: "/u/.zigmini/data/auto-clean.json",
	formalVerificationFile: "/u/.zigmini/data/formal-verification.json",
	formalToolsDir: "/u/.zigmini/formal-tools",
	logs: "/u/.zigmini/logs",
	secrets: "/u/.zigmini/secrets",
	omoTokenFile: "/u/.zigmini/secrets/omo-ws-token",
	notionTokenFile: "/u/.zigmini/secrets/notion-token",
	run: "/u/.zigmini/run",
	slot: "a",
	bridgeSocket: "/u/.zigmini/run/omo-rpc.sock",
	bridgePidFile: "/u/.zigmini/run/omo-bridge.pid",
	maintenanceFile: "/u/.zigmini/run/maintenance.json",
	slotsFile: "/u/.zigmini/run/runtime-slots.json",
	generations: "/u/.zigmini/generations",
	omo: "/u/.zigmini/omo",
	omoCurrent: "/u/.zigmini/omo/current",
	sessions: "/u/.zigmini/sessions",
	voice: "/u/.zigmini/voice",
	launchdPrefix: "com.zigmini",
	ports: { web: 8700, app: 8701, bridge: 18990, stt: 8787, tts: 23245 },
} as const;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "no-variables-give-the-new-layout-under-dot-zigmini", run: ({ paths }) => {
		deepStrictEqual(paths.runtimePaths({ HOME: "/u" }, never), FRESH_INSTALL);
	} },
	{ name: "the-legacy-home-keeps-every-path-this-mac-uses-today", run: ({ paths }) => {
		deepStrictEqual(paths.runtimePaths({ HOME: "/elsewhere", ZGW_HOME: "/u/.zigmini-gateway" }, legacyAt("/u/.zigmini-gateway")), TODAY_LEGACY);
	} },
	{ name: "zigmini-home-beats-zgw-home-beats-the-user-home", run: ({ paths }) => {
		strictEqual(paths.runtimeHome({ HOME: "/u", ZGW_HOME: "/g", ZIGMINI_HOME: "/z" }), "/z");
		strictEqual(paths.runtimeHome({ HOME: "/u", ZGW_HOME: "/g" }), "/g");
		strictEqual(paths.runtimeHome({ HOME: "/u", ZGW_HOME: "/g", ZIGMINI_HOME: "" }), "/g");
		strictEqual(paths.runtimeHome({ HOME: "/u", ZGW_HOME: "", ZIGMINI_HOME: "" }), "/u/.zigmini");
		strictEqual(paths.runtimePaths({ HOME: "/u", ZGW_HOME: "/g", ZIGMINI_HOME: "/z" }, never).data, "/z/data");
	} },
	{ name: "the-layout-depends-only-on-gateway-data-in-the-chosen-home", run: ({ paths }) => {
		const asked: string[] = [];
		const result = paths.runtimePaths({ HOME: "/u", ZIGMINI_HOME: "/z" }, (path) => { asked.push(path); return false; });
		deepStrictEqual(asked, ["/z/gateway-data"]);
		strictEqual(result.layout, "current");
		strictEqual(paths.runtimePaths({ ZIGMINI_HOME: "/z" }, legacyAt("/z")).sessions, "/z/omo-agent/sessions");
	} },
	{ name: "explicit-variables-win-in-both-layouts", run: ({ paths }) => {
		const env = {
			HOME: "/u", ZGW_DATA_DIR: "/d", ZGW_TRANSCRIPT_DIR: "/t", ZGW_MEDIA_DIR: "/m", ZGW_SCHEDULE_FILE: "/s.json",
			ZGW_VOICE_SETTING_FILE: "/v", ZGW_OMO_TOKEN_FILE: "/tok", ZGW_NOTION_TOKEN_FILE: "/n", ZGW_OMO_SOCKET: "/sock",
			ZGW_OMO_SESSION_DIR: "/sess", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-2",
			ZGW_PORT: "18040", ZGW_LAN_PORT: "18041", ZGW_OMO_PORT: "18042", ZGW_STT_PORT: "18043", ZGW_TTS_PORT: "18044",
		};
		for (const exists of [never, legacyAt("/u/.zigmini")]) {
			const p = paths.runtimePaths(env, exists);
			deepStrictEqual(
				[p.data, p.transcripts, p.media, p.backups, p.scheduleFile, p.voiceSettingFile, p.omoTokenFile, p.notionTokenFile, p.bridgeSocket, p.sessions, p.launchdPrefix],
				["/d", "/t", "/m", "/d/backups", "/s.json", "/v", "/tok", "/n", "/sock", "/sess", "com.zigmini.qa-2"],
			);
			deepStrictEqual(p.ports, { web: 18040, app: 18041, bridge: 18042, stt: 18043, tts: 18044 });
		}
	} },
	{ name: "the-docker-environment-keeps-its-container-paths", run: ({ paths }) => {
		const p = paths.runtimePaths({
			HOME: "/home/bun", ZGW_DATA_DIR: "/data", ZGW_OMO_TOKEN_FILE: "/run/secrets/omo-ws-token",
			ZGW_NOTION_TOKEN_FILE: "/run/secrets/notion-token", ZGW_OMO_SESSION_DIR: "/Users/x/.zigmini-gateway/omo-agent/sessions",
		}, never);
		deepStrictEqual(
			[p.data, p.transcripts, p.media, p.scheduleFile, p.voiceSettingFile, p.omoTokenFile, p.notionTokenFile, p.sessions],
			["/data", "/data/transcripts", "/data/media", "/data/schedule.json", "/data/voice-setting", "/run/secrets/omo-ws-token",
				"/run/secrets/notion-token", "/Users/x/.zigmini-gateway/omo-agent/sessions"],
		);
	} },
	{ name: "empty-variables-count-as-unset", run: ({ paths }) => {
		const p = paths.runtimePaths({ HOME: "/u", ZGW_DATA_DIR: "", ZGW_OMO_TOKEN_FILE: "", ZGW_PORT: "", ZIGMINI_LAUNCHD_PREFIX: "" }, never);
		deepStrictEqual([p.data, p.omoTokenFile, p.ports.web, p.launchdPrefix], ["/u/.zigmini/data", "/u/.zigmini/secrets/omo-ws-token", 8700, "com.zigmini"]);
	} },
	{ name: "improvement-77-slot-b-gets-its-own-socket-pid-maintenance-file-and-the-next-bridge-port", run: ({ paths }) => {
		const b = paths.runtimePaths({ HOME: "/u", ZGW_RUNTIME_SLOT: "b" }, never);
		deepStrictEqual([b.slot, b.bridgeSocket, b.bridgePidFile, b.maintenanceFile, b.ports.bridge, b.slotsFile, b.generations],
			["b", "/u/.zigmini/run/omo-rpc-b.sock", "/u/.zigmini/run/omo-bridge-b.pid", "/u/.zigmini/run/maintenance-b.json", 18991,
				"/u/.zigmini/run/runtime-slots.json", "/u/.zigmini/generations"]);
		deepStrictEqual(paths.runtimePaths({ HOME: "/u", ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: "28000" }, never).ports.bridge, 28000);
		for (const slot of ["a", "", "c"]) {
			const p = paths.runtimePaths({ HOME: "/u", ZGW_RUNTIME_SLOT: slot }, never);
			deepStrictEqual([p.slot, p.bridgeSocket, p.ports.bridge], ["a", "/u/.zigmini/run/omo-rpc.sock", 18990]);
		}
	} },
	{ name: "install-kind-is-npm-only-inside-the-bun-global-folder", run: ({ kind }) => {
		const env = { HOME: "/fake-home", BUN_INSTALL: "/b" };
		strictEqual(kind.bunGlobalDir(env), "/b/install/global");
		strictEqual(kind.bunGlobalDir({ HOME: "/fake-home" }), "/fake-home/.bun/install/global");
		strictEqual(kind.bunGlobalDir({ HOME: "/fake-home", BUN_INSTALL: "/b", BUN_INSTALL_GLOBAL_DIR: "/g" }), "/g");
		strictEqual(kind.installKind("/b/install/global/node_modules/zigmini/src/runtime", env), "npm");
		strictEqual(kind.installKind("/b/install/global", env), "npm");
		strictEqual(kind.installKind("/b/install/global2/node_modules/zigmini/src/runtime", env), "checkout");
		strictEqual(kind.installKind("/Users/x/Developer/zigmini-gateway/src/runtime", env), "checkout");
		strictEqual(kind.installKind("/g/node_modules/zigmini/src/runtime", { HOME: "/fake-home", BUN_INSTALL_GLOBAL_DIR: "/g/" }), "npm");
		strictEqual(kind.installKind("/z/generations/0.8.1-abcdef012345/host/omo-bridge", { ...env, ZIGMINI_HOME: "/z" }), "npm");
		strictEqual(kind.installKind("/fake-home/.zigmini/generations/0.8.1-a/src/runtime", env), "npm");
		strictEqual(kind.installKind("/z/generations", { ...env, ZIGMINI_HOME: "/z" }), "checkout");
		strictEqual(kind.installKind("/z/generations2/x/src", { ...env, ZIGMINI_HOME: "/z" }), "checkout");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/runtime/paths.ts", anchor: "export const DEFAULT_PORTS", lines: 1 },
	{ file: "src/runtime/paths.ts", anchor: "function value(" },
	{ file: "src/runtime/paths.ts", anchor: "function port(" },
	{ file: "src/runtime/paths.ts", anchor: "export function runtimeHome(" },
	{ file: "src/runtime/paths.ts", anchor: "export function runtimePaths(" },
	{ file: "src/runtime/paths.ts", anchor: "export function runtimeSlot(" },
	{ file: "src/runtime/paths.ts", anchor: "export function slotSuffix(" },
	{ file: "src/runtime/paths.ts", anchor: "export function slotBridgePort(" },
	{ file: "src/runtime/install-kind.ts", anchor: "export function bunGlobalDir(" },
	{ file: "src/runtime/install-kind.ts", anchor: "export function installKind(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	paths: await import(join(src, "runtime", "paths.ts")) as Modules["paths"],
	kind: await import(join(src, "runtime", "install-kind.ts")) as Modules["kind"],
});
