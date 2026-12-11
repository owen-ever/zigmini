#!/usr/bin/env bun
/**
 * Host slots for heavy commands (improvement 40). Several agents share one Mac, so Android builds, full test runs,
 * mutation runs and OMO checks take a slot before they start:
 *
 *   bun host/heavy-slot.ts run <android|test|mutation|omo-check> [--clean-env] -- <command...>
 *   bun run heavy test -- bun run test:all
 *
 * --clean-env (bug 558) runs the command in the minimal environment of bug 97 (cleanEnv), after the slot has recorded
 * the caller's session. Wrapping the whole call in `env -i` instead removes PI_SESSION_FILE before the slot can read it,
 * so the slot shows on no card; putting `env -i` after `--` removes ZGW_HEAVY_SLOT, so a nested caller waits for its own
 * slot (bug 273).
 *
 * A slot under <runtime home>/heavy-slots holds the owner's PID and optional display info. Waiting commands publish
 * dot-prefixed markers so older copies of this tool ignore them. A command needs one slot of its kind
 * (android 1, test 2, mutation 1, omo-check 1) and one of the shared total (2). A claim is atomic: the PID file is
 * written into a private directory made with mkdir, which is then renamed onto the slot name (the rename fails while
 * the slot exists). A slot whose owner PID is gone is reclaimed; reclaiming only removes the directory and never
 * signals a process. Releasing or reclaiming first renames the slot to a private name and deletes it there, so a kill
 * during the delete never leaves a slot name without its PID (bug 520). A slot folder that still has files but no
 * readable PID is such a remnant from an older copy; it is reclaimed once it has not changed for LEFTOVER_MS.
 * ZGW_HEAVY_SLOTS=off or CI=true runs the command at once without a slot. A command started inside a slot sees
 * ZGW_HEAVY_SLOT=<kind>; a nested caller of the same kind (android/build.sh, check-omo) does not take it again.
 *
 * A mutation run is exclusive (bug 461): it takes every total slot, so no other heavy command runs beside it. Its unmutated
 * control must finish within a tenth of the mutant limit, and another work's test run on the same Mac stretched that wall
 * time past the limit. While it waits it holds EXCLUSIVE_WAIT, which stops new commands from starting, so a stream of
 * test runs cannot keep it out. Heavy commands it starts itself (an Android build in a guard) run inside it without a slot.
 * The other way round cannot work (bug 608): inside a slot of another kind (`heavy android -- ./android/build.sh mutation`)
 * the outer command holds one total slot until this one ends, so the mutation run would wait for ever and hold
 * EXCLUSIVE_WAIT against every other work on the Mac. runHeavy refuses it at once and names the command to run instead.
 * Taking over the outer total slot is not done: the outer command would then run beside the mutation run.
 *
 * The approach (mkdir lock, dead-PID reclaim) follows Dori heavy-slot.ts (MIT License); this file is a new implementation.
 */
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { join } from "node:path";
import { EXCLUSIVE_WAIT, heavySlotsDir, isAlive, isKind, SLOT_INFO_FILE, slotInfo, slotOwner as ownerOf, type Kind, type SlotInfo } from "../src/heavy-slots.ts";

export { EXCLUSIVE_WAIT, isAlive, isKind, type Kind };
export const KIND_CAPS = { android: 1, test: 2, mutation: 1, "omo-check": 1 } as const satisfies Record<Kind, number>;
export const TOTAL_CAP = 2;
export const NOTICE_MS = 10_000;
export const LEFTOVER_MS = 10_000;
export const EXCLUSIVE_KINDS: ReadonlySet<Kind> = new Set<Kind>(["mutation"]);
const POLL_MS = 500;
const USAGE = "사용법: bun host/heavy-slot.ts run <android|test|mutation|omo-check> [--clean-env] -- <명령...>";
const CLEAN_OPTION = "--clean-env";
/** Bug 97: the only variables a test run keeps from the agent session; ZGW_*, ZIGMINI_* and the rest are left out. */
const CLEAN_KEYS = ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"] as const;

