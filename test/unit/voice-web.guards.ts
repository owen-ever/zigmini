import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as Voice from "../../web/voice.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for improvement 71 (the web client's side of the gateway voice setting). They take the module as
// a parameter so the mutation run can execute them against a mutated copy of web/voice.js; node:assert is used so a
// killed mutant does not fail the test.

export type Modules = typeof Voice;

const response = (ok: boolean, body: unknown) => async () => ({ ok, json: async () => body });
const storage = (values: Record<string, string>) => ({ getItem: (key: string) => values[key] ?? null });
const COMMANDS = ["tts on", "tts off", "wake on", "wake off", "clap on", "clap off", "voice on", "voice off", "옵션", "read", "기기"].map((name) => ({ name }));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "only-enabled-false-turns-voice-off", run: (m) => {
		strictEqual(m.voiceEnabledFrom({ enabled: false }), false);
		strictEqual(m.voiceEnabledFrom({ enabled: true }), true);
		strictEqual(m.voiceEnabledFrom({}), true);
		strictEqual(m.voiceEnabledFrom({ enabled: "false" }), true);
	} },
	{ name: "non-object-bodies-keep-voice-on", run: (m) => {
		strictEqual(m.voiceEnabledFrom(null), true);
		strictEqual(m.voiceEnabledFrom(undefined), true);
		strictEqual(m.voiceEnabledFrom("off"), true);
		strictEqual(m.voiceEnabledFrom(0), true);
	} },
	{ name: "ok-read-applies-the-body", run: async (m) => {
		strictEqual(await m.fetchVoiceEnabled(response(true, { enabled: false })), false);
		strictEqual(await m.fetchVoiceEnabled(response(true, { enabled: true })), true);
	} },
	{ name: "failed-read-keeps-voice-on", run: async (m) => {
		strictEqual(await m.fetchVoiceEnabled(response(false, { enabled: false })), true);
		strictEqual(await m.fetchVoiceEnabled(async () => { throw new TypeError("Failed to fetch"); }), true);
		strictEqual(await m.fetchVoiceEnabled(async () => ({ ok: true, json: async () => { throw new SyntaxError("bad json"); } })), true);
	} },
	{ name: "read-asks-the-setting-path-uncached", run: async (m) => {
		const calls: unknown[][] = [];
		await m.fetchVoiceEnabled(async (...args: unknown[]) => { calls.push(args); return { ok: true, json: async () => ({ enabled: true }) }; });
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
	{ name: "toggle-view-follows-the-setting", run: (m) => {
		deepStrictEqual(m.voiceToggleView(true), { text: "Voice on", pressed: true });
		deepStrictEqual(m.voiceToggleView(false), { text: "Voice off", pressed: false });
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
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/voice.js", anchor: "export function voiceEnabledFrom" },
	{ file: "web/voice.js", anchor: "export async function fetchVoiceEnabled" },
	{ file: "web/voice.js", anchor: "export function visibleCommands" },
	{ file: "web/voice.js", anchor: "export function needsVoice" },
	{ file: "web/voice.js", anchor: "export function restorePlan" },
	{ file: "web/voice.js", anchor: "export function voiceToggleView" },
	{ file: "web/voice.js", anchor: "export function voiceSettingRequest" },
	{ file: "web/voice.js", anchor: "export function optionStatusLine" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "voice.js")) as Modules;
