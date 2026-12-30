import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Dictionary } from "../../web/i18n.js";
import type * as WebI18n from "../../web/i18n.js";
import type * as Voice from "../../web/voice.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";
import { FakeNode } from "./agent-tool-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for improvement 71 (the web client's side of the gateway voice setting). They take the module as
// a parameter so the mutation run can execute them against a mutated copy of web/voice.js; node:assert is used so a
// killed mutant does not fail the test.

/** What draws the voice switch: the text of web/app.js and the page's dictionary (web/i18n/main.js) with its runtime. */
interface Page { readonly app: string; readonly i18n: typeof WebI18n; readonly strings: Dictionary }

export type Modules = typeof Voice & { readonly page: Page };

const response = (ok: boolean, body: unknown) => async () => ({ ok, json: async () => body });
const storage = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null });
const COMMANDS = ["tts on", "tts off", "wake on", "wake off", "clap on", "clap off", "voice on", "voice off", "옵션", "read", "기기"].map((name) => ({ name }));

// Improvement 700: a gateway that cannot run voice says so with a sentence in both UI languages; the guards run in English.
export const SENTENCE = { en: "Voice is not supported here yet.", ko: "여기서는 음성을 아직 지원하지 않습니다." };

type HeardEvent = { key?: string; target: unknown; defaultPrevented: boolean; stopped: boolean; preventDefault(): void; stopPropagation(): void };
type Listener = (event: Voice.VoiceBlockEvent) => void;

