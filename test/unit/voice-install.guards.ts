import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as DoctorModule from "../../src/cli/doctor.ts";
import type * as LaunchdModule from "../../src/cli/launchd.ts";
import { PROTOCOL_VERSION } from "../../src/protocol.ts";
import type * as AgentsModule from "../../src/voice/agents.ts";
import type * as InstallModule from "../../src/voice/install.ts";
import type * as ApiModule from "../../src/voice-api.ts";
import type * as SettingModule from "../../src/voice-setting.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsUnsupported from "./windows-unsupported.guards.ts";
import { doctorSystem } from "./cli-doctor.guards.ts";
import { context, fakeSystem, LAUNCH_AGENTS, legacyPlist } from "./cli-launchd.guards.ts";

// Mutation guard tests for plan Todo 26 (voice on demand). They take the modules as parameters so the mutation run can
// execute them against a mutated copy of src/. node:assert keeps a killed mutant from failing the test. The download,
// uv and launchctl are fakes: no test downloads uv or a voice model, and nothing touches a real launchd agent.

export interface Modules {
	readonly install: typeof InstallModule;
	readonly agents: typeof AgentsModule;
	readonly launchd: typeof LaunchdModule;
	readonly setting: typeof SettingModule;
	readonly api: typeof ApiModule;
	readonly doctor: typeof DoctorModule;
}
type Progress = InstallModule.InstallProgress;

export const ROOT = join(import.meta.dir, "../..");
export const ASSET = "uv-aarch64-apple-darwin.tar.gz";
export const FAKE_UV = "#!/bin/sh\necho fake uv\n";
const NOW = new Date("2026-10-15T00:00:00.000Z");
const STT = "mlx-community/whisper-large-v3-turbo";
const TTS = "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit";
const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const STT_PLIST = `${LAUNCH_AGENTS}/com.zigmini.qa-9.stt.plist`;
const TTS_PLIST = `${LAUNCH_AGENTS}/com.zigmini.qa-9.tts.plist`;
/** Bug 679: the voice plan an older `zigmini migrate` wrote to installed.json, in the shape of its voicePlan. */
const OLD_MIGRATE_PLAN = `${JSON.stringify({
	adopted: true,
	from: "/old/home",
	servers: [{ name: "stt", label: "com.zigmini.qa-9.stt", port: 18183, command: ["/opt/qa/bin/uv", "run", "server.py"], cwd: "/pkg/host/stt-server", env: { STT_PORT: "18183" } }],
	models: [{ server: "stt", id: STT, location: "/u/.cache/huggingface/hub" }, { server: "tts", id: TTS, location: `/u/.mlx-serve/models/${TTS}` }],
}, null, "\t")}\n`;

/** A .tar.gz shaped like the uv release: <asset without .tar.gz>/uv. `withUv` false leaves the binary out. */
export function fakeUvTarball(dir: string, withUv = true): Uint8Array {
	const build = mkdtempSync(join(dir, "tarball-"));
	const folder = join(build, ASSET.replace(/\.tar\.gz$/, ""));
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, withUv ? "uv" : "uvx"), FAKE_UV);
	const archive = join(build, ASSET);
	const tar = Bun.spawnSync(["/usr/bin/tar", "-czf", archive, "-C", build, ASSET.replace(/\.tar\.gz$/, "")]);
	if (tar.exitCode !== 0) throw new Error("fake_tarball_failed");
	const bytes = new Uint8Array(readFileSync(archive));
	rmSync(build, { recursive: true, force: true });
	return bytes;
}

export function sha256(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

export interface HarnessOptions {
	readonly sha?: string;
	/** Exit codes per command kind ("sync" or "models"), used in order; 0 once the list is empty. */
	readonly codes?: { sync?: number[]; models?: number[] };
	readonly agentErrors?: readonly string[];
	readonly voiceOn?: boolean;
	readonly withUv?: boolean;
}

export function harness(m: Modules, options: HarnessOptions = {}) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-voice-install-"));
	const bytes = fakeUvTarball(dir, options.withUv ?? true);
	const lock = { version: "0.0.1", asset: ASSET, url: `${m.install.UV_URL_PREFIX}0.0.1/${ASSET}`, sha256: options.sha ?? sha256(bytes) };
	const layout = m.install.voiceLayout(join(dir, "home", "voice"));
	const downloads: string[] = [];
	const runs: { args: readonly string[]; env: Readonly<Record<string, string>> }[] = [];
	const progress: Progress[] = [];
	const agents: boolean[] = [];
	const codes = { sync: [...options.codes?.sync ?? []], models: [...options.codes?.models ?? []] };
	const deps: InstallModule.InstallDeps = {
		download: async (url) => {
			downloads.push(url);
			return bytes;
		},
		extract: async (archive, dest) => {
			const tar = Bun.spawnSync(["/usr/bin/tar", "-xzf", archive, "-C", dest]);
			if (tar.exitCode !== 0) throw new Error("fake_extract_failed");
		},
		run: async (args, env, onLine) => {
			runs.push({ args, env });
			if (args[1] === "sync") return codes.sync.shift() ?? 0;
			onLine("Downloading noise that is not JSON");
			for (const model of args.slice(5)) {
				// Like fetch-models.py: each model lands in <models dir>/<repo>.
				mkdirSync(join(args[4]!, model), { recursive: true });
				onLine(JSON.stringify({ model, state: "start" }));
				onLine(JSON.stringify({ model, state: "done" }));
			}
			return codes.models.shift() ?? 0;
		},
		progress: (entry) => { progress.push(entry); },
		now: () => NOW,
		voiceOn: () => options.voiceOn ?? true,
		applyAgents: async (enabled) => {
			agents.push(enabled);
			return options.agentErrors ?? [];
		},
	};
	return {
		dir, layout, lock, deps, downloads, runs, progress, agents,
		ctx: { packageRoot: ROOT, layout, lock } satisfies InstallModule.InstallContext,
		cleanup: () => rmSync(dir, { recursive: true, force: true }),
	};
}

