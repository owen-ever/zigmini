import { expect, test } from "bun:test";
import { parseOptionCommand } from "../../web/commands.js";
import * as version from "../../src/version.ts";
import * as usage from "../../src/usage.ts";
import * as compact from "../../src/compact.ts";
import * as text from "../../src/server-text.ts";
import { GUARDS } from "./commands-text.guards.ts";

test("parseOptionCommand turns short on/off phrases into option changes", () => {
	expect(parseOptionCommand("음성 답변 모드 활성화")).toEqual({ kind: "set", option: "tts", value: true });
	expect(parseOptionCommand("음성 답변 꺼 줘.")).toEqual({ kind: "set", option: "tts", value: false });
	expect(parseOptionCommand("/tts on")).toEqual({ kind: "set", option: "tts", value: true });
	expect(parseOptionCommand("호출어 켜줘")).toEqual({ kind: "set", option: "wake", value: true });
	expect(parseOptionCommand("호출어 대기 비활성화")).toEqual({ kind: "set", option: "wake", value: false });
	expect(parseOptionCommand("/wake off")).toEqual({ kind: "set", option: "wake", value: false });
	expect(parseOptionCommand("/옵션")).toEqual({ kind: "status" });
	expect(parseOptionCommand("박수 감지 켜줘")).toEqual({ kind: "set", option: "clap", value: true });
	expect(parseOptionCommand("/clap off")).toEqual({ kind: "set", option: "clap", value: false });
	expect(parseOptionCommand("귀 닫아.")).toEqual({ kind: "set", option: "wake", value: false });
	expect(parseOptionCommand("귀 닫아줘")).toEqual({ kind: "set", option: "wake", value: false });
	expect(parseOptionCommand("/기기")).toEqual({ kind: "devices" });
	expect(parseOptionCommand("/기기 삭제 2")).toEqual({ kind: "deviceDelete", index: 2 });
	expect(parseOptionCommand("전체 읽어줘.")).toEqual({ kind: "readFull" });
	expect(parseOptionCommand("/read")).toEqual({ kind: "readFull" });
});

test("parseOptionCommand leaves ordinary messages for the model", () => {
	expect(parseOptionCommand("음성 답변 켜는 방법 알려줘")).toBeNull();
	expect(parseOptionCommand("호출어가 왜 안 되지?")).toBeNull();
	expect(parseOptionCommand("오늘 일정 알려줘")).toBeNull();
});

for (const guard of GUARDS) test(`gateway command text guard: ${guard.name}`, () => guard.run({ version, usage, compact, text }));
