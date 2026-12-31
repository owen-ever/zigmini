import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as launchd from "../../src/cli/launchd.ts";
import * as paths from "../../src/runtime/paths.ts";
import * as shutdown from "../../src/runtime/shutdown-request.ts";
import * as slots from "../../src/runtime/slots.ts";
import * as windowsProcess from "../../src/runtime/windows-process.ts";
import * as control from "../../src/supervisor/control.ts";
import * as core from "../../src/supervisor/core.ts";
import * as main from "../../src/supervisor/main.ts";
import * as services from "../../src/supervisor/services.ts";
import { GUARDS } from "./supervisor.guards.ts";

const modules = { core, services, shutdown, control, launchd, paths, windowsProcess, main };
const onMac = process.platform === "win32" ? test.skip : test;
/** These also check the Mac side, which needs a Mac's own links, file modes or path separators, so they run on a Mac only. */
const MAC_HOST = new Set([
	"a-new-home-runs-its-bridge-from-a-copy-as-slot-a-and-a-slot-record-is-followed-as-it-is",
]);
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`supervisor: ${guard.name}`, () => guard.run(modules));

// The real entry on this Mac with fake services. These prove the Mac branches of main.ts (detached children that outlive the
// supervisor, ps start times, process-group force) and the request path; the Windows branches are pinned by the guards above.

const SRC = join(import.meta.dir, "../../src");
/** Runs the supervisor for the package of the rig instead of this checkout. */
const entry = (pkg: string) => `import { systemContext } from ${JSON.stringify(join(SRC, "cli/launchd.ts"))};
import { main } from ${JSON.stringify(join(SRC, "supervisor/main.ts"))};
void main(process.argv.slice(2), process.platform, { ...systemContext(), packageRoot: ${JSON.stringify(pkg)} }).then((code) => process.exit(code));
`;
/** Bounds each wait; the verdict is an event (a line, a file, an exit), never a fixed wait. */
const WAIT_MS = 15_000;

// A fake service: one marker file per start (up-<name>-<pid>, holding its port, its own start time and the folder it runs from),
// an HTTP answer with its name, exit 0 on SIGTERM.
const FAKE = (name: string) => `import { writeFileSync } from "node:fs";
import { join } from "node:path";
process.on("SIGTERM", () => process.exit(0));
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(${JSON.stringify(name)} + " " + process.pid) });
const started = Bun.spawnSync(["/bin/ps", "-o", "lstart=", "-p", String(process.pid)], { env: { LC_ALL: "C" } }).stdout.toString().trim();
writeFileSync(join(process.env.ZIGMINI_HOME, "up-${name}-" + process.pid), [server.port, started, import.meta.dir].join("\\n"));
`;

/** When the process `pid` started, as `ps` prints it, or "" when there is none. */
function startOf(pid: number): string {
	return Bun.spawnSync(["/bin/ps", "-o", "lstart=", "-p", String(pid)], { env: { LC_ALL: "C" } }).stdout.toString().trim();
}

/** Ends the fake services a failed test left running. A pid from a file is only a number: it must still have the start time its service wrote. */
function endOwnServices(home: string): void {
	for (const file of readdirSync(home)) {
		const pid = Number(/^up-.+-(\d+)$/.exec(file)?.[1] ?? 0);
		const started = pid > 1 ? readFileSync(join(home, file), "utf8").split("\n")[1] : undefined;
		if (!started || startOf(pid) !== started) continue;
		// The supervisor starts each service detached, so the service leads its own group.
		process.kill(-pid, "SIGKILL");
	}
}

interface Rig {
	readonly root: string;
	readonly home: string;
	readonly pkg: string;
	readonly run: (...args: string[]) => Bun.Subprocess<"ignore", "pipe", "pipe">;
	readonly ups: () => Record<string, number[]>;
	readonly waitUps: (want: Record<string, number>) => Promise<void>;
	readonly request: (body: control.ControlRequest) => Promise<{ pid: number; services: core.ServiceStatus[] }>;
	readonly spec: (name: string) => core.ServiceSpec;
}

