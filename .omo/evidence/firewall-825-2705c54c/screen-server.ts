// The settings screen over a pretended Windows PC (bug 825; made from the one of improvement 820). The page and /api/access are the real ones: web/ through the design
// preview (test/preview/pages-server.ts) and handleAccessApi of src/cli/access.ts. Only Windows is not: its firewall rules, its network
// types and its approval window are the variables below, and /qa/set and /qa/answer change them.
// Run from the repository: bun .omo/evidence/firewall-825-2705c54c/screen-server.ts <port> <folder for the pictures>   (127.0.0.1 only)
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleAccessApi, readAccess } from "../../../src/cli/access.ts";
import { type FirewallDeps, firewallState, judgeFirewall } from "../../../src/cli/windows-firewall.ts";
import { type PhonePort, PhoneListeners, phonePorts, portNumbers, type SavedAccess } from "../../../src/phone-ports.ts";

const APP = 8701, TLS = 8702;
const home = mkdtempSync(join(tmpdir(), "zgw-2705c54c-screen-"));
process.on("exit", () => rmSync(home, { recursive: true, force: true }));
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => process.exit(0));
const address = [192, 168, 0, 10].join(".");

const pc = { on: 2, silent: false, rule: null as { networks: number; ports: string } | null, publicPort: null as string | null, asking: null as { pid: number; command: readonly string[] } | null };
const commands: string[] = [];
let pid = 100;
const firewall: FirewallDeps = {
	platform: "win32", systemRoot: "C:\\Windows", askFile: join(home, "firewall-ask"), sleep: Bun.sleep,
	alive: (of) => pc.asking?.pid === of,
	open: (command) => {
		commands.push(command.slice(2).join(" "));
		pc.asking = { pid: ++pid, command };
		return pid;
	},
	run: async (command) => {
		const line = command.join(" ");
		if (line.includes("StartTime")) return pc.asking !== null && line.includes(`-Id ${pc.asking.pid} `) ? { code: 0, stdout: `start ${pc.asking.pid}\n` } : { code: 1, stdout: "" };
		if (pc.silent) return { code: 1, stdout: "" };
		return { code: 0, stdout: `${pc.on}${pc.rule === null ? "" : ` ${pc.rule.networks} ${pc.rule.ports}`}${pc.publicPort === null ? "" : ` public ${pc.publicPort}`}\n` };
	},
};
const wanted = (access: SavedAccess, appPort: number) => phonePorts({ appPort, access, encryptedPhone: false, platform: "win32" });
const ports = (access: SavedAccess, appPort: number) => portNumbers(wanted(access, appPort), appPort, TLS);
const number = (port: PhonePort) => port === "plain" ? APP : TLS;
const listener = () => ({ url: new URL("http://127.0.0.1"), pendingRequests: 0, publish: () => {}, stop: () => {} });
const phones = new PhoneListeners({ wanted: () => wanted(readAccess(home), APP), mayOpen: () => false, openPlain: listener, openEncrypted: listener });
const openPorts = (allowed?: readonly number[]) => {
	phones.sync(allowed && ((port) => allowed.includes(number(port))));
	return null;
};
const access = (req: Request) => handleAccessApi(req, {
	home, webPort: port, appPort: APP, defaultAppPort: APP, tlsPort: () => TLS, openPorts, restart: async () => null,
	network: { defaultInterface: () => "Wi-Fi", interfaces: () => ({ "Wi-Fi": [{ address, family: "IPv4", internal: false, netmask: "255.255.255.0", mac: "xx:xx:xx:xx:xx:xx", cidr: null }] }) },
	tailscale: () => ({ code: 0, stdout: JSON.stringify({ BackendState: "Running", Self: { DNSName: "pc.example.com." } }) }), ping: async () => ({ ok: true }),
	firewall: { deps: firewall, ports, held: () => phones.held.length > 0, appPortOpen: () => phones.isOpen("plain") },
}, "win32");

/** The routes of this check, the real access API, and Windows as the kind of the computer. Everything else is the preview's. */
async function here(req: Request): Promise<Response | undefined> {
	const url = new URL(req.url), q = url.searchParams;
	if (url.pathname === "/api/access") {
		writeFileSync(join(home, "language"), `${new URL(req.headers.get("referer") ?? url.href).searchParams.get("lang") ?? "ko"}\n`);
		return await access(req);
	}
	if (url.pathname === "/qa/set") {
		Object.assign(pc, { on: Number(q.get("on") ?? 2), silent: q.has("silent"), rule: q.has("rule") ? { networks: 3, ports: q.get("rule")! } : null, publicPort: q.get("public"), asking: null });
		commands.length = 0;
		rmSync(join(home, "access.json"), { force: true });
		if (q.has("choice")) writeFileSync(join(home, "access.json"), JSON.stringify({ choice: q.get("choice"), url: q.get("choice") === "lan" ? `http://${address}:${APP}` : `http://pc.example.com:${APP}` }));
		openPorts(judgeFirewall(ports(readAccess(home), APP), await firewallState(firewall)).allowed);
		return new Response("ok");
	}
	if (url.pathname === "/qa/answer") {
		const [open, onPublic] = pc.asking!.command.slice(2);
		if (q.get("yes") === "1") Object.assign(pc, { rule: { networks: 3, ports: open! }, publicPort: onPublic ?? null });
		pc.asking = null;
		return new Response("ok");
	}
	if (url.pathname === "/qa/shot") {
		writeFileSync(join(process.argv[3]!, `${q.get("name")!.replace(/[^\w-]/g, "")}.png`), Buffer.from(await req.text(), "base64"));
		return new Response("ok");
	}
	if (url.pathname === "/qa/state") return Response.json({ rule: pc.rule, publicPort: pc.publicPort, asking: pc.asking !== null, commands });
	if (url.pathname === "/qa/frame") return new Response(`<!doctype html><body style="margin:0;background:#888"><iframe id="f" style="border:0;display:block" width="${q.get("w")}" height="${q.get("h")}" src="/?${q.get("page")}"></iframe>`, { headers: { "content-type": "text/html" } });
	return undefined;
}

const port = Number(process.argv[2]);
const serve = Bun.serve;
Object.assign(Bun, { serve: (options: { fetch: (req: Request, server: unknown) => unknown }) => serve({ ...options, idleTimeout: 60, fetch: async (req: Request, server: unknown) => {
	const own = await here(req);
	if (own !== undefined) return own;
	const answer = await options.fetch(req, server) as Response | undefined;
	if (new URL(req.url).pathname !== "/api/settings/language" || !answer?.ok) return answer;
	return Response.json({ ...await answer.json() as object, windows: true });
} } as never) });
await import("../../../test/preview/pages-server.ts");
