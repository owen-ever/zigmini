import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SYSTEM_PATH } from "../cli/launchd.ts";
import { type Envelope, PROTOCOL_VERSION } from "../protocol.ts";
import { say, type Text } from "../server-text.ts";
import { unsupportedFeature } from "../runtime/platform.ts";

/**
 * Voice on demand for an npm install (plan Todo 26). The package carries only the two Python server sources; uv, the
 * Python environments and the models are installed into <home>/voice when the user asks for voice. Every system access
 * comes in through `InstallDeps`, so tests drive the same steps with a fake download and a fake uv.
 */

export const VOICE_MODELS = { stt: "mlx-community/whisper-large-v3-turbo", tts: "mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit" } as const;
export const INSTALL_STEPS = ["uv", "servers", "deps", "models", "launchd"] as const;
export type InstallStep = (typeof INSTALL_STEPS)[number];
/** Shown before the install: whisper 3.0 GB + Qwen3-TTS 2.9 GB (measured on the dev Mac) + the Python environments. */
export const ESTIMATED_GB = 8;
export const UV_URL_PREFIX = "https://github.com/astral-sh/uv/releases/download/";
export const STEP_MESSAGES: Readonly<Record<InstallStep, Text>> = {
	uv: { en: "Downloading uv and checking its integrity", ko: "uv 내려받기와 무결성 확인" },
	servers: { en: "Copying the voice server files", ko: "음성 서버 파일 복사" },
	deps: { en: "Installing Python dependencies", ko: "Python 의존성 설치" },
	models: { en: "Downloading the voice models", ko: "음성 모델 내려받기" },
	launchd: { en: "Registering the voice servers", ko: "음성 서버 등록" },
};
const UV_LOCK_INVALID: Text = { en: "host/voice/uv.lock.json has an invalid format", ko: "host/voice/uv.lock.json 형식이 맞지 않습니다" };
const UV_SHA256_MISMATCH: Text = { en: "The sha256 of the uv {version} download differs from the pinned value. The install was stopped", ko: "uv {version} 내려받기의 sha256이 고정 값과 다릅니다. 설치를 중단했습니다" };
const UV_ARCHIVE_NO_UV: Text = { en: "The uv executable is missing from the uv archive", ko: "uv 압축 파일 안에 uv 실행 파일이 없습니다" };
const DEPS_FAILED: Text = { en: "Installing the Python dependencies of the {name} server failed (exit code {code})", ko: "{name} 서버의 Python 의존성 설치가 실패했습니다 (종료 코드 {code})" };
const MODEL_STARTED: Text = { en: "Downloading model: {model}", ko: "모델 받는 중: {model}" };
const MODEL_DONE: Text = { en: "Downloaded model: {model}", ko: "모델 받음: {model}" };
const MODELS_FAILED: Text = { en: "Downloading the voice models failed (exit code {code})", ko: "음성 모델 내려받기가 실패했습니다 (종료 코드 {code})" };
const INSTALL_DONE: Text = { en: "Voice install finished", ko: "음성 설치 완료" };
const DOWNLOAD_FAILED: Text = { en: "Download failed: HTTP {status} {url}", ko: "내려받기 실패: HTTP {status} {url}" };
const UNPACK_FAILED: Text = { en: "Could not unpack the uv archive (exit code {code})", ko: "uv 압축 파일을 풀지 못했습니다 (종료 코드 {code})" };

export interface UvLock {
	readonly version: string;
	readonly asset: string;
	readonly url: string;
	readonly sha256: string;
}

export interface VoiceLayout {
	readonly root: string;
	readonly bin: string;
	readonly uv: string;
	readonly sttServer: string;
	readonly ttsServer: string;
	readonly fetchModels: string;
	readonly models: string;
	readonly uvCache: string;
	readonly python: string;
	readonly hf: string;
	readonly download: string;
	readonly state: string;
	readonly installed: string;
	/** Where `zigmini migrate` writes its voice plan (bug 679: it used to write it to `installed`). */
	readonly migratePlan: string;
}

export interface InstallProgress {
	readonly state: "idle" | "running" | "done" | "failed";
	readonly step: InstallStep | null;
	readonly index: number;
	readonly total: number;
	readonly message: string;
	readonly error?: string;
}

export interface InstallDeps {
	readonly download: (url: string) => Promise<Uint8Array>;
	/** Unpacks a .tar.gz file into an existing folder. */
	readonly extract: (archive: string, dest: string) => Promise<void>;
	/** Runs a command; `onLine` gets each standard output line. Resolves to the exit code. */
	readonly run: (args: readonly string[], env: Readonly<Record<string, string>>, onLine: (line: string) => void) => Promise<number>;
	readonly progress: (progress: InstallProgress) => void;
	readonly now: () => Date;
	/** The raw voice setting (on/off file), read when the launchd step runs. */
	readonly voiceOn: () => boolean;
	/** Registers (true) or removes (false) the STT and TTS launchd agents; resolves to the error lines. */
	readonly applyAgents: (enabled: boolean) => Promise<readonly string[]>;
}