async function withRig(body: (rig: Rig) => Promise<void>): Promise<void> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-supervisor-")));
	const home = join(root, "home");
	const pkg = join(root, "pkg");
	const supervisors: Bun.Subprocess[] = [];
	mkdirSync(home);
	for (const [name, script] of Object.entries(launchd.SCRIPTS)) {
		mkdirSync(join(pkg, script, ".."), { recursive: true });
		writeFileSync(join(pkg, script), FAKE(name));
	}
	writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "zigmini", version: "9.9.9" }));
	writeFileSync(join(root, "entry.ts"), entry(pkg));
	for (const name of ["bridge-b", "updater"]) writeFileSync(join(pkg, `${name}.ts`), FAKE(name));
	const ups = () => {
		const found: Record<string, number[]> = {};
		for (const file of readdirSync(home)) {
			const match = /^up-(.+)-(\d+)$/.exec(file);
			if (match) (found[match[1]!] ??= []).push(Number(match[2]));
		}
		return found;
	};
	const rig: Rig = {
		root, home, pkg, ups,
		run: (...args) => {
			const child = Bun.spawn([process.execPath, join(root, "entry.ts"), ...args], {
				// Ports nobody serves and a launchd prefix of its own: even a run that lost its package could not meet an installed gateway.
				env: { HOME: root, PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.supervisor",
					ZGW_PORT: "1", ZGW_LAN_PORT: "2", ZGW_OMO_PORT: "3", ZGW_STT_PORT: "4", ZGW_TTS_PORT: "5" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
			supervisors.push(child);
			return child;
		},
		waitUps: (want) => new Promise((resolve, reject) => {
			const watcher = watch(home);
			const timer = setTimeout(() => { watcher.close(); reject(new Error(`services_missing:${JSON.stringify(ups())}`)); }, WAIT_MS);
			const check = () => {
				const found = ups();
				if (!Object.entries(want).every(([name, count]) => (found[name]?.length ?? 0) >= count)) return;
				clearTimeout(timer);
				watcher.close();
				resolve();
			};
			watcher.on("change", check);
			check();
		}),
		request: async (request) => await control.supervisorRequest(control.readControl(join(home, "run", "supervisor.json"))!, request) as { pid: number; services: core.ServiceStatus[] },
		spec: (name) => ({ name, args: [process.execPath, join(pkg, `${name}.ts`)], workingDirectory: home, env: { ZIGMINI_HOME: home, ZIGMINI_LAUNCHD_PREFIX: "test.zigmini.supervisor", PATH: process.env.PATH! }, log: join(home, "logs", `${name}.log`) }),
	};
	try {
		await body(rig);
		const left = Bun.spawnSync(["ps", "-ax", "-o", "pid=,command="]).stdout.toString().split("\n").filter((line) => line.includes(root));
		expect(left).toEqual([]);
	} finally {
		for (const child of supervisors) if (child.exitCode === null) child.kill("SIGKILL");
		endOwnServices(home);
		rmSync(root, { recursive: true, force: true });
	}
}

async function ready(child: Bun.Subprocess<"ignore", "pipe", "pipe">): Promise<void> {
	const reader = child.stdout.getReader();
	const decoder = new TextDecoder();
	let text = "";
	const timer = setTimeout(() => void reader.cancel(), WAIT_MS);
	try {
		while (!/^zigmini supervisor: running/m.test(text)) {
			const { value, done } = await reader.read();
			if (done) throw new Error(`no_ready_line:${text}${await new Response(child.stderr).text()}`);
			text += decoder.decode(value, { stream: true });
		}
	} finally {
		clearTimeout(timer);
		reader.releaseLock();
	}
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** The folder the first start of a fake service ran from. */
const folderOf = (rig: Rig, name: string) => readFileSync(join(rig.home, `up-${name}-${rig.ups()[name]![0]}`), "utf8").split("\n")[2];
const pidsOf = (status: { services: core.ServiceStatus[] }) => Object.fromEntries(status.services.map((service) => [service.name, service.pid]));

onMac("supervisor: the trial run starts the bridge then the gateway, refuses a second copy, and Ctrl+C stops everything", async () => {
	await withRig(async (rig) => {
		const first = rig.run();
		await ready(first);
		await rig.waitUps({ bridge: 1, gateway: 1 });
		const status = await rig.request({ action: "status" });
		expect(status.services.map((service) => [service.name, service.state, service.pid])).toEqual([["bridge", "running", rig.ups().bridge![0]!], ["gateway", "running", rig.ups().gateway![0]!]]);
		// The bridge is slot a from the first start and runs from its own copy, so the first update never writes over a running folder.
		const active = slots.activeRecord(slots.readRegistry(join(rig.home, "run", "runtime-slots.json"))!);
		expect([active.slot, active.state, active.port, active.version]).toEqual(["a", "active", 3, "9.9.9"]);
		expect(folderOf(rig, "bridge")).toBe(join(active.snapshot!, "host", "omo-bridge"));
		expect(active.snapshot!.startsWith(join(rig.home, "generations", "9.9.9-"))).toBe(true);
		expect(folderOf(rig, "gateway")).toBe(join(rig.pkg, "src"));
		const second = rig.run();
		expect([await second.exited, (await new Response(second.stderr).text()).includes(`pid ${first.pid}`)]).toEqual([1, true]);
		first.kill("SIGINT");
		expect(await first.exited).toBe(0);
		expect(Object.values(rig.ups()).flat().filter(alive)).toEqual([]);
		expect(["supervisor.json", "supervisor.lock"].filter((name) => existsSync(join(rig.home, "run", name)))).toEqual([]);
		expect(readFileSync(join(rig.home, "run", "supervisor-services.json"), "utf8")).toContain('"name": "gateway"');
	});
}, 60_000);

onMac("supervisor: restarting the gateway keeps the bridges and the updater, and removing the bridge leaves bridge-b answering", async () => {
	await withRig(async (rig) => {
		await ready(rig.run());
		await rig.request({ action: "start", spec: rig.spec("bridge-b") });
		await rig.request({ action: "runOnce", spec: rig.spec("updater") });
		await rig.waitUps({ bridge: 1, gateway: 1, "bridge-b": 1, updater: 1 });
		const before = pidsOf(await rig.request({ action: "status" }));
		const after = pidsOf(await rig.request({ action: "restart", name: "gateway" }));
		expect({ ...after, gateway: 0 }).toEqual({ ...before, gateway: 0 });
		expect(after.gateway).not.toBe(before.gateway);
		expect(alive(before.gateway!)).toBe(false);
		await rig.waitUps({ gateway: 2 });

		await rig.request({ action: "remove", name: "bridge" });
		expect(alive(before.bridge!)).toBe(false);
		const port = readFileSync(join(rig.home, `up-bridge-b-${before["bridge-b"]}`), "utf8").split("\n")[0];
		expect(await (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2_000) })).text()).toBe(`bridge-b ${before["bridge-b"]}`);
		const stopped = await rig.request({ action: "stopAll" });
		expect(stopped.services.map((service) => [service.name, service.state])).toEqual([["gateway", "stopped"], ["bridge-b", "stopped"], ["updater", "stopped"]]);
	});
}, 60_000);

