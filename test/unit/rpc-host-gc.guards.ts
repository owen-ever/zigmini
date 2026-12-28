import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { engineCommands, otherCommands } from "../fixtures/engine-commands.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { alive, FakeRig, parentOf, psLine } from "../fixtures/rpc-host-gc-fakes.ts";
import type { Daemon, Proc, UnixSocket } from "../../host/omo-bridge/rpc-host-gc.ts";

// Mutation guard tests for bug 62 (host/omo-bridge/rpc-host-gc.ts). They take the module and the script path as parameters
// so the mutation run can execute them against a mutated copy. The process guards start fake daemons in temp directories only.

export const ROOT = join(import.meta.dir, "..", "..");
export const SCRIPT_FILE = "host/omo-bridge/rpc-host-gc.ts";
export interface Modules { readonly gc: typeof import("../../host/omo-bridge/rpc-host-gc.ts"); readonly script: string }

export const MUTATION_REGIONS: readonly MutationRegion[] = [...[
	"export function parsePs", "export function daemonOf", "export function groupUnits", "export function parseLsofUnix",
	"export function liveClients", "export function decide", "export function currentVersion", "export function sameDaemon",
	"export async function stopUnits", "export async function hostActivity", "export async function spareWorking",
	"export function cpuTimeMs", "function engineCpuMs",
].map((anchor) => ({ file: SCRIPT_FILE, anchor })), { file: SCRIPT_FILE, anchor: "const HOST_SCRIPTS = new Set(", lines: 4 }];

const OMO = "/Users/x/.zigmini-gateway/omo";
const BUN = "/opt/homebrew/bin/bun";
const CURRENT = "5.1.30-zgw";

function proc(pid: number, ppid: number, command: string): Proc {
	return { pid, ppid, rssKb: 2048, etime: "6-01:02:03", command };
}
function hostCmd(version: string, root = OMO, script = "modes/rpc/host-lifecycle.js"): string {
	return `${BUN} ${root}/${version}/node_modules/@code-yeongyu/senpi/dist/${script} --socket /Users/x/.omo/agent/rpc/shards/p-1.sock`;
}
function childCmd(version: string, flags = "--mode rpc --multi-session"): string {
	return `${BUN} ${OMO}/${version}/node_modules/@code-yeongyu/senpi/dist/cli-main.js ${flags} --listen unix:///tmp/i.sock`;
}

function units(gc: Modules["gc"], procs: readonly Proc[]) {
	return gc.groupUnits(procs.map((p) => gc.daemonOf(p, OMO)).filter((d): d is Daemon => d !== null));
}

