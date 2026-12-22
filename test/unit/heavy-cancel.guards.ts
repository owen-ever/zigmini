import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import { readHeavySlots, type SlotInfo } from "../../src/heavy-slots.ts";
import type { Modules } from "./heavy-slot.guards.ts";

// Improvement 514 todo 8 (item A) and bug 571: owner-only cancel, one stop path for signals, the limit and cancel, a stop
// while waiting or before the start, and the input-change marker. They run as part of the heavy-slot guards (GUARDS in
// heavy-slot.guards.ts), so the heavy-slot mutation suite runs them against every mutant of the engine and its modules.

const ALIVE = () => true;
const START = "2026-12-22T09:00:00.000Z";
const info = (session: string | null, extra: Partial<SlotInfo> = {}): SlotInfo => ({ v: 1, kind: "test", command: "bun test", startedAt: START, session, ...extra });

function withDir(body: (dir: string) => void | Promise<void>): Promise<void> {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-heavy-cancel-")));
	return Promise.resolve().then(() => body(dir)).finally(() => rmSync(dir, { recursive: true, force: true }));
}

function hold(hs: Modules["hs"], dir: string, pid: number, record: SlotInfo): void {
	mkdirSync(dir, { recursive: true });
	ok(hs.claim(dir, "total-1", pid, record) || hs.claim(dir, "total-2", pid, record), `no total slot for ${pid}`);
	ok(hs.claim(dir, `${record.kind}-1`, pid, record) || hs.claim(dir, `${record.kind}-2`, pid, record), `no kind slot for ${pid}`);
}

function waiter(dir: string, pid: number, record: SlotInfo): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, `.wait-${pid}.json`), JSON.stringify(record));
}

function header(dir: string, name: string, id: string, root?: string): string {
	const path = join(dir, name);
	writeFileSync(path, `${JSON.stringify({ type: "session", id, ...(root ? { spawnedBy: { rootSessionId: root } } : {}) })}\n`);
	return path;
}

const cancels = (dir: string) => readdirSync(dir).filter((name) => name.startsWith(".cancel-")).sort();

/** A runner that reads its cancel file at the first poll: every cancel file present then is taken (removed). */
function runnerTakes(dir: string, seen: string[][]): () => Promise<void> {
	return async () => {
		const names = cancels(dir);
		seen.push(names);
		for (const name of names) rmSync(join(dir, name));
	};
}

async function git(root: string, ...args: string[]): Promise<void> {
	const child = Bun.spawn(["git", "-C", root, "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", ...args],
		{ stdout: "pipe", stderr: "pipe" });
	const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	if (code !== 0) throw new Error(`fixture_git_failed:${args[0]}:${code}:${stderr.trim()}`);
}

async function repository(dir: string): Promise<string> {
	const root = join(dir, "repo");
	mkdirSync(join(root, ".omo"), { recursive: true });
	writeFileSync(join(root, "tracked.txt"), "one\n");
	writeFileSync(join(root, ".omo", "note.md"), "a\n");
	await git(root, "init", "-q");
	await git(root, "add", "tracked.txt", ".omo/note.md");
	await git(root, "commit", "-q", "--no-verify", "-m", "fixture");
	return root;
}

function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** The first stdout line of `proc`, read without waiting for the process to end. */
async function firstLine(proc: Bun.Subprocess<"ignore", "pipe", "pipe">): Promise<string> {
	const reader = proc.stdout.getReader();
	let text = "";
	while (!text.includes("\n")) {
		const chunk = await reader.read();
		if (chunk.done) break;
		text += new TextDecoder().decode(chunk.value);
	}
	reader.releaseLock();
	return text.split("\n")[0] ?? "";
}

type Stop = (signal: "SIGINT" | "SIGTERM" | "SIGHUP" | "SIGALRM") => void;

/** A stop source a test drives: runHeavy hands it its stop function instead of listening for process signals. */
function stopSource(): { readonly signals: (stop: Stop) => () => void; readonly stop: Stop } {
	let bound: Stop | null = null;
	return {
		signals: (stop) => {
			bound = stop;
			return () => {};
		},
		stop: (signal) => {
			if (bound === null) throw new Error("stop source not bound");
			bound(signal);
		},
	};
}

