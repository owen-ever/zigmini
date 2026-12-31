import { expect, test } from "bun:test";
import { join } from "node:path";
import { copySelectionText } from "../../web/autocopy.js";
import { GUARDS, load } from "./autocopy-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);

for (const guard of GUARDS) test(`auto copy guard: ${guard.name}`, () => guard.run(modules));

test("copying uses the Clipboard API, falls back to the selection copy, and reports a failure", async () => {
	const written: string[] = [];
	let legacy = 0;
	const execCopy = (result: boolean) => () => { legacy++; return result; };

	expect(await copySelectionText("a", { clipboard: { writeText: async (t) => { written.push(t); } }, execCopy: execCopy(true) })).toBe(true);
	expect(written).toEqual(["a"]);
	expect(legacy).toBe(0);

	expect(await copySelectionText("b", { clipboard: undefined, execCopy: execCopy(true) })).toBe(true);
	expect(await copySelectionText("c", { clipboard: { writeText: () => Promise.reject(new Error("NotAllowedError")) }, execCopy: execCopy(true) })).toBe(true);
	expect(legacy).toBe(2);

	expect(await copySelectionText("d", { clipboard: { writeText: () => Promise.reject(new Error("denied")) }, execCopy: execCopy(false) })).toBe(false);
	expect(await copySelectionText("e", { clipboard: undefined, execCopy: () => { throw new Error("unsupported"); } })).toBe(false);
});
