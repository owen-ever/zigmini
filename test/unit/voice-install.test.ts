import { beforeEach, expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as doctor from "../../src/cli/doctor.ts";
import * as launchd from "../../src/cli/launchd.ts";
import * as agents from "../../src/voice/agents.ts";
import * as install from "../../src/voice/install.ts";
import * as api from "../../src/voice-api.ts";
import * as setting from "../../src/voice-setting.ts";
// @ts-expect-error plain browser module without type declarations
import { describeEvent } from "../../web/devlog.js";
import { installStatusWith, voiceInstallView } from "../../web/voice.js";
import { context, fakeSystem } from "./cli-launchd.guards.ts";
import { ASSET, fakeUvTarball, GUARDS } from "./voice-install.guards.ts";

beforeEach(() => setLanguage("ko"));

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
const modules = { install, agents, launchd, setting, api, doctor };
for (const guard of GUARDS) test(`Todo 26 guard: ${guard.name}`, () => guard.run(modules));

function tempDir(): string {
	return mkdtempSync(join(tmpdir(), "zgw-voice-system-"));
}

const noRest = { progress: () => {}, voiceOn: () => false, applyAgents: async () => [] };

test("the real command runner streams standard output lines, logs both streams and returns the exit code", async () => {
	const dir = tempDir();
	try {
		const log = join(dir, "logs", "voice-install.log");
		const deps = install.systemInstallDeps(log, noRest);
		const lines: string[] = [];
		const code = await deps.run(["/bin/sh", "-c", 'printf "one\\ntwo"; echo err >&2; echo "$ZGW_QA_VALUE"; exit 3'], { ZGW_QA_VALUE: "three" }, (line) => lines.push(line));
		expect(code).toBe(3);
		expect(lines).toEqual(["one", "twothree"]);
		const text = readFileSync(log, "utf8");
		expect(text.startsWith("$ /bin/sh -c")).toBe(true);
		expect(text).toContain("err\n");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the real extractor unpacks the uv archive and rejects a broken one", async () => {
	const dir = tempDir();
	try {
		const deps = install.systemInstallDeps(join(dir, "log"), noRest);
		const archive = join(dir, ASSET);
		writeFileSync(archive, fakeUvTarball(dir));
		mkdirSync(join(dir, "out"));
		await deps.extract(archive, join(dir, "out"));
		expect(readFileSync(join(dir, "out", "uv-aarch64-apple-darwin", "uv"), "utf8")).toContain("fake uv");
		writeFileSync(archive, "not a tarball");
		await expect(deps.extract(archive, join(dir, "out"))).rejects.toMatchObject({ code: "uv_archive_invalid" });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the real download returns the body and turns an HTTP error into download_failed", async () => {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => new URL(req.url).pathname === "/ok" ? new Response("abc") : new Response("no", { status: 404 }) });
	try {
		const deps = install.systemInstallDeps("/dev/null", noRest);
		expect(new TextDecoder().decode(await deps.download(`http://127.0.0.1:${server.port}/ok`))).toBe("abc");
		await expect(deps.download(`http://127.0.0.1:${server.port}/missing`)).rejects.toMatchObject({ code: "download_failed" });
	} finally {
		server.stop(true);
	}
});

test("stop --uninstall removes the voice agents an npm install registered", async () => {
	const ctx = context();
	const fake = fakeSystem();
	expect(await agents.applyVoiceAgents(fake.deps, ctx, install.voiceLayout(ctx.paths.voice), true)).toEqual([]);
	expect(await launchd.stopCommand(fake.deps, ctx, true)).toBe(0);
	expect(fake.removed.filter((path) => /\.(stt|tts)\.plist$/.test(path)).length).toBe(2);
	expect(fake.loaded.size).toBe(0);
});

test("the web install button is hidden outside an npm install and follows the progress events", () => {
	const hidden = { hidden: true, text: "", disabled: true };
	expect(voiceInstallView(null)).toEqual(hidden);
	expect(voiceInstallView({ installable: false })).toEqual(hidden);
	const status = { installable: true, installed: false, estimateBytes: 8 * 1024 ** 3, progress: { state: "idle" as const, step: null, index: 0, total: 5, message: "" } };
	expect(voiceInstallView(status)).toEqual({ hidden: false, text: "음성 설치 (약 8GB)", disabled: false });
	const running = installStatusWith(status, { state: "running", step: "deps", index: 3, total: 5, message: "Python 의존성 설치" });
	expect(voiceInstallView(running)).toEqual({ hidden: false, text: "음성 설치 중 3/5: Python 의존성 설치", disabled: true });
	const failed = installStatusWith(running, { state: "failed", step: "uv", index: 1, total: 5, message: "x", error: "uv_sha256_mismatch" });
	expect(voiceInstallView(failed)).toEqual({ hidden: false, text: "음성 설치 다시 시도 (약 8GB)", disabled: false });
	const done = installStatusWith(failed, { state: "done", step: null, index: 5, total: 5, message: "음성 설치 완료" });
	expect([done.installed, voiceInstallView(done)]).toEqual([true, hidden]);
	expect(installStatusWith(null, { state: "running", step: "uv", index: 1, total: 5, message: "m" }).installable).toBe(true);
});

test("voice.install.progress goes to the system panel of the event log", () => {
	const row = describeEvent("in", { type: "voice.install.progress", conv: "*", data: { state: "running", index: 2, total: 5, message: "음성 서버 파일 복사" } });
	expect(row).toMatchObject({ cat: "system", type: "voice.install.progress" });
	expect(row.text).toBe("음성 설치 running 2/5 음성 서버 파일 복사");
});