export const CANCEL_GUARDS: readonly Guard<Modules>[] = [
	{ name: "514 A: parseArgs reads cancel [<pid>], --pid <pid> and run cancel, and refuses other forms", run: ({ hs }) => {
		deepStrictEqual(hs.parseArgs(["cancel"]), { cancel: null });
		deepStrictEqual(hs.parseArgs(["cancel", "12"]), { cancel: 12 });
		deepStrictEqual(hs.parseArgs(["cancel", "--pid", "12"]), { cancel: 12 });
		deepStrictEqual(hs.parseArgs(["run", "cancel", "12"]), { cancel: 12 });
		deepStrictEqual(hs.parseArgs(["run", "cancel"]), { cancel: null });
		for (const args of [["cancel", "x"], ["cancel", "0"], ["cancel", "1", "2"], ["cancel", "--pid"], ["run", "cancel", "--pid", "-3"]]) {
			ok("error" in hs.parseArgs(args, "en"), JSON.stringify(args));
		}
	} },
	{ name: "514 A: a cancel from another session exits 4 and writes no file", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		hold(hs, slots, 3101, info("a.jsonl"));
		waiter(slots, 3102, info("a.jsonl", { root: "r1" }));
		const env = { PI_SESSION_FILE: header(dir, "b.jsonl", "b", "r2") };
		for (const target of [3101, 3102, null]) {
			const status = await hs.cancelHeavy(slots, target, { env, lang: "en", alive: ALIVE, notice: () => {}, sleep: async () => { throw new Error("waited"); } });
			strictEqual(status, target === null ? 2 : 4, String(target));
		}
		deepStrictEqual(cancels(slots), []);
	}) },
	{ name: "514 A: the same session, the same root and the caller's own session id as root may cancel, and the removed file is the answer", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		hold(hs, slots, 3111, info("a.jsonl"));
		waiter(slots, 3112, info("child.jsonl", { root: "r1" }));
		waiter(slots, 3113, info("child2.jsonl", { root: "main-id" }));
		const cases: [number, string][] = [
			[3111, header(dir, "a.jsonl", "a")],
			[3112, header(dir, "sibling.jsonl", "s", "r1")],
			[3113, header(dir, "main.jsonl", "main-id")],
		];
		for (const [pid, session] of cases) {
			const seen: string[][] = [];
			const status = await hs.cancelHeavy(slots, pid, { env: { PI_SESSION_FILE: session }, lang: "en", alive: ALIVE, notice: () => {}, sleep: runnerTakes(slots, seen) });
			strictEqual(status, 0, String(pid));
			deepStrictEqual(seen, [[`.cancel-${pid}`]], String(pid));
		}
		deepStrictEqual(cancels(slots), []);
	}) },
	{ name: "514 A: without a session a pid is required; without a pid a session cancels all its own holding and waiting commands only", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		hold(hs, slots, 3201, info("a.jsonl"));
		waiter(slots, 3202, info("a.jsonl"));
		waiter(slots, 3203, info("other.jsonl"));
		strictEqual(await hs.cancelHeavy(slots, null, { env: {}, lang: "en", alive: ALIVE, notice: () => {}, sleep: async () => { throw new Error("waited"); } }), 2);
		deepStrictEqual(cancels(slots), []);
		const seen: string[][] = [];
		strictEqual(await hs.cancelHeavy(slots, null, { env: { PI_SESSION_FILE: header(dir, "a.jsonl", "a") }, lang: "en", alive: ALIVE, notice: () => {},
			sleep: runnerTakes(slots, seen) }), 0);
		deepStrictEqual(seen, [[".cancel-3201", ".cancel-3202"]]);
		const operator: string[][] = [];
		strictEqual(await hs.cancelHeavy(slots, 3203, { env: {}, lang: "en", alive: ALIVE, notice: () => {}, sleep: runnerTakes(slots, operator) }), 0);
		deepStrictEqual(operator, [[".cancel-3203"]]);
	}) },
	{ name: "514 A: a target that never reads its file is an old copy: the file is removed, the status is 1 and nothing is signalled", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		hold(hs, slots, 3301, info("a.jsonl"));
		let now = 0;
		const notices: string[] = [];
		const kill = process.kill;
		const sent: unknown[] = [];
		process.kill = ((pid: number, signal?: unknown) => { sent.push([pid, signal]); return true; }) as typeof process.kill;
		let status: number;
		try {
			status = await hs.cancelHeavy(slots, 3301, { env: { PI_SESSION_FILE: header(dir, "a.jsonl", "a") }, lang: "en", alive: ALIVE, notice: (line) => notices.push(line),
				now: () => now, waitMs: 1_000, pollMs: 100, sleep: async (ms) => { ok(existsSync(join(slots, ".cancel-3301"))); now += ms; } });
		} finally {
			process.kill = kill;
		}
		strictEqual(status, 1);
		strictEqual(now, 1_000, "the canceller gave up before or after its wait");
		deepStrictEqual(cancels(slots), []);
		deepStrictEqual(sent, []);
		strictEqual(notices.length, 1);
		ok(notices[0]!.includes("3301"), notices.join("\n"));
	}) },
	{ name: "514 A: a pid with no slot and no wait marker is refused without a file", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		hold(hs, slots, 3401, info("a.jsonl"));
		strictEqual(await hs.cancelHeavy(slots, 3499, { env: {}, lang: "en", alive: ALIVE, notice: () => {}, sleep: async () => { throw new Error("waited"); } }), 2);
		strictEqual(await hs.cancelHeavy(slots, 3401, { env: {}, lang: "en", alive: () => false, notice: () => {}, sleep: async () => { throw new Error("waited"); } }), 2);
		deepStrictEqual(cancels(slots), []);
	}) },
	{ name: "514 A: reap removes cancel files and order sidecars of dead pids and keeps those of live ones", run: ({ hs }) => withDir((dir) => {
		for (const name of [".cancel-41", ".cancel-42", ".wait-41.order.json", ".wait-42.order.json"]) writeFileSync(join(dir, name), "{}");
		hs.reap(dir, (pid) => pid === 42);
		deepStrictEqual(readdirSync(dir).sort(), [".cancel-42", ".wait-42.order.json"]);
	}) },
	{ name: "514 A: a runner takes only its own cancel file", run: ({ hs }) => withDir((dir) => {
		writeFileSync(join(dir, ".cancel-51"), "{}");
		strictEqual(hs.takeCancel(dir, 52), false);
		deepStrictEqual(readdirSync(dir), [".cancel-51"]);
		strictEqual(hs.takeCancel(dir, 51), true);
		deepStrictEqual(readdirSync(dir), []);
		strictEqual(hs.takeCancel(dir, 51), false);
	}) },
	{ name: "514 F2: a bare cancel of a sub-task stops only its own commands, never a sibling's", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		hold(hs, slots, 3501, info("s1.jsonl", { root: "R" }));
		waiter(slots, 3502, info("s2.jsonl", { root: "R" }));
		const seen: string[][] = [];
		const status = await hs.cancelHeavy(slots, null, { env: { PI_SESSION_FILE: header(dir, "s1.jsonl", "s1", "R") }, lang: "en", alive: ALIVE, notice: () => {},
			sleep: runnerTakes(slots, seen) });
		deepStrictEqual([status, seen], [0, [[".cancel-3501"]]]);
	}) },
	{ name: "514 F4: a bare cancel of a root session stops only its own session's commands; its sub-tasks' only by pid", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		hold(hs, slots, 3511, info("main.jsonl"));
		waiter(slots, 3512, info("c1.jsonl", { root: "R" }));
		waiter(slots, 3513, info("c2.jsonl", { root: "R" }));
		waiter(slots, 3514, info("c3.jsonl", { root: "R2" }));
		const seen: string[][] = [];
		const env = { PI_SESSION_FILE: header(dir, "main.jsonl", "R") };
		const status = await hs.cancelHeavy(slots, null, { env, lang: "en", alive: ALIVE, notice: () => {}, sleep: runnerTakes(slots, seen) });
		const byPid = await hs.cancelHeavy(slots, 3512, { env, lang: "en", alive: ALIVE, notice: () => {}, sleep: runnerTakes(slots, seen) });
		deepStrictEqual([status, byPid, seen], [0, 0, [[".cancel-3511"], [".cancel-3512"]]]);
	}) },
	{ name: "514 F2: a sub-task that names a sibling's pid may still cancel it (the owner check of an explicit pid is unchanged)", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		waiter(slots, 3522, info("s2.jsonl", { root: "R" }));
		const seen: string[][] = [];
		const status = await hs.cancelHeavy(slots, 3522, { env: { PI_SESSION_FILE: header(dir, "s1.jsonl", "s1", "R") }, lang: "en", alive: ALIVE, notice: () => {},
			sleep: runnerTakes(slots, seen) });
		deepStrictEqual([status, seen], [0, [[".cancel-3522"]]]);
	}) },
	{ name: "514 F2: a runner that ended before it read the cancel is reported as ended with status 0, also when its pid lives on", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "heavy-slots");
		hold(hs, slots, 3531, info("a.jsonl"));
		const notices: string[] = [];
		const status = await hs.cancelHeavy(slots, 3531, { env: { PI_SESSION_FILE: header(dir, "a.jsonl", "a") }, lang: "en", alive: ALIVE, notice: (line) => notices.push(line),
			sleep: async () => { for (const name of ["total-1", "test-1"]) rmSync(join(slots, name), { recursive: true }); } });
		deepStrictEqual([status, cancels(slots), notices], [0, [], ["Heavy slot command 3531 had already ended before it read the cancel."]]);
	}) },
	{ name: "514 F2: every cancel text reads right in Korean and in English", run: ({ hs }) => withDir(async (dir) => {
		const expected = {
			ko: ["헤비슬롯 취소: 세션 밖에서는 pid가 필요합니다: cancel <pid>", "헤비슬롯 취소: 취소할 명령이 없습니다.", "헤비슬롯 명령의 주인이 아닙니다.",
				"헤비슬롯 명령 3801이(가) 취소를 받았습니다. 명령 트리 전체를 멈춥니다.", "헤비슬롯 명령 3802이(가) 취소를 처리하지 않았습니다(옛 복사본).",
				"헤비슬롯 명령 3803은(는) 취소를 읽기 전에 이미 끝났습니다.", "HEAVY_CANCELLED: 주인이 헤비슬롯 명령을 취소해 명령 트리 전체를 멈춥니다."],
			en: ["Heavy slot cancel: outside a session a pid is needed: cancel <pid>", "Heavy slot cancel: there is no matching heavy command.", "You do not own this heavy slot command.",
				"Heavy slot command 3801 took the cancel and stops its whole command tree.", "Heavy slot command 3802 did not take the cancel (an older copy of the tool).",
				"Heavy slot command 3803 had already ended before it read the cancel.", "HEAVY_CANCELLED: the owner cancelled this heavy slot command; its whole command tree stops."],
		} as const;
		for (const lang of ["ko", "en"] as const) {
			const slots = join(dir, lang);
			const notices: string[] = [];
			const notice = (line: string) => { notices.push(line); };
			const own = { PI_SESSION_FILE: header(dir, "a.jsonl", "a") };
			hold(hs, slots, 3801, info("a.jsonl"));
			for (const pid of [3802, 3803]) waiter(slots, pid, info("a.jsonl"));
			const never = async () => { throw new Error("waited"); };
			await hs.cancelHeavy(slots, null, { env: {}, lang, alive: ALIVE, notice, sleep: never });
			await hs.cancelHeavy(slots, null, { env: { PI_SESSION_FILE: header(dir, "z.jsonl", "z") }, lang, alive: ALIVE, notice, sleep: never });
			await hs.cancelHeavy(slots, 3801, { env: { PI_SESSION_FILE: header(dir, "b.jsonl", "b") }, lang, alive: ALIVE, notice, sleep: never });
			await hs.cancelHeavy(slots, 3801, { env: own, lang, alive: ALIVE, notice, sleep: runnerTakes(slots, []) });
			await hs.cancelHeavy(slots, 3802, { env: own, lang, alive: ALIVE, notice, now: () => 0, waitMs: 0, sleep: never });
			await hs.cancelHeavy(slots, 3803, { env: own, lang, alive: ALIVE, notice, sleep: async () => { rmSync(join(slots, ".wait-3803.json")); } });
			const run = join(dir, `${lang}-run`);
			await hs.runHeavy("test", ["sh", "-c", "exec sleep 30"], { env: { PATH: process.env.PATH }, dir: run, pid: process.pid, lang, cancelPollMs: 20, graceMs: 100,
				notice: (line) => { if (line.startsWith("HEAVY_CANCELLED")) notices.push(line); }, gate: async () => { writeFileSync(join(run, `.cancel-${process.pid}`), "{}"); } });
			deepStrictEqual(notices, expected[lang]);
		}
	}) },
	{ name: "bug 571: a stop while waiting ends acquire and removes the wait marker and its sidecar", run: ({ hs }) => withDir(async (dir) => {
		ok(hs.tryAcquire(dir, "test", 3501, ALIVE));
		// Improvement 514 E: a mutation run waits for a full total (here 1), never for an empty Mac, and takes no exclusive-wait.
		writeFileSync(join(dir, ".capacity.json"), JSON.stringify({ v: 1, rules: 1, total: 1, ceiling: 8, reason: "normal", at: new Date(0).toISOString(), pid: 1 }));
		const stop = Promise.withResolvers<"SIGTERM">();
		let sleeps = 0;
		const waited = hs.acquire(dir, "mutation", {
			pid: 3502, alive: ALIVE, now: () => 0, notice: () => {}, stop: stop.promise,
			sleep: async () => {
				sleeps++;
				if (sleeps > 1) throw new Error("bug 571: the stopped waiter kept waiting");
				ok(existsSync(join(dir, ".wait-3502.json")) && !existsSync(join(dir, "exclusive-wait")));
				writeFileSync(join(dir, ".wait-3502.order.json"), "{}");
				stop.resolve("SIGTERM");
				await new Promise<void>(() => {});
			},
		}, info("a.jsonl", { kind: "mutation" }));
		await rejects(waited, (error: unknown) => error instanceof hs.HeavyStopped && error.signal === "SIGTERM");
		deepStrictEqual(readdirSync(dir).sort(), [".capacity.json", "test-1", "total-1"]);
	}) },
	{ name: "bug 571: runHeavy stopped while it waits returns 128 + the signal, runs nothing and leaves no marker or end record", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const ran = join(dir, "ran");
		hold(hs, slots, 3601, info("x.jsonl"));
		hold(hs, slots, 3602, info("y.jsonl"));
		const source = stopSource();
		const status = await hs.runHeavy("test", ["touch", ran], {
			env: { PATH: process.env.PATH }, dir: slots, pid: 3603, alive: ALIVE, now: () => 0, notice: () => {}, signals: source.signals,
			sleep: async () => { source.stop("SIGHUP"); await new Promise<void>(() => {}); },
		});
		strictEqual(status, 129);
		strictEqual(existsSync(ran), false);
		deepStrictEqual(readdirSync(slots).sort(), ["test-1", "test-2", "total-1", "total-2"]);
	}) },
	{ name: "bug 571: a stop between the claim and the start releases the slot, runs nothing and writes no end record", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const ran = join(dir, "ran");
		const source = stopSource();
		const status = await hs.runHeavy("test", ["touch", ran], {
			env: { PATH: process.env.PATH }, dir: slots, pid: 3701, alive: ALIVE, notice: () => {}, signals: source.signals,
			gate: async () => {
				deepStrictEqual(readdirSync(slots).sort(), ["test-1", "total-1"]);
				source.stop("SIGINT");
			},
		});
		strictEqual(status, 130);
		strictEqual(existsSync(ran), false);
		deepStrictEqual(readdirSync(slots), []);
	}) },
	{ name: "514 A: a cancel file read while the command runs stops it as SIGTERM does and prints HEAVY_CANCELLED", run: ({ hs }) => withDir(async (dir) => {
		const slots = join(dir, "slots");
		const notices: string[] = [];
		const status = await hs.runHeavy("test", ["sh", "-c", "exec sleep 30"], {
			env: { PATH: process.env.PATH, LANG: "en_US.UTF-8" }, dir: slots, pid: process.pid, notice: (line) => notices.push(line), cancelPollMs: 20,
			gate: async () => { writeFileSync(join(slots, `.cancel-${process.pid}`), "{}"); },
		});
		strictEqual(status, 143);
		ok(notices.some((line) => line.startsWith("HEAVY_CANCELLED")), notices.join("\n"));
		deepStrictEqual(readdirSync(slots).filter((name) => !name.startsWith(".end-")), [], "a slot or the cancel file stayed");
		const ended = readHeavySlots(slots, () => false).ended;
		deepStrictEqual(ended.map(({ exitCode, signal, timedOut }) => ({ exitCode, signal, timedOut })), [{ exitCode: null, signal: "SIGTERM", timedOut: false }]);
	}) },
	{ name: "514 A: stopGroup also stops a descendant that moved to its own process group", run: ({ hs }) => withDir(async (dir) => {
		const child = Bun.spawn(["sh", "-c", `perl -e '$| = 1; setpgrp(0, 0); print "$$\\n"; exec "sleep", 30' & wait`], { cwd: dir, stdin: "ignore", stdout: "pipe", stderr: "pipe", detached: true });
		const moved = Number(await firstLine(child));
		try {
			ok(moved > 0 && isAlive(moved));
			await hs.stopGroup(child.pid, 2_000);
			await child.exited;
			strictEqual(isAlive(moved), false, "the descendant in its own group outlived the stop");
		} finally {
			child.kill("SIGKILL");
			if (moved > 0 && isAlive(moved)) process.kill(moved, "SIGKILL");
		}
	}) },
	{ name: "514 A: the input state changes with HEAD, tracked edits and new untracked files, not with .omo edits or identical rewrites", run: ({ hs }) => withDir(async (dir) => {
		strictEqual(await hs.inputState(dir), null, "a folder outside git has no input state");
		const root = await repository(dir);
		const base = await hs.inputState(root);
		ok(base !== null);
		writeFileSync(join(root, "tracked.txt"), "one\n");
		writeFileSync(join(root, ".omo", "note.md"), "changed\n");
		writeFileSync(join(root, ".omo", "new.json"), "{}");
		strictEqual(await hs.inputState(root), base, "an identical rewrite or a .omo change counted");
		mkdirSync(join(root, "sub"));
		strictEqual(await hs.inputState(join(root, "sub")), base, "a sub folder of the work tree reads the same state");
		writeFileSync(join(root, "new.txt"), "x");
		const untracked = await hs.inputState(root);
		ok(untracked !== base, "a new untracked file did not count");
		rmSync(join(root, "new.txt"));
		writeFileSync(join(root, "tracked.txt"), "two\n");
		const edited = await hs.inputState(root);
		ok(edited !== base, "a tracked edit did not count");
		await git(root, "commit", "-q", "--no-verify", "-am", "move");
		const moved = await hs.inputState(root);
		ok(moved !== base && moved !== edited, "a HEAD move did not count");
	}) },
	{ name: "514 A: the input watcher writes input-changed.json once at the first change and a failing check is skipped", run: ({ hs }) => withDir(async (dir) => {
		const root = await repository(dir);
		const marker = join(dir, "input-changed.json");
		let now = Date.parse(START);
		const watcher = hs.watchInput(root, marker, { intervalMs: 3_600_000, now: () => now });
		try {
			await watcher.ready;
			await watcher.check();
			strictEqual(existsSync(marker), false, "no change wrote the marker");
			writeFileSync(join(root, "tracked.txt"), "two\n");
			await watcher.check();
			deepStrictEqual(JSON.parse(readFileSync(marker, "utf8")), { at: START });
			now += 60_000;
			writeFileSync(join(root, "more.txt"), "x");
			await watcher.check();
			deepStrictEqual(JSON.parse(readFileSync(marker, "utf8")), { at: START }, "the marker was written again");
		} finally {
			watcher.stop();
		}
		const gone = join(dir, "gone");
		mkdirSync(gone);
		const other = hs.watchInput(gone, join(dir, "other.json"), { intervalMs: 3_600_000, now: () => now });
		try {
			await other.ready;
			rmSync(gone, { recursive: true });
			await other.check();
			strictEqual(existsSync(join(dir, "other.json")), false);
		} finally {
			other.stop();
		}
	}) },
	{ name: "514 A: runHeavy marks its kind slot when the input of its folder changes and keeps the command running", run: ({ hs }) => withDir(async (dir) => {
		const root = await repository(dir);
		const slots = join(dir, "slots");
		const out = join(dir, "out");
		const status = await hs.runHeavy("test", ["sh", "-c",
			`echo x >> "${join(root, "tracked.txt")}"; while [ ! -f "${join(slots, "test-1", "input-changed.json")}" ]; do sleep 0.02; done; cat "${join(slots, "test-1", "input-changed.json")}" > "${out}"; exit 3`], {
			env: { PATH: process.env.PATH }, dir: slots, cwd: root, inputCheckMs: 20, limitMs: 20_000, notice: () => {},
		});
		strictEqual(status, 3);
		ok(typeof JSON.parse(readFileSync(out, "utf8")).at === "string");
		deepStrictEqual(readdirSync(slots).filter((name) => !name.startsWith(".end-") && name !== ".durations.jsonl"), []);
	}) },
	{ name: "514 A: stopGroup does not signal a collected pid that a stranger took over before the kill", run: async ({ hs }) => {
		const stop = fakeStop((sent) => sent.length === 0 ? TREE : `${SELF_ROW}\n900002 77 900002 ${LATER}`);
		await hs.stopGroup(900_001, 1_000, stop.deps);
		deepStrictEqual(stop.sent, [[-900_001, "SIGTERM"], [900_001, "SIGTERM"], [900_002, "SIGTERM"]]);
	} },
	{ name: "514 A: processes that keep their pid and start time through the grace get the kill", run: async ({ hs }) => {
		const stop = fakeStop((sent) => sent.some(([, signal]) => signal === "SIGKILL") ? SELF_ROW : TREE);
		await hs.stopGroup(900_001, 1_000, stop.deps);
		const own = [-900_001, 900_001, 900_002];
		deepStrictEqual(stop.sent, [...own.map((pid) => [pid, "SIGTERM"]), ...own.map((pid) => [pid, "SIGKILL"])]);
	} },
	{ name: "514 A: a group whose leader has exited is still signalled while its members live, a leader with another start time is not", run: async ({ hs }) => {
		const orphans = fakeStop((sent) => sent.length === 0 ? `${SELF_ROW}\n900003 1 900001 ${START_TIME}` : SELF_ROW);
		await hs.stopGroup(900_001, 1_000, orphans.deps);
		deepStrictEqual(orphans.sent, [[-900_001, "SIGTERM"]]);
		const stranger = fakeStop(() => `${SELF_ROW}\n900001 77 900001 ${LATER}`);
		await hs.stopGroup(900_001, 1_000, stranger.deps);
		deepStrictEqual(stranger.sent, []);
	} },
	{ name: "514 A: a signal this user may not send is an error, not a stopped group", run: async ({ hs }) => {
		const stop = fakeStop(() => TREE, () => { throw Object.assign(new Error("signal denied"), { code: "EPERM" }); });
		await rejects(hs.stopGroup(900_001, 1_000, stop.deps), /signal denied/);
	} },
	{ name: "514 A: a descendant in a group of its own that outlives the grace gets the kill after its old group has ended", run: async ({ hs }) => {
		const stop = fakeStop((sent) => sent.some(([, signal]) => signal === "SIGKILL") ? SELF_ROW
			: sent.length === 0 ? TREE : `${SELF_ROW}\n900002 1 900002 ${START_TIME}`);
		await hs.stopGroup(900_001, 1_000, stop.deps);
		deepStrictEqual(stop.sent, [[-900_001, "SIGTERM"], [900_001, "SIGTERM"], [900_002, "SIGTERM"], [900_002, "SIGKILL"]]);
	} },
	{ name: "514 A: the kill comes at the first look after the grace has passed", run: async ({ hs }) => {
		let killedAt = -1;
		const stop = fakeStop((sent) => sent.some(([, signal]) => signal === "SIGKILL") ? SELF_ROW : TREE, (_pid, signal) => {
			if (signal === "SIGKILL" && killedAt < 0) killedAt = stop.deps.now();
		});
		let step = 0;
		await hs.stopGroup(900_001, 1_000, { ...stop.deps, sleep: (ms) => { step = ms; return stop.deps.sleep(ms); } });
		ok(killedAt >= 1_000 && killedAt - step < 1_000, `killed at ${killedAt} with looks ${step} ms apart`);
	} },
	{ name: "514 A: a group whose leader ended but whose uncollected members outlive the grace gets the kill", run: async ({ hs }) => {
		const leader = `${SELF_ROW}\n900001 ${SELF} 900001 ${START_TIME}`;
		const stop = fakeStop((sent) => sent.length === 0 ? leader
			: sent.some(([, signal]) => signal === "SIGKILL") ? SELF_ROW : `${SELF_ROW}\n900003 1 900001 ${START_TIME}`);
		await hs.stopGroup(900_001, 1_000, stop.deps);
		ok(stop.sent.some(([pid, signal]) => pid === -900_001 && signal === "SIGKILL"), JSON.stringify(stop.sent));
	} },
	{ name: "514 A: the kill waits the whole grace also when only the group or only a collected descendant is left", run: async ({ hs }) => {
		const leader = `${SELF_ROW}\n900001 ${SELF} 900001 ${START_TIME}`;
		const left = {
			group: [leader, `${SELF_ROW}\n900003 1 900001 ${START_TIME}`],
			descendant: [TREE, `${SELF_ROW}\n900002 1 900002 ${START_TIME}`],
		} as const;
		for (const [what, [before, after]] of Object.entries(left)) {
			let killedAt = -1;
			const stop = fakeStop((sent) => sent.length === 0 ? before : sent.some(([, signal]) => signal === "SIGKILL") ? SELF_ROW : after, (_pid, signal) => {
				if (signal === "SIGKILL" && killedAt < 0) killedAt = stop.deps.now();
			});
			let step = 0;
			await hs.stopGroup(900_001, 1_000, { ...stop.deps, sleep: (ms) => { step = ms; return stop.deps.sleep(ms); } });
			ok(killedAt >= 1_000 && killedAt - step < 1_000, `${what}: killed at ${killedAt} with looks ${step} ms apart`);
		}
	} },
	{ name: "514 A: a cancel file that its runner takes away while the canceller looks is no error", run: ({ hs }) => withDir(async (dir) => {
		const pid = 900_123;
		const file = join(dir, `.cancel-${pid}`);
		writeFileSync(join(dir, `.wait-${pid}.json`), JSON.stringify({ v: 1, kind: "test", command: "bun test", startedAt: START, session: null }));
		// The liveness check runs between the canceller's look at the file and its removal; here the runner takes the file there.
		const takenThen = (present: boolean) => (checked: number) => {
			if (checked !== pid || !existsSync(file)) return true;
			rmSync(file);
			return present;
		};
		const told: string[] = [];
		const base = { env: {}, lang: "en" as const, now: () => Date.parse(START), sleep: async () => {}, notice: (line: string) => { told.push(line); } };
		strictEqual(await hs.cancelHeavy(dir, pid, { ...base, alive: takenThen(false) }), 0, "the command ended as its runner took the file");
		strictEqual(await hs.cancelHeavy(dir, pid, { ...base, alive: takenThen(true), waitMs: 0 }), 0, "the runner took the file at the deadline");
		ok(told.at(-1)?.includes("took the cancel"), told.join("\n"));
		strictEqual(existsSync(file), false);
	}) },
];

const SELF = 4_242;
const START_TIME = "Tue Dec 22 19:00:00 2026";
const LATER = "Tue Dec 22 19:00:09 2026";
const SELF_ROW = `${SELF} 1 ${SELF} ${START_TIME}`;
/** `ps -o pid=,ppid=,pgid=,lstart=`: the command 900001 (its own group) and a descendant that moved to a group of its own. */
const TREE = `${SELF_ROW}\n900001 ${SELF} 900001 ${START_TIME}\n900002 900001 900002 ${START_TIME}`;

/** A process table that follows the signals sent so far, a clock that sleep moves, and the signals sent. */
function fakeStop(table: (sent: readonly [number, NodeJS.Signals][]) => string, kill: (pid: number, signal: NodeJS.Signals) => void = () => {}) {
	const sent: [number, NodeJS.Signals][] = [];
	let t = 0;
	return {
		sent,
		deps: {
			ps: async () => table(sent),
			kill: (pid: number, signal: NodeJS.Signals) => {
				kill(pid, signal);
				sent.push([pid, signal]);
			},
			self: SELF, now: () => t, sleep: async (ms: number) => { t += ms; },
		},
	};
}