export interface InstallContext {
	readonly packageRoot: string;
	readonly layout: VoiceLayout;
	readonly lock: UvLock;
}

export class VoiceInstallError extends Error {
	constructor(readonly code: string, message: string) {
		super(message);
	}
}

export function voiceLayout(root: string): VoiceLayout {
	const bin = join(root, "bin");
	return {
		root,
		bin,
		uv: join(bin, "uv"),
		sttServer: join(root, "stt", "server.py"),
		ttsServer: join(root, "tts", "server.py"),
		fetchModels: join(root, "fetch-models.py"),
		models: join(root, "models"),
		uvCache: join(root, "uv-cache"),
		python: join(root, "python"),
		hf: join(root, "hf"),
		download: join(root, ".download"),
		state: join(root, "install-state.json"),
		installed: join(root, "installed.json"),
		migratePlan: join(root, "migrate-plan.json"),
	};
}

/** host/voice/uv.lock.json: the pinned uv release. A lock that is not exactly a GitHub uv release with a sha256 throws. */
export function parseUvLock(text: string): UvLock {
	const lock = JSON.parse(text) as Partial<Record<keyof UvLock, unknown>>;
	const { version, asset, url, sha256 } = lock;
	if (typeof version !== "string" || typeof asset !== "string" || typeof url !== "string" || typeof sha256 !== "string") {
		throw new VoiceInstallError("uv_lock_invalid", say(UV_LOCK_INVALID));
	}
	if (!/^[0-9a-f]{64}$/.test(sha256) || url !== `${UV_URL_PREFIX}${version}/${asset}`) {
		throw new VoiceInstallError("uv_lock_invalid", say(UV_LOCK_INVALID));
	}
	return { version, asset, url, sha256 };
}

export function readUvLock(packageRoot: string): UvLock {
	return parseUvLock(readFileSync(join(packageRoot, "host", "voice", "uv.lock.json"), "utf8"));
}

export function sha256Hex(bytes: Uint8Array): string {
	return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

/** CPython for the voice environments: the newest managed Python can be ahead of the torch wheels mlx-whisper needs. */
export const VOICE_PYTHON = "3.12";

/** The uv variables every uv call and both voice agents use, so nothing lands outside <home>/voice. */
export function uvEnvironment(layout: VoiceLayout): Record<string, string> {
	return {
		PATH: `${layout.bin}:${SYSTEM_PATH}`,
		UV_CACHE_DIR: layout.uvCache,
		UV_PYTHON_INSTALL_DIR: layout.python,
		UV_PYTHON_PREFERENCE: "only-managed",
		UV_PYTHON: VOICE_PYTHON,
		HF_HOME: layout.hf,
	};
}

/** Completed steps from the state file; a missing or broken file means none. */
export function readDoneSteps(file: string): InstallStep[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	} catch {
		parsed = null;
	}
	const done = (parsed as { done?: unknown } | null)?.done;
	if (!Array.isArray(done)) return [];
	return INSTALL_STEPS.filter((step) => done.includes(step));
}

/** The content installVoice writes to installed.json after the last step. */
export interface InstalledMarker {
	readonly uv: string;
	readonly models: { readonly stt: string; readonly tts: string };
	readonly installedAt: string;
}

/**
 * installed.json when it has the shape installVoice writes; null for a missing, broken or foreign file. Bug 679: an older
 * `zigmini migrate` wrote its voice plan ({adopted, from, servers, models: [...]}) to this file name.
 */
export function readInstalledMarker(file: string): InstalledMarker | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return null;
	}
	const { uv, models, installedAt } = (parsed ?? {}) as { uv?: unknown; models?: unknown; installedAt?: unknown };
	const { stt, tts } = (models ?? {}) as { stt?: unknown; tts?: unknown };
	if (typeof uv !== "string" || typeof installedAt !== "string" || typeof stt !== "string" || typeof tts !== "string") return null;
	return { uv, models: { stt, tts }, installedAt };
}

/** The files a step leaves in the voice folder. deps (the uv cache) and launchd (it follows the voice setting) leave none. */
export function stepFiles(layout: VoiceLayout, step: InstallStep): readonly string[] {
	if (step === "uv") return [layout.uv];
	if (step === "servers") return [layout.sttServer, layout.ttsServer, layout.fetchModels];
	if (step === "models") return [join(layout.models, VOICE_MODELS.stt), join(layout.models, VOICE_MODELS.tts)];
	return [];
}

function stepPresent(layout: VoiceLayout, step: InstallStep): boolean {
	return stepFiles(layout, step).every((file) => existsSync(file));
}

