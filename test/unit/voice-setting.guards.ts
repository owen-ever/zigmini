import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as PlatformModule from "../../src/runtime/platform.ts";
import type * as ServerTextModule from "../../src/server-text.ts";
import type * as VoiceApiModule from "../../src/voice-api.ts";
import type * as VoiceSettingModule from "../../src/voice-setting.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 71 (the voice setting). They take the modules as a parameter so the mutation
// run can execute them against a mutated copy of src/. node:assert is used so a killed mutant does not fail the test.
// No server is started: every request is a Request object handed to the route functions, and every file is in a temp dir.

export interface Modules {
	readonly setting: typeof VoiceSettingModule;
	readonly api: typeof VoiceApiModule;
	readonly text: typeof ServerTextModule;
	readonly platform: typeof PlatformModule;
}

const BASE = "http://127.0.0.1:39999";
const DISABLED = '{"error":"voice_disabled"}';

async function inTempDir(run: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-voice-setting-"));
	try {
		await run(dir);
	} finally {
		chmodSync(dir, 0o700);
		rmSync(dir, { recursive: true, force: true });
	}
}

export async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
	const deadline = performance.now() + timeoutMs;
	while (!condition()) {
		if (performance.now() > deadline) throw new Error("wait_timeout");
		await Bun.sleep(2);
	}
}

export function fakeDeps(m: Modules, file: string, fail = false) {
	const calls = { stt: [] as unknown[], tts: [] as string[], summarize: [] as string[], voice: [] as unknown[] };
	const deps = {
		stt: { name: "fake-stt", transcribe: async (audio: Blob, options: unknown) => {
			calls.stt.push(options);
			if (fail) throw new Error("stt_down");
			return `heard ${audio.size}`;
		} },
		tts: { name: "fake-tts", synthesize: async (text: string) => {
			calls.tts.push(text);
			if (fail) throw new Error("tts_down");
			return { contentType: "audio/wav", body: new Uint8Array([1, 2, 3]).buffer };
		} },
		summarizer: { summarize: async (text: string) => {
			calls.summarize.push(text);
			if (fail) throw new Error("summary_down");
			return "요약";
		} },
		sendVoice: async (conv: string, audio: Blob, filename: string) => {
			calls.voice.push({ conv, filename, size: audio.size });
			if (fail) throw new Error("voice_down");
			return "보낸 말";
		},
		sttLanguage: "ko",
		setting: new m.setting.VoiceSetting(file),
	};
	return { calls, deps, total: () => calls.stt.length + calls.tts.length + calls.summarize.length + calls.voice.length };
}

function audioForm(name: string, prompt?: string): FormData {
	const form = new FormData();
	form.append("audio", new File([new Uint8Array([9, 9, 9, 9])], name, { type: "audio/wav" }));
	if (prompt !== undefined) form.append("prompt", prompt);
	return form;
}

/** Fresh requests for the four gated routes (a request body can be read only once). */
export function voiceRequests(): Record<string, () => Request> {
	return {
		"/api/tts/summary": () => new Request(`${BASE}/api/tts/summary`, { method: "POST", body: JSON.stringify({ text: " 긴 답변 " }) }),
		"/api/tts": () => new Request(`${BASE}/api/tts`, { method: "POST", body: JSON.stringify({ text: "안녕하세요" }) }),
		"/api/transcribe": () => new Request(`${BASE}/api/transcribe`, { method: "POST", body: audioForm("a.wav", "힌트") }),
		"/api/voice": () => new Request(`${BASE}/api/voice?conv=c1`, { method: "POST", body: audioForm("v.webm") }),
	};
}

async function route(m: Modules, deps: ReturnType<typeof fakeDeps>["deps"], req: Request): Promise<Response | null> {
	return m.api.routeVoiceApi(req, new URL(req.url), deps);
}

async function expectDisabled(response: Response | null, label: string): Promise<void> {
	ok(response, label);
	strictEqual(response.status, 503, label);
	strictEqual(await response.text(), DISABLED, label);
}