export type Env = Record<string, string | undefined>;

export function isBypassed(env: Env): boolean {
	return env.ZGW_HEAVY_SLOTS === "off" || env.CI === "true";
}

export function isExclusive(kind: string): boolean {
	return isKind(kind) && EXCLUSIVE_KINDS.has(kind);
}

export function needsSlot(env: Env, kind: Kind): boolean {
	return !isBypassed(env) && env.ZGW_HEAVY_SLOT !== kind && !isExclusive(env.ZGW_HEAVY_SLOT ?? "");
}

/** Bug 608: the kind of the slot the caller is inside when `kind` is exclusive and still needs its own slots; null otherwise. */
export function nestedExclusive(env: Env, kind: Kind): Kind | null {
	const outer = env.ZGW_HEAVY_SLOT ?? "";
	return needsSlot(env, kind) && isExclusive(kind) && isKind(outer) ? outer : null;
}

export function nestedLine(outer: Kind, kind: Kind, command: readonly string[]): string {
	return `${outer} 슬롯 안에서는 ${kind} 슬롯을 기다리지 않고 멈춥니다(버그 608). ${kind}는 total 자리를 모두 잡아야 하는데, 바깥 ${outer} 실행이 한 자리를 쥐고 이 명령이 끝나기를 기다립니다. `
		+ `바깥 슬롯 없이 다시 실행하세요: bun run heavy ${kind} -- ${command.join(" ")}`;
}

/** The minimal environment of bug 97: CLEAN_KEYS as the caller has them, and LANG=en_US.UTF-8. */
export function cleanEnv(env: Env): Env {
	const clean: Env = {};
	for (const key of CLEAN_KEYS) if (env[key] !== undefined) clean[key] = env[key];
	return { ...clean, LANG: "en_US.UTF-8" };
}

export function slotDir(env: Env): string {
	return heavySlotsDir(env);
}

function slotNames(kind: Kind): string[] {
	return Array.from({ length: KIND_CAPS[kind] }, (_, i) => `${kind}-${i + 1}`);
}

function totalNames(): string[] {
	return Array.from({ length: TOTAL_CAP }, (_, i) => `total-${i + 1}`);
}

export function claim(dir: string, name: string, pid: number, info?: SlotInfo): boolean {
	const temp = join(dir, `.claim-${name}-${pid}`);
	rmSync(temp, { recursive: true, force: true });
	mkdirSync(temp);
	try {
		writeFileSync(join(temp, "pid"), `${pid}\n`);
		if (info) writeFileSync(join(temp, SLOT_INFO_FILE), JSON.stringify(info));
		try {
			renameSync(temp, join(dir, name));
			return true;
		} catch {
			return false;
		}
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

/**
 * Moves `name` to a private name in one rename, then deletes it there. A kill during the delete leaves only the private
 * folder, which reap() removes once `pid` is gone; the slot name itself is never left without its PID file.
 */
function discard(dir: string, name: string, pid: number): void {
	const gone = join(dir, `.gone-${name}-${pid}`);
	rmSync(gone, { recursive: true, force: true });
	try {
		renameSync(join(dir, name), gone);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw error;
	}
	rmSync(gone, { recursive: true });
}

/**
 * A slot folder without a readable PID that still holds files and has not changed for LEFTOVER_MS. claim() renames in a
 * folder that already holds the PID file and a rename cannot replace a folder with files, so such a folder is never a
 * live claim. An empty folder is left alone: the next claim renames over it.
 */
function isLeftover(path: string, now: number): boolean {
	try {
		return readdirSync(path).length > 0 && now - statSync(path).mtimeMs >= LEFTOVER_MS;
	} catch {
		return false;
	}
}

/**
 * Removes slots whose owner is gone and leftover slot folders, and returns the owners of the removed slots. A per-slot
 * reap guard (itself a claimed directory) makes the check and the removal one step, so a slot claimed again in between
 * is never removed.
 */
export function reap(dir: string, alive: (pid: number) => boolean = isAlive, now: number = Date.now()): number[] {
	const reaped: number[] = [];
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return reaped;
	}
	for (const name of names) {
		const wait = /^\.wait-([1-9]\d*)\.(?:json|tmp)$/.exec(name);
		if (wait) {
			const pid = Number(wait[1]);
			if (Number.isSafeInteger(pid) && !alive(pid)) rmSync(join(dir, name), { force: true });
			continue;
		}
		const temp = /^\.(?:claim|gone)-.+-(\d+)$/.exec(name);
		if (temp) {
			if (!alive(Number(temp[1]))) rmSync(join(dir, name), { recursive: true, force: true });
			continue;
		}
		if (name.startsWith(".")) continue;
		const path = join(dir, name);
		const owner = ownerOf(path);
		if (owner === null ? !isLeftover(path, now) : alive(owner)) continue;
		const guard = `.reap-${name}`;
		const guardOwner = ownerOf(join(dir, guard));
		if (guardOwner !== null && !alive(guardOwner)) discard(dir, guard, process.pid);
		if (!claim(dir, guard, process.pid)) continue;
		try {
			if (ownerOf(path) === owner && (owner !== null || isLeftover(path, now))) {
				discard(dir, name, process.pid);
				if (owner !== null) reaped.push(owner);
			}
		} finally {
			discard(dir, guard, process.pid);
		}
	}
	return reaped;
}

export function holders(dir: string): number[] {
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return [];
	}
	const pids = names.filter((name) => !name.startsWith(".")).map((name) => ownerOf(join(dir, name))).filter((pid): pid is number => pid !== null);
	return [...new Set(pids)].sort((a, b) => a - b);
}

