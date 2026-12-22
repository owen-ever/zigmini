// Improvement 514 todo 18 heavy check (kind: test): the dynamic heavy slots end to end. Run from the worktree root through the
// known-good launcher:
//   env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/heavy-known-good-a094f6da/host/heavy-slot.ts run test --clean-env --limit 20 -- bun .omo/evidence/heavy-slots-514/task-18-heavy.ts
// Starts this branch's gateway through the isolated inbox fixture (temp home, own 127.0.0.1 ports, the test engine and the fake
// model: no paid model, no production home or gateway) with two works it knows (A older than B). Every heavy command is the real
// `bin/zigmini heavy` with the session file of one of those works, a temp ZIGMINI_HOME/ZGW_HOME and no ZGW_HEAVY_SLOT, CI or
// ZGW_HEAVY_SLOTS (the outer test slot sets ZGW_HEAVY_SLOT, which would skip the claim). The commands are `sh gate.sh <gate> <tag>`:
// each runs until its gate file exists, so a command lasts seconds and ends when a step says so; estimates come from seeded
// `.durations.jsonl` lines, never from waiting minutes. Each scenario is one step with its IS/GAP rows; a failed step does not stop
// the later ones, its leftovers are stopped before the next step, and the exit status is 1 when any step fails.
// `--dry-run` starts no gateway and no slot engine: it checks the gate script, the keys and seeds, the expected orders against the
// gateway's own rank(), the wait-line parser, the page module lines, the forged capacity files, the old-engine extraction, the
// notice counter, the step runner and the cleanup. Prints one JSON line.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CAPACITY_FILE, capacityFile, type CapacitySample, initialState, readCapacity, step as capacityStep, writeCapacity } from "../../../src/heavy-capacity.ts";
import { appendDuration, commandKey, rank, readDurations, WORK_ORDER_FILE, type Waiter } from "../../../src/heavy-schedule.ts";
import { heavySlotsDir, INPUT_CHANGED_FILE, isAlive, readHeavySlots, slotInfo } from "../../../src/heavy-slots.ts";
import { heavySwitchFile } from "../../../src/heavy-switch.ts";
import { Store } from "../../../src/store.ts";
import { writeVoiceSetting } from "../../../src/voice-setting.ts";
import type { HeavyUse, WorkStatusData, WorkStatusItem } from "../../../src/work-status.ts";
import { within } from "../../../test/contract/harness.ts";
import { type InboxServer, startInboxServer } from "../../../test/fixtures/inbox-server.ts";
import { removeOwnedTemp } from "../../../test/fixtures/owned-temp.ts";
import { setLanguage } from "../../../web/i18n.js";
import { applyWorkStatusSnapshot, beginGeneration, createWorkStatus, workStatusView } from "../../../web/workstatus.js";

const ROOT = join(import.meta.dir, "../../..");
const DRY = process.argv.includes("--dry-run");
/** The engine of origin/dev before improvement 514 (fixed total 2), run beside the new one in step 8. */
const OLD_ENGINE = "481993b38";
const MIN = 60_000;
const HOME = process.env.HOME ?? "";
const tilde = (text: string) => HOME ? text.replaceAll(HOME, "~") : text;

/**
 * $1 gate file, $2 tag (only part of the command text, so of its history key), $3 optional pid prefix: then the script writes
 * its pid and starts a grandchild in a process group of its own (`set -m`), which a cancel must stop too. `$1.run.<pid>` exists
 * while the command runs, so a step counts commands that really started.
 */
const GATE_SH = `run="$1.run.$$"
: > "$run"
trap 'rm -f "$run"' EXIT
trap 'rm -f "$run"; exit 143' TERM INT HUP
if [ -n "$3" ]; then echo $$ > "$3.self"; set -m; sleep 600 & echo $! > "$3.child"; set +m; fi
while [ ! -e "$1" ]; do sleep 0.1; done
`;

type Json = Record<string, any>;
type Note = Record<string, unknown>;
type Proc = ReturnType<typeof Bun.spawn>;
interface Result { readonly step: string; readonly rows: readonly string[]; readonly ok: boolean; readonly ms: number; readonly detail: unknown }
interface Run { readonly label: string; readonly proc: Proc; readonly pid: number; readonly exited: Promise<number>; text(): string }

class StepFailed extends Error {}

function expect(ok: boolean, what: string, detail?: unknown): void {
	if (!ok) throw new StepFailed(`${what}${detail === undefined ? "" : ` ${tilde(JSON.stringify(detail) ?? "undefined")}`}`);
}

/** An independent check inside a step: recorded, and the step fails at its end (verdict) when one failed. */
function soft(note: Note, name: string, ok: boolean, detail?: unknown): void {
	((note.checks ??= []) as unknown[]).push({ name, ok, ...(detail === undefined ? {} : { detail }) });
}

function verdict(note: Note): void {
	const failed = ((note.checks ?? []) as { name: string; ok: boolean }[]).filter((check) => !check.ok).map((check) => check.name);
	expect(failed.length === 0, "failed checks", failed);
}

/** Re-reads real state (a file, the slot folder, the feed) until `done` holds; fails the step after `timeoutMs`. */
async function until<T>(label: string, read: () => T | Promise<T>, done: (value: T) => boolean, timeoutMs: number): Promise<T> {
	const deadline = performance.now() + timeoutMs;
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (performance.now() > deadline) throw new StepFailed(`timeout: ${label} last=${tilde((JSON.stringify(value) ?? "undefined").slice(0, 600))}`);
		await Bun.sleep(100);
	}
}

/** One step per scenario; an error ends that step only. `settle` stops what the step left and reports it. */
function runner(results: Result[], settle: () => Promise<string | null>) {
	return async (step: string, rows: readonly string[], body: (note: Note) => Promise<void>): Promise<void> => {
		const note: Note = {};
		const started = performance.now();
		let error: string | null = null;
		try {
			await body(note);
			verdict(note);
		} catch (caught) {
			error = tilde(caught instanceof Error ? caught.message : String(caught));
		}
		const leftover = await settle().catch((caught: unknown) => `settle failed: ${String(caught)}`);
		if (leftover !== null) error ??= `leftover after the step: ${leftover}`;
		results.push({ step, rows, ok: error === null, ms: Math.round(performance.now() - started), detail: error === null ? note : { error, ...note } });
	};
}

const runs: Run[] = [];
const extraPids = new Set<number>();

