import { closeSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import { basename, join } from "node:path";
import { runtimeHome, type Env } from "./runtime/paths.ts";

const KINDS = ["android", "test", "mutation", "omo-check"] as const;
export type Kind = typeof KINDS[number];
export const SLOT_INFO_FILE = "info.json";
export const EXCLUSIVE_WAIT = "exclusive-wait";
export const WAIT_MARKER = /^\.wait-([1-9]\d*)\.json$/;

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

export function heavySlotsDir(env: Env): string {
	return join(runtimeHome(env), "heavy-slots");
}

export function isKind(value: string): value is Kind {
	return KINDS.some((kind) => kind === value);
}

export function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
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

export function slotInfo(kind: Kind, command: readonly string[], env: Env, now: Date): SlotInfo {
	const text = command.slice(commandStart(command)).join(" ");
	const display = env.HOME ? text.replaceAll(env.HOME, () => "~") : text;
	const chars = [...display];
	const root = env.PI_SESSION_FILE ? readSessionHeader(env.PI_SESSION_FILE).root : null;
	return {
		v: 1, kind, command: chars.length > 80 ? `${chars.slice(0, 79).join("")}…` : display,
		startedAt: now.toISOString(), session: (env.PI_SESSION_FILE && basename(env.PI_SESSION_FILE)) || null,
		...(root ? { root } : {}),
	};
}

export function slotOwner(path: string): number | null {
	try {
		const pid = Number(readFileSync(join(path, "pid"), "utf8").trim());
		return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
	} catch {
		return null;
	}
}

function readInfo(path: string): SlotInfo | null {
	try {
		const value: unknown = JSON.parse(readFileSync(path, "utf8"));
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
}

export interface HeavySnapshot {
	readonly holders: readonly HeavyHolder[];
	readonly waiting: readonly HeavyWait[];
}

const EMPTY: HeavySnapshot = { holders: [], waiting: [] };

function infoFields(info: SlotInfo | null): Pick<HeavyWait, "command" | "startedAt" | "session" | "root"> {
	return { command: info?.command ?? null, startedAt: info?.startedAt ?? null, session: info?.session ?? null, root: info?.root ?? null };
}

function byStart(a: Omit<HeavyWait, "kind">, b: Omit<HeavyWait, "kind">): number {
	return (a.startedAt ?? "").localeCompare(b.startedAt ?? "") || a.pid - b.pid;
}

/** Reads live slots without reclaiming anything, including remnants from older host copies. */
export function readHeavySlots(dir: string, alive: (pid: number) => boolean = isAlive): HeavySnapshot {
	let names: string[];
	try {
		names = readdirSync(dir).sort();
	} catch {
		return EMPTY;
	}
	const groups = new Map<number, { slots: string[]; kind: Kind | null; info: SlotInfo | null }>();
	const waiting = new Map<number, HeavyWait>();
	let exclusive: number | null = null;
	for (const name of names) {
		const path = join(dir, name);
		const marker = WAIT_MARKER.exec(name);
		if (marker) {
			const pid = Number(marker[1]);
			if (!Number.isSafeInteger(pid) || !alive(pid)) continue;
			const info = readInfo(path);
			if (info) waiting.set(pid, { pid, kind: info.kind, ...infoFields(info) });
			continue;
		}
		const match = /^(android|test|mutation|omo-check|total)-\d+$/.exec(name);
		if (!match && name !== EXCLUSIVE_WAIT) continue;
		const pid = slotOwner(path);
		if (pid === null || !alive(pid)) continue;
		if (name === EXCLUSIVE_WAIT) {
			exclusive = pid;
			continue;
		}
		const group = groups.get(pid) ?? { slots: [], kind: null, info: null };
		group.slots.push(name);
		const kind = match?.[1] ?? "";
		if (isKind(kind)) {
			group.kind = kind;
			const info = readInfo(join(path, SLOT_INFO_FILE));
			group.info = info?.kind === kind ? info : null;
		}
		groups.set(pid, group);
	}
	if (exclusive !== null && !waiting.has(exclusive)) {
		waiting.set(exclusive, { pid: exclusive, kind: "mutation", ...infoFields(null) });
	}
	const holders = [...groups].map(([pid, { slots, kind, info }]) => ({ pid, kind, slots, ...infoFields(info) }));
	return { holders: holders.sort(byStart), waiting: [...waiting.values()].sort(byStart) };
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