export interface Slot {
	readonly names: readonly string[];
	release(): void;
}

/** One total slot, or every total slot for an exclusive kind; none while another process holds EXCLUSIVE_WAIT. */
export function tryAcquire(dir: string, kind: Kind, pid: number = process.pid, alive: (pid: number) => boolean = isAlive, info?: SlotInfo): Slot | null {
	mkdirSync(dir, { recursive: true });
	reap(dir, alive);
	const waiter = ownerOf(join(dir, EXCLUSIVE_WAIT));
	if (waiter !== null && waiter !== pid) return null;
	const exclusive = isExclusive(kind);
	const totals: string[] = [];
	for (const total of totalNames()) {
		if (claim(dir, total, pid, info)) totals.push(total);
		else if (exclusive) break;
		if (totals.length > 0 && !exclusive) break;
	}
	const name = totals.length === (exclusive ? TOTAL_CAP : 1) ? slotNames(kind).find((slot) => claim(dir, slot, pid, info)) : undefined;
	if (name === undefined) {
		for (const total of totals) {
			discard(dir, total, pid);
		}
		return null;
	}
	const names = [...totals, name];
	let held = true;
	return {
		names,
		release() {
			if (!held) return;
			held = false;
			for (const slot of names) if (ownerOf(join(dir, slot)) === pid) discard(dir, slot, pid);
		},
	};
}

export interface WaitOptions {
	readonly pid?: number;
	readonly alive?: (pid: number) => boolean;
	readonly pollMs?: number;
	readonly now?: () => number;
	readonly sleep?: (ms: number) => Promise<void>;
	readonly notice?: (line: string) => void;
}

export function waitLine(kind: Kind, pids: readonly number[]): string {
	return `슬롯 대기: ${kind} (사용 중: ${pids.join(", ")})`;
}