function spawnRun(label: string, argv: readonly string[], cwd: string, env: Record<string, string>): Run {
	const proc = Bun.spawn([...argv], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	let out = "";
	const read = async (stream: ReadableStream<Uint8Array>) => {
		const decoder = new TextDecoder();
		for await (const chunk of stream) out += decoder.decode(chunk, { stream: true });
	};
	const drained = Promise.all([read(proc.stdout as ReadableStream<Uint8Array>), read(proc.stderr as ReadableStream<Uint8Array>)]);
	// A grandchild that outlives its command keeps the pipes open, so the exit status never waits for them for long.
	const exited = proc.exited.then(async (code) => {
		await within(drained, `${label} output`, 5_000).catch(() => {});
		return code;
	});
	const run: Run = { label, proc, pid: proc.pid, exited, text: () => out };
	runs.push(run);
	return run;
}

const exitOf = (run: Run, ms: number) => within(run.exited, `${run.label} exit`, ms);

/** The minimal environment of bug 97 plus the given home: no ZGW_HEAVY_SLOT, CI or ZGW_HEAVY_SLOTS of the outer slot. */
function innerEnv(home: string, session: string | null, extra: Record<string, string> = {}): Record<string, string> {
	const env: Record<string, string> = {};
	for (const key of ["HOME", "PATH", "USER", "LOGNAME", "SHELL", "TMPDIR"]) if (process.env[key] !== undefined) env[key] = process.env[key]!;
	return { ...env, LANG: "en_US.UTF-8", ZIGMINI_HOME: home, ZGW_HOME: home, ...(session ? { PI_SESSION_FILE: session } : {}), ...extra };
}

interface GateOptions { readonly tree?: boolean; readonly absolute?: boolean }

/** The command of one gate; relative paths keep the text short (a text over 80 characters is cut and has no history key). */
function gateArgv(dir: string, tag: string, options: GateOptions = {}): string[] {
	const path = (rel: string) => options.absolute ? join(dir, rel) : rel;
	return ["sh", path("gate.sh"), path(`g/${tag}`), tag, ...(options.tree ? [path(`p/${tag}`)] : [])];
}

class Gates {
	private readonly used = new Set<string>();
	private readonly released = new Set<string>();

	constructor(readonly dir: string) {
		mkdirSync(join(dir, "g"), { recursive: true });
		mkdirSync(join(dir, "p"), { recursive: true });
		writeFileSync(join(dir, "gate.sh"), GATE_SH);
	}

	argv(tag: string, options: GateOptions = {}): string[] {
		if (this.released.has(tag)) throw new StepFailed(`gate ${tag} was already released; every command needs its own tag`);
		this.used.add(tag);
		return gateArgv(this.dir, tag, options);
	}

	release(tag: string): void {
		this.released.add(tag);
		writeFileSync(join(this.dir, "g", tag), "");
	}

	releaseAll(): void {
		for (const tag of this.used) if (!this.released.has(tag)) this.release(tag);
	}

	running(tags: readonly string[]): number {
		const names = readdirSync(join(this.dir, "g"));
		return tags.reduce((sum, tag) => sum + names.filter((name) => name.startsWith(`${tag}.run.`)).length, 0);
	}

	pids(tag: string): { readonly self: number | null; readonly child: number | null } {
		const read = (suffix: string) => {
			const path = join(this.dir, "p", `${tag}.${suffix}`);
			const pid = existsSync(path) ? Number(readFileSync(path, "utf8").trim()) : NaN;
			if (Number.isInteger(pid) && pid > 0) extraPids.add(pid);
			return Number.isInteger(pid) && pid > 0 ? pid : null;
		};
		return { self: read("self"), child: read("child") };
	}
}

/** The command text the slot records for `argv` (bug 558 slotInfo) and its history key; null when the text is cut. */
const display = (argv: readonly string[], kind: "test" | "mutation" = "test") => slotInfo(kind, argv, { HOME }, new Date()).command;
const keyOf = (argv: readonly string[]) => commandKey(display(argv));

function seed(dir: string, argv: readonly string[], minutes: number): void {
	const key = keyOf(argv);
	if (key === null) throw new StepFailed(`no history key for ${display(argv)}`);
	for (let i = 0; i < 3; i++) appendDuration(dir, { v: 1, kind: "test", key, ms: minutes * MIN, waitMs: 0, exit: 0, at: new Date(Date.now() - (3 - i) * MIN).toISOString() });
}

/** Holders get a key of their own; the waiters of step 2 get the operator's examples. */
const SEEDS: readonly (readonly [string, number])[] = [
	["h1", 1], ["l60", 60], ["s4", 4], ["l60b", 60], ["s30", 30], ["l60c", 60], ...[1, 2, 3, 4, 5].map((i) => [`s4c-${i}`, 4] as const),
];

const WAIT_LINES = [
	/헤비슬롯 대기: (\S+) (\d+)번째 \(사용 중 (\d+)\/(\d+), (.+?), (?:예상 시작 (\d{2}:\d{2})|예상 없음)/g,
	/Heavy slot wait: (\S+), position (\d+) \(in use (\d+)\/(\d+), (.+?), (?:expected start (\d{2}:\d{2})|no estimate)/g,
];

interface WaitLine { readonly kind: string; readonly position: number; readonly used: number; readonly total: number; readonly reason: string; readonly start: string | null }

/** The last wait line (todo 16 shape, Korean or English) in a runner's output, or null. */
function lastWaitLine(text: string): WaitLine | null {
	let last: (WaitLine & { index: number }) | null = null;
	for (const pattern of WAIT_LINES) {
		for (const match of text.matchAll(pattern)) {
			if (last && match.index! < last.index) continue;
			last = { index: match.index!, kind: match[1]!, position: Number(match[2]), used: Number(match[3]), total: Number(match[4]), reason: match[5]!, start: match[6] ?? null };
		}
	}
	if (!last) return null;
	const { index: _index, ...line } = last;
	return line;
}

const pad = (value: number) => String(value).padStart(2, "0");
const hhmm = (iso: string | null | undefined) => iso ? `${pad(new Date(iso).getHours())}:${pad(new Date(iso).getMinutes())}` : null;

/** The card detail lines the page's own module makes from a feed (as task-14b's judge does), by row key. */
function pageLines(data: unknown, lang: "ko" | "en", now: number): Map<string, readonly string[]> {
	setLanguage(lang);
	const status = createWorkStatus();
	if (!applyWorkStatusSnapshot(status, beginGeneration(status), { workStatus: data })) throw new StepFailed("the feed does not pass the page's parser");
	const view = workStatusView(status, new Map(), now);
	return new Map([view.publisher, ...view.slots].flatMap((row: Json | null) => (row ? [[row.key as string, row.heavyLines as readonly string[]] as const] : [])));
}

function uses(data: WorkStatusData, workId: string, side: "holding" | "waiting"): readonly HeavyUse[] {
	const card = data.slots.find((slot): slot is WorkStatusItem => slot?.id === workId);
	return card?.heavy?.[side] ?? [];
}

const useOf = (data: WorkStatusData, workId: string, side: "holding" | "waiting", argv: readonly string[]) =>
	uses(data, workId, side).find((use) => use.command === display(argv));

/** Informational notices of input changes the gateway stored for a work's command (gateway stopped, isolated data folder). */
function inputNotices(dataDir: string, workId: string, pid: number): number {
	const store = new Store(dataDir);
	try {
		return store.listWorkCommands(workId).filter((command) => command.requestKey.startsWith(`heavy-input:${pid}:`)).length;
	} finally {
		store.close();
	}
}

function fakeSample(diskGiB: number): CapacitySample {
	const GIB = 1024 ** 3;
	return { logicalCores: 14, cpu: { idleMs: 0, totalMs: 0 }, memBytes: 24 * GIB, pressureLevel: 1, availableBytes: 8 * GIB, swapUsedBytes: 0, diskFreeBytes: diskGiB * GIB };
}

/** Writes a capacity file as the publisher would for a Mac with `diskGiB` free; `ageMs` makes it stale. */
function forgeCapacity(dir: string, diskGiB: number, ageMs = 0) {
	const sample = fakeSample(diskGiB);
	const file = capacityFile(capacityStep(initialState(sample), sample, false), sample, Date.now() - ageMs, process.pid);
	writeCapacity(dir, file);
	return file;
}

async function extractOldEngine(dir: string): Promise<string> {
	mkdirSync(dir, { recursive: true });
	const proc = Bun.spawn(["sh", "-c", 'git -C "$1" archive --format=tar "$2" host/heavy-slot.ts src | tar -x -C "$3"', "sh", ROOT, OLD_ENGINE, dir],
		{ stdin: "ignore", stdout: "ignore", stderr: "pipe" });
	const error = await new Response(proc.stderr as ReadableStream<Uint8Array>).text();
	expect((await proc.exited) === 0, "old engine extracted", tilde(error));
	symlinkSync(join(ROOT, "node_modules"), join(dir, "node_modules"));
	const engine = join(dir, "host", "heavy-slot.ts");
	expect(existsSync(engine) && readFileSync(engine, "utf8").includes("export const TOTAL_CAP = 2;"), "old engine has the fixed total 2");
	return engine;
}

function ownedNames(dir: string, pids: ReadonlySet<number>): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((name) => [...name.matchAll(/(\d+)/g)].some((match) => pids.has(Number(match[1]))));
}

/** Stops runs still alive: SIGTERM (the runner stops its group), then SIGKILL; then stray gate pids. */
async function stopRuns(): Promise<string[]> {
	const stuck: string[] = [];
	for (const run of runs) {
		if (run.proc.exitCode !== null || run.proc.signalCode !== null) continue;
		run.proc.kill("SIGTERM");
		await exitOf(run, 30_000).catch(() => {
			run.proc.kill("SIGKILL");
			stuck.push(run.label);
		});
		await run.proc.exited;
	}
	for (const pid of extraPids) {
		if (!isAlive(pid)) continue;
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// Gone between the check and the signal.
		}
	}
	return stuck;
}

interface Live {
	readonly root: string;
	readonly server: InboxServer;
	readonly home: string;
	readonly slots: string;
	readonly gates: Gates;
	readonly a: { readonly id: string; readonly session: string };
	readonly b: { readonly id: string; readonly session: string };
}

function liveTools(ctx: Live) {
	const heavy = (label: string, args: readonly string[], session: string | null, options: { cwd?: string; extra?: Record<string, string>; home?: string } = {}) =>
		spawnRun(label, [join(ROOT, "bin", "zigmini"), "heavy", ...args], options.cwd ?? ctx.gates.dir, innerEnv(options.home ?? ctx.home, session, options.extra));
	const gated = (tag: string, session: string, options: GateOptions & { cwd?: string } = {}) =>
		heavy(tag, ["test", "--", ...ctx.gates.argv(tag, options)], session, options.cwd ? { cwd: options.cwd } : {});
	const snap = () => readHeavySlots(ctx.slots);
	const holds = (run: Run) => snap().holders.some((holder) => holder.pid === run.pid);
	const waits = (run: Run) => snap().waiting.some((wait) => wait.pid === run.pid);
	const feed = async () => (await (await fetch(`${ctx.server.webUrl}/api/work-status`, { signal: AbortSignal.timeout(10_000) })).json()) as WorkStatusData;
	const total = () => readCapacity(ctx.slots, Date.now()).total;
	/** Takes every slot with commands of work A, each behind its own gate. */
	const fill = async (prefix: string) => {
		const count = total();
		expect(count > 0, "a published total above 0", readCapacity(ctx.slots, Date.now()));
		const tags = Array.from({ length: count }, (_, i) => `${prefix}${i}`);
		const holders = tags.map((tag) => gated(tag, ctx.a.session));
		await until(`${prefix}: all ${count} slots held`, () => snap().holders.length, (n) => n === count, 60_000);
		return { count, tags, holders };
	};
	const switchTo = async (enabled: boolean) => (await fetch(`${ctx.server.webUrl}/api/settings/heavy-slots`, {
		method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) })).status;
	return { heavy, gated, snap, holds, waits, feed, total, fill, switchTo };
}

