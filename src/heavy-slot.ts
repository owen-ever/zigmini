/**
 * Host slots for heavy commands (improvement 40), 헤비슬롯 in Korean. Several agents share one computer, so Android builds,
 * builds, full test runs, mutation runs and OMO checks take a slot before they start. The repository entry is
 * host/heavy-slot.ts:
 *
 *   bun host/heavy-slot.ts run <android|test|mutation|omo-check|build> [--clean-env] [--limit <minutes>] [--memory-limit <GiB|off>] -- <command...>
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
 * Improvement 514 todo 8 (item A, bug 571): one stop path. A stop signal, the limit and an owner's cancel (src/heavy-cancel.ts:
 * `cancel [<pid>]` writes `.cancel-<pid>`, which the runner takes every POLL_MS) all end the same way. While the run waits,
 * the stop ends the acquire loop, whose finally removes the wait marker, its sidecar and exclusive-wait; the run exits
 * 128 + the signal (a cancel: 143) without an end record, since it held no slot. A stop after the claim and before the
 * start releases the slot the same way; no stop is dropped in between. Once the command runs, stopGroup stops its process
 * group and every descendant collected before the first signal (also one that moved to a group of its own), and the end
 * record names the signal; a cancel ends as a SIGTERM does and prints HEAVY_CANCELLED. While the command runs, the runner
 * marks its kind slot with input-changed.json when the git work tree of its folder changed (src/heavy-input.ts).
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
 * Improvement 514 E (bug 461): a mutation run is a normal kind capped at mutationCap(total), half the total rounded
 * down and at least one; it runs beside other commands, since its unmutated control is no longer timed by the wall clock
 * of a quiet Mac. Copies from before 514 E still run it alone: their exclusive mutation run
 * holds total-1 and total-2 (holdsAlone), and their waiter holds EXCLUSIVE_WAIT. A live EXCLUSIVE_WAIT of another pid
 * (unless the claim backfills) or a live pid holding both total-1 and total-2 blocks new starts under any total; the
 * recount checks the second again.
 *
 * Nested commands (IS-18): a command started inside any slot runs inside it without a new claim. The one exception is a
 * mutation command inside a slot of another kind (bug 608): it is refused at once with exit 2 and the command to run
 * instead: inside the outer slot the mutation cap would not count it. A `mutation` request of a project without mutation tests (projectUsesMutation)
 * runs as `test`; that is decided first, so such a request inside a test slot is a nested test, not a refusal.
 *
 * Improvement 514 todo 10 (item B): the waiting order. At each poll a waiter reads the queue as the cards do (heavyQueue:
 * the operator's order, request order, significantly shorter first with the overtake limit) and asks turn()
 * (src/heavy-turn.ts) whether it may claim: a waiter of rank r claims only after it has seen a slot it can use, with
 * room for it in memory (bug 967), free for r seconds, so better-ranked waiters that cannot use it never block the queue. A newcomer ranks itself before its first
 * claim. Each 514+ waiter publishes `.wait-<pid>.order.json` (key, overtakes) beside its
 * unchanged wait marker, counts every new holder that asked after it once, and on the claim writes that record as
 * order.json into its slots. While an older copy's command waits to run alone (its EXCLUSIVE_WAIT), a command may still
 * start when it is expected to end before the running ones (backfill); the same holds behind the first memory drain
 * in rank order, regardless of who took EXCLUSIVE_WAIT first. The order never overrides the total, a kind cap, a blocked disk or the rules
 * gate; unreadable order files mean request order. A finished run adds one line to the duration history.
 *
 * Improvement 741: memory. Every run is read with its child processes (src/runtime/tree-use.ts) and its history line keeps the
 * most memory and CPU it reached; `check -- <command>` answers from those lines. A command starts beside running ones only
 * when the memory it needs is free (src/heavy-use.ts): a measured command needs what its history says, a first run what the
 * commands of its kind say, and a first run also keeps every other first run back until its memory stands still, for its first
 * minutes at most (improvement 969). The claim writes the need into order.json (null for a first run),
 * and the runner keeps the most it has reached in USE_FILE of its kind slot. That file changes only when the most has grown, so its
 * time tells when that was: no copy of the tool has to write anything new for it.
 * - I5 The recount checks the memory too, against every other claim it sees, so commands that claim at the same moment never
 *   count on the same free memory; the argument is that of I1. A command without room takes no slot at all. After a while it
 *   publishes drain and tries EXCLUSIVE_WAIT for older copies, so a stream of smaller commands cannot pass for ever.
 *   A full kind suspends both without resetting the clock (bug 911).
 * Copies from before this change, systems without a reader and a run with ZGW_HEAVY_MEMORY=off (the tests of the slot counts) know
 * the slot counts only.
 *
 * Improvement 991: a run in a slot is stopped for its memory, the way its time limit stops it, when its tree uses more than MEMORY_SHARE
 * of the computer (or its --memory-limit) while the computer is short of memory (MemoryWatch in src/heavy-use.ts). It exits
 * MEMORY_STATUS, says what it used, and its end record has `memory`. Work in a virtual machine is not in the tree and is never stopped
 * this way. A run without a slot has this limit only when --memory-limit is given, as with its time limit.
 *
 * Windows (improvement 700): the same slots, order and rules. Three things differ, each because Windows does. The command is held
 * together by a job object instead of a process group (CommandTree), and is ended at once, since no signal asks a Windows program
 * to finish; the job also ends the command when this process is killed. A pid is given out again within minutes, so an owner
 * counts as alive only while it is the process that wrote its slot (isAlive). A file that another runner reads at that moment
 * cannot be replaced, so writes are tried again for a moment (replaceFile, whileBusy).
 *
 * Usage, refusal, limit and notice lines come in Korean and English; resolveLanguage (as the zigmini CLI uses) picks
 * one from the `language` file of the runtime home that holds the slot folder, else the locale. They name the command the
 * caller used: `bun run heavy` from the repository entry, `zigmini heavy` from the CLI. The wait line (todo 16) shows the
 * waiter's position, the slots in use, the capacity reason and the expected start from the queue view the cards read.
 *
 * The approach (mkdir lock, dead-PID reclaim) follows Dori heavy-slot.ts (MIT License); this file is a new implementation.
 */
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { dirname, join } from "node:path";
import { resolveLanguage, type Language } from "./cli/messages.ts";
import { cancelHeavy, takeCancel } from "./heavy-cancel.ts";
import { HEAVY_RULES, kindCap, readCapacity } from "./heavy-capacity.ts";
import { useKey } from "./heavy-command.ts";
import { watchInput } from "./heavy-input.ts";
import { type HeavyQueue, heavyQueue, SLOT_ORDER_FILE } from "./heavy-queue.ts";
import {
	appendDuration, commandKey, compactDurations, type DurationLine, readDurations, readRunOrder, runOrderName, type RunOrder, writeRunOrder,
} from "./heavy-schedule.ts";
import { createSwitchedOff } from "./heavy-switch.ts";
import { historyLine, mayBackfill, overtakes, turn } from "./heavy-turn.ts";
import {
	type CommandUse, commandUse, drains, FIRST_RUN, type FirstRunPolicy, type Hold, holdOf, machineOf, MEMORY_STATUS, type MemoryStop, MemoryWatch, USE_TRUST_MS,
} from "./heavy-use.ts";
import { reasonWord, sizeText } from "./heavy-words.ts";
import { FOLDER_IO, moveFolder, whileBusy } from "./runtime/move-folder.ts";
import { GIB } from "./runtime/overlap-policy.ts";
import { isWindows } from "./runtime/platform.ts";
import { childTree, processRows, processTable, send, type SignalDeps } from "./runtime/process-tree.ts";
import { REPLACE_RETRY_MS, replaceFile } from "./runtime/replace-file.ts";
import { childBytes, type ProcessReader, processReader, type RunUse, USE_SAMPLE_MS, UseMeter } from "./runtime/tree-use.ts";
import { endJob, startCommand } from "./runtime/windows-command.ts";
import { type WindowsKernel, windowsKernel } from "./runtime/windows-kernel.ts";
import { envValue } from "./runtime/windows-process.ts";
import {
	type Alive, commandText, END_KEEP_MS, endRecordName, EXCLUSIVE_WAIT, HEAVY_LIMIT_MS, heavySlotsDir, holdsAlone, INPUT_CHANGED_FILE, isAlive, isKind, KINDS,
	liveOwner, PID_FILE, readEndRecord, readHeavySlots, SLOT_INFO_FILE, SLOT_RUN_FILE, slotInfo, slotOwner as ownerOf, slotRun, slotsInUse, userHome,
	type HeavyEndRecord, type HeavySnapshot, type HeavyWait, type Kind, type SlotInfo, type SlotRun,
} from "./heavy-slots.ts";

