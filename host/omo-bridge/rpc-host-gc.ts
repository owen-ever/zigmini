#!/usr/bin/env bun
/**
 * Bug 62: detached OMO RPC host daemons (`host-lifecycle.js` plus its `cli-main.js --mode rpc --multi-session` child)
 * of an older gateway OMO version survive bridge restarts and OMO switches.
 *
 *   bun host/omo-bridge/rpc-host-gc.ts list               doctor.sh: lists old-version and orphaned daemons, signals nothing.
 *   bun host/omo-bridge/rpc-host-gc.ts list --json        src/gc.ts: every unit with its verdict as a JSON array, signals nothing.
 *   bun host/omo-bridge/rpc-host-gc.ts stop [--wait-ms N] restart.sh, after the new bridge is healthy: stops idle old-version daemons.
 *
 * Only processes whose script is under $ZGW_HOME/omo/<version>/, or in the private copy a bundled engine made of it, count; ~/.omo CLI
 * daemons and other installs never match.
 * A unit (a host and its multi-session children, or a child whose host is gone) is stopped only when all of these hold:
 *   - <version> is not the target of $ZGW_HOME/omo/current,
 *   - the unit's lead process has parent PID 1 (detached; a live parent is an owner),
 *   - no unix socket of the unit is connected to a socket that a process outside the unit holds (lsof),
 *   - the host answers that none of its sessions is in a turn or a compaction (bug 704). An update runs this right after the old
 *     engine ended: a child task can still work there while its parent opens on the new engine. The host ends by itself when that
 *     work is done and its owner is gone. A host that gives no answer is kept here, too: `list --json` tells the CPU time of its
 *     engine, and the gateway looks again and stops it when the engine hangs (src/housekeeping/collectors/rpc-daemon.ts).
 * A peer socket that no process holds is not a client (main saw such unresolved peers on the 5.1.10 daemons). When lsof or omo/current cannot be read, nothing is stopped.
 * Windows (improvement 700) has no way to see who is connected, so there both modes only list the older engine hosts.
 * Stopping is SIGTERM to the lead, a bounded wait, SIGTERM to children left behind, a second bounded wait; never SIGKILL.
 */
import type { Socket } from "node:net";
import { join, relative, resolve, sep } from "node:path";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { readEngineLink } from "../../src/runtime/engine-link.ts";
import { isWindows } from "../../src/runtime/platform.ts";
import { powershellCommand } from "../../src/runtime/windows-process.ts";
import { say, type Text } from "../../src/server-text.ts";
import { agentDir } from "../../src/model-accounts.ts";
import { engineFile, windowsHostFolder } from "../../src/engine/index.ts";
import { connectEngineSocket, type EngineSocketOptions } from "../../src/engine/rpc-socket.ts";
import { readRegistry } from "../../src/runtime/slots.ts";

export type Role = "host" | "child";
export interface Proc { readonly pid: number; readonly ppid: number; readonly rssKb: number; readonly etime: string; readonly command: string }
export interface Daemon extends Proc { readonly version: string; readonly role: Role }
export interface Unit { readonly version: string; readonly lead: Daemon; readonly members: readonly Daemon[] }
export interface UnixSocket { readonly pid: number; readonly addr: string; readonly peer: string | null }
export type Verdict = "stop" | "current-version" | "current-unknown" | "parent-alive" | "live-client" | "client-unknown" | "working" | "work-unknown" | "report-only";
export interface Decision { readonly unit: Unit; readonly verdict: Verdict; readonly clients: readonly number[] }

const CORE = "@code-yeongyu/senpi/dist/";

/**
 * Engine 5.1.188 port: the bundled senpi starts its host as `dist/bundle/host-supervisor.js --internal-rpc-host-supervisor`
 * (host-launch.ts defaultHostLaunch) and the host's child from the package's declared bin, `dist/bundle/cli.js --mode rpc
 * --multi-session` (host-cli-entry.ts resolveCliMainPath; senpi #9472 runs it on Bun directly). The hashed
 * `bundle/chunks/cli-main-<hash>.js` is a module of that bundle, never a process. Older engines use the first two hosts and
 * `cli-main.js`. A supervisor started through the CLI entry carries the supervisor flag and is never a child.
 */
