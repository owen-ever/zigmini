import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { runtimeHome, type Env } from "./runtime/paths.ts";
import { isWindows } from "./runtime/platform.ts";
import { startedAt, type WindowsKernel, windowsKernel } from "./runtime/windows-kernel.ts";
import { tildeHome } from "./security/terms.ts";

export const KINDS = ["android", "test", "mutation", "omo-check", "build"] as const;
export type Kind = typeof KINDS[number];
/** The owner of a slot; it is in the slot from the moment the slot exists. */
export const PID_FILE = "pid";
export const SLOT_INFO_FILE = "info.json";
/** Work 567c0b80: the limit and deadline of the run that holds a slot, written beside info.json in the same claim. */
export const SLOT_RUN_FILE = "run.json";
/** Improvement 514 todo 8: `{ at }`, written once into the kind slot by its runner when the input of its folder changed. */
export const INPUT_CHANGED_FILE = "input-changed.json";
export const EXCLUSIVE_WAIT = "exclusive-wait";
export const WAIT_MARKER = /^\.wait-([1-9]\d*)\.json$/;
/** Work 567c0b80: `.end-<startedAt ms>-<pid>.json`, the end record of a run that held a slot. */
export const END_MARKER = /^\.end-(\d+)-([1-9]\d*)\.json$/;

const MINUTE_MS = 60_000;
/**
 * The default time limit of one heavy run by kind; `bun run heavy <kind> --limit <minutes>` overrides it for one run.
 * Work 567c0b80: 1.5 x the longest normal run on 2026-12-18 KST (.omo/evidence/567c0b80/heavy-run-durations-20261218.md),
 * rounded up to 10 minutes and at least 30 minutes: test 99.8 min -> 150, android 5.6 min -> 30, omo-check 13.8 min
 * (2 runs) -> 30. mutation 26.8 min, but the mutation runner limits its own run to 60 minutes (scripts/mutation-run.ts
 * ZGW_MUTATION_TOTAL_S) plus the contract engine build, so 90. A command that needs longer passes --limit.
 * Improvement 514: build 60. No build run has been measured yet; it is twice the 30-minute floor.
 */
export const HEAVY_LIMIT_MS: Readonly<Record<Kind, number>> = {
	test: 150 * MINUTE_MS, android: 30 * MINUTE_MS, mutation: 90 * MINUTE_MS, "omo-check": 30 * MINUTE_MS, build: 60 * MINUTE_MS,
};
/** How long an end record stays: the gateway work watcher reads ended runs of the last day only. */
export const END_KEEP_MS = 24 * 60 * MINUTE_MS;

export interface SlotInfo {
	readonly v: 1;
	readonly kind: Kind;
	readonly command: string;
	readonly startedAt: string;
	readonly session: string | null;
	/**
	 * Bug 558: the id of the top session of a spawned (sub-task) session, from `spawnedBy.rootSessionId` in the first line
	 * of its session file. Written only for a spawned session, so a top-level session keeps the five-key record that
	 * older gateways read (a spawned session's own file name never matched a card there anyway).
	 */
	readonly root?: string;
}

/** Work 567c0b80: run.json in every slot a run claimed. info.json keeps its five or six keys for older gateways. */
export interface SlotRun {
	readonly v: 1;
	readonly limitMs: number;
	readonly deadline: string;
}

/**
 * Work 567c0b80: the end record of a run that held a slot, written by host/heavy-slot.ts when the run ends. `exitCode` and
 * `signal` are the command's own exit code or signal when it ended by itself; when heavy-slot stopped it, `exitCode` is
 * null and `signal` is the signal heavy-slot received (null for its own limit). `timedOut` is true for the run's own limit
 * and for SIGALRM (the alarm of a caller's `perl -e 'alarm ...'` wrapper).
 */