export async function acquire(dir: string, kind: Kind, options: WaitOptions = {}, info?: SlotInfo): Promise<Slot> {
	const pid = options.pid ?? process.pid;
	const alive = options.alive ?? isAlive;
	const now = options.now ?? Date.now;
	const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms));
	const notice = options.notice ?? ((line: string) => console.error(line));
	const exclusive = isExclusive(kind);
	const marker = join(dir, `.wait-${pid}.json`);
	const temp = join(dir, `.wait-${pid}.tmp`);
	let marked = false;
	let told: number | null = null;
	try {
		for (;;) {
			if (exclusive) {
				mkdirSync(dir, { recursive: true });
				claim(dir, EXCLUSIVE_WAIT, pid);
			}
			const slot = tryAcquire(dir, kind, pid, alive, info);
			if (slot) return slot;
			const at = now();
			if (!marked) {
				marked = true;
				writeFileSync(temp, JSON.stringify(info ?? slotInfo(kind, [], process.env, new Date(at))));
				renameSync(temp, marker);
			}
			if (told === null || at - told >= NOTICE_MS) {
				notice(waitLine(kind, holders(dir)));
				told = at;
			}
			await sleep(options.pollMs ?? POLL_MS);
		}
	} finally {
		if (marked) {
			rmSync(temp, { force: true });
			rmSync(marker, { force: true });
		}
		if (exclusive && ownerOf(join(dir, EXCLUSIVE_WAIT)) === pid) discard(dir, EXCLUSIVE_WAIT, pid);
	}
}

export type Parsed = { readonly kind: Kind; readonly command: readonly string[]; readonly clean: boolean } | { readonly error: string };

/** `run <kind> [--clean-env] [--] <command...>`; `bun run heavy` may drop the `--`. */
export function parseArgs(args: readonly string[]): Parsed {
	if (args[0] !== "run") return { error: USAGE };
	const kind = args[1] ?? "";
	if (!isKind(kind)) return { error: `알 수 없는 종류: ${kind || "(없음)"}\n${USAGE}` };
	const clean = args[2] === CLEAN_OPTION;
	const rest = args.slice(clean ? 3 : 2);
	const command = rest[0] === "--" ? rest.slice(1) : rest;
	if (command.length === 0) return { error: `실행할 명령이 없습니다\n${USAGE}` };
	return { kind, command, clean };
}

export function exitStatus(code: number | null, signal: string | null): number {
	if (code !== null) return code;
	const number = signal ? (constants.signals as Record<string, number>)[signal] : undefined;
	return 128 + (number ?? 0);
}

export interface RunOptions extends WaitOptions {
	readonly env?: Env;
	readonly dir?: string;
	/** Run the command in cleanEnv(env) instead of the whole caller environment. */
	readonly clean?: boolean;
}

/**
 * Runs `command` inside a slot of `kind` and returns its exit status. The slot reads the caller's env; the child sees it
 * (or its clean subset) with ZGW_HEAVY_SLOT=<kind>.
 */
export async function runHeavy(kind: Kind, command: readonly string[], options: RunOptions = {}): Promise<number> {
	const env = options.env ?? process.env;
	const childEnv = { ...(options.clean ? cleanEnv(env) : env), ZGW_HEAVY_SLOT: kind };
	const outer = nestedExclusive(env, kind);
	if (outer !== null) {
		(options.notice ?? ((line: string) => console.error(line)))(nestedLine(outer, kind, command));
		return 2;
	}
	if (!needsSlot(env, kind)) return spawnAndWait(command, childEnv);
	const info = slotInfo(kind, command, env, new Date((options.now ?? Date.now)()));
	const slot = await acquire(options.dir ?? slotDir(env), kind, options, info);
	const release = () => slot.release();
	const onSignal = (code: number) => () => {
		release();
		process.exit(code);
	};
	const onInt = onSignal(130);
	const onTerm = onSignal(143);
	process.on("SIGINT", onInt);
	process.on("SIGTERM", onTerm);
	try {
		return await spawnAndWait(command, childEnv);
	} finally {
		process.off("SIGINT", onInt);
		process.off("SIGTERM", onTerm);
		release();
	}
}

async function spawnAndWait(command: readonly string[], env: Env): Promise<number> {
	const child = Bun.spawn([...command], { env, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
	await child.exited;
	return exitStatus(child.exitCode, child.signalCode);
}

export async function main(args: readonly string[]): Promise<number> {
	const parsed = parseArgs(args);
	if ("error" in parsed) {
		console.error(parsed.error);
		return 2;
	}
	return runHeavy(parsed.kind, parsed.command, { clean: parsed.clean });
}

if (import.meta.main) process.exit(await main(Bun.argv.slice(2)));
