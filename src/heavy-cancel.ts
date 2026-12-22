/**
 * Improvement 514 todo 8 (item A): `cancel [<pid>]` stops a heavy command of the caller's own session, holding or waiting.
 * The canceller writes `.cancel-<runner pid>` into the slot folder; a 514+ runner removes its own file as soon as it reads
 * it and stops its whole command tree as a SIGTERM does. The removed file is the answer: a full stop can take 20 s and
 * more (grace plus wait), so the canceller does not wait for the exit. A file still there after CANCEL_WAIT_MS was never
 * read, which means a copy from before 514 (it skips dot files): the canceller removes it and says so. reap() removes
 * cancel files of dead pids. The canceller never sends a signal.
 *
 * Without a pid a session cancels only the commands of its own session file (review F2/F4): never a sibling sub-task's and,
 * from a root session, never its sub-tasks'. With a pid the owner check below applies: the caller's session file name is
 * the command's `session`, or the command's `root` (bug 558: run by a sub-task) is the caller's root or the caller's own
 * session id. A caller without a session (the operator in a terminal) must name a pid and may cancel any. A target that
 * ended before it read its file (its slot or wait marker of that request is gone; a reused pid does not matter) has
 * already stopped: the file is removed and it counts as done. Exit status: 0 every target took the cancel or had ended, 1 a
 * target did not (older copy), 2 nothing to cancel or no pid outside a session, 4 the caller does not own a target (then
 * no file is written).
 */
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Language } from "./cli/messages.ts";
import { isAlive, readHeavySlots, readSessionHeader, type HeavyWait } from "./heavy-slots.ts";
import type { Env } from "./runtime/paths.ts";

export const CANCEL_WAIT_MS = 20_000;
const CANCEL_POLL_MS = 200;

const TEXT = {
	needPid: {
		ko: "헤비슬롯 취소: 세션 밖에서는 pid가 필요합니다: cancel <pid>",
		en: "Heavy slot cancel: outside a session a pid is needed: cancel <pid>",
	},
	none: { ko: "헤비슬롯 취소: 취소할 명령이 없습니다.", en: "Heavy slot cancel: there is no matching heavy command." },
	notOwner: { ko: "헤비슬롯 명령의 주인이 아닙니다.", en: "You do not own this heavy slot command." },
	taken: {
		ko: "헤비슬롯 명령 {pid}이(가) 취소를 받았습니다. 명령 트리 전체를 멈춥니다.",
		en: "Heavy slot command {pid} took the cancel and stops its whole command tree.",
	},
	ended: {
		ko: "헤비슬롯 명령 {pid}은(는) 취소를 읽기 전에 이미 끝났습니다.",
		en: "Heavy slot command {pid} had already ended before it read the cancel.",
	},
	oldCopy: {
		ko: "헤비슬롯 명령 {pid}이(가) 취소를 처리하지 않았습니다(옛 복사본).",
		en: "Heavy slot command {pid} did not take the cancel (an older copy of the tool).",
	},
} as const satisfies Record<string, Readonly<Record<Language, string>>>;

function say(lang: Language, key: keyof typeof TEXT, pid = 0): string {
	return TEXT[key][lang].replace("{pid}", String(pid));
}

export function cancelFile(dir: string, pid: number): string {
	return join(dir, `.cancel-${pid}`);
}

/**
 * True when a cancel for `pid` was waiting; the file is removed in the same step, so only one side can have it. The runner takes
 * a cancel with it, which answers the canceller; a canceller that waited long enough takes its request back with it.
 */
export function takeCancel(dir: string, pid: number): boolean {
	try {
		rmSync(cancelFile(dir, pid));
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}

interface Caller { readonly file: string | null; readonly id: string | null; readonly root: string | null }

/**
 * The owner check of an explicit pid. It differs from heavyOwned() (src/heavy-slots.ts), the card view, on purpose: that view
 * gives a sub-task's commands to its root's card, so a sub-task asking it would not find its own commands.
 */
function owns(caller: Caller, target: Pick<HeavyWait, "session" | "root">): boolean {
	if (caller.file === null) return true;
	return target.session === caller.file || (target.root !== null && (target.root === caller.root || target.root === caller.id));
}

export interface CancelOptions {
	readonly env?: Env;
	readonly lang?: Language;
	readonly alive?: (pid: number) => boolean;
	readonly now?: () => number;
	readonly sleep?: (ms: number) => Promise<void>;
	readonly notice?: (line: string) => void;
	readonly waitMs?: number;
	readonly pollMs?: number;
}

/** Cancels `target`, or every heavy command of the caller's session when it is null; returns the exit status above. */
export async function cancelHeavy(dir: string, target: number | null, options: CancelOptions = {}): Promise<number> {
	const env = options.env ?? process.env;
	const lang = options.lang ?? "ko";
	const now = options.now ?? Date.now;
	const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms));
	const notice = options.notice ?? ((line: string) => console.error(line));
	const sessionFile = env.PI_SESSION_FILE || null;
	const caller: Caller = { file: sessionFile && basename(sessionFile), ...(sessionFile ? readSessionHeader(sessionFile) : { id: null, root: null }) };
	if (target === null && caller.file === null) {
		notice(say(lang, "needPid"));
		return 2;
	}
	const { holders, waiting } = readHeavySlots(dir, options.alive ?? isAlive);
	const commands = [...holders, ...waiting].filter((command) => target === null ? command.session === caller.file : command.pid === target);
	if (commands.length === 0) {
		notice(say(lang, "none"));
		return 2;
	}
	if (!commands.every((command) => owns(caller, command))) {
		notice(say(lang, "notOwner"));
		return 4;
	}
	const pids = [...new Set(commands.map(({ pid }) => pid))];
	for (const pid of pids) writeFileSync(cancelFile(dir, pid), JSON.stringify({ at: new Date(now()).toISOString(), session: caller.file }));
	const deadline = now() + (options.waitMs ?? CANCEL_WAIT_MS);
	const requests = new Map(commands.map(({ pid, startedAt }) => [pid, startedAt]));
	const present = (pid: number) => {
		const now = readHeavySlots(dir, options.alive ?? isAlive);
		return [...now.holders, ...now.waiting].some((command) => command.pid === pid && command.startedAt === requests.get(pid));
	};
	const ended = new Set<number>();
	let unread = pids;
	for (;;) {
		unread = unread.filter((pid) => existsSync(cancelFile(dir, pid)));
		for (const pid of unread.filter((pid) => !present(pid))) {
			ended.add(pid);
			rmSync(cancelFile(dir, pid), { force: true });
		}
		unread = unread.filter((pid) => !ended.has(pid));
		if (unread.length === 0 || now() >= deadline) break;
		await sleep(options.pollMs ?? CANCEL_POLL_MS);
	}
	// At the deadline the canceller takes its own request back; a file that is gone was taken by its runner at the last moment.
	unread = unread.filter((pid) => takeCancel(dir, pid));
	for (const pid of pids) {
		notice(say(lang, ended.has(pid) ? "ended" : unread.includes(pid) ? "oldCopy" : "taken", pid));
	}
	return unread.length > 0 ? 1 : 0;
}
