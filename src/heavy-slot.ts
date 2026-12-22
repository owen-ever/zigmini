/**
 * Host slots for heavy commands (improvement 40), 헤비슬롯 in Korean. Several agents share one Mac, so Android builds,
 * builds, full test runs, mutation runs and OMO checks take a slot before they start. The repository entry is
 * host/heavy-slot.ts:
 *
 *   bun host/heavy-slot.ts run <android|test|mutation|omo-check|build> [--clean-env] [--limit <minutes>] -- <command...>
 *   bun run heavy test -- bun run test:all
 *
 * Every run that takes a slot has a time limit (work 567c0b80): HEAVY_LIMIT_MS of its kind, or --limit <minutes> (a
 * positive decimal) for one run. The claim writes run.json (limit and deadline) beside info.json into each slot it takes.
 * The command runs in its own process group; at the deadline the whole group gets SIGTERM, then SIGKILL after
 * KILL_GRACE_MS if anything is left, and the run exits 124. SIGINT, SIGTERM, SIGHUP and SIGALRM to this process stop the
 * group the same way and exit 128 + the signal number; SIGALRM is the alarm of a caller's `perl -e 'alarm shift; exec
 * @ARGV' N …` wrapper, which reaches this process through exec. When a run that held a slot ends, by itself, by its limit
 * or by one of those signals, it writes an end record (.end-<startedAt ms>-<pid>.json, a dot name that older copies of
 * this tool skip) before it releases the slot; reap() removes end records after END_KEEP_MS. The gateway work watcher
 * reads the deadline and the end records to judge a quiet work from slot facts. A run without a slot (ZGW_HEAVY_SLOTS=off,
 * CI=true, a nested call) has no limit and no end record; its outer run has them.
 *
 * --clean-env (bug 558) runs the command in the minimal environment of bug 97 (cleanEnv), after the slot has recorded
 * the caller's session. Wrapping the whole call in `env -i` instead removes PI_SESSION_FILE before the slot can read it,
 * so the slot shows on no card; putting `env -i` after `--` removes ZGW_HEAVY_SLOT, so a nested caller waits for its own
 * slot (bug 273).
 *
 * A slot under <runtime home>/heavy-slots holds the owner's PID and optional display info. Waiting commands publish
 * dot-prefixed markers so older copies of this tool ignore them. A claim is atomic: the PID file is written into a
 * private directory made with mkdir, which is then renamed onto the slot name (the rename fails while the slot exists). A
 * slot whose owner PID is gone is reclaimed; reclaiming only removes the directory and never signals a process.
 * Releasing or reclaiming first renames the slot to a private name and deletes it there, so a kill during the delete
 * never leaves a slot name without its PID (bug 520). A slot folder that still has files but no readable PID is such a
 * remnant from an older copy; it is reclaimed once it has not changed for LEFTOVER_MS. ZGW_HEAVY_SLOTS=off or CI=true runs
 * the command at once without a slot. A command started inside a slot sees ZGW_HEAVY_SLOT=<kind>.
 *
 * Improvement 514: the shared total. The gateway publishes the total in `.capacity.json` (src/heavy-capacity.ts); a
 * missing, stale or malformed file gives DEFAULT_TOTAL (2). Every claimer reads it at each attempt, so copies of this
 * code on any branch use the same total at the same moment (bug 505). A run takes one `total-k` with k <= total (the
 * lowest free one) and one `<kind>-j` with j <= kindCap(kind, total). Invariants, each tested in
 * test/unit/heavy-slot.guards.ts (the "514" guards, the race ones through a seeded scheduler over attempt()):
 * - I1 Claimers that read the same total never keep more live total holders than that total, nor more holders of a kind
 *   than its cap, also while higher-numbered names (total-3, mutation-2) are still held from a time the total was
 *   higher. After its claims a claimer recounts the live owners of ALL `total-*` and `<kind>-*` names and keeps only when
 *   both counts fit. Why that is enough: take the keepers in the order of their recounts. Each claimed before its own
 *   recount and still holds, so the last of them saw every one of them; had there been more than the total, it would not
 *   have kept. A directory listing returns every name that exists for its whole duration, so a claim made before the
 *   recount began is seen.
 * - I2 A claimer over the limit discards only its own claims (the bug 520 rename-then-delete), never another owner's
 *   slot, and a lower total never stops, signals or touches a running command: it only makes new claims step back.
 * - I3 Claimers that collide and both step back make progress: a collision ("collided") waits retryDelay(), a jittered
 *   delay, so claimers that stepped back together retry at different times and one of them keeps.
 * - I4 A total of 0 (disk blocked) claims nothing: the run waits with the reason while any heavy command still holds a
 *   total slot, and exits 5 (HEAVY_DISK_BLOCKED) when none does, since waiting frees no disk. A capacity file of newer
 *   rules than HEAVY_RULES exits 3 (HEAVY_RULES_NEWER). Neither runs the command or leaves a claim.
 *
 * A mutation run is exclusive while `mutation` is in EXCLUSIVE_KINDS (bug 461: its unmutated control is timed by the
 * wall clock, and another test run on the Mac stretched it past the limit). It claims total-1 up to the larger of the
 * total and 2 (copies from before 514 only know total-1 and total-2) and mutation-1, and keeps only when no other live
 * owner holds any `total-*` name. While it waits it holds EXCLUSIVE_WAIT, which stops new commands from starting, so a
 * stream of test runs cannot keep it out. A live EXCLUSIVE_WAIT of another pid, or another live pid holding both total-1
 * and total-2 (how every exclusive run, old or new, holds its slots), blocks new starts under any total; the recount
 * checks it again. Emptying EXCLUSIVE_KINDS makes mutation a normal kind capped at mutationCap(total), half the total.
 *
 * Nested commands (IS-18): a command started inside any slot runs inside it without a new claim. The one exception is a
 * mutation command inside a slot of another kind (bug 608): it is refused at once with exit 2 and the command to run
 * instead. While mutation is exclusive it would wait for ever for the total slot its own caller holds; once it is not,
 * the mutation cap would not count it. A `mutation` request of a project without mutation tests (projectUsesMutation)
 * runs as `test`; that is decided first, so such a request inside a test slot is a nested test, not a refusal.
 *
 * Usage, refusal, limit and notice lines come in Korean and English; resolveLanguage (as the zigmini CLI uses) picks
 * one from the `language` file of the runtime home that holds the slot folder, else the locale. The wait line is still
 * Korean only (improvement 514 todo 16).
 *
 * The approach (mkdir lock, dead-PID reclaim) follows Dori heavy-slot.ts (MIT License); this file is a new implementation.
 */
import { mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { dirname, join } from "node:path";
import { resolveLanguage, type Language } from "./cli/messages.ts";
import { DEFAULT_TOTAL, HEAVY_RULES, kindCap, readCapacity } from "./heavy-capacity.ts";
import {
	END_KEEP_MS, endRecordName, EXCLUSIVE_WAIT, HEAVY_LIMIT_MS, heavySlotsDir, isAlive, isKind, KINDS, readEndRecord, SLOT_INFO_FILE, SLOT_RUN_FILE,
	slotInfo, slotOwner as ownerOf, slotRun, type HeavyEndRecord, type Kind, type SlotInfo, type SlotRun,
} from "./heavy-slots.ts";

export { EXCLUSIVE_WAIT, isAlive, isKind, type Kind };
export const NOTICE_MS = 10_000;
export const LEFTOVER_MS = 10_000;
export const EXCLUSIVE_KINDS: ReadonlySet<Kind> = new Set<Kind>(["mutation"]);
/** Work 567c0b80: how long a stopped command group gets between SIGTERM and SIGKILL. */
export const KILL_GRACE_MS = 10_000;
/** Work 567c0b80: the signals that stop a slot run, record its end and release its slot. */
export const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM"] as const;
type StopSignal = typeof STOP_SIGNALS[number];
const POLL_MS = 500;
const GROUP_POLL_MS = 50;
/** setTimeout fires at once for a longer delay, so a longer --limit is refused. */
const MAX_LIMIT_MS = 2 ** 31 - 1;
const CLEAN_OPTION = "--clean-env";
const LIMIT_OPTION = "--limit";
/** Bug 97: the only variables a test run keeps from the agent session; ZGW_*, ZIGMINI_* and the rest are left out. */
const CLEAN_KEYS = ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"] as const;
/**
 * Test code file names of the common conventions (Bun/Jest/Vitest, pytest, Go, JUnit, Cargo). One of them directly in
 * test/mutation/ of the project folder makes a project use the `mutation` kind (operator decision, main command 7).
 */
const MUTATION_TEST_FILE = [/\.(test|spec)\.[cm]?[jt]sx?$/, /^test_.*\.py$|_test\.py$/, /_test\.go$/, /(Test|Spec)\.(kt|java|scala)$/, /\.rs$/];

const TEXT = {
	usage: {
		ko: `사용법: bun host/heavy-slot.ts run <${KINDS.join("|")}> [${CLEAN_OPTION}] [${LIMIT_OPTION} <분>] -- <명령...>`,
		en: `Usage: bun host/heavy-slot.ts run <${KINDS.join("|")}> [${CLEAN_OPTION}] [${LIMIT_OPTION} <minutes>] -- <command...>`,
	},
	unknownKind: { ko: "알 수 없는 종류: {kind}", en: "Unknown kind: {kind}" },
	none: { ko: "(없음)", en: "(none)" },
	badLimit: {
		ko: `${LIMIT_OPTION} 값이 잘못되었습니다(0보다 큰 분 단위 숫자): {value}`,
		en: `Invalid ${LIMIT_OPTION} value (a number of minutes above 0): {value}`,
	},
	noCommand: { ko: "실행할 명령이 없습니다", en: "No command to run" },
	limit: {
		ko: `시간 한도 초과: {kind} 실행이 한도 {minutes}분을 넘어 멈췄습니다(더 길게 필요하면 ${LIMIT_OPTION} <분>).`,
		en: `Time limit reached: the {kind} run passed its limit of {minutes} min and was stopped (pass ${LIMIT_OPTION} <minutes> if it needs longer).`,
	},
	nestedExclusive: {
		ko: "{outer} 슬롯 안에서는 {kind} 슬롯을 기다리지 않고 멈춥니다(버그 608). {kind}는 total 자리를 모두 잡아야 하는데, 바깥 {outer} 실행이 한 자리를 쥐고 이 명령이 끝나기를 기다립니다. "
			+ "바깥 슬롯 없이 다시 실행하세요: bun run heavy {kind} -- {command}",
		en: "Inside an {outer} slot a {kind} run stops instead of waiting (bug 608). {kind} needs every total slot, and the outer {outer} run holds one of them "
			+ "until this command ends. Run it again outside that slot: bun run heavy {kind} -- {command}",
	},
	nestedCapped: {
		ko: "{outer} 슬롯 안에서는 {kind} 명령을 거절합니다(버그 608). 바깥 {outer} 헤비슬롯 안에서 돌면 {kind} 상한이 이 명령을 세지 못합니다. "
			+ "바깥 슬롯 없이 다시 실행하세요: bun run heavy {kind} -- {command}",
		en: "Inside an {outer} slot a {kind} run is refused (bug 608): inside the outer {outer} heavy slot the {kind} cap would not count it. "
			+ "Run it again outside that slot: bun run heavy {kind} -- {command}",
	},
	noMutation: {
		ko: "이 프로젝트에는 test/mutation 시험이 없어 test 종류로 실행합니다.",
		en: "This project has no tests in test/mutation, so the command runs as kind test.",
	},
	rulesNewer: {
		ko: "HEAVY_RULES_NEWER: 헤비슬롯 규칙이 이 실행 파일보다 새롭습니다. 최신 코드로 실행하세요.",
		en: "HEAVY_RULES_NEWER: the heavy slot rules are newer than this program. Run it from the latest code.",
	},
	diskBlocked: {
		ko: "HEAVY_DISK_BLOCKED: 디스크 여유가 부족해 헤비슬롯이 새 명령을 막았고, 돌고 있는 무거운 명령도 없습니다. 공간을 비운 뒤 다시 실행하세요.",
		en: "HEAVY_DISK_BLOCKED: free disk space is too low, so heavy slots start no new command, and no heavy command is running. Free some space and run it again.",
	},
	diskWait: {
		ko: "헤비슬롯 대기: 디스크 여유가 부족해 새 명령을 막았습니다. 돌고 있는 무거운 명령이 끝나기를 기다립니다.",
		en: "Heavy slot wait: free disk space is too low for a new command. Waiting for the running heavy commands to end.",
	},
} as const satisfies Record<string, Readonly<Record<Language, string>>>;

function text(lang: Language, key: keyof typeof TEXT, values: Readonly<Record<string, string | number>> = {}): string {
	return TEXT[key][lang].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}

export type Env = Record<string, string | undefined>;

/** A refusal before the command starts: 3 for newer slot rules, 5 for a blocked disk with nothing running. */
export class HeavyRefusal extends Error {
	constructor(readonly status: 3 | 5, message: string) {
		super(message);
		this.name = "HeavyRefusal";
	}
}

export function isBypassed(env: Env): boolean {
	return env.ZGW_HEAVY_SLOTS === "off" || env.CI === "true";
}

export function isExclusive(kind: string): boolean {
	return isKind(kind) && EXCLUSIVE_KINDS.has(kind);
}

/** IS-18: a command takes a slot unless slots are bypassed or it runs inside a slot of any kind. */
export function needsSlot(env: Env, _kind: Kind): boolean {
	return !isBypassed(env) && !isKind(env.ZGW_HEAVY_SLOT ?? "");
}

/** Bug 608: the kind of the slot the caller is inside when a mutation command would run inside another kind's slot; null otherwise. */
export function nestedExclusive(env: Env, kind: Kind): Kind | null {
	const outer = env.ZGW_HEAVY_SLOT ?? "";
	return !isBypassed(env) && kind === "mutation" && isKind(outer) && outer !== kind ? outer : null;
}

export function nestedLine(outer: Kind, kind: Kind, command: readonly string[], lang: Language = "ko"): string {
	return text(lang, isExclusive(kind) ? "nestedExclusive" : "nestedCapped", { outer, kind, command: command.join(" ") });
}

/**
 * True when the project folder of `cwd` (the top of its git work tree, else `cwd`) has a test code file directly in
 * test/mutation/. A project with only test/, an empty test/mutation/ or one without test code has no mutation tests.
 */
export function projectUsesMutation(cwd: string): boolean {
	const top = Bun.spawnSync(["git", "-C", cwd, "rev-parse", "--show-toplevel"], { stdout: "pipe", stderr: "ignore" });
	const root = top.exitCode === 0 ? top.stdout.toString().trim() : cwd;
	try {
		return readdirSync(join(root, "test", "mutation"), { withFileTypes: true })
			.some((entry) => entry.isFile() && MUTATION_TEST_FILE.some((pattern) => pattern.test(entry.name)));
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT" || code === "ENOTDIR") return false;
		throw error;
	}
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

function slotNames(prefix: string, count: number): string[] {
	return Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}`);
}

export function claim(dir: string, name: string, pid: number, info?: SlotInfo, run?: SlotRun): boolean {
	const temp = join(dir, `.claim-${name}-${pid}`);
	rmSync(temp, { recursive: true, force: true });
	mkdirSync(temp);
	try {
		writeFileSync(join(temp, "pid"), `${pid}\n`);
		if (info) writeFileSync(join(temp, SLOT_INFO_FILE), JSON.stringify(info));
		if (run) writeFileSync(join(temp, SLOT_RUN_FILE), JSON.stringify(run));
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

/** An end record past END_KEEP_MS by its end time, or by its change time when it cannot be read; a removed file is not. */
function isOldEnd(path: string, now: number): boolean {
	const record = readEndRecord(path);
	const at = record ? Date.parse(record.endedAt) : statSync(path, { throwIfNoEntry: false })?.mtimeMs;
	return at !== undefined && now - at > END_KEEP_MS;
}

/**
 * Removes slots whose owner is gone, leftover slot folders, end records past END_KEEP_MS and end-record temp files of
 * dead writers, and returns the owners of the removed slots. A per-slot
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
		const end = /^\.end-\d+-([1-9]\d*)\.(json|tmp)$/.exec(name);
		if (end) {
			if (end[2] === "tmp" ? !alive(Number(end[1])) : isOldEnd(join(dir, name), now)) rmSync(join(dir, name), { force: true });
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

function liveOwners(dir: string, alive: (pid: number) => boolean): Map<string, number> {
	const owners = new Map<string, number>();
	for (const name of readdirSync(dir)) {
		if (name.startsWith(".")) continue;
		const pid = ownerOf(join(dir, name));
		if (pid !== null && alive(pid)) owners.set(name, pid);
	}
	return owners;
}

function ownersOf(owners: ReadonlyMap<string, number>, prefix: string): Set<number> {
	const pattern = new RegExp(`^${prefix}-\\d+$`);
	return new Set([...owners].filter(([name]) => pattern.test(name)).map(([, pid]) => pid));
}

/** How every exclusive run, of this code or an older copy, holds its slots: one live pid owns total-1 and total-2. */
function exclusiveHolder(owners: ReadonlyMap<string, number>, pid: number): boolean {
	const first = owners.get("total-1");
	return first !== undefined && first !== pid && owners.get("total-2") === first;
}

/** A live EXCLUSIVE_WAIT of another pid or another pid's exclusive run keeps new starts out. */
function blocked(dir: string, pid: number, alive: (pid: number) => boolean): boolean {
	const waiter = ownerOf(join(dir, EXCLUSIVE_WAIT));
	return (waiter !== null && waiter !== pid && alive(waiter)) || exclusiveHolder(liveOwners(dir, alive), pid);
}

export interface ClaimRequest {
	readonly kind: Kind;
	readonly pid: number;
	readonly alive: (pid: number) => boolean;
	readonly total: number;
	readonly exclusive: boolean;
	readonly info?: SlotInfo;
	readonly run?: SlotRun;
}

/** True when keeping the claims of `request` would break I1, or an exclusive run would not be alone. */
function overLimit(dir: string, { kind, pid, alive, total, exclusive }: ClaimRequest): boolean {
	const owners = liveOwners(dir, alive);
	const totals = ownersOf(owners, "total");
	const kinds = ownersOf(owners, kind);
	if (exclusive) return [...totals, ...kinds].some((owner) => owner !== pid);
	return totals.size > total || kinds.size > kindCap(kind, total) || exclusiveHolder(owners, pid);
}

export interface Slot {
	readonly names: readonly string[];
	release(): void;
}

function slotOf(dir: string, pid: number, names: readonly string[]): Slot {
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

/** "busy": nothing free or a start is blocked; "collided": the recount found the claims over the limit and discarded them. */
export type Attempt = Slot | "busy" | "collided";

/**
 * One claim attempt as steps: it yields after the reap, after each claim, after the recount and after each discard, so
 * a scheduler can interleave several claimers at exactly the points where they race. tryAcquire and acquire run it to
 * its end. Every slot it takes gets `info` and `run` in the same claim.
 */
export function* attempt(dir: string, request: ClaimRequest): Generator<string, Attempt> {
	const { kind, pid, alive, total, exclusive, info, run } = request;
	mkdirSync(dir, { recursive: true });
	reap(dir, alive);
	yield "reap";
	if (total < 1 || blocked(dir, pid, alive)) return "busy";
	const claimed: string[] = [];
	function* giveUp(outcome: "busy" | "collided"): Generator<string, Attempt> {
		for (const name of claimed) {
			discard(dir, name, pid);
			yield `discard ${name}`;
		}
		return outcome;
	}
	for (const name of slotNames("total", exclusive ? Math.max(total, DEFAULT_TOTAL) : total)) {
		if (claim(dir, name, pid, info, run)) {
			claimed.push(name);
			yield `claim ${name}`;
			if (!exclusive) break;
		} else if (exclusive) return yield* giveUp("busy");
	}
	if (claimed.length === 0) return "busy";
	const own = slotNames(kind, exclusive ? 1 : kindCap(kind, total)).find((name) => claim(dir, name, pid, info, run));
	if (own === undefined) return yield* giveUp("busy");
	claimed.push(own);
	yield `claim ${own}`;
	const over = overLimit(dir, request);
	yield "recount";
	if (over) return yield* giveUp("collided");
	return slotOf(dir, pid, claimed);
}

function runToEnd(steps: Generator<string, Attempt>): Attempt {
	for (;;) {
		const next = steps.next();
		if (next.done) return next.value;
	}
}

/** I3: a collision waits between half and one and a half polls, so claimers that stepped back together part. */
export function retryDelay(outcome: "busy" | "collided", pollMs: number, random: () => number): number {
	return outcome === "collided" ? Math.round(pollMs * (0.5 + random())) : pollMs;
}

export function tryAcquire(dir: string, kind: Kind, pid: number = process.pid, alive: (pid: number) => boolean = isAlive, info?: SlotInfo, run?: SlotRun): Slot | null {
	const total = readCapacity(dir, Date.now()).total;
	const outcome = runToEnd(attempt(dir, { kind, pid, alive, total, exclusive: isExclusive(kind), info, run }));
	return typeof outcome === "object" ? outcome : null;
}

export interface WaitOptions {
	readonly pid?: number;
	readonly alive?: (pid: number) => boolean;
	readonly pollMs?: number;
	readonly now?: () => number;
	readonly sleep?: (ms: number) => Promise<void>;
	readonly notice?: (line: string) => void;
	readonly random?: () => number;
	readonly lang?: Language;
}

export function waitLine(kind: Kind, pids: readonly number[]): string {
	return `슬롯 대기: ${kind} (사용 중: ${pids.join(", ")})`;
}

/** I4: with a total of 0 a run waits while another run holds a total slot; with none it is refused. */
function diskBlocked(dir: string, pid: number, alive: (pid: number) => boolean, lang: Language): "busy" {
	mkdirSync(dir, { recursive: true });
	reap(dir, alive);
	if ([...ownersOf(liveOwners(dir, alive), "total")].some((owner) => owner !== pid)) return "busy";
	throw new HeavyRefusal(5, text(lang, "diskBlocked"));
}

/**
 * Waits for the slots of `kind` under the total published at each attempt; with `limitMs`, each claim writes a run record
 * whose deadline counts from that claim. Throws HeavyRefusal for newer slot rules or a blocked disk with nothing running.
 */
export async function acquire(dir: string, kind: Kind, options: WaitOptions = {}, info?: SlotInfo, limitMs?: number): Promise<Slot> {
	const pid = options.pid ?? process.pid;
	const alive = options.alive ?? isAlive;
	const now = options.now ?? Date.now;
	const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms));
	const notice = options.notice ?? ((line: string) => console.error(line));
	const random = options.random ?? Math.random;
	const lang = options.lang ?? "ko";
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
			const at = now();
			const { rules, total } = readCapacity(dir, at);
			if (rules > HEAVY_RULES) throw new HeavyRefusal(3, text(lang, "rulesNewer"));
			const run = limitMs === undefined ? undefined : slotRun(limitMs, new Date(at));
			const outcome = total === 0 ? diskBlocked(dir, pid, alive, lang) : runToEnd(attempt(dir, { kind, pid, alive, total, exclusive, info, run }));
			if (typeof outcome === "object") return outcome;
			if (!marked) {
				marked = true;
				writeFileSync(temp, JSON.stringify(info ?? slotInfo(kind, [], process.env, new Date(at))));
				renameSync(temp, marker);
			}
			if (told === null || at - told >= NOTICE_MS) {
				notice(total === 0 ? text(lang, "diskWait") : waitLine(kind, holders(dir)));
				told = at;
			}
			await sleep(retryDelay(outcome, options.pollMs ?? POLL_MS, random));
		}
	} finally {
		if (marked) {
			rmSync(temp, { force: true });
			rmSync(marker, { force: true });
		}
		if (exclusive && ownerOf(join(dir, EXCLUSIVE_WAIT)) === pid) discard(dir, EXCLUSIVE_WAIT, pid);
	}
}

export type Parsed = {
	readonly kind: Kind; readonly command: readonly string[]; readonly clean: boolean; readonly limitMs: number;
} | { readonly error: string };

/** A --limit value: positive decimal minutes as ms, or null. */
function limitOf(value: string | undefined): number | null {
	if (value === undefined || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null;
	const ms = Math.round(Number(value) * 60_000);
	return ms > 0 && ms <= MAX_LIMIT_MS ? ms : null;
}

/** `run <kind> [--clean-env] [--limit <minutes>] [--] <command...>`, options in any order; `bun run heavy` may drop the `--`. */
export function parseArgs(args: readonly string[], lang: Language = "ko"): Parsed {
	const usage = text(lang, "usage");
	if (args[0] !== "run") return { error: usage };
	const kind = args[1] ?? "";
	if (!isKind(kind)) return { error: `${text(lang, "unknownKind", { kind: kind || text(lang, "none") })}\n${usage}` };
	let clean = false;
	let limitMs = HEAVY_LIMIT_MS[kind];
	let i = 2;
	for (;;) {
		if (args[i] === CLEAN_OPTION) {
			clean = true;
			i++;
		} else if (args[i] === LIMIT_OPTION) {
			const ms = limitOf(args[i + 1]);
			if (ms === null) return { error: `${text(lang, "badLimit", { value: args[i + 1] ?? text(lang, "none") })}\n${usage}` };
			limitMs = ms;
			i += 2;
		} else break;
	}
	const rest = args.slice(i);
	const command = rest[0] === "--" ? rest.slice(1) : rest;
	if (command.length === 0) return { error: `${text(lang, "noCommand")}\n${usage}` };
	return { kind, command, clean, limitMs };
}

export function limitLine(kind: Kind, limitMs: number, lang: Language = "ko"): string {
	return text(lang, "limit", { kind, minutes: Number((limitMs / 60_000).toFixed(2)) });
}

export function exitStatus(code: number | null, signal: string | null): number {
	if (code !== null) return code;
	const number = signal ? (constants.signals as Record<string, number>)[signal] : undefined;
	return 128 + (number ?? 0);
}

export interface RunOptions extends WaitOptions {
	readonly env?: Env;
	readonly dir?: string;
	readonly cwd?: string;
	/** Run the command in cleanEnv(env) instead of the whole caller environment. */
	readonly clean?: boolean;
	/** The time limit of a slot run; HEAVY_LIMIT_MS[kind] by default. */
	readonly limitMs?: number;
	/** How long a stopped command group gets between SIGTERM and SIGKILL; KILL_GRACE_MS by default. */
	readonly graceMs?: number;
}

/** How a slot run ended: the exit status of this tool and the end-record fields (see HeavyEndRecord). */
interface Outcome {
	readonly status: number;
	readonly exitCode: number | null;
	readonly signal: string | null;
	readonly timedOut: boolean;
}

/**
 * Runs `command` inside a slot of `requested` and returns its exit status. The slot reads the caller's env; the child
 * sees it (or its clean subset) with ZGW_HEAVY_SLOT=<kind>. A slot run is stopped at its limit (status 124) or by a stop
 * signal (128 + its number) and always leaves an end record before it releases the slot. Refusals return 2 (bug 608), 3
 * (newer rules) or 5 (blocked disk) without running the command.
 */
export async function runHeavy(requested: Kind, command: readonly string[], options: RunOptions = {}): Promise<number> {
	const env = options.env ?? process.env;
	const dir = options.dir ?? slotDir(env);
	const lang = options.lang ?? resolveLanguage(dirname(dir), env);
	const notice = options.notice ?? ((line: string) => console.error(line));
	const asTest = requested === "mutation" && !projectUsesMutation(options.cwd ?? process.cwd());
	if (asTest) notice(text(lang, "noMutation"));
	const kind: Kind = asTest ? "test" : requested;
	const childEnv = { ...(options.clean ? cleanEnv(env) : env), ZGW_HEAVY_SLOT: kind };
	const outer = nestedExclusive(env, kind);
	if (outer !== null) {
		notice(nestedLine(outer, kind, command, lang));
		return 2;
	}
	if (!needsSlot(env, kind)) return spawnAndWait(command, childEnv);
	const now = options.now ?? Date.now;
	const limitMs = options.limitMs ?? HEAVY_LIMIT_MS[kind];
	const info = slotInfo(kind, command, env, new Date(now()));
	// Before the command starts a stop signal ends this process at once, as the default action did: no slot is held yet,
	// and reap() removes the wait marker of the dead PID. Once the command runs, supervise() takes the signal over.
	let onStop: (signal: StopSignal) => void = (signal) => process.exit(exitStatus(null, signal));
	const handlers = STOP_SIGNALS.map((signal) => [signal, () => onStop(signal)] as const);
	for (const [signal, handler] of handlers) process.on(signal, handler);
	try {
		let slot: Slot;
		try {
			slot = await acquire(dir, kind, { ...options, lang }, info, limitMs);
		} catch (error) {
			if (!(error instanceof HeavyRefusal)) throw error;
			notice(error.message);
			return error.status;
		}
		// A command that could not start ended without an exit code.
		let ended: Omit<Outcome, "status"> = { exitCode: null, signal: null, timedOut: false };
		try {
			const outcome = await supervise(command, childEnv, limitMs, options.graceMs ?? KILL_GRACE_MS, () => notice(limitLine(kind, limitMs, lang)),
				(stop) => { onStop = stop; });
			ended = outcome;
			return outcome.status;
		} finally {
			try {
				const { exitCode, signal, timedOut } = ended;
				writeEnd(dir, options.pid ?? process.pid, { ...info, endedAt: new Date(now()).toISOString(), exitCode, signal, timedOut, limitMs });
			} finally {
				slot.release();
			}
		}
	} finally {
		for (const [signal, handler] of handlers) process.off(signal, handler);
	}
}

/**
 * Runs `command` in a process group of its own and returns how it ended. At `limitMs` (after `onLimit`) or on a stop
 * signal handed to `bind`'s callback, the whole group is stopped with stopGroup.
 */
async function supervise(command: readonly string[], env: Env, limitMs: number, graceMs: number, onLimit: () => void,
	bind: (stop: (signal: StopSignal) => void) => void): Promise<Outcome> {
	const child = Bun.spawn([...command], { env, stdin: "inherit", stdout: "inherit", stderr: "inherit", detached: true });
	let stopped = null as Omit<Outcome, "exitCode"> | null;
	let stopping: Promise<void> = Promise.resolve();
	const stop = (outcome: Omit<Outcome, "exitCode">) => {
		if (stopped) return;
		stopped = outcome;
		stopping = stopGroup(child.pid, graceMs);
	};
	bind((signal) => stop({ status: exitStatus(null, signal), signal, timedOut: signal === "SIGALRM" }));
	const timer = setTimeout(() => {
		onLimit();
		stop({ status: 124, signal: null, timedOut: true });
	}, limitMs);
	try {
		await child.exited;
	} finally {
		clearTimeout(timer);
	}
	await stopping;
	if (stopped) return { ...stopped, exitCode: null };
	return { status: exitStatus(child.exitCode, child.signalCode), exitCode: child.exitCode, signal: child.signalCode, timedOut: false };
}

/** Sends `signal` to every process of group `pgid`; a group that is already gone is fine. */
function signalGroup(pgid: number, signal: NodeJS.Signals): void {
	try {
		process.kill(-pgid, signal);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
	}
}

function groupAlive(pgid: number): boolean {
	try {
		process.kill(-pgid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

async function untilGone(pgid: number, ms: number): Promise<void> {
	const until = Date.now() + ms;
	while (groupAlive(pgid) && Date.now() < until) await Bun.sleep(GROUP_POLL_MS);
}

/**
 * SIGTERM to the group, SIGKILL after `graceMs` if any member is left, then waits (bounded) until the group is gone. A
 * group that has already ended (the command exited as the stop came) is not an error.
 */
export async function stopGroup(pgid: number, graceMs: number): Promise<void> {
	signalGroup(pgid, "SIGTERM");
	await untilGone(pgid, graceMs);
	if (!groupAlive(pgid)) return;
	signalGroup(pgid, "SIGKILL");
	await untilGone(pgid, KILL_GRACE_MS);
}

/** Publishes the end record in one rename, so a reader never sees half of it; reap() removes a temp file of a dead writer. */
function writeEnd(dir: string, pid: number, record: HeavyEndRecord): void {
	const name = endRecordName(record.startedAt, pid);
	const temp = join(dir, name.replace(/\.json$/, ".tmp"));
	writeFileSync(temp, JSON.stringify(record));
	renameSync(temp, join(dir, name));
}

async function spawnAndWait(command: readonly string[], env: Env): Promise<number> {
	const child = Bun.spawn([...command], { env, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
	await child.exited;
	return exitStatus(child.exitCode, child.signalCode);
}

export async function main(args: readonly string[]): Promise<number> {
	const lang = resolveLanguage(dirname(slotDir(process.env)), process.env);
	const parsed = parseArgs(args, lang);
	if ("error" in parsed) {
		console.error(parsed.error);
		return 2;
	}
	return runHeavy(parsed.kind, parsed.command, { clean: parsed.clean, limitMs: parsed.limitMs, lang });
}
