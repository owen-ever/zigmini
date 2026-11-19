import { expect, test } from "bun:test";
import { join } from "node:path";
import { messageReceiptId, originalInput, originalInputProtected, validOriginalInput, workCommandReceiptId } from "../../src/engine/original-input.ts";
import { GUARDS, load } from "./compaction-original-input.guards.ts";

// Mutation sentinels: the same guards the mutation runner applies to code mutants of the changed files.
for (const guard of GUARDS) test(`bug 357 original input: ${guard.name}`, async () =>
	guard.run(await load(join(import.meta.dir, "../../src"))), 20_000);

test("a receipt copies the accepted text byte for byte and freezes its blocks", () => {
	const text = "  한글 \u00a0tab\tCRLF\r\n<task-intent>{\"x\":1}</task-intent>  ";
	const receipt = originalInput({ inputId: "in-1", origin: "human", receiptId: messageReceiptId(7), text });
	expect(receipt).toEqual({ version: 1, inputId: "in-1", origin: "human", receiptId: "zgw:message:7", textBlocks: [text] });
	expect(Object.isFrozen(receipt?.textBlocks)).toBe(true);
	expect(originalInput({ inputId: "in-2", origin: "delegated", receiptId: workCommandReceiptId("c-1"), text: "" })).toBeNull();
});

test("the engine contract rejects a receipt whose id differs from clientInputId or whose shape is wrong", () => {
	const receipt = { version: 1, inputId: "in-1", origin: "delegated", receiptId: "zgw:work-command:c", textBlocks: ["a"] };
	expect(validOriginalInput(receipt, "in-1")).toBe(true);
	expect(validOriginalInput(receipt, "in-2")).toBe(false);
	expect(validOriginalInput({ ...receipt, origin: "tool" }, "in-1")).toBe(false);
	expect(validOriginalInput({ ...receipt, textBlocks: [] }, "in-1")).toBe(false);
	expect(validOriginalInput({ ...receipt, textBlocks: [1] }, "in-1")).toBe(false);
	expect(validOriginalInput({ ...receipt, version: 2 }, "in-1")).toBe(false);
	expect(() => originalInput({ inputId: "", origin: "human", receiptId: "r", text: "a" })).toThrow("original_input_invalid");
});

test("only exactly version 1 in session state proves support", () => {
	expect(originalInputProtected({ originalInputProtectionVersion: 1 })).toBe(true);
	for (const state of [{}, null, undefined, { originalInputProtectionVersion: 2 }, { originalInputProtectionVersion: "1" }, { originalInputProtectionVersion: true }]) {
		expect(originalInputProtected(state)).toBe(false);
	}
});
