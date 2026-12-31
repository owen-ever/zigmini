import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Launchd from "../../src/cli/launchd.ts";
import type * as Paths from "../../src/runtime/paths.ts";
import type * as Shutdown from "../../src/runtime/shutdown-request.ts";
import type * as WindowsProcess from "../../src/runtime/windows-process.ts";
import type * as Control from "../../src/supervisor/control.ts";
import type * as Core from "../../src/supervisor/core.ts";
import type * as Main from "../../src/supervisor/main.ts";
import type * as Services from "../../src/supervisor/services.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 700: the Windows supervisor keeps saved services running the way launchd keeps plists (KeepAlive
// SuccessfulExit=false, ThrottleInterval 10), lets an update add and remove slot bridges while it runs, takes over services that
// outlived it only when pid and start time match, and stops one service tree without touching the others
// (G-supervisor-conditions S1-S13). A fake clock and fake processes drive it.

export interface Modules {
	readonly core: typeof Core;
	readonly services: typeof Services;
	readonly control: typeof Control;
	readonly launchd: typeof Launchd;
	readonly paths: typeof Paths;
	readonly shutdown: typeof Shutdown;
	readonly windowsProcess: typeof WindowsProcess;
	readonly main: typeof Main;
}

export const load = async (src: string): Promise<Modules> => ({
	core: await import(join(src, "supervisor/core.ts")),
	services: await import(join(src, "supervisor/services.ts")),
	control: await import(join(src, "supervisor/control.ts")),
	launchd: await import(join(src, "cli/launchd.ts")),
	paths: await import(join(src, "runtime/paths.ts")),
	shutdown: await import(join(src, "runtime/shutdown-request.ts")),
	windowsProcess: await import(join(src, "runtime/windows-process.ts")),
	main: await import(join(src, "supervisor/main.ts")),
});

/** Lets the handlers that a resolved promise queued run before the next check. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

class FakeClock {
	time = 0;
	private timers: { at: number; run: () => void; id: number }[] = [];
	private next = 0;
	readonly now = () => this.time;
	readonly later = (ms: number, run: () => void) => {
		const id = this.next++;
		this.timers.push({ at: this.time + ms, run, id });
		return () => { this.timers = this.timers.filter((timer) => timer.id !== id); };
	};
	get pending(): number { return this.timers.length; }
	async advance(ms: number): Promise<void> {
		const target = this.time + ms;
		for (;;) {
			for (let i = 0; i < 5; i++) await settle();
			const due = this.timers.filter((timer) => timer.at <= target).sort((x, y) => x.at - y.at || x.id - y.id)[0];
			if (due === undefined) break;
			this.timers = this.timers.filter((timer) => timer !== due);
			this.time = due.at;
			due.run();
		}
		this.time = target;
		for (let i = 0; i < 5; i++) await settle();
	}
}

const HOME = "/h";
/** The folder of the zigmini command of this home, which leads every Windows service's PATH. */
const COMMAND_FOLDER = "\\h\\bin";

function spec(name: string, extra: Partial<Core.ServiceSpec> = {}): Core.ServiceSpec {
	return { name, args: ["bun", `${name}.ts`], workingDirectory: HOME, env: {}, log: `${HOME}/logs/${name}.log`, ...extra };
}

const record = (name: string, pid: number, started: string, extra: Partial<Core.ServiceSpec> = {}): Core.ServiceRecord =>
	({ spec: spec(name, extra), process: { pid, started }, stopped: false, lastExit: null });

interface FakeProcess { readonly name: string; readonly pid: number; readonly at: number; readonly args: readonly string[]; exit(code: number | null, signal?: string | null): void }

function harness(m: Modules, options: { records?: Core.ServiceRecord[]; live?: [number, string][]; askable?: boolean; endsOnRequest?: boolean; startTimes?: boolean; startFails?: string } = {}) {
	const clock = new FakeClock();
	const procs: FakeProcess[] = [];
	const live = new Map<number, string>(options.live ?? []);
	const events: string[] = [];
	const logs: string[] = [];
	let saved: Core.ServiceRecord[] = structuredClone(options.records ?? []);
	let next = 100;
	const nameOf = (pid: number) => procs.find((proc) => proc.pid === pid)?.name ?? saved.find((entry) => entry.process?.pid === pid)?.spec.name ?? `pid${pid}`;
	const endPid = (pid: number, code: number | null, signal: string | null) => {
		const own = procs.find((proc) => proc.pid === pid);
		if (own !== undefined) own.exit(code, signal);
		else live.delete(pid);
	};
	const deps: Core.SupervisorDeps = {
		spawn: (launch) => {
			if (options.startFails !== undefined) throw new Error(options.startFails);
			const pid = ++next;
			live.set(pid, `t${pid}`);
			let exit!: (status: Core.ExitStatus) => void;
			const exited = new Promise<Core.ExitStatus>((resolve) => { exit = resolve; });
			procs.push({ name: launch.name, pid, at: clock.time, args: launch.args, exit: (code, signal = null) => {
				live.delete(pid);
				exit({ code, signal });
			} });
			events.push(`spawn ${launch.name}`);
			return { pid, exited };
		},
		processStart: async (pid) => options.startTimes === false ? null : live.get(pid) ?? null,
		alive: (pid) => live.has(pid),
		now: clock.now,
		later: clock.later,
		requestEnd: async ({ name }, pid) => {
			events.push(`ask ${name}`);
			if (options.askable === false) return false;
			if (options.endsOnRequest !== false) endPid(pid, 0, null);
			return true;
		},
		forceEnd: (pid) => {
			events.push(`force ${nameOf(pid)}@${clock.time}`);
			endPid(pid, null, "SIGKILL");
		},
		log: (text) => { logs.push(text); },
	};
	const store: Core.ServiceStore = { read: () => structuredClone(saved), write: (records) => { saved = structuredClone([...records]); } };
	const supervisor = m.core.createSupervisor(deps, store);
	return {
		clock, procs, events, logs, live, supervisor,
		saved: () => saved,
		edit: (records: Core.ServiceRecord[]) => { saved = records; },
		last: (name: string) => procs.filter((proc) => proc.name === name).at(-1)!,
		pids: () => Object.fromEntries(supervisor.status().map((service) => [service.name, service.pid])),
	};
}