const HOST_SCRIPTS = new Set(["modes/rpc/host-lifecycle.js", "bundle/chunks/host-lifecycle.js", "bundle/host-supervisor.js"].map((script) => CORE + script));
const CHILD_SCRIPTS = new Set(["cli-main.js", "bundle/cli.js"].map((script) => CORE + script));
const MULTI_SESSION = /\s--multi-session(?=\s|$)/;
const SUPERVISOR = /\s--internal-rpc-host-supervisor(?=\s|$)/;

export function parsePs(text: string): Proc[] {
	const procs: Proc[] = [];
	for (const line of text.split("\n")) {
		const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line);
		if (match === null) continue;
		procs.push({ pid: Number(match[1]), ppid: Number(match[2]), rssKb: Number(match[3]), etime: match[4]!, command: match[5]! });
	}
	return procs;
}

export function daemonOf(proc: Proc, omoRoot: string): Daemon | null {
	const found = engineFile(proc.command, omoRoot);
	if (found === null) return null;
	const { version, file } = found;
	if (HOST_SCRIPTS.has(file)) return { ...proc, version, role: "host" };
	if (CHILD_SCRIPTS.has(file) && MULTI_SESSION.test(proc.command) && !SUPERVISOR.test(proc.command)) return { ...proc, version, role: "child" };
	return null;
}

export function groupUnits(daemons: readonly Daemon[]): Unit[] {
	const hosts = new Map(daemons.filter((daemon) => daemon.role === "host").map((host) => [host.pid, host]));
	const units: Unit[] = [];
	for (const host of hosts.values()) {
		const children = daemons.filter((daemon) => daemon.role === "child" && daemon.ppid === host.pid);
		units.push({ version: host.version, lead: host, members: [host, ...children] });
	}
	for (const daemon of daemons) {
		if (daemon.role === "child" && !hosts.has(daemon.ppid)) units.push({ version: daemon.version, lead: daemon, members: [daemon] });
	}
	return units;
}

/** Parses `lsof -nP -U -F pfdn`: `d` is the socket address, `n` is `->peer` for a connected socket or a path. */
export function parseLsofUnix(text: string): UnixSocket[] {
	const sockets: UnixSocket[] = [];
	let pid = 0;
	let addr: string | null = null;
	for (const line of text.split("\n")) {
		const tag = line[0];
		const value = line.slice(1);
		if (tag === "p") pid = Number(value);
		if (tag === "p" || tag === "f") addr = null;
		if (tag === "d") addr = value;
		if (tag === "n" && addr !== null) {
			sockets.push({ pid, addr, peer: value.startsWith("->") ? value.slice(2) : null });
			addr = null;
		}
	}
	return sockets;
}

export function liveClients(unit: Unit, sockets: readonly UnixSocket[]): number[] {
	const own = new Set(unit.members.map((member) => member.pid));
	const holders = new Map<string, Set<number>>();
	for (const socket of sockets) {
		const set = holders.get(socket.addr) ?? new Set<number>();
		set.add(socket.pid);
		holders.set(socket.addr, set);
	}
	// macOS lsof names the peer only on the connecting side; an accepted socket shows the listening path. So a connection
	// is seen from whichever end carries `->peer`, and it is a client when exactly one of its two ends is in the unit.
	const clients = new Set<number>();
	for (const socket of sockets) {
		if (socket.peer === null) continue;
		for (const pid of holders.get(socket.peer) ?? []) {
			if (own.has(socket.pid) !== own.has(pid)) clients.add(own.has(pid) ? socket.pid : pid);
		}
	}
	return [...clients].sort((a, b) => a - b);
}