/**
 * Bug 679: voice counts as installed only when installed.json has the shape installVoice writes and every file the steps
 * leave (uv, the server files, both models) is in the voice folder. The file name alone is not enough: an older
 * `zigmini migrate` wrote its plan there, and a user can delete a model.
 */
export function voiceInstalled(layout: VoiceLayout): boolean {
	return readInstalledMarker(layout.installed) !== null && INSTALL_STEPS.every((step) => stepPresent(layout, step));
}

async function installUv(ctx: InstallContext, deps: InstallDeps): Promise<void> {
	const { layout, lock } = ctx;
	const bytes = await deps.download(lock.url);
	// Checked before anything is written: a wrong archive leaves no voice folder behind.
	if (sha256Hex(bytes) !== lock.sha256) {
		throw new VoiceInstallError("uv_sha256_mismatch", say(UV_SHA256_MISMATCH, { version: lock.version }));
	}
	rmSync(layout.download, { recursive: true, force: true });
	mkdirSync(layout.download, { recursive: true });
	const archive = join(layout.download, lock.asset);
	writeFileSync(archive, bytes);
	await deps.extract(archive, layout.download);
	const unpacked = join(layout.download, lock.asset.replace(/\.tar\.gz$/, ""), "uv");
	if (!existsSync(unpacked)) throw new VoiceInstallError("uv_archive_invalid", say(UV_ARCHIVE_NO_UV));
	mkdirSync(layout.bin, { recursive: true });
	renameSync(unpacked, layout.uv);
	chmodSync(layout.uv, 0o755);
	rmSync(layout.download, { recursive: true, force: true });
}

function copyServers(ctx: InstallContext): void {
	const { layout, packageRoot } = ctx;
	cpSync(join(packageRoot, "host", "stt-server", "server.py"), layout.sttServer);
	cpSync(join(packageRoot, "host", "tts-server", "server.py"), layout.ttsServer);
	cpSync(join(packageRoot, "host", "voice", "fetch-models.py"), layout.fetchModels);
}

async function installDeps(ctx: InstallContext, deps: InstallDeps): Promise<void> {
	const { layout } = ctx;
	for (const [name, server] of [["STT", layout.sttServer], ["TTS", layout.ttsServer]] as const) {
		const code = await deps.run([layout.uv, "sync", "--script", server], uvEnvironment(layout), () => {});
		if (code !== 0) throw new VoiceInstallError("deps_failed", say(DEPS_FAILED, { name, code }));
	}
}

/** One fetch-models.py output line as a progress message; other lines give null. */
export function modelLine(line: string): string | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(line);
	} catch {
		parsed = null;
	}
	const { model, state } = (parsed ?? {}) as { model?: unknown; state?: unknown };
	if (typeof model !== "string") return null;
	if (state === "start") return say(MODEL_STARTED, { model });
	if (state === "done") return say(MODEL_DONE, { model });
	return null;
}

async function fetchModels(ctx: InstallContext, deps: InstallDeps, index: number): Promise<void> {
	const { layout } = ctx;
	const report = (line: string) => {
		const message = modelLine(line);
		if (message !== null) deps.progress({ state: "running", step: "models", index, total: INSTALL_STEPS.length, message });
	};
	const code = await deps.run([layout.uv, "run", "--script", layout.fetchModels, layout.models, VOICE_MODELS.stt, VOICE_MODELS.tts], uvEnvironment(layout), report);
	if (code !== 0) throw new VoiceInstallError("models_failed", say(MODELS_FAILED, { code }));
}

async function registerAgents(deps: InstallDeps): Promise<void> {
	const errors = await deps.applyAgents(deps.voiceOn());
	if (errors.length > 0) throw new VoiceInstallError("launchd_failed", errors.join("\n"));
}

/**
 * Runs the steps that are not done yet, in order. Each finished step is recorded in install-state.json, so a failed
 * install restarts at the step that failed, and a finished step whose files are gone runs again (bug 679). installed.json
 * is written only after the last step.
 */
