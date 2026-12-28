import { type AgentSpec, KILL_WAIT_MS, STOP_WAIT_MS, THROTTLE_SECONDS } from "../cli/launchd.ts";
import { isWindows, platformPath } from "../runtime/platform.ts";
import { childEnv, powershellCommand } from "../runtime/windows-process.ts";
import { commandFolder } from "./account.ts";

/**
 * Improvement 700: the Windows supervisor does for each service what launchd does for each plist on a Mac (src/cli/launchd.ts
 * plistXml: KeepAlive SuccessfulExit=false, ThrottleInterval), with services added and removed while it runs, because an update
 * runs two bridge slots side by side (G-supervisor-conditions S1-S13). Nothing on a Mac runs it. Processes, clock and files come
 * in through `SupervisorDeps` and `ServiceStore`, so tests drive it with a fake clock.
 */

/** How often a service this supervisor did not start (it took it over, S10) is checked; it has no exit event to wait on. */
export const ADOPTED_POLL_MS = 1_000;

/** The saved form of a service, the plist of a Mac (S2): launchd's AgentSpec with a name instead of a label. */
export interface ServiceSpec extends Pick<AgentSpec, "args" | "workingDirectory" | "log"> {
	readonly name: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	/** Runs once and is never started again (the updater, the restarter). */
	readonly oneShot?: boolean;
}

export interface ExitStatus { readonly code: number | null; readonly signal: string | null }

/** A process and its start time; the pair names it, because Windows and macOS reuse process numbers (S10). */
export interface ProcessRef { readonly pid: number; readonly started: string }

export interface ServiceRecord {
	readonly spec: ServiceSpec;
	readonly process: ProcessRef | null;
	/** Stopped by request (stop): a supervisor that starts again leaves it stopped. */
	readonly stopped: boolean;
	readonly lastExit: ExitStatus | null;
}

export interface ServiceStore {
	readonly read: () => ServiceRecord[];
	readonly write: (records: readonly ServiceRecord[]) => void;
}

export interface SupervisorDeps {
	/** Starts a service detached from the supervisor (S9), so it outlives the supervisor. */
	readonly spawn: (spec: ServiceSpec) => { readonly pid: number; readonly exited: Promise<ExitStatus> };
	/** The start time of a running process as the system reports it, or null when there is no such process. */
	readonly processStart: (pid: number) => Promise<string | null>;
	readonly alive: (pid: number) => boolean;
	readonly now: () => number;
	/** Runs `run` after `ms`; the result cancels it. */
	readonly later: (ms: number, run: () => void) => () => void;
	/** Asks a service to end normally; false when it did not take the request, so the end is forced at once. */
	readonly requestEnd: (service: ServiceSpec, pid: number) => Promise<boolean>;
	/** Ends the process tree of one service, never anything else (S6). */
	readonly forceEnd: (pid: number) => void;
	readonly log: (text: string) => void;
}

export type SupervisorErrorCode = "bad_request" | "bad_spec" | "not_found" | "already_running" | "not_started";

export class SupervisorError extends Error {
	constructor(readonly code: SupervisorErrorCode, detail = "") {
		super(detail === "" ? code : `${code}: ${detail}`);
	}
}

const NAME = /^[a-z][a-z0-9-]{0,31}$/;