function expectedEnv(layout: InstallModule.VoiceLayout): Record<string, string> {
	return { PATH: `${layout.bin}:${SYSTEM_PATH}`, UV_CACHE_DIR: layout.uvCache, UV_PYTHON_INSTALL_DIR: layout.python, UV_PYTHON_PREFERENCE: "only-managed", UV_PYTHON: "3.12", HF_HOME: layout.hf };
}

function running(step: string, index: number, message: string): Progress {
	return { state: "running", step: step as InstallModule.InstallStep, index, total: 5, message };
}

const FULL_PROGRESS: readonly Progress[] = [
	running("uv", 1, "Downloading uv and checking its integrity"),
	running("servers", 2, "Copying the voice server files"),
	running("deps", 3, "Installing Python dependencies"),
	running("models", 4, "Downloading the voice models"),
	running("models", 4, `Downloading model: ${STT}`),
	running("models", 4, `Downloaded model: ${STT}`),
	running("models", 4, `Downloading model: ${TTS}`),
	running("models", 4, `Downloaded model: ${TTS}`),
	running("launchd", 5, "Registering the voice servers"),
	{ state: "done", step: null, index: 5, total: 5, message: "Voice install finished" },
];

async function failsWith(promise: Promise<unknown>, code: string): Promise<string> {
	let message = "";
	await rejects(promise, (error: unknown) => {
		strictEqual((error as { code?: string }).code, code);
		message = (error as Error).message;
		return true;
	});
	return message;
}

