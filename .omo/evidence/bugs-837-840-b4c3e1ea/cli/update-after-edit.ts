#!/usr/bin/env bun
// config.env was edited, the services were not restarted, and an update runs. usage: bun update-after-edit.ts <package root>
// Runs the package's own launchUpdater and update helper steps with a stand-in launchctl; nothing is installed or registered.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const packageRoot = process.argv[2]!;
const launchd = await import(join(packageRoot, "src/cli/launchd.ts"));
const { systemHelperDeps } = await import(join(packageRoot, "src/update/cli.ts"));
const { fakeSystem } = await import(join(packageRoot, "test/unit/cli-launchd.guards.ts"));

const root = mkdtempSync("/tmp/zgwt-edit-");
const home = join(root, "z");
mkdirSync(home);
const file = join(home, "config.env");
const listen = () => { let asked = 0; const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => { asked++; return Response.json({ omo: "ready" }); } }); return { port: server.port!, asked: () => asked, stop: () => server.stop(true) }; };
const [old, edited] = [listen(), listen()];
const given = { HOME: "/u", ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-9" };
const fake = fakeSystem();
const deps = { ...fake.deps, readText: (path: string) => path === file ? readFileSync(path, "utf8") : fake.deps.readText(path) };
const plistEnv = (name: string): Record<string, string> => Object.fromEntries([...(fake.files.get(`/u/Library/LaunchAgents/com.zigmini.qa-9.${name}.plist`) as string).matchAll(/<key>(\w+)<\/key>\n\t\t<string>([^<]*)</g)].map(([, key, value]) => [key, value]));
const label = (port: string | undefined) => port === String(old.port) ? "the old port" : port === String(edited.port) ? "the edited port" : String(port);
try {
	writeFileSync(file, `ZGW_PORT=${old.port}\n`);
	await launchd.startCommand(deps, launchd.systemContext(given), "darwin");
	writeFileSync(file, `ZGW_PORT=${edited.port}\n`);
	// The gateway asks for the update with the environment launchd gave it at its start.
	const gatewayEnv = { ...plistEnv("gateway"), HOME: "/u" };
	const launched = await launchd.launchUpdater(deps, launchd.systemContext(gatewayEnv), "darwin");
	const helper = systemHelperDeps(deps, launchd.systemContext({ ...plistEnv("updater"), HOME: "/u" }), "darwin");
	const restarted = await helper.restart("gateway");
	await helper.probe();
	console.log(`update helper started: ${launched ?? "yes"}; gateway restarted: ${restarted ?? "yes"}`);
	console.log(`the restarted gateway listens on: ${label(plistEnv("gateway").ZGW_PORT)}`);
	console.log(`the helper asked: ${old.asked() > 0 ? "the old port" : ""}${edited.asked() > 0 ? "the edited port" : ""}`);
} finally {
	await Promise.all([old.stop(), edited.stop()]);
	rmSync(root, { recursive: true });
}
