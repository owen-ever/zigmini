import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as Voice from "../../web/voice.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Bug 815: the page asks for the microphone by itself only after it has read that voice is on. The REAL voice part of
// web/app.js runs from its first line (clap detection, the voice setting, the header's buttons) and web/voice.js with it; only
// the DOM, the browser's audio and the gateway are stand-ins. The cases count what reaches getUserMedia. The same cases watch
// the mutants of test/mutation/voice-mic-web.test.ts.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly voice: typeof Voice;
	readonly t: (key: string, vars?: Record<string, unknown>) => string;
	/** A gateway sentence in the page's language (web/i18n.js). */
	readonly sentenceOf: (text: unknown) => string | null;
}

export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js"));
	i18n.registerStrings((await import(join(root, "web/i18n/main.js"))).default);
	return { app: readFileSync(join(root, "web/app.js"), "utf8"), voice: await import(join(root, "web/voice.js")), t: i18n.t, sentenceOf: i18n.sentenceOf };
};

const BLOCK_START = "\nconst clap = { ctx: null, stream: null };", BLOCK_END = "\nrenderVoiceToggle();\n\n// ---- Improvement 165";

/** The voice state and everything from clap detection to the voice button, with the frame handler that gets voice.updated. */
function pageSource(app: string): string {
	const state = /^const voice = \{.*\};$/m.exec(app)?.[0];
	const start = app.indexOf(BLOCK_START), end = app.indexOf(BLOCK_END, start);
	if (!state || start < 0 || end < 0) throw new Error("app_voice_block_missing");
	return [state, app.slice(start, end), "renderVoiceToggle();", appFunction(app, "renderStateSwitch"), appFunction(app, "onServerEvent")].join("\n");
}

class Node {
	id = "";
	readonly attrs = new Map<string, string>();
	readonly classes = new Set<string>();
	textContent = "";
	disabled = false;
	hidden = false;
	onclick: () => Promise<void> = async () => {};
	readonly classList = { toggle: (name: string, on: boolean): void => { if (on) this.classes.add(name); else this.classes.delete(name); }, add: (name: string): void => { this.classes.add(name); } };
	setAttribute(name: string, value: string): void { this.attrs.set(name, value); }
	get checked(): string | undefined { return this.attrs.get("aria-checked"); }
}

/** Stands for every page part these cases do not look at: any read or call of it is allowed and does nothing. */
const inert: unknown = new Proxy(function () {}, { get: (_, key) => key === Symbol.toPrimitive ? () => 0 : key === Symbol.iterator ? () => [].values() : inert, set: () => true, apply: () => undefined });

/** What the gateway answers to the setting read: the value, or one of the ways a read fails. */
type Setting = boolean | "offline" | "error" | "no value";
const RECORDED = ["renderSlashMenu", "renderTtsToggle", "stopSpeech", "clearPendingReportSpeech", "stopWake"];
/** Improvement 700: what a gateway that cannot run voice adds to its setting answer. */
type Sentence = { readonly en: string; readonly ko: string };
const NO_VOICE: Sentence = { en: "Voice is not supported here yet.", ko: "여기서는 음성을 아직 지원하지 않습니다." };