function sandbox(): { dir: string; cleanup: () => void } {
	const dir = mkdtempSync(join(tmpdir(), "zgw-voice-setting-"));
	return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function fakeInstaller(installed: boolean, start: () => Promise<void> | null) {
	const calls: string[] = [];
	const body = { installable: true as const, installed, estimateBytes: 7, progress: { state: "idle" as const, step: null, index: 0, total: 5, message: "" } };
	return {
		calls,
		body,
		installer: { status: () => body, start: () => { calls.push("start"); return start(); } },
	};
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-full-install-runs-every-step-in-order-and-writes-installed-json-last", run: async (m) => {
		const h = harness(m);
		try {
			await m.install.installVoice(h.ctx, h.deps);
			deepStrictEqual(h.downloads, [h.lock.url]);
			deepStrictEqual(h.runs.map((run) => run.args), [
				[h.layout.uv, "sync", "--script", h.layout.sttServer],
				[h.layout.uv, "sync", "--script", h.layout.ttsServer],
				[h.layout.uv, "run", "--script", h.layout.fetchModels, h.layout.models, STT, TTS],
			]);
			for (const run of h.runs) deepStrictEqual(run.env, expectedEnv(h.layout));
			deepStrictEqual(h.progress, FULL_PROGRESS);
			deepStrictEqual(h.agents, [true]);
			strictEqual(readFileSync(h.layout.installed, "utf8"), `${JSON.stringify({ uv: "0.0.1", models: { stt: STT, tts: TTS }, installedAt: NOW.toISOString() }, null, 2)}\n`);
			deepStrictEqual(m.install.readDoneSteps(h.layout.state), ["uv", "servers", "deps", "models", "launchd"]);
			strictEqual(readFileSync(h.layout.uv, "utf8"), FAKE_UV);
			strictEqual(statSync(h.layout.uv).mode & 0o777, 0o755);
			strictEqual(existsSync(h.layout.download), false, "the download folder is removed");
			strictEqual(readFileSync(h.layout.sttServer, "utf8"), readFileSync(join(ROOT, "host/stt-server/server.py"), "utf8"));
			strictEqual(readFileSync(h.layout.ttsServer, "utf8"), readFileSync(join(ROOT, "host/tts-server/server.py"), "utf8"));
			strictEqual(readFileSync(h.layout.fetchModels, "utf8"), readFileSync(join(ROOT, "host/voice/fetch-models.py"), "utf8"));
		} finally {
			h.cleanup();
		}
		const off = harness(m, { voiceOn: false });
		try {
			await m.install.installVoice(off.ctx, off.deps);
			deepStrictEqual(off.agents, [false], "the launchd step follows the voice setting");
		} finally {
			off.cleanup();
		}
	} },
	{ name: "a-wrong-uv-sha256-aborts-before-the-voice-folder-exists", run: async (m) => {
		const h = harness(m, { sha: "0".repeat(64) });
		try {
			const message = await failsWith(m.install.installVoice(h.ctx, h.deps), "uv_sha256_mismatch");
			ok(message.includes("sha256") && message.includes("stopped"), message);
			strictEqual(existsSync(h.layout.root), false);
			deepStrictEqual(h.progress, [running("uv", 1, "Downloading uv and checking its integrity")]);
			deepStrictEqual([h.runs.length, h.agents.length], [0, 0]);
		} finally {
			h.cleanup();
		}
	} },
	{ name: "an-archive-without-uv-fails-the-uv-step", run: async (m) => {
		const h = harness(m, { withUv: false });
		try {
			await failsWith(m.install.installVoice(h.ctx, h.deps), "uv_archive_invalid");
			strictEqual(existsSync(h.layout.uv), false);
			deepStrictEqual(m.install.readDoneSteps(h.layout.state), []);
			ok(existsSync(h.layout.download), "the failed download is left behind");
			const good = fakeUvTarball(h.dir);
			const retry = { ...h.ctx, lock: { ...h.lock, sha256: sha256(good) } };
			await m.install.installVoice(retry, { ...h.deps, download: async () => good });
			strictEqual(readFileSync(h.layout.uv, "utf8"), FAKE_UV, "a retry clears the old download folder first");
			strictEqual(existsSync(h.layout.download), false);
		} finally {
			h.cleanup();
		}
	} },
	{ name: "a-failed-step-restarts-at-that-step-and-keeps-the-finished-ones", run: async (m) => {
		const h = harness(m, { codes: { sync: [0, 1] } });
		try {
			const message = await failsWith(m.install.installVoice(h.ctx, h.deps), "deps_failed");
			ok(message.includes("TTS") && message.includes("exit code 1"), message);
			strictEqual(existsSync(h.layout.installed), false);
			deepStrictEqual(m.install.readDoneSteps(h.layout.state), ["uv", "servers"]);
			h.progress.length = 0;
			await m.install.installVoice(h.ctx, h.deps);
			deepStrictEqual(h.downloads.length, 1, "uv is not downloaded again");
			deepStrictEqual(h.progress, FULL_PROGRESS.slice(2));
			ok(existsSync(h.layout.installed));
			rmSync(h.layout.uv);
			rmSync(h.layout.installed);
			h.progress.length = 0;
			const runs = h.runs.length;
			await m.install.installVoice(h.ctx, h.deps);
			deepStrictEqual([h.downloads.length, h.runs.length], [2, runs], "only the missing uv binary is installed again");
			deepStrictEqual(h.progress, [FULL_PROGRESS[0], FULL_PROGRESS[9]]);
			ok(existsSync(h.layout.installed));
		} finally {
			h.cleanup();
		}
	} },
	{ name: "model-and-launchd-failures-stop-before-installed-json", run: async (m) => {
		const models = harness(m, { codes: { models: [3] } });
		try {
			const message = await failsWith(m.install.installVoice(models.ctx, models.deps), "models_failed");
			ok(message.includes("exit code 3"), message);
			deepStrictEqual(m.install.readDoneSteps(models.layout.state), ["uv", "servers", "deps"]);
			strictEqual(existsSync(models.layout.installed), false);
		} finally {
			models.cleanup();
		}
		const launchd = harness(m, { agentErrors: ["a 등록 실패", "b 등록 실패"] });
		try {
			strictEqual(await failsWith(m.install.installVoice(launchd.ctx, launchd.deps), "launchd_failed"), "a 등록 실패\nb 등록 실패");
			deepStrictEqual(m.install.readDoneSteps(launchd.layout.state), ["uv", "servers", "deps", "models"]);
			strictEqual(existsSync(launchd.layout.installed), false);
		} finally {
			launchd.cleanup();
		}
		const one = harness(m, { agentErrors: ["a 등록 실패"] });
		try {
			strictEqual(await failsWith(m.install.installVoice(one.ctx, one.deps), "launchd_failed"), "a 등록 실패");
			strictEqual(existsSync(one.layout.installed), false);
		} finally {
			one.cleanup();
		}
	} },
	{ name: "the-step-state-file-reads-only-known-steps-in-install-order", run: (m) => {
		const box = sandbox();
		try {
			const file = join(box.dir, "state.json");
			deepStrictEqual(m.install.readDoneSteps(file), []);
			for (const text of ["{", "null", '{"done":"uv"}', "[]"]) {
				writeFileSync(file, text);
				deepStrictEqual(m.install.readDoneSteps(file), [], text);
			}
			writeFileSync(file, '{"done":["models","bogus","uv"]}');
			deepStrictEqual(m.install.readDoneSteps(file), ["uv", "models"]);
		} finally {
			box.cleanup();
		}
	} },
	{ name: "the-uv-lock-must-be-a-pinned-github-uv-release", run: (m) => {
		const good = { version: "1.2.3", asset: ASSET, url: `https://github.com/astral-sh/uv/releases/download/1.2.3/${ASSET}`, sha256: "a".repeat(64) };
		deepStrictEqual(m.install.parseUvLock(JSON.stringify(good)), good);
		const bad = [
			{ ...good, sha256: "A".repeat(64) }, { ...good, sha256: "a".repeat(63) }, { ...good, sha256: "a".repeat(65) },
			{ ...good, url: `https://example.com/uv/releases/download/1.2.3/${ASSET}` }, { ...good, version: "1.2.4" }, { ...good, asset: "uv.zip" },
			{ ...good, version: 1 }, { ...good, asset: undefined }, { ...good, url: null }, { ...good, sha256: 5 },
			{ ...good, version: 1, url: `https://github.com/astral-sh/uv/releases/download/1/${ASSET}` },
			{ ...good, asset: null, url: "https://github.com/astral-sh/uv/releases/download/1.2.3/null" },
			{ ...good, sha256: ["a".repeat(64)] },
		];
		for (const lock of bad) throws(() => m.install.parseUvLock(JSON.stringify(lock)), (error: unknown) => (error as { code?: string }).code === "uv_lock_invalid", JSON.stringify(lock));
		const real = m.install.readUvLock(ROOT);
		deepStrictEqual([real.version, real.asset], ["0.13.1", ASSET]);
		strictEqual(real.url, `https://github.com/astral-sh/uv/releases/download/0.13.1/${ASSET}`);
	} },
	{ name: "model-lines-become-progress-messages-and-other-lines-are-ignored", run: (m) => {
		strictEqual(m.install.modelLine(JSON.stringify({ model: "a/b", state: "start" })), "Downloading model: a/b");
		strictEqual(m.install.modelLine(JSON.stringify({ model: "a/b", state: "done" })), "Downloaded model: a/b");
		for (const line of ["", "plain text", "null", "7", JSON.stringify({ model: 3, state: "done" }), JSON.stringify({ model: "a/b", state: "other" })]) {
			strictEqual(m.install.modelLine(line), null, line);
		}
		deepStrictEqual(m.install.voiceInstallProgress(FULL_PROGRESS[0]!, new Date(0)), {
			v: PROTOCOL_VERSION, id: "vi0", ts: "1970-01-01T00:00:00.000Z", conv: "*", type: "voice.install.progress", data: FULL_PROGRESS[0],
		});
	} },
	{ name: "the-installer-runs-one-install-at-a-time-and-keeps-the-last-progress", run: async (m) => {
		const h = harness(m);
		try {
			const installer = new m.install.VoiceInstaller(h.ctx, h.deps);
			deepStrictEqual(installer.status(), { installable: true, installed: false, estimateBytes: 8 * 1024 ** 3,
				progress: { state: "idle", step: null, index: 0, total: 5, message: "" } });
			const first = installer.start();
			ok(first !== null);
			strictEqual(installer.start(), null, "a second start while running is refused");
			await first;
			deepStrictEqual(installer.status().progress, FULL_PROGRESS[9]);
			strictEqual(installer.status().installed, true);
			deepStrictEqual(h.progress, FULL_PROGRESS, "the gateway sees every progress entry");
			ok(installer.start() !== null, "a finished run frees the slot");
		} finally {
			h.cleanup();
		}
		const bad = harness(m, { sha: "f".repeat(64) });
		try {
			const installer = new m.install.VoiceInstaller(bad.ctx, bad.deps);
			await installer.start();
			const failed = installer.status().progress;
			deepStrictEqual({ ...failed, message: "" }, { state: "failed", step: "uv", index: 1, total: 5, message: "", error: "uv_sha256_mismatch" });
			ok(failed.message.includes("sha256"));
			deepStrictEqual(bad.progress.at(-1), failed);
			strictEqual(installer.status().installed, false);
		} finally {
			bad.cleanup();
		}
	} },
	{ name: "voice-on-registers-both-agents-and-voice-off-boots-them-out-and-removes-the-plists", run: async (m) => {
		const ctx = context();
		const layout = m.install.voiceLayout(ctx.paths.voice);
		const fake = fakeSystem();
		deepStrictEqual(await m.agents.applyVoiceAgents(fake.deps, ctx, layout, true), []);
		deepStrictEqual(fake.calls.filter((call) => !call.startsWith("print ")), [`bootstrap gui/501 ${STT_PLIST}`, `bootstrap gui/501 ${TTS_PLIST}`]);
		strictEqual(fake.files.get(STT_PLIST), m.launchd.plistXml(m.agents.voiceAgentSpec(ctx, layout, "stt")));
		strictEqual(fake.files.get(TTS_PLIST), m.launchd.plistXml(m.agents.voiceAgentSpec(ctx, layout, "tts")));
		fake.calls.length = 0;
		deepStrictEqual(await m.agents.applyVoiceAgents(fake.deps, ctx, layout, true), []);
		deepStrictEqual(fake.calls.filter((call) => !call.startsWith("print ")), [], "already registered and unchanged");
		const oldSpec = m.agents.voiceAgentSpec(ctx, layout, "tts");
		fake.files.set(TTS_PLIST, m.launchd.plistXml({ ...oldSpec, env: { ...oldSpec.env, TTS_PORT: "1" } }));
		deepStrictEqual(await m.agents.applyVoiceAgents(fake.deps, ctx, layout, true), []);
		deepStrictEqual(fake.calls.filter((call) => !call.startsWith("print ")), ["bootout gui/501/com.zigmini.qa-9.tts", `bootstrap gui/501 ${TTS_PLIST}`]);
		fake.calls.length = 0;
		deepStrictEqual(await m.agents.applyVoiceAgents(fake.deps, ctx, layout, false), []);
		deepStrictEqual(fake.calls.filter((call) => !call.startsWith("print ")), ["bootout gui/501/com.zigmini.qa-9.stt", "bootout gui/501/com.zigmini.qa-9.tts"]);
		deepStrictEqual([fake.removed, fake.loaded.size, fake.files.size], [[STT_PLIST, TTS_PLIST], 0, 0]);
		fake.calls.length = 0;
		deepStrictEqual(await m.agents.applyVoiceAgents(fake.deps, ctx, layout, false), []);
		deepStrictEqual([fake.calls.filter((call) => !call.startsWith("print ")), fake.removed.length], [[], 2], "already off");
		const stale = fakeSystem({ files: { [STT_PLIST]: m.launchd.plistXml(m.agents.voiceAgentSpec(ctx, layout, "stt")) } });
		deepStrictEqual(await m.agents.applyVoiceAgents(stale.deps, ctx, layout, false), []);
		deepStrictEqual([stale.calls.filter((call) => !call.startsWith("print ")), stale.removed], [[], [STT_PLIST]], "an unloaded plist is only removed");
	} },
	{ name: "the-voice-agents-run-the-installed-uv-with-the-voice-folder-paths-and-ports", run: (m) => {
		const ctx = context();
		const layout = m.install.voiceLayout(ctx.paths.voice);
		const env = { PATH: `/z/voice/bin:${SYSTEM_PATH}`, UV_CACHE_DIR: "/z/voice/uv-cache", UV_PYTHON_INSTALL_DIR: "/z/voice/python", UV_PYTHON_PREFERENCE: "only-managed", UV_PYTHON: "3.12", HF_HOME: "/z/voice/hf" };
		deepStrictEqual(m.agents.voiceAgentSpec(ctx, layout, "stt"), {
			label: "com.zigmini.qa-9.stt", args: ["/z/voice/bin/uv", "run", "--script", "/z/voice/stt/server.py"], workingDirectory: "/z/voice/stt",
			env: { ...env, STT_PORT: "18183", STT_MODEL: `/z/voice/models/${STT}` }, log: "/z/logs/stt.log",
		});
		deepStrictEqual(m.agents.voiceAgentSpec(ctx, layout, "tts"), {
			label: "com.zigmini.qa-9.tts", args: ["/z/voice/bin/uv", "run", "--script", "/z/voice/tts/server.py"], workingDirectory: "/z/voice/tts",
			env: { ...env, TTS_PORT: "18184", ZGW_TTS_MODEL_DIR: "/z/voice/models" }, log: "/z/logs/tts.log",
		});
		deepStrictEqual(m.install.uvEnvironment(layout), env);
		deepStrictEqual(m.agents.VOICE_SERVICES, ["stt", "tts"]);
	} },
	{ name: "a-voice-plist-from-elsewhere-is-never-touched-and-bootstrap-failures-are-reported", run: async (m) => {
		const ctx = context();
		const layout = m.install.voiceLayout(ctx.paths.voice);
		const foreign = legacyPlist("/repo", "com.zigmini.qa-9.stt");
		const fake = fakeSystem({ files: { [STT_PLIST]: foreign }, loaded: { "com.zigmini.qa-9.stt": 44 } });
		const errors = await m.agents.applyVoiceAgents(fake.deps, ctx, layout, false);
		deepStrictEqual(errors, [`com.zigmini.qa-9.stt: this is not a plist of this package, so it is left untouched: ${STT_PLIST}`]);
		deepStrictEqual([fake.files.get(STT_PLIST), fake.loaded.get("com.zigmini.qa-9.stt"), fake.removed], [foreign, 44, []]);
		strictEqual((await m.agents.applyVoiceAgents(fake.deps, ctx, layout, true)).length, 1);
		strictEqual(fake.files.get(STT_PLIST), foreign);
		ok(fake.loaded.has("com.zigmini.qa-9.tts"), "the other agent is still registered");
		const broken = fakeSystem({ bootstrapFailures: 100 });
		const failed = await m.agents.applyVoiceAgents(broken.deps, ctx, layout, true);
		deepStrictEqual(failed, ["com.zigmini.qa-9.stt could not be registered: Bootstrap failed: 5: Input/output error", "com.zigmini.qa-9.tts could not be registered: Bootstrap failed: 5: Input/output error"]);
		const stuck = fakeSystem({ files: { [STT_PLIST]: m.launchd.plistXml(m.agents.voiceAgentSpec(ctx, layout, "stt")) } });
		stuck.loaded.set("com.zigmini.qa-9.stt", 9);
		const realLaunchctl = stuck.deps.launchctl;
		const refusing = { ...stuck.deps, launchctl: (args: readonly string[]) => args[0] === "bootout" ? { code: 37, stdout: "", stderr: "busy " } : realLaunchctl(args) };
		deepStrictEqual(await m.agents.applyVoiceAgents(refusing, ctx, layout, false), ["com.zigmini.qa-9.stt could not be stopped: busy"]);
	} },
	{ name: "voice-agents-are-ours-only-inside-this-homes-voice-folder", run: (m) => {
		const ctx = context();
		const present = (args: string[]) => ({ kind: "present" as const, args });
		strictEqual(m.launchd.ownership(present(["/z/voice/bin/uv", "run", "--script", "/z/voice/stt/server.py"]), ctx, "stt"), "ours");
		strictEqual(m.launchd.ownership(present(["/z/voice/bin/uv", "run", "--script", "/z/voice/tts/server.py"]), ctx, "tts"), "ours");
		strictEqual(m.launchd.ownership(present(["/z/voice/bin/uv"]), ctx, "gateway"), "foreign");
		strictEqual(m.launchd.ownership(present(["/z/voice/bin/uv"]), ctx, "updater"), "foreign");
		strictEqual(m.launchd.ownership(present(["/y/voice/bin/uv", "/z/voicex/server.py"]), ctx, "stt"), "foreign");
	} },
	{ name: "an-npm-install-counts-voice-on-only-while-the-install-check-passes", run: (m) => {
		const box = sandbox();
		try {
			const file = join(box.dir, "voice-setting");
			writeFileSync(file, "on\n");
			let installed = false;
			const npm = new m.setting.VoiceSetting(file, () => installed);
			deepStrictEqual([npm.installed(), npm.enabled()], [false, false]);
			const changes: boolean[] = [];
			installed = true;
			npm.poll((enabled) => changes.push(enabled));
			deepStrictEqual([npm.installed(), npm.enabled(), changes], [true, true, [true]]);
			writeFileSync(file, "off\n");
			strictEqual(npm.enabled(), false);
			installed = false;
			const checkout = new m.setting.VoiceSetting(file);
			writeFileSync(file, "on\n");
			deepStrictEqual([checkout.installed(), checkout.enabled()], [true, true]);
		} finally {
			box.cleanup();
		}
	} },
	{ name: "turning-voice-on-before-the-install-answers-409-and-writes-nothing", run: async (m) => {
		const h = harness(m);
		try {
			const file = join(h.dir, "voice-setting");
			writeFileSync(file, "off\n");
			const setting = new m.setting.VoiceSetting(file, () => m.install.voiceInstalled(h.layout));
			const events: unknown[] = [];
			const put = (enabled: boolean) => m.api.handleVoiceSetting(new Request("http://x/api/settings/voice", { method: "PUT", body: JSON.stringify({ enabled }) }), true, setting, (e) => events.push(e));
			const refused = (await put(true))!;
			deepStrictEqual([refused.status, await refused.json(), readFileSync(file, "utf8"), events.length], [409, { error: "voice_not_installed" }, "off\n", 0]);
			const off = (await put(false))!;
			deepStrictEqual([off.status, await off.json(), events.length], [200, { enabled: false }, 1]);
			mkdirSync(h.layout.root, { recursive: true });
			writeFileSync(h.layout.installed, OLD_MIGRATE_PLAN);
			const planOnly = (await put(true))!;
			deepStrictEqual([planOnly.status, await planOnly.json(), readFileSync(file, "utf8"), events.length], [409, { error: "voice_not_installed" }, "off\n", 1],
				"bug 679: the old migrate plan does not let voice turn on");
			await m.install.installVoice(h.ctx, h.deps);
			const on = (await put(true))!;
			deepStrictEqual([on.status, await on.json(), readFileSync(file, "utf8")], [200, { enabled: true }, "on\n"]);
		} finally {
			h.cleanup();
		}
	} },
	{ name: "voice-counts-as-installed-only-with-the-installer-marker-and-every-step-file", run: async (m) => {
		const h = harness(m);
		try {
			strictEqual(m.install.voiceInstalled(h.layout), false, "a fresh home");
			mkdirSync(h.layout.root, { recursive: true });
			writeFileSync(h.layout.installed, OLD_MIGRATE_PLAN);
			strictEqual(m.install.readInstalledMarker(h.layout.installed), null);
			strictEqual(m.install.voiceInstalled(h.layout), false, "bug 679: only the old migrate plan");
			await m.install.installVoice(h.ctx, h.deps);
			deepStrictEqual(m.install.readInstalledMarker(h.layout.installed), { uv: "0.0.1", models: { stt: STT, tts: TTS }, installedAt: NOW.toISOString() });
			strictEqual(m.install.voiceInstalled(h.layout), true, "a finished install");
			const marker = readFileSync(h.layout.installed, "utf8");
			const wrong = ["{", "null", "7", "{}", OLD_MIGRATE_PLAN,
				JSON.stringify({ uv: 1, models: { stt: STT, tts: TTS }, installedAt: "x" }),
				JSON.stringify({ uv: "1", models: { stt: STT, tts: TTS } }),
				JSON.stringify({ uv: "1", models: { stt: 1, tts: TTS }, installedAt: "x" }),
				JSON.stringify({ uv: "1", models: { stt: STT, tts: null }, installedAt: "x" }),
				JSON.stringify({ uv: "1", installedAt: "x" })];
			for (const text of wrong) {
				writeFileSync(h.layout.installed, text);
				strictEqual(m.install.voiceInstalled(h.layout), false, text);
			}
			writeFileSync(h.layout.installed, marker);
			const files = [h.layout.uv, h.layout.sttServer, h.layout.ttsServer, h.layout.fetchModels, join(h.layout.models, STT), join(h.layout.models, TTS)];
			deepStrictEqual(m.install.INSTALL_STEPS.flatMap((step) => m.install.stepFiles(h.layout, step)), files);
			for (const file of files) {
				renameSync(file, `${file}.moved`);
				strictEqual(m.install.voiceInstalled(h.layout), false, file);
				renameSync(`${file}.moved`, file);
			}
			strictEqual(m.install.voiceInstalled(h.layout), true);
		} finally {
			h.cleanup();
		}
	} },
	{ name: "a-home-with-only-the-old-migrate-plan-can-install-voice-and-keeps-the-plan", run: async (m) => {
		const h = harness(m);
		try {
			mkdirSync(h.layout.root, { recursive: true });
			writeFileSync(h.layout.installed, OLD_MIGRATE_PLAN);
			const installer = new m.install.VoiceInstaller(h.ctx, h.deps);
			strictEqual(installer.status().installed, false, "bug 679: the old plan is not an install");
			// The endpoint drops the install promise; this wrapper keeps it so the test waits for the exact run.
			const runs: Promise<void>[] = [];
			const endpoint = { status: () => installer.status(), start: () => {
				const run = installer.start();
				if (run !== null) runs.push(run);
				return run;
			} };
			const response = m.api.handleVoiceInstall(new Request("http://x/api/settings/voice/install", { method: "POST" }), true, endpoint)!;
			strictEqual(response.status, 202);
			strictEqual(runs.length, 1);
			await runs[0];
			deepStrictEqual([installer.status().installed, installer.status().progress], [true, FULL_PROGRESS[9]]);
			strictEqual(readFileSync(h.layout.migratePlan, "utf8"), OLD_MIGRATE_PLAN, "the old plan moves to its own name, byte for byte");
			deepStrictEqual(m.install.readInstalledMarker(h.layout.installed), { uv: "0.0.1", models: { stt: STT, tts: TTS }, installedAt: NOW.toISOString() });
			const again = m.api.handleVoiceInstall(new Request("http://x/api/settings/voice/install", { method: "POST" }), true, endpoint)!;
			deepStrictEqual([again.status, await again.json()], [409, { error: "already_installed" }]);
		} finally {
			h.cleanup();
		}
		const taken = harness(m);
		try {
			mkdirSync(taken.layout.root, { recursive: true });
			writeFileSync(taken.layout.installed, OLD_MIGRATE_PLAN);
			writeFileSync(taken.layout.migratePlan, "newer plan\n");
			await m.install.installVoice(taken.ctx, taken.deps);
			strictEqual(readFileSync(taken.layout.migratePlan, "utf8"), "newer plan\n", "a plan already under the plan name is never replaced");
			ok(m.install.voiceInstalled(taken.layout));
		} finally {
			taken.cleanup();
		}
	} },
	{ name: "a-finished-step-whose-files-are-gone-runs-again", run: async (m) => {
		const h = harness(m);
		try {
			await m.install.installVoice(h.ctx, h.deps);
			const installer = new m.install.VoiceInstaller(h.ctx, h.deps);
			rmSync(join(h.layout.models, TTS), { recursive: true });
			strictEqual(installer.status().installed, false, "a deleted model");
			h.progress.length = 0;
			const runs = h.runs.length;
			await m.install.installVoice(h.ctx, h.deps);
			deepStrictEqual(h.progress, [...FULL_PROGRESS.slice(3, 8), FULL_PROGRESS[9]], "only the models step runs again");
			deepStrictEqual([h.downloads.length, h.runs.length - runs], [1, 1]);
			strictEqual(installer.status().installed, true);
			rmSync(h.layout.ttsServer);
			strictEqual(installer.status().installed, false, "a deleted server file");
			h.progress.length = 0;
			await m.install.installVoice(h.ctx, h.deps);
			deepStrictEqual(h.progress, [FULL_PROGRESS[1], FULL_PROGRESS[9]], "only the server files are copied again");
			deepStrictEqual([h.downloads.length, h.runs.length - runs], [1, 1]);
			strictEqual(installer.status().installed, true);
			strictEqual(existsSync(h.layout.migratePlan), false, "a valid marker is not taken for an old plan");
		} finally {
			h.cleanup();
		}
	} },
	{ name: "the-install-endpoint-starts-only-from-the-web-port-and-only-once", run: async (m) => {
		const request = (method: string) => new Request("http://x/api/settings/voice/install", { method });
		const answer = async (response: Response | null) => response === null ? null : [response.status, await response.json()];
		deepStrictEqual(await answer(m.api.handleVoiceInstall(request("GET"), false, null)), [200, { installable: false }]);
		deepStrictEqual(await answer(m.api.handleVoiceInstall(request("POST"), true, null)), [409, { error: "not_installable" }]);
		const idle = fakeInstaller(false, () => Promise.resolve());
		deepStrictEqual(await answer(m.api.handleVoiceInstall(request("GET"), false, idle.installer)), [200, idle.body]);
		deepStrictEqual(await answer(m.api.handleVoiceInstall(request("POST"), false, idle.installer)), [403, { error: "forbidden" }]);
		deepStrictEqual(idle.calls, []);
		deepStrictEqual(await answer(m.api.handleVoiceInstall(request("POST"), true, idle.installer)), [202, idle.body]);
		deepStrictEqual(idle.calls, ["start"]);
		const busy = fakeInstaller(false, () => null);
		deepStrictEqual(await answer(m.api.handleVoiceInstall(request("POST"), true, busy.installer)), [409, { error: "install_running" }]);
		const done = fakeInstaller(true, () => Promise.resolve());
		deepStrictEqual(await answer(m.api.handleVoiceInstall(request("POST"), true, done.installer)), [409, { error: "already_installed" }]);
		deepStrictEqual(done.calls, []);
		strictEqual(m.api.handleVoiceInstall(request("PUT"), true, idle.installer), null);
		strictEqual(m.api.VOICE_INSTALL_PATH, "/api/settings/voice/install");
	} },
	{ name: "doctor-warns-only-when-voice-is-on-but-not-installed", run: async (m) => {
		const report = async (voiceInstall?: () => { on: boolean; installed: boolean } | null) =>
			await m.doctor.collect(doctorSystem(m.launchd, { deps: voiceInstall === undefined ? {} : { voiceInstall } }).deps, context());
		const missing = await report(() => ({ on: true, installed: false }));
		deepStrictEqual(missing.items.find((item) => item.id === "voice.install"), { id: "voice.install", label: "음성 설치", status: "warn", detail: m.doctor.VOICE_NOT_INSTALLED });
		strictEqual(missing.ok, true, "a warning does not make the report fail");
		for (const value of [{ on: true, installed: true }, { on: false, installed: false }, null]) {
			strictEqual((await report(() => value)).items.some((item) => item.id === "voice.install"), false, JSON.stringify(value));
		}
		strictEqual((await report()).items.some((item) => item.id === "voice.install"), false);
	} },
	{ name: "doctor-on-an-npm-install-judges-the-voice-folder-like-the-gateway", run: async (m) => {
		const h = harness(m);
		try {
			const base = context();
			const ctx = { ...base, paths: { ...base.paths, voice: h.layout.root, voiceSettingFile: join(h.dir, "voice-setting") } };
			writeFileSync(ctx.paths.voiceSettingFile, "on\n");
			const voiceInstall = () => m.doctor.systemDoctorDeps(fakeSystem().deps, ctx, "npm").voiceInstall?.();
			mkdirSync(h.layout.root, { recursive: true });
			writeFileSync(h.layout.installed, OLD_MIGRATE_PLAN);
			deepStrictEqual(voiceInstall(), { on: true, installed: false }, "bug 679: the old plan alone gets the 'not installed' warning");
			await m.install.installVoice(h.ctx, h.deps);
			deepStrictEqual(voiceInstall(), { on: true, installed: true });
			strictEqual(m.doctor.systemDoctorDeps(fakeSystem().deps, ctx, "checkout").voiceInstall?.(), null);
		} finally {
			h.cleanup();
		}
	} },
	...borrowed(windowsUnsupported, ({ install }: Modules) => ({ voiceInstall: install }),
		"windows-voice-install-is-refused-before-any-step"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/voice/install.ts", anchor: "export const ESTIMATED_GB", lines: 1 },
	{ file: "src/voice/install.ts", anchor: "export function voiceLayout" },
	{ file: "src/voice/install.ts", anchor: "export function parseUvLock" },
	{ file: "src/voice/install.ts", anchor: "export const VOICE_PYTHON", lines: 1 },
	{ file: "src/voice/install.ts", anchor: "export function uvEnvironment" },
	{ file: "src/voice/install.ts", anchor: "export function readDoneSteps" },
	{ file: "src/voice/install.ts", anchor: "export function readInstalledMarker" },
	{ file: "src/voice/install.ts", anchor: "export function stepFiles" },
	{ file: "src/voice/install.ts", anchor: "function stepPresent" },
	{ file: "src/voice/install.ts", anchor: "export function voiceInstalled" },
	{ file: "src/voice/install.ts", anchor: "async function installUv" },
	{ file: "src/voice/install.ts", anchor: "function copyServers" },
	{ file: "src/voice/install.ts", anchor: "async function installDeps" },
	{ file: "src/voice/install.ts", anchor: "export function modelLine" },
	{ file: "src/voice/install.ts", anchor: "async function fetchModels" },
	{ file: "src/voice/install.ts", anchor: "async function registerAgents" },
	{ file: "src/voice/install.ts", anchor: "export async function installVoice" },
	{ file: "src/voice/install.ts", anchor: "export function voiceInstallProgress" },
	{ file: "src/voice/install.ts", anchor: "export class VoiceInstaller" },
	{ file: "src/voice/agents.ts", anchor: "export function voiceAgentSpec" },
	{ file: "src/voice/agents.ts", anchor: "export async function applyVoiceAgents" },
	{ file: "src/cli/launchd.ts", anchor: "const voice = name === \"stt\"", lines: 2 },
	{ file: "src/voice-setting.ts", anchor: "constructor(readonly file: string, private readonly isInstalled", lines: 3 },
	{ file: "src/voice-setting.ts", anchor: "installed(): boolean" },
	{ file: "src/voice-setting.ts", anchor: "enabled(): boolean" },
	{ file: "src/voice-api.ts", anchor: "if (body.enabled && setting.installed", lines: 1 },
	{ file: "src/voice-api.ts", anchor: "export function handleVoiceInstall" },
	{ file: "src/cli/doctor.ts", anchor: "const voiceInstall = deps.voiceInstall", lines: 4 },
	{ file: "src/cli/doctor.ts", anchor: "voiceInstall: () => kind === \"checkout\" ? null", lines: 2 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	install: await import(join(src, "voice/install.ts")),
	agents: await import(join(src, "voice/agents.ts")),
	launchd: await import(join(src, "cli/launchd.ts")),
	setting: await import(join(src, "voice-setting.ts")),
	api: await import(join(src, "voice-api.ts")),
	doctor: await import(join(src, "cli/doctor.ts")),
}) as Modules;