/** The update layout of G-supervisor-conditions section 1: two bridge slots, the gateway and a running updater. */
async function updateLayout(m: Modules, options: Parameters<typeof harness>[1] = {}) {
	const h = harness(m, options);
	await h.supervisor.boot([spec("bridge"), spec("gateway")]);
	await h.supervisor.start(spec("bridge-b", { env: { ZGW_RUNTIME_SLOT: "b" } }));
	await h.supervisor.runOnce(spec("updater"));
	return h;
}

function context(m: Modules): Launchd.LaunchdContext {
	const env = { ZIGMINI_HOME: HOME };
	return { packageRoot: "/pkg", bunPath: "/bun/bin/bun", paths: m.paths.runtimePaths(env, () => false), env, userHome: "/u", uid: 501 };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an-empty-record-starts-the-bridge-then-the-gateway-and-saves-both",
		run: async (m) => {
			const h = harness(m);
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			deepStrictEqual(h.events, ["spawn bridge", "spawn gateway"]);
			deepStrictEqual(h.saved().map((entry) => [entry.spec.name, entry.process]), [["bridge", { pid: 101, started: "t101" }], ["gateway", { pid: 102, started: "t102" }]]);
		},
	},
	{
		name: "bridge-exit-0-stays-down-and-exit-1-starts-again-10-seconds-after-its-last-start",
		run: async (m) => {
			const h = harness(m);
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			h.last("bridge").exit(0);
			await h.clock.advance(60_000);
			deepStrictEqual([h.procs.length, h.supervisor.status()[0]!.state], [2, "ended"]);
			await h.supervisor.start(spec("bridge"));
			await h.clock.advance(3_000);
			h.last("bridge").exit(1);
			await h.clock.advance(6_999);
			strictEqual(h.procs.length, 3);
			await h.clock.advance(1);
			deepStrictEqual([h.procs.length, h.last("bridge").at], [4, 70_000]);
			// A process that ran longer than the throttle, or ended by a signal, starts again at once.
			await h.clock.advance(20_000);
			h.last("bridge").exit(null, "SIGKILL");
			await h.clock.advance(0);
			deepStrictEqual([h.procs.length, h.last("bridge").at], [5, 90_000]);
		},
	},
	{
		name: "a-one-shot-service-never-starts-again-and-runs-once-more-only-when-ended",
		run: async (m) => {
			const h = await updateLayout(m);
			await rejects(h.supervisor.runOnce(spec("updater")), { code: "already_running" });
			h.last("updater").exit(1);
			await h.clock.advance(60_000);
			deepStrictEqual([h.procs.filter((proc) => proc.name === "updater").length, h.supervisor.status()[3]!.state], [1, "ended"]);
			await h.supervisor.runOnce(spec("updater"));
			strictEqual(h.procs.filter((proc) => proc.name === "updater").length, 2);
		},
	},
	{
		name: "bug-837-a-one-shot-service-that-cannot-start-is-an-error-for-the-caller",
		run: async (m) => {
			const h = harness(m, { startFails: "no such program" });
			const server = m.control.serveControl("t0ken", HOME, (request) => m.control.applyRequest(h.supervisor, request));
			try {
				const control = { pid: 1, port: server.port!, token: "t0ken", protocol: m.control.SUPERVISOR_PROTOCOL };
				await rejects(m.control.supervisorRequest(control, { action: "runOnce", spec: spec("updater") }), { message: "supervisor_request_500_not_started" });
			} finally {
				await server.stop(true);
			}
			deepStrictEqual(h.supervisor.status().map(({ name, state, pid }) => [name, state, pid]), [["updater", "ended", null]]);
			// A service is tried again, so its start is no error.
			await h.supervisor.start(spec("bridge"));
			strictEqual(h.supervisor.status()[1]!.state, "waiting");
		},
	},
	{
		name: "restarting-the-gateway-leaves-both-bridges-and-the-updater-running",
		run: async (m) => {
			const h = await updateLayout(m);
			const before = h.pids();
			h.edit(h.saved().map((entry) => entry.spec.name === "gateway" ? { ...entry, spec: { ...entry.spec, args: ["bun", "new/main.ts"] } } : entry));
			await h.clock.advance(1_000);
			await h.supervisor.restart("gateway");
			const after = h.pids();
			deepStrictEqual({ ...after, gateway: 0 }, { ...before, gateway: 0 });
			ok(after.gateway !== before.gateway);
			deepStrictEqual(h.events.slice(4), ["ask gateway", "spawn gateway"]);
			deepStrictEqual([h.last("gateway").args, h.last("gateway").at], [["bun", "new/main.ts"], 1_000]);
			ok(["bridge", "bridge-b", "updater"].every((name) => h.live.has(before[name]!)));
		},
	},
	{
		name: "restart-starts-the-new-gateway-only-after-the-old-one-ended",
		run: async (m) => {
			const h = harness(m, { endsOnRequest: false });
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			const restarted = h.supervisor.restart("gateway");
			await h.clock.advance(m.launchd.STOP_WAIT_MS - 1);
			strictEqual(h.procs.length, 2);
			await h.clock.advance(1);
			await restarted;
			deepStrictEqual(h.events.slice(2), ["ask gateway", `force gateway@${m.launchd.STOP_WAIT_MS}`, "spawn gateway"]);
			strictEqual(h.last("gateway").at, m.launchd.STOP_WAIT_MS);
		},
	},
	{
		name: "a-new-supervisor-takes-over-running-services-and-starts-nothing",
		run: async (m) => {
			const records = [record("bridge", 51, "t51"), record("gateway", 52, "t52"), record("bridge-b", 53, "t53"), record("updater", 54, "t54", { oneShot: true })];
			const h = harness(m, { records, live: [[51, "t51"], [52, "t52"], [53, "t53"], [54, "t54"]] });
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			deepStrictEqual([h.events, h.pids()], [[], { bridge: 51, gateway: 52, "bridge-b": 53, updater: 54 }]);
			// A taken-over process has no exit code: when it is gone it counts as an error end; the one-shot updater stays down.
			h.live.delete(53);
			h.live.delete(54);
			await h.clock.advance(m.core.ADOPTED_POLL_MS);
			deepStrictEqual([h.events, h.supervisor.status().map((service) => service.state)], [["spawn bridge-b"], ["running", "running", "running", "ended"]]);
		},
	},
	{
		name: "a-one-shot-job-that-was-cut-off-runs-again-and-one-that-ended-does-not",
		run: async (m) => {
			// The PC went off during an update: the job's process is in the record and gone. launchd runs it again at the next sign-in too.
			const cut = harness(m, { records: [record("updater", 54, "t54", { oneShot: true })] });
			await cut.supervisor.boot([]);
			deepStrictEqual(cut.events, ["spawn updater"]);
			cut.last("updater").exit(1);
			await cut.clock.advance(60_000);
			deepStrictEqual([cut.events, cut.saved()[0]!.process], [["spawn updater"], null]);
			const next = harness(m, { records: cut.saved() });
			await next.supervisor.boot([]);
			deepStrictEqual([next.events, next.supervisor.status()[0]!.state], [[], "ended"]);
		},
	},
	{
		name: "adopting-ends-what-a-dead-supervisor-left-and-starts-nothing",
		run: async (m) => {
			const h = harness(m, { records: [record("bridge", 60, "t60"), record("gateway", 61, "t61"), { ...record("bridge-b", 62, "t62"), stopped: true, process: null }], live: [[61, "t61"]] });
			deepStrictEqual(await h.supervisor.adopt(), ["gateway"]);
			deepStrictEqual(h.supervisor.status().map((service) => [service.name, service.state]), [["bridge", "ended"], ["gateway", "running"], ["bridge-b", "stopped"]]);
			// An adopted process has no exit event; its end is seen at the next check.
			const stopped = h.supervisor.stopAll();
			await h.clock.advance(m.core.ADOPTED_POLL_MS);
			await stopped;
			deepStrictEqual([h.events, h.live.size], [["ask gateway"], 0]);
			// The next start runs the bridge and the gateway again, and leaves the slot that was stopped by request.
			deepStrictEqual(h.saved().map((entry) => [entry.spec.name, entry.stopped]), [["bridge", false], ["gateway", false], ["bridge-b", true]]);
		},
	},
	{
		name: "a-saved-pid-that-now-belongs-to-another-program-is-never-ended",
		run: async (m) => {
			const h = harness(m, { records: [record("bridge", 60, "t60"), record("gateway", 61, "t61")], live: [[60, "someone else"], [61, "t61"]] });
			await h.supervisor.boot([]);
			deepStrictEqual([h.events, h.pids()], [["spawn bridge"], { bridge: 101, gateway: 61 }]);
			h.live.set(61, "someone else too");
			await h.supervisor.stop("gateway");
			await h.supervisor.stopAll();
			deepStrictEqual(h.events, ["spawn bridge", "ask bridge"]);
			ok(h.live.has(60) && h.live.has(61));
		},
	},
	{
		name: "a-service-it-started-itself-stops-also-while-its-start-time-is-unknown",
		run: async (m) => {
			const h = harness(m, { startTimes: false });
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			await h.supervisor.stop("gateway");
			await h.supervisor.stopAll();
			deepStrictEqual(h.events, ["spawn bridge", "spawn gateway", "ask gateway", "ask bridge"]);
			strictEqual(h.live.size, 0);
		},
	},
	{
		name: "removing-the-old-bridge-leaves-the-new-bridge-running-and-drops-its-record",
		run: async (m) => {
			const h = await updateLayout(m);
			const before = h.pids();
			await h.supervisor.remove("bridge");
			deepStrictEqual(h.events.slice(4), ["ask bridge"]);
			deepStrictEqual(h.saved().map((entry) => entry.spec.name), ["gateway", "bridge-b", "updater"]);
			ok(h.live.has(before["bridge-b"]!));
			strictEqual(h.pids()["bridge-b"], before["bridge-b"]);
			await rejects(h.supervisor.restart("bridge"), { code: "not_found" });
		},
	},
	{
		name: "a-stopped-service-keeps-its-record-and-stays-stopped-for-the-next-supervisor",
		run: async (m) => {
			const h = await updateLayout(m);
			await h.supervisor.stop("bridge-b");
			await h.clock.advance(60_000);
			deepStrictEqual(h.saved().find((entry) => entry.spec.name === "bridge-b"), { spec: spec("bridge-b", { env: { ZGW_RUNTIME_SLOT: "b" } }), process: null, stopped: true,
				lastExit: { code: 0, signal: null } });
			const next = harness(m, { records: h.saved(), live: [...h.live] });
			await next.supervisor.boot([]);
			deepStrictEqual(next.supervisor.status().map((service) => [service.name, service.state]), [["bridge", "running"], ["gateway", "running"], ["bridge-b", "stopped"], ["updater", "running"]]);
			deepStrictEqual(next.events, []);
		},
	},
	{
		name: "stop-all-ends-the-gateway-first-and-forces-what-is-left-after-STOP_WAIT_MS",
		run: async (m) => {
			const h = await updateLayout(m, { endsOnRequest: false });
			const stopped = h.supervisor.stopAll();
			await h.clock.advance(m.launchd.STOP_WAIT_MS - 1);
			deepStrictEqual(h.events.slice(4), ["ask gateway"]);
			await h.clock.advance(1);
			await h.clock.advance(m.launchd.STOP_WAIT_MS);
			await stopped;
			const wait = m.launchd.STOP_WAIT_MS;
			deepStrictEqual(h.events.slice(4), ["ask gateway", `force gateway@${wait}`, "ask bridge", "ask bridge-b", "ask updater",
				`force bridge@${2 * wait}`, `force bridge-b@${2 * wait}`, `force updater@${2 * wait}`]);
			deepStrictEqual(h.saved().map((entry) => entry.stopped), [false, false, false, false]);
		},
	},
	{
		name: "stop-all-stops-a-service-that-waits-for-its-next-start-and-a-normal-end-is-not-logged-as-a-leftover",
		run: async (m) => {
			const h = harness(m);
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			h.last("gateway").exit(1);
			await settle();
			strictEqual(h.supervisor.status()[1]!.state, "waiting");
			const stopped = h.supervisor.stopAll();
			strictEqual(h.supervisor.status()[0]!.state, "running");
			await stopped;
			deepStrictEqual(h.supervisor.status().map((service) => service.state), ["stopped", "stopped"]);
			await h.clock.advance(60_000);
			deepStrictEqual(h.events.slice(2), ["ask bridge"]);
			deepStrictEqual(h.logs.filter((line) => line.includes("still runs")), []);
		},
	},
	{
		name: "a-service-that-runs-takes-no-second-start-and-the-status-names-the-one-shot-runs",
		run: async (m) => {
			const h = await updateLayout(m);
			await rejects(h.supervisor.start(spec("bridge-b")), { code: "already_running" });
			await rejects(h.supervisor.runOnce(spec("updater")), { code: "already_running" });
			deepStrictEqual(h.supervisor.status().map((service) => [service.name, service.oneShot]), [["bridge", false], ["gateway", false], ["bridge-b", false], ["updater", true]]);
		},
	},
	{
		name: "a-restarted-service-is-kept-running-again-and-a-removed-one-never-comes-back",
		run: async (m) => {
			const h = harness(m, { endsOnRequest: false });
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			const act = async (action: Promise<unknown>) => {
				await h.clock.advance(m.launchd.STOP_WAIT_MS);
				await action;
			};
			await act(h.supervisor.stop("gateway"));
			await act(h.supervisor.restart("gateway"));
			strictEqual(h.saved()[1]!.stopped, false);
			const starts = () => h.events.filter((event) => event === "spawn gateway").length;
			h.last("gateway").exit(1);
			await h.clock.advance(10_000);
			strictEqual(starts(), 3);
			await act(h.supervisor.remove("gateway"));
			await h.clock.advance(60_000);
			deepStrictEqual([starts(), h.supervisor.status().map((service) => service.name)], [3, ["bridge"]]);
		},
	},
	{
		name: "a-service-added-while-it-runs-is-saved-with-its-pid-and-start-time",
		run: async (m) => {
			const h = harness(m);
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			await h.supervisor.start(spec("bridge-b"));
			const { pid } = h.last("bridge-b");
			deepStrictEqual(h.saved().at(-1), { spec: spec("bridge-b"), process: { pid, started: `t${pid}` }, stopped: false, lastExit: null });
		},
	},
	{
		name: "only-the-named-windows-process-takes-an-end-request-and-ends-after-its-answer",
		run: async (m) => {
			const ended = Promise.withResolvers<string>();
			const calls: string[] = [];
			const end = () => { calls.push("end"); ended.resolve("ended"); };
			strictEqual(m.shutdown.shutdownAnswer({ action: "shutdown", pid: 7 }, end, 7, "darwin"), null);
			for (const other of [null, "shutdown", { action: "reload", pid: 7 }]) strictEqual(m.shutdown.shutdownAnswer(other, end, 7, "win32"), null);
			const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (request) => {
				if (request.headers.get("authorization") !== "Bearer t0ken") return new Response(null, { status: 401 });
				return m.shutdown.shutdownAnswer(await request.json(), end, 7, "win32") ?? new Response(null, { status: 400 });
			} });
			const url = `http://127.0.0.1:${server.port}/`;
			try {
				strictEqual(await m.shutdown.requestShutdown(url, "wrong", 7), false);
				strictEqual(await m.shutdown.requestShutdown(url, "t0ken", 8), false);
				strictEqual(await m.shutdown.requestShutdown(url, "t0ken", 7), true);
				strictEqual(await Promise.race([ended.promise, Bun.sleep(5_000)]), "ended");
				deepStrictEqual(calls, ["end"]);
			} finally { await server.stop(true); }
			strictEqual(await m.shutdown.requestShutdown(url, "t0ken", 7), false);
			const env = { ZGW_PORT: "8700", ZGW_OMO_PORT: "18990" };
			deepStrictEqual(["gateway", "bridge", "bridge-b", "updater"].map((name) => m.shutdown.shutdownUrl({ name, env })),
				["http://127.0.0.1:8700/internal/runtime", "http://127.0.0.1:18990/internal/generation", "http://127.0.0.1:18990/internal/generation", null]);
		},
	},
	{
		name: "a-service-that-ends-lets-the-answers-under-way-leave-first-but-waits-for-none-forever",
		run: async (m) => {
			const wait = async (pending: number[]) => {
				const slept: number[] = [];
				await m.shutdown.answersLeft(() => pending.length > 1 ? pending.shift()! : pending[0]!, async (ms) => { slept.push(ms); });
				return slept;
			};
			deepStrictEqual(await wait([0]), []);
			deepStrictEqual(await wait([2, 1, 0]), [100, 100]);
			strictEqual((await wait([1])).reduce((sum, ms) => sum + ms, 0), 3_000);
		},
	},
	{
		name: "stop-forces-at-once-where-a-normal-end-cannot-be-asked",
		run: async (m) => {
			const h = harness(m, { askable: false });
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			await h.supervisor.stop("gateway");
			deepStrictEqual(h.events.slice(2), ["ask gateway", "force gateway@0"]);
			strictEqual(h.live.size, 1);
			deepStrictEqual(h.logs.filter((line) => line.includes("after the forced end")), []);
		},
	},
	{
		name: "stop-cancels-a-pending-restart",
		run: async (m) => {
			const h = harness(m);
			await h.supervisor.boot([spec("bridge"), spec("gateway")]);
			h.last("bridge").exit(1);
			await h.clock.advance(1_000);
			await h.supervisor.stop("bridge");
			await h.clock.advance(60_000);
			deepStrictEqual([h.procs.length, h.supervisor.status()[0]!.state], [2, "stopped"]);
		},
	},
	{
		name: "detach-leaves-every-service-running-and-watches-nothing",
		run: async (m) => {
			const h = harness(m, { records: [record("bridge", 51, "t51")], live: [[51, "t51"]] });
			await h.supervisor.boot([]);
			await h.supervisor.start(spec("gateway"));
			h.supervisor.detach();
			h.last("gateway").exit(1);
			await h.clock.advance(60_000);
			deepStrictEqual([h.events, h.clock.pending, h.live.has(51)], [["spawn gateway"], 0, true]);
			strictEqual(h.saved().find((entry) => entry.spec.name === "gateway")!.process!.pid, h.last("gateway").pid);
		},
	},
	{
		name: "a-second-supervisor-sees-the-live-one-and-leaves-its-lock",
		run: (m) => {
			const data = new Map([["/l", "41\n"]]);
			const files: Core.LockFiles = { create: (path, text) => !data.has(path) && (data.set(path, text), true), read: (path) => data.get(path) ?? null, remove: (path) => { data.delete(path); } };
			deepStrictEqual(m.core.acquireLock(files, () => false, "/new", 40), { kind: "owner", tookOver: null });
			strictEqual(data.get("/new"), "40\n");
			deepStrictEqual(m.core.acquireLock(files, (pid) => pid === 41, "/l", 42), { kind: "running", pid: 41 });
			strictEqual(data.get("/l"), "41\n");
			deepStrictEqual(m.core.acquireLock(files, () => false, "/l", 42), { kind: "owner", tookOver: 41 });
			strictEqual(data.get("/l"), "42\n");
			data.set("/l", "");
			deepStrictEqual(m.core.acquireLock(files, () => true, "/l", 43), { kind: "owner", tookOver: null });
		},
	},
	{
		name: "a-spec-must-run-in-the-zigmini-home-with-a-plain-name",
		run: (m) => {
			deepStrictEqual(m.core.parseSpec({ ...spec("bridge-b"), oneShot: false }, HOME), spec("bridge-b"));
			strictEqual(m.core.parseSpec({ ...spec("updater"), oneShot: true }, HOME).oneShot, true);
			for (const bad of [{ ...spec("x"), workingDirectory: "/pkg" }, spec("Bridge"), spec("a/b"), { ...spec("x"), args: [] }, { ...spec("x"), env: { A: 1 } }, { ...spec("x"), env: null },
				{ ...spec("x"), env: "text" }, { ...spec("x"), log: "" }, { ...spec("x"), log: 1 }, { ...spec("x"), oneShot: "yes" }, null]) {
				throws(() => m.core.parseSpec(bad, HOME), { code: "bad_spec" });
			}
		},
	},
	{
		name: "windows-environment-has-one-path-with-bun-first-and-a-mac-keeps-the-plist-environment",
		run: (m) => {
			const ctx = context(m);
			const agent = m.launchd.agentSpec(ctx, "gateway", {});
			const windows = m.core.serviceSpec("gateway", agent, "C:\\Users\\u\\.bun\\bin\\bun.exe", {}, { Path: "C:\\Windows\\System32", SystemRoot: "C:\\Windows" }, "win32");
			deepStrictEqual([windows.env.PATH, windows.env.Path, windows.env.SystemRoot, windows.env.ZIGMINI_HOME], [`${COMMAND_FOLDER};C:\\Users\\u\\.bun\\bin;C:\\Windows\\System32`, undefined, "C:\\Windows", HOME]);
			for (const saved of ["D:\\t", `D:\\t;${COMMAND_FOLDER.toLowerCase()}`]) {
				strictEqual(m.core.serviceSpec("gateway", m.launchd.agentSpec(ctx, "gateway", { PATH: saved }), "C:\\b\\bun.exe", { PATH: saved }, {}, "win32").env.PATH, `${COMMAND_FOLDER};D:\\t`);
			}
			for (const name of m.launchd.RUN_SERVICES) {
				const plist = m.launchd.agentSpec(ctx, name, { A: "1" });
				deepStrictEqual(m.core.serviceSpec(name, plist, ctx.bunPath, { A: "1" }, { SystemRoot: "C:\\Windows" }, "darwin"),
					{ name, args: plist.args, workingDirectory: plist.workingDirectory, env: plist.env, log: plist.log });
			}
			strictEqual(m.core.serviceSpec("updater", m.launchd.updaterSpec(ctx, {}), ctx.bunPath, {}, {}, "darwin").oneShot, true);
		},
	},
	{
		name: "a-new-home-runs-its-bridge-from-a-copy-as-slot-a-and-a-slot-record-is-followed-as-it-is",
		run: (m) => {
			const root = mkdtempSync(join(tmpdir(), "zgw-first-"));
			try {
				const [pkg, home] = [join(root, "pkg"), join(root, "home")];
				mkdirSync(join(pkg, "host/omo-bridge"), { recursive: true });
				mkdirSync(join(home, "omo/5.0.0-zgw.7"), { recursive: true });
				symlinkSync("5.0.0-zgw.7", join(home, "omo/current"));
				writeFileSync(join(pkg, "package.json"), '{"version":"9.9.9"}');
				writeFileSync(join(pkg, "host/omo-bridge/bridge.ts"), "first");
				const env = { ZIGMINI_HOME: home, ZGW_OMO_PORT: "4100" };
				const ctx = { ...context(m), packageRoot: pkg, paths: m.paths.runtimePaths(env, () => false), env };
				const services = () => m.services.firstServices(ctx, {}, { SystemRoot: "C:\\Windows" }, new Date(0), "win32");
				const [bridge, gateway] = services();
				const saved = JSON.parse(readFileSync(ctx.paths.slotsFile, "utf8"));
				const { snapshot } = saved.slots[0];
				deepStrictEqual(saved, { schema: 1, slots: [{ slot: "a", state: "active", port: 4100, version: "9.9.9", snapshot, engine: "5.0.0-zgw.7", since: "1970-01-01T00:00:00.000Z" }] });
				strictEqual(readFileSync(join(snapshot, "host/omo-bridge/bridge.ts"), "utf8"), "first");
				ok(snapshot.startsWith(join(home, "generations", "9.9.9-")));
				deepStrictEqual([bridge!.name, bridge!.args[1], bridge!.workingDirectory, bridge!.env.ZGW_RUNTIME_SLOT, bridge!.env.ZGW_RUNTIME_ENGINE, bridge!.env.ZGW_OMO_PORT, bridge!.env.SystemRoot],
					["bridge", join(snapshot, "host/omo-bridge/bridge.ts"), home, "a", "5.0.0-zgw.7", "4100", "C:\\Windows"]);
				deepStrictEqual([gateway!.name, gateway!.args[1], gateway!.env.ZGW_RUNTIME_SLOT], ["gateway", join(pkg, "src/main.ts"), undefined]);

				writeFileSync(join(pkg, "package.json"), "{}");
				rmSync(ctx.paths.slotsFile);
				services();
				strictEqual(JSON.parse(readFileSync(ctx.paths.slotsFile, "utf8")).slots[0].version, "unknown");

				// After an update the active slot is b: it starts, and the package is not copied again.
				writeFileSync(join(pkg, "host/omo-bridge/bridge.ts"), "second");
				const other = { slot: "b", state: "active", port: 4101, version: "9.9.10", snapshot: join(home, "generations/other"), engine: null, since: "x" };
				const text = JSON.stringify({ schema: 1, slots: [{ ...saved.slots[0], state: "draining" }, other] });
				writeFileSync(ctx.paths.slotsFile, text);
				const [next] = services();
				deepStrictEqual([next!.name, next!.args[1], next!.env.ZGW_RUNTIME_SLOT, next!.env.ZGW_OMO_PORT, next!.log], ["bridge-b", join(other.snapshot, "host/omo-bridge/bridge.ts"), "b", "4101", join(home, "logs/bridge-b.log")]);
				deepStrictEqual([readFileSync(ctx.paths.slotsFile, "utf8"), existsSync(other.snapshot)], [text, false]);
			} finally { rmSync(root, { recursive: true, force: true }); }
		},
	},
	{
		name: "838-the-first-slot-record-and-services-have-the-bridge-port-of-config-env-and-a-record-keeps-its-own",
		run: (m) => {
			const root = mkdtempSync(join(tmpdir(), "zgw-first-port-"));
			try {
				const [pkg, home] = [join(root, "package"), join(root, "home")];
				mkdirSync(join(pkg, "host/omo-bridge"), { recursive: true });
				mkdirSync(join(home, "omo/5.0.0-zgw.7"), { recursive: true });
				symlinkSync("5.0.0-zgw.7", join(home, "omo/current"));
				writeFileSync(join(pkg, "package.json"), '{"version":"9.9.9"}');
				writeFileSync(join(pkg, "host/omo-bridge/bridge.ts"), "first");
				// The terminal names another port, or none, which is the default port another zigmini of this computer may use.
				const first = (port: string, given: Record<string, string>) => {
					const text = `ZGW_OMO_PORT=${port}\n`;
					writeFileSync(join(home, "config.env"), text);
					const ctx = { ...m.launchd.systemContext({ ZIGMINI_HOME: home, ...given }), packageRoot: pkg };
					const [bridge, gateway] = m.services.firstServices(ctx, m.launchd.parseConfigEnv(text), {}, new Date(0), "win32");
					return [JSON.parse(readFileSync(ctx.paths.slotsFile, "utf8")).slots[0].port, bridge!.env.ZGW_OMO_PORT, gateway!.env.ZGW_OMO_PORT];
				};
				deepStrictEqual(first("18703", { ZGW_OMO_PORT: "18990" }), [18703, "18703", "18703"]);
				// Both follow the record; `start` and `restart` bring an edited port into it first (port-follow.guards.ts).
				deepStrictEqual(first("18704", {}), [18703, "18703", "18703"]);
				rmSync(join(home, "run/runtime-slots.json"));
				deepStrictEqual(first("18704", {}), [18704, "18704", "18704"]);
			} finally { rmSync(root, { recursive: true, force: true }); }
		},
	},
	{
		name: "a-forced-end-falls-back-to-the-process-itself-where-taskkill-is-refused-and-the-start-time-needs-no-wmi",
		run: (m) => {
			for (const [code, killed] of [[0, []], [128, []], [1, [77]], [null, [77]]] as const) {
				const ran: unknown[] = [], kills: number[] = [];
				m.windowsProcess.endTree(77, { run: (command) => { ran.push(command); return code; }, kill: (pid) => { kills.push(pid); } });
				deepStrictEqual([ran, kills], [[m.windowsProcess.taskkillCommand(77)], killed]);
			}
			deepStrictEqual(m.core.processStartCommand(77, "darwin"), ["ps", "-o", "lstart=", "-p", "77"]);
			const windows = m.core.processStartCommand(77, "win32", "C:\\Windows");
			deepStrictEqual(windows.slice(0, 4), ["C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", "-NoProfile", "-NonInteractive", "-Command"]);
			ok(windows[4]!.includes("Get-Process -Id 77 ") && windows[4]!.includes("StartTime") && !/Cim|Wmi/i.test(windows[4]!));
		},
	},
	{
		name: "control-takes-only-versioned-requests-with-the-token",
		run: async (m) => {
			const seen: Control.ControlRequest[] = [];
			const server = m.control.serveControl("t0ken", HOME, async (request) => {
				seen.push(request);
				if (request.action === "stop") throw new m.core.SupervisorError("not_found", request.name);
				if (request.action === "stopAll") throw new Error("a fault of the supervisor");
				return { done: request.action };
			});
			try {
				const call = async (body: unknown, token: string | null = "t0ken", path = "/request") => {
					const response = await fetch(`http://127.0.0.1:${server.port}${path}`, { method: "POST", body: JSON.stringify(body),
						headers: token === null ? {} : { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2_000) });
					return [response.status, await response.json().catch(() => null)];
				};
				const v = m.control.SUPERVISOR_PROTOCOL;
				deepStrictEqual(await call({ version: v, action: "status" }, null), [401, null]);
				deepStrictEqual(await call({ version: v, action: "status" }, "wrong"), [401, null]);
				deepStrictEqual(await call({ version: v, action: "status" }, "t0ken", "/status"), [404, null]);
				deepStrictEqual(await call({ version: v + 1, action: "status" }), [409, { ok: false, error: "protocol_version", version: v }]);
				deepStrictEqual((await call({ version: v, action: "kill" }))[0], 400);
				deepStrictEqual((await call({ version: v, action: "start", spec: { ...spec("x"), workingDirectory: "/pkg" } }))[0], 400);
				deepStrictEqual(await call({ version: v, action: "stop", name: "nope" }), [404, { ok: false, error: "not_found", detail: "not_found: nope" }]);
				deepStrictEqual(await call({ version: v, action: "restart", name: "gateway" }), [200, { ok: true, result: { done: "restart" } }]);
				deepStrictEqual(seen, [{ action: "stop", name: "nope" }, { action: "restart", name: "gateway" }]);
				// A fault is never answered as a result.
				deepStrictEqual(await call({ version: v, action: "stopAll" }), [500, { ok: false, error: "internal_error", detail: "Error: a fault of the supervisor" }]);
			} finally { server.stop(true); }
		},
	},
	{
		name: "970-a-control-record-keeps-its-version-is-valid-without-one-and-drops-one-that-is-not-text",
		run: (m) => {
			const root = mkdtempSync(join(tmpdir(), "zgw-control-"));
			try {
				const file = join(root, "supervisor.json");
				const read = (value: object) => {
					writeFileSync(file, JSON.stringify(value));
					return m.control.readControl(file);
				};
				strictEqual(m.control.readControl(file), null);
				const old = { pid: 7, port: 8, token: "t", protocol: 1 };
				deepStrictEqual(read(old), old);
				deepStrictEqual(read({ ...old, version: "4.1.0-beta" }), { ...old, version: "4.1.0-beta" });
				deepStrictEqual(read({ ...old, version: 5 }), old);
				for (const key of Object.keys(old)) strictEqual(read({ ...old, [key]: undefined }), null, key);
			} finally { rmSync(root, { recursive: true, force: true }); }
		},
	},
	{
		name: "970-the-supervisor-writes-the-version-of-its-package-and-none-when-that-cannot-be-read",
		run: async (m) => {
			const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
			for (const [text, want] of [['{"version":"9.9.9"}', { version: "9.9.9" }], ["not json", {}]] as const) {
				const root = mkdtempSync(join(tmpdir(), "zgw-version-"));
				const before = signals.map((name) => process.listeners(name));
				try {
					const [pkg, home] = [join(root, "package"), join(root, "home")];
					const run = join(home, "run");
					mkdirSync(pkg);
					mkdirSync(run, { recursive: true });
					writeFileSync(join(pkg, "package.json"), text);
					const ctx = { ...m.launchd.systemContext({ ZIGMINI_HOME: home }), packageRoot: pkg };
					// A slot record and only a stopped service: the supervisor starts no program.
					writeFileSync(ctx.paths.slotsFile, JSON.stringify({ schema: 1, slots: [{ slot: "a", state: "active", port: 4100, version: "1", snapshot: join(home, "generations/1"), engine: null, since: "" }] }));
					const gateway = spec("gateway", { workingDirectory: home, log: join(home, "logs/gateway.log") });
					writeFileSync(join(run, "supervisor-services.json"), JSON.stringify({ version: 1, services: [{ spec: gateway, process: null, stopped: true, lastExit: null }] }));
					const file = join(run, "supervisor.json");
					const written = new Promise<void>((resolve, reject) => {
						const watcher = watch(run);
						const timer = setTimeout(() => { watcher.close(); reject(new Error("control_record_missing")); }, 5_000);
						watcher.on("change", () => {
							if (!existsSync(file)) return;
							clearTimeout(timer);
							watcher.close();
							resolve();
						});
					});
					const ended = m.main.main([], process.platform, ctx);
					await Promise.race([written, ended.then((code) => { throw new Error(`supervisor_ended:${code}`); })]);
					const record = JSON.parse(readFileSync(file, "utf8")) as Control.ControlRecord;
					await m.control.supervisorRequest(m.control.readControl(file)!, { action: "stopAll" });
					strictEqual(await ended, 0);
					deepStrictEqual("version" in record ? { version: record.version } : {}, want);
				} finally {
					// main() listens for the signals of its own process, which here is the test's.
					signals.forEach((name, i) => { for (const listener of process.listeners(name)) if (!before[i]!.includes(listener)) process.removeListener(name, listener); });
					rmSync(root, { recursive: true, force: true });
				}
			}
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/supervisor/core.ts", anchor: "export function parseSpec(" },
	{ file: "src/supervisor/core.ts", anchor: "export function acquireLock(" },
	{ file: "src/supervisor/core.ts", anchor: "export function serviceSpec(" },
	{ file: "src/runtime/windows-process.ts", anchor: "export function endTree(" },
	{ file: "src/supervisor/core.ts", anchor: "export function processStartCommand(" },
	{ file: "src/supervisor/core.ts", anchor: "export function createSupervisor(" },
	{ file: "src/supervisor/control.ts", anchor: "export function serveControl(" },
	{ file: "src/supervisor/control.ts", anchor: "export function readControl(" },
	{ file: "src/supervisor/main.ts", anchor: "const version = installedVersion(ctx.packageRoot);", lines: 1 },
	{ file: "src/supervisor/main.ts", anchor: "const record: ControlRecord = {", lines: 1 },
	{ file: "src/runtime/shutdown-request.ts", anchor: "export function shutdownAnswer(" },
	{ file: "src/runtime/shutdown-request.ts", anchor: "export async function answersLeft(" },
	{ file: "src/runtime/shutdown-request.ts", anchor: "export function shutdownUrl(" },
	{ file: "src/runtime/shutdown-request.ts", anchor: "export async function requestShutdown(" },
	{ file: "src/supervisor/services.ts", anchor: "export function firstServices(" },
	{ file: "src/supervisor/services.ts", anchor: "function savedBridges(" },
];
