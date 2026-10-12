import { expect, test } from "bun:test";
import { sourceContext } from "../../web/decisions.js";

test("web inbox reads the quoted chat context and skips malformed entries", () => {
	const good = { seq: 5, role: "assistant", text: "실행할까요?" } as const;
	const reply = { seq: 6, role: "user", text: "응" } as const;
	expect(sourceContext({ sourceReferences: [good, reply] })).toEqual([good, reply]);
	expect(sourceContext({ sourceReferences: [{ seq: 0, role: "user", text: "x" }, { seq: 1, role: "system", text: "x" }, { seq: 2, role: "user" }, null] })).toEqual([]);
	expect(sourceContext({ title: "older payload" })).toEqual([]);
	expect(sourceContext(null)).toEqual([]);
});

test("web inbox item shows the context beside the existing direct-input answer fields", async () => {
	const app = await Bun.file(new URL("../../web/app.js", import.meta.url)).text();
	const item = app.slice(app.indexOf("function renderInboxItem("));
	expect(item.indexOf("renderSourceContext(payload)")).toBeGreaterThan(-1);
	expect(item.indexOf("renderSourceContext(payload)")).toBeLessThan(item.indexOf("renderAnswerFields("));
	expect(app).toContain("make(\"details\", \"inbox-context\")");
});