export { EXCLUSIVE_WAIT, isAlive, isKind, type Kind };
export { cancelHeavy, takeCancel } from "./heavy-cancel.ts";
export { inputState, watchInput } from "./heavy-input.ts";
export const NOTICE_MS = 10_000;
export const LEFTOVER_MS = 10_000;
/** Work 567c0b80: how long a stopped command group gets between SIGTERM and SIGKILL. */
export const KILL_GRACE_MS = 10_000;
/** Work 567c0b80: the signals that stop a slot run, record its end and release its slot. */
export const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM"] as const;
export type StopSignal = typeof STOP_SIGNALS[number];
const POLL_MS = 500;
const GROUP_POLL_MS = 50;
/** Improvement 741: in the kind slot, a line with the most bytes the run has reached each time that grew by USE_STEP. */
const USE_FILE = "use.txt";
const USE_STEP = 1.05;
/** The exit status of `check` by its answer. */
const CHECK_EXIT = { light: 0, heavy: 1, none: 3 } as const satisfies Record<CommandUse["verdict"], number>;
/** setTimeout fires at once for a longer delay, so a longer --limit is refused. */
const MAX_LIMIT_MS = 2 ** 31 - 1;
const CLEAN_OPTION = "--clean-env";
const LIMIT_OPTION = "--limit";
const MEMORY_OPTION = "--memory-limit";
/** Bug 97: the only variables a test run keeps from the agent session; ZGW_*, ZIGMINI_* and the rest are left out. */
const CLEAN_KEYS = ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"] as const;
/** Windows programs find the system, the user's folders and each other through these. */
const WINDOWS_CLEAN_KEYS = [
	...CLEAN_KEYS, "USERPROFILE", "USERNAME", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP", "SystemRoot", "SystemDrive", "windir", "ComSpec",
	"PATHEXT", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS",
] as const;
/**
 * Test code file names of the common conventions (Bun/Jest/Vitest, pytest, Go, JUnit, Cargo). One of them directly in
 * test/mutation/ of the project folder makes a project use the `mutation` kind (operator decision, main command 7).
 */
const MUTATION_TEST_FILE = [/\.(test|spec)\.[cm]?[jt]sx?$/, /^test_.*\.py$|_test\.py$/, /_test\.go$/, /(Test|Spec)\.(kt|java|scala)$/, /\.rs$/];

/** How the caller started the engine; the texts name that command. */
export type Entry = "repo" | "cli";
const RUN_COMMAND: Readonly<Record<Entry, string>> = { repo: "bun run heavy", cli: "zigmini heavy" };

