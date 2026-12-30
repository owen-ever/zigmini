// Work 2a31df47, the switches that slide: the tabs of these checks that are still open in Aside, and with "close" their end.
//   {"cmd": ["bun", ".omo/evidence/switch-slide-2a31df47/tabs.ts", "[close]"]}
// A tab is one of these checks when its address is the checks' own gateway (QA_WEB_URL): no other work opens that address.
import { WEB } from "./browser.ts";

const close = process.argv[2] === "close";
const code = `
const web = ${JSON.stringify(WEB)};
const open = (await listBrowserTabs()).filter((each) => each.url.startsWith(web));
console.log("OWN_TABS " + JSON.stringify(open.map((each) => ({ targetId: each.targetId, url: each.url }))));
${close ? `for (const each of open) { const page = await attachBrowserTab(each.targetId); await closeTab(page); }
console.log("OWN_TABS_LEFT " + (await listBrowserTabs()).filter((each) => each.url.startsWith(web)).length);` : ""}
`;
const child = Bun.spawn([Bun.which("aside") ?? "aside", "repl", code], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
const [out, exit] = [await new Response(child.stdout).text(), await child.exited];
console.log(out.split("\n").filter((line) => line.startsWith("OWN_TABS")).join("\n") || out.slice(0, 600));
process.exit(exit);
