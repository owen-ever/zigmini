import { afterEach, expect, test } from "bun:test";
import { unsupportedFeature } from "../../src/runtime/platform.ts";
import { serverLanguage, setServerLanguage } from "../../src/server-text.ts";
import { handleVoiceSetting } from "../../src/voice-api.ts";
import { VoiceSetting } from "../../src/voice-setting.ts";
import * as i18n from "../../web/i18n.js";
import * as schedules from "../../web/schedules.js";
import * as voice from "../../web/voice.js";
import { answer, kindOf, LIST, listing, one, press, rig, schedule, unmountRigs } from "./scheduled-runs-web.guards.ts";

afterEach(unmountRigs);
afterEach(() => i18n.setLanguage("en", null));

const LANGS = ["en", "ko"] as const;
const read = (path: string) => Bun.file(new URL(path, import.meta.url)).text();

// Improvement 700: the gateway answers a code; the page says the same sentence in the page's own language, which may differ from
// the gateway's. Without a text of its own the page showed only the code.
test("the pages say what Windows cannot do yet, in the language of the page", () => {
	for (const lang of LANGS) {
		i18n.setLanguage(lang, null);
		expect(schedules.errorText(400, { error: "script_unsupported" }, null)).toBe(unsupportedFeature("scheduleScript", "win32")![lang]);
	}
});

// Improvement 700: the page blocks a control if and only if the gateway's answer carries the sentence of the list WINDOWS_UNSUPPORTED
// (src/runtime/platform.ts), and it says that sentence. No web module asks which computer the gateway runs on.

const VOICE_URL = "http://127.0.0.1/api/settings/voice";
/** The setting as main.ts builds it: where voice cannot run, the installed check always says no. The file is never written here. */
const voiceSetting = (platform: string) => new VoiceSetting("/nonexistent-zigmini/voice-setting", unsupportedFeature("voice", platform) === null ? null : () => false);
const voiceAnswer = async (platform: string): Promise<unknown> => await (await handleVoiceSetting(new Request(VOICE_URL), true, voiceSetting(platform), () => {}, platform))!.json();

test("the voice answer of a Windows gateway blocks the web toggle and the typed commands with the list's sentence, and the answer of a Mac blocks nothing", async () => {
	const sentence = unsupportedFeature("voice", "win32")!;
	const windows = voice.voiceUnsupportedFrom(await voiceAnswer("win32"));
	for (const lang of LANGS) {
		i18n.setLanguage(lang, null);
		expect(voice.voiceBlockView(windows)).toEqual({ disabled: true, reason: sentence[lang] });
		expect(voice.unsupportedReply({ kind: "voice", value: true }, windows)).toBe(sentence[lang]);
	}
	const mac = voice.voiceUnsupportedFrom(await voiceAnswer("darwin"));
	expect([mac, voice.voiceBlockView(mac), voice.unsupportedReply({ kind: "voice", value: true }, mac)]).toEqual([null, { disabled: false, reason: "" }, null]);
	expect(await read("../../web/voice.js")).not.toMatch(/onWindows|setWindows|navigator\.(?:platform|userAgent)|win32/);
});

test("turning voice on at a Windows gateway is refused, and the page reports the gateway's own sentence", async () => {
	const sentence = unsupportedFeature("voice", "win32")!;
	const previous = serverLanguage();
	try {
		for (const lang of LANGS) {
			setServerLanguage(() => lang);
			const refused = (await handleVoiceSetting(new Request(VOICE_URL, { method: "PUT", body: '{"enabled":true}' }), true, voiceSetting("win32"), () => {}, "win32"))!;
			expect([refused.status, voice.refusalText(refused.status, await refused.json())]).toEqual([409, sentence[lang]]);
		}
	} finally {
		setServerLanguage(() => previous);
	}
});

test("the schedule form says the list's sentence under the disabled script kind, the same sentence a refused save says", async () => {
	const sentence = unsupportedFeature("scheduleScript", "win32")!;
	for (const lang of LANGS) {
		i18n.setLanguage(lang, null);
		const r = rig(schedules, { [LIST]: [answer(listing([schedule()], { unsupported: { script: sentence } }))] });
		await r.panel.start();
		await press(one(r.body, '[data-action="add"]'));
		const shown = kindOf(one(r.body, '[data-part="form"]'));
		expect([shown.choices, shown.note]).toEqual([[["text", false], ["script", true]], sentence[lang]]);
		expect(shown.note).toBe(schedules.errorText(400, { error: "script_unsupported" }, null));
		unmountRigs();
	}
	expect(await read("../../web/schedules.js")).not.toMatch(/onWindows|setWindows|navigator\.(?:platform|userAgent)|win32/);
});

test("open settings read the schedules again when the gateway comes back, so the script kind opens after an update without a reload of the page", async () => {
	const app = await read("../../web/app.js");
	const onopen = app.slice(app.indexOf("ws.onopen = () => {"), app.indexOf("ws.onmessage ="));
	expect(onopen).toContain("void readVoiceSetting();");
	expect(onopen).toContain("if (settings.open) void scheduledRuns.reload();");
});
