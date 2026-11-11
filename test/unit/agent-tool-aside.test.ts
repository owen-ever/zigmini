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
	expect(s.fake.calls[0]?.argv).toEqual(["repl", "--account", "acct-1"]);
});

test("an injected one-shot runner gets the script as the last argv item and a failing exit is aside_failed", async () => {
	const seen: (readonly string[])[] = [];
	const registry = new targets.AsideTargetRegistry();
	const adapter = new aside.AsideAdapter({ registry, tickets: new targets.ActionTickets(), host: "local", gatewayOrigins: [], confirmedAccount: async () => "acct-1",
		authorize: () => true, bin: "/x/aside", exists: () => true, run: async (_bin, argv) => { seen.push(argv); return { code: 1, stdout: "" }; } });
	const target = registry.designate({ host: "local", account: "acct-1", targetId: "T1", url: "https://a.example/", agentId: "a1", incarnation: 1, selectionSeq: 1, gatewayOrigins: [] });
	if ("refused" in target) throw new Error(target.refused);
	expect(await adapter.invoke({ agentId: "a1", incarnation: 1 }, { operation: "read", targetHandle: target.handle })).toEqual({ ok: false, refused: "aside_failed", targetHandle: target.handle });
	expect(seen.map((argv) => argv.slice(0, 3))).toEqual([["repl", "--account", "acct-1"]]);
	expect(seen[0]?.[3]).toBe(aside.asideScript("read", { targetId: "T1", limit: 20_000 }));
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
