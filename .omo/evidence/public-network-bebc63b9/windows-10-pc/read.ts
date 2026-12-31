// Work bebc63b9: the product's own reading of the Windows firewall on a real Windows 10, reads only. Opening the approval window throws.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { handleAccessApi } from "./src/cli/access.ts";
import * as product from "./src/cli/firewall.ts";
import * as others from "./src/cli/firewall-others.ts";

const home = join(import.meta.dir, "home");
mkdirSync(join(home, "run"), { recursive: true });
writeFileSync(join(home, "language"), "ko\n");
const seen: string[] = [];
const real = product.systemFirewallDeps(join(home, "run"));
const deps = {
	...real,
	open: () => { throw new Error("no_approval_window_here"); },
	run: async (command: readonly string[], limit?: number) => {
		if (/RunAs|add rule|delete rule/.test(command.join(" "))) throw new Error("reads_only");
		const from = performance.now(), answer = await real.run(command, limit);
		seen.push(`${Math.round(performance.now() - from)} ms, exit ${answer.code}: ${command[0]!.split("\\").at(-1)} -> ${/netsh/.test(command[0]!) ? "" : JSON.stringify(answer.stdout)}`);
		return answer;
	},
};
const show = (name: string, value: unknown) => {
	console.log(`${name}: ${JSON.stringify(value)}`);
	for (const line of seen.splice(0)) console.log(`    ${line}`);
};
console.log(`platform ${process.platform} ${process.arch}, bun ${Bun.version}`);
show("readFirewall, zigmini's rules", await product.readFirewall(deps));
show("firewallRules, zigmini's rules (netsh)", await product.firewallRules(deps));
show("readFirewall, two rules that are there", await others.readFirewall(deps));
show("firewallRules, two rules that are there (netsh)", await others.firewallRules(deps));
const access = (body?: object) => handleAccessApi(new Request("http://127.0.0.1:1/api/access", body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }), {
	home, webPort: 1, appPort: 8701, defaultAppPort: 8701, tlsPort: () => 8702, openPorts: () => null, restart: async () => null, ping: async () => ({ ok: true }), tailscale: () => null,
	network: { defaultInterface: () => null, interfaces: () => ({}) },
	firewall: { deps, ports: () => [8702], held: () => false, appPortOpen: () => false },
}).then(async (answer) => ({ status: answer.status, ...await answer.json() as object }));
show("GET /api/access without a choice", await access());
writeFileSync(join(home, "access.json"), JSON.stringify({ choice: "lan", url: "http://192.0.2.5:8701" }));
show("GET /api/access with home Wi-Fi", await access());
show("POST publicNetwork true", await access({ publicNetwork: true }));
show("POST publicNetwork false", await access({ publicNetwork: false }));