/** A document that hears keys and presses. Only a listener of the capture phase is called, as the open note must come first. */
export class HearingDocument {
	readonly #listeners: { readonly type: string; readonly listener: Listener; readonly capture: boolean }[] = [];
	addEventListener(type: "keydown" | "pointerdown", listener: Listener, capture: boolean): void {
		this.#listeners.push({ type, listener, capture });
	}
	removeEventListener(type: "keydown" | "pointerdown", listener: Listener, capture: boolean): void {
		const at = this.#listeners.findIndex((entry) => entry.type === type && entry.listener === listener && entry.capture === capture);
		if (at >= 0) this.#listeners.splice(at, 1);
	}
	/** What is still listened for, as "type:phase". */
	get heard(): string[] {
		return this.#listeners.map(({ type, capture }) => `${type}:${capture ? "capture" : "bubble"}`).sort();
	}
	fire(type: "keydown" | "pointerdown", target: unknown, key?: string): HeardEvent {
		const event: HeardEvent = { ...(key === undefined ? {} : { key }), target, defaultPrevented: false, stopped: false,
			preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
		for (const entry of [...this.#listeners]) if (entry.type === type && entry.capture) entry.listener(event);
		return event;
	}
}

/** The blocked toggle over fake nodes that start as web/index.html writes them: the info button and the note hidden, the note closed. */
export function blockRig(m: Pick<typeof Voice, "mountVoiceBlock">) {
	const doc = new HearingDocument();
	const toggle = new FakeNode("button"), why = new FakeNode("button"), note = new FakeNode("span"), elsewhere = new FakeNode("div");
	why.hidden = true;
	note.hidden = true;
	why.setAttribute("aria-expanded", "false");
	let placed = 0;
	const block = m.mountVoiceBlock({ doc, toggle, why, note, place: () => { placed++; } });
	const state = () => ({
		disabled: toggle.disabled, why: why.hidden ? "hidden" : "shown", note: note.hidden ? "hidden" : "shown", text: note.textContent,
		expanded: why.getAttribute("aria-expanded"), heard: doc.heard, placed,
	});
	return { doc, why, elsewhere, block, state };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-boolean-says-on-or-off", run: (m) => {
		strictEqual(m.voiceEnabledFrom({ enabled: false }), false);
		strictEqual(m.voiceEnabledFrom({ enabled: true }), true);
		strictEqual(m.voiceEnabledFrom({}), null);
		strictEqual(m.voiceEnabledFrom({ enabled: "false" }), null);
	} },
	{ name: "non-object-bodies-say-nothing", run: (m) => {
		for (const body of [null, undefined, "off", 0]) strictEqual(m.voiceEnabledFrom(body), null);
	} },
	{ name: "ok-read-applies-the-body", run: async (m) => {
		strictEqual(m.voiceEnabledFrom(await m.fetchVoiceSetting(response(true, { enabled: false }))), false);
		strictEqual(m.voiceEnabledFrom(await m.fetchVoiceSetting(response(true, { enabled: true }))), true);
		// Improvement 700: the answer comes back whole, so the sentence of a gateway that cannot run voice is read from the same request.
		deepStrictEqual(await m.fetchVoiceSetting(response(true, { enabled: false, unsupported: SENTENCE })), { enabled: false, unsupported: SENTENCE });
	} },
	{ name: "failed-read-says-nothing", run: async (m) => {
		strictEqual(await m.fetchVoiceSetting(response(false, { enabled: true })), null);
		strictEqual(await m.fetchVoiceSetting(async () => { throw new TypeError("Failed to fetch"); }), null);
		strictEqual(await m.fetchVoiceSetting(async () => ({ ok: true, json: async () => { throw new SyntaxError("bad json"); } })), null);
	} },
	{ name: "read-asks-the-setting-path-uncached", run: async (m) => {
		const calls: unknown[][] = [];
		await m.fetchVoiceSetting(async (...args: unknown[]) => { calls.push(args); return { ok: true, json: async () => ({ enabled: true }) }; });
		deepStrictEqual(calls, [[m.VOICE_SETTING_PATH, { cache: "no-store" }]]);
		strictEqual(m.VOICE_SETTING_PATH, "/api/settings/voice");
	} },
	{ name: "off-hides-the-voice-commands-only", run: (m) => {
		deepStrictEqual(m.visibleCommands(COMMANDS, false).map((c) => c.name), ["voice on", "voice off", "옵션", "기기"]);
	} },
	{ name: "on-shows-every-command", run: (m) => {
		deepStrictEqual(m.visibleCommands(COMMANDS, true), COMMANDS);
		deepStrictEqual([...m.VOICE_COMMANDS], ["tts on", "tts off", "wake on", "wake off", "clap on", "clap off", "read"]);
	} },
	{ name: "tts-wake-clap-and-read-need-voice", run: (m) => {
		strictEqual(m.needsVoice({ kind: "readFull" }), true);
		for (const option of ["tts", "wake", "clap"] as const) {
			strictEqual(m.needsVoice({ kind: "set", option, value: true }), true, option);
			strictEqual(m.needsVoice({ kind: "set", option, value: false }), true, option);
		}
	} },
	{ name: "voice-status-devices-and-nothing-do-not-need-voice", run: (m) => {
		strictEqual(m.needsVoice({ kind: "voice", value: true }), false);
		strictEqual(m.needsVoice({ kind: "voice", value: false }), false);
		strictEqual(m.needsVoice({ kind: "status" }), false);
		strictEqual(m.needsVoice({ kind: "devices" }), false);
		strictEqual(m.needsVoice({ kind: "deviceDelete", index: 1 }), false);
		strictEqual(m.needsVoice(null), false);
		strictEqual(m.needsVoice(undefined), false);
	} },
	{ name: "restore-reads-the-stored-choices", run: (m) => {
		deepStrictEqual(m.restorePlan(storage({}), true), { clap: true, tts: false });
		deepStrictEqual(m.restorePlan(storage({ [m.CLAP_KEY]: "1", [m.TTS_KEY]: "1" }), true), { clap: true, tts: true });
		deepStrictEqual(m.restorePlan(storage({ [m.CLAP_KEY]: "0", [m.TTS_KEY]: "0" }), true), { clap: false, tts: false });
	} },
	{ name: "restore-needs-a-mic-for-clap", run: (m) => {
		deepStrictEqual(m.restorePlan(storage({ [m.CLAP_KEY]: "1", [m.TTS_KEY]: "1" }), false), { clap: false, tts: true });
		strictEqual(m.restorePlan(storage({}), false).clap, false);
		strictEqual(m.CLAP_KEY, "zgw.clap.enabled");
		strictEqual(m.TTS_KEY, "zgw.tts.enabled");
	} },
	{ name: "the-switch-shows-the-setting-as-its-position-and-in-words-in-the-ui-language", run: ({ page }) => {
		page.i18n.registerStrings(page.strings);
		const voiceButton = new FakeNode("button"), words = new FakeNode("span"), summary = new FakeNode("p"), voice = { enabled: true, unsupported: null };
		voiceButton.id = "toggle-voice";
		const { renderVoiceToggle } = appFunctions<{ renderVoiceToggle: () => void }>(page.app, ["renderStateSwitch", "renderVoiceToggle"], {
			voiceButton, voice, voiceBlock: { render: () => {} }, t: page.i18n.t, sentenceOf: page.i18n.sentenceOf,
			$: (id: string) => ({ "toggle-voice-state": words, "toggle-voice-summary": summary })[id] ?? null,
		});
		const shown = (enabled: boolean) => { voice.enabled = enabled; renderVoiceToggle(); return [voiceButton.getAttribute("aria-checked"), words.textContent]; };
		try {
			page.i18n.setLanguage("ko", null);
			deepStrictEqual([shown(true), shown(false)], [["true", "켜짐"], ["false", "꺼짐"]]);
		} finally {
			page.i18n.setLanguage("en", null);
		}
		deepStrictEqual([shown(true), shown(false)], [["true", "On"], ["false", "Off"]]);
	} },
	{ name: "put-carries-the-json-body", run: (m) => {
		deepStrictEqual(m.voiceSettingRequest(false), { method: "PUT", headers: { "content-type": "application/json" }, body: '{"enabled":false}' });
		deepStrictEqual(JSON.parse(m.voiceSettingRequest(true).body), { enabled: true });
	} },
	{ name: "status-line-reports-voice-first", run: (m) => {
		strictEqual(m.optionStatusLine(false, { tts: true, wake: true, clap: true }), m.VOICE_OFF_STATUS_LINE);
		const on = m.optionStatusLine(true, { tts: true, wake: false, clap: true });
		ok(on.startsWith("Options: voice on"), on);
		ok(on.includes("voice replies on") && on.includes("wake word off") && on.includes("clap detection on"), on);
		const mixed = m.optionStatusLine(true, { tts: false, wake: true, clap: false });
		ok(mixed.includes("voice replies off") && mixed.includes("wake word on") && mixed.includes("clap detection off"), mixed);
	} },
	// Improvement 700: the page blocks its voice controls only by the `unsupported` sentence of the gateway's setting answer.
	{ name: "only-a-sentence-in-both-languages-counts-as-unsupported", run: (m) => {
		strictEqual(m.voiceUnsupportedFrom({ enabled: false, unsupported: SENTENCE }), SENTENCE);
		for (const body of [{ enabled: false }, { unsupported: null }, { unsupported: true }, { unsupported: SENTENCE.en }, { unsupported: [] }, { unsupported: {} },
			{ unsupported: { en: SENTENCE.en } }, { unsupported: { ko: SENTENCE.ko } }, { unsupported: { en: SENTENCE.en, ko: "" } }, { unsupported: { en: 1, ko: SENTENCE.ko } },
			null, undefined, "off", 0]) {
			strictEqual(m.voiceUnsupportedFrom(body), null, JSON.stringify(body));
		}
	} },
	{ name: "a-gateway-without-voice-offers-no-voice-setting-command", run: (m) => {
		strictEqual(m.supportedCommands(COMMANDS, null), COMMANDS);
		deepStrictEqual(m.supportedCommands(COMMANDS, SENTENCE).map((c) => c.name), ["tts on", "tts off", "wake on", "wake off", "clap on", "clap off", "옵션", "read", "기기"]);
		// Such a gateway always reports voice off, so its menu keeps only what needs no voice.
		deepStrictEqual(m.supportedCommands(m.visibleCommands(COMMANDS, false), SENTENCE).map((c) => c.name), ["옵션", "기기"]);
		deepStrictEqual([...m.VOICE_SETTING_COMMANDS], ["voice on", "voice off"]);
	} },
	{ name: "typed-voice-commands-are-answered-with-the-sentence-where-voice-cannot-run", run: (m) => {
		for (const unsupported of [SENTENCE, null]) {
			const said = unsupported === null ? null : SENTENCE.en;
			strictEqual(m.unsupportedReply({ kind: "readFull" }, unsupported), said);
			for (const value of [true, false]) {
				strictEqual(m.unsupportedReply({ kind: "voice", value }, unsupported), said, `voice ${value}`);
				for (const option of ["tts", "wake", "clap"] as const) strictEqual(m.unsupportedReply({ kind: "set", option, value }, unsupported), said, `${option} ${value}`);
			}
			strictEqual(m.unsupportedReply({ kind: "status" }, unsupported), null);
			strictEqual(m.unsupportedReply({ kind: "devices" }, unsupported), null);
			strictEqual(m.unsupportedReply({ kind: "deviceDelete", index: 1 }, unsupported), null);
			strictEqual(m.unsupportedReply(null, unsupported), null);
			strictEqual(m.unsupportedReply(undefined, unsupported), null);
		}
	} },
	{ name: "the-toggle-of-a-gateway-without-voice-is-disabled-with-the-sentence-as-its-reason", run: (m) => {
		deepStrictEqual(m.voiceBlockView(SENTENCE), { disabled: true, reason: SENTENCE.en });
		deepStrictEqual(m.voiceBlockView(null), { disabled: false, reason: "" });
	} },
	{ name: "a-refused-change-is-reported-with-the-gateways-sentence-else-its-code-else-the-status", run: (m) => {
		strictEqual(m.refusalText(409, { error: "voice_unsupported", message: SENTENCE.ko }), SENTENCE.ko);
		strictEqual(m.refusalText(409, { error: "voice_not_installed" }), "voice_not_installed");
		strictEqual(m.refusalText(409, { error: "voice_not_installed", message: "" }), "voice_not_installed");
		strictEqual(m.refusalText(409, { error: "voice_not_installed", message: 7 }), "voice_not_installed");
		strictEqual(m.refusalText(502, {}), "502");
		strictEqual(m.refusalText(500, { error: "" }), "500");
		strictEqual(m.refusalText(500, { error: 12 }), "500");
		strictEqual(m.refusalText(403, null), "403");
	} },
	{ name: "the-info-button-of-a-blocked-toggle-opens-its-note-and-a-second-press-escape-or-a-press-elsewhere-closes-it", run: (m) => {
		const r = blockRig(m);
		const closed = { disabled: true, why: "shown", note: "hidden", text: SENTENCE.en, expanded: "false", heard: [] as string[] };
		const opened = { ...closed, note: "shown", expanded: "true", heard: ["keydown:capture", "pointerdown:capture"] };
		r.block.render(SENTENCE);
		// The note holds the sentence also while it is closed: the aria-describedby of the disabled toggle reads it there.
		deepStrictEqual(r.state(), { ...closed, placed: 0 });
		r.why.click();
		deepStrictEqual(r.state(), { ...opened, placed: 1 }, "the button's own press opens the note");
		r.why.click();
		deepStrictEqual(r.state(), { ...closed, placed: 1 }, "a second press closes it");
		r.why.click();
		const enter = r.doc.fire("keydown", r.elsewhere, "Enter");
		deepStrictEqual([r.state(), enter.defaultPrevented, enter.stopped], [{ ...opened, placed: 2 }, false, false], "another key closes nothing and goes on");
		const escape = r.doc.fire("keydown", r.elsewhere, "Escape");
		deepStrictEqual([r.state(), escape.defaultPrevented, escape.stopped], [{ ...closed, placed: 2 }, true, true], "Escape closes the note and goes no further");
		const idle = r.doc.fire("keydown", r.elsewhere, "Escape");
		deepStrictEqual([idle.defaultPrevented, idle.stopped], [false, false], "a closed note hears no key");
		r.why.click();
		r.doc.fire("pointerdown", r.why);
		deepStrictEqual(r.state(), { ...opened, placed: 3 }, "the press on the button is its click, which closes the note itself");
		r.doc.fire("pointerdown", r.elsewhere);
		deepStrictEqual(r.state(), { ...closed, placed: 3 }, "a press anywhere else closes it");
	} },
	{ name: "without-a-sentence-the-toggle-works-and-the-info-button-and-an-open-note-go-away", run: (m) => {
		const r = blockRig(m);
		const free = { disabled: false, why: "hidden", note: "hidden", text: "", expanded: "false", heard: [] as string[] };
		r.block.render(null);
		deepStrictEqual(r.state(), { ...free, placed: 0 });
		r.block.render(SENTENCE);
		r.block.render(SENTENCE);
		strictEqual(r.state().placed, 0, "a closed note is not placed");
		r.why.click();
		r.block.render({ en: "Another sentence.", ko: "다른 문장." });
		deepStrictEqual([r.state().text, r.state().note, r.state().placed], ["Another sentence.", "shown", 2], "an open note follows its sentence and is placed again");
		r.block.render(null);
		deepStrictEqual(r.state(), { ...free, placed: 2 }, "the block ends: the toggle works again and the open note is closed");
		r.block.close();
		deepStrictEqual(r.state(), { ...free, placed: 2 }, "closing a closed note changes nothing");
		r.block.render(SENTENCE);
		r.why.click();
		r.block.close();
		deepStrictEqual([r.state().note, r.state().expanded, r.state().heard, r.state().why], ["hidden", "false", [], "shown"], "close() closes an open note and keeps the block");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/voice.js", anchor: "export function voiceEnabledFrom" },
	{ file: "web/voice.js", anchor: "export function voiceUnsupportedFrom" },
	{ file: "web/voice.js", anchor: "export async function fetchVoiceSetting" },
	{ file: "web/voice.js", anchor: "export function visibleCommands" },
	{ file: "web/voice.js", anchor: "export function supportedCommands" },
	{ file: "web/voice.js", anchor: "export function needsVoice" },
	{ file: "web/voice.js", anchor: "export function unsupportedReply" },
	{ file: "web/voice.js", anchor: "export function voiceBlockView" },
	{ file: "web/voice.js", anchor: "export function mountVoiceBlock" },
	{ file: "web/voice.js", anchor: "export function refusalText" },
	{ file: "web/voice.js", anchor: "export function restorePlan" },
	{ file: "web/app.js", anchor: "function renderStateSwitch(" },
	{ file: "web/app.js", anchor: "function renderVoiceToggle(" },
	{ file: "web/voice.js", anchor: "export function voiceSettingRequest" },
	{ file: "web/voice.js", anchor: "export function optionStatusLine" },
];

/** The shared operators find nothing to change in the two functions of web/app.js that draw the switch. */
export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "state-words-swap", pattern: /\? "switch\.on" : "switch\.off"/g, replace: () => '? "switch.off" : "switch.on"' },
	{ name: "position-flip", pattern: /String\(on\)/g, replace: () => "String(!on)" },
	{ name: "setting-drop", pattern: /renderStateSwitch\(voiceButton, voice\.enabled\)/g, replace: () => "renderStateSwitch(voiceButton, true)" },
];

/** What the guards test in a mutant tree. The module stays the prototype, so its lines go on following the UI language. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const page: Page = {
		app: readFileSync(join(root, "web/app.js"), "utf8"),
		i18n: await import(join(root, "web/i18n.js")),
		strings: (await import(join(root, "web/i18n/main.js"))).default as Dictionary,
	};
	return Object.create(await import(join(root, "web/voice.js")), { page: { value: page } }) as Modules;
};
