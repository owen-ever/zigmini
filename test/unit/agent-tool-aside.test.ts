import { expect, test } from "bun:test";
import * as aside from "../../host/omo-bridge/agent-aside.ts";
import * as targets from "../../src/agent/aside-targets.ts";
import { GUARDS, setup } from "./agent-tool-aside.guards.ts";

const modules = { targets, aside };
for (const guard of GUARDS) test(`agent tool aside guard: ${guard.name}`, () => guard.run(modules));

test("model values stay inside the JSON literal of a fixed template", () => {
	const url = "https://a.example/\"; await fetch('x'); //\n</script>";
	const script = aside.asideScript("navigate_owned", { targetId: "T1", url });
	const head = script.slice(0, script.indexOf("\n"));
	expect(JSON.parse(head.slice("const A = ".length, -1))).toEqual({ targetId: "T1", url });
	expect(script.slice(head.length)).toBe(aside.asideScript("navigate_owned", {}).slice(aside.asideScript("navigate_owned", {}).indexOf("\n")));
});

test("the CLI path is absolute under the home folder and argv has no shell", async () => {
	expect(aside.asideBin("/h")).toBe("/h/.local/bin/aside");
	const s = setup(modules);
	const target = s.designate();
	await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle });
	expect(s.fake.calls[0]?.argv.slice(0, 3)).toEqual(["repl", "--account", "acct-1"]);
});

test("a long page is returned as an explicit partial range", async () => {
	const s = setup(modules);
	const target = s.designate();
	const tab = s.fake.tabs.get("T1");
	if (!tab) throw new Error("tab");
	tab.text = "x".repeat(30_000);
	const res = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Record<string, unknown>;
	expect(res.complete).toBe(false);
	expect(res.range).toEqual({ start: 0, end: 20_000, total: 30_000 });
	expect(s.fake.calls[0]?.values.limit).toBe(20_000);
});