export interface HeavyEndRecord extends SlotInfo {
	readonly endedAt: string;
	readonly exitCode: number | null;
	readonly signal: string | null;
	readonly timedOut: boolean;
	readonly limitMs: number;
	readonly memory?: EndMemory;
}

/**
 * Improvement 991: what a run used when heavy-slot stopped it for its memory, and its limit. Only such a record has it: a gateway from
 * before this change skips a record with a key it does not know, so every other record keeps its ten or eleven keys.
 */
export interface EndMemory {
	readonly bytes: number;
	readonly limitBytes: number;
}

export function heavySlotsDir(env: Env): string {
	return join(runtimeHome(env), "heavy-slots");
}

export function isKind(value: string): value is Kind {
	return KINDS.some((kind) => kind === value);
}

/** Whether the process `pid` runs and, where the system can tell, is still the one that wrote `file`. */
export type Alive = (pid: number, file?: string) => boolean;

/** A clock set back a little between the start of a process and its file does not make the process a stranger. */
const CLOCK_SLACK_MS = 5_000;

/**
 * Improvement 700: Windows gives the pid of an ended process to a new one within minutes, so the slot of a runner that was killed
 * would look held for as long as that stranger runs. A process that started after the file was written did not write it, and
 * neither did one this user may not read: the slot folder belongs to one user.
 */
export function pidReused(pid: number, file: string, kernel: Pick<WindowsKernel, "process"> = windowsKernel()): boolean {
	const written = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
	if (written === undefined) return false;
	const owner = kernel.process(pid);
	return owner === null || startedAt(owner.start) > written + CLOCK_SLACK_MS;
}

export function isAlive(pid: number, file?: string, platform: string = process.platform, reused: (pid: number, file: string) => boolean = pidReused): boolean {
	try {
		process.kill(pid, 0);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EPERM") return false;
	}
	return file === undefined || !isWindows(platform) || !reused(pid, file);
}

function commandStart(argv: readonly string[]): number {
	let i = 0;
	if (argv[0] && basename(argv[0]) === "env") {
		i++;
		for (let flag = argv[i]; flag?.startsWith("-"); flag = argv[i]) {
			i++;
			if (flag === "--") break;
			if (/^(?:-[i0]*[uCS]|--(?:unset|chdir|split-string))$/.test(flag)) i++;
		}
	}
	while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i] ?? "")) i++;
	return i;
}

/** A session file name or session id as a record keeps it: a non-empty single path segment. */
function sessionName(value: unknown): string | null {
	return typeof value === "string" && value !== "" && basename(value) === value ? value : null;
}

/** The header line of a session file is small; a first line longer than this is not a header. */
const HEADER_BYTES = 16_384;

/**
 * The session id and, for a spawned session, its root session id, from the header (first line) of a session file. An
 * unreadable or unexpected file gives nulls: the caller then shows no owner and never fails because of it.
 */
export function readSessionHeader(file: string): { id: string | null; root: string | null } {
	try {
		const buffer = Buffer.alloc(HEADER_BYTES);
		const fd = openSync(file, "r");
		let length: number;
		try {
			length = readSync(fd, buffer, 0, HEADER_BYTES, 0);
		} finally {
			closeSync(fd);
		}
		const value: unknown = JSON.parse(buffer.toString("utf8", 0, length).split("\n", 1)[0] ?? "");
		if (!value || typeof value !== "object" || !("type" in value) || value.type !== "session") return { id: null, root: null };
		const spawnedBy = "spawnedBy" in value && value.spawnedBy && typeof value.spawnedBy === "object" ? value.spawnedBy : {};
		return {
			id: sessionName("id" in value ? value.id : null),
			root: sessionName("rootSessionId" in spawnedBy ? spawnedBy.rootSessionId : null),
		};
	} catch {
		return { id: null, root: null };
	}
}

/** The home folder that commands and git name; Windows names it with either separator and in any letter case (tildeHome). */
export function userHome(env: Env, platform: string = process.platform): string | undefined {
	return isWindows(platform) ? env.USERPROFILE : env.HOME;
}

