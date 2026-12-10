/**
 * Agent isolation todo 20: a fake official Aside CLI for the real-engine Aside contracts (test/contract/agent-tool-aside-hold.contract.test.ts).
 *
 * `aside account status` answers what the test's control server says (the test can hold that answer). `aside repl --account <id>` is one
 * persistent process: it reads the adapter's stdin lines, decodes each script and runs it unchanged on the simulated browser
 * (test/fixtures/aside-browser-sim.ts). The test's control server (ZGW_FAKE_ASIDE_CONTROL) gives the open tabs, changes the browser at
 * the hook points it asks for, and receives every page-side effect. No real browser, network service or credential is used.
 */
import { AsideBrowserSim, type SimBody, type SimTab } from "./aside-browser-sim.ts";

export type SimMutation =
	| { readonly op: "set"; readonly id: string; readonly tab: Partial<SimTab> }
	| { readonly op: "add"; readonly id: string; readonly tab: SimTab }
	| { readonly op: "navigate"; readonly id: string; readonly url: string };

export interface SimHookCall {
	readonly point: "beforeScript" | "duringOpen" | "afterScript";
	readonly body?: SimBody;
	readonly values?: Record<string, unknown>;
	readonly process: number;
}

/** The template a script came from, by markers present in every adapter version of it. */
export function scriptBody(script: string): SimBody {
	if (script.includes("done({ tabs:")) return "list_tabs";
	if (script.includes("openTab(A.url)")) return "open_owned";
	if (script.includes("await closeTab(p);\n  done({ pre, closed:")) return "close_owned";
	if (script.includes("p.goto(A.url)")) return "navigate_owned";
	if (script.includes("el.click()")) return "act";
	if (script.includes("p.screenshot(")) return "screenshot";
	return "read";
}

async function main(): Promise<void> {
	const control = process.env.ZGW_FAKE_ASIDE_CONTROL;
	if (!control) process.exit(8);
	const [command, sub] = process.argv.slice(2);
	if (command === "account" && sub === "status") {
		console.log(await (await fetch(`${control}/account`)).text());
		process.exit(0);
	}
	if (command !== "repl") process.exit(9);
	const setup = await (await fetch(`${control}/tabs`)).json() as { tabs: Record<string, SimTab>; openPage: AsideBrowserSim["openPage"] };
	const sim = new AsideBrowserSim(new Map(Object.entries(setup.tabs)));
	sim.openPage = setup.openPage;
	const hook = async (call: Omit<SimHookCall, "process">) => {
		const response = await fetch(`${control}/hook`, { method: "POST", body: JSON.stringify({ ...call, process: process.pid }) });
		for (const change of await response.json() as SimMutation[]) {
			if (change.op === "set") Object.assign(sim.tabs.get(change.id) as SimTab, change.tab);
			if (change.op === "add") sim.tabs.set(change.id, change.tab);
			if (change.op === "navigate") sim.navigate(change.id, change.url);
		}
	};
	sim.hooks = { beforeScript: (body, values) => hook({ point: "beforeScript", body, values }), duringOpen: () => hook({ point: "duringOpen" }),
		afterScript: (body, values) => hook({ point: "afterScript", body, values }) };
	const sent = { dom: 0, actions: 0, navigations: 0, opened: 0, closed: 0 };
	for await (const line of console) {
		const b64 = /Buffer\.from\("([^"]+)", "base64"\)/.exec(line)?.[1];
		if (!b64) continue;
		const code = Buffer.from(b64, "base64").toString("utf8");
		const seq = /"ZGW_ASIDE_END " \+ (\d+)/.exec(code)?.[1];
		const script = code.slice("try {\n".length, code.lastIndexOf("\n} catch (error)"));
		const values = JSON.parse(/^const A = (.*);$/m.exec(script)?.[1] ?? "{}") as Record<string, unknown>;
		const printed = await sim.run(script, scriptBody(script), values, process.pid);
		const delta = Object.fromEntries(Object.entries(sent).map(([key, from]) => [key, sim.events[key as keyof typeof sent].slice(from)]));
		for (const key of Object.keys(sent) as (keyof typeof sent)[]) sent[key] = sim.events[key].length;
		await fetch(`${control}/events`, { method: "POST", body: JSON.stringify(delta) });
		for (const out of printed) console.log(out);
		console.log(`ZGW_ASIDE_END ${seq}`);
	}
}

if (import.meta.main) await main();
