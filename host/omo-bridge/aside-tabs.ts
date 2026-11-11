import { asideBin } from "./agent-aside.ts";
import { asideAccount } from "./agent-aside-tool.ts";

// 294 D4: the bridge answers the gateway's `zgw_aside_tabs` with the tab list for the owner's picker. It runs the official
// CLI for listing only (fixed script, argv, no shell); no agent session is involved and no tab is opened or changed.

export const TABS_PREFIX = "ZGW_ASIDE_TABS ";
const TABS_SCRIPT = `const tabs = await listBrowserTabs(); console.log(${JSON.stringify(TABS_PREFIX)} + JSON.stringify(tabs.map((t) => ({ targetId: String(t.targetId), url: String(t.url), title: String(t.title ?? "") }))));`;
const LIST_TIMEOUT_MS = 60_000;

export interface AsideTab { readonly targetId: string; readonly url: string; readonly title: string }
export type TabsRunner = (bin: string, argv: readonly string[]) => Promise<{ code: number; stdout: string }>;

const runTabs: TabsRunner = async (bin, argv) => {
	const child = Bun.spawn([bin, ...argv], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: LIST_TIMEOUT_MS });
	const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
	return { code, stdout };
};

/** The last prefixed line of the listing; anything that is not a list of string-identified tabs is invalid. */
export function parseAsideTabs(stdout: string): AsideTab[] | null {
	const line = stdout.split("\n").map((entry) => entry.replace(/\u001b\[[0-9;]*m/g, "").trim()).reverse().find((entry) => entry.startsWith(TABS_PREFIX)) ?? "";
	let value: unknown;
	try { value = JSON.parse(line.slice(TABS_PREFIX.length)); } catch { return null; }
	if (!Array.isArray(value)) return null;
	return value.filter((tab): tab is AsideTab => typeof tab?.targetId === "string" && tab.targetId !== "" && typeof tab.url === "string")
		.map((tab) => ({ targetId: tab.targetId, url: tab.url, title: typeof tab.title === "string" ? tab.title : "" }));
}

/** No confirmed account means no listing (the picker answers target_identity_unclear); a failed CLI run is an error. */
export async function listAsideTabs(deps: { bin?: string; run?: TabsRunner; account?: (bin: string) => Promise<string | null> } = {}):
	Promise<{ account: string | null; tabs: AsideTab[] }> {
	const bin = deps.bin ?? asideBin();
	const account = await (deps.account ?? asideAccount)(bin);
	if (!account) return { account: null, tabs: [] };
	const result = await (deps.run ?? runTabs)(bin, ["repl", "--account", account, TABS_SCRIPT]);
	if (result.code !== 0) throw new Error("aside_failed");
	const tabs = parseAsideTabs(result.stdout);
	if (tabs === null) throw new Error("aside_output_invalid");
	return { account, tabs };
}
