import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as FormalModule from "../../src/formal-verification.ts";
import type * as GcModule from "../../src/gc.ts";
import type * as TextModule from "../../src/server-text.ts";
import type * as WatchModule from "../../src/work-watch.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { fakeDeps, ROOTS } from "./gc.guards.ts";
import { context, fakeSystem, legacyPlist } from "./cli-launchd.guards.ts";
import { harness, type Modules as VoiceModules } from "./voice-install.guards.ts";

// Mutation guard tests for the settings-panel texts the server makes (improvement 253): formal verification errors,
// voice install steps and errors, cleanup reasons and work watcher notes, each in English and in Korean. The modules
// are parameters so the mutation run executes the guards against a mutated copy of src/. The language is set on the
// text module of that same copy and restored to English in a finally.

export interface Modules extends VoiceModules {
	readonly text: typeof TextModule;
	readonly formal: typeof FormalModule;
	readonly gc: typeof GcModule;
	readonly watch: typeof WatchModule;
}

type Lang = "en" | "ko";
const LANGS: readonly Lang[] = ["en", "ko"];

async function inLang<T>(m: Modules, lang: Lang, run: () => T | Promise<T>): Promise<T> {
	m.text.setServerLanguage(() => lang);
	try {
		return await run();
	} finally {
		m.text.setServerLanguage(() => "en");
	}
}

async function eachLang(m: Modules, run: (lang: Lang, say: <V>(texts: Record<Lang, V>) => V) => void | Promise<void>): Promise<void> {
	for (const lang of LANGS) await inLang(m, lang, () => run(lang, (texts) => texts[lang]));
}