/** The command as every runner shows it: env words removed, the home folder as `~`, not cut (the estimate key reads it whole). */
export function commandText(command: readonly string[], env: Env, platform: string = process.platform): string {
	const text = command.slice(commandStart(command)).join(" ");
	const home = userHome(env, platform);
	return home ? tildeHome(text, home, platform) : text;
}

export function slotInfo(kind: Kind, command: readonly string[], env: Env, now: Date): SlotInfo {
	const display = commandText(command, env);
	const chars = [...display];
	const root = env.PI_SESSION_FILE ? readSessionHeader(env.PI_SESSION_FILE).root : null;
	return {
		v: 1, kind, command: chars.length > 80 ? `${chars.slice(0, 79).join("")}…` : display,
		startedAt: now.toISOString(), session: (env.PI_SESSION_FILE && basename(env.PI_SESSION_FILE)) || null,
		...(root ? { root } : {}),
	};
}

export function slotRun(limitMs: number, now: Date): SlotRun {
	return { v: 1, limitMs, deadline: new Date(now.valueOf() + limitMs).toISOString() };
}

export function endRecordName(startedAt: string, pid: number): string {
	return `.end-${Date.parse(startedAt)}-${pid}.json`;
}

/** An ISO time as Date#toISOString writes it, or null. */
export function isoTime(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const time = new Date(value);
	return Number.isFinite(time.valueOf()) && time.toISOString() === value ? value : null;
}