onMac("supervisor: a supervisor killed by force leaves its services running and the next one takes them over without new starts", async () => {
	await withRig(async (rig) => {
		const first = rig.run();
		await ready(first);
		await rig.request({ action: "start", spec: rig.spec("bridge-b") });
		await rig.request({ action: "runOnce", spec: rig.spec("updater") });
		await rig.waitUps({ bridge: 1, gateway: 1, "bridge-b": 1, updater: 1 });
		const before = pidsOf(await rig.request({ action: "status" }));
		first.kill("SIGKILL");
		await first.exited;
		expect(Object.values(before).every((pid) => alive(pid!))).toBe(true);

		const second = rig.run();
		await ready(second);
		expect(pidsOf(await rig.request({ action: "status" }))).toEqual(before);
		expect(Object.values(rig.ups()).map((pids) => pids.length)).toEqual([1, 1, 1, 1]);
		await rig.request({ action: "stopAll" });
		expect(await second.exited).toBe(0);
		expect(Object.values(before).filter((pid) => alive(pid!))).toEqual([]);
	});
}, 60_000);

onMac("supervisor: a handover and a closed session end only the supervisor; the services run on", async () => {
	await withRig(async (rig) => {
		const first = rig.run();
		await ready(first);
		await rig.waitUps({ bridge: 1, gateway: 1 });
		const before = pidsOf(await rig.request({ action: "status" }));
		const written = () => control.readControl(join(rig.home, "run", "supervisor.json"))!.version;
		expect(written()).toBe("9.9.9");
		// As after an update: the supervisor that takes over runs another package version.
		writeFileSync(join(rig.pkg, "package.json"), JSON.stringify({ name: "zigmini", version: "10.0.0" }));
		const second = rig.run("--take-over");
		await ready(second);
		expect(await first.exited).toBe(0);
		expect(written()).toBe("10.0.0");
		expect(pidsOf(await rig.request({ action: "status" }))).toEqual(before);
		second.kill("SIGHUP");
		expect(await second.exited).toBe(0);
		expect(Object.values(before).every((pid) => alive(pid!))).toBe(true);
		const third = rig.run();
		await ready(third);
		expect(pidsOf(await rig.request({ action: "status" }))).toEqual(before);
		await rig.request({ action: "stopAll" });
		expect(await third.exited).toBe(0);
		expect(Object.values(rig.ups()).map((pids) => pids.length)).toEqual([1, 1]);
	});
}, 60_000);
