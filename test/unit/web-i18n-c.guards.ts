import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Commands from "../../web/commands.js";
import type * as I18n from "../../web/i18n.js";
import type * as Lastsent from "../../web/lastsent.js";
import type * as Notifications from "../../web/notifications.js";
import type * as Voice from "../../web/voice.js";
import type * as Wake from "../../web/wake.js";
import type * as WorkId from "../../web/workid.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the English/Korean text of the web modules commands, wake, lastsent, workid, voice and
// notifications (improvement af188563). The mutation run hands them the mutant's copy of each module and of web/i18n.js.

export interface Modules {
	readonly commands: typeof Commands;
	readonly wake: typeof Wake;
	readonly lastsent: typeof Lastsent;
	readonly workid: typeof WorkId;
	readonly voice: typeof Voice;
	readonly notifications: typeof Notifications;
	readonly i18n: typeof I18n;
}

const command = (m: Modules, text: string) => m.commands.parseOptionCommand(text);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "commands-understand-korean-and-english-in-any-ui-language", run: (m) => {
		for (const lang of ["en", "ko"]) {
			m.i18n.setLanguage(lang);
			deepStrictEqual(command(m, "음성 답변 모드 활성화"), { kind: "set", option: "tts", value: true });
			deepStrictEqual(command(m, "/tts on"), { kind: "set", option: "tts", value: true });
			deepStrictEqual(command(m, "tts=off"), { kind: "set", option: "tts", value: false });
			deepStrictEqual(command(m, "wake mode off"), { kind: "set", option: "wake", value: false });
			deepStrictEqual(command(m, "호출어 대기 비활성화"), { kind: "set", option: "wake", value: false });
			deepStrictEqual(command(m, "박수 감지를 켜줘"), { kind: "set", option: "clap", value: true });
			deepStrictEqual(command(m, "/clap on"), { kind: "set", option: "clap", value: true });
		}
	} },
	{ name: "commands-english-names-of-the-status-devices-and-read-commands", run: (m) => {
		deepStrictEqual(command(m, "/options"), { kind: "status" });
		deepStrictEqual(command(m, "/옵션"), { kind: "status" });
		deepStrictEqual(command(m, "/devices"), { kind: "devices" });
		deepStrictEqual(command(m, "/기기"), { kind: "devices" });
		deepStrictEqual(command(m, "/devices delete 3"), { kind: "deviceDelete", index: 3 });
		deepStrictEqual(command(m, "/기기 삭제 2"), { kind: "deviceDelete", index: 2 });
		deepStrictEqual(command(m, "/read"), { kind: "readFull" });
		deepStrictEqual(command(m, "전체 읽어줘."), { kind: "readFull" });
		deepStrictEqual(command(m, "/voice on"), { kind: "voice", value: true });
		deepStrictEqual(command(m, "voice 꺼줘"), { kind: "voice", value: false });
		deepStrictEqual(command(m, "/closeears"), { kind: "set", option: "wake", value: false });
		deepStrictEqual(command(m, "귀 닫아"), { kind: "set", option: "wake", value: false });
	} },
	{ name: "commands-leave-ordinary-chat-alone", run: (m) => {
		for (const text of ["devices", "options", "read", "tts how do I", "음성 답변 켜는 방법 알려줘", "호출어가 왜 안 되지?", "/devices delete", "/기기 삭제"]) {
			strictEqual(command(m, text), null, text);
		}
	} },
	{ name: "wake-and-cancel-words-work-in-both-languages", run: (m) => {
		deepStrictEqual(m.wake.matchWake("Hey, Zig. what's the weather?"), { command: "what's the weather?" });
		deepStrictEqual(m.wake.matchWake("헤이 지그, 오늘 일정 알려줘."), { command: "오늘 일정 알려줘." });
		strictEqual(m.wake.matchWake("what a day, hey zig said"), null);
		strictEqual(m.wake.isCancelWord("cancel!"), true);
		strictEqual(m.wake.isCancelWord("취소."), true);
		strictEqual(m.wake.isCancelWord("cancel it and redo"), false);
		strictEqual(m.wake.isCancelWord("취소하고 다시 해줘"), false);
	} },
	{ name: "triple-hey-needs-three-calls-in-either-language", run: (m) => {
		strictEqual(m.wake.isTripleHey("Hey hey hey"), true);
		strictEqual(m.wake.isTripleHey("헤이, 헤이, 헤이!"), true);
		strictEqual(m.wake.isTripleHey("hey hey"), false);
		strictEqual(m.wake.isTripleHey("hey hey hey zig"), false);
		strictEqual(m.wake.isTripleHey("hi hi hi"), false);
	} },
	{ name: "last-sent-strip-follows-the-ui-language", run: (m) => {
		const rec = { seq: 1, text: " hello ", images: 2, references: 3 };
		m.i18n.setLanguage("en");
		strictEqual(m.lastsent.lastSentLabel(rec), "[References: 3] [Images: 2] hello");
		strictEqual(m.lastsent.lastSentTooltip(rec), "[References: 3]\n[Images: 2]\nhello");
		m.i18n.setLanguage("ko");
		strictEqual(m.lastsent.lastSentLabel(rec), "[참조 3개] [이미지 2장] hello");
		strictEqual(m.lastsent.lastSentTooltip(rec), "[참조 3개]\n[이미지 2장]\nhello");
		strictEqual(m.lastsent.lastSentLabel({ seq: 1, text: "x", images: 0, references: 0 }), "x");
		strictEqual(m.lastsent.lastSentLabel(null), "");
		strictEqual(m.lastsent.lastSentTooltip(null), "");
	} },
	{ name: "work-id-copy-toast-follows-the-ui-language", run: (m) => {
		m.i18n.setLanguage("en");
		strictEqual(m.workid.ID_COPIED, "ID copied");
		strictEqual(m.workid.copyNotice({ id: "w1", ok: true }), "ID copied");
		strictEqual(m.workid.copyNotice({ id: "w1", ok: false }), "Copy failed: w1");
		m.i18n.setLanguage("ko");
		strictEqual(m.workid.ID_COPIED, "ID 복사함");
		strictEqual(m.workid.ID_COPY_FAILED, "복사 실패");
		strictEqual(m.workid.copyNotice({ id: "w1", ok: false }), "복사 실패: w1");
	} },
	{ name: "voice-texts-follow-the-ui-language", run: (m) => {
		const status = { installable: true, installed: false, estimateBytes: 8 * 1024 ** 3, progress: { state: "idle", index: 0, total: 5, message: "" } };
		m.i18n.setLanguage("en");
		deepStrictEqual(m.voice.voiceToggleView(true), { text: "Voice on", pressed: true });
		strictEqual(m.voice.VOICE_DISABLED_LINE, "Voice is off");
		strictEqual(m.voice.optionStatusLine(false, { tts: true, wake: true, clap: true }), m.voice.VOICE_OFF_STATUS_LINE);
		ok(m.voice.VOICE_OFF_STATUS_LINE.startsWith("Options: voice off"), m.voice.VOICE_OFF_STATUS_LINE);
		deepStrictEqual(m.voice.voiceInstallView(status), { hidden: false, text: "Install voice (about 8 GB)", disabled: false });
		deepStrictEqual(m.voice.voiceInstallView(null), { hidden: true, text: "", disabled: true });
		deepStrictEqual(m.voice.voiceInstallView({ installable: false }), { hidden: true, text: "", disabled: true });
		deepStrictEqual(m.voice.voiceInstallView({ installable: true, installed: true }), { hidden: true, text: "", disabled: true });
		m.i18n.setLanguage("ko");
		deepStrictEqual(m.voice.voiceToggleView(false), { text: "음성 꺼짐", pressed: false });
		strictEqual(m.voice.VOICE_DISABLED_LINE, "음성 기능이 꺼져 있습니다");
		ok(m.voice.VOICE_OFF_STATUS_LINE.startsWith("옵션: 음성 꺼짐"), m.voice.VOICE_OFF_STATUS_LINE);
		strictEqual(m.voice.voiceInstallView(status).text, "음성 설치 (약 8GB)");
	} },
	{ name: "voice-install-progress-and-retry-text", run: (m) => {
		const status = { installable: true, installed: false, estimateBytes: 8 * 1024 ** 3, progress: { state: "running", index: 3, total: 5, message: "deps" } };
		m.i18n.setLanguage("en");
		deepStrictEqual(m.voice.voiceInstallView(status), { hidden: false, text: "Installing voice 3/5: deps", disabled: true });
		deepStrictEqual(m.voice.voiceInstallView({ ...status, progress: { state: "failed" } }), { hidden: false, text: "Retry voice install (about 8 GB)", disabled: false });
		m.i18n.setLanguage("ko");
		strictEqual(m.voice.voiceInstallView(status).text, "음성 설치 중 3/5: deps");
		strictEqual(m.voice.voiceInstallView({ ...status, progress: { state: "failed" } }).text, "음성 설치 다시 시도 (약 8GB)");
		strictEqual(m.voice.optionStatusLine(true, { tts: true, wake: false, clap: true }), "옵션: 음성 켜짐 · 음성 답변 켜짐 · 호출어 꺼짐 · 박수 감지 켜짐");
		m.i18n.setLanguage("en");
		strictEqual(m.voice.optionStatusLine(true, { tts: true, wake: false, clap: true }), "Options: voice on · voice replies on · wake word off · clap detection on");
	} },
	{ name: "notification-errors-follow-the-ui-language-when-shown", run: async (m) => {
		m.i18n.setLanguage("en");
		const painted: { error: string }[] = [];
		const settings = m.notifications.createNotificationSettings(async () => { throw new Error("offline"); }, (view) => painted.push(view));
		await settings.connect();
		strictEqual(settings.view().error, "Could not load the notification setting. It retries when the connection comes back.");
		m.i18n.setLanguage("ko");
		strictEqual(settings.view().error, "알림 설정을 불러오지 못했습니다. 다시 연결하면 재시도합니다.");
		await settings.connect();
		strictEqual(settings.view().error, "알림 설정을 불러오지 못했습니다. 다시 연결하면 재시도합니다.");
		ok(painted.length > 0);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/commands.js", anchor: "export function parseOptionCommand" },
	{ file: "web/wake.js", anchor: "export function matchWake" },
	{ file: "web/wake.js", anchor: "export function isTripleHey" },
	{ file: "web/wake.js", anchor: "export function isCancelWord" },
	{ file: "web/lastsent.js", anchor: "export function lastSentLabel" },
	{ file: "web/lastsent.js", anchor: "export function lastSentTooltip" },
	{ file: "web/workid.js", anchor: "export function copyNotice" },
	{ file: "web/voice.js", anchor: "export function voiceToggleView" },
	{ file: "web/voice.js", anchor: "export function voiceInstallView" },
	{ file: "web/voice.js", anchor: "export function optionStatusLine" },
];

export const COPY: readonly string[] = [
	"web/commands.js", "web/wake.js", "web/lastsent.js", "web/sendmode.js", "web/workid.js", "web/voice.js", "web/notifications.js", "web/i18n.js",
	"web/i18n/commands.js", "web/i18n/wake.js", "web/i18n/lastsent.js", "web/i18n/workid.js", "web/i18n/voice.js", "web/i18n/notifications.js",
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = (name: string) => import(join(root, "web", name));
	return {
		commands: await web("commands.js"), wake: await web("wake.js"), lastsent: await web("lastsent.js"), workid: await web("workid.js"),
		voice: await web("voice.js"), notifications: await web("notifications.js"), i18n: await web("i18n.js"),
	};
};