export async function installVoice(ctx: InstallContext, deps: InstallDeps, platform: string = process.platform): Promise<void> {
	// Improvement 700: the voice servers are MLX (Apple silicon) and run as launchd agents; refused before any download.
	const unsupported = unsupportedFeature("voice", platform);
	if (unsupported !== null) throw new VoiceInstallError("unsupported_platform", say(unsupported));
	const { layout } = ctx;
	const total = INSTALL_STEPS.length;
	const done = readDoneSteps(layout.state);
	for (let i = 0; i < total; i++) {
		const step = INSTALL_STEPS[i]!;
		if (done.includes(step) && stepPresent(layout, step)) continue;
		deps.progress({ state: "running", step, index: i + 1, total, message: say(STEP_MESSAGES[step]) });
		if (step === "uv") await installUv(ctx, deps);
		else if (step === "servers") copyServers(ctx);
		else if (step === "deps") await installDeps(ctx, deps);
		else if (step === "models") await fetchModels(ctx, deps, i + 1);
		else await registerAgents(deps);
		done.push(step);
		writeFileSync(layout.state, `${JSON.stringify({ done })}\n`);
	}
	// Bug 679: on a home moved by an older `zigmini migrate`, installed.json holds that tool's voice plan. It moves to the
	// plan's own name instead of being overwritten. migrate refuses a home that already has data, so no plan can already
	// be under that name; a file found there anyway is never replaced.
	if (existsSync(layout.installed) && readInstalledMarker(layout.installed) === null && !existsSync(layout.migratePlan)) {
		renameSync(layout.installed, layout.migratePlan);
	}
	writeFileSync(layout.installed, `${JSON.stringify({ uv: ctx.lock.version, models: VOICE_MODELS, installedAt: deps.now().toISOString() }, null, 2)}\n`);
	deps.progress({ state: "done", step: null, index: total, total, message: say(INSTALL_DONE) });
}

export type VoiceInstallProgress = Envelope<"voice.install.progress", InstallProgress>;

export function voiceInstallProgress(progress: InstallProgress, now = new Date()): VoiceInstallProgress {
	return { v: PROTOCOL_VERSION, id: `vi${now.getTime().toString(36)}`, ts: now.toISOString(), conv: "*", type: "voice.install.progress", data: progress };
}

export interface InstallStatus {
	readonly installable: true;
	readonly installed: boolean;
	readonly estimateBytes: number;
	readonly progress: InstallProgress;
}

async function readLines(stream: ReadableStream<Uint8Array>, onLine: (line: string) => void, log: string): Promise<void> {
	let rest = "";
	const decoder = new TextDecoder();
	for await (const bytes of stream) {
		const chunk = decoder.decode(bytes, { stream: true });
		appendFileSync(log, chunk);
		const lines = (rest + chunk).split("\n");
		rest = lines.pop()!;
		for (const line of lines) onLine(line);
	}
	if (rest !== "") onLine(rest);
}

/** The real downloads and commands; command output goes to `log` (<home>/logs/voice-install.log). */
export function systemInstallDeps(log: string, rest: Pick<InstallDeps, "progress" | "voiceOn" | "applyAgents">): InstallDeps {
	return {
		...rest,
		download: async (url) => {
			const response = await fetch(url);
			if (!response.ok) throw new VoiceInstallError("download_failed", say(DOWNLOAD_FAILED, { status: response.status, url }));
			return new Uint8Array(await response.arrayBuffer());
		},
		extract: async (archive, dest) => {
			const code = await Bun.spawn(["/usr/bin/tar", "-xzf", archive, "-C", dest], { stdout: "ignore", stderr: "ignore", windowsHide: true }).exited;
			if (code !== 0) throw new VoiceInstallError("uv_archive_invalid", say(UNPACK_FAILED, { code }));
		},
		run: async (args, env, onLine) => {
			mkdirSync(dirname(log), { recursive: true });
			appendFileSync(log, `$ ${args.join(" ")}\n`);
			const child = Bun.spawn([...args], { env: { HOME: process.env.HOME ?? "", ...env }, stdout: "pipe", stderr: "pipe", windowsHide: true });
			await Promise.all([readLines(child.stdout, onLine, log), readLines(child.stderr, () => {}, log)]);
			return await child.exited;
		},
		now: () => new Date(),
	};
}

/** The gateway's single install run: one at a time, with the last progress kept for GET. */
export class VoiceInstaller {
	private last: InstallProgress = { state: "idle", step: null, index: 0, total: INSTALL_STEPS.length, message: "" };
	private running: Promise<void> | null = null;

	constructor(private readonly ctx: InstallContext, private readonly deps: InstallDeps) {}

	installed(): boolean {
		return voiceInstalled(this.ctx.layout);
	}

	status(): InstallStatus {
		return { installable: true, installed: this.installed(), estimateBytes: ESTIMATED_GB * 1024 ** 3, progress: this.last };
	}

	/** Starts an install and returns its promise (it never rejects), or null while one is running. */
	start(): Promise<void> | null {
		if (this.running !== null) return null;
		const report = (progress: InstallProgress) => {
			this.last = progress;
			this.deps.progress(progress);
		};
		this.running = installVoice(this.ctx, { ...this.deps, progress: report })
			.catch((error: unknown) => {
				const code = error instanceof VoiceInstallError ? error.code : "install_failed";
				const message = error instanceof Error ? error.message : String(error);
				report({ state: "failed", step: this.last.step, index: this.last.index, total: INSTALL_STEPS.length, message, error: code });
			})
			.finally(() => {
				this.running = null;
			});
		return this.running;
	}
}
