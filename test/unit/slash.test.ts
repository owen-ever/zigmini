import { expect, test } from "bun:test";
// @ts-expect-error plain browser module without type declarations
import { commandInsertText, filterCommands, slashQuery, WEB_COMMANDS } from "../../web/slash.js";

const OMO = [
	{ name: "skill:ulw-plan", description: "Explore-first planning consultant", source: "skill" },
	{ name: "skill:ulw-loop", description: "A goal-like loop", source: "skill" },
	{ name: "skill:debugging", description: "hypothesis-driven debugging loop", source: "skill" },
	{ name: "tasks", description: "List child tasks", source: "extension" },
];

test("the menu query is the command name typed after a leading slash", () => {
	expect(slashQuery("/")).toBe("");
	expect(slashQuery("/ulw")).toBe("ulw");
	expect(slashQuery("/skill:ulw-plan 계획 세워줘")).toBeNull();
	expect(slashQuery("안녕 /ulw")).toBeNull();
	expect(slashQuery("")).toBeNull();
});

test("skills match without the skill: prefix, and prefix matches outrank description matches", () => {
	const names = (q: string) => filterCommands([...OMO, ...WEB_COMMANDS], q).map((c: { name: string }) => c.name);
	expect(names("ulw")).toEqual(["skill:ulw-loop", "skill:ulw-plan"]);
	expect(names("loop")).toEqual(["skill:ulw-loop", "skill:debugging"]);
	expect(names("tts")).toEqual(["tts off", "tts on"]);
	expect(names("없는명령")).toEqual([]);
	expect(names("").slice(0, 3)).toEqual(["skill:debugging", "skill:ulw-loop", "skill:ulw-plan"]);
});

test("picking a command leaves room for arguments unless it is a complete web Zig command", () => {
	expect(commandInsertText(OMO[0])).toBe("/skill:ulw-plan ");
	expect(commandInsertText(OMO[3])).toBe("/tasks ");
	expect(commandInsertText({ name: "tts on", description: "", source: "web" })).toBe("/tts on");
	expect(commandInsertText({ name: "기기 삭제", description: "", source: "web" })).toBe("/기기 삭제 ");
});