function strings(value: unknown): value is string[] {
	return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** Checks a spec from a request or the saved file. The working folder is always the home (S4): a running program's folder cannot be moved or deleted on Windows. */
export function parseSpec(value: unknown, home: string): ServiceSpec {
	const spec = value as Partial<Record<keyof ServiceSpec, unknown>> | null;
	if (typeof spec !== "object" || spec === null) throw new SupervisorError("bad_spec", "not an object");
	if (typeof spec.name !== "string" || !NAME.test(spec.name)) throw new SupervisorError("bad_spec", "name");
	if (!strings(spec.args) || spec.args.length === 0) throw new SupervisorError("bad_spec", "args");
	if (spec.workingDirectory !== home) throw new SupervisorError("bad_spec", "workingDirectory must be the zigmini home");
	if (typeof spec.log !== "string" || spec.log === "") throw new SupervisorError("bad_spec", "log");
	const env = spec.env as Record<string, unknown> | undefined;
	if (typeof env !== "object" || env === null || !Object.values(env).every((item) => typeof item === "string")) throw new SupervisorError("bad_spec", "env");
	if (spec.oneShot !== undefined && typeof spec.oneShot !== "boolean") throw new SupervisorError("bad_spec", "oneShot");
	return { name: spec.name, args: spec.args, workingDirectory: spec.workingDirectory, env: env as Record<string, string>, log: spec.log, ...(spec.oneShot ? { oneShot: true } : {}) };
}

export type LockResult = { readonly kind: "owner"; readonly tookOver: number | null } | { readonly kind: "running"; readonly pid: number };

/** The files the lock needs; the exclusive create is what makes two supervisors of one home impossible. */
export interface LockFiles {
	/** Writes the file only when it does not exist yet; false when it does. */
	readonly create: (path: string, text: string) => boolean;
	readonly read: (path: string) => string | null;
	readonly remove: (path: string) => void;
}

/**
 * One supervisor per home. A lock whose pid is gone belongs to a supervisor that died (a forced end or a logoff gives it no
 * chance to remove it), so it is taken over. It is removed only while it still holds the text read, so two supervisors taking
 * over at once do not remove each other's new lock; the exclusive create then decides.
 */
export function acquireLock(files: LockFiles, alive: (pid: number) => boolean, path: string, pid: number): LockResult {
	for (let attempt = 0; attempt < 3; attempt++) {
		if (files.create(path, `${pid}\n`)) return { kind: "owner", tookOver: null };
		const text = files.read(path);
		if (text === null) continue;
		const holder = Number(text.trim());
		const known = Number.isInteger(holder) && holder > 0;
		if (known && alive(holder)) return { kind: "running", pid: holder };
		if (files.read(path) === text) files.remove(path);
		if (files.create(path, `${pid}\n`)) return { kind: "owner", tookOver: known ? holder : null };
	}
	throw new Error("supervisor_lock_busy");
}

export function releaseLock(files: LockFiles, path: string, pid: number): void {
	if (files.read(path) === `${pid}\n`) files.remove(path);
}

/**
 * A launchd agent spec as a supervisor service. A Mac keeps exactly the plist environment. Windows keeps the supervisor's own
 * variables (programs there need SystemRoot, TEMP, USERPROFILE), and its PATH is Bun's folder in front of the inherited one:
 * serviceEnvironment writes a Mac path list. A PATH in config.env still wins, as on a Mac. The folder of the `zigmini` command
 * comes first in either case: agents run it, and setup saved a PATH from before that folder existed.
 */
export function serviceSpec(name: string, agent: AgentSpec, bunPath: string, config: Readonly<Record<string, string>>,
	base: Readonly<Record<string, string | undefined>>, platform: string = process.platform): ServiceSpec {
	const spec = { name, args: agent.args, workingDirectory: agent.workingDirectory, log: agent.log, ...(agent.oneShot ? { oneShot: true } : {}) };
	if (!isWindows(platform)) return { ...spec, env: agent.env };
	const path = platformPath(platform);
	const inherited = Object.entries(base).find(([key]) => key.toUpperCase() === "PATH")?.[1];
	const folders = config.PATH ?? [path.dirname(bunPath), ...(inherited ? [inherited] : [])].join(path.delimiter);
	const command = commandFolder(agent.workingDirectory);
	const searchPath = [command, ...folders.split(path.delimiter).filter((folder) => folder.toLowerCase() !== command.toLowerCase())].join(path.delimiter);
	return { ...spec, env: childEnv(base, { ...agent.env, PATH: searchPath }, platform) };
}

/**
 * The command that prints a process's start time. Windows: Get-Process, in UTC so a time zone change does not make a service a
 * stranger. It needs no administrator for one's own processes and, unlike the CIM classes, no WMI (endTree).
 */
export function processStartCommand(pid: number, platform: string = process.platform, systemRoot = process.env.SystemRoot ?? "C:\\Windows"): string[] {
	if (!isWindows(platform)) return ["ps", "-o", "lstart=", "-p", String(pid)];
	return powershellCommand(`(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`, systemRoot);
}

export interface ServiceStatus {
	readonly name: string;
	readonly pid: number | null;
	/** waiting: between an error end and the next start; ended: exit 0 or a one-shot run, not started again; stopped: by request. */
	readonly state: "running" | "waiting" | "ended" | "stopped";
	readonly oneShot: boolean;
	readonly lastExit: ExitStatus | null;
}

export interface Supervisor {
	/** Takes over the services of the saved records that still run (S10) and starts the others; `defaults` fill an empty store. */
	readonly boot: (defaults: readonly ServiceSpec[]) => Promise<void>;
	/** Takes over the saved services that still run and starts nothing, so that stopAll can end what a dead supervisor left; their names. */
	readonly adopt: () => Promise<string[]>;
	readonly start: (spec: ServiceSpec) => Promise<void>;
	readonly stop: (name: string) => Promise<void>;
	readonly remove: (name: string) => Promise<void>;
	/** S7: ends the service, reads its saved record again (with `spec` saved first when given) and starts it at once. */
	readonly restart: (name: string, spec?: ServiceSpec) => Promise<void>;
	readonly runOnce: (spec: ServiceSpec) => Promise<void>;
	readonly status: () => ServiceStatus[];
	/** Ends every service, the gateway first so it never runs without its bridges. The records stay, so the next boot starts them. */
	readonly stopAll: () => Promise<void>;
	/** Leaves every service running and stops watching them, for a supervisor that ends or hands over (S9, S13). */
	readonly detach: () => void;
}

/** `own`: this supervisor started it, and the system keeps the number of a child for it until its end has been reported. */
interface Proc { readonly pid: number; readonly own: boolean; started: string; readonly ended: Promise<ExitStatus> }

interface Slot {
	spec: ServiceSpec;
	proc: Proc | null;
	state: ServiceStatus["state"];
	stopped: boolean;
	/** A stop, restart or remove is ending it: its end is not a crash. */
	ending: boolean;
	lastStart: number;
	lastExit: ExitStatus | null;
	cancel: (() => void) | null;
}

/**
 * Starts a service again when it ends with an error or a signal, no sooner than THROTTLE_SECONDS after its last start. Exit 0 is
 * a deliberate end (the consent refusal, the schema guard, a slot bridge that is not active: host/omo-bridge/bridge.ts) and a
 * one-shot service never starts again (S5). Operations on one service run one after the other; other services are untouched (S6).
 */
export function createSupervisor(deps: SupervisorDeps, store: ServiceStore): Supervisor {
	const slots = new Map<string, Slot>();
	const queues = new Map<string, Promise<unknown>>();
	const watches = new Set<() => void>();
	let detached = false;

	const save = () => {
		if (detached) return;
		store.write([...slots.values()].map((slot) => ({ spec: slot.spec, process: slot.proc === null ? null : { pid: slot.proc.pid, started: slot.proc.started },
			stopped: slot.stopped, lastExit: slot.lastExit })));
	};

	const serial = <T>(name: string, op: () => Promise<T>): Promise<T> => {
		const next = (queues.get(name) ?? Promise.resolve()).then(op);
		queues.set(name, next.catch(() => undefined));
		return next;
	};

	const need = (name: string) => {
		const slot = slots.get(name);
		if (slot === undefined) throw new SupervisorError("not_found", name);
		return slot;
	};

	const cancelRestart = (slot: Slot) => {
		slot.cancel?.();
		slot.cancel = null;
	};

	const afterEnd = (slot: Slot, status: ExitStatus) => {
		slot.lastExit = status;
		const { name } = slot.spec;
		if (detached) return;
		if (slot.ending || slot.stopped) slot.state = "stopped";
		else if (slot.spec.oneShot || (status.code === 0 && status.signal === null)) {
			slot.state = "ended";
			deps.log(`${name} ended (code ${status.code ?? "-"}); not started again`);
		} else {
			slot.state = "waiting";
			const delay = Math.max(0, slot.lastStart + THROTTLE_SECONDS * 1000 - deps.now());
			deps.log(`${name} ended (code ${status.code ?? "-"}, signal ${status.signal ?? "-"}); starting again in ${Math.ceil(delay / 1000)} s`);
			slot.cancel = deps.later(delay, () => void launch(slot));
		}
		save();
	};

	const track = (slot: Slot, proc: Proc) => {
		slot.proc = proc;
		slot.state = "running";
		void proc.ended.then((status) => {
			if (slot.proc !== proc) return;
			slot.proc = null;
			afterEnd(slot, status);
		});
	};

	/** Resolves to why the process could not be made, or null. */
	const launch = async (slot: Slot): Promise<string | null> => {
		slot.cancel = null;
		slot.lastStart = deps.now();
		let child: ReturnType<SupervisorDeps["spawn"]>;
		try {
			child = deps.spawn(slot.spec);
		} catch (error) {
			const { message } = error as Error;
			deps.log(`${slot.spec.name} did not start: ${message}`);
			afterEnd(slot, { code: null, signal: null });
			return message;
		}
		const proc: Proc = { pid: child.pid, own: true, started: "", ended: child.exited };
		track(slot, proc);
		deps.log(`${slot.spec.name} started (pid ${child.pid})`);
		proc.started = await deps.processStart(child.pid) ?? "";
		if (slot.proc === proc) save();
		return null;
	};

	/** A process this supervisor did not start has no exit event; it ends when its pid is gone. Its exit code is unknown. */
	const adopted = (ref: ProcessRef): Proc => {
		let cancel = () => {};
		const ended = new Promise<ExitStatus>((resolve) => {
			const tick = () => {
				watches.delete(cancel);
				if (!deps.alive(ref.pid)) return resolve({ code: null, signal: null });
				cancel = deps.later(ADOPTED_POLL_MS, tick);
				watches.add(cancel);
			};
			cancel = deps.later(ADOPTED_POLL_MS, tick);
			watches.add(cancel);
		});
		return { ...ref, own: false, ended };
	};

	/** The process is still the one of the record: same pid and the same start time. */
	const same = async (ref: ProcessRef) => ref.started !== "" && deps.alive(ref.pid) && await deps.processStart(ref.pid) === ref.started;

	const endsWithin = (proc: Proc, ms: number) => new Promise<boolean>((resolve) => {
		const cancel = deps.later(ms, () => resolve(false));
		void proc.ended.then(() => {
			cancel();
			resolve(true);
		});
	});

	/** S8: ask, wait STOP_WAIT_MS, then force this one tree. A pid that now belongs to another program is left alone (S10). */
	const end = async (slot: Slot) => {
		const proc = slot.proc;
		if (proc === null) return;
		const { name } = slot.spec;
		// A start time is slow to read on Windows; an own child needs none, so a stop right after a restart still ends it.
		const ours = async () => proc.own ? slot.proc === proc : await same(proc);
		if (await ours()) {
			const asked = await deps.requestEnd(slot.spec, proc.pid);
			if (asked && await endsWithin(proc, STOP_WAIT_MS)) return;
			deps.log(asked ? `${name} still runs ${STOP_WAIT_MS / 1000} s after the end request; forcing it`
				: `${name} did not take the end request; forcing it`);
			if (await ours()) deps.forceEnd(proc.pid);
		} else if (deps.alive(proc.pid)) {
			deps.log(`${name}: pid ${proc.pid} now belongs to another program (other start time); not ended`);
			slot.proc = null;
			afterEnd(slot, { code: null, signal: null });
			return;
		}
		if (!await endsWithin(proc, KILL_WAIT_MS)) deps.log(`${name} pid ${proc.pid} still runs ${KILL_WAIT_MS / 1000} s after the forced end`);
	};

	const fresh = (spec: ServiceSpec, previous?: Slot): Slot => ({ spec, proc: null, state: "waiting", stopped: false, ending: false,
		lastStart: 0, lastExit: previous?.lastExit ?? null, cancel: null });

	const running = (slot: Slot | undefined) => slot !== undefined && (slot.proc !== null || slot.state === "waiting");

	const load = (records: readonly ServiceRecord[]) => {
		for (const record of records) slots.set(record.spec.name, { ...fresh(record.spec), stopped: record.stopped, lastExit: record.lastExit });
	};

	const takeOver = async (slot: Slot, ref: ProcessRef | null): Promise<boolean> => {
		if (ref === null) return false;
		const { name } = slot.spec;
		if (!await same(ref)) {
			if (deps.alive(ref.pid)) deps.log(`${name}: pid ${ref.pid} now belongs to another program; left alone`);
			return false;
		}
		// It started before this supervisor did, so an end it has now does not wait for the throttle.
		slot.lastStart = Number.NEGATIVE_INFINITY;
		track(slot, adopted(ref));
		deps.log(`${name} taken over (pid ${ref.pid})`);
		return true;
	};

	return {
		boot: async (defaults) => {
			const saved = store.read();
			const records = saved.length > 0 ? saved : defaults.map((spec) => ({ spec, process: null, stopped: false, lastExit: null }));
			load(records);
			for (const record of records) {
				const slot = slots.get(record.spec.name)!;
				if (await takeOver(slot, record.process)) continue;
				if (record.stopped) slot.state = "stopped";
				// A one-shot job whose end was seen is over. One that was cut off (the PC went off during an update) runs again, as launchd runs it.
				else if (record.spec.oneShot && record.process === null) slot.state = "ended";
				else await launch(slot);
			}
			save();
		},
		adopt: async () => {
			const records = store.read();
			load(records);
			const names: string[] = [];
			for (const { spec, process, stopped } of records) {
				const slot = slots.get(spec.name)!;
				if (await takeOver(slot, process)) names.push(spec.name);
				else slot.state = stopped ? "stopped" : "ended";
			}
			save();
			return names;
		},
		start: (spec) => serial(spec.name, async () => {
			const previous = slots.get(spec.name);
			if (running(previous)) throw new SupervisorError("already_running", spec.name);
			const slot = fresh(spec, previous);
			slots.set(spec.name, slot);
			await launch(slot);
		}),
		stop: (name) => serial(name, async () => {
			const slot = need(name);
			slot.stopped = true;
			cancelRestart(slot);
			if (slot.proc === null) slot.state = "stopped";
			save();
			await end(slot);
		}),
		remove: (name) => serial(name, async () => {
			const slot = need(name);
			slot.stopped = true;
			cancelRestart(slot);
			await end(slot);
			slots.delete(name);
			save();
		}),
		restart: (name, spec) => serial(name, async () => {
			const slot = need(name);
			// Read before the old process ends: its end saves the slot, which would write the old spec over a new saved one.
			slot.spec = spec ?? store.read().find((record) => record.spec.name === name)?.spec ?? slot.spec;
			slot.ending = true;
			cancelRestart(slot);
			save();
			await end(slot);
			slot.ending = false;
			slot.stopped = false;
			await launch(slot);
		}),
		runOnce: (spec) => serial(spec.name, async () => {
			const previous = slots.get(spec.name);
			if (running(previous)) throw new SupervisorError("already_running", spec.name);
			const slot = fresh({ ...spec, oneShot: true }, previous);
			slots.set(spec.name, slot);
			// Nothing starts it again, so the caller must hear it: the gateway takes its update request back then (bug 837).
			const problem = await launch(slot);
			if (problem !== null) throw new SupervisorError("not_started", problem);
		}),
		status: () => [...slots.values()].map((slot) => ({ name: slot.spec.name, pid: slot.proc?.pid ?? null, state: slot.state,
			oneShot: slot.spec.oneShot === true, lastExit: slot.lastExit })),
		stopAll: async () => {
			const all = [...slots.values()];
			for (const slot of all) {
				slot.ending = true;
				cancelRestart(slot);
				if (slot.proc === null) slot.state = "stopped";
			}
			const gateway = all.filter((slot) => slot.spec.name === "gateway");
			await Promise.all(gateway.map((slot) => serial(slot.spec.name, () => end(slot))));
			await Promise.all(all.filter((slot) => !gateway.includes(slot)).map((slot) => serial(slot.spec.name, () => end(slot))));
		},
		detach: () => {
			save();
			detached = true;
			for (const slot of slots.values()) cancelRestart(slot);
			for (const cancel of watches) cancel();
			watches.clear();
		},
	};
}
