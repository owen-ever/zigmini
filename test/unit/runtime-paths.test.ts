import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as kind from "../../src/runtime/install-kind.ts";
import * as paths from "../../src/runtime/paths.ts";
import { GUARDS } from "./runtime-paths.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`plan todo 2 guard: ${guard.name}`, () => guard.run({ paths, kind }));

const ROOT = join(import.meta.dir, "..", "..");

async function configWith(env: Record<string, string>): Promise<Record<string, unknown>> {
	const proc = Bun.spawn([process.execPath, "-e", 'console.log(JSON.stringify((await import("./src/config.ts")).loadConfig()))'], {
		cwd: ROOT, env: { PATH: process.env.PATH ?? "/usr/bin:/bin", ...env }, stdout: "pipe", stderr: "pipe",
	});
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	expect(err).toBe("");
	expect(code).toBe(0);
	return JSON.parse(out) as Record<string, unknown>;
}

test("the compose and Dockerfile environment gives the container the same config values as before", async () => {
	// Given the variables compose.yaml and the Dockerfile set inside the container (host HOME /Users/x).
	const config = await configWith({
		HOME: "/home/bun", ZGW_HOST: "0.0.0.0", ZGW_PORT: "8700", ZGW_DATA_DIR: "/data", ZGW_WEB_DIR: "/app/web",
		ZGW_NOTION_TOKEN_FILE: "/run/secrets/notion-token", ZGW_LAN_PORT: "8701", ZGW_OMO_URL: "ws://host.docker.internal:18990",
		ZGW_OMO_TOKEN_FILE: "/run/secrets/omo-ws-token", ZGW_OMO_CWD: "/Users/x",
		ZGW_OMO_SESSION_DIR: "/Users/x/.zigmini-gateway/omo-agent/sessions", ZGW_OMO_PERMISSION_PRESET: "full-access",
		ZGW_MEDIA_HOST_DIR: "/Users/x/.zigmini-gateway/gateway-data/media", ZGW_STT_BASE_URL: "http://host.docker.internal:8787/v1",
		ZGW_TTS_BASE_URL: "http://host.docker.internal:23245/v1",
	});
	// Then every path-like value equals what the old defaults gave.
	expect({
		port: config.port, lanPort: config.lanPort, dataDir: config.dataDir, omoUrl: config.omoUrl, omoTokenFile: config.omoTokenFile,
		omoSessionDir: config.omoSessionDir, sttBaseUrl: config.sttBaseUrl, ttsBaseUrl: config.ttsBaseUrl, transcriptDir: config.transcriptDir,
		mediaDir: config.mediaDir, notionTokenFile: config.notionTokenFile, scheduleFile: config.scheduleFile, voiceSettingFile: config.voiceSettingFile,
	}).toEqual({
		port: 8700, lanPort: 8701, dataDir: "/data", omoUrl: "ws://host.docker.internal:18990", omoTokenFile: "/run/secrets/omo-ws-token",
		omoSessionDir: "/Users/x/.zigmini-gateway/omo-agent/sessions", sttBaseUrl: "http://host.docker.internal:8787/v1",
		ttsBaseUrl: "http://host.docker.internal:23245/v1", transcriptDir: "/data/transcripts", mediaDir: "/data/media",
		notionTokenFile: "/run/secrets/notion-token", scheduleFile: "/data/schedule.json", voiceSettingFile: "/data/voice-setting",
	});
});

test("a host gateway with no variables uses ~/.zigmini, keeps the LAN port off and the permission read-only", async () => {
	const home = mkdtempSync(join(tmpdir(), "zgw-runtime-paths-"));
	try {
		const config = await configWith({ HOME: home });
		expect([config.dataDir, config.omoTokenFile, config.omoSessionDir, config.notionTokenFile, config.ttsBaseUrl, config.omoUrl, config.lanPort, config.omoPermissionPreset])
			.toEqual([`${home}/.zigmini/data`, `${home}/.zigmini/secrets/omo-ws-token`, `${home}/.zigmini/sessions`,
				`${home}/.zigmini/secrets/notion-token`, "http://127.0.0.1:23245/v1", "ws://127.0.0.1:18990", 0, "read-only"]);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("ZGW_HOME on a legacy home fixture gives the gateway the same paths as today", async () => {
	const home = mkdtempSync(join(tmpdir(), "zgw-runtime-paths-"));
	try {
		const legacy = join(home, ".zigmini-gateway");
		mkdirSync(join(legacy, "gateway-data"), { recursive: true });
		const config = await configWith({ HOME: home, ZGW_HOME: legacy });
		expect([config.dataDir, config.omoTokenFile, config.omoSessionDir, config.scheduleFile]).toEqual([
			`${legacy}/gateway-data`, `${legacy}/secrets/omo-ws-token`, `${legacy}/omo-agent/sessions`, `${legacy}/gateway-data/schedule.json`,
		]);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("every production shell script exports the legacy home before it uses ZGW_HOME", () => {
	const line = 'export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"';
	for (const file of ["start.sh", "stop.sh", "doctor.sh", "deploy.sh", "voice.sh", "check-omo.sh", "host/voice/lib.sh",
		"host/omo-bridge/restart.sh", "host/launchd/install.sh", "host/launchd/install-voice-watch.sh"]) {
		const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
		const exported = lines.indexOf(line);
		const firstUse = lines.findIndex((text) => !text.trimStart().startsWith("#") && text.includes("ZGW_HOME") && text !== line);
		expect({ file, exported: exported >= 0 }).toEqual({ file, exported: true });
		expect({ file, before: firstUse === -1 || exported < firstUse }).toEqual({ file, before: true });
	}
});