async function liveSteps(step: ReturnType<typeof runner>, ctx: Live): Promise<void> {
	const { heavy, gated, snap, holds, waits, feed, total, fill, switchTo } = liveTools(ctx);
	const { gates, a, b, slots } = ctx;

	await step("1. real total honored; the waiter's card, wait line and feed agree", ["IS-1", "IS-8", "IS-14", "GAP-17"], async (note) => {
		const capacity = await until("fresh capacity file of this gateway", () => readCapacity(slots, Date.now()),
			(value) => value.source === "published" && JSON.parse(readFileSync(join(slots, CAPACITY_FILE), "utf8")).pid === ctx.server.gatewayPid, 40_000);
		note.capacity = JSON.parse(readFileSync(join(slots, CAPACITY_FILE), "utf8"));
		const count = capacity.total;
		expect(count > 0 && (note.capacity as Json).sample.cores > 0, "a real sample with a total above 0");
		const holders = Array.from({ length: count }, (_, i) => heavy(`h1-${i}`, ["test", "--", ...gateArgv(gates.dir, "h1")], a.session));
		gates.argv("h1");
		await until(`all ${count} holders run`, () => gates.running(["h1"]), (n) => n === count, 60_000);
		const waiter = gated("w1", b.session);
		await until("one more command waits", () => waits(waiter), Boolean, 30_000);
		const line = await until("the waiter's wait line", () => lastWaitLine(waiter.text()), (value) => value !== null, 20_000);
		const data = await until("the waiter's card has a position", feed, (value) => typeof useOf(value, b.id, "waiting", gates.argv("w1"))?.position === "number", 30_000);
		const use = useOf(data, b.id, "waiting", gates.argv("w1"))!;
		const now = snap();
		note.observed = { holders: now.holders.length, waiting: now.waiting.length, heavyCapacity: data.heavyCapacity, use, line };
		soft(note, "holders equal the published total", now.holders.length === count && gates.running(["h1"]) === count && total() === count);
		soft(note, "feed heavyCapacity is the published total, all used", data.heavyCapacity?.total === count && data.heavyCapacity?.used === count);
		soft(note, "card has a position and an expected start with its basis", use.position === 1 && typeof use.expectedStartAt === "string" && use.basis !== null && "runs" in (use.basis ?? {}));
		soft(note, "wait line and feed give the same position", line!.position === use.position && line!.total === count);
		soft(note, "wait line and feed give the same expected start", line!.start === hhmm(use.expectedStartAt));
		const lines = pageLines(data, "en", Date.now()).get(`work:${b.id}`) ?? [];
		note.pageLines = lines;
		soft(note, "the page module shows the same position and time", lines.some((text) => text.includes(`position ${use.position}`) && text.includes(`expected start ${hhmm(use.expectedStartAt)}`)));
		gates.release("h1");
		for (const holder of holders) soft(note, `holder ${holder.pid} exit 0`, (await exitOf(holder, 30_000)) === 0);
		await until("the waiter takes the freed slot", () => gates.running(["w1"]), (n) => n === 1, 30_000);
		gates.release("w1");
		soft(note, "waiter exit 0", (await exitOf(waiter, 30_000)) === 0);
	});

	/** One operator example: the long command asks first, then the short ones; positions from the feed, claims from the engine. */
	const example = async (note: Note, prefix: string, long: string, shorts: readonly string[], positions: Record<string, number>, claims: readonly string[]) => {
		const filled = await fill(prefix);
		const pending = new Map<string, Run>();
		const owner = (tag: string) => tag === long ? a : b;
		for (const tag of [long, ...shorts]) {
			const run = gated(tag, owner(tag).session);
			pending.set(tag, run);
			await until(`${tag} waits`, () => waits(run), Boolean, 30_000);
		}
		const data = await until("every waiter has a position", feed, (value) => [...pending.keys()].every((tag) => typeof useOf(value, owner(tag).id, "waiting", gates.argv(tag))?.position === "number"), 30_000);
		const seen = Object.fromEntries([...pending.keys()].map((tag) => [tag, useOf(data, owner(tag).id, "waiting", gates.argv(tag))!.position]));
		note.positions = seen;
		note.passedBy = useOf(data, a.id, "waiting", gates.argv(long))?.passedBy;
		soft(note, "feed positions", JSON.stringify(seen) === JSON.stringify(positions), { expected: positions });
		gates.release(filled.tags[0]!);
		const order: string[] = [];
		for (let k = 0; k < claims.length; k++) {
			const claimed = await until(`claim ${k + 1}`, () => [...pending].filter(([, run]) => holds(run)).map(([tag]) => tag), (tags) => tags.length > 0, 60_000);
			soft(note, `claim ${k + 1} is one command`, claimed.length === 1, claimed);
			const tag = claimed[0]!;
			order.push(tag);
			gates.release(tag);
			soft(note, `${tag} exit 0`, (await exitOf(pending.get(tag)!, 30_000)) === 0);
			pending.delete(tag);
		}
		note.claimOrder = order;
		soft(note, "claim order", JSON.stringify(order) === JSON.stringify(claims), { expected: claims });
	};

	await step("2a. a 4-minute command starts before an earlier 60-minute one", ["IS-13", "IS-14", "GAP-13", "GAP-18"], (note) =>
		example(note, "f2a-", "l60", ["s4"], { l60: 2, s4: 1 }, ["s4", "l60"]));
	await step("2b. a 30-minute command does not pass an earlier 60-minute one", ["IS-13", "IS-14", "GAP-13"], (note) =>
		example(note, "f2b-", "l60b", ["s30"], { l60b: 1, s30: 2 }, ["l60b", "s30"]));
	await step("2c. five short commands pass a long one at most four times", ["IS-13", "GAP-13", "GAP-18"], (note) =>
		example(note, "f2c-", "l60c", ["s4c-1", "s4c-2", "s4c-3", "s4c-4", "s4c-5"],
			{ "l60c": 5, "s4c-1": 1, "s4c-2": 2, "s4c-3": 3, "s4c-4": 4, "s4c-5": 6 }, ["s4c-1", "s4c-2", "s4c-3", "s4c-4", "l60c", "s4c-5"]));

	/**
	 * Main's hard gate: a running or a waiting command of the branch engine, stopped once by SIGTERM and once by its owner's
	 * cancel, ends with 143 within STOP_BOUND_MS and leaves its slot free: no slot held, no wait marker, sidecar, cancel file
	 * or exclusive-wait, and for a running command no process of its tree (the grandchild sits in a group of its own).
	 */
	const STOP_BOUND_MS = 25_000;
	const stopCase = async (note: Note, state: "running" | "waiting", how: "SIGTERM" | "cancel", tag: string) => {
		if (state === "waiting") await fill(`f-${tag}-`);
		const run = gated(tag, a.session, { tree: state === "running" });
		if (state === "running") await until(`${tag} holds and started its grandchild`, () => holds(run) && gates.pids(tag).child !== null, Boolean, 30_000);
		else await until(`${tag} waits`, () => waits(run), Boolean, 30_000);
		const tree = gates.pids(tag);
		const started = performance.now();
		const cancel = how === "cancel" ? heavy(`cancel ${tag}`, ["cancel", String(run.pid)], a.session) : null;
		if (!cancel) run.proc.kill("SIGTERM");
		const code = await exitOf(run, STOP_BOUND_MS).catch(() => null);
		const ms = Math.round(performance.now() - started);
		const markers = [`.wait-${run.pid}.json`, `.wait-${run.pid}.order.json`, `.cancel-${run.pid}`, "exclusive-wait"].filter((name) => existsSync(join(slots, name)));
		const ended = snap().ended.find((end) => end.pid === run.pid);
		const cancelExit = cancel ? await exitOf(cancel, 40_000) : null;
		note.measured = { ms, boundMs: STOP_BOUND_MS, exit: code, cancelExit, markers, endSignal: ended?.signal ?? null };
		soft(note, `ended with 143 within ${STOP_BOUND_MS} ms`, code === 143, note.measured);
		soft(note, "slot free afterwards", !holds(run) && !waits(run) && markers.length === 0);
		if (cancel) soft(note, "owner cancel exit 0 and HEAVY_CANCELLED", cancelExit === 0 && run.text().includes("HEAVY_CANCELLED"), tilde(cancel.text()));
		if (state === "running") {
			soft(note, "the whole tree is gone", tree.self !== null && tree.child !== null && !isAlive(tree.self) && !isAlive(tree.child), tree);
			soft(note, "end record says SIGTERM", ended?.signal === "SIGTERM");
		} else soft(note, "no end record for a command that never ran", ended === undefined);
	};
	await step("4a. stop gate: running command, owner cancel", ["IS-11", "GAP-11"], (note) => stopCase(note, "running", "cancel", "k1"));
	await step("4c. stop gate: running command, SIGTERM", ["IS-11", "GAP-11"], (note) => stopCase(note, "running", "SIGTERM", "k5"));
	await step("4d. stop gate: waiting command, owner cancel", ["IS-11", "GAP-11"], (note) => stopCase(note, "waiting", "cancel", "k3"));
	await step("4e. stop gate: waiting command, SIGTERM", ["IS-11", "GAP-11"], (note) => stopCase(note, "waiting", "SIGTERM", "k4"));

	await step("4b. a cancel from another session is refused with 4 and changes nothing", ["IS-11"], async (note) => {
		const run = gated("k2", a.session);
		await until("k2 holds", () => holds(run), Boolean, 30_000);
		const cancel = heavy("cancel k2 by B", ["cancel", String(run.pid)], b.session);
		const status = await exitOf(cancel, 40_000);
		note.observed = { cancel: status };
		soft(note, "cancel exit 4", status === 4, tilde(cancel.text()));
		soft(note, "no cancel file written", !existsSync(join(slots, `.cancel-${run.pid}`)));
		soft(note, "the command still holds its slot", holds(run) && gates.running(["k2"]) === 1);
		gates.release("k2");
		soft(note, "k2 exit 0", (await exitOf(run, 30_000)) === 0);
	});

	await step("5. changed input: card flag, one notice, also after a restart; the total survives the restart", ["IS-12", "GAP-12", "IS-19"], async (note) => {
		const repo = join(ctx.root, "repo");
		mkdirSync(repo, { recursive: true });
		writeFileSync(join(repo, "a.txt"), "first\n");
		for (const args of [["init", "-q"], ["add", "a.txt"], ["-c", "user.name=t18", "-c", "user.email=t18@example.com", "commit", "-q", "-m", "seed"]]) {
			const git = Bun.spawn(["git", "-C", repo, ...args], { stdin: "ignore", stdout: "ignore", stderr: "pipe" });
			expect((await git.exited) === 0, `git ${args.at(-1)}`, await new Response(git.stderr as ReadableStream<Uint8Array>).text());
		}
		const argv = gates.argv("in1", { absolute: true });
		const run = heavy("in1", ["test", "--", ...argv], a.session, { cwd: repo });
		const holder = await until("in1 holds", () => snap().holders.find((item) => item.pid === run.pid), Boolean, 30_000);
		const marker = join(slots, holder!.slots.find((name) => name.startsWith("test-"))!, INPUT_CHANGED_FILE);
		soft(note, "no marker before the change", !existsSync(marker));
		writeFileSync(join(repo, "a.txt"), "changed\n");
		await until("input-changed.json (checked every 30 s)", () => existsSync(marker), Boolean, 75_000);
		const flagged = await until("card shows inputChangedAt", feed, (data) => typeof useOf(data, a.id, "holding", argv)?.inputChangedAt === "string", 30_000);
		note.inputChangedAt = useOf(flagged, a.id, "holding", argv)?.inputChangedAt;
		const before = readCapacity(slots, Date.now());
		const firstPid = ctx.server.gatewayPid;
		let atRestart = -1;
		await ctx.server.restart(async () => { atRestart = inputNotices(ctx.server.dataDir, a.id, run.pid); });
		const resumed = (await until("the restarted gateway publishes", () => existsSync(join(slots, CAPACITY_FILE)) ? JSON.parse(readFileSync(join(slots, CAPACITY_FILE), "utf8")) : null,
			(file: Json | null) => file !== null && file.pid === ctx.server.gatewayPid, 40_000))!;
		note.restart = { gateways: [firstPid, ctx.server.gatewayPid], totalBefore: before.total, totalAfter: resumed.total, reasonAfter: resumed.reason };
		soft(note, "the restarted gateway resumes the same total", before.source === "published" && resumed.total === before.total);
		await until("card still shows inputChangedAt", feed, (data) => typeof useOf(data, a.id, "holding", argv)?.inputChangedAt === "string", 30_000);
		// A slot change makes the gateway look at the changed holder again; it must add no second notice.
		const other = gated("q1", b.session);
		const q1 = gates.argv("q1");
		await until("the slot change reached the feed", feed, (data) => useOf(data, b.id, "holding", q1) !== undefined, 30_000);
		gates.release("q1");
		soft(note, "q1 exit 0", (await exitOf(other, 30_000)) === 0);
		await until("q1 left the feed", feed, (data) => useOf(data, b.id, "holding", q1) === undefined, 30_000);
		let afterRestart = -1;
		await ctx.server.restart(async () => { afterRestart = inputNotices(ctx.server.dataDir, a.id, run.pid); });
		note.notices = { atRestart, afterRestart };
		soft(note, "exactly one notice before and after the restart", atRestart === 1 && afterRestart === 1);
		soft(note, "the command was not stopped", holds(run));
		gates.release("in1");
		soft(note, "in1 exit 0", (await exitOf(run, 30_000)) === 0);
	});

	await step("7a. zigmini doctor shows the 헤비슬롯 line", ["IS-8", "GAP-17"], async (note) => {
		const doctor = spawnRun("doctor", [join(ROOT, "bin", "zigmini"), "doctor"], gates.dir, innerEnv(ctx.home, null, { ZGW_PORT: new URL(ctx.server.webUrl).port }));
		await exitOf(doctor, 90_000);
		const line = doctor.text().split("\n").find((text) => text.includes("헤비슬롯")) ?? null;
		const match = line && /(\d+)\/(\d+)/.exec(line);
		note.line = line;
		expect(match !== null && Number(match[2]) === total(), "doctor line with used/total", { line, total: total() });
	});

	await step("8. an engine from before 514 beside the new one: started commands never exceed the published total", ["IS-2", "GAP-2"], async (note) => {
		const engine = await extractOldEngine(join(ctx.root, "old-engine"));
		const count = total();
		const old = ["o1", "o2"].map((tag) => spawnRun(tag, ["bun", engine, "run", "test", "--", ...gates.argv(tag)], gates.dir, innerEnv(ctx.home, a.session)));
		const fresh = Array.from({ length: count }, (_, i) => gated(`n${i}`, b.session));
		const tags = ["o1", "o2", ...fresh.map((_, i) => `n${i}`)];
		const samples = { maxRunning: 0, maxTotal: 0, minTotal: Infinity, over: [] as Json[] };
		let sampling = true;
		const sampler = (async () => {
			while (sampling) {
				const running = gates.running(tags);
				const published = total();
				samples.maxRunning = Math.max(samples.maxRunning, running);
				samples.maxTotal = Math.max(samples.maxTotal, published);
				samples.minTotal = Math.min(samples.minTotal, published);
				if (running > Math.max(samples.maxTotal, 2)) samples.over.push({ running, published });
				await Bun.sleep(50);
			}
		})();
		await until("the slots fill", () => gates.running(tags), (n) => n >= Math.min(count, tags.length), 60_000);
		for (const [tag, run] of [...old.map((run, i) => [`o${i + 1}`, run] as const), ...fresh.map((run, i) => [`n${i}`, run] as const)]) {
			await until(`${tag} started`, () => gates.running([tag]), (n) => n === 1, 60_000);
			gates.release(tag);
			soft(note, `${tag} exit 0`, (await exitOf(run, 30_000)) === 0);
		}
		sampling = false;
		await sampler;
		note.samples = { ...samples, total: count };
		// Below 2 an older copy may still take its fixed second slot (the residual of bug 505); that is reported, not judged.
		soft(note, "never more running commands than the published total", samples.over.length === 0 && (samples.minTotal < 2 || samples.maxRunning <= samples.maxTotal));
	});

	await step("6. switch off through the API: runs at once, no slot entry, own status, --limit still stops it", ["IS-10", "IS-17"], async (note) => {
		soft(note, "PUT off 200", (await switchTo(false)) === 200);
		await until("capacity and work-order files gone", () => [CAPACITY_FILE, WORK_ORDER_FILE].some((name) => existsSync(join(slots, name))), (any) => !any, 5_000);
		const before = readdirSync(slots).sort();
		const started = performance.now();
		const plain = heavy("off exit 7", ["test", "--", "sh", "-c", "exit 7"], a.session);
		const status = await exitOf(plain, 30_000);
		const ms = Math.round(performance.now() - started);
		const after = readdirSync(slots).sort();
		note.plain = { status, ms, added: after.filter((name) => !before.includes(name)) };
		soft(note, "exit 7 at once", status === 7 && ms < 10_000);
		soft(note, "no slot folder entry", JSON.stringify(after) === JSON.stringify(before));
		const limited = heavy("off limit", ["test", "--limit", "0.02", "--", "sh", "-c", "sleep 30"], a.session);
		const code = await exitOf(limited, 25_000).catch(() => null);
		note.limit = { status: code, output: tilde(limited.text()).slice(-400) };
		soft(note, "--limit stops it with 124", code === 124);
		soft(note, "PUT on 200", (await switchTo(true)) === 200);
	});
}

