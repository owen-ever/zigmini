import { expect, test } from "bun:test";
import { asciiJson } from "../../host/omo-bridge/ascii-json.ts";

test("bug 220: bridge wire JSON is ASCII-only and parses back to the same value", () => {
	const value = {
		type: "agent_end",
		text: `${"한글 메시지 😀 ".repeat(6000)}\ud800 end`,
		nested: [{ path: "~/작업", quote: "\"따옴표\" \\ 역슬래시" }],
	};
	const line = JSON.stringify(value);
	const wire = asciiJson(line);
	expect(Buffer.byteLength(line)).toBeGreaterThan(65_536);
	expect(/^[\x00-\x7f]*$/.test(wire)).toBe(true);
	expect(wire).toContain("\\ud83d\\ude00");
	expect(JSON.parse(wire)).toEqual(value);
	expect(asciiJson('{"a":"plain"}')).toBe('{"a":"plain"}');
});
