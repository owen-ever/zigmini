#!/usr/bin/env bun
// An install whose slot record says another bridge port than config.env. usage: bun slot-port.ts
// Runs restart (macOS with a stand-in launchctl) and builds the Windows service definitions.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../../../..");
const launchd = await import(join(root, "src/cli/launchd.ts"));
const { firstServices } = await import(join(root, "src/supervisor/services.ts"));
const { fakeSystem } = await import(join(root, "test/unit/cli-launchd.guards.ts"));
const temp = mkdtempSync("/tmp/zgwt-slot-");
const home = join(temp, "z");
const config = join(home, "config.env");
const slots = join(home, "run/runtime-slots.json");
try {
	for (const dir of ["run", "omo/e1"]) mkdirSync(join(home, dir), { recursive: true });
	symlinkSync("e1", join(home, "omo/current"));
	const record = { slot: "a", state: "active", port: 18990, version: "1.0.0", snapshot: join(home, "generations/x"), engine: "e1", since: "x" };
	writeFileSync(slots, JSON.stringify({ schema: 1, slots: [record] }));
	const fake = fakeSystem();
	const deps = { ...fake.deps, readText: (path: string) => path === config || path === slots ? readFileSync(path, "utf8") : fake.deps.readText(path) };
	const ctx = () => launchd.systemContext({ HOME: "/u", ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-9" });
	const port = (name: string) => /ZGW_OMO_PORT<\/key>\n\t\t<string>(\d+)/.exec(fake.files.get(`/u/Library/LaunchAgents/com.zigmini.qa-9.${name}.plist`)!)![1];
	const calls = () => fake.calls.filter((call: string) => !call.startsWith("print ")).join("; ");
	writeFileSync(config, "ZGW_OMO_PORT=18990\n");
	await launchd.startCommand(deps, ctx(), "darwin");
	fake.calls.length = 0;
	writeFileSync(config, "ZGW_OMO_PORT=18703\n");
	const code = await launchd.restartCommand(deps, ctx(), undefined, "darwin");
	console.log(`macOS, record 18990, config.env 18990 -> 18703, zigmini restart: exit ${code}\n  ${calls()}`);
	console.log(`  bridge plist ZGW_OMO_PORT=${port("bridge")}; gateway plist ZGW_OMO_PORT=${port("gateway")}`);
	const [bridge, gateway] = firstServices(ctx(), launchd.parseConfigEnv(readFileSync(config, "utf8")), {}, new Date(0), "win32");
	console.log(`Windows, the same files: bridge ZGW_OMO_PORT=${bridge.env.ZGW_OMO_PORT}; gateway ZGW_OMO_PORT=${gateway.env.ZGW_OMO_PORT}`);
	console.log(`slot record after both: ${JSON.parse(readFileSync(slots, "utf8")).slots[0].port}`);
} finally {
	rmSync(temp, { recursive: true });
}