/** `live`: engine folders a runtime slot still runs (improvement 77); they are kept like the current one. */
export function decide(units: readonly Unit[], current: string | null, sockets: readonly UnixSocket[] | null, live: ReadonlySet<string> = new Set()): Decision[] {
	return units.map((unit): Decision => {
		if (current === null) return { unit, verdict: "current-unknown", clients: [] };
		if (unit.version === current || live.has(unit.version)) return { unit, verdict: "current-version", clients: [] };
		if (unit.lead.ppid !== 1) return { unit, verdict: "parent-alive", clients: [] };
		if (sockets === null) return { unit, verdict: "client-unknown", clients: [] };
		const clients = liveClients(unit, sockets);
		if (clients.length > 0) return { unit, verdict: "live-client", clients };
		return { unit, verdict: "stop", clients: [] };
	});
}

/** `unknown`: no answer in time, so nothing says that the host is idle. */
export type Activity = "idle" | "working" | "unknown";

/** Asks a host what its sessions do. The reads are marked `observe`: the engine then counts the question as no client. */
export async function hostActivity(host: EngineSocketOptions, timeoutMs = 2000): Promise<Activity> {
	const waiting = new Map<string, (data: Record<string, unknown>) => void>();
	const silent = Promise.withResolvers<never>();
	silent.promise.catch(() => {});
	const timer = setTimeout(() => silent.reject(new Error("no_answer")), timeoutMs);
	const connected = connectEngineSocket(host);
	let rest = "";
	const read = (text: string) => {
		const lines = (rest + text).split("\n");
		rest = lines.pop()!;
		for (const line of lines) {
			try {
				const { id, data } = JSON.parse(line) as { id?: string; data?: Record<string, unknown> };
				// A refusal has no data.
				if (data) waiting.get(id!)?.(data);
			} catch {
				// Not a message: the next line can be one, and without an answer the time ends the wait.
			}
		}
	};
	const ask = (socket: Socket, request: Record<string, unknown>) => {
		const id = `gc-${waiting.size}`;
		const answer = new Promise<Record<string, unknown>>((resolve) => { waiting.set(id, resolve); });
		socket.write(`${JSON.stringify({ id, observe: true, ...request })}\n`);
		return Promise.race([answer, silent.promise]);
	};
	try {
		const socket = await Promise.race([connected, silent.promise]);
		socket.setEncoding("utf8");
		socket.on("error", silent.reject);
		socket.on("close", silent.reject);
		socket.on("data", read);
		const { sessions } = await ask(socket, { type: "list_sessions", include_workers: true });
		for (const { sessionId } of sessions as { sessionId: string }[]) {
			const state = await ask(socket, { type: "get_state", sessionId });
			if (state.isStreaming === true || state.isCompacting === true) return "working";
		}
		return "idle";
	} catch {
		return "unknown";
	} finally {
		clearTimeout(timer);
		connected.then((socket) => socket.destroy(), () => {});
	}
}

/** Keeps the hosts that work. A child whose host is gone has no socket anybody can reach, so its rule stays as it is. */
export async function spareWorking(decisions: readonly Decision[], omoRoot: string, activity: (host: EngineSocketOptions) => Promise<Activity> = hostActivity): Promise<Decision[]> {
	return Promise.all(decisions.map(async (decision): Promise<Decision> => {
		if (decision.verdict !== "stop" || decision.unit.lead.role !== "host") return decision;
		const socketPath = / --socket (.+?)(?= --|$)/.exec(decision.unit.lead.command)?.[1];
		// The key of the connection is in the agent folder, also when the engine put the socket elsewhere (a path too long for a socket).
		const now = socketPath === undefined ? undefined
			: await activity({ socketPath, binary: join(omoRoot, decision.unit.version, "node_modules/.bin/omo"), agentDir: agentDir() });
		return now === "idle" ? decision : { ...decision, verdict: now === "working" ? "working" : "work-unknown" };
	}));
}

/** Engine folders of every runtime slot, or null when run/runtime-slots.json cannot be read (then nothing is stopped). */
export function liveEngines(slotsFile: string): ReadonlySet<string> | null {
	try {
		return new Set((readRegistry(slotsFile)?.slots ?? []).map((record) => record.engine).filter((engine): engine is string => engine !== null));
	} catch {
		return null;
	}
}