export const PURE: readonly Guard<Modules>[] = [
	{ name: "matches-only-gateway-rpc-daemons", run: ({ gc }) => {
		const host = gc.daemonOf(proc(10, 1, hostCmd("5.1.10-zgw")), OMO);
		strictEqual(host?.role, "host");
		strictEqual(host?.version, "5.1.10-zgw");
		strictEqual(gc.daemonOf(proc(11, 1, hostCmd("5.1.10-zgw", OMO, "bundle/chunks/host-lifecycle.js")), OMO)?.role, "host");
		const child = gc.daemonOf(proc(12, 10, childCmd("5.1.19-zgw")), OMO);
		strictEqual(child?.role, "child");
		strictEqual(child?.version, "5.1.19-zgw");
		const ignored = [
			childCmd("5.1.10-zgw", "--mode rpc"),
			`${BUN} ${OMO}/5.1.10-zgw/node_modules/@code-yeongyu/senpi/dist/cli.js --extension x --mode rpc --listen ws://127.0.0.1:1`,
			`${BUN} ${OMO}/5.1.10-zgw/node_modules/@code-yeongyu/senpi/dist/cli.js --mode rpc --multi-session`,
			`${BUN} host/omo-bridge/bridge.ts`,
			hostCmd("5.1.10-zgw", "/Users/x/.zigmini-gateway/omo-cli"),
			hostCmd("5.1.10", "/Users/x/.omo/agent/bin"),
		];
		for (const command of ignored) strictEqual(gc.daemonOf(proc(13, 1, command), OMO), null, command);
	} },
	{ name: "engine-5188-bundled-hosts-and-children-are-daemons-and-the-bundle-modules-are-not", run: ({ gc }) => {
		// Command lines derived from the 5.1.188 source (host-launch.ts defaultHostLaunch, host-lifecycle-launch.ts resolveHostChildLaunch).
		const bundled = (version: string, script: string, args: string) => `${BUN} ${OMO}/${version}/node_modules/@code-yeongyu/senpi/dist/${script} ${args}`;
		const supervisor = bundled("5.1.188-zgw", "bundle/host-supervisor.js", "--internal-rpc-host-supervisor --socket /tmp/p-1.sock");
		const child = bundled("5.1.188-zgw", "bundle/cli.js", "--mode rpc --multi-session --listen unix:///tmp/i.sock");
		const procs = [proc(700, 1, supervisor), proc(701, 700, child), proc(800, 1, hostCmd("5.1.79-zgw")), proc(801, 800, childCmd("5.1.79-zgw"))];
		deepStrictEqual(procs.map((p) => [gc.daemonOf(p, OMO)?.role, gc.daemonOf(p, OMO)?.version]),
			[["host", "5.1.188-zgw"], ["child", "5.1.188-zgw"], ["host", "5.1.79-zgw"], ["child", "5.1.79-zgw"]]);
		deepStrictEqual(units(gc, procs).map((u) => [u.version, u.members.map((m) => m.pid)]), [["5.1.188-zgw", [700, 701]], ["5.1.79-zgw", [800, 801]]]);
		const ignored = [
			bundled("5.1.188-zgw", "bundle/cli.js", "--mode rpc --listen unix:///tmp/i.sock"),
			bundled("5.1.188-zgw", "bundle/cli.js", "--internal-rpc-host-supervisor --socket /tmp/p.sock --mode rpc --multi-session"),
			bundled("5.1.188-zgw", "bundle/chunks/cli-main-7UKKTK4Q.js", "--mode rpc --multi-session"),
			bundled("5.1.188-zgw", "bundle/chunks/host-lifecycle-2RPYAFAM.js", "--socket /tmp/p.sock"),
			bundled("5.1.188-zgw", "bundle/rpc-entry.js", "--mode rpc --multi-session"),
		];
		for (const command of ignored) strictEqual(gc.daemonOf(proc(702, 1, command), OMO), null, command);
		const host = gc.daemonOf(procs[0]!, OMO)!;
		strictEqual(gc.sameDaemon(host, procs[0], OMO), true);
		strictEqual(gc.sameDaemon(host, procs[1], OMO), false);
	} },
	{ name: "engine-5188-daemons-that-run-from-the-private-copy-count-for-the-engine-folder-it-was-made-from", run: ({ gc }) => {
		// Seen on 2026-12-24: <agent>/runtime/<build>-<install>/dist/bundle/host-supervisor.js, whose folder has the marker of senpi runtime-snapshot/marker.ts.
		const agent = mkdtempSync(join(tmpdir(), "zgw rpc gc copy-"));
		try {
			const copy = (name: string, marker: unknown) => {
				const folder = join(agent, "runtime", name);
				mkdirSync(folder, { recursive: true });
				if (marker !== undefined) writeFileSync(join(folder, "runtime-snapshot.json"), JSON.stringify(marker));
				return (script: string, args: string) => `${BUN} ${folder}/dist/bundle/${script} ${args}`;
			};
			const own = copy("aaaa-1111", { buildId: "aaaa", installPackageDir: `${OMO}/5.1.188-zgw/node_modules/@code-yeongyu/senpi` });
			const procs = [proc(700, 1, own("host-supervisor.js", "--internal-rpc-host-supervisor --socket /tmp/p-1.sock")), proc(701, 700, own("cli.js", "--mode rpc --multi-session --listen unix:///tmp/i.sock"))];
			deepStrictEqual(units(gc, procs).map((u) => [u.version, u.members.map((m) => [m.pid, m.role])]), [["5.1.188-zgw", [[700, "host"], [701, "child"]]]]);
			strictEqual(gc.daemonOf(proc(702, 1, own("cli.js", "--mode rpc --listen unix:///tmp/i.sock")), OMO), null);
			const flags = "--internal-rpc-host-supervisor --socket /tmp/p-1.sock";
			for (const other of [copy("bbbb-2222", { buildId: "bbbb", installPackageDir: "/Users/x/.bun/install/global/node_modules/@code-yeongyu/senpi" }), copy("cccc-3333", undefined), copy("dddd-4444", { buildId: "dddd" })]) {
				strictEqual(gc.daemonOf(proc(703, 1, other("host-supervisor.js", flags)), OMO), null);
			}
		} finally {
			rmSync(agent, { recursive: true, force: true });
		}
	} },
	{ name: "bug829-a-program-that-only-names-a-host-is-no-daemon-and-a-host-with-options-is-one", run: ({ gc }) => {
		for (const [name, command] of Object.entries(otherCommands(OMO, "5.1.10-zgw"))) strictEqual(gc.daemonOf(proc(10, 1, command), OMO), null, name);
		deepStrictEqual(Object.entries(engineCommands(OMO, "5.1.10-zgw")).flatMap(([name, command]) => {
			const daemon = gc.daemonOf(proc(10, 1, command), OMO);
			return daemon === null ? [] : [[name, daemon.role, daemon.version]];
		}), [
			["a host", "host", "5.1.10-zgw"], ["a host of 5.1.188", "host", "5.1.10-zgw"], ["the child of a host", "child", "5.1.10-zgw"], ["the child of a host of 5.1.188", "child", "5.1.10-zgw"],
			["a host that got the options of its parent on Bun", "host", "5.1.10-zgw"],
		]);
	} },
	{ name: "groups-hosts-with-children-and-lone-children", run: ({ gc }) => {
		const procs = gc.parsePs([
			`  100     1  1024 8-12:00:00 ${hostCmd("5.1.10-zgw")}`,
			`  101   100  2048 8-12:00:00 ${childCmd("5.1.10-zgw")}`,
			`  201     1  4096    01:00 ${childCmd("5.1.10-zgw")}`,
			`  300     1   512    01:00 /bin/zsh`,
			`  301   300  4096    01:00 ${childCmd("5.1.19-zgw")}`,
			"garbage line",
		].join("\n"));
		strictEqual(procs.length, 5);
		deepStrictEqual(procs[1], { pid: 101, ppid: 100, rssKb: 2048, etime: "8-12:00:00", command: childCmd("5.1.10-zgw") });
		deepStrictEqual(units(gc, procs).map((u) => [u.version, u.lead.pid, u.members.map((m) => m.pid)]),
			[["5.1.10-zgw", 100, [100, 101]], ["5.1.10-zgw", 201, [201]], ["5.1.19-zgw", 301, [301]]]);
	} },
	{ name: "parses-lsof-unix-peers", run: ({ gc }) => {
		const text = "p100\ncbun\nf3\nd0x1\nn->0x2\nf5\nd0x5\nf6\nn->0x7\nf7\nd0x9\nn/tmp/p.sock\np101\nf3\nd0x2\nn->0x1\n";
		deepStrictEqual(gc.parseLsofUnix(text), [
			{ pid: 100, addr: "0x1", peer: "0x2" }, { pid: 100, addr: "0x9", peer: null }, { pid: 101, addr: "0x2", peer: "0x1" },
		]);
	} },
	{ name: "stops-only-detached-idle-old-versions", run: ({ gc }) => {
		const all = units(gc, [
			proc(100, 1, hostCmd("5.1.10-zgw")), proc(101, 100, childCmd("5.1.10-zgw")),
			proc(200, 1, hostCmd(CURRENT)), proc(201, 200, childCmd(CURRENT)),
			proc(300, 555, hostCmd("5.1.19-zgw")),
			proc(400, 1, hostCmd("5.1.19-zgw")), proc(401, 400, childCmd("5.1.19-zgw")),
			proc(500, 1, hostCmd("5.1.10-zgw")),
			proc(600, 1, hostCmd("5.1.10-zgw")),
		]);
		const sockets: UnixSocket[] = [
			{ pid: 100, addr: "0x1", peer: "0x2" }, { pid: 101, addr: "0x2", peer: "0x1" },
			{ pid: 400, addr: "0xa", peer: "0xb" }, { pid: 900, addr: "0xb", peer: "0xa" }, { pid: 401, addr: "0xc", peer: null },
			{ pid: 500, addr: "0x5", peer: "0xdead" },
			{ pid: 600, addr: "0x60", peer: null }, { pid: 901, addr: "0x61", peer: "0x60" },
			{ pid: 950, addr: "0xf1", peer: "0xf2" }, { pid: 951, addr: "0xf2", peer: "0xf1" },
		];
		deepStrictEqual(gc.decide(all, CURRENT, sockets).map((d) => [d.unit.lead.pid, d.verdict, d.clients]), [
			[100, "stop", []], [200, "current-version", []], [300, "parent-alive", []], [400, "live-client", [900]], [500, "stop", []],
			[600, "live-client", [901]],
		]);
		deepStrictEqual(gc.decide(all, CURRENT, null).map((d) => d.verdict),
			["client-unknown", "current-version", "parent-alive", "client-unknown", "client-unknown", "client-unknown"]);
		ok(gc.decide(all, null, sockets).every((d) => d.verdict === "current-unknown"));
		deepStrictEqual(gc.decide(all, CURRENT, sockets, new Set(["5.1.10-zgw"])).map((d) => d.verdict),
			["current-version", "current-version", "parent-alive", "live-client", "current-version", "current-version"]);
	} },
	{ name: "improvement-77-live-slot-engines-come-from-the-slot-registry", run: ({ gc }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgwgc-slots-"));
		try {
			const file = join(dir, "runtime-slots.json");
			deepStrictEqual([...gc.liveEngines(file)!], []);
			const rec = (slot: string, state: string, engine: string | null) => ({ slot, state, port: 1, version: "v", snapshot: null, engine, since: "x" });
			writeFileSync(file, JSON.stringify({ schema: 1, slots: [rec("a", "draining", "5.1.30-zgw"), rec("b", "active", "5.1.30-zgw.2")] }));
			deepStrictEqual([...gc.liveEngines(file)!].sort(), ["5.1.30-zgw", "5.1.30-zgw.2"]);
			writeFileSync(file, JSON.stringify({ schema: 1, slots: [rec("a", "active", null)] }));
			deepStrictEqual([...gc.liveEngines(file)!], []);
			writeFileSync(file, "{");
			strictEqual(gc.liveEngines(file), null);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "reads-current-version-link", run: ({ gc }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgwgc-link-"));
		try {
			const link = (name: string, target: string) => {
				const root = join(dir, name);
				mkdirSync(root);
				symlinkSync(target, join(root, "current"));
				return gc.currentVersion(root);
			};
			strictEqual(link("relative", CURRENT), CURRENT);
			strictEqual(link("absolute", join(dir, "absolute", "5.1.19-zgw")), "5.1.19-zgw");
			strictEqual(link("self", "."), null);
			strictEqual(link("outside", "../elsewhere"), null);
			strictEqual(link("nested", "a/b"), null);
			strictEqual(gc.currentVersion(join(dir, "missing")), null);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "bug704-the-list-tells-the-cpu-time-of-the-engine-of-a-silent-host", run: ({ gc }) => {
		deepStrictEqual(["  0:00.05\n", "  1:02.03\n120:00.00\n", "1:00:01,10\n", "", "0:00\n", "0:00.05\nx\n"].map((text) => gc.cpuTimeMs(text)), [50, 7_262_030, 3_601_100, null, null, null]);
		const nobody = 9_999_999;
		const told = (verdict: "work-unknown" | "stop", ...pids: number[]) => {
			const members = pids.map((pid, i) => ({ ...proc(pid, 1, "x"), version: "old", role: i === 0 ? "host" as const : "child" as const }));
			return (JSON.parse(gc.decisionsJson([{ unit: { version: "old", lead: members[0]!, members }, verdict, clients: [] }])) as { engineCpuMs?: number | null }[])[0]!.engineCpuMs;
		};
		ok(told("work-unknown", nobody, process.pid)! > 0, "the engine, not its host");
		strictEqual(told("work-unknown", process.pid, nobody), null);
		ok(told("work-unknown", process.pid)! > 0, "a host without an engine of its own");
		strictEqual(told("stop", process.pid), undefined);
	} },
	{ name: "re-checks-the-process-before-a-signal", run: ({ gc }) => {
		const host = gc.daemonOf(proc(100, 1, hostCmd("5.1.10-zgw")), OMO)!;
		strictEqual(gc.sameDaemon(host, proc(100, 1, hostCmd("5.1.10-zgw")), OMO), true);
		strictEqual(gc.sameDaemon(host, undefined, OMO), false);
		strictEqual(gc.sameDaemon(host, proc(100, 1, "/bin/zsh"), OMO), false);
		strictEqual(gc.sameDaemon(host, proc(100, 1, hostCmd("5.1.19-zgw")), OMO), false);
		strictEqual(gc.sameDaemon(host, proc(100, 1, childCmd("5.1.10-zgw")), OMO), false);
	} },
];

const PROCESS: readonly Guard<Modules>[] = [
	{ name: "stop-signals-only-idle-old-gateway-pairs", run: async ({ script }) => {
		const rig = new FakeRig(CURRENT);
		try {
			// Bug 239: the fake pairs are independent; starting them one after another made the control slow.
			const [old, orphan, current, busy, foreign] = await Promise.all([
				rig.startPair(rig.omoRoot, "5.1.10-zgw"),
				rig.startPair(rig.omoRoot, "5.1.13", true),
				rig.startPair(rig.omoRoot, CURRENT),
				rig.startPair(rig.omoRoot, "5.1.19-zgw"),
				rig.startPair(join(rig.home, "omo-cli"), "5.1.10-zgw"),
			]);
			const client = await rig.connectClient(busy.socket);
			strictEqual(parentOf(old.host), 1, "fake host must be detached");
			const run = await rig.runGc(script, "stop");
			strictEqual(run.exitCode, 0, run.out);
			for (const pid of [old.host, old.child, orphan.host, orphan.child]) strictEqual(alive(pid), false, `${pid} still running\n${run.out}`);
			for (const pid of [current.host, current.child, busy.host, busy.child, client, foreign.host, foreign.child]) strictEqual(alive(pid), true, `${pid} stopped\n${run.out}`);
			ok(run.out.includes(`중지함 5.1.10-zgw pid ${old.host}(host)/${old.child}(child)`), run.out);
			ok(run.out.includes(`중지함 5.1.13 pid ${orphan.host}(host)/${orphan.child}(child)`), run.out);
			ok(run.out.includes(`연결된 클라이언트 pid ${client}`), run.out);
			ok(!run.out.includes("아직 실행 중"), run.out);
		} finally {
			rig.cleanup();
		}
	} },
	{ name: "bug704-a-host-that-works-is-not-stopped-when-no-client-is-connected", run: async ({ script }) => {
		// An update runs the cleanup right after the old engine ended. A child task then works on while its parent opens on the new engine.
		const rig = new FakeRig(CURRENT);
		try {
			const [idle, turn, compaction] = await Promise.all((["idle", "turn", "compaction"] as const).map((work) => rig.startPair(rig.omoRoot, "5.1.10-zgw", false, work)));
			const run = await rig.runGc(script, "stop");
			strictEqual(run.exitCode, 0, run.out);
			deepStrictEqual([idle, turn, compaction].map((pair) => [alive(pair!.host), alive(pair!.child)]), [[false, false], [true, true], [true, true]], run.out);
			for (const [pair, why] of [[turn, "일하는 중"], [compaction, "일하는 중"]] as const) {
				ok(run.out.split("\n").some((line) => line.includes(`pid ${pair!.host}(host)`) && line.includes(why)), run.out);
			}
			const listed = JSON.parse((await rig.runGc(script, "list", "--json")).out) as { pids: number[]; verdict: string }[];
			deepStrictEqual([turn, compaction].map((pair) => listed.find((unit) => unit.pids.includes(pair!.host))?.verdict), ["working", "working"]);
		} finally {
			rig.cleanup();
		}
	} },
	{ name: "bug704-a-host-that-gives-no-answer-in-time-is-not-stopped", run: async ({ gc }) => {
		const dir = mkdtempSync(join(tmpdir(), "zgwgc-silent-"));
		const binary = join(dir, "node_modules/.bin/omo"), socketPath = join(dir, "s.sock");
		mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
		writeFileSync(binary, "");
		const server = createServer(() => {});
		try {
			await new Promise<void>((resolve) => server.listen(socketPath, resolve));
			strictEqual(await gc.hostActivity({ socketPath, binary, agentDir: dir }, 50), "unknown");
			const [unit] = units(gc, [proc(100, 1, hostCmd("5.1.10-zgw")), proc(101, 100, childCmd("5.1.10-zgw"))]);
			const spared = await gc.spareWorking([{ unit: unit!, verdict: "stop", clients: [] }], OMO, async () => "unknown");
			deepStrictEqual(spared.map((one) => one.verdict), ["work-unknown"]);
		} finally {
			server.close();
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "bug704-asks-only-a-host-that-would-be-stopped", run: async ({ gc }) => {
		const [host] = units(gc, [proc(100, 1, hostCmd("5.1.10-zgw")), proc(101, 100, childCmd("5.1.10-zgw"))]), [orphan] = units(gc, [proc(102, 1, childCmd("5.1.10-zgw"))]);
		const asked: unknown[] = [];
		// A child without its host has no socket anybody could reach.
		const kept = await gc.spareWorking([{ unit: host!, verdict: "live-client", clients: [7] }, { unit: orphan!, verdict: "stop", clients: [] }], OMO, async (one) => { asked.push(one); return "working"; });
		deepStrictEqual([asked, kept.map(({ verdict }) => verdict)], [[], ["live-client", "stop"]]);
	} },
	{ name: "bug704-asks-a-host-with-the-agent-folder-of-the-bridge-wherever-its-socket-is", run: async ({ gc }) => {
		// The engine puts the socket into a temp folder when the agent folder's path is too long; the key of the connection stays in the agent folder.
		const socketPath = "/tmp/omo-rpc-ab12/p-1.sock";
		const [unit] = units(gc, [proc(100, 1, hostCmd("5.1.10-zgw").replace(/--socket .*/, `--socket ${socketPath}`)), proc(101, 100, childCmd("5.1.10-zgw"))]);
		const before = process.env.ZGW_OMO_AGENT_DIR;
		process.env.ZGW_OMO_AGENT_DIR = "/agents/own";
		try {
			const asked: unknown[] = [];
			const spared = await gc.spareWorking([{ unit: unit!, verdict: "stop", clients: [] }], OMO, async (host) => { asked.push(host); return "working"; });
			deepStrictEqual([asked, spared.map((one) => one.verdict)], [[{ socketPath, binary: `${OMO}/5.1.10-zgw/node_modules/.bin/omo`, agentDir: "/agents/own" }], ["working"]]);
		} finally {
			if (before === undefined) delete process.env.ZGW_OMO_AGENT_DIR;
			else process.env.ZGW_OMO_AGENT_DIR = before;
		}
	} },
	{ name: "never-signals-a-pid-that-is-no-longer-the-daemon", run: async ({ gc }) => {
		const rig = new FakeRig(CURRENT);
		try {
			const pair = await rig.startPair(rig.omoRoot, "5.1.10-zgw");
			const innocent = rig.startIdle();
			const daemon = (pid: number) => gc.daemonOf(gc.parsePs(psLine(pid))[0]!, rig.omoRoot)!;
			const host = daemon(pair.host);
			const child = daemon(pair.child);
			const reusedLead = { ...host, pid: innocent };
			const lines: string[] = [];
			await gc.stopUnits([
				{ verdict: "stop", clients: [], unit: { version: host.version, lead: reusedLead, members: [reusedLead] } },
				{ verdict: "stop", clients: [], unit: { version: host.version, lead: host, members: [host, { ...child, pid: innocent }] } },
			], rig.omoRoot, 5000, (line) => lines.push(line));
			strictEqual(alive(innocent), true, lines.join("\n"));
			strictEqual(alive(pair.host), false, lines.join("\n"));
			ok(lines.some((line) => line.startsWith(`  건너뜀 5.1.10-zgw pid ${innocent}(host)`)), lines.join("\n"));
		} finally {
			rig.cleanup();
		}
	} },
	{ name: "list-reports-without-signals", run: async ({ script }) => {
		const rig = new FakeRig(CURRENT);
		try {
			const old = await rig.startPair(rig.omoRoot, "5.1.10-zgw");
			const run = await rig.runGc(script, "list");
			strictEqual(run.exitCode, 0, run.out);
			ok(run.out.includes(`5.1.10-zgw pid ${old.host}(host)/${old.child}(child)`), run.out);
			ok(run.out.includes("다음 restart.sh 에서 정리 대상"), run.out);
			strictEqual(alive(old.host) && alive(old.child), true);
		} finally {
			rig.cleanup();
		}
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [...PURE, ...PROCESS];
export const PROCESS_GUARDS = new Set(PROCESS.map((guard) => guard.name));

/**
 * Bug 239: the mutation run's guard set. Each process guard owns its rig (temp OMO root and home), so they run together
 * in the mutant child instead of one after another; the first failure still names its guard.
 */
export const PROCESS_BATCH: readonly Guard<Modules>[] = [{
	name: "process-guards",
	run: async (modules) => {
		const results = await Promise.allSettled(PROCESS.map(async (guard) => {
			try {
				await guard.run(modules);
			} catch (error) {
				throw new Error(`${guard.name}: ${error instanceof Error ? error.message : String(error)}`);
			}
		}));
		for (const result of results) if (result.status === "rejected") throw result.reason;
	},
}];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({ gc: await import(join(root, SCRIPT_FILE)) as Modules["gc"], script: join(root, SCRIPT_FILE) });