function page(m: Modules, options: { setting: Setting; unsupported?: Sentence; stored?: Record<string, string>; device?: boolean; audio?: "running" | "suspended" }) {
	const gateway: { setting: Setting; unsupported: Sentence | null } = { setting: options.setting, unsupported: options.unsupported ?? null };
	// The slash menu of the page; closed, as on a page where nothing is typed.
	const slash = { el: { hidden: true } };
	const nodes = new Map<string, Node>(), stored = new Map(Object.entries(options.stored ?? {}));
	const node = (id: string): Node => nodes.get(id) ?? nodes.set(id, Object.assign(new Node(), { id })).get(id)!;
	const tracks: { stopped: boolean; stop(): void }[] = [], lines: [string, boolean][] = [], calls: string[] = [];
	const presses: { type: string; fn: () => void; options: unknown }[] = [];
	const mic = { asked: 0 };
	/** Each time the page lets a switch stand at once (landFirst): the switch, and the value it shows by then. */
	const landed: (string | undefined)[][] = [];
	const answer = (ok: boolean, body: unknown) => ({ ok, status: ok ? 200 : 503, json: async () => body });
	class Audio {
		state = options.audio ?? "running";
		readonly audioWorklet = { addModule: async () => {} };
		createMediaStreamSource() { return { connect: <T>(next: T): T => next }; }
		async resume(): Promise<void> { this.state = "running"; }
		async close(): Promise<void> {}
	}
	const context: Record<string, unknown> = {
		...m.voice, t: m.t, sentenceOf: m.sentenceOf, slash, $: node, els: { app: node("app") }, recorder: null, tts: { enabled: false, audio: null }, wake: { vad: null },
		...Object.fromEntries(RECORDED.map((name) => [name, () => { calls.push(name); }])),
		landFirst: (button: Node) => { landed.push([button.id, button.checked]); },
		systemLine: (text: string, isError: boolean) => { lines.push([text, isError]); },
		localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); } },
		document: { addEventListener: (type: string, fn: () => void, how: unknown) => { presses.push({ type, fn, options: how }); } },
		navigator: { mediaDevices: { getUserMedia: async () => {
			mic.asked += 1;
			if (options.device === false) throw new Error("Requested device not found");
			const track = { stopped: false, stop() { this.stopped = true; } };
			tracks.push(track);
			return { getTracks: () => [track] };
		} } },
		AudioContext: Audio, AudioWorkletNode: class { readonly port = {}; connect<T>(next: T): T { return next; } }, ClapDetector: class {},
		fetch: async (_path: string, init: { method?: string; body?: string }) => {
			if (init.method === "PUT") gateway.setting = JSON.parse(init.body!).enabled;
			if (gateway.setting === "offline") throw new TypeError("Failed to fetch");
			if (gateway.setting === "error") return answer(false, { enabled: true });
			return answer(true, { ...(gateway.setting === "no value" ? {} : { enabled: gateway.setting }), ...(gateway.unsupported === null ? {} : { unsupported: gateway.unsupported }) });
		},
	};
	const scope = new Proxy(context, {
		has: (own, key) => typeof key === "string" && (key in own || !(key in globalThis)),
		get: (own, key) => key === Symbol.unscopables ? undefined : key in own ? own[key as string] : inert,
	});
	const app = new Function("scope", `with (scope) { { ${pageSource(m.app)}\nreturn { readVoiceSetting, onServerEvent }; } }`)(scope) as {
		readVoiceSetting(): Promise<void>; onServerEvent(frame: Record<string, unknown>): void;
	};
	return {
		gateway, mic, tracks, lines, calls, presses, stored, context, slash, landed, clap: node("toggle-clap"), voice: node("toggle-voice"),
		/** The switch of a gateway that cannot run voice: whether it can be pressed, its info button, the note's text and the line under the name. */
		get block() {
			return { disabled: node("toggle-voice").disabled, why: node("voice-why").hidden ? "hidden" : "shown", note: node("voice-unsupported").textContent,
				summary: node("toggle-voice-summary").textContent };
		},
		/** What the clap switch says about itself in words. */
		get clapWords(): string { return node("toggle-clap-state").textContent; },
		get off(): boolean { return node("app").classes.has(m.voice.VOICE_OFF_CLASS); },
		get tts(): boolean { return (context.tts as { enabled: boolean }).enabled; },
		/** What a (re)connect does about voice. */
		async connect(): Promise<void> { await app.readVoiceSetting(); await settled(); },
		/** Another screen, or this one, changed the setting. */
		async updated(enabled: boolean): Promise<void> { gateway.setting = enabled; app.onServerEvent({ type: "voice.updated", conv: "*", data: { enabled } }); await settled(); },
		async click(button: Node): Promise<void> { await button.onclick(); await settled(); },
	};
}