export function currentVersion(omoRoot: string, platform: string = process.platform): string | null {
	const target = readEngineLink(join(omoRoot, "current"), platform);
	if (target === null) return null;
	const version = relative(omoRoot, resolve(omoRoot, target));
	if (version === "" || version.startsWith("..") || version.includes(sep)) return null;
	return version;
}

type Run = (command: string[]) => { readonly exitCode: number; readonly out: string };

function run(command: string[]): ReturnType<Run> {
	const result = Bun.spawnSync(command, { stdout: "pipe", stderr: "ignore", windowsHide: true });
	return { exitCode: result.exitCode, out: result.stdout.toString() };
}

function scan(omoRoot: string): Unit[] {
	const ps = run(["ps", "-axww", "-o", "pid=,ppid=,rss=,etime=,command="]);
	if (ps.exitCode !== 0) throw new Error(`ps failed with exit code ${ps.exitCode}`);
	const daemons = parsePs(ps.out).map((proc) => daemonOf(proc, omoRoot)).filter((daemon) => daemon !== null);
	return groupUnits(daemons);
}

const CANNOT_LIST: Text = { en: "Windows did not give the list of running engines. Nothing was stopped.", ko: "윈도우가 실행 중인 엔진 목록을 주지 않았습니다. 아무것도 끄지 않았습니다." };

/**
 * One line per process in RPC mode: pid, parent, memory in KiB, age in seconds and the command line in base64, because the
 * output is not UTF-8 there. Only CIM knows a command line, and it refuses a network logon (an SSH session).
 */
const WINDOWS_HOSTS = `$ErrorActionPreference = 'Stop'; $now = Get-Date
Get-CimInstance Win32_Process -OperationTimeoutSec 20 | Where-Object { $_.CommandLine -like '*--mode rpc*' } | ForEach-Object {
	'{0} {1} {2} {3} {4}' -f $_.ProcessId, $_.ParentProcessId, [long][Math]::Floor($_.WorkingSetSize / 1024), [long][Math]::Max(0, [Math]::Floor(($now - $_.CreationDate).TotalSeconds)),
		[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($_.CommandLine)) }
exit 0`;

/** Seconds in the form of the ps etime column, which describeUnit prints and etimeMs reads. */
function etimeOf(seconds: number): string {
	const two = (value: number) => String(value % 60).padStart(2, "0");
	const hours = Math.floor(seconds / 3600);
	return `${hours >= 24 ? `${Math.floor(hours / 24)}-` : ""}${String(hours % 24).padStart(2, "0")}:${two(Math.floor(seconds / 60))}:${two(seconds)}`;
}

/** The engine hosts of this home in the output of WINDOWS_HOSTS. */
export function windowsUnits(text: string, omoRoot: string): Unit[] {
	const hosts = [...text.matchAll(/^(\d+) (\d+) (\d+) (\d+) ([A-Za-z0-9+/=]+)\r?$/gm)].flatMap((row) => {
		const command = Buffer.from(row[5]!, "base64").toString("utf8");
		const version = windowsHostFolder(command, omoRoot);
		return version === null ? [] : [{ pid: Number(row[1]), ppid: Number(row[2]), rssKb: Number(row[3]), etime: etimeOf(Number(row[4])), command, version }];
	});
	const pids = new Set(hosts.map((host) => host.pid));
	return groupUnits(hosts.map((host): Daemon => ({ ...host, role: pids.has(host.ppid) ? "child" : "host" })));
}

/** Never "stop": src/housekeeping ends whatever carries that verdict. A host started through omo/current names no version and is left out. */
export function decideWindows(units: readonly Unit[], current: string | null, live: ReadonlySet<string>): Decision[] {
	return decide(units, current, null, new Set([...live, "current"])).map((decision) =>
		decision.verdict === "current-version" || decision.verdict === "current-unknown" ? decision : { ...decision, verdict: "report-only" });
}

