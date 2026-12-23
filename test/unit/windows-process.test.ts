import { expect, test } from "bun:test";
import { engineExecutable } from "../../src/engine/omo-ai.ts";
import { childEnv, endTree, taskkillCommand } from "../../src/runtime/windows-process.ts";

test("a new PATH replaces the Windows Path of the copied environment, and a Mac keeps both names", () => {
	expect(childEnv({ Path: "old", HOME: "h" }, { PATH: "new" }, "win32")).toEqual({ HOME: "h", PATH: "new" });
	expect(childEnv({ Path: "old", PATH: "mac" }, { PATH: "new" }, "darwin")).toEqual({ Path: "old", PATH: "new" });
});

test("taskkill ends the whole tree of one process by its fixed path", () => {
	expect(taskkillCommand(42, "D:\\Win")).toEqual(["D:\\Win\\System32\\taskkill.exe", "/PID", "42", "/T", "/F"]);
});

// The Mac path is written with the Mac's separator.
(process.platform === "win32" ? test.skip : test)("the engine starts from its link on a Mac and from its script on Windows", () => {
	expect(engineExecutable("/e", "darwin")).toBe("/e/node_modules/.bin/omo");
	expect(engineExecutable("/e", "win32").replaceAll("\\", "/")).toBe("/e/node_modules/omo-ai/bin/omo.js");
});

test("ending a process that is already gone is not an error", () => {
	expect(() => endTree(4_000_000, { run: () => 1 })).not.toThrow();
});
