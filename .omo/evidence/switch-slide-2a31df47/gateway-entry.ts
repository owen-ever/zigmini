// Work 2a31df47, the switches that slide: where the gateway of the browser checks starts. It tells in which home, with which Bun
// folder, on which port and under which service names it runs, and refuses to start where one of them is the installed
// gateway's. Then it runs this branch's gateway with the agent lock open (test/fixtures/agent-open-gateway.ts). qa-host.ts
// starts it as a process of its own, with the fixture's fake model only.
import { userInfo } from "node:os";
import { join } from "node:path";

const account = userInfo().homedir;
const installed = {
	ZIGMINI_HOME: join(account, ".zigmini"), ZGW_HOME: join(account, ".zigmini"), BUN_INSTALL: join(account, ".bun"),
	ZGW_PORT: "8700", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini",
};
type Name = keyof typeof installed;
const names = Object.keys(installed) as Name[];
const mine = Object.fromEntries(names.map((name) => [name, process.env[name] ?? ""])) as Record<Name, string>;
/** A folder is the installed one's also when it lies inside it. */
const folders: readonly Name[] = ["ZIGMINI_HOME", "ZGW_HOME", "BUN_INSTALL"];
const refused = names.filter((name) => mine[name] === "" || mine[name] === installed[name] || (folders.includes(name) && mine[name].startsWith(`${installed[name]}/`)));
console.log(`QA_ISOLATION ${JSON.stringify(mine).replaceAll(account, "~")} refused=${JSON.stringify(refused)}`);
if (refused.length > 0) process.exit(64);
await import("../../../test/fixtures/agent-open-gateway.ts");