function unixSockets(): UnixSocket[] | null {
	// lsof exits 1 when it could not read some process; the sockets it printed are still valid.
	const lsof = run(["lsof", "-nP", "-U", "-F", "pfdn"]);
	return lsof.out.length > 0 ? parseLsofUnix(lsof.out) : null;
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

export function sameDaemon(before: Daemon, now: Proc | undefined, omoRoot: string): boolean {
	if (now === undefined) return false;
	const again = daemonOf(now, omoRoot);
	return again !== null && again.version === before.version && again.role === before.role;
}

/** Re-reads the process right before a signal so a reused PID is never signaled. */
function stillSame(daemon: Daemon, omoRoot: string): boolean {
	return sameDaemon(daemon, parsePs(run(["ps", "-ww", "-o", "pid=,ppid=,rss=,etime=,command=", "-p", String(daemon.pid)]).out)[0], omoRoot);
}

function terminate(pid: number): void {
	try {
		process.kill(pid, "SIGTERM");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
}

async function waitGone(pids: readonly number[], waitMs: number): Promise<void> {
	const deadline = Date.now() + waitMs;
	while (pids.some(alive) && Date.now() < deadline) await Bun.sleep(100);
}

export function describeUnit(unit: Unit): string {
	const rssMb = Math.round(unit.members.reduce((sum, member) => sum + member.rssKb, 0) / 1024);
	const pids = unit.members.map((member) => `${member.pid}(${member.role})`).join("/");
	return `${unit.version} pid ${pids} 경과 ${unit.lead.etime} RSS ${rssMb}MB 부모 ${unit.lead.ppid}`;
}

/** ps etime `[[dd-]hh:]mm:ss` in milliseconds; null when it is not that shape. */
export function etimeMs(etime: string): number | null {
	const match = /^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/.exec(etime);
	if (match === null) return null;
	const [days, hours, minutes, seconds] = [match[1], match[2], match[3], match[4]].map((part) => Number(part ?? 0)) as [number, number, number, number];
	return (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
}

/** CPU time of the processes in the output of `ps -o time=` (`[hours:]minutes:seconds.hundredths`, as macOS prints it); null when it is not told that exactly. */
export function cpuTimeMs(text: string): number | null {
	let total = 0;
	for (const line of text.trimEnd().split("\n")) {
		const match = /^\s*(?:(\d+):)?(\d+):(\d+)[.,](\d\d)$/.exec(line);
		if (match === null) return null;
		const [hours, minutes, seconds, hundredths] = [match[1], match[2], match[3], match[4]].map((part) => Number(part ?? 0)) as [number, number, number, number];
		total += ((hours * 60 + minutes) * 60 + seconds) * 1000 + hundredths * 10;
	}
	return total;
}

/** The CPU time of a host's engine; the host itself only passes messages on. */
function engineCpuMs({ members }: Unit): number | null {
	const engine = members.length > 1 ? members.slice(1) : members;
	return cpuTimeMs(run(["ps", "-o", "time=", "-p", engine.map(({ pid }) => pid).join(",")]).out);
}

export function decisionsJson(decisions: readonly Decision[]): string {
	return JSON.stringify(decisions.map(({ unit, verdict, clients }) => ({
		version: unit.version, verdict, clients, pids: unit.members.map((member) => member.pid), ppid: unit.lead.ppid,
		ageMs: etimeMs(unit.lead.etime) ?? 0, rssKb: unit.members.reduce((sum, member) => sum + member.rssKb, 0),
		...(verdict === "work-unknown" ? { engineCpuMs: engineCpuMs(unit) } : {}),
	})));
}

const LABEL: Record<Verdict, (decision: Decision) => string> = {
	"stop": () => "유휴 구버전, 다음 restart.sh 에서 정리 대상",
	"current-version": () => "현재 버전, 정리 대상 아님",
	"current-unknown": () => "omo/current 를 읽지 못해 정리 안 함",
	"parent-alive": (decision) => `부모 pid ${decision.unit.lead.ppid} 실행 중, 정리 안 함`,
	"live-client": (decision) => `연결된 클라이언트 pid ${decision.clients.join(",")}, 정리 안 함`,
	"report-only": () => "구버전, 윈도우에서는 끄지 않고 알리기만 함",
	"client-unknown": () => "lsof 로 클라이언트를 확인하지 못해 정리 안 함",
	"working": () => "하위 작업이 일하는 중, 정리 안 함(끝나면 스스로 꺼짐)",
	"work-unknown": () => "답이 없어 일하는 중인지 모름, 지금은 정리 안 함(게이트웨이가 다시 보고 멈춘 것만 끔)",
};

export async function stopUnits(decisions: readonly Decision[], omoRoot: string, waitMs: number, log: (line: string) => void): Promise<void> {
	const signaled: Unit[] = [];
	for (const { unit, verdict } of decisions) {
		if (verdict !== "stop") continue;
		if (!stillSame(unit.lead, omoRoot)) {
			log(`  건너뜀 ${describeUnit(unit)}: 확인 뒤 프로세스가 바뀜`);
			continue;
		}
		terminate(unit.lead.pid);
		signaled.push(unit);
	}
	await waitGone(signaled.map((unit) => unit.lead.pid), waitMs);
	const members = signaled.flatMap((unit) => unit.members);
	const children = members.filter((member) => member.role === "child" && stillSame(member, omoRoot));
	for (const child of children) terminate(child.pid);
	if (children.length > 0) await waitGone(children.map((child) => child.pid), waitMs);
	for (const unit of signaled) {
		const left = unit.members.filter((member) => alive(member.pid)).map((member) => member.pid);
		if (left.length === 0) log(`  중지함 ${describeUnit(unit)}`);
		else log(`  아직 실행 중 ${describeUnit(unit)}: pid ${left.join(",")} (SIGTERM 뒤 ${waitMs}ms)`);
	}
}

export async function main(args: readonly string[], platform: string = process.platform, runWindows: Run = run): Promise<number> {
	const mode = args[0];
	if (mode !== "list" && mode !== "stop") {
		console.error("사용법: rpc-host-gc.ts list [--json] | stop [--wait-ms N]");
		return 2;
	}
	const waitIndex = args.indexOf("--wait-ms");
	const waitMs = waitIndex === -1 ? 10_000 : Number(args[waitIndex + 1]);
	const omoRoot = runtimePaths().omo;
	const live = liveEngines(runtimePaths().slotsFile);
	const current = live === null ? null : currentVersion(omoRoot, platform);
	const windows = isWindows(platform) ? runWindows(powershellCommand(WINDOWS_HOSTS)) : null;
	if (windows !== null && windows.exitCode !== 0) {
		// Callers read this exit code as "unknown".
		console.error(say(CANNOT_LIST));
		return 1;
	}
	const units = windows === null ? scan(omoRoot) : windowsUnits(windows.out, omoRoot);
	const needsSockets = windows === null && units.some((unit) => current !== null && unit.version !== current && unit.lead.ppid === 1);
	const decisions = windows === null ? await spareWorking(decide(units, current, needsSockets ? unixSockets() : null, live ?? new Set()), omoRoot)
		: decideWindows(units, current, live ?? new Set());
	const log = (line: string) => console.log(line);
	const old = decisions.filter((decision) => decision.verdict !== "current-version");
	if (mode === "list" && args.includes("--json")) {
		log(decisionsJson(decisions));
		return 0;
	}
	if (mode === "list") {
		const shown = decisions.filter((decision) => decision.verdict !== "current-version" || decision.unit.lead.ppid === 1);
		if (shown.length === 0) log("없음");
		for (const decision of shown) log(`${describeUnit(decision.unit)}  → ${LABEL[decision.verdict](decision)}`);
		return 0;
	}
	log(`이전 버전 RPC 호스트 데몬 정리 (현재 ${current ?? "알 수 없음"}, 현재 버전 데몬 ${decisions.length - old.length}개는 건드리지 않음)`);
	if (old.length === 0) log("  정리할 데몬 없음");
	for (const decision of old) {
		if (decision.verdict !== "stop") log(`  유지 ${describeUnit(decision.unit)}: ${LABEL[decision.verdict](decision)}`);
	}
	await stopUnits(decisions, omoRoot, waitMs, log);
	return 0;
}

if (import.meta.main) process.exit(await main(Bun.argv.slice(2)));