async function inTempDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-settings-text-"));
	try {
		return await run(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

async function thrown(promise: Promise<unknown>): Promise<{ code?: string; message: string }> {
	try {
		await promise;
	} catch (error) {
		return error as { code?: string; message: string };
	}
	throw new Error("expected a rejection");
}

function formalWith(m: Modules, dir: string, deps: FormalModule.FormalDeps): FormalModule.FormalVerification {
	return new m.formal.FormalVerification(join(dir, "formal.json"), join(dir, "tools"), deps);
}

const NO_FETCH = async (): Promise<Response> => { throw new Error("no network in this test"); };
const DEAD_END = { code: 1, stdout: "", stderr: "line1\nboom" };

const T0 = Date.parse("2026-10-04T00:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;

function judgeInput(m: Modules, now: number, options: {
	delivery?: string; kind?: string; payload?: unknown; reports?: readonly { kind: string; summary: string }[];
	live?: (live: WatchModule.Live) => void;
} = {}): WatchModule.JudgeInput {
	const live = m.watch.newLive(T0);
	options.live?.(live);
	const work = { id: "w", status: "running", statusReason: null, createdAt: iso(T0), updatedAt: iso(T0) };
	const command = { seq: 1, kind: options.kind ?? "instruct", delivery: options.delivery ?? "accepted", createdAt: iso(T0), acceptedAt: iso(T0), payload: options.payload ?? {}, error: null };
	const updates = (options.reports ?? []).map((report) => ({ ...report, commandSeq: 1, receivedAt: iso(T0 + 1), details: null }));
	return { work, commands: [command], updates, openDecisions: 0, live, ready: true, now } as unknown as WatchModule.JudgeInput;
}

const stopped = (live: WatchModule.Live) => { live.streaming = false; live.stoppedAt = T0; };

function note(m: Modules, now: number, options: Parameters<typeof judgeInput>[2] = {}, config?: WatchModule.WatchConfig): string | undefined {
	return m.watch.judge(judgeInput(m, now, options), config).note;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "formal-verification-error-and-tool-description-follow-the-language", run: (m) => eachLang(m, (_, say) => inTempDir(async (dir) => {
		const formal = formalWith(m, dir, { brew: () => null, run: async () => DEAD_END, fetch: NO_FETCH });
		formal.install("tla-tlc");
		await formal.idle();
		const state = formal.state();
		strictEqual(state.tools[0]?.error, say({
			en: "Homebrew (brew) was not found. Install Homebrew from https://brew.sh, then press Install again.",
			ko: "Homebrew(brew)를 찾지 못했습니다. https://brew.sh 에서 Homebrew를 설치한 뒤 설치를 다시 누르세요.",
		}));
		strictEqual(state.tools[0]?.description, say({
			en: "Checks every execution order of concurrent designs (such as session replacement). Installs Homebrew openjdk@21 and tla2tools.jar 1.7.4.",
			ko: "동시 실행 설계(세션 교체 등)의 모든 실행 순서를 검사합니다. Homebrew openjdk@21과 tla2tools.jar 1.7.4를 설치합니다.",
		}));
		strictEqual(state.tools[0]?.id, "tla-tlc");
	})) },
	{ name: "a-failed-formal-install-names-the-formula-in-the-language-of-the-failure", run: (m) => eachLang(m, (_, say) => inTempDir(async (dir) => {
		const formal = formalWith(m, dir, { brew: () => "/fake/brew", run: async (_cmd, args) => args[0] === "list" ? { code: 1, stdout: "", stderr: "" } : DEAD_END, fetch: NO_FETCH });
		formal.install("tla-tlc");
		await formal.idle();
		const state = formal.state();
		strictEqual(state.tools[0]?.status, "failed");
		strictEqual(state.tools[0]?.error, say({ en: "brew install failed. (openjdk@21: line1 boom)", ko: "brew install이 실패했습니다. (openjdk@21: line1 boom)" }));
		strictEqual(state.error, null);
	})) },
	{ name: "formal-install-codes-without-detail-and-plain-errors-keep-their-text", run: (m) => eachLang(m, (_, say) => inTempDir(async (dir) => {
		const missingJava = formalWith(m, dir, { brew: () => "/fake/brew", run: async (_cmd, args) => args[0] === "--prefix" ? { code: 1, stdout: "", stderr: "" } : { code: 0, stdout: "x", stderr: "" }, fetch: NO_FETCH });
		missingJava.install("tla-tlc");
		await missingJava.idle();
		strictEqual(missingJava.state().tools[0]?.error, say({ en: "The installed Java was not found. (openjdk@21)", ko: "설치한 Java를 찾지 못했습니다. (openjdk@21)" }));
		await inTempDir(async (other) => {
			const plain = formalWith(m, other, { brew: () => "/fake/brew", run: async () => { throw new Error("spawn failed"); }, fetch: NO_FETCH });
			plain.install("tla-tlc");
			await plain.idle();
			strictEqual(plain.state().tools[0]?.error, "spawn failed");
		});
		await inTempDir(async (third) => {
			const offline = formalWith(m, third, { brew: () => "/fake/brew", run: async () => ({ code: 0, stdout: "/opt/x", stderr: "" }), fetch: async () => new Response("", { status: 503 }) });
			offline.install("tla-tlc");
			await offline.idle();
			strictEqual(offline.state().tools[0]?.error, say({ en: "The installed Java was not found. (openjdk@21)", ko: "설치한 Java를 찾지 못했습니다. (openjdk@21)" }));
		});
	})) },
	{ name: "every-formal-error-code-has-english-and-korean-text", run: (m) => {
		deepStrictEqual(Object.keys(m.formal.FORMAL_ERRORS).sort(),
			["brew_failed", "brew_missing", "download_failed", "hash_mismatch", "java_missing", "size_mismatch"]);
		for (const text of Object.values(m.formal.FORMAL_ERRORS)) {
			ok(text.en !== "" && text.ko !== "" && text.en !== text.ko);
			ok(!/[가-힣]/.test(text.en), text.en);
			ok(/[가-힣]/.test(text.ko), text.ko);
		}
	} },
	{ name: "voice-install-step-labels-progress-and-done-message-follow-the-language", run: (m) => eachLang(m, async (_, say) => {
		const h = harness(m);
		try {
			await m.install.installVoice(h.ctx, h.deps);
			const stt = m.install.VOICE_MODELS.stt;
			const tts = m.install.VOICE_MODELS.tts;
			deepStrictEqual(h.progress.map((entry) => entry.message), say({
				en: ["Downloading uv and checking its integrity", "Copying the voice server files", "Installing Python dependencies", "Downloading the voice models",
					`Downloading model: ${stt}`, `Downloaded model: ${stt}`, `Downloading model: ${tts}`, `Downloaded model: ${tts}`, "Registering the voice servers", "Voice install finished"],
				ko: ["uv 내려받기와 무결성 확인", "음성 서버 파일 복사", "Python 의존성 설치", "음성 모델 내려받기",
					`모델 받는 중: ${stt}`, `모델 받음: ${stt}`, `모델 받는 중: ${tts}`, `모델 받음: ${tts}`, "음성 서버 등록", "음성 설치 완료"],
			}));
			deepStrictEqual(h.progress.map((entry) => entry.state), ["running", "running", "running", "running", "running", "running", "running", "running", "running", "done"]);
		} finally {
			h.cleanup();
		}
	}) },
	{ name: "model-lines-give-text-only-for-a-named-model-and-a-known-state", run: (m) => eachLang(m, (_, say) => {
		const line = (value: unknown) => m.install.modelLine(typeof value === "string" ? value : JSON.stringify(value));
		strictEqual(line({ model: "a/b", state: "start" }), say({ en: "Downloading model: a/b", ko: "모델 받는 중: a/b" }));
		strictEqual(line({ model: "a/b", state: "done" }), say({ en: "Downloaded model: a/b", ko: "모델 받음: a/b" }));
		strictEqual(line({ model: "a/b", state: "other" }), null);
		strictEqual(line({ model: 5, state: "start" }), null);
		strictEqual(line("not json"), null);
	}) },
	{ name: "voice-install-failures-carry-english-or-korean-messages-and-stable-codes", run: (m) => eachLang(m, async (_, say) => {
		const wrong = harness(m, { sha: "0".repeat(64) });
		try {
			const error = await thrown(m.install.installVoice(wrong.ctx, wrong.deps));
			strictEqual(error.code, "uv_sha256_mismatch");
			strictEqual(error.message, say({
				en: "The sha256 of the uv 0.0.1 download differs from the pinned value. The install was stopped",
				ko: "uv 0.0.1 내려받기의 sha256이 고정 값과 다릅니다. 설치를 중단했습니다",
			}));
		} finally {
			wrong.cleanup();
		}
		const noUv = harness(m, { withUv: false });
		try {
			const error = await thrown(m.install.installVoice(noUv.ctx, noUv.deps));
			strictEqual(error.code, "uv_archive_invalid");
			strictEqual(error.message, say({ en: "The uv executable is missing from the uv archive", ko: "uv 압축 파일 안에 uv 실행 파일이 없습니다" }));
		} finally {
			noUv.cleanup();
		}
		const deps = harness(m, { codes: { sync: [0, 1] } });
		try {
			const error = await thrown(m.install.installVoice(deps.ctx, deps.deps));
			strictEqual(error.code, "deps_failed");
			strictEqual(error.message, say({
				en: "Installing the Python dependencies of the TTS server failed (exit code 1)",
				ko: "TTS 서버의 Python 의존성 설치가 실패했습니다 (종료 코드 1)",
			}));
		} finally {
			deps.cleanup();
		}
		const models = harness(m, { codes: { models: [3] } });
		try {
			const error = await thrown(m.install.installVoice(models.ctx, models.deps));
			strictEqual(error.code, "models_failed");
			strictEqual(error.message, say({ en: "Downloading the voice models failed (exit code 3)", ko: "음성 모델 내려받기가 실패했습니다 (종료 코드 3)" }));
		} finally {
			models.cleanup();
		}
		const launchd = harness(m, { agentErrors: ["a failed"] });
		try {
			const error = await thrown(m.install.installVoice(launchd.ctx, launchd.deps));
			deepStrictEqual([error.code, error.message], ["launchd_failed", "a failed"]);
		} finally {
			launchd.cleanup();
		}
	}) },
	{ name: "a-uv-lock-of-the-wrong-shape-fails-with-text-in-the-language", run: (m) => eachLang(m, (_, say) => {
		const expected = say({ en: "host/voice/uv.lock.json has an invalid format", ko: "host/voice/uv.lock.json 형식이 맞지 않습니다" });
		for (const text of ["{}", JSON.stringify({ version: "1", asset: "a", url: "https://example.invalid/x", sha256: "a".repeat(64) })]) {
			try {
				m.install.parseUvLock(text);
			} catch (error) {
				deepStrictEqual([(error as { code?: string }).code, (error as Error).message], ["uv_lock_invalid", expected]);
				continue;
			}
			throw new Error(`expected a throw for ${text}`);
		}
	}) },
	{ name: "the-real-uv-unpack-and-download-failures-carry-text-in-the-language", run: (m) => eachLang(m, (_, say) => inTempDir(async (dir) => {
		const deps = m.install.systemInstallDeps(join(dir, "log"), { progress: () => {}, voiceOn: () => false, applyAgents: async () => [] });
		const unpack = await thrown(deps.extract(join(dir, "missing.tar.gz"), dir));
		strictEqual(unpack.code, "uv_archive_invalid");
		ok(new RegExp(say({ en: "^Could not unpack the uv archive \\(exit code \\d+\\)$", ko: "^uv 압축 파일을 풀지 못했습니다 \\(종료 코드 \\d+\\)$" })).test(unpack.message), unpack.message);
		const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("gone", { status: 404 }) });
		try {
			const url = `http://127.0.0.1:${server.port}/uv.tar.gz`;
			const download = await thrown(deps.download(url));
			strictEqual(download.code, "download_failed");
			strictEqual(download.message, say({ en: `Download failed: HTTP 404 ${url}`, ko: `내려받기 실패: HTTP 404 ${url}` }));
		} finally {
			await server.stop(true);
		}
	})) },
	{ name: "voice-agent-errors-follow-the-language", run: (m) => eachLang(m, async (_, say) => {
		const ctx = context();
		const layout = m.install.voiceLayout(ctx.paths.voice);
		const sttPlist = m.launchd.plistPath(ctx.userHome, "com.zigmini.qa-9.stt");
		const foreign = fakeSystem({ files: { [sttPlist]: legacyPlist("/repo", "com.zigmini.qa-9.stt") }, loaded: { "com.zigmini.qa-9.stt": 44 } });
		deepStrictEqual(await m.agents.applyVoiceAgents(foreign.deps, ctx, layout, false), [
			say({ en: `com.zigmini.qa-9.stt: this is not a plist of this package, so it is left untouched: ${sttPlist}`, ko: `com.zigmini.qa-9.stt: 이 패키지의 plist가 아니라 건드리지 않습니다: ${sttPlist}` }),
		]);
		const broken = fakeSystem({ bootstrapFailures: 100 });
		deepStrictEqual(await m.agents.applyVoiceAgents(broken.deps, ctx, layout, true), say({
			en: ["com.zigmini.qa-9.stt could not be registered: Bootstrap failed: 5: Input/output error", "com.zigmini.qa-9.tts could not be registered: Bootstrap failed: 5: Input/output error"],
			ko: ["com.zigmini.qa-9.stt 등록 실패: Bootstrap failed: 5: Input/output error", "com.zigmini.qa-9.tts 등록 실패: Bootstrap failed: 5: Input/output error"],
		}));
		const stuck = fakeSystem({ files: { [sttPlist]: m.launchd.plistXml(m.agents.voiceAgentSpec(ctx, layout, "stt")) } });
		stuck.loaded.set("com.zigmini.qa-9.stt", 9);
		const real = stuck.deps.launchctl;
		const refusing = { ...stuck.deps, launchctl: (args: readonly string[]) => args[0] === "bootout" ? { code: 37, stdout: "", stderr: "busy " } : real(args) };
		deepStrictEqual(await m.agents.applyVoiceAgents(refusing, ctx, layout, false), say({
			en: ["com.zigmini.qa-9.stt could not be stopped: busy"], ko: ["com.zigmini.qa-9.stt 중지 실패: busy"],
		}));
	}) },
	{ name: "cleanup-reasons-follow-the-language-and-keep-the-rule-numbers", run: (m) => eachLang(m, async (_, say) => {
		const DAY = 86_400_000;
		const NOW = 1_800_000_000_000;
		const entry = (name: string, type: "file" | "dir" | "link", ageMs: number) => ({ name, type, mtimeMs: NOW - ageMs });
		const backups = Array.from({ length: 11 }, (_, i) => entry(`b-${String(i).padStart(2, "0")}.sqlite`, "file", 31 * DAY + i * 60_000));
		const deps = {
			...fakeDeps({
				dirs: {
					[ROOTS.backups]: backups,
					[ROOTS.omo]: [entry("current", "link", 0), entry("5.1.30-zgw", "dir", DAY), entry("5.1.19-zgw", "dir", 3 * DAY), entry("5.0.1", "dir", 30 * DAY)],
					[ROOTS.update]: [entry("request-1.json", "file", 8 * DAY)],
					[ROOTS.tmp]: [entry("zgw-old", "dir", 8 * DAY)],
					[`${ROOTS.agents}/.trash`]: [entry("old-folder", "dir", 31 * DAY)],
				},
				links: { [`${ROOTS.omo}/current`]: "5.1.30-zgw" },
				units: [{ version: "5.1.1", verdict: "stop", pids: [4242], ageMs: 5, rssKb: 1 }],
			}),
			now: () => NOW,
		};
		const found = await m.gc.findCandidates(ROOTS, deps);
		const reasons = Object.fromEntries(found.map((candidate) => [candidate.kind, candidate.reason]));
		deepStrictEqual(reasons, {
			"db-backup": say({ en: "Outside the newest 10 and older than 30 days", ko: "최근 10개 밖이고 30일 지남" }),
			"agent-trash": say({ en: "Archived agent folder older than 30 days", ko: "30일 지난 에이전트 보관 폴더" }),
			"omo-version": say({ en: "Not the current (5.1.30-zgw) or previous version, and no process is running from it", ko: "현재(5.1.30-zgw)·직전 버전이 아니고 실행 중인 프로세스 없음" }),
			"update-file": say({ en: "Update log or request file older than 7 days", ko: "7일 지난 업데이트 로그·요청 파일" }),
			"temp-dir": say({ en: "Older than 7 days and no process uses it", ko: "7일 지났고 쓰는 프로세스 없음" }),
			"rpc-daemon": say({ en: "RPC host daemon of an earlier version, no parent, no connected client", ko: "이전 버전 RPC 호스트 데몬, 부모 없음, 연결된 클라이언트 없음" }),
		});
		strictEqual(found.length, 6);
	}) },
	{ name: "the-daemon-reason-is-given-only-for-a-stop-verdict-with-a-process", run: (m) => eachLang(m, async (_, say) => {
		const unit = (verdict: string, pids: number[]) => ({ version: "5.1.1", verdict, pids, ageMs: 5, rssKb: 2 });
		const list = async (units: readonly ReturnType<typeof unit>[] | null) => m.gc.daemonCandidates(fakeDeps({ units }));
		const found = await list([unit("stop", [10, 11]), unit("keep", [12]), unit("stop", [])]);
		deepStrictEqual(found.map((candidate) => [candidate.id, candidate.target, candidate.bytes, candidate.reason]), [
			["rpc-daemon:5.1.1:10", "5.1.1 pid 10,11", 2048, say({ en: "RPC host daemon of an earlier version, no parent, no connected client", ko: "이전 버전 RPC 호스트 데몬, 부모 없음, 연결된 클라이언트 없음" })],
		]);
		deepStrictEqual(await list(null), []);
	}) },
	{ name: "work-watcher-notes-follow-the-language-and-keep-state-and-reason", run: (m) => eachLang(m, (_, say) => {
		const children = m.watch.judge(judgeInput(m, T0 + 1000, { live: (live) => { stopped(live); live.children = { active: 2, models: [], at: T0 }; } }));
		deepStrictEqual([children.state, children.waitingFor, children.reason, children.note], ["waiting", "children", "children_running", say({ en: "Running child tasks: 2", ko: "하위 작업 2개 실행 중" })]);
		const quiet = (live: WatchModule.Live) => { live.streaming = true; live.runObserved = true; };
		const inTool = m.watch.judge(judgeInput(m, T0 + 61 * MIN, { live: (live) => { quiet(live); live.openTools.set("t", { name: "bash", at: T0 }); } }));
		deepStrictEqual([inTool.state, inTool.reason, inTool.note], ["unresponsive", "no_activity", say({ en: "Using a tool (bash), but no record for 61 min", ko: "도구(bash)를 쓰는 중인데 61분째 기록이 없습니다" })]);
		const toolBroken = m.watch.judge(judgeInput(m, T0 + 81 * MIN, { live: (live) => { quiet(live); live.openTools.set("t", { name: "bash", at: T0 }); } }));
		deepStrictEqual([toolBroken.state, toolBroken.note], ["broken", say({ en: "No activity for over 80 min while a tool (bash) was running", ko: "도구 실행(bash) 중 80분 넘게 활동이 없습니다" })]);
		strictEqual(note(m, T0 + 11 * MIN, { live: quiet }), say({ en: "Running, but no record for 11 min", ko: "실행 중인데 11분째 기록이 없습니다" }));
		strictEqual(note(m, T0 + 31 * MIN, { live: quiet }), say({ en: "No activity for over 30 min", ko: "30분 넘게 활동이 없습니다" }));
		strictEqual(note(m, T0 + 31_000, { live: quiet }, { ...m.watch.DEFAULT_WATCH, unresponsiveMs: 30_000 }), say({ en: "Running, but no record for 31 sec", ko: "실행 중인데 31초째 기록이 없습니다" }));
		strictEqual(m.watch.judge(judgeInput(m, T0 + 5 * MIN, { live: quiet })).note, undefined);
	}) },
	{ name: "work-watcher-error-and-stop-notes-follow-the-language", run: (m) => eachLang(m, (_, say) => {
		const failed = (kind: "model_error" | "retry_exhausted") => m.watch.judge(judgeInput(m, T0 + 2, { live: (live) => { stopped(live); live.lastError = { kind, message: "boom", at: T0 + 1 }; } }));
		deepStrictEqual([failed("model_error").state, failed("model_error").reason, failed("model_error").note], ["broken", "model_error", say({ en: "Model error: boom", ko: "모델 오류: boom" })]);
		const compaction = (count: number) => m.watch.judge(judgeInput(m, T0 + 2, { live: (live) => { stopped(live); live.compactionFailures = { count, kind: "quota", at: T0 + 1 }; } }));
		deepStrictEqual([compaction(2).state, compaction(2).note], ["broken", say({ en: "Context compaction failed: quota (2 in a row)", ko: "컨텍스트 압축 실패: quota (연속 2번)" })]);
		const rejected = m.watch.judge(judgeInput(m, T0 + 2, { delivery: "rejected", live: (live) => { stopped(live); live.compactionFailures = { count: 1, kind: "refused", at: T0 + 1 }; } }));
		deepStrictEqual([rejected.state, rejected.note], ["broken", say({ en: "Context compaction failed: refused (the command did not start)", ko: "컨텍스트 압축 실패: refused (명령이 시작되지 않음)" })]);
		deepStrictEqual([compaction(1).state, compaction(1).note], ["unknown", say({ en: "Context compaction failed (quota, failures: 1); the work goes on with its previous context", ko: "컨텍스트 압축 실패(quota, 1번): 이전 맥락으로 계속합니다" })]);
		strictEqual(failed("retry_exhausted").note, say({ en: "Retry failed: boom", ko: "재시도 실패: boom" }));
		const cancelled = m.watch.judge(judgeInput(m, T0 + MIN + 1, { kind: "cancel", live: (live) => { stopped(live); live.children = { active: 0, models: [], at: T0 }; live.lifecycle = { quiet: true, at: T0 }; } }));
		deepStrictEqual([cancelled.state, cancelled.reason, cancelled.note], ["cancelled", "cancel_stopped", say({ en: "The run stopped after the cancel command", ko: "취소 명령 뒤 실행이 멈췄습니다" })]);
		strictEqual(note(m, T0 + 1, { delivery: "unknown", live: stopped }), say({ en: "Confirming that the command was received", ko: "명령 수신을 확인하는 중입니다" }));
		strictEqual(note(m, T0 + 11 * MIN, { delivery: "unknown", live: stopped }), say({ en: "The command was not confirmed as received", ko: "명령 수신을 확인하지 못했습니다" }));
		strictEqual(note(m, T0 + 2, { reports: [{ kind: "progress", summary: "done  the\nthing" }], live: stopped }), say({ en: "Report: done the thing", ko: "보고: done the thing" }));
	}) },
	{ name: "work-watcher-status-request-notes-follow-the-language", run: (m) => eachLang(m, (_, say) => {
		const asked = { payload: { watcher: "status_request" }, live: stopped };
		strictEqual(note(m, T0 + 1, asked), say({ en: "Stopped without a report, so a status report was requested", ko: "보고 없이 멈춰 상태 보고를 요청했습니다" }));
		strictEqual(note(m, T0 + 11 * MIN, asked), say({ en: "The status report request got no response", ko: "상태 보고 요청에 응답이 없습니다" }));
		const silent = m.watch.judge(judgeInput(m, T0 + 11 * MIN, { live: stopped }));
		deepStrictEqual([silent.state, silent.reason, silent.action, silent.note], ["unknown", "stopped_without_report", "request_status", say({ en: "Stopped without a report", ko: "보고 없이 멈췄습니다" })]);
	}) },
	{ name: "the-status-request-sent-to-the-work-engine-stays-the-same-in-every-language", run: (m) => eachLang(m, () => {
		ok(m.watch.STATUS_REQUEST_INSTRUCTIONS.startsWith("Gateway work watcher: this work stopped without a zgw_work_report"));
		ok(m.watch.STATUS_REQUEST_INSTRUCTIONS.endsWith("(게이트웨이 작업 감시자: 지난 지시 뒤 보고 없이 멈췄습니다. 현재 상태(완료·실패·진행 중·차단)를 zgw_work_report로 보고하세요.)"));
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/formal-verification.ts", anchor: "function errorText(" },
	{ file: "src/formal-verification.ts", anchor: "function message(error: unknown)" },
	{ file: "src/voice/install.ts", anchor: "export function modelLine" },
	{ file: "src/voice/install.ts", anchor: "async function installDeps" },
	{ file: "src/voice/install.ts", anchor: "async function fetchModels" },
	{ file: "src/voice/agents.ts", anchor: "=== \"foreign\") {", lines: 4 },
	{ file: "src/voice/agents.ts", anchor: "if (out.code !== 0) errors.push", lines: 1 },
	{ file: "src/voice/agents.ts", anchor: "if (booted.code !== 0) errors.push", lines: 1 },
	{ file: "src/housekeeping/collectors/rpc-daemon.ts", anchor: "export async function daemonCandidates" },
	{ file: "src/work-watch.ts", anchor: "function duration(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	install: await import(join(src, "voice/install.ts")),
	agents: await import(join(src, "voice/agents.ts")),
	launchd: await import(join(src, "cli/launchd.ts")),
	setting: await import(join(src, "voice-setting.ts")),
	api: await import(join(src, "voice-api.ts")),
	doctor: await import(join(src, "cli/doctor.ts")),
	text: await import(join(src, "server-text.ts")),
	formal: await import(join(src, "formal-verification.ts")),
	gc: await import(join(src, "gc.ts")),
	watch: await import(join(src, "work-watch.ts")),
}) as Modules;