/** Lets the page's microtasks run out; no clock is involved. */
const settled = async (): Promise<void> => { for (let i = 0; i < 50; i++) await Promise.resolve(); };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "V01 with voice off the page never asks for the microphone and says nothing about it", async run(m) {
		const p = page(m, { setting: false, device: false });
		await settled();
		deepStrictEqual([p.mic.asked, p.lines], [0, []]);
		await p.connect();
		await p.connect();
		deepStrictEqual([p.mic.asked, p.lines, p.off, p.voice.checked, p.clap.checked], [0, [], true, "false", "false"]);
	} },
	{ name: "V02 with voice on the page asks once, after it has read the setting, and clap detection runs", async run(m) {
		const p = page(m, { setting: true });
		await settled();
		deepStrictEqual([p.mic.asked, p.voice.checked, p.clap.checked], [0, "true", "false"]);
		await p.connect();
		deepStrictEqual([p.mic.asked, p.off, p.voice.checked, p.clap.checked, p.presses], [1, false, "true", "true", []]);
		await p.connect();
		deepStrictEqual([p.mic.asked, p.tracks[0]!.stopped, p.calls, p.lines], [1, false, [], []]);
	} },
	{ name: "V03 a setting that could not be read asks for nothing and leaves the buttons; the next good read starts clap detection", async run(m) {
		for (const setting of ["offline", "error", "no value"] as const) {
			const p = page(m, { setting });
			await p.connect();
			deepStrictEqual([p.mic.asked, p.lines, p.off, p.voice.checked], [0, [], false, "true"], setting);
			p.gateway.setting = true;
			await p.connect();
			deepStrictEqual([p.mic.asked, p.clap.checked], [1, "true"], setting);
		}
	} },
	{ name: "V04 a failed read on a reconnect does not turn voice back on", async run(m) {
		const p = page(m, { setting: false });
		await p.connect();
		p.gateway.setting = "offline";
		await p.connect();
		deepStrictEqual([p.mic.asked, p.off, p.voice.checked], [0, true, "false"]);
	} },
	{ name: "V05 the voice button turns everything on and off as before", async run(m) {
		const p = page(m, { setting: false, stored: { [m.voice.TTS_KEY]: "1" } });
		await p.connect();
		p.calls.length = 0;
		await p.click(p.voice);
		deepStrictEqual([p.gateway.setting, p.mic.asked, p.off, p.clap.checked, p.tts, p.calls], [true, 1, false, "true", true, ["renderSlashMenu", "renderTtsToggle"]]);
		p.calls.length = 0;
		let stops = 0;
		p.context.recorder = { state: "recording", stop: () => { stops += 1; } };
		await p.click(p.voice);
		deepStrictEqual([p.gateway.setting, p.tracks[0]!.stopped, p.off, p.clap.checked, stops], [false, true, true, "false", 1]);
		deepStrictEqual(p.calls, ["renderSlashMenu", "stopSpeech", "clearPendingReportSpeech", "stopWake"]);
		p.context.recorder = { state: "inactive", stop: () => { stops += 1; } };
		await p.click(p.voice);
		await p.click(p.voice);
		deepStrictEqual([p.mic.asked, p.tracks[1]!.stopped, stops, [...p.stored]], [2, true, 1, [[m.voice.TTS_KEY, "1"]]]);
	} },
	{ name: "V06 a change from another screen starts and stops clap detection, each time once", async run(m) {
		const p = page(m, { setting: false });
		await p.connect();
		await p.updated(true);
		await p.updated(true);
		deepStrictEqual([p.mic.asked, p.clap.checked], [1, "true"]);
		await p.updated(false);
		deepStrictEqual([p.mic.asked, p.tracks[0]!.stopped, p.clap.checked], [1, true, "false"]);
	} },
	{ name: "V07 clap detection the user started while the setting was unknown is not started a second time", async run(m) {
		const p = page(m, { setting: "offline" });
		await p.connect();
		await p.click(p.clap);
		strictEqual(p.mic.asked, 1);
		p.gateway.setting = true;
		await p.connect();
		deepStrictEqual([p.mic.asked, p.tracks[0]!.stopped, p.clap.checked], [1, false, "true"]);
	} },
	{ name: "V08 clap detection the user turned off stays off with voice on", async run(m) {
		const p = page(m, { setting: true, stored: { [m.voice.CLAP_KEY]: "0" } });
		await p.connect();
		deepStrictEqual([p.mic.asked, p.clap.checked], [0, "false"]);
	} },
	{ name: "V09 with voice on, a computer without a microphone still gets the reason, once", async run(m) {
		const p = page(m, { setting: true, device: false });
		await p.connect();
		await p.connect();
		deepStrictEqual([p.mic.asked, p.lines], [1, [[m.t("voice.clapEnableFailed", { error: "Requested device not found" }), true]]]);
	} },
	{ name: "V10 clap detection the browser holds back runs from the next press on the page", async run(m) {
		const p = page(m, { setting: true, audio: "suspended" });
		await p.connect();
		deepStrictEqual([p.clapWords, p.presses.map(({ type, options }) => ({ type, options }))],
			[m.t("voice.clapSuspended"), [{ type: "pointerdown", options: { once: true, capture: true } }]]);
		p.presses[0]!.fn();
		await settled();
		strictEqual(p.clapWords, m.t("switch.on"));
	} },
	// Improvement 700: a gateway that cannot run voice says so in its setting answer, and the page follows that answer alone.
	{ name: "V11 a gateway that cannot run voice gets a disabled toggle with the sentence; a failed read keeps it, and an answer without the sentence opens the toggle with no reload", async run(m) {
		const free = { disabled: false, why: "hidden", note: "", summary: m.t("head.voice.tip") };
		const blocked = { disabled: true, why: "shown", note: m.sentenceOf(NO_VOICE), summary: m.sentenceOf(NO_VOICE) };
		const p = page(m, { setting: false, unsupported: NO_VOICE });
		await settled();
		deepStrictEqual(p.block, free, "before the first answer");
		await p.connect();
		deepStrictEqual([p.block, p.mic.asked, p.voice.checked, p.off, p.lines], [blocked, 0, "false", true, []]);
		for (const failed of ["offline", "error"] as const) {
			p.gateway.setting = failed;
			await p.connect();
			deepStrictEqual(p.block, blocked, failed);
		}
		// The gateway was updated and came back without the sentence.
		p.gateway.setting = false;
		p.gateway.unsupported = null;
		await p.connect();
		deepStrictEqual([p.block, p.voice.checked, p.off], [free, "false", true]);
	} },
	{ name: "V12 the sentence is applied at once also when the answer says nothing about on or off; an open slash menu is drawn again with each answer and a closed one is left alone", async run(m) {
		const p = page(m, { setting: "no value", unsupported: NO_VOICE });
		await p.connect();
		deepStrictEqual([p.block.disabled, p.block.why, p.calls], [true, "shown", []]);
		p.slash.el.hidden = false;
		await p.connect();
		deepStrictEqual(p.calls, ["renderSlashMenu"]);
		p.gateway.unsupported = null;
		await p.connect();
		deepStrictEqual([p.block.disabled, p.block.why, p.calls], [false, "hidden", ["renderSlashMenu", "renderSlashMenu"]]);
		p.gateway.setting = "offline";
		await p.connect();
		deepStrictEqual(p.calls, ["renderSlashMenu", "renderSlashMenu"], "a failed read is no answer");
	} },
	{ name: "V13 the voice switch lands on a value the gateway told once it shows that value, and a read that tells none lands nothing", async run(m) {
		const p = page(m, { setting: "offline" });
		await p.connect();
		p.gateway.setting = "no value";
		await p.connect();
		deepStrictEqual(p.landed, []);
		p.gateway.setting = false;
		await p.connect();
		deepStrictEqual(p.landed, [["toggle-voice", "false"]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "const voice = {", lines: 1 },
	{ file: "web/app.js", anchor: "function autoStartClap() {" },
	{ file: "web/app.js", anchor: "async function applyVoiceSetting(enabled) {" },
	{ file: "web/app.js", anchor: "async function readVoiceSetting() {" },
	{ file: "web/voice.js", anchor: "export function voiceEnabledFrom" },
	{ file: "web/voice.js", anchor: "export function voiceUnsupportedFrom" },
	{ file: "web/voice.js", anchor: "export async function fetchVoiceSetting" },
	// Improvement 700: the toggle is drawn with what the last setting answer said the gateway cannot run (the call and the tip line).
	{ file: "web/app.js", anchor: "voiceBlock.render(voice.unsupported);", lines: 3 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	// A whole-line statement (an assignment or a call, also behind an if) is removed.
	{ name: "statement-drop", pattern: /^\s*(?:if \(.*\) )?(?:await )?[\w.]+(?: = .*|\(.*\));$/g, replace: () => "" },
];
