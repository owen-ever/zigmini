import { afterEach, expect, test } from "bun:test";
import { loadConfig } from "../../src/config.ts";
import * as platform from "../../src/runtime/platform.ts";
import * as text from "../../src/server-text.ts";
import * as api from "../../src/voice-api.ts";
import * as setting from "../../src/voice-setting.ts";
import { GUARDS } from "./voice-setting.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`improvement 71 guard: ${guard.name}`, () => guard.run({ setting, api, text, platform }));

const saved = { file: process.env.ZGW_VOICE_SETTING_FILE, data: process.env.ZGW_DATA_DIR, home: process.env.ZIGMINI_HOME };
afterEach(() => {
	for (const [name, value] of [["ZGW_VOICE_SETTING_FILE", saved.file], ["ZGW_DATA_DIR", saved.data], ["ZIGMINI_HOME", saved.home]] as const) {
		if (value === undefined) delete process.env[name]; else process.env[name] = value;
	}
});

test("the voice setting file defaults to <data dir>/voice-setting", () => {
	delete process.env.ZGW_VOICE_SETTING_FILE;
	delete process.env.ZGW_DATA_DIR;
	process.env.ZIGMINI_HOME = "/nonexistent-zigmini-home";
	expect(loadConfig().voiceSettingFile).toBe("/nonexistent-zigmini-home/data/voice-setting");
	process.env.ZGW_DATA_DIR = "/data";
	expect(loadConfig().voiceSettingFile).toBe("/data/voice-setting");
});

test("ZGW_VOICE_SETTING_FILE overrides the voice setting file", () => {
	process.env.ZGW_DATA_DIR = "/data";
	process.env.ZGW_VOICE_SETTING_FILE = "/elsewhere/voice";
	expect(loadConfig().voiceSettingFile).toBe("/elsewhere/voice");
});
