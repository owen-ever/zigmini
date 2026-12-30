import { beforeEach, expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import * as voice from "../../web/voice.js";
import {
	CLAP_KEY, needsVoice, optionStatusLine, restorePlan, TTS_KEY, visibleCommands, VOICE_COMMANDS, VOICE_CONTROL_IDS,
	VOICE_OFF_CLASS, VOICE_OFF_STATUS_LINE, VOICE_SETTING_PATH, voiceEnabledFrom, voiceSettingRequest,
} from "../../web/voice.js";
import { parseOptionCommand } from "../../web/commands.js";
// @ts-expect-error plain browser module without type declarations
import { WEB_COMMANDS } from "../../web/slash.js";
// @ts-expect-error plain browser module without type declarations
import { describeEvent } from "../../web/devlog.js";
import mainStrings from "../../web/i18n/main.js";
import { cssDeclared, settingsSection } from "../fixtures/web-page.ts";
import { blockRig, GUARDS, load, SENTENCE } from "./voice-web.guards.ts";

// Improvement 71: the web client follows the gateway voice setting (design: .omo/evidence/improvement-71/design.md, "Clients").
// The decisions live in web/voice.js; app.js wiring is checked on its source, the way shortcuts-web.test.ts does.

const read = (path: string) => Bun.file(new URL(path, import.meta.url)).text();
const commandNames = (): string[] => (WEB_COMMANDS as { name: string }[]).map((c) => c.name);

/** The source between the first `start` and the next `end` after it; both must exist. */
function between(source: string, start: string, end: string): string {
	const from = source.indexOf(start);
	expect(from, start).toBeGreaterThan(-1);
	const to = source.indexOf(end, from + start.length);
	expect(to, end).toBeGreaterThan(from);
	return source.slice(from, to);
}

// Bug 815: a body that doesn't say the setting used to count as on, and on makes the page ask for the microphone.
test("a body or event says on or off with a boolean; any other shape says nothing", () => {
	expect(voiceEnabledFrom({ enabled: false })).toBe(false);
	expect(voiceEnabledFrom({ enabled: true })).toBe(true);
	for (const body of [{}, { enabled: "false" }, null, undefined, "off"]) expect(voiceEnabledFrom(body)).toBeNull();
});

test("the setting is read from GET /api/settings/voice uncached; an error status, a network error or a bad body is no answer", async () => {
	const calls: unknown[][] = [];
	const gateway = (status: number, body: unknown) => async (...args: unknown[]) => {
		calls.push(args);
		return { ok: status < 400, json: async () => body };
	};
	// Improvement 700: the read hands back the whole answer, which may also carry `unsupported`; voiceEnabledFrom reads the setting from it.
	const enabled = async (fetchFn: Parameters<typeof voice.fetchVoiceSetting>[0]) => voiceEnabledFrom(await voice.fetchVoiceSetting(fetchFn));
	expect(await enabled(gateway(200, { enabled: false }))).toBe(false);
	expect(calls).toEqual([[VOICE_SETTING_PATH, { cache: "no-store" }]]);
	expect(VOICE_SETTING_PATH).toBe("/api/settings/voice");
	expect(await enabled(gateway(200, { enabled: true }))).toBe(true);
	expect(await enabled(gateway(404, { error: "not_found" }))).toBeNull();
	expect(await enabled(gateway(503, { enabled: true }))).toBeNull();
	expect(await enabled(async () => { throw new TypeError("Failed to fetch"); })).toBeNull();
	expect(await enabled(async () => ({ ok: true, json: async () => { throw new SyntaxError("bad json"); } }))).toBeNull();
	// A failed read is no answer at all, so the page keeps what the last answer said about voice being unsupported.
	expect(await voice.fetchVoiceSetting(gateway(503, { enabled: true, unsupported: SENTENCE }))).toBeNull();
	expect(await voice.fetchVoiceSetting(gateway(200, { enabled: false, unsupported: SENTENCE }))).toEqual({ enabled: false, unsupported: SENTENCE });
});

// Work 52664c6d: the settings kept the section's words after the button had gone, offering an install that was already done.
test("the section of the voice install stands only while voice can be installed here and is not", async () => {
	const app = await read("../../web/app.js");
	const section = { hidden: false }, button = { textContent: "", disabled: false }, state = { install: null as unknown };
	const render = new Function("voiceInstallView", "voice", "voiceInstallButton", "$", `${between(app, "function renderVoiceInstall() {", "\n}\n")}\n}\nreturn renderVoiceInstall;`)(
		voice.voiceInstallView, state, button, (id: string) => ({ "voice-install-settings": section })[id]) as () => void;
	const hidden = (install: unknown) => { state.install = install; render(); return section.hidden; };
	const can = { installable: true, installed: false, estimateBytes: 8 * 1024 ** 3, progress: null };
	expect([hidden(null), hidden({ ...can, installable: false }), hidden({ ...can, installed: true }), hidden(can)]).toEqual([true, true, true, false]);
	expect([button.disabled, button.textContent === ""]).toEqual([false, false]);
	// Before the first answer the page shows nothing of it either.
	expect(settingsSection(await read("../../web/index.html"), "voice-install-settings").markup).toMatch(/^<section [^>]* hidden>/);
});

test("while voice is off the slash menu drops tts/wake/clap on|off and read and keeps voice on|off, 옵션 and 기기; on shows the full list", () => {
	const names = (enabled: boolean) => visibleCommands(WEB_COMMANDS as { name: string }[], enabled).map((c) => c.name);
	expect(names(true)).toEqual(commandNames());
	expect(names(false)).toEqual(["voice on", "voice off", "옵션", "기기", "기기 삭제"]);
	for (const name of VOICE_COMMANDS) expect(commandNames()).toContain(name);
	const byName = (name: string) => (WEB_COMMANDS as { name: string; description: string; source: string }[]).find((c) => c.name === name);
	expect(byName("voice on")).toEqual({ name: "voice on", description: "음성 기능 켜기(음성 서버 시작)", source: "web" });
	expect(byName("voice off")).toEqual({ name: "voice off", description: "음성 기능 끄기(음성 서버 정지)", source: "web" });
});

test("/voice on|off parse to the setting command; tts, wake, clap and read need voice while voice, 옵션 and 기기 do not", () => {
	expect(parseOptionCommand("/voice on")).toEqual({ kind: "voice", value: true });
	expect(parseOptionCommand("voice off")).toEqual({ kind: "voice", value: false });
	expect(parseOptionCommand("/voice")).toBeNull();
	expect(parseOptionCommand("voice 켜는 법 알려줘")).toBeNull();
	expect(parseOptionCommand("음성 답변 켜줘")).toEqual({ kind: "set", option: "tts", value: true });
	for (const text of ["/tts on", "tts off", "/wake on", "/clap off", "/read", "귀 닫아"]) expect(needsVoice(parseOptionCommand(text)), text).toBe(true);
	for (const text of ["/voice on", "/voice off", "/옵션", "/기기", "/기기 삭제 2"]) expect(needsVoice(parseOptionCommand(text)), text).toBe(false);
	expect(needsVoice(null)).toBe(false);
});

test("turning voice on restores the stored choices the way boot reads them, reading storage only (an off/on cycle writes nothing)", () => {
	const storage = (values: Record<string, string>) => ({
		getItem: (key: string) => values[key] ?? null,
		setItem: () => { throw new Error("localStorage written"); },
	});
	expect(restorePlan(storage({}), true)).toEqual({ clap: true, tts: false });
	expect(restorePlan(storage({ [CLAP_KEY]: "1", [TTS_KEY]: "1" }), true)).toEqual({ clap: true, tts: true });
	expect(restorePlan(storage({ [CLAP_KEY]: "0", [TTS_KEY]: "0" }), true)).toEqual({ clap: false, tts: false });
	expect(restorePlan(storage({ [CLAP_KEY]: "1", [TTS_KEY]: "1" }), false)).toEqual({ clap: false, tts: true });
	expect(TTS_KEY).toBe("zgw.tts.enabled");
	expect(CLAP_KEY).toBe("zgw.clap.enabled");
});

test("the PUT carries {enabled} as JSON; /옵션 reports the setting first", () => {
	expect(voiceSettingRequest(false)).toEqual({ method: "PUT", headers: { "content-type": "application/json" }, body: '{"enabled":false}' });
	expect(JSON.parse(voiceSettingRequest(true).body)).toEqual({ enabled: true });
	expect(optionStatusLine(true, { tts: true, wake: false, clap: true }).startsWith("옵션: 음성 켜짐")).toBe(true);
	expect(optionStatusLine(true, { tts: true, wake: false, clap: true })).toContain("호출어 꺼짐");
	expect(optionStatusLine(false, { tts: true, wake: true, clap: true })).toBe(VOICE_OFF_STATUS_LINE);
});

test("voice.updated goes to the system panel of the event log, like profile.updated, with the new value as its line", () => {
	const off = describeEvent("in", { type: "voice.updated", conv: "*", data: { enabled: false } });
	const on = describeEvent("in", { type: "voice.updated", conv: "*", data: { enabled: true } });
	expect(off).toMatchObject({ cat: "system", type: "voice.updated", mergeKey: null });
	expect(on.cat).toBe("system");
	expect(off.text).not.toBe(on.text);
	expect(describeEvent("in", { type: "profile.updated", data: {} }).cat).toBe("system");
});

test("the Voice pane has an always-visible #toggle-voice switch and the voice-off class hides exactly the four voice controls", async () => {
	const html = await read("../../web/index.html");
	const { pane, markup } = settingsSection(html, "voice-settings");
	expect(pane).toBe("voice");
	const button = /<button[^>]*id="toggle-voice"[^>]*><\/button>/.exec(markup);
	expect(button).not.toBeNull();
	for (const part of ['class="switch"', 'role="switch"', 'aria-labelledby="toggle-voice-label toggle-voice-state"']) expect(button![0], part).toContain(part);
	expect(button![0]).not.toContain(" hidden");
	// The name and what the switch does stand beside it in the UI language; the state's words are drawn by renderVoiceToggle.
	expect(markup).toContain('id="toggle-voice-label" data-i18n="settings.nav.voice"');
	expect(markup).toContain('id="toggle-voice-summary" data-i18n="head.voice.tip"');
	expect(markup).toContain('id="toggle-voice-state"');
	for (const lang of ["en", "ko"] as const) for (const key of ["settings.nav.voice", "head.voice.tip"]) expect(mainStrings[lang][key], `${lang}:${key}`).toBeTruthy();
	// The chat's menu leads to the pane.
	expect(html).toContain('id="menu-voice"');
	expect(await read("../../web/app.js")).toContain('$("menu-voice").onclick = () => openSettings("voice");');
	for (const id of VOICE_CONTROL_IDS) expect(html).toContain(`id="${id}"`);
	expect([...VOICE_CONTROL_IDS]).toEqual(["mic", "toggle-wake", "toggle-clap", "toggle-tts"]);
	const css = await read("../../web/style.css");
	// The microphone hides by itself; a switch hides with its whole row, so no name is left without its control.
	const rule = /^([^{\n]*\.voice-off[^{\n]*)\{\s*display:\s*none;\s*\}/m.exec(css);
	expect(rule).not.toBeNull();
	const part = (id: string) => (id === "mic" ? "#mic" : `#${id}-row`);
	expect(rule![1]!.split(".voice-off ").length).toBe(3);
	expect([...rule![1]!.matchAll(/#[\w-]+/g)].map((match) => match[0]).sort()).toEqual(VOICE_CONTROL_IDS.map(part).sort());
	for (const id of VOICE_CONTROL_IDS.filter((control) => control !== "mic")) {
		const row = markup.slice(markup.indexOf(`<div class="set-row" id="${id}-row">`));
		expect(row.slice(0, row.indexOf("</button>")), id).toContain(`id="${id}"`);
	}
	expect(VOICE_OFF_CLASS).toBe("voice-off");
	// No rule targets the toggle (only a comment names it), so it stays visible with no-mic and with voice-off.
	expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toContain("#toggle-voice");
	expect(css).toMatch(/^\.no-mic #mic, \.no-mic #toggle-wake-row, \.no-mic #toggle-clap-row \{ display: none; \}$/m);
});

test("app.js reads the setting on every connect, applies voice.updated and the PUT response live, and toggles the class on the app root", async () => {
	const app = await read("../../web/app.js");
	expect(between(app, "ws.onopen = () => {", "ws.onmessage")).toContain("void readVoiceSetting();");
	expect(between(app, "async function readVoiceSetting() {", "async function setVoiceEnabled")).toContain("await fetchVoiceSetting(fetch)");
	expect(between(app, 'case "voice.updated":', 'case "model.changed":')).toContain("void applyVoiceSetting(voiceEnabledFrom(e.data));");
	const apply = between(app, "async function applyVoiceSetting(enabled) {", "async function readVoiceSetting");
	expect(apply).toContain("els.app.classList.toggle(VOICE_OFF_CLASS, !enabled);");
	expect(apply).toContain("renderVoiceToggle();");
	const put = between(app, "async function setVoiceEnabled(enabled) {", "voiceButton.onclick");
	expect(put).toContain("fetch(VOICE_SETTING_PATH, voiceSettingRequest(enabled))");
	expect(put).toContain("await applyVoiceSetting(voiceEnabledFrom(body));");
	expect(put).toContain("systemLine(");
	expect(app).toContain("voiceButton.onclick = () => setVoiceEnabled(!voice.enabled);");
	expect(app).toContain('if (command.kind === "voice") await setVoiceEnabled(command.value);');
	expect(app).toContain("visibleCommands(WEB_COMMANDS, voice.enabled)");
	expect(app).toContain("optionStatusLine(voice.enabled, { tts: tts.enabled, wake: Boolean(wake.vad), clap: Boolean(clap.ctx) })");
});

test("every path to /api/tts, /api/tts/summary, /api/transcribe and /api/voice returns early while voice is off; off stops and on restores, writing no localStorage", async () => {
	const app = await read("../../web/app.js");
	expect(between(app, "function speak(text", "tts.queue = tts.queue.then")).toContain("const active = () => voice.enabled &&");
	expect(between(app, "async function speakSummary(text) {", "try {")).toContain("if (!voice.enabled) return;");
	expect(between(app, "async function onWakeSegment(", "let text;")).toContain("if (!voice.enabled) return;");
	const mic = between(app, "els.mic.onclick = async () => {", "const WAKE_SAMPLE_RATE");
	expect(mic.indexOf("if (!voice.enabled) return;")).toBeLessThan(mic.indexOf("getUserMedia"));
	expect(between(mic, "recorder.onstop = async () => {", "/api/voice")).toContain("if (!voice.enabled) {");
	const option = between(app, "async function applyOptionCommand(command) {", 'if (command.kind === "readFull")');
	expect(option).toContain("if (needsVoice(command) && !voice.enabled) {");
	expect(option).toContain("systemLine(VOICE_DISABLED_LINE);");
	const apply = between(app, "async function applyVoiceSetting(enabled) {", "async function readVoiceSetting");
	for (const call of ["stopSpeech();", "clearPendingReportSpeech();", "recorder.stop();", "await stopWake();", "await stopClap();", "autoStartClap();", "restorePlan(localStorage, micAvailable).tts"]) {
		expect(apply, call).toContain(call);
	}
	expect(apply).not.toContain("localStorage.setItem");
	expect(between(app, "async function stopWake() {", "wakeButton.onclick")).not.toContain("localStorage");
	expect(between(app, "async function stopClap() {", "clapButton.onclick")).not.toContain("localStorage");
	const auto = between(app, "function autoStartClap() {", "// ---- Improvement 71");
	expect(auto).toContain("restorePlan(localStorage, micAvailable).clap");
	expect(auto).not.toContain("localStorage.setItem");
	expect(between(app, "clapButton.onclick = async () => {", "renderClapToggle();\n};")).toContain("if (voice.enabled) localStorage.setItem(CLAP_KEY");
});

// ---- Improvement 700: a gateway that cannot run voice says so with a sentence in its setting answer, and the page blocks by it alone ----

/** The row of the voice switch in web/index.html: the switch, the info button beside its name and the note. */
async function voiceRow(): Promise<{ toggle: string; why: string; note: string }> {
	const html = await read("../../web/index.html");
	const row = between(html, '<div class="set-row" id="toggle-voice-row">', '<div class="set-row" id="toggle-tts-row">');
	const name = /<div class="set-name"><span [^>]*id="toggle-voice-label"[^>]*>[^<]*<\/span>(<button[^>]*id="voice-why"[^>]*>)i<\/button>(<span[^>]*id="voice-unsupported"[^>]*>)<\/span><\/div>/.exec(row);
	const toggle = /<button[^>]*id="toggle-voice"[^>]*>/.exec(row);
	if (!name || !toggle) throw new Error("voice_row_missing");
	return { toggle: toggle[0], why: name[1]!, note: name[2]! };
}

test("the row of the switch holds the info button and the note of the blocked toggle, hidden until the gateway says voice is unsupported", async () => {
	const { toggle, why, note } = await voiceRow();
	expect(toggle).not.toContain("disabled");
	for (const part of ['type="button"', 'class="info-tip"', 'data-i18n-attr="aria-label:common.details"', 'aria-expanded="false"', 'aria-controls="voice-unsupported"',
		'aria-describedby="voice-unsupported"', " hidden"]) expect(why, part).toContain(part);
	// Its own press opens the note: the page tooltip does not open on a touch screen (bug 691).
	expect(why).not.toContain("data-tip");
	expect(note).toContain('class="zgw-tip"');
	expect(note).toContain(" hidden");
	const css = await read("../../web/style.css");
	// The info button stands in the line of the name, centred on it.
	expect([cssDeclared(css, ".set-name", "display"), cssDeclared(css, ".set-name", "align-items")]).toEqual(["flex", "center"]);
	expect([cssDeclared(css, ".switch:disabled", "opacity"), cssDeclared(css, "button:disabled", "cursor")]).toEqual(["0.5", "default"]);
	expect(cssDeclared(css, "[hidden]", "display")).toBe("none !important");
});

test("where voice cannot run, the toggle itself says so: the gateway's sentence describes it and takes the place of the line that tells how to turn voice on", async () => {
	// The disabled toggle is described by the note's text, also while the note is closed.
	expect((await voiceRow()).toggle).toMatch(/aria-describedby="(?:[^"]* )?voice-unsupported[" ]/);
	const toggle = between(await read("../../web/app.js"), "function renderVoiceToggle() {", "\n}");
	expect(toggle).toContain('$("toggle-voice-summary").textContent = sentenceOf(voice.unsupported) ?? t("head.voice.tip");');
});

test("app.js blocks the toggle, the typed commands, the /옵션 line and the slash menu by the sentence of the setting answer, and opens them when an answer has none", async () => {
	const app = await read("../../web/app.js");
	const readSetting = between(app, "async function readVoiceSetting() {", "async function setVoiceEnabled");
	expect(readSetting).toContain("if (read !== voice.reads) return;");
	// Only an answer changes it: a failed read (null) keeps the block, and an answer without the sentence ends it without a reload.
	expect(readSetting).toContain("if (body !== null) {\n\t\tvoice.unsupported = voiceUnsupportedFrom(body);\n\t\trenderVoiceToggle();\n\t\tif (!slash.el.hidden) renderSlashMenu();\n\t}");
	expect(readSetting).toContain("await applyVoiceSetting(voiceEnabledFrom(body));");
	const toggle = between(app, "function renderVoiceToggle() {", "\n}");
	expect(toggle).toContain("voiceBlock.render(voice.unsupported);");
	const mount = between(app, "const voiceBlock = mountVoiceBlock({", "function renderVoiceToggle() {");
	expect(mount).toContain('doc: document, toggle: voiceButton, why: $("voice-why"), note: voiceNote,');
	// Under the whole row, so the note covers neither the switch nor what it says, however the row wraps.
	expect(mount).toContain('bottom: $("toggle-voice-row").getBoundingClientRect().bottom');
	expect(mount).toContain('window.addEventListener("resize", () => voiceBlock.close());');
	const option = between(app, "async function applyOptionCommand(command) {", 'if (command.kind === "readFull")');
	expect(option).toContain("const unsupported = unsupportedReply(command, voice.unsupported);");
	const refused = option.indexOf("systemLine(unsupported);");
	expect(refused).toBeGreaterThan(-1);
	expect(refused).toBeLessThan(option.indexOf("if (needsVoice(command) && !voice.enabled) {"));
	expect(app).toContain("systemLine(sentenceOf(voice.unsupported) ?? optionStatusLine(voice.enabled, { tts: tts.enabled, wake: Boolean(wake.vad), clap: Boolean(clap.ctx) }));");
	expect(app).toContain("supportedCommands(visibleCommands(WEB_COMMANDS, voice.enabled), voice.unsupported)");
	expect(between(app, "async function setVoiceEnabled(enabled) {", "voiceButton.onclick")).toContain("if (!res.ok) throw new Error(refusalText(res.status, body));");
});

test("the blocked toggle says the gateway's sentence in the page's language, also after the language changes", () => {
	const r = blockRig(voice);
	r.block.render(SENTENCE);
	expect(r.state().text).toBe(SENTENCE.ko);
	expect(voice.voiceBlockView(SENTENCE)).toEqual({ disabled: true, reason: SENTENCE.ko });
	r.why.click();
	setLanguage("en");
	// app.js draws the toggle again on a language change (rerenderLanguage calls renderVoiceToggle).
	r.block.render(SENTENCE);
	expect([r.state().text, r.state().note, r.state().placed]).toEqual([SENTENCE.en, "shown", 2]);
	expect(voice.voiceBlockView(SENTENCE)).toEqual({ disabled: true, reason: SENTENCE.en });
});

test("typed /voice on, /tts on, /wake on, /clap on, /read and their Korean forms are answered with the gateway's sentence where voice cannot run", () => {
	for (const text of ["/voice on", "voice off", "voice 켜줘", "/tts on", "tts off", "/wake on", "/clap on", "/read", "음성 답변 켜줘", "호출어 켜줘", "박수 감지 켜줘", "전체 읽어줘", "귀 닫아"]) {
		expect(voice.unsupportedReply(parseOptionCommand(text), SENTENCE), text).toBe(SENTENCE.ko);
		expect(voice.unsupportedReply(parseOptionCommand(text), null), text).toBeNull();
	}
	// The others go on: /옵션 then says the sentence as its line (app.js), and an ordinary message is the model's.
	for (const text of ["/옵션", "/options", "/기기", "/기기 삭제 2", "음성 답변 켜는 방법 알려줘"]) expect(voice.unsupportedReply(parseOptionCommand(text), SENTENCE), text).toBeNull();
});

test("where voice cannot run the slash menu offers neither voice on nor voice off, and offers them again without the sentence", () => {
	const names = (unsupported: typeof SENTENCE | null) => voice.supportedCommands(visibleCommands(WEB_COMMANDS as { name: string }[], false), unsupported).map((c) => c.name);
	expect(names(SENTENCE)).toEqual(["옵션", "기기", "기기 삭제"]);
	expect(names(null)).toEqual(["voice on", "voice off", "옵션", "기기", "기기 삭제"]);
});

// The guards also run in the mutation run, where the language is the default (en); here the Korean tests set ko.
beforeEach(() => setLanguage("ko"));
const modules = await load("", new URL("../..", import.meta.url).pathname);
for (const guard of GUARDS) test(`guard: ${guard.name}`, () => { setLanguage("en"); return guard.run(modules); });