function isLimit(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function slotOwner(path: string): number | null {
	try {
		const pid = Number(readFileSync(join(path, PID_FILE), "utf8").trim());
		return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
	} catch {
		return null;
	}
}

/** The owner of a slot while it runs. */
export function liveOwner(path: string, alive: Alive): number | null {
	const pid = slotOwner(path);
	return pid !== null && alive(pid, join(path, PID_FILE)) ? pid : null;
}

function readInfo(path: string): SlotInfo | null {
	try {
		return infoOf(JSON.parse(readFileSync(path, "utf8")));
	} catch {
		return null;
	}
}

/** A display record with exactly the five keys, or six with `root`, that every gateway reads; null for anything else. */
function infoOf(value: unknown): SlotInfo | null {
	if (!value || typeof value !== "object") return null;
	const keys = Object.keys(value).length;
	if (keys !== 5 && !(keys === 6 && "root" in value)) return null;
	if (!("v" in value && "kind" in value && "command" in value && "startedAt" in value && "session" in value)) return null;
	const { v, kind, command, startedAt, session } = value;
	const root = "root" in value ? sessionName(value.root) : null;
	if (keys === 6 && root === null) return null;
	if (v !== 1 || typeof kind !== "string" || !isKind(kind)) return null;
	if (typeof command !== "string" || [...command].length > 80 || typeof startedAt !== "string") return null;
	const time = new Date(startedAt);
	if (!Number.isFinite(time.valueOf()) || time.toISOString() !== startedAt) return null;
	if (session !== null && sessionName(session) === null) return null;
	return { v, kind, command, startedAt, session: session as string | null, ...(root ? { root } : {}) };
}

type RunTimes = Pick<HeavyHolder, "claimedAt" | "deadline">;

const NO_RUN: RunTimes = { claimedAt: null, deadline: null };

/**
 * The claim time and the deadline of a valid run record, or nulls. Bug 653: the record states the claim time only as the
 * deadline minus the limit (slotRun), so it is worked out here, where both are known, and the file format stays the same.
 */
function readRun(path: string): RunTimes {
	try {
		const value: unknown = JSON.parse(readFileSync(path, "utf8"));
		if (!value || typeof value !== "object" || Object.keys(value).length !== 3) return NO_RUN;
		if (!("v" in value && "limitMs" in value && "deadline" in value) || value.v !== 1 || !isLimit(value.limitMs)) return NO_RUN;
		const deadline = isoTime(value.deadline);
		return deadline === null ? NO_RUN : { claimedAt: new Date(Date.parse(deadline) - value.limitMs).toISOString(), deadline };
	} catch {
		return NO_RUN;
	}
}

/** The time of a valid input-changed.json (exactly `{ at }`), else null. */
function readInputChanged(path: string): string | null {
	try {
		const value: unknown = JSON.parse(readFileSync(path, "utf8"));
		return value && typeof value === "object" && Object.keys(value).length === 1 && "at" in value ? isoTime(value.at) : null;
	} catch {
		return null;
	}
}

/**
 * How a copy from before improvement 514 E holds an exclusive mutation run: one pid owns total-1 and total-2 (bug 461). This
 * engine never runs anything alone any more; the rule stays because such a copy may still run beside it, and then nothing
 * else may start. The engine, the queue view and the reader below share it.
 */
export function holdsAlone(slots: readonly string[]): boolean {
	return slots.includes("total-1") && slots.includes("total-2");
}

/** The kind of a holder without a readable kind slot: an older copy's exclusive run is a mutation run. */
function exclusiveKind(slots: readonly string[]): Kind | null {
	return holdsAlone(slots) ? "mutation" : null;
}

function endMemory(value: unknown): EndMemory | null {
	const { bytes, limitBytes, ...more } = (value ?? {}) as Partial<Record<keyof EndMemory, unknown>>;
	return isLimit(bytes) && isLimit(limitBytes) && Object.keys(more).length === 0 ? { bytes, limitBytes } : null;
}

/** A strictly valid end record: the display record plus exactly the five end keys, and `memory` where the run was stopped for it. */
export function readEndRecord(path: string): HeavyEndRecord | null {
	try {
		const value: unknown = JSON.parse(readFileSync(path, "utf8"));
		if (!value || typeof value !== "object") return null;
		if (!("endedAt" in value && "exitCode" in value && "signal" in value && "timedOut" in value && "limitMs" in value)) return null;
		const { endedAt, exitCode, signal, timedOut, limitMs, ...others } = value;
		const { memory: told, ...rest } = { memory: undefined as unknown, ...others };
		const memory = told === undefined ? undefined : endMemory(told);
		if (memory === null) return null;
		const info = infoOf(rest);
		const ended = isoTime(endedAt);
		if (info === null || ended === null || typeof timedOut !== "boolean" || !isLimit(limitMs)) return null;
		if (exitCode !== null && !Number.isSafeInteger(exitCode)) return null;
		if (signal !== null && !(typeof signal === "string" && /^SIG[A-Z0-9]+$/.test(signal))) return null;
		return { ...info, endedAt: ended, exitCode: exitCode as number | null, signal: signal as string | null, timedOut, limitMs, ...(memory ? { memory } : {}) };
	} catch {
		return null;
	}
}

export interface HeavyWait {
	readonly pid: number;
	readonly kind: Kind;
	readonly command: string | null;
	readonly startedAt: string | null;
	readonly session: string | null;
	/** Bug 558: the root session id when a spawned (sub-task) session ran the command; its owner card is the root's. */
	readonly root: string | null;
}

export interface HeavyHolder extends Omit<HeavyWait, "kind"> {
	/** A legacy total-only claim can be observed between the total and kind renames. */
	readonly kind: Kind | null;
	readonly slots: readonly string[];
	/**
	 * Bug 653: when the run took its slots and its command began, from run.json of the kind slot; null when that is missing
	 * or unreadable. `startedAt` is when the run was called, before any wait for a slot: it names the end record and orders
	 * the holders, so it keeps that meaning.
	 */
	readonly claimedAt: string | null;
	/** Work 567c0b80: from run.json of the kind slot; null for a holder started by an older copy of the tool. */
	readonly deadline: string | null;
	/** Improvement 514 todo 8: when the runner saw the input of its folder change (input-changed.json of the kind slot), or null. */
	readonly inputChangedAt: string | null;
}

/** Work 567c0b80: a run that held a slot and has ended, from its end record; `pid` is the heavy-slot process. */
export interface HeavyEnd extends HeavyWait {
	readonly startedAt: string;
	readonly endedAt: string;
	readonly exitCode: number | null;
	readonly signal: string | null;
	readonly timedOut: boolean;
	readonly limitMs: number;
	readonly memory?: EndMemory;
}

export interface HeavySnapshot {
	readonly holders: readonly HeavyHolder[];
	readonly waiting: readonly HeavyWait[];
	/** Runs that ended within END_KEEP_MS, in end order. */
	readonly ended: readonly HeavyEnd[];
}

const EMPTY: HeavySnapshot = { holders: [], waiting: [], ended: [] };

function infoFields(info: SlotInfo | null): Pick<HeavyWait, "command" | "startedAt" | "session" | "root"> {
	return { command: info?.command ?? null, startedAt: info?.startedAt ?? null, session: info?.session ?? null, root: info?.root ?? null };
}

function byStart(a: Omit<HeavyWait, "kind">, b: Omit<HeavyWait, "kind">): number {
	return (a.startedAt ?? "").localeCompare(b.startedAt ?? "") || a.pid - b.pid;
}

/**
 * Reads live slots and the end records of the last END_KEEP_MS before `now` without reclaiming or removing anything,
 * including remnants from older host copies.
 */
export function readHeavySlots(dir: string, alive: Alive = isAlive, now: number = Date.now()): HeavySnapshot {
	let names: string[];
	try {
		names = readdirSync(dir).sort();
	} catch {
		return EMPTY;
	}
	const groups = new Map<number, { slots: string[]; kind: Kind | null; info: SlotInfo | null; run: RunTimes; input: string | null }>();
	const waiting = new Map<number, HeavyWait>();
	const ended: HeavyEnd[] = [];
	let exclusive: number | null = null;
	for (const name of names) {
		const path = join(dir, name);
		const end = END_MARKER.exec(name);
		if (end) {
			const record = readEndRecord(path);
			if (record && name === endRecordName(record.startedAt, Number(end[2])) && now - Date.parse(record.endedAt) <= END_KEEP_MS) {
				const { endedAt, exitCode, signal, timedOut, limitMs, memory } = record;
				ended.push({ pid: Number(end[2]), kind: record.kind, ...infoFields(record), startedAt: record.startedAt, endedAt, exitCode, signal, timedOut, limitMs,
					...(memory ? { memory } : {}) });
			}
			continue;
		}
		const marker = WAIT_MARKER.exec(name);
		if (marker) {
			const pid = Number(marker[1]);
			if (!Number.isSafeInteger(pid) || !alive(pid, path)) continue;
			const info = readInfo(path);
			if (info) waiting.set(pid, { pid, kind: info.kind, ...infoFields(info) });
			continue;
		}
		const match = /^(android|test|mutation|omo-check|build|total)-\d+$/.exec(name);
		if (!match && name !== EXCLUSIVE_WAIT) continue;
		const pid = liveOwner(path, alive);
		if (pid === null) continue;
		if (name === EXCLUSIVE_WAIT) {
			exclusive = pid;
			continue;
		}
		const group = groups.get(pid) ?? { slots: [], kind: null, info: null, run: NO_RUN, input: null };
		group.slots.push(name);
		const kind = match?.[1] ?? "";
		if (isKind(kind)) {
			group.kind = kind;
			const info = readInfo(join(path, SLOT_INFO_FILE));
			group.info = info?.kind === kind ? info : null;
			group.run = readRun(join(path, SLOT_RUN_FILE));
			group.input = readInputChanged(join(path, INPUT_CHANGED_FILE));
		}
		groups.set(pid, group);
	}
	if (exclusive !== null && !waiting.has(exclusive)) {
		waiting.set(exclusive, { pid: exclusive, kind: "mutation", ...infoFields(null) });
	}
	const holders = [...groups].map(([pid, { slots, kind, info, run, input }]) =>
		({ pid, kind: kind ?? exclusiveKind(slots), slots, ...infoFields(info), ...run, inputChangedAt: input }));
	const byEnd = (a: HeavyEnd, b: HeavyEnd) => a.endedAt.localeCompare(b.endedAt) || a.pid - b.pid;
	return { holders: holders.sort(byStart), waiting: [...waiting.values()].sort(byStart), ended: ended.sort(byEnd) };
}

/**
 * Improvement 514: the total slots in use, as the wait line, the work cards, `zigmini doctor` and the capacity publisher
 * show and count them. An exclusive run counts every total slot it holds (an older copy's its two); a holder seen between
 * its claims, without a total slot yet, counts as one. No single run counts more than the `total`: an exclusive run holds
 * total-1 and total-2 also when one slot is allowed.
 */
export function slotsInUse(snapshot: Pick<HeavySnapshot, "holders">, total: number): number {
	const most = Math.max(1, total);
	return snapshot.holders.reduce((sum, holder) => sum + Math.min(most, Math.max(1, holder.slots.filter((slot) => slot.startsWith("total-")).length)), 0);
}

/**
 * Work 567c0b80: when a holder's run is stopped, in ms: its recorded deadline, else its start plus the default limit of its
 * kind (a holder started by an older copy of the tool), else null.
 */
export function holderDeadline(holder: Pick<HeavyHolder, "kind" | "startedAt" | "deadline">): number | null {
	if (holder.deadline !== null) return Date.parse(holder.deadline);
	return holder.kind !== null && holder.startedAt !== null ? Date.parse(holder.startedAt) + HEAVY_LIMIT_MS[holder.kind] : null;
}

/**
 * The heavy runs of one session: a command belongs to the session that ran it. A sub-task's command (bug 558) carries the
 * id of its root session and belongs to the session whose file has that id in its header; `sessionId` reads it lazily,
 * only when an item has a root. Used by the work-status cards and the gateway work watcher (work 567c0b80).
 */
export function heavyOwned(snapshot: HeavySnapshot, sessionPath: string, sessionId: (path: string) => string | null): {
	readonly holding: readonly HeavyHolder[];
	readonly waiting: readonly HeavyWait[];
	readonly ended: readonly HeavyEnd[];
} {
	const file = basename(sessionPath);
	let id: string | null | undefined;
	const owns = ({ session, root }: Pick<HeavyWait, "session" | "root">) => root ? root === (id ??= sessionId(sessionPath)) : session === file;
	return { holding: snapshot.holders.filter(owns), waiting: snapshot.waiting.filter(owns), ended: snapshot.ended.filter(owns) };
}

export class HeavySlotWatch {
	private timer: ReturnType<typeof setInterval> | undefined;
	private key = JSON.stringify(EMPTY);
	private current = EMPTY;

	constructor(
		private readonly dir: string,
		private readonly onChange: () => void,
		private readonly intervalMs = 2_000,
		private readonly read: (dir: string) => HeavySnapshot = readHeavySlots,
	) {}

	snapshot(): HeavySnapshot {
		return this.current;
	}

	start(): void {
		if (this.timer !== undefined) return;
		this.timer = setInterval(() => this.poll(), this.intervalMs);
		this.timer.unref();
		this.poll();
	}

	stop(): void {
		clearInterval(this.timer);
		this.timer = undefined;
	}

	private poll(): void {
		const snapshot = this.read(this.dir);
		const key = JSON.stringify(snapshot);
		if (key === this.key) return;
		this.key = key;
		this.current = snapshot;
		this.onChange();
	}
}