/** Steps without a gateway: forged capacity files in a home of their own, and the CLI rules. */
async function standaloneSteps(step: ReturnType<typeof runner>, root: string, gates: Gates): Promise<void> {
	const run = (label: string, args: readonly string[], home: string, options: { cwd?: string; extra?: Record<string, string> } = {}) =>
		spawnRun(label, [join(ROOT, "bin", "zigmini"), "heavy", ...args], options.cwd ?? gates.dir, innerEnv(home, null, options.extra));

	await step("3. low disk without a gateway: blocked start, a lower total, a stale file falls back to 2", ["IS-7", "IS-4", "GAP-8"], async (note) => {
		// The gateway's publisher writes `.capacity.json` every 15 s from sampleHost(), which reads no override, so these limits
		// are forced in a home where no gateway publishes.
		const home = join(root, "capacity-home");
		const dir = heavySlotsDir({ ZIGMINI_HOME: home, ZGW_HOME: home });
		writeVoiceSetting(heavySwitchFile(dir), true);
		const blocked = forgeCapacity(dir, 10);
		soft(note, "10 GiB free: total 0, disk_blocked", blocked.total === 0 && blocked.reason === "disk_blocked", blocked);
		const ran = join(root, "blocked-ran");
		const refused = run("disk blocked", ["test", "--", "sh", "-c", `touch '${ran}'`], home);
		const status = await exitOf(refused, 30_000);
		soft(note, "refused with 5 and HEAVY_DISK_BLOCKED, command not run", status === 5 && refused.text().includes("HEAVY_DISK_BLOCKED") && !existsSync(ran), { status });
		const low = forgeCapacity(dir, 20);
		soft(note, "20 GiB free: total 1, disk_low", low.total === 1 && low.reason === "disk_low", low);
		const first = run("c1", ["test", "--", ...gates.argv("c1")], home);
		await until("c1 runs", () => gates.running(["c1"]), (n) => n === 1, 30_000);
		const second = run("c2", ["test", "--", ...gates.argv("c2")], home);
		await until("c2 waits", () => readHeavySlots(dir).waiting.some((wait) => wait.pid === second.pid), Boolean, 30_000);
		soft(note, "one command runs at total 1", gates.running(["c1", "c2"]) === 1 && readHeavySlots(dir).holders.length === 1);
		note.waitLine = lastWaitLine(second.text());
		gates.release("c1");
		gates.release("c2");
		soft(note, "c1 and c2 exit 0", (await exitOf(first, 30_000)) === 0 && (await exitOf(second, 30_000)) === 0);
		forgeCapacity(dir, 20, 61_000);
		soft(note, "a stale file reads as the default 2", readCapacity(dir, Date.now()).total === 2 && readCapacity(dir, Date.now()).source === "default");
		const both = ["c3", "c4"].map((tag) => run(tag, ["test", "--", ...gates.argv(tag)], home));
		await until("both run at the fallback total 2", () => gates.running(["c3", "c4"]), (n) => n === 2, 30_000);
		for (const tag of ["c3", "c4"]) gates.release(tag);
		for (const proc of both) soft(note, `${proc.label} exit 0`, (await exitOf(proc, 30_000)) === 0);
	});

	await step("7b. CLI rules: no consent, unknown kind, mutation without tests, nested mutation and build", ["IS-17", "IS-18", "IS-6"], async (note) => {
		const home = join(root, "fresh-home");
		const dir = heavySlotsDir({ ZIGMINI_HOME: home, ZGW_HOME: home });
		writeVoiceSetting(heavySwitchFile(dir), true);
		// The home holds nothing but the switch, so no consent was given in it.
		soft(note, "fresh home has only the switch", JSON.stringify(readdirSync(home)) === JSON.stringify(["heavy-slots"]) && JSON.stringify(readdirSync(dir)) === JSON.stringify([".switch"]));
		const consent = run("no consent", ["test", "--", "sh", "-c", "exit 7"], home);
		soft(note, "consent not given: the wrapped status 7", (await exitOf(consent, 30_000)) === 7);
		const unknown = run("unknown kind", ["bogus", "--", "true"], home);
		soft(note, "unknown kind: exit 2 with usage", (await exitOf(unknown, 30_000)) === 2 && /Usage:|사용법:/.test(unknown.text()));
		const project = (name: string, file: string) => {
			const path = join(root, name);
			mkdirSync(join(path, file, ".."), { recursive: true });
			writeFileSync(join(path, file), "test('a', () => {});\n");
			return path;
		};
		const onlyTests = project("project-tests", "test/a.test.ts");
		const asTest = run("mutation without tests", ["mutation", "--", "sh", "-c", "exit 0"], home, { cwd: onlyTests });
		const status = await exitOf(asTest, 30_000);
		const ended = readHeavySlots(dir).ended.find((end) => end.pid === asTest.pid);
		soft(note, "mutation without test/mutation runs as test with the notice", status === 0 && ended?.kind === "test" && /no tests in test\/mutation|test\/mutation 시험이 없어/.test(asTest.text()));
		const withMutation = project("project-mutation", "test/mutation/a.test.ts");
		const nested = run("nested mutation", ["mutation", "--", "sh", "-c", "exit 0"], home, { cwd: withMutation, extra: { ZGW_HEAVY_SLOT: "test" } });
		soft(note, "mutation inside a test slot: exit 2", (await exitOf(nested, 30_000)) === 2 && /bug 608|버그 608/.test(nested.text()), tilde(nested.text()).slice(-300));
		const names = readdirSync(dir).sort();
		const build = run("nested build", ["build", "--", "sh", "-c", "exit 0"], home, { extra: { ZGW_HEAVY_SLOT: "test" } });
		soft(note, "build inside a test slot runs in it: exit 0, no new slot entry", (await exitOf(build, 30_000)) === 0 && JSON.stringify(readdirSync(dir).sort()) === JSON.stringify(names));
	});
}