const TEXT = {
	usage: {
		ko: `사용법: {run} <${KINDS.join("|")}> [${CLEAN_OPTION}] [${LIMIT_OPTION} <분>] [${MEMORY_OPTION} <GiB|off>] -- <명령...>\n       {run} cancel [<pid>]\n       {run} check -- <명령...>`,
		en: `Usage: {run} <${KINDS.join("|")}> [${CLEAN_OPTION}] [${LIMIT_OPTION} <minutes>] [${MEMORY_OPTION} <GiB|off>] -- <command...>\n       {run} cancel [<pid>]\n       {run} check -- <command...>`,
	},
	badPid: { ko: "cancel 뒤에는 pid(1 이상의 정수) 하나만 줍니다: {value}", en: "cancel takes one pid (a whole number above 0): {value}" },
	cancelled: {
		ko: "HEAVY_CANCELLED: 주인이 헤비슬롯 명령을 취소해 명령 트리 전체를 멈춥니다.",
		en: "HEAVY_CANCELLED: the owner cancelled this heavy slot command; its whole command tree stops.",
	},
	unknownKind: { ko: "알 수 없는 종류: {kind}", en: "Unknown kind: {kind}" },
	none: { ko: "(없음)", en: "(none)" },
	badLimit: {
		ko: `${LIMIT_OPTION} 값이 잘못되었습니다(0보다 큰 분 단위 숫자): {value}`,
		en: `Invalid ${LIMIT_OPTION} value (a number of minutes above 0): {value}`,
	},
	badMemory: {
		ko: `${MEMORY_OPTION} 값이 잘못되었습니다(0보다 큰 GiB 단위 숫자 또는 off): {value}`,
		en: `Invalid ${MEMORY_OPTION} value (a number of GiB above 0, or off): {value}`,
	},
	noCommand: { ko: "실행할 명령이 없습니다", en: "No command to run" },
	limit: {
		ko: `시간 한도 초과: {kind} 실행이 한도 {minutes}분을 넘어 멈췄습니다(더 길게 필요하면 ${LIMIT_OPTION} <분>).`,
		en: `Time limit reached: the {kind} run passed its limit of {minutes} min and was stopped (pass ${LIMIT_OPTION} <minutes> if it needs longer).`,
	},
	memoryLimit: {
		ko: `메모리 한도 초과: {kind} 실행이 메모리 {size}를 써서 한도 {limit}를 넘었고, 컴퓨터({total})의 메모리도 모자라({why}) 멈췄습니다. `
			+ `더 필요하면 ${MEMORY_OPTION} <GiB>를, 메모리 때문에 멈추지 않게 하려면 ${MEMORY_OPTION} off를 넣으세요.`,
		en: `Memory limit reached: the {kind} run used {size}, more than its limit of {limit}, while the computer ({total}) was short of memory ({why}), and was stopped. `
			+ `Pass ${MEMORY_OPTION} <GiB> if it needs more, or ${MEMORY_OPTION} off if memory must not stop it.`,
	},
	nestedCapped: {
		ko: "{outer} 슬롯 안에서는 {kind} 명령을 거절합니다(버그 608). 바깥 {outer} 헤비슬롯 안에서 돌면 {kind} 상한이 이 명령을 세지 못합니다. "
			+ "바깥 슬롯 없이 다시 실행하세요: {run} {kind} -- {command}",
		en: "Inside the {outer} slot a {kind} run is refused (bug 608): inside the outer {outer} heavy slot the {kind} cap would not count it. "
			+ "Run it again outside that slot: {run} {kind} -- {command}",
	},
	historyFailed: {
		ko: "HEAVY_HISTORY_FAILED: 헤비슬롯 실행 시간 기록을 남기지 못했습니다(실행 결과는 그대로입니다): {error}",
		en: "HEAVY_HISTORY_FAILED: the heavy slot run time could not be recorded (the run's status is unchanged): {error}",
	},
	endFailed: {
		ko: "HEAVY_END_FAILED: 헤비슬롯 종료 기록을 쓰지 못했습니다(명령의 종료 상태는 그대로입니다): {error}",
		en: "HEAVY_END_FAILED: the heavy slot end record could not be written (the command's exit status is unchanged): {error}",
	},
	inputFailed: {
		ko: "HEAVY_INPUT_FAILED: 입력 변경 표시를 쓰지 못해 이 실행의 입력 검사를 멈춥니다. 명령은 계속됩니다: {error}",
		en: "HEAVY_INPUT_FAILED: the input-changed mark could not be written, so this run checks its input no more. The command goes on: {error}",
	},
	useFailed: {
		ko: "HEAVY_USE_FAILED: 이 실행이 쓰는 메모리를 헤비슬롯에 적지 못해 그만 적습니다. 명령은 계속됩니다: {error}",
		en: "HEAVY_USE_FAILED: the memory this run uses could not be written into its heavy slot, so it is written no more. The command goes on: {error}",
	},
	memoryFailed: {
		ko: "HEAVY_MEMORY_FAILED: 컴퓨터의 메모리를 읽지 못해 이 실행의 메모리 한도를 더 보지 않습니다. 명령은 계속됩니다: {error}",
		en: "HEAVY_MEMORY_FAILED: the memory of the computer could not be read, so the memory limit of this run is watched no more. The command goes on: {error}",
	},
	cancelFailed: {
		ko: "HEAVY_CANCEL_FAILED: 취소 파일을 읽지 못했습니다. 다음 확인에서 다시 읽습니다: {error}",
		en: "HEAVY_CANCEL_FAILED: the cancel file could not be read; the next poll tries again: {error}",
	},
	orderUnwritable: {
		ko: "HEAVY_ORDER_UNWRITABLE: 헤비슬롯 대기 기록을 쓰지 못해, 다른 대기자는 이 명령을 대기 표시만으로 줄 세웁니다(요청 순서). 기다림은 계속합니다: {error}",
		en: "HEAVY_ORDER_UNWRITABLE: the heavy slot wait record could not be written, so other waiters rank this command by its wait marker alone (request order). The wait goes on: {error}",
	},
	orderUnreadable: {
		ko: "HEAVY_ORDER_UNREADABLE: 헤비슬롯 순서 파일을 읽지 못해 요청 순서로 기다립니다: {error}",
		en: "HEAVY_ORDER_UNREADABLE: the heavy slot order files could not be read, so this command waits in request order: {error}",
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
	wait: { ko: "헤비슬롯 대기: {kind} {position}번째 ({parts})", en: "Heavy slot wait: {kind}, position {position} ({parts})" },
	inUse: { ko: "사용 중 {used}/{total}", en: "in use {used}/{total}" },
	expectedStart: { ko: "예상 시작 {time}", en: "expected start {time}" },
	noEstimate: { ko: "예상 없음", en: "no estimate" },
	prioritized: { ko: "운영자 지정", en: "operator priority" },
	heldFirstRun: { ko: "기록 없는 명령을 재는 중", en: "a command without a record is being measured" },
	heldAlone: { ko: "혼자 돌 차례를 기다림", en: "waits to run alone" },
	heldMemory: { ko: "빈 메모리 {size} 필요", en: "needs {size} of free memory" },
	checkLight: {
		ko: "가벼움: 메모리 최대 {size}, CPU 최대 {cores}코어({at}에 잼, 기록 {runs}개). 헤비슬롯 없이 바로 돌려도 됩니다.",
		en: "light: at most {size} of memory and {cores} CPU cores (measured {at}, records: {runs}). It may run without a heavy slot.",
	},
	checkHeavy: {
		ko: "무거움: 메모리 최대 {size}, CPU 최대 {cores}코어({at}에 잼, 기록 {runs}개). 헤비슬롯에서 돌리세요: {run} <종류> -- <명령>",
		en: "heavy: at most {size} of memory and {cores} CPU cores (measured {at}, records: {runs}). Run it in a heavy slot: {run} <kind> -- <command>",
	},
	checkOutside: {
		ko: "무거움: 실제 일이 Docker 같은 가상 머신에서 돌아 메모리를 잴 수 없습니다({at}에 봄, 기록 {runs}개). 헤비슬롯에서 돌리세요: {run} <종류> -- <명령>",
		en: "heavy: its work runs in a virtual machine such as Docker, where the memory cannot be measured (seen {at}, records: {runs}). Run it in a heavy slot: {run} <kind> -- <command>",
	},
	checkNone: {
		ko: "기록 없음: 지난 {days}일 동안 이 명령을 끝까지 잰 기록이 없습니다. 헤비슬롯에서 하나만 돌려 재세요: {run} <종류> -- <명령>",
		en: "no record: no run of this command was measured to its end in the last {days} days. Run it once in a heavy slot to measure it: {run} <kind> -- <command>",
	},
} as const satisfies Record<string, Readonly<Record<Language, string>>>;

function text(lang: Language, key: keyof typeof TEXT, values: Readonly<Record<string, string | number>> = {}): string {
	return TEXT[key][lang].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}

export type Env = Record<string, string | undefined>;

/** Bug 571: a stop signal or a cancel ended the wait for a slot; the run exits 128 + the signal. */
export class HeavyStopped extends Error {
	constructor(readonly signal: StopSignal) {
		super(`heavy slot wait stopped by ${signal}`);
		this.name = "HeavyStopped";
	}
}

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

/** IS-18: a command takes a slot unless slots are bypassed or it runs inside a slot of any kind. */
export function needsSlot(env: Env, _kind: Kind): boolean {
	return !isBypassed(env) && !isKind(env.ZGW_HEAVY_SLOT ?? "");
}

/** Bug 608: the kind of the slot the caller is inside when a mutation command would run inside another kind's slot; null otherwise. */
export function nestedRefused(env: Env, kind: Kind): Kind | null {
	const outer = env.ZGW_HEAVY_SLOT ?? "";
	return !isBypassed(env) && kind === "mutation" && isKind(outer) && outer !== kind ? outer : null;
}

export function nestedLine(outer: Kind, kind: Kind, command: readonly string[], lang: Language = "ko", entry: Entry = "repo"): string {
	return text(lang, "nestedCapped", { outer, kind, command: command.join(" "), run: RUN_COMMAND[entry] });
}

/**
 * True when the project folder of `cwd` (the top of its git work tree, else `cwd`) has a test code file directly in
 * test/mutation/. A project with only test/, an empty test/mutation/ or one without test code has no mutation tests.
 */
export function projectUsesMutation(cwd: string): boolean {
	const top = Bun.spawnSync(["git", "-C", cwd, "rev-parse", "--show-toplevel"], { stdout: "pipe", stderr: "ignore", windowsHide: true });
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
export function cleanEnv(env: Env, platform: string = process.platform): Env {
	const windows = isWindows(platform);
	const clean: Env = {};
	for (const key of windows ? WINDOWS_CLEAN_KEYS : CLEAN_KEYS) {
		const value = windows ? envValue(env, key) : env[key];
		if (value !== undefined) clean[key] = value;
	}
	return { ...clean, LANG: "en_US.UTF-8" };
}

export function slotDir(env: Env): string {
	return heavySlotsDir(env);
}

function slotNames(prefix: string, count: number): string[] {
	return Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}`);
}

function removeFolder(path: string): void {
	whileBusy(() => { rmSync(path, { recursive: true, force: true }); }, FOLDER_IO, process.platform, REPLACE_RETRY_MS);
}

/** `order` (improvement 514 B) goes in with the other records, so the slot is never visible without it. */
export function claim(dir: string, name: string, pid: number, info?: SlotInfo, run?: SlotRun, order?: RunOrder): boolean {
	const temp = join(dir, `.claim-${name}-${pid}`);
	removeFolder(temp);
	mkdirSync(temp);
	try {
		writeFileSync(join(temp, PID_FILE), `${pid}\n`);
		if (info) writeFileSync(join(temp, SLOT_INFO_FILE), JSON.stringify(info));
		if (run) writeFileSync(join(temp, SLOT_RUN_FILE), JSON.stringify(run));
		if (order) writeFileSync(join(temp, SLOT_ORDER_FILE), JSON.stringify(order));
		try {
			renameSync(temp, join(dir, name));
			return true;
		} catch {
			return false;
		}
	} finally {
		removeFolder(temp);
	}
}

/**
 * Moves `name` to a private name in one rename, then deletes it there. A kill during the delete leaves only the private
 * folder, which reap() removes once `pid` is gone; the slot name itself is never left without its PID file.
 */
function discard(dir: string, name: string, pid: number): void {
	const gone = join(dir, `.gone-${name}-${pid}`);
	removeFolder(gone);
	try {
		moveFolder(join(dir, name), gone, FOLDER_IO, process.platform, REPLACE_RETRY_MS);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw error;
	}
	removeFolder(gone);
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
export function reap(dir: string, alive: Alive = isAlive, now: number = Date.now()): number[] {
	const reaped: number[] = [];
	let names: string[];
	try {
		names = readdirSync(dir);
	} catch {
		return reaped;
	}
	for (const name of names) {
		// Wait markers, their sidecars (todo 10) and cancel files (todo 8) belong to the pid in their name.
		const wait = /^\.(?:wait-([1-9]\d*)\.(?:json|tmp|order\.json|order\.tmp)|cancel-([1-9]\d*))$/.exec(name);
		if (wait) {
			const pid = Number(wait[1] ?? wait[2]);
			// A cancel file is written by the canceller, so it says nothing about when its runner started.
			if (Number.isSafeInteger(pid) && !alive(pid, wait[1] === undefined ? undefined : join(dir, name))) rmSync(join(dir, name), { force: true });
			continue;
		}
		const temp = /^\.(?:claim|gone)-.+-(\d+)$/.exec(name);
		if (temp) {
			if (!alive(Number(temp[1]), join(dir, name))) removeFolder(join(dir, name));
			continue;
		}
		const end = /^\.end-\d+-([1-9]\d*)\.(json|tmp)$/.exec(name);
		if (end) {
			if (end[2] === "tmp" ? !alive(Number(end[1]), join(dir, name)) : isOldEnd(join(dir, name), now)) rmSync(join(dir, name), { force: true });
			continue;
		}
		if (name.startsWith(".")) continue;
		const path = join(dir, name);
		const owner = ownerOf(path);
		if (owner === null ? !isLeftover(path, now) : alive(owner, join(path, PID_FILE))) continue;
		const guard = `.reap-${name}`;
		const guardOwner = ownerOf(join(dir, guard));
		if (guardOwner !== null && !alive(guardOwner, join(dir, guard, PID_FILE))) discard(dir, guard, process.pid);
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

function liveOwners(dir: string, alive: Alive): Map<string, number> {
	const owners = new Map<string, number>();
	for (const name of readdirSync(dir)) {
		if (name.startsWith(".")) continue;
		const pid = liveOwner(join(dir, name), alive);
		if (pid !== null) owners.set(name, pid);
	}
	return owners;
}

function ownersOf(owners: ReadonlyMap<string, number>, prefix: string): Set<number> {
	const pattern = new RegExp(`^${prefix}-\\d+$`);
	return new Set([...owners].filter(([name]) => pattern.test(name)).map(([, pid]) => pid));
}

/** Another live pid runs an older copy's exclusive mutation run (holdsAlone). */
function exclusiveHolder(owners: ReadonlyMap<string, number>, pid: number): boolean {
	const first = owners.get("total-1");
	return first !== undefined && first !== pid && holdsAlone([...owners].filter(([, owner]) => owner === first).map(([name]) => name));
}

/**
 * Whether another command keeps `pid` back: a command from before improvement 514 E that waits to run alone, or one ahead of it in
 * the order that waits for memory (bug 911). Without the queue, when the order files cannot be read, every owner of EXCLUSIVE_WAIT does.
 */
function exclusiveWaiting(dir: string, pid: number, alive: Alive, queue?: HeavyQueue): boolean {
	if (queue && queue.barrier !== 0) {
		const mine = queue.waiting.find((entry) => entry.wait.pid === pid);
		return queue.barrier !== null && (mine === undefined || mine.position > queue.barrier);
	}
	const waiter = liveOwner(join(dir, EXCLUSIVE_WAIT), alive);
	return waiter !== null && waiter !== pid;
}

/** Asked again at the claim, after the reap: who keeps whom back may have changed since the poll. */
function blocked(dir: string, { pid, alive, backfill, at = Date.now() }: ClaimRequest): boolean {
	if (exclusiveHolder(liveOwners(dir, alive), pid)) return true;
	if (backfill === true) return false;
	try {
		return exclusiveWaiting(dir, pid, alive, heavyQueue(dir, readHeavySlots(dir, alive, at), at));
	} catch {
		// The poll has told that the order files cannot be read.
		return exclusiveWaiting(dir, pid, alive);
	}
}

export interface ClaimRequest {
	readonly kind: Kind;
	readonly pid: number;
	readonly alive: Alive;
	readonly total: number;
	readonly info?: SlotInfo;
	readonly run?: SlotRun;
	readonly order?: RunOrder;
	/** The time of the poll that asks. */
	readonly at?: number;
	/** Improvement 514 B: the run is expected to end before the running ones, so another pid's EXCLUSIVE_WAIT does not stop it. */
	readonly backfill?: boolean;
	/** Improvement 741: the memory rule at `now`; absent where only the slot counts apply. */
	readonly memory?: { readonly use: ReturnType<MemoryGate["expected"]>; readonly now: number; readonly gate: MemoryGate };
}

/** Improvement 741: what the memory rule asks before a start. */
export interface MemoryGate {
	/** From the history as it is now: another run of the same command may have ended while this one waited. */
	readonly expected: (now: number) => Pick<CommandUse, "first" | "need"> & Partial<Pick<CommandUse, "machine">>;
	/** Bug 910: the virtual machines that run now; absent where they cannot be read. */
	readonly machines?: ProcessReader["machines"];
	readonly available: () => number;
	/** What the command of a holder uses now. */
	readonly bytesOf: (holder: number) => number;
	readonly policy: FirstRunPolicy;
}

/**
 * The most bytes a run has written into one of its slots, and when that last grew; null before its first reading and for an older copy
 * of the tool. A line cut short is only a smaller number. The time is read last: a line added in between then makes the run younger.
 */
function reachedUse(dir: string, slots: readonly string[]): { readonly most: number; readonly at: number } | null {
	for (const slot of slots) {
		try {
			const path = join(dir, slot, USE_FILE);
			const most = Math.max(...readFileSync(path, "utf8").split("\n").map(Number));
			return { most, at: statSync(path).mtimeMs };
		} catch {
			// Only the kind slot has the file.
		}
	}
	return null;
}

/** I5: why the memory rule keeps this command from starting beside the claims it sees now; null when it may start. */
function memoryHold(dir: string, { pid, alive, memory }: Pick<ClaimRequest, "pid" | "alive" | "memory">): Hold | null {
	if (memory === undefined) return null;
	const { use, now, gate } = memory;
	const running = readHeavySlots(dir, alive, now).holders.filter((holder) => holder.pid !== pid).map((holder) => {
		const order = readRunOrder(join(dir, holder.slots[0]!, SLOT_ORDER_FILE));
		const mem = order?.mem;
		const bytes = gate.bytesOf(holder.pid);
		const reached = reachedUse(dir, holder.slots);
		return {
			first: mem === null, need: mem ?? null, bytes, peak: reached === null ? bytes : Math.max(bytes, reached.most),
			// A run above what its file says is growing now, or can no longer write the file.
			grownAt: reached === null || bytes > reached.most * USE_STEP ? null : reached.at,
			claimedAt: holder.claimedAt === null ? null : Date.parse(holder.claimedAt), machine: order?.vm,
		};
	});
	const machines = use.machine?.by || running.some((run) => run.machine?.by) ? gate.machines?.() : undefined;
	return holdOf(use, running, gate.available(), now, gate.policy, machines);
}

/** True when keeping the claims of `request` would break I1, or an older copy's exclusive run holds slots. */
function overLimit(dir: string, { kind, pid, alive, total }: ClaimRequest): boolean {
	const owners = liveOwners(dir, alive);
	const totals = ownersOf(owners, "total");
	const kinds = ownersOf(owners, kind);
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
	const { kind, pid, alive, total, info, run, order } = request;
	mkdirSync(dir, { recursive: true });
	reap(dir, alive);
	yield "reap";
	if (total < 1 || blocked(dir, request)) return "busy";
	const claimed: string[] = [];
	function* giveUp(outcome: "busy" | "collided"): Generator<string, Attempt> {
		for (const name of claimed) {
			discard(dir, name, pid);
			yield `discard ${name}`;
		}
		return outcome;
	}
	const first = slotNames("total", total).find((name) => claim(dir, name, pid, info, run, order));
	if (first === undefined) return "busy";
	claimed.push(first);
	yield `claim ${first}`;
	const own = slotNames(kind, kindCap(kind, total)).find((name) => claim(dir, name, pid, info, run, order));
	if (own === undefined) return yield* giveUp("busy");
	claimed.push(own);
	yield `claim ${own}`;
	const over = overLimit(dir, request) || memoryHold(dir, request) !== null;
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

export function tryAcquire(dir: string, kind: Kind, pid: number = process.pid, alive: Alive = isAlive, info?: SlotInfo, run?: SlotRun): Slot | null {
	const total = readCapacity(dir, Date.now()).total;
	const outcome = runToEnd(attempt(dir, { kind, pid, alive, total, info, run }));
	return typeof outcome === "object" ? outcome : null;
}

export interface WaitOptions {
	readonly pid?: number;
	readonly alive?: Alive;
	readonly pollMs?: number;
	readonly now?: () => number;
	readonly sleep?: (ms: number) => Promise<void>;
	readonly notice?: (line: string) => void;
	readonly random?: () => number;
	readonly lang?: Language;
	/** Bug 571: settles with the signal that stops the wait; acquire then throws HeavyStopped. */
	readonly stop?: Promise<StopSignal>;
	/** Improvement 514 B: the estimate key of the whole command; by default the key of the display text, which may be cut. */
	readonly key?: string | null;
	/** Improvement 741: absent for a caller that starts by the slot counts alone. */
	readonly memory?: MemoryGate;
}

/** The shared pool, apart from the kind cap which also controls draining. */
function slotUsable(snapshot: HeavySnapshot, { pid, total }: Pick<ClaimRequest, "pid" | "total">): boolean {
	const others = snapshot.holders.filter((holder) => holder.pid !== pid);
	const totals = others.filter((holder) => holder.slots.some((name) => name.startsWith("total-"))).length;
	return totals < total && !others.some((holder) => holdsAlone(holder.slots));
}

/** What the wait line shows (improvement 514 todo 16), taken from the queue view the cards read (heavyQueue). */
export interface WaitView {
	readonly kind: string;
	/** 1 is next. */
	readonly position: number;
	/** Commands that hold a slot. */
	readonly used: number;
	readonly total: number;
	/** The capacity reason word of the feed contract; `default` without a fresh capacity file. */
	readonly reason: string;
	readonly expectedStart: number | null;
	readonly prioritized: boolean;
	/** Improvement 741: why the memory rule holds the command back although a slot is free. */
	readonly hold?: Hold | null;
}

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** HH:MM in local time. */
function clockTime(ms: number): string {
	const time = new Date(ms);
	return `${twoDigits(time.getHours())}:${twoDigits(time.getMinutes())}`;
}

function holdText(hold: Hold, lang: Language): string {
	switch (hold.why) {
		case "first_run": return text(lang, "heldFirstRun");
		case "alone": return text(lang, "heldAlone");
		case "memory": return text(lang, "heldMemory", { size: sizeText(hold.bytes) });
	}
}

export function waitLine(view: WaitView, lang: Language = "ko"): string {
	const word = reasonWord(view.reason, lang);
	const parts = [
		text(lang, "inUse", { used: view.used, total: view.total }),
		...(word === null ? [] : [word]),
		...(view.hold ? [holdText(view.hold, lang)] : []),
		view.expectedStart === null ? text(lang, "noEstimate") : text(lang, "expectedStart", { time: clockTime(view.expectedStart) }),
		...(view.prioritized ? [text(lang, "prioritized")] : []),
	];
	return text(lang, "wait", { kind: view.kind, position: view.position, parts: parts.join(", ") });
}

/** I4: with a total of 0 a run waits while another run holds a total slot; with none it is refused. */
function diskBlocked(dir: string, pid: number, alive: Alive, lang: Language): "busy" {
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
	const marker = join(dir, `.wait-${pid}.json`);
	const temp = join(dir, `.wait-${pid}.tmp`);
	const stopped: { signal: StopSignal | null } = { signal: null };
	void options.stop?.then((signal) => { stopped.signal = signal; });
	const record = info ?? slotInfo(kind, [], process.env, new Date(now()));
	const self: HeavyWait = { pid, kind, command: record.command, startedAt: record.startedAt, session: record.session, root: record.root ?? null };
	const requestedAt = Date.parse(record.startedAt);
	const own = { key: options.key === undefined ? commandKey(record.command) : options.key, files: null, passedBy: 0 };
	/** Set while the memory rule, and not a full kind, holds the command back. */
	let holding: Pick<RunOrder, "held" | "drain"> = {};
	const sidecar = join(dir, runOrderName(pid));
	let waiting = true;
	let recorded = true;
	// A record that cannot be written (folder gone, disk full) is removed and not written again: the others then rank this
	// command as an older copy, by its wait marker. It never ends the wait.
	const publish = () => {
		if (!waiting || !recorded) return;
		try {
			writeRunOrder(sidecar, { v: 1, ...own, ...holding });
		} catch (error) {
			recorded = false;
			rmSync(sidecar, { force: true });
			rmSync(sidecar.replace(/\.json$/, ".tmp"), { recursive: true, force: true });
			notice(text(lang, "orderUnwritable", { error: String(error) }));
		}
	};
	let seen: ReadonlySet<string> = new Set();
	let freeSince: number | null = null;
	let restart = false;
	let unreadable = false;
	let marked = false;
	let heldSince: number | null = null;
	let draining = false;
	let told: number | null = null;
	let shown: WaitView | null = null;
	try {
		mkdirSync(dir, { recursive: true });
		publish();
		for (;;) {
			if (stopped.signal !== null) throw new HeavyStopped(stopped.signal);
			const at = now();
			const { rules, total, reason } = readCapacity(dir, at);
			if (rules > HEAVY_RULES) throw new HeavyRefusal(3, text(lang, "rulesNewer"));
			const run = limitMs === undefined ? undefined : slotRun(limitMs, new Date(at));
			let outcome: Attempt = "busy";
			let kindFree = false;
			if (total === 0) outcome = diskBlocked(dir, pid, alive, lang);
			else {
				const snapshot = readHeavySlots(dir, alive, at);
				kindFree = snapshot.holders.filter((holder) => holder.pid !== pid && holder.kind === kind).length < kindCap(kind, total);
				const counted = overtakes(requestedAt, seen, snapshot.holders);
				seen = counted.seen;
				if (counted.count > 0) {
					own.passedBy += counted.count;
					publish();
				}
				// A newcomer ranks itself before its marker exists; the snapshot lists waiters in request order.
				const view = marked ? snapshot : { ...snapshot, waiting: [...snapshot.waiting.filter((wait) => wait.pid !== pid), self] };
				let order = view.waiting.map((wait) => wait.pid);
				let backfill = false;
				// Backfill applies only beside another command's exclusive wait.
				let held: boolean;
				shown = {
					kind, position: order.indexOf(pid) + 1 || order.length + 1, used: slotsInUse(snapshot, total), total, reason: reason ?? "default", expectedStart: null,
					prioritized: false,
				};
				try {
					const queue = heavyQueue(dir, view, at);
					held = exclusiveWaiting(dir, pid, alive, queue);
					order = queue.waiting.map((entry) => entry.wait.pid);
					const mine = queue.waiting.find((entry) => entry.wait.pid === pid);
					backfill = held && mayBackfill(mine?.estimate ?? null, queue.holders, at);
					if (mine) shown = { ...shown, position: mine.position, expectedStart: mine.expectedStart, prioritized: mine.prioritized };
				} catch (error) {
					held = exclusiveWaiting(dir, pid, alive);
					if (!unreadable) notice(text(lang, "orderUnreadable", { error: String(error) }));
					unreadable = true;
				}
				let usable = kindFree && slotUsable(snapshot, { pid, total }) && (!held || backfill);
				let request: ClaimRequest | undefined;
				if (usable) {
					const memory = options.memory && { use: options.memory.expected(at), now: at, gate: options.memory };
					const share = memory?.use.machine;
					const machine = share?.by ? machineOf(options.memory?.machines?.() ?? [], share.by) : undefined;
					const vm = share && machine ? { by: machine.by, bytes: share.bytes, from: machine.bytes } : undefined;
					request = {
						kind, pid, alive, total, info, run, backfill, memory, at,
						order: { v: 1, ...own, held: false, ...(memory ? { mem: memory.use.first ? null : memory.use.need } : {}), ...(vm ? { vm } : {}) },
					};
					// Asked before the turn (bug 967): a slot without room in memory is not one this command can use, so its seconds do not
					// run. Else every command that waits for memory would be due at once when there is room, and the first to look would start.
					const hold = memoryHold(dir, request);
					if (hold !== null) {
						usable = false;
						heldSince ??= at;
						shown = { ...shown, expectedStart: null, hold };
					}
				}
				const decision = turn({ order, pid, usable, freeSince, restart, now: at });
				freeSince = decision.freeSince;
				if (decision.claim && request) outcome = runToEnd(attempt(dir, request));
				restart = outcome === "collided";
			}
			if (typeof outcome === "object") return outcome;
			const before = holding;
			holding = kindFree && heldSince !== null ? { held: true, ...(drains(heldSince, at) ? { drain: true } : {}) } : {};
			if (holding.held !== before.held || holding.drain !== before.drain) publish();
			// The folder is for copies of the tool that do not know `drain`; one owner is enough for them.
			if (holding.drain && !draining) draining = claim(dir, EXCLUSIVE_WAIT, pid, record);
			else if (!holding.drain && draining) {
				discard(dir, EXCLUSIVE_WAIT, pid);
				draining = false;
			}
			if (!marked) {
				marked = true;
				writeFileSync(temp, JSON.stringify(record));
				replaceFile(temp, marker);
			}
			if (told === null || at - told >= NOTICE_MS) {
				notice(total === 0 || shown === null ? text(lang, "diskWait") : waitLine(shown, lang));
				told = at;
			}
			const delay = sleep(retryDelay(outcome, options.pollMs ?? POLL_MS, random));
			await (options.stop ? Promise.race([delay, options.stop]) : delay);
		}
	} finally {
		waiting = false;
		if (draining) discard(dir, EXCLUSIVE_WAIT, pid);
		if (marked) {
			rmSync(temp, { force: true });
			rmSync(marker, { force: true });
		}
		rmSync(sidecar, { force: true });
	}
}

/**
 * `limitMs` is null when no --limit was given: a slot run then has its kind's default, a run without a slot none. `memoryLimit` is in
 * bytes, Infinity for `off`, and absent without --memory-limit.
 */
export type Parsed = {
	readonly kind: Kind; readonly command: readonly string[]; readonly clean: boolean; readonly limitMs: number | null; readonly memoryLimit?: number;
} | { readonly cancel: number | null } | { readonly check: readonly string[] } | { readonly error: string };

const DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

/** A --limit value: positive decimal minutes as ms, or null. */
function limitOf(value: string | undefined): number | null {
	if (value === undefined || !DECIMAL.test(value)) return null;
	const ms = Math.round(Number(value) * 60_000);
	return ms > 0 && ms <= MAX_LIMIT_MS ? ms : null;
}

/** A --memory-limit value: positive decimal GiB as bytes, Infinity for `off`, or null. */
function memoryLimitOf(value: string | undefined): number | null {
	if (value === "off") return Infinity;
	if (value === undefined || !DECIMAL.test(value)) return null;
	return Math.round(Number(value) * GIB) || null;
}

/**
 * `run <kind> [--clean-env] [--limit <minutes>] [--memory-limit <GiB|off>] [--] <command...>`, options in any order; `bun run heavy` may
 * drop the `--`.
 * `cancel [<pid>]` or `cancel --pid <pid>`, and `check [<kind>] [--] <command...>`, also after `run` (package.json fixes
 * `bun run heavy` to `run`).
 */
export function parseArgs(args: readonly string[], lang: Language = "ko", entry: Entry = "repo"): Parsed {
	const usage = text(lang, "usage", { run: RUN_COMMAND[entry] });
	const after = (word: string) => args[0] === word ? args.slice(1) : args[0] === "run" && args[1] === word ? args.slice(2) : null;
	const check = after("check");
	if (check !== null) {
		const command = check.slice(isKind(check[0] ?? "") && check[1] === "--" ? 2 : check[0] === "--" ? 1 : 0);
		return command.length === 0 ? { error: `${text(lang, "noCommand")}\n${usage}` } : { check: command };
	}
	const cancel = after("cancel");
	if (cancel !== null) {
		if (cancel.length === 0) return { cancel: null };
		const [value, ...more] = cancel[0] === "--pid" ? cancel.slice(1) : cancel;
		const pid = Number(value);
		if (more.length === 0 && /^[1-9]\d*$/.test(value ?? "") && Number.isSafeInteger(pid)) return { cancel: pid };
		return { error: `${text(lang, "badPid", { value: cancel.join(" ") })}\n${usage}` };
	}
	if (args[0] !== "run") return { error: usage };
	const kind = args[1] ?? "";
	if (!isKind(kind)) return { error: `${text(lang, "unknownKind", { kind: kind || text(lang, "none") })}\n${usage}` };
	let clean = false;
	let limitMs: number | null = null;
	let memoryLimit: number | null = null;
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
		} else if (args[i] === MEMORY_OPTION) {
			memoryLimit = memoryLimitOf(args[i + 1]);
			if (memoryLimit === null) return { error: `${text(lang, "badMemory", { value: args[i + 1] ?? text(lang, "none") })}\n${usage}` };
			i += 2;
		} else break;
	}
	const rest = args.slice(i);
	const command = rest[0] === "--" ? rest.slice(1) : rest;
	if (command.length === 0) return { error: `${text(lang, "noCommand")}\n${usage}` };
	return { kind, command, clean, limitMs, ...(memoryLimit === null ? {} : { memoryLimit }) };
}

export function limitLine(kind: Kind, limitMs: number, lang: Language = "ko"): string {
	return text(lang, "limit", { kind, minutes: Number((limitMs / 60_000).toFixed(2)) });
}

export function memoryLine(kind: Kind, { bytes, limitBytes, totalBytes, reason }: MemoryStop, lang: Language = "ko"): string {
	return text(lang, "memoryLimit", { kind, size: sizeText(bytes), limit: sizeText(limitBytes), total: sizeText(totalBytes), why: reasonWord(reason, lang) ?? reason });
}

export function exitStatus(code: number | null, signal: string | null): number {
	if (code !== null) return code;
	const number = signal ? (constants.signals as Record<string, number>)[signal] : undefined;
	return 128 + (number ?? 0);
}

export interface RunOptions extends Omit<WaitOptions, "memory"> {
	/** How the processes of the command are held together and stopped; the way of this system by default. */
	readonly tree?: () => CommandTree;
	/** Improvement 741: how the run and the ones beside it are read; the kernel of this computer by default, null to measure nothing. */
	readonly reader?: ProcessReader | null;
	readonly firstRun?: FirstRunPolicy;
	/** A run without a slot leaves a history line, in a folder made with the switch off when there is none. */
	readonly history?: boolean;
	readonly env?: Env;
	readonly dir?: string;
	readonly cwd?: string;
	/** Run the command in cleanEnv(env) instead of the whole caller environment. */
	readonly clean?: boolean;
	/** The time limit of a slot run; HEAVY_LIMIT_MS[kind] by default. */
	readonly limitMs?: number;
	/** Improvement 991: the memory limit in bytes, Infinity for none; by default MEMORY_SHARE of the computer in a slot and none without one. */
	readonly memoryLimit?: number;
	/** How long a stopped command group gets between SIGTERM and SIGKILL; KILL_GRACE_MS by default. */
	readonly graceMs?: number;
	/** How the run hears stop signals: the process signals in STOP_SIGNALS by default. Returns the function that stops listening. */
	readonly signals?: (stop: (signal: StopSignal) => void) => () => void;
	/** Bug 571: runs after the claim and before the start (a test puts a stop there). */
	readonly gate?: () => Promise<void>;
	/** How often the run looks for its cancel file; POLL_MS by default. */
	readonly cancelPollMs?: number;
	/** How often the running command's input is checked; INPUT_CHECK_MS by default. */
	readonly inputCheckMs?: number;
	/** The command the caller used, named in the texts; the repository entry by default. */
	readonly entry?: Entry;
}

function processSignals(stop: (signal: StopSignal) => void): () => void {
	const handlers = STOP_SIGNALS.map((signal) => [signal, () => stop(signal)] as const);
	for (const [signal, handler] of handlers) process.on(signal, handler);
	return () => {
		for (const [signal, handler] of handlers) process.off(signal, handler);
	};
}

/** How a slot run ended: the exit status of this tool and the end-record fields (see HeavyEndRecord). */
interface Outcome {
	readonly status: number;
	readonly exitCode: number | null;
	readonly signal: string | null;
	readonly timedOut: boolean;
	/** Improvement 991: set when the run was stopped for its memory. */
	readonly memory?: MemoryStop;
	/** Null when nothing could be measured. */
	readonly use: RunUse | null;
}

/** Null with ZGW_HEAVY_MEMORY=off and on a system without a reader: the run is not measured and only the slot counts apply. */
function readerOf({ reader }: Pick<RunOptions, "reader">, env: Env): ProcessReader | null {
	return reader !== undefined ? reader : env.ZGW_HEAVY_MEMORY === "off" ? null : processReader();
}

/** Improvement 991: what may stop a run for its memory, and how the caller hears of it. */
interface MemoryLimit {
	readonly watch: MemoryWatch;
	readonly onStop: (stop: MemoryStop) => void;
	readonly onError: (error: unknown) => void;
}

/** Null where the memory of the computer cannot be read. */
function memoryLimitFor(reader: ProcessReader | null, kind: Kind, limitBytes: number | undefined, lang: Language, notice: (line: string) => void): MemoryLimit | null {
	const host = reader?.host;
	return host === undefined ? null : {
		watch: new MemoryWatch(host, limitBytes), onStop: (stop) => notice(memoryLine(kind, stop, lang)),
		onError: (error) => notice(text(lang, "memoryFailed", { error: String(error) })),
	};
}

/** A failure is told, not thrown (IS-17): it only makes a later estimate less exact. */
function addHistory(dir: string, line: DurationLine | null, slotted: boolean, tell: (error: unknown) => void): void {
	if (line === null) return;
	try {
		if (!slotted) createSwitchedOff(dir);
		appendDuration(dir, line);
		// With the switch off the gateway does not shorten the file.
		if (!slotted) compactDurations(dir);
	} catch (error) {
		tell(error);
	}
}

/** Writes the most bytes a run has reached into its slot, where the memory rule of the other commands reads it. */
export function useWriter(slot: string, onError: (error: unknown) => void): (bytes: number) => void {
	let written = 0;
	let failed = false;
	return (bytes) => {
		if (failed || bytes <= written * USE_STEP) return;
		try {
			appendFileSync(join(slot, USE_FILE), `${bytes}\n`);
			written = bytes;
		} catch (error) {
			failed = true;
			onError(error);
		}
	};
}

/**
 * Runs `command` inside a slot of `requested` and returns its exit status. The slot reads the caller's env; the child
 * sees it (or its clean subset) with ZGW_HEAVY_SLOT=<kind>. A slot run is stopped at its limit (status 124), for its memory
 * (MEMORY_STATUS) or by a stop signal or a cancel (128 + its number; a cancel is SIGTERM) and always leaves an end record before it
 * releases the slot.
 * A stop before the start returns 128 + the signal without running the command or writing an end record. Refusals return
 * 2 (bug 608), 3 (newer rules) or 5 (blocked disk) without running the command.
 */
export async function runHeavy(requested: Kind, command: readonly string[], options: RunOptions = {}): Promise<number> {
	// Before anything else: projectUsesMutation starts the first program (see commandTree).
	const tree = options.tree?.() ?? commandTree();
	const env = options.env ?? process.env;
	const dir = options.dir ?? slotDir(env);
	const lang = options.lang ?? resolveLanguage(dirname(dir), env);
	const notice = options.notice ?? ((line: string) => console.error(line));
	const asTest = requested === "mutation" && !projectUsesMutation(options.cwd ?? process.cwd());
	if (asTest) notice(text(lang, "noMutation"));
	const kind: Kind = asTest ? "test" : requested;
	const childEnv = { ...(options.clean ? cleanEnv(env) : env), ZGW_HEAVY_SLOT: kind };
	const outer = nestedRefused(env, kind);
	if (outer !== null) {
		notice(nestedLine(outer, kind, command, lang, options.entry));
		return 2;
	}
	if (env.ZGW_HEAVY_SLOTS === "off") return runUnslotted(kind, command, { ...options, env, lang, notice });
	if (!needsSlot(env, kind)) {
		tree.release();
		return spawnAndWait(command, childEnv);
	}
	const now = options.now ?? Date.now;
	const limitMs = options.limitMs ?? HEAVY_LIMIT_MS[kind];
	const info = slotInfo(kind, command, env, new Date(now()));
	const pid = options.pid ?? process.pid;
	const cwd = options.cwd ?? process.cwd();
	// The key of the whole command: the display text in the wait marker may be cut, and a cut text has no key.
	const key = commandKey(commandText(command, env));
	const reader = readerOf(options, env);
	// Bug 571: the first stop is kept and ends the wait (acquire), the time before the start (checked after the gate) or the
	// running command (supervise binds `running`). Nothing between the claim and the spawn awaits after that check, so no
	// stop is dropped.
	const stopped = Promise.withResolvers<StopSignal>();
	const first: { signal: StopSignal | null } = { signal: null };
	let running: ((signal: StopSignal) => void) | null = null;
	const stop = (signal: StopSignal) => {
		if (first.signal === null) {
			first.signal = signal;
			stopped.resolve(signal);
		}
		running?.(signal);
	};
	const unlisten = (options.signals ?? processSignals)(stop);
	// The plan asks for a cancel within 1 s; the file is read every POLL_MS (500 ms), the interval of the wait loop, because
	// one look at one file per poll costs nothing. A read that fails is told once and the poll goes on: an error thrown in
	// this timer would only print, never end the run (2026-12-22 check), and the cancel must still work at the next poll.
	let cancelReadFailed = false;
	const cancelTimer = setInterval(() => {
		let taken: boolean;
		try {
			taken = takeCancel(dir, pid);
		} catch (error) {
			if (!cancelReadFailed) notice(text(lang, "cancelFailed", { error: String(error) }));
			cancelReadFailed = true;
			return;
		}
		if (!taken) return;
		notice(text(lang, "cancelled"));
		stop("SIGTERM");
	}, options.cancelPollMs ?? POLL_MS);
	cancelTimer.unref();
	try {
		// A git that does not answer must not hold a stop: the wait below then ends at once.
		const cmd = reader === null ? null : await Promise.race([useKey(commandText(command, env), cwd, userHome(env)), stopped.promise.then(() => null)]);
		const memory: MemoryGate | null = reader === null ? null : {
			expected: (at) => commandUse(knownRuns(dir), cmd, at, options.firstRun, kind),
			machines: () => reader.machines?.() ?? [],
			available: () => reader.availableBytes(), bytesOf: (holder) => childBytes(reader, holder), policy: options.firstRun ?? FIRST_RUN,
		};
		let slot: Slot;
		try {
			slot = await acquire(dir, kind, { ...options, lang, stop: stopped.promise, key, ...(memory ? { memory } : {}) }, info, limitMs);
		} catch (error) {
			if (error instanceof HeavyStopped) return exitStatus(null, error.signal);
			if (!(error instanceof HeavyRefusal)) throw error;
			notice(error.message);
			return error.status;
		}
		const claimedAt = now();
		const kindSlot = slot.names.find((name) => name.startsWith(`${kind}-`)) ?? kind;
		const input = watchInput(cwd, join(dir, kindSlot, INPUT_CHANGED_FILE), {
			now, onError: (error) => notice(text(lang, "inputFailed", { error: String(error) })),
			...(options.inputCheckMs === undefined ? {} : { intervalMs: options.inputCheckMs }),
		});
		try {
			// The first input state is bounded (two git calls in a row, GIT_LIMIT_MS each), and a stop ends the wait for it at once.
			await Promise.race([input.ready, stopped.promise]);
			await options.gate?.();
			if (first.signal !== null) return exitStatus(null, first.signal);
			// A command that could not start ended without an exit code.
			let ended: Omit<Outcome, "status"> = { exitCode: null, signal: null, timedOut: false, use: null };
			let finished: Outcome | null = null;
			try {
				const onPeak = useWriter(join(dir, kindSlot), (error) => notice(text(lang, "useFailed", { error: String(error) })));
				const outcome = await supervise(command, childEnv, limitMs, options.graceMs ?? KILL_GRACE_MS, () => notice(limitLine(kind, limitMs, lang)),
					(bound) => { running = bound; }, tree, reader, onPeak, memoryLimitFor(reader, kind, options.memoryLimit, lang, notice));
				ended = outcome;
				finished = outcome;
				return outcome.status;
			} finally {
				const { exitCode, signal, timedOut, memory: over } = ended;
				const endedAt = now();
				// A full disk must not turn the command's status into a failure of this tool (IS-17): the record is told, not thrown.
				try {
					writeEnd(dir, pid, { ...info, endedAt: new Date(endedAt).toISOString(), exitCode, signal, timedOut, limitMs,
						...(over ? { memory: { bytes: over.bytes, limitBytes: over.limitBytes } } : {}) });
				} catch (error) {
					notice(text(lang, "endFailed", { error: String(error) }));
				}
				if (finished !== null) {
					addHistory(dir, historyLine({
						kind, key, requestedAt: Date.parse(info.startedAt), claimedAt, endedAt,
						// A signal that came while a run was being stopped for its memory does not change why it ended.
						exit: !over && (first.signal !== null || finished.timedOut) ? null : finished.status, cmd, use: finished.use,
					}), true, (error) => notice(text(lang, "historyFailed", { error: String(error) })));
				}
			}
		} finally {
			input.stop();
			slot.release();
		}
	} finally {
		clearInterval(cancelTimer);
		unlisten();
	}
}

/** The history for the memory rule. Unreadable files count as no record; acquire has told about them (HEAVY_ORDER_UNREADABLE). */
function knownRuns(dir: string): readonly DurationLine[] {
	try {
		return readDurations(dir);
	} catch {
		return [];
	}
}

/**
 * Runs `command` without a slot (ZGW_HEAVY_SLOTS=off, or the 헤비슬롯 switch off for `zigmini heavy`), at once, but like a
 * slot run with its time limit and stop signals, and with ZGW_HEAVY_SLOT=<kind>. It writes no end record, since no slot is
 * held. With `history` (the switch off) a run that was not stopped is measured and leaves a history line, so `heavy check`
 * knows the command there too.
 */
export async function runUnslotted(kind: Kind, command: readonly string[], options: RunOptions = {}): Promise<number> {
	const tree = options.tree?.() ?? commandTree();
	const env = options.env ?? process.env;
	const lang = options.lang ?? resolveLanguage(dirname(options.dir ?? slotDir(env)), env);
	const notice = options.notice ?? ((line: string) => console.error(line));
	// Review F4: only a given --limit. An install that never turned 헤비슬롯 on must not see its long build stopped by a default.
	const limitMs = options.limitMs ?? null;
	let running: ((signal: StopSignal) => void) | null = null;
	let first: StopSignal | null = null;
	const unlisten = (options.signals ?? processSignals)((signal) => {
		first ??= signal;
		running?.(signal);
	});
	const reader = options.history === true || options.memoryLimit !== undefined ? readerOf(options, env) : null;
	const startedAt = Date.now();
	try {
		const childEnv = { ...(options.clean ? cleanEnv(env) : env), ZGW_HEAVY_SLOT: kind };
		const outcome = await supervise(command, childEnv, limitMs, options.graceMs ?? KILL_GRACE_MS, () => notice(limitLine(kind, limitMs ?? 0, lang)), (bound) => {
			running = bound;
			if (first !== null) bound(first);
		}, tree, reader, undefined, options.memoryLimit === undefined ? null : memoryLimitFor(reader, kind, options.memoryLimit, lang, notice));
		if (options.history === true && reader !== null && (first === null || outcome.memory)) {
			const endedAt = Date.now();
			const words = commandText(command, env);
			addHistory(options.dir ?? slotDir(env), historyLine({
				kind, key: commandKey(words), requestedAt: startedAt, claimedAt: startedAt, endedAt, exit: outcome.timedOut ? null : outcome.status,
				cmd: await useKey(words, options.cwd ?? process.cwd(), userHome(env)), use: outcome.use,
			}), false, (error) => notice(text(lang, "historyFailed", { error: String(error) })));
		}
		return outcome.status;
	} finally {
		unlisten();
	}
}

/** What holds the processes of one command together, so that a stop reaches all of them and nothing else. */
export interface CommandTree {
	/** The command leads a process group of its own. */
	readonly detached: boolean;
	stop(pid: number, graceMs: number): Promise<void>;
	/** Resolves when a stop that ended the command as well has also reached this process. */
	settled(): Promise<void>;
	/** The command ended by itself: what it left running goes on. */
	release(): void;
}

const GROUP: CommandTree = { detached: true, stop: (pid, graceMs) => stopGroup(pid, graceMs), settled: async () => {}, release: () => {} };

/**
 * Windows tells every program of a console that it was interrupted or closed, the command and this process alike, within
 * milliseconds and in no fixed order. That is how an agent's command is killed there and how `zigmini stop` ends it.
 */
const CONSOLE_STOP_MS = 500;

/**
 * On Windows this process joins the job of its command, so it must do that before it starts any program. Bun keeps its children in a
 * job of its own that ends them with this process; once a program has run in that job, it lies outside ours, and what a command
 * left running would end with this process too. The command is not detached there: without a console of its own, every program it
 * starts would open a window.
 */
export function commandTree(platform: string = process.platform, kernel: () => Pick<WindowsKernel, "job"> = windowsKernel): CommandTree {
	if (!isWindows(platform)) return GROUP;
	const job = kernel().job();
	return { detached: false, stop: () => endJob(job), settled: () => Bun.sleep(CONSOLE_STOP_MS), release: () => job.release() };
}

/**
 * Runs `command` held together by `tree` and returns how it ended. At `limitMs` (after `onLimit`) or on a stop signal handed to
 * `bind`'s callback, everything in the tree is stopped. With a `reader` the run is measured, `onPeak` hears the most bytes so far at
 * every reading, and the run is stopped once `memory` says so.
 */
async function supervise(command: readonly string[], env: Env, limitMs: number | null, graceMs: number, onLimit: () => void,
	bind: (stop: (signal: StopSignal) => void) => void, tree: CommandTree, reader: ProcessReader | null, onPeak: (bytes: number) => void = () => {},
	memory: MemoryLimit | null = null): Promise<Outcome> {
	const child = startCommand(command, { env, stdin: "inherit", stdout: "inherit", stderr: "inherit", detached: tree.detached });
	const meter = reader === null ? null : new UseMeter(reader, child.pid, Date.now());
	let stopped = null as Omit<Outcome, "exitCode" | "use"> | null;
	let stopping: Promise<void> = Promise.resolve();
	const stop = (outcome: Omit<Outcome, "exitCode" | "use">) => {
		if (stopped) return;
		stopped = outcome;
		stopping = tree.stop(child.pid, graceMs);
	};
	let watched = memory;
	const overLimit = (bytes: number, now: number): MemoryStop | null => {
		if (stopped || watched === null) return null;
		try {
			return watched.watch.check(bytes, now);
		} catch (error) {
			watched.onError(error);
			watched = null;
			return null;
		}
	};
	const read = () => {
		if (meter === null) return;
		const now = Date.now();
		onPeak(meter.sample(now));
		const over = overLimit(meter.inUse, now);
		if (over === null) return;
		stop({ status: MEMORY_STATUS, signal: null, timedOut: false, memory: over });
		memory?.onStop(over);
	};
	read();
	const sampler = meter === null ? undefined : setInterval(read, USE_SAMPLE_MS);
	bind((signal) => stop({ status: exitStatus(null, signal), signal, timedOut: signal === "SIGALRM" }));
	const timer = limitMs === null ? undefined : setTimeout(() => {
		// The run is being stopped for another reason, which the caller has been told.
		if (stopped) return;
		onLimit();
		stop({ status: 124, signal: null, timedOut: true });
	}, limitMs);
	try {
		await child.exited;
	} finally {
		clearTimeout(timer);
		clearInterval(sampler);
	}
	// A command that was interrupted does not succeed, so a successful one is never held up.
	if (!stopped && child.exitCode !== 0) await tree.settled();
	const last = child.resourceUsage();
	const use = meter === null || last === undefined ? null : meter.end(Date.now(), { maxRss: last.maxRSS, cpuMs: Number(last.cpuTime.total) / 1_000 });
	await stopping;
	if (stopped) return { ...stopped, exitCode: null, use };
	tree.release();
	return { status: exitStatus(child.exitCode, child.signalCode), exitCode: child.exitCode, signal: child.signalCode, timedOut: false, use };
}

export interface StopDeps extends SignalDeps {
	readonly now: () => number;
	readonly sleep: (ms: number) => Promise<void>;
}

const REAL_STOP: StopDeps = {
	ps: processTable, kill: (pid, signal) => process.kill(pid, signal), self: process.pid, now: Date.now, sleep: (ms) => Bun.sleep(ms),
};

/** The pids a stop collected, each with its start time: a pid whose start time changed belongs to a stranger now. */
type Collected = Map<number, string>;

/** Adds the descendants of the command `pgid` (a direct child of this process), in any process group; none once it is gone. */
function collect(table: string, pgid: number, self: number, collected: Collected): void {
	const rows = processRows(table);
	for (const pid of childTree(table, pgid, self)) if (!collected.has(pid)) collected.set(pid, rows.get(pid)!.start);
}

/**
 * What of the stop's targets is still the command's own: the collected pids whose start time is unchanged, and the group
 * while its leader is the collected command or, with the leader gone, while members are left (a group id is never given to
 * a new process while the group has members).
 */
function ownTargets(table: string, pgid: number, collected: Collected): { readonly group: boolean; readonly pids: readonly number[] } {
	const rows = processRows(table);
	const leader = rows.get(pgid);
	return {
		group: leader ? collected.get(pgid) === leader.start : [...rows.values()].some((row) => row.pgid === pgid),
		pids: [...collected].filter(([pid, start]) => rows.get(pid)?.start === start).map(([pid]) => pid),
	};
}

function signalOwn(deps: StopDeps, pgid: number, own: ReturnType<typeof ownTargets>, signal: NodeJS.Signals): void {
	if (own.group) send(deps, -pgid, signal);
	for (const pid of own.pids) send(deps, pid, signal);
}

/** Waits (bounded) until nothing of the stop's targets is left, and returns the last table read. */
async function untilGone(deps: StopDeps, pgid: number, collected: Collected, ms: number): Promise<string> {
	const until = deps.now() + ms;
	for (;;) {
		const table = await deps.ps();
		const own = ownTargets(table, pgid, collected);
		if ((!own.group && own.pids.length === 0) || deps.now() >= until) return table;
		await deps.sleep(GROUP_POLL_MS);
	}
}

/**
 * SIGTERM to the group and to every descendant collected before it (improvement 514 todo 8: also one that moved to a group
 * of its own), SIGKILL after `graceMs` to whatever is left of them and of the descendants collected again, then waits
 * (bounded) until they are gone. Only the tree of this process's own child is signalled, and each pid only while its start
 * time is the one collected: a pid that ended and was reused during the grace belongs to a stranger (improvement 514 A). A
 * group that has already ended (the command exited as the stop came) is not an error.
 */
export async function stopGroup(pgid: number, graceMs: number, deps: StopDeps = REAL_STOP): Promise<void> {
	const collected: Collected = new Map();
	const first = await deps.ps();
	collect(first, pgid, deps.self, collected);
	signalOwn(deps, pgid, ownTargets(first, pgid, collected), "SIGTERM");
	const table = await untilGone(deps, pgid, collected, graceMs);
	const left = ownTargets(table, pgid, collected);
	if (!left.group && left.pids.length === 0) return;
	collect(table, pgid, deps.self, collected);
	signalOwn(deps, pgid, ownTargets(table, pgid, collected), "SIGKILL");
	await untilGone(deps, pgid, collected, KILL_GRACE_MS);
}

/** Publishes the end record in one rename, so a reader never sees half of it; reap() removes a temp file of a dead writer. */
function writeEnd(dir: string, pid: number, record: HeavyEndRecord): void {
	const name = endRecordName(record.startedAt, pid);
	const temp = join(dir, name.replace(/\.json$/, ".tmp"));
	writeFileSync(temp, JSON.stringify(record));
	replaceFile(temp, join(dir, name));
}

async function spawnAndWait(command: readonly string[], env: Env): Promise<number> {
	const child = startCommand(command, { env, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
	await child.exited;
	return exitStatus(child.exitCode, child.signalCode);
}

export interface CheckOptions {
	readonly env?: Env;
	readonly cwd?: string;
	readonly dir?: string;
	readonly lang?: Language;
	readonly entry?: Entry;
	readonly now?: number;
	readonly print?: (line: string) => void;
}

/** `check`: says what the history knows about `command` without running it, and returns CHECK_EXIT of the answer. */
export async function checkHeavy(command: readonly string[], options: CheckOptions = {}): Promise<number> {
	const env = options.env ?? process.env;
	const dir = options.dir ?? slotDir(env);
	const lang = options.lang ?? resolveLanguage(dirname(dir), env);
	const cmd = await useKey(commandText(command, env), options.cwd ?? process.cwd(), userHome(env));
	const { verdict, measured } = commandUse(readDurations(dir), cmd, options.now ?? Date.now());
	const run = RUN_COMMAND[options.entry ?? "repo"];
	const print = options.print ?? ((line: string) => console.log(line));
	if (measured === null) print(text(lang, "checkNone", { days: USE_TRUST_MS / 86_400_000, run }));
	else {
		const at = new Date(measured.at);
		const day = `${at.getFullYear()}-${twoDigits(at.getMonth() + 1)}-${twoDigits(at.getDate())} ${clockTime(at.valueOf())}`;
		print(text(lang, measured.outside ? "checkOutside" : verdict === "light" ? "checkLight" : "checkHeavy",
			{ size: sizeText(measured.mem), cores: measured.cpu, at: day, runs: measured.runs, run }));
	}
	return CHECK_EXIT[verdict];
}

export async function main(args: readonly string[], entry: Entry = "repo"): Promise<number> {
	const lang = resolveLanguage(dirname(slotDir(process.env)), process.env);
	const parsed = parseArgs(args, lang, entry);
	if ("error" in parsed) {
		console.error(parsed.error);
		return 2;
	}
	if ("cancel" in parsed) return cancelHeavy(slotDir(process.env), parsed.cancel, { lang });
	if ("check" in parsed) return checkHeavy(parsed.check, { lang, entry });
	const { kind, command, clean, limitMs, memoryLimit } = parsed;
	return runHeavy(kind, command, { clean, lang, entry, memoryLimit, ...(limitMs === null ? {} : { limitMs }) });
}