async function expectEnabledShapes(m: Modules, file: string): Promise<void> {
	const { calls, deps } = fakeDeps(m, file);
	const requests = voiceRequests();
	const summary = (await route(m, deps, requests["/api/tts/summary"]!()))!;
	strictEqual(summary.status, 200);
	deepStrictEqual(await summary.json(), { summary: "요약" });
	deepStrictEqual(calls.summarize, ["긴 답변"]);
	const tts = (await route(m, deps, requests["/api/tts"]!()))!;
	strictEqual(tts.status, 200);
	strictEqual(tts.headers.get("content-type"), "audio/wav");
	deepStrictEqual([...new Uint8Array(await tts.arrayBuffer())], [1, 2, 3]);
	deepStrictEqual(calls.tts, ["안녕하세요"]);
	const transcribe = (await route(m, deps, requests["/api/transcribe"]!()))!;
	strictEqual(transcribe.status, 200);
	deepStrictEqual(await transcribe.json(), { text: "heard 4" });
	deepStrictEqual(calls.stt, [{ language: "ko", filename: "a.wav", prompt: "힌트" }]);
	const voice = (await route(m, deps, requests["/api/voice"]!()))!;
	strictEqual(voice.status, 200);
	deepStrictEqual(await voice.json(), { text: "보낸 말" });
	deepStrictEqual(calls.voice, [{ conv: "c1", filename: "v.webm", size: 4 }]);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "missing-garbage-or-unreadable-file-means-on", run: (m) => inTempDir((dir) => {
		const file = join(dir, "voice-setting");
		strictEqual(m.setting.readVoiceSetting(file), true, "missing");
		for (const [content, enabled] of [["off\n", false], ["off", false], ["  off \n", false], ["on\n", true], ["", true],
			["garbage", true], ["OFF", true], ["off\noff\n", true], ["0", true], ["false", true]] as const) {
			writeFileSync(file, content);
			strictEqual(m.setting.readVoiceSetting(file), enabled, JSON.stringify(content));
		}
		const folder = join(dir, "is-a-folder");
		mkdirSync(folder);
		strictEqual(m.setting.readVoiceSetting(folder), true, "unreadable (a folder)");
		strictEqual(m.setting.VOICE_POLL_MS, 2000);
	}) },
	{ name: "write-is-atomic-and-round-trips", run: (m) => inTempDir((dir) => {
		const file = join(dir, "nested", "data", "voice-setting");
		m.setting.writeVoiceSetting(file, false);
		strictEqual(readFileSync(file, "utf8"), "off\n");
		m.setting.writeVoiceSetting(file, true);
		strictEqual(readFileSync(file, "utf8"), "on\n");
		deepStrictEqual(readdirSync(join(dir, "nested", "data")), ["voice-setting"], "no temp file is left");
		const setting = new m.setting.VoiceSetting(file);
		strictEqual(setting.set(false), false);
		strictEqual(setting.enabled(), false);
		strictEqual(readFileSync(file, "utf8"), "off\n");
		chmodSync(join(dir, "nested", "data"), 0o500);
		let code: unknown = null;
		try {
			m.setting.writeVoiceSetting(file, true);
		} catch (error) {
			code = (error as NodeJS.ErrnoException).code;
		}
		strictEqual(code, "EACCES", "a failed write reports its own error");
		chmodSync(join(dir, "nested", "data"), 0o700);
		strictEqual(readFileSync(file, "utf8"), "off\n", "a failed write keeps the old value");
	}) },
	{ name: "gate-answers-503-only-for-the-four-posts-while-off", run: (m) => inTempDir(async (dir) => {
		const file = join(dir, "voice-setting");
		const setting = new m.setting.VoiceSetting(file);
		const gate = (method: string, path: string) => m.api.voiceGate(new Request(`${BASE}${path}`, { method }), new URL(`${BASE}${path}`), setting);
		for (const path of ["/api/tts/summary", "/api/tts", "/api/transcribe", "/api/voice"]) {
			strictEqual(gate("POST", path), null, `on ${path}`);
		}
		writeFileSync(file, "off\n");
		for (const path of ["/api/tts/summary", "/api/tts", "/api/transcribe", "/api/voice"]) {
			await expectDisabled(gate("POST", path), `off ${path}`);
			strictEqual(gate("GET", path), null, `GET ${path}`);
		}
		strictEqual(gate("POST", "/api/tts/chunks"), null, "chunks are not gated");
		strictEqual(gate("POST", "/api/memo"), null);
		strictEqual(gate("GET", "/api/settings/voice"), null);
	}) },
	{ name: "voice-off-calls-no-adapter-on-any-route", run: (m) => inTempDir(async (dir) => {
		const file = join(dir, "voice-setting");
		writeFileSync(file, "off\n");
		const { deps, total } = fakeDeps(m, file);
		for (const [path, request] of Object.entries(voiceRequests())) await expectDisabled(await route(m, deps, request()), path);
		strictEqual(total(), 0, "STT, TTS, summarizer and sendVoice are never called");
	}) },
	{ name: "voice-on-keeps-every-response-shape", run: (m) => inTempDir(async (dir) => {
		await expectEnabledShapes(m, join(dir, "missing"));
		const file = join(dir, "voice-setting");
		writeFileSync(file, "on\n");
		await expectEnabledShapes(m, file);
	}) },
	{ name: "voice-on-keeps-errors-defaults-and-non-voice-paths", run: (m) => inTempDir(async (dir) => {
		const { calls, deps, total } = fakeDeps(m, join(dir, "missing"), true);
		for (const [path, request] of Object.entries(voiceRequests())) {
			const response = (await route(m, deps, request()))!;
			strictEqual(response.status, 502, path);
			ok(/_down$/.test((await response.json() as { error: string }).error), path);
		}
		strictEqual(total(), 4);
		const post = (path: string, body: BodyInit) => route(m, deps, new Request(`${BASE}${path}`, { method: "POST", body }));
		for (const path of ["/api/tts/summary", "/api/tts"]) {
			for (const body of [JSON.stringify({ text: "  " }), JSON.stringify({ text: 7 }), "not json"]) {
				const response = (await post(path, body))!;
				strictEqual(response.status, 400, `${path} ${body}`);
				deepStrictEqual(await response.json(), { error: "text_missing" });
			}
		}
		const noAudio = new FormData();
		noAudio.append("audio", "text, not a file");
		for (const path of ["/api/transcribe", "/api/voice"]) {
			const response = (await post(path, noAudio))!;
			strictEqual(response.status, 400, path);
			deepStrictEqual(await response.json(), { error: "audio_missing" });
		}
		strictEqual(total(), 4, "bad bodies call nothing");
		const ok2 = fakeDeps(m, join(dir, "missing"));
		const blob = new FormData();
		blob.append("audio", new Blob([new Uint8Array([1])]));
		await route(m, ok2.deps, new Request(`${BASE}/api/voice`, { method: "POST", body: blob }));
		await route(m, ok2.deps, new Request(`${BASE}/api/transcribe`, { method: "POST", body: blob }));
		deepStrictEqual(ok2.calls.voice, [{ conv: "main", filename: "voice.webm", size: 1 }]);
		deepStrictEqual(ok2.calls.stt, [{ language: "ko", filename: "voice.wav", prompt: undefined }]);
		strictEqual(calls.voice.length, 1, "only the failing voice request reached sendVoice");
		strictEqual(await route(m, ok2.deps, new Request(`${BASE}/api/tts/chunks`, { method: "POST", body: JSON.stringify({ text: "a" }) })), null);
		strictEqual(await route(m, ok2.deps, new Request(`${BASE}/api/memo`, { method: "GET" })), null);
		strictEqual(await route(m, ok2.deps, new Request(`${BASE}/api/tts`, { method: "GET" })), null);
	}) },
	{ name: "flipping-the-file-between-requests-needs-no-rebuild", run: (m) => inTempDir(async (dir) => {
		const file = join(dir, "voice-setting");
		const { deps, total } = fakeDeps(m, file);
		const tts = voiceRequests()["/api/tts"]!;
		strictEqual((await route(m, deps, tts()))!.status, 200);
		writeFileSync(file, "off\n");
		await expectDisabled(await route(m, deps, tts()), "after off");
		writeFileSync(file, "on\n");
		strictEqual((await route(m, deps, tts()))!.status, 200);
		strictEqual(total(), 2);
	}) },
	{ name: "settings-endpoint-reads-writes-and-announces-once", run: (m) => inTempDir(async (dir) => {
		const file = join(dir, "voice-setting");
		const setting = new m.setting.VoiceSetting(file);
		const events: unknown[] = [];
		const call = (method: string, trusted: boolean, body?: string) =>
			m.api.handleVoiceSetting(new Request(`${BASE}/api/settings/voice`, { method, body }), trusted, setting, (e) => events.push(e));
		for (const trusted of [true, false]) deepStrictEqual(await (await call("GET", trusted))!.json(), { enabled: true });
		writeFileSync(file, "off\n");
		for (const trusted of [true, false]) deepStrictEqual(await (await call("GET", trusted))!.json(), { enabled: false });
		rmSync(file);
		const lan = (await call("PUT", false, JSON.stringify({ enabled: false })))!;
		strictEqual(lan.status, 403);
		deepStrictEqual(await lan.json(), { error: "forbidden" });
		for (const body of ["{}", JSON.stringify({ enabled: "off" }), JSON.stringify({ enabled: 0 }), "null", "not json"]) {
			const bad = (await call("PUT", true, body))!;
			strictEqual(bad.status, 400, body);
			deepStrictEqual(await bad.json(), { error: "enabled_required" });
		}
		strictEqual(existsSync(file), false, "refused PUTs write nothing");
		deepStrictEqual(events, [], "refused PUTs announce nothing");
		const put = (await call("PUT", true, JSON.stringify({ enabled: false })))!;
		strictEqual(put.status, 200);
		deepStrictEqual(await put.json(), { enabled: false });
		strictEqual(readFileSync(file, "utf8"), "off\n");
		strictEqual(events.length, 1);
		const event = events[0] as unknown as { v: number; conv: string; type: string; data: unknown; id: string; ts: string };
		deepStrictEqual([event.v, event.conv, event.type, event.data], [1, "*", "voice.updated", { enabled: false }]);
		const polled: boolean[] = [];
		setting.poll((enabled) => polled.push(enabled));
		deepStrictEqual(polled, [], "the poller does not repeat a PUT");
		deepStrictEqual(await (await call("PUT", true, JSON.stringify({ enabled: true })))!.json(), { enabled: true });
		deepStrictEqual((events[1] as unknown as { data: unknown }).data, { enabled: true });
		strictEqual(await call("POST", true, "{}"), null);
		strictEqual(await call("DELETE", true), null);
		deepStrictEqual(m.api.voiceUpdated(false, new Date(1_000_000)),
			{ v: 1, id: "slfls", ts: "1970-01-01T00:16:40.000Z", conv: "*", type: "voice.updated", data: { enabled: false } });
	}) },
	{ name: "turning-voice-on-without-installed-voice-is-refused-with-409", run: (m) => inTempDir(async (dir) => {
		const file = join(dir, "voice-setting");
		writeFileSync(file, "off\n");
		const setting = Object.assign(new m.setting.VoiceSetting(file), { installed: () => false });
		const events: unknown[] = [];
		const publish = (e: unknown) => void events.push(e);
		const put = (enabled: boolean) =>
			m.api.handleVoiceSetting(new Request(`${BASE}/api/settings/voice`, { method: "PUT", body: JSON.stringify({ enabled }) }), true, setting, publish);
		const refused = (await put(true))!;
		strictEqual(refused.status, 409);
		deepStrictEqual(await refused.json(), { error: "voice_not_installed" });
		strictEqual(readFileSync(file, "utf8"), "off\n", "the refused PUT leaves the setting unchanged");
		strictEqual(setting.enabled(), false);
		deepStrictEqual(events, [], "the refused PUT announces nothing");
		const off = (await put(false))!;
		strictEqual(off.status, 200, "turning voice off is never refused");
		deepStrictEqual(await off.json(), { enabled: false });
		const installed = Object.assign(new m.setting.VoiceSetting(file), { installed: () => true });
		const on = (await m.api.handleVoiceSetting(new Request(`${BASE}/api/settings/voice`, { method: "PUT", body: JSON.stringify({ enabled: true }) }), true, installed, publish))!;
		strictEqual(on.status, 200, "installed voice can be turned on");
		strictEqual(readFileSync(file, "utf8"), "on\n");
	}) },
	// Improvement 700: the web page blocks its voice button by the `unsupported` field alone, so it is there only where voice cannot run.
	{ name: "the-get-answer-names-voice-as-unsupported-only-where-it-cannot-run-and-is-otherwise-as-before", run: (m) => inTempDir(async (dir) => {
		const file = join(dir, "voice-setting");
		const sentence = m.platform.unsupportedFeature("voice", "win32");
		ok(sentence !== null && sentence.en !== "" && sentence.ko !== "" && sentence.en !== sentence.ko, "the Windows list has a voice sentence in both languages");
		// main.ts gives the setting of a platform without voice an installed check that always says no.
		const setting = (platform: string) => new m.setting.VoiceSetting(file, m.platform.unsupportedFeature("voice", platform) === null ? null : () => false);
		const get = async (trusted: boolean, platform: string) =>
			await (await m.api.handleVoiceSetting(new Request(`${BASE}/api/settings/voice`), trusted, setting(platform), () => {}, platform))!.text();
		for (const content of ["on\n", "off\n"]) {
			writeFileSync(file, content);
			for (const trusted of [true, false]) {
				strictEqual(await get(trusted, "win32"), JSON.stringify({ enabled: false, unsupported: { en: sentence.en, ko: sentence.ko } }), `win32 ${content}`);
				// Byte for byte the answer from before the field existed.
				strictEqual(await get(trusted, "darwin"), `{"enabled":${content === "on\n"}}`, `darwin ${content}`);
				strictEqual(await get(trusted, "linux"), `{"enabled":${content === "on\n"}}`, `linux ${content}`);
			}
		}
		// Without the parameter the platform is this computer's.
		const here = m.platform.unsupportedFeature("voice");
		const plain = await (await m.api.handleVoiceSetting(new Request(`${BASE}/api/settings/voice`), true, new m.setting.VoiceSetting(file), () => {}))!.text();
		strictEqual(plain, JSON.stringify(here === null ? { enabled: false } : { enabled: false, unsupported: here }));
	}) },
	{ name: "turning-voice-on-where-it-cannot-run-is-refused-with-the-sentence-before-the-installed-check", run: (m) => inTempDir(async (dir) => {
		const file = join(dir, "voice-setting");
		writeFileSync(file, "off\n");
		const sentence = m.platform.unsupportedFeature("voice", "win32")!;
		const events: unknown[] = [];
		let installedAsked = 0;
		const setting = Object.assign(new m.setting.VoiceSetting(file), { installed: () => {
			installedAsked++;
			return false;
		} });
		const put = (body: string, trusted = true, platform = "win32") =>
			m.api.handleVoiceSetting(new Request(`${BASE}/api/settings/voice`, { method: "PUT", body }), trusted, setting, (e) => events.push(e), platform);
		const previous = m.text.serverLanguage();
		try {
			for (const lang of ["en", "ko"] as const) {
				m.text.setServerLanguage(() => lang);
				const refused = (await put('{"enabled":true}'))!;
				strictEqual(refused.status, 409, lang);
				deepStrictEqual(await refused.json(), { error: "voice_unsupported", message: sentence[lang] }, lang);
			}
		} finally {
			m.text.setServerLanguage(() => previous);
		}
		deepStrictEqual([readFileSync(file, "utf8"), events, installedAsked], ["off\n", [], 0], "the refusal writes nothing, announces nothing and comes before the installed check");
		const lan = (await put('{"enabled":true}', false))!;
		deepStrictEqual([lan.status, await lan.json()], [403, { error: "forbidden" }], "an untrusted port is refused first");
		const bad = (await put("{}"))!;
		deepStrictEqual([bad.status, await bad.json()], [400, { error: "enabled_required" }], "a body without the setting is refused first");
		const off = (await put('{"enabled":false}'))!;
		deepStrictEqual([off.status, await off.json(), events.length, installedAsked], [200, { enabled: false }, 1, 0], "turning voice off is never refused");
		// The same request where voice runs goes on to the installed check, as before.
		const mac = (await put('{"enabled":true}', true, "darwin"))!;
		deepStrictEqual([mac.status, await mac.json(), installedAsked], [409, { error: "voice_not_installed" }, 1]);
	}) },
	{ name: "poller-announces-external-changes-once", run: (m) => inTempDir((dir) => {
		const file = join(dir, "voice-setting");
		writeFileSync(file, "off\n");
		const setting = new m.setting.VoiceSetting(file);
		const seen: boolean[] = [];
		const poll = () => setting.poll((enabled) => seen.push(enabled));
		poll();
		deepStrictEqual(seen, [], "an unchanged file announces nothing");
		writeFileSync(file, "on\n");
		poll();
		poll();
		deepStrictEqual(seen, [true]);
		writeFileSync(file, "garbage");
		poll();
		deepStrictEqual(seen, [true], "garbage reads as on, which is unchanged");
		writeFileSync(file, "off\n");
		poll();
		deepStrictEqual(seen, [true, false]);
		setting.set(true);
		poll();
		deepStrictEqual(seen, [true, false], "set() counts as published");
	}) },
	{ name: "timer-polls-and-stops", run: (m) => inTempDir(async (dir) => {
		const file = join(dir, "voice-setting");
		const setting = new m.setting.VoiceSetting(file);
		const first: boolean[] = [];
		const second: boolean[] = [];
		setting.start((enabled) => first.push(enabled), 1);
		setting.start((enabled) => second.push(enabled), 1);
		writeFileSync(file, "off\n");
		try {
			await waitFor(() => first.length + second.length > 0);
		} finally {
			setting.stop();
		}
		deepStrictEqual([first, second], [[], [false]], "a second start replaces the first timer");
		const third: boolean[] = [];
		setting.start((enabled) => third.push(enabled), 1);
		setting.stop();
		setting.start((enabled) => third.push(enabled), 1);
		writeFileSync(file, "on\n");
		try {
			await waitFor(() => third.length > 0);
		} finally {
			setting.stop();
			setting.stop();
		}
		deepStrictEqual(third, [true], "a stopped timer announces nothing");
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/voice-setting.ts", anchor: "export const VOICE_POLL_MS", lines: 1 },
	{ file: "src/voice-setting.ts", anchor: "export function readVoiceSetting" },
	{ file: "src/voice-setting.ts", anchor: "export function writeVoiceSetting" },
	{ file: "src/voice-setting.ts", anchor: "export class VoiceSetting" },
	{ file: "src/voice-api.ts", anchor: "export function voiceGate" },
	{ file: "src/voice-api.ts", anchor: "export function voiceUpdated" },
	{ file: "src/voice-api.ts", anchor: "export async function handleVoiceSetting" },
	{ file: "src/voice-api.ts", anchor: "export async function routeVoiceApi" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	setting: await import(join(src, "voice-setting.ts")),
	api: await import(join(src, "voice-api.ts")),
	text: await import(join(src, "server-text.ts")),
	platform: await import(join(src, "runtime/platform.ts")),
}) as Modules;