async function live(results: Result[]): Promise<Record<string, unknown>> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-hs514-t18-")));
	const zigmini = join(HOME, ".zigmini");
	const baseline = existsSync(zigmini) ? readdirSync(zigmini).sort() : [];
	const gates = new Gates(join(root, "run"));
	let server: InboxServer | null = null;
	let ctx: Live | null = null;
	const gatewayPids = new Set<number>();
	const settle = async () => {
		gates.releaseAll();
		const stuck = await stopRuns();
		if (ctx) {
			const slots = ctx.slots;
			await until("the slot folder is empty", () => readHeavySlots(slots), (snap) => snap.holders.length === 0 && snap.waiting.length === 0, 30_000).catch(() => {});
			const left = readHeavySlots(slots);
			if (left.holders.length + left.waiting.length > 0) stuck.push(`slots: ${left.holders.length} held, ${left.waiting.length} waiting`);
			if (ctx.server.gatewayPid !== null) gatewayPids.add(ctx.server.gatewayPid);
		}
		return stuck.length > 0 ? stuck.join(", ") : null;
	};
	const step = runner(results, settle);
	const receipt: Record<string, unknown> = {};
	try {
		await standaloneSteps(step, root, gates);
		const works: Record<string, string> = {};
		const sessions: Record<string, string> = {};
		server = await startInboxServer({
			...(process.env.ZGW_OMO_BIN ? { omoBin: process.env.ZGW_OMO_BIN } : {}),
			prepare: (harness, dataDir) => {
				const store = new Store(dataDir);
				try {
					for (const [key, title] of [["a", "t18 older work"], ["b", "t18 newer work"]] as const) {
						const created = Date.now();
						while (Date.now() === created) { /* the two works get different creation times */ }
						sessions[key] = join(harness.sessionDir, `t18-${key}.jsonl`);
						const { work, command } = store.createWork({ ownerConv: "main", title, goal: "heavy slot check", cwd: harness.workDir,
							sessionPath: sessions[key]!, requestKey: `t18-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"),
							thinkingLevel: "high", payload: { instructions: "QA fixture" } });
						store.setWorkCommandDelivery(command.id, "accepted");
						works[key] = work.id;
					}
					store.setSetting("workStatus.slots", JSON.stringify({ slots: [works.a, works.b, null, null, null, null], queue: [] }));
				} finally {
					store.close();
				}
			},
		});
		const home = server.harness.home;
		ctx = { root, server, home, slots: heavySlotsDir({ ZIGMINI_HOME: home, ZGW_HOME: home }), gates,
			a: { id: works.a!, session: sessions.a! }, b: { id: works.b!, session: sessions.b! } };
		if (server.gatewayPid !== null) gatewayPids.add(server.gatewayPid);
		const live = ctx;
		let ready = false;
		await step("0. isolated gateway, switch on, seeded history", ["setup"], async (note) => {
			const status = await liveTools(live).switchTo(true);
			expect(status === 200 && existsSync(live.slots), "switch on", status);
			for (const [tag, minutes] of SEEDS) seed(live.slots, gateArgv(gates.dir, tag), minutes);
			note.seeded = readDurations(live.slots).length;
			ready = true;
		});
		if (ready) await liveSteps(step, live);
	} finally {
		gates.releaseAll();
		receipt.stuckRuns = await stopRuns();
		if (server) {
			const home = server.harness.home;
			await server.stop().catch((error: unknown) => { receipt.serverStop = tilde(String(error)); });
			receipt.gatewayHomeRemoved = !existsSync(home);
		}
		const pids = new Set([...runs.map((run) => run.pid), ...extraPids, ...gatewayPids]);
		receipt.pidsStarted = pids.size;
		receipt.pidsAlive = [...pids].filter(isAlive);
		receipt.realSlotNames = ownedNames(join(zigmini, "heavy-slots"), pids);
		const after = existsSync(zigmini) ? readdirSync(zigmini).sort() : [];
		receipt.newZigminiNames = after.filter((name) => !baseline.includes(name));
		try {
			removeOwnedTemp(root);
		} catch (error) {
			receipt.tempError = tilde(String(error));
		}
		receipt.tempRemoved = !existsSync(root);
	}
	return receipt;
}

async function dryRun(results: Result[]): Promise<Record<string, unknown>> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-hs514-t18-dry-")));
	const gates = new Gates(join(root, "run"));
	const step = runner(results, async () => {
		gates.releaseAll();
		const stuck = await stopRuns();
		return stuck.length > 0 ? stuck.join(", ") : null;
	});
	const receipt: Record<string, unknown> = {};
	try {
		await step("dry: the gate script runs until its gate, marks itself, stops on TERM and starts a grandchild group", ["harness"], async (note) => {
			const env = innerEnv(join(root, "unused-home"), null);
			const plain = spawnRun("gate", gates.argv("d1"), gates.dir, env);
			await until("d1 marked as running", () => gates.running(["d1"]), (n) => n === 1, 10_000);
			gates.release("d1");
			soft(note, "released gate: exit 0, marker gone", (await exitOf(plain, 10_000)) === 0 && gates.running(["d1"]) === 0);
			const tree = spawnRun("gate tree", gates.argv("d2", { tree: true }), gates.dir, env);
			const pids = await until("d2 grandchild", () => gates.pids("d2"), (value) => value.child !== null && value.self === tree.pid, 10_000);
			const group = Bun.spawnSync(["ps", "-o", "pgid=", "-p", String(pids.child)]).stdout.toString().trim();
			soft(note, "the grandchild has a process group of its own", group === String(pids.child), { group, pids });
			tree.proc.kill("SIGTERM");
			soft(note, "TERM: exit 143, marker gone", (await exitOf(tree, 10_000)) === 143 && gates.running(["d2"]) === 0);
			soft(note, "an absolute command keeps its paths", gateArgv(gates.dir, "x", { absolute: true })[1] === join(gates.dir, "gate.sh"));
		});

		await step("dry: every gated command has a whole text and its own history key; seeds give the planned estimates", ["IS-14"], async (note) => {
			const tags = [...SEEDS.map(([tag]) => tag), "w1", "k1", "in1"];
			const keys = tags.map((tag) => keyOf(gateArgv(gates.dir, tag)));
			soft(note, "no text is cut", keys.every((key) => key !== null), tags.map((tag) => display(gateArgv(gates.dir, tag))));
			soft(note, "keys are distinct", new Set(keys).size === keys.length);
			const dir = join(root, "seeded");
			mkdirSync(dir, { recursive: true });
			for (const [tag, minutes] of SEEDS) seed(dir, gateArgv(gates.dir, tag), minutes);
			const history = readDurations(dir);
			const l60 = (await import("../../../src/heavy-schedule.ts")).estimate(history, "test", keyOf(gateArgv(gates.dir, "l60")));
			note.l60 = l60;
			soft(note, "the 60-minute key reads 60 minutes from 3 runs", l60?.ms === 60 * MIN && JSON.stringify(l60?.basis) === JSON.stringify({ runs: 3 }));
		});

		await step("dry: the expected orders of step 2 are the gateway's own rank()", ["IS-13"], async (note) => {
			const dir = join(root, "seeded");
			const history = readDurations(dir);
			const now = Date.now();
			const order = (tags: readonly string[]) => rank(tags.map((tag, i): Waiter => ({ pid: 1000 + i, kind: "test", startedAt: now - 60_000 + i * 2_000,
				key: keyOf(gateArgv(gates.dir, tag)), files: null, passedBy: 0 })), history, now, new Map()).map((waiter) => tags[waiter.pid - 1000]);
			note.orders = { a: order(["l60", "s4"]), b: order(["l60b", "s30"]), c: order(["l60c", "s4c-1", "s4c-2", "s4c-3", "s4c-4", "s4c-5"]) };
			soft(note, "4 minutes passes 60", JSON.stringify(order(["l60", "s4"])) === JSON.stringify(["s4", "l60"]));
			soft(note, "30 minutes does not pass 60", JSON.stringify(order(["l60b", "s30"])) === JSON.stringify(["l60b", "s30"]));
			soft(note, "five short ones pass four times", JSON.stringify(order(["l60c", "s4c-1", "s4c-2", "s4c-3", "s4c-4", "s4c-5"])) ===
				JSON.stringify(["s4c-1", "s4c-2", "s4c-3", "s4c-4", "l60c", "s4c-5"]));
		});

		await step("dry: wait-line parser (todo 16 shape) and the page module lines", ["IS-8", "GAP-17"], async (note) => {
			const ko = lastWaitLine("x\n헤비슬롯 대기: test 1번째 (사용 중 3/4, 정상, 예상 없음)\n헤비슬롯 대기: test 2번째 (사용 중 4/4, CPU 사용 많음, 예상 시작 14:05, 운영자 지정)\n");
			const en = lastWaitLine("Heavy slot wait: mutation, position 3 (in use 2/2, memory pressure, no estimate)\n");
			note.parsed = { ko, en };
			soft(note, "Korean line", JSON.stringify(ko) === JSON.stringify({ kind: "test", position: 2, used: 4, total: 4, reason: "CPU 사용 많음", start: "14:05" }));
			soft(note, "English line", JSON.stringify(en) === JSON.stringify({ kind: "mutation", position: 3, used: 2, total: 2, reason: "memory pressure", start: null }));
			soft(note, "no line", lastWaitLine("슬롯 대기: test (사용 중: 1, 2)") === null);
			const now = Date.now();
			const at = new Date(now + 5 * MIN).toISOString();
			const data = { rev: 1, queued: 0, heavyCapacity: { total: 2, used: 2, reason: "normal" }, items: [],
				slots: [{ kind: "work", id: "w-b", conv: "main", title: "b", state: "running", updatedAt: new Date(now).toISOString(), reported: 0,
					heavy: { holding: [], waiting: [{ kind: "test", command: "sh gate.sh g/w1 w1", startedAt: new Date(now).toISOString(), position: 1, expectedStartAt: at, basis: { runs: 3 }, prioritized: false, passedBy: 0 }] } }, null, null, null, null, null] };
			const lines = pageLines(data, "en", now).get("work:w-b") ?? [];
			note.lines = lines;
			soft(note, "page line has position and expected start", lines.some((text) => text.includes("position 1") && text.includes(`expected start ${hhmm(at)}`)));
		});

		await step("dry: forged capacity files (blocked, lower, stale) as the engine reads them", ["IS-7", "IS-4"], async (note) => {
			const dir = join(root, "capacity");
			mkdirSync(dir, { recursive: true });
			const blocked = forgeCapacity(dir, 10);
			soft(note, "blocked", blocked.total === 0 && blocked.reason === "disk_blocked" && readCapacity(dir, Date.now()).total === 0);
			const low = forgeCapacity(dir, 20);
			soft(note, "low", low.total === 1 && low.reason === "disk_low" && readCapacity(dir, Date.now()).total === 1);
			forgeCapacity(dir, 20, 61_000);
			soft(note, "stale", readCapacity(dir, Date.now()).source === "default" && readCapacity(dir, Date.now()).total === 2);
		});

		await step("dry: the engine before 514 is extracted beside the new one", ["IS-2"], async (note) => {
			note.engine = tilde(await extractOldEngine(join(root, "old-engine")));
		});

		await step("dry: the notice counter reads the work's heavy-input commands", ["IS-12"], async (note) => {
			const dataDir = join(root, "data");
			mkdirSync(dataDir, { recursive: true });
			const store = new Store(dataDir);
			let workId = "";
			try {
				const { work, command } = store.createWork({ ownerConv: "main", title: "dry", goal: "dry", cwd: root, sessionPath: join(root, "dry.jsonl"),
					requestKey: "dry", sourceSessionPath: join(dataDir, "seed-main.jsonl"), thinkingLevel: "high", payload: { instructions: "dry" } });
				store.setWorkCommandDelivery(command.id, "accepted");
				store.addWorkCommand(work.id, { kind: "instruct", requestKey: "heavy-input:4242:2026-12-22T00:00:00.000Z", sourceSessionPath: work.sessionPath, payload: { text: "x" } });
				store.addWorkCommand(work.id, { kind: "instruct", requestKey: "heavy-input:4242:2026-12-22T00:00:00.000Z", sourceSessionPath: work.sessionPath, payload: { text: "x" } });
				workId = work.id;
			} finally {
				store.close();
			}
			note.count = inputNotices(dataDir, workId, 4242);
			soft(note, "one stored notice for one request key", note.count === 1);
			soft(note, "another pid counts none", inputNotices(dataDir, workId, 4243) === 0);
		});

		const inner: Result[] = [];
		const inside = runner(inner, async () => null);
		await inside("fails", [], async () => { expect(false, "planned failure"); });
		await inside("passes", [], async (note) => { soft(note, "ok", true); });
		await step("dry: a failed step is recorded and the next one still runs", ["harness"], async (note) => {
			note.inner = inner.map(({ step: name, ok }) => ({ name, ok }));
			soft(note, "fail then pass", JSON.stringify(note.inner) === JSON.stringify([{ name: "fails", ok: false }, { name: "passes", ok: true }]));
		});
	} finally {
		gates.releaseAll();
		const sleeper = spawnRun("left running", ["sleep", "600"], root, innerEnv(root, null));
		receipt.stuckRuns = await stopRuns();
		const pids = new Set([...runs.map((run) => run.pid), ...extraPids]);
		receipt.pidsStarted = pids.size;
		receipt.pidsAlive = [...pids].filter(isAlive);
		receipt.leftRunningStopped = !isAlive(sleeper.pid);
		removeOwnedTemp(root);
		receipt.tempRemoved = !existsSync(root);
	}
	return receipt;
}

const results: Result[] = [];
let failure: string | null = null;
let cleanup: Record<string, unknown> = {};
try {
	cleanup = await (DRY ? dryRun(results) : live(results));
} catch (error) {
	failure = tilde(error instanceof Error ? error.stack ?? error.message : String(error));
}
const cleanupOk = (cleanup.pidsAlive as unknown[] | undefined)?.length === 0 && cleanup.tempRemoved === true && (cleanup.stuckRuns as unknown[] | undefined)?.length === 0 &&
	(DRY ? cleanup.leftRunningStopped === true : (cleanup.realSlotNames as unknown[]).length === 0 && (cleanup.newZigminiNames as unknown[]).length === 0 &&
		cleanup.gatewayHomeRemoved !== false && cleanup.serverStop === undefined);
results.push({ step: "9. cleanup receipt", rows: ["cleanup"], ok: cleanupOk, ms: 0, detail: cleanup });
const ok = failure === null && results.length > 0 && results.every((result) => result.ok);
console.log(JSON.stringify({ task: "improvement-514-todo-18-heavy", dry: DRY, ok, failure, failed: results.filter((result) => !result.ok).map((result) => result.step), steps: results }));
process.exit(ok ? 0 : 1);
