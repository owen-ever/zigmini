import { afterEach, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { iconFileProblem, ICON_MAX_BYTES } from "../../web/agent-icon.js";
import * as commands from "../../web/commands.js";
import { setLanguage } from "../../web/i18n.js";
import * as i18n from "../../web/i18n.js";
import * as lastsent from "../../web/lastsent.js";
import * as notifications from "../../web/notifications.js";
import { DEFAULT_AGENT_NAME, DEFAULT_NICKNAME, normalizeAgentName, normalizeNickname, readAgentName } from "../../web/profile.js";
import * as voice from "../../web/voice.js";
import * as wake from "../../web/wake.js";
import * as workid from "../../web/workid.js";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { GUARDS } from "./web-i18n-c.guards.ts";

// English/Korean text of the web modules commands, voice, agent-icon, boot, profile, lastsent, wake, notifications,
// diagram and workid (improvement af188563). activity.js and workstatus-gl.js show no text of their own.

const modules = { commands, wake, lastsent, workid, voice, notifications, i18n };
const AREAS = ["commands", "voice", "agent-icon", "boot", "profile", "lastsent", "wake", "notifications", "diagram", "workid"];

afterEach(() => setLanguage("en"));

for (const guard of GUARDS) test(`web i18n guard: ${guard.name}`, () => guard.run(modules));

test("the dictionaries of these modules have the same keys, no blank text and the same placeholders in en and ko", async () => {
	for (const area of AREAS) {
		const dict = (await import(join(import.meta.dir, "../../web/i18n", `${area}.js`))).default as Record<"en" | "ko", Record<string, string>>;
		expect(dictionaryProblems(dict), area).toEqual([]);
		for (const key of Object.keys(dict.en)) {
			const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
			expect(names(dict.ko[key]!), `${area}:${key}`).toEqual(names(dict.en[key]!));
		}
	}
	expect(readdirSync(join(import.meta.dir, "../../web/i18n")).filter((name) => AREAS.includes(name.replace(/\.js$/, ""))).length).toBe(AREAS.length);
});

test("the icon editor refuses a wrong file in the UI language", () => {
	setLanguage("en");
	expect(iconFileProblem({ type: "image/gif", size: 10 })).toBe("Only PNG, JPEG and WebP images can be used.");
	expect(iconFileProblem({ type: "image/png", size: ICON_MAX_BYTES + 1 })).toBe("The image is larger than 1 MB. Choose a smaller image.");
	expect(iconFileProblem({ type: "image/png", size: 10 })).toBeNull();
	setLanguage("ko");
	expect(iconFileProblem({ type: "image/gif", size: 10 })).toBe("PNG, JPEG, WebP 이미지만 쓸 수 있습니다.");
	expect(iconFileProblem({ type: "image/png", size: ICON_MAX_BYTES + 1 })).toBe("이미지가 1MB보다 큽니다. 더 작은 이미지를 고르세요.");
});

test("blank names and built-in defaults become the default of the UI language", () => {
	setLanguage("en");
	expect(DEFAULT_NICKNAME).toBe("Me");
	expect(normalizeNickname("   ")).toBe("Me");
	setLanguage("ko");
	expect(DEFAULT_NICKNAME).toBe("나");
	expect(normalizeNickname("")).toBe("나");
	for (const [lang, agent] of [["en", "Zig"], ["ko", "지그"]] as const) {
		setLanguage(lang);
		expect(DEFAULT_AGENT_NAME).toBe(agent);
		expect(normalizeAgentName(" ")).toBe(agent);
		expect(readAgentName({ getItem: () => null })).toBe(agent);
		expect(readAgentName({ getItem: () => "지그" })).toBe("지그");
		expect(readAgentName({ getItem: () => "Zig" })).toBe("Zig");
		expect(normalizeNickname("Me")).toBe(lang === "en" ? "Me" : "나");
	}
});

test("the notification status line follows the UI language while saving, waiting and checking", async () => {
	const lines: Record<string, string[]> = { en: [], ko: [] };
	for (const lang of ["en", "ko"]) {
		setLanguage(lang);
		const choice = { value: "", disabled: false, onchange: null as unknown };
		const status = { textContent: "", classList: { toggle: () => {} } };
		const controller = notifications.setupNotificationSettings({ choice, status } as never, async () => new Promise(() => {}));
		lines[lang]!.push(status.textContent);
		void controller.connect();
		lines[lang]!.push(status.textContent);
		controller.disconnect();
		lines[lang]!.push(status.textContent);
	}
	expect(lines.en).toEqual(["Waiting for the gateway connection.", "Checking the notification setting…", "Waiting for the gateway connection."]);
	expect(lines.ko).toEqual(["게이트웨이 연결을 기다립니다.", "알림 설정 확인 중…", "게이트웨이 연결을 기다립니다."]);
});
