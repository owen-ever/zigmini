import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as RotateModule from "../../src/cli/rotate-main.ts";
import type { ForceOutcome, ForceState, RotateDeps, RotateOutcome } from "../../src/cli/rotate-main.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 162 (zigmini rotate-main). The runner gets fake deps: a fake clock that only
// moves when the runner sleeps, scripted health bodies and scripted rotation outcomes. No real wait, no real gateway.

export interface Modules { readonly rm: typeof RotateModule }

const FILE = "src/cli/rotate-main.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export const DEFAULT_WAIT_S", "export const MAX_WAIT_S", "export const POLL_MS", "export const ROTATED_WAIT_MS", "export const PROCESSES_GONE_MS"]
		.map((anchor) => ({ file: FILE, anchor, lines: 1 })),
	...["export function parseRotateArgs(", "export function runnerArgs(", "export function readHealth(", "export function gate(",
		"export function rotationProblems(", "async function waitIdle(", "function stopped(", "async function rotateWhenIdle(",
		"function finishRotated(", "function forceStateLine(", "async function forceRotation(", "async function waitProcessesGone(", "async function recover(", "export async function runRotate("]
		.map((anchor) => ({ file: FILE, anchor })),
];

export const load = async (src: string, _root: string): Promise<Modules> => ({ rm: await import(join(src, "cli/rotate-main.ts")) }) as Modules;

type Blocker = { kind: string; state?: string; id?: string };

export function health(blockers: Blocker[] | null, extra: Record<string, unknown> = {}): unknown {
	return {
		ok: true, omo: "ready", maintenanceHeld: false, runtime: { active: "a" },
		rotation: blockers === null ? {} : { main: { blocked: blockers.length > 0, blockedSince: null, blockers } },
		...extra,
	};
}

export const FROM = "/s/zgw-main-20261020T000000Z-aaaa.jsonl";
export const TO = "/s/zgw-main-20261020T010000Z-bbbb.jsonl";
export const ROTATED: RotateOutcome = { kind: "rotated", before: FROM, from: FROM, to: TO };
const TURN = { kind: "main_turn", state: "running" };

export interface Script {
	readonly health?: readonly unknown[];
	readonly rotate?: readonly RotateOutcome[];
	readonly stop?: number;
	readonly start?: readonly number[];
	readonly processes?: readonly (readonly string[])[];
	readonly parked?: readonly (readonly string[])[];
	readonly exists?: (path: string) => boolean;
	/** The forced request: the session.force frames it reports, then its result; advances the fake clock by nothing. */
	readonly force?: { readonly states?: readonly ForceState[]; readonly outcome?: ForceOutcome };
}

export interface Fake {
	readonly deps: RotateDeps;
	readonly calls: string[];
	readonly logs: string[];
	readonly out: string[];
	readonly sleeps: number[];
	readonly rotateTimeouts: number[];
	readonly forceTimeouts: number[];
	now(): number;
}

/** Each scripted list is used in order and its last entry repeats. */
export function fake(script: Script = {}): Fake {
	let time = 0;
	const calls: string[] = [];
	const logs: string[] = [];
	const out: string[] = [];
	const sleeps: number[] = [];
	const rotateTimeouts: number[] = [];
	const forceTimeouts: number[] = [];
	const counters = new Map<string, number>();
	const next = <T>(name: string, list: readonly T[] | undefined, fallback: T): T => {
		const i = counters.get(name) ?? 0;
		counters.set(name, i + 1);
		return list === undefined || list.length === 0 ? fallback : list[Math.min(i, list.length - 1)]!;
	};
	const deps: RotateDeps = {
		health: async () => { calls.push("health"); return next("health", script.health, health([])); },
		rotate: async (timeoutMs) => { calls.push("rotate"); rotateTimeouts.push(timeoutMs); return next("rotate", script.rotate, ROTATED); },
		forceRotate: async (timeoutMs, onState) => {
			calls.push("force");
			forceTimeouts.push(timeoutMs);
			for (const state of script.force?.states ?? []) onState(state);
			return script.force?.outcome ?? { kind: "rotated", before: FROM, from: FROM, to: TO };
		},
		exists: script.exists ?? ((path) => path === FROM),
		now: () => time,
		sleep: async (ms) => {
			// Bug 990: a wait that misses its deadline would fill these lists without end.
			ok(sleeps.length < 1_000, "the wait went on without end");
			sleeps.push(ms);
			time += ms;
		},
		log: (step, result) => { logs.push(`${step}: ${result}`); },
		out: (text) => { out.push(text); },
		stop: async () => { calls.push("stop"); return script.stop ?? 0; },
		start: async () => { calls.push("start"); return next("start", script.start, 0); },
		processes: () => { calls.push("processes"); return next("processes", script.processes, []); },
		parkedMain: () => { calls.push("parked"); return next("parked", script.parked, []); },
	};
	return { deps, calls, logs, out, sleeps, rotateTimeouts, forceTimeouts, now: () => time };
}

const BASIC = { restart: false, force: false, waitMs: 60_000, foreground: true };
const RESTART = { restart: true, force: false, waitMs: 60_000, foreground: true };
const FORCE = { restart: false, force: true, waitMs: 60_000, foreground: true };
const only = (calls: readonly string[], ...names: string[]) => calls.filter((call) => names.includes(call));

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "args-parse-and-runner-roundtrip", run: ({ rm }) => {
		deepStrictEqual(rm.parseRotateArgs([]), { restart: false, force: false, waitMs: 900_000, foreground: false });
		deepStrictEqual(rm.parseRotateArgs(["--restart", "--wait", "30", "--foreground"]), { restart: true, force: false, waitMs: 30_000, foreground: true });
		deepStrictEqual(rm.parseRotateArgs(["--wait", "1"]), { restart: false, force: false, waitMs: 1_000, foreground: false });
		deepStrictEqual(rm.parseRotateArgs(["--wait", "86400"]), { restart: false, force: false, waitMs: 86_400_000, foreground: false });
		deepStrictEqual(rm.parseRotateArgs(["--force", "--wait", "5"]), { restart: false, force: true, waitMs: 5_000, foreground: false });
		for (const both of [["--force", "--restart"], ["--restart", "--force"]]) strictEqual(rm.parseRotateArgs(both), "--force와 --restart는 함께 쓸 수 없습니다");
		strictEqual(rm.parseRotateArgs(["--force", "--force"]), "잘못된 인자: --force");
		strictEqual(rm.parseRotateArgs(["--wait"]), "잘못된 인자: --wait");
		strictEqual(rm.parseRotateArgs(["--wait", "0"]), "--wait 값은 1~86400 사이의 초입니다: 0");
		for (const bad of [["--wait", "0"], ["--wait", "86401"], ["--wait", "1.5"], ["--wait"], ["--restart", "--restart"], ["--nope"]]) {
			strictEqual(typeof rm.parseRotateArgs(bad), "string", bad.join(" "));
		}
		deepStrictEqual(rm.runnerArgs({ restart: true, force: false, waitMs: 30_000, foreground: false }), ["_rotate-main-run", "--restart", "--wait", "30"]);
		deepStrictEqual(rm.runnerArgs({ restart: false, force: true, waitMs: 30_000, foreground: false }), ["_rotate-main-run", "--force", "--wait", "30"]);
		deepStrictEqual(rm.parseRotateArgs([...rm.runnerArgs({ restart: false, force: false, waitMs: 45_000, foreground: false }).slice(1), "--foreground"]),
			{ restart: false, force: false, waitMs: 45_000, foreground: true });
	} },
	{ name: "gate-waits-only-for-main-turn-update-and-engine", run: ({ rm }) => {
		const kind = (body: unknown) => rm.gate(rm.readHealth(body)).kind;
		strictEqual(rm.gate(null).kind, "wait");
		strictEqual(kind(health([], { omo: "connecting" })), "wait");
		strictEqual(kind(health([], { ok: false })), "wait");
		strictEqual(kind(health([], { maintenanceHeld: true })), "wait");
		strictEqual(kind(health([TURN])), "wait");
		strictEqual(kind(health([TURN, { kind: "main_turn", state: "waking" }])), "wait");
		strictEqual(kind(health([])), "ready");
		strictEqual(kind(health(null)), "blocked");
		strictEqual(kind(health([{ kind: "session_close_unknown" }])), "blocked");
		const mixed = rm.gate(rm.readHealth(health([TURN, { kind: "question", id: "q1" }])));
		strictEqual(mixed.kind, "blocked");
		ok(mixed.kind === "blocked" && mixed.why.includes("main_turn:running") && mixed.why.includes("question:q1"), JSON.stringify(mixed));
		strictEqual(rm.readHealth("x"), null);
		strictEqual(rm.readHealth(null), null);
		deepStrictEqual(rm.readHealth(health([TURN, { nope: 1 } as unknown as Blocker]))?.blockers, [TURN]);
		strictEqual(rm.readHealth(health([]))?.active, "a");
		strictEqual(rm.readHealth({ ok: true, omo: "ready" })?.active, null);
	} },
	{ name: "rotation-problems-check-every-field", run: ({ rm }) => {
		const exists = (path: string) => path === FROM;
		deepStrictEqual(rm.rotationProblems({ before: FROM, from: FROM, to: TO }, exists), []);
		deepStrictEqual(rm.rotationProblems({ before: null, from: FROM, to: TO }, exists), []);
		strictEqual(rm.rotationProblems({ before: "/s/zgw-main-other.jsonl", from: FROM, to: TO }, exists).length, 1);
		strictEqual(rm.rotationProblems({ before: FROM, from: FROM, to: FROM }, exists).length, 1);
		strictEqual(rm.rotationProblems({ before: FROM, from: FROM, to: "/t/zgw-main-x.jsonl" }, exists).length, 1);
		strictEqual(rm.rotationProblems({ before: FROM, from: FROM, to: "/s/zgw-work-x.jsonl" }, exists).length, 1);
		strictEqual(rm.rotationProblems({ before: FROM, from: FROM, to: TO }, () => false).length, 1);
	} },
	{ name: "basic-rotates-at-once-when-free", run: async ({ rm }) => {
		const f = fake();
		strictEqual(await rm.runRotate(BASIC, f.deps), rm.EXIT_OK);
		strictEqual(f.logs[0], "start: mode=rotate wait=60s");
		deepStrictEqual(only(f.calls, "rotate", "stop", "start"), ["rotate"]);
		deepStrictEqual(f.rotateTimeouts, [rm.ROTATED_WAIT_MS]);
		deepStrictEqual(f.sleeps, []);
		ok(f.logs.at(-1)!.startsWith("result: ROTATED") && f.logs.at(-1)!.includes(TO), f.logs.join("\n"));
	} },
	{ name: "basic-waits-for-main-turn-then-rotates", run: async ({ rm }) => {
		const f = fake({ health: [health([TURN]), health([TURN]), health([TURN]), health([])] });
		strictEqual(await rm.runRotate(BASIC, f.deps), rm.EXIT_OK);
		deepStrictEqual(f.sleeps, [rm.POLL_MS, rm.POLL_MS, rm.POLL_MS]);
		deepStrictEqual(f.logs.filter((line) => line.startsWith("wait:")), ["wait: main 차례 진행 중: main_turn:running"]);
		deepStrictEqual(f.calls, ["health", "health", "health", "health", "rotate"]);
	} },
	{ name: "basic-wait-has-an-upper-limit", run: async ({ rm }) => {
		const f = fake({ health: [health([TURN])] });
		strictEqual(await rm.runRotate({ ...BASIC, waitMs: 10_000 }, f.deps), rm.EXIT_TIMEOUT);
		deepStrictEqual(only(f.calls, "rotate"), []);
		strictEqual(f.now(), 10_000);
		ok(f.out.join("").startsWith("TIMEOUT 10초 안에 main 차례가 끝나지 않아"), f.out.join(""));
	} },
	{ name: "basic-other-blocker-is-printed-and-ends", run: async ({ rm }) => {
		const f = fake({ health: [health([TURN, { kind: "session_close_unknown" }])] });
		strictEqual(await rm.runRotate(BASIC, f.deps), rm.EXIT_BLOCKED);
		deepStrictEqual(only(f.calls, "rotate"), []);
		deepStrictEqual(f.sleeps, []);
		ok(f.out.join("").startsWith("BLOCKED") && f.out.join("").includes("session_close_unknown"), f.out.join(""));
	} },
	{ name: "held-rotation-waits-again-and-other-outcomes-fail", run: async ({ rm }) => {
		const held = fake({ rotate: [{ kind: "held", message: "busy" }, ROTATED] });
		strictEqual(await rm.runRotate(BASIC, held.deps), rm.EXIT_OK);
		deepStrictEqual(only(held.calls, "rotate"), ["rotate", "rotate"]);
		deepStrictEqual(held.sleeps, [rm.POLL_MS]);
		const heldLong = fake({ rotate: [{ kind: "held", message: "busy" }] });
		strictEqual(await rm.runRotate({ ...BASIC, waitMs: 10_000 }, heldLong.deps), rm.EXIT_TIMEOUT);
		strictEqual(heldLong.now(), 10_000);
		deepStrictEqual(only(heldLong.calls, "rotate"), ["rotate", "rotate", "rotate"]);
		strictEqual(heldLong.out.join(""), "TIMEOUT 교체 요청이 계속 거절되었습니다: busy\n");
		const error = fake({ rotate: [{ kind: "error", message: "Error: session_retirement_unconfirmed" }] });
		strictEqual(await rm.runRotate(BASIC, error.deps), rm.EXIT_FAILED);
		ok(error.out.join("").includes("session_retirement_unconfirmed"), error.out.join(""));
		deepStrictEqual(only(error.calls, "rotate"), ["rotate"]);
		const silent = fake({ rotate: [{ kind: "timeout" }] });
		strictEqual(await rm.runRotate(BASIC, silent.deps), rm.EXIT_FAILED);
		ok(silent.out.join("").includes("120초 안에 session.rotated"), silent.out.join(""));
		const wrong = fake({ exists: () => false });
		strictEqual(await rm.runRotate(BASIC, wrong.deps), rm.EXIT_FAILED);
		ok(wrong.out.join("").startsWith("FAILED"), wrong.out.join(""));
	} },
	{ name: "restart-runs-every-step-in-order", run: async ({ rm }) => {
		const f = fake();
		strictEqual(await rm.runRotate(RESTART, f.deps), rm.EXIT_OK);
		strictEqual(f.logs[0], "start: mode=restart wait=60s");
		ok(f.logs.includes("precheck: active=a parked-main=0") && f.logs.includes("precheck: 멈춘 뒤 parked-main=0"), f.logs.join("\n"));
		deepStrictEqual(only(f.calls, "parked", "stop", "processes", "start", "rotate"), ["parked", "stop", "processes", "parked", "start", "rotate"]);
	} },
	{ name: "restart-checks-before-stop-leave-the-gateway-alone", run: async ({ rm }) => {
		const busy = fake({ health: [health([{ kind: "dialog", id: "d1" }])] });
		strictEqual(await rm.runRotate(RESTART, busy.deps), rm.EXIT_BLOCKED);
		deepStrictEqual(only(busy.calls, "stop", "start", "rotate"), []);
		const parked = fake({ parked: [["/s/zgw-main-old.jsonl"]] });
		strictEqual(await rm.runRotate(RESTART, parked.deps), rm.EXIT_BLOCKED);
		deepStrictEqual(only(parked.calls, "stop", "start", "rotate"), []);
		const slow = fake({ health: [health([TURN])] });
		strictEqual(await rm.runRotate({ ...RESTART, waitMs: 6_000 }, slow.deps), rm.EXIT_TIMEOUT);
		deepStrictEqual(only(slow.calls, "stop", "start", "rotate"), []);
	} },
	{ name: "restart-failed-stop-or-lingering-process-starts-again-without-rotating", run: async ({ rm }) => {
		const stop = fake({ stop: 1 });
		strictEqual(await rm.runRotate(RESTART, stop.deps), rm.EXIT_FAILED);
		deepStrictEqual(only(stop.calls, "stop", "start", "rotate"), ["stop", "start"]);
		const linger = fake({ processes: [["123 bun bridge.ts"]] });
		strictEqual(await rm.runRotate(RESTART, linger.deps), rm.EXIT_FAILED);
		deepStrictEqual(only(linger.calls, "start", "rotate"), ["start"]);
		ok(linger.now() >= rm.PROCESSES_GONE_MS && linger.now() < rm.PROCESSES_GONE_MS + 1_000, String(linger.now()));
		ok(linger.out.join("").includes("60초 뒤에도 남은 프로세스: 123 bun bridge.ts"), linger.out.join(""));
		const gone = fake({ processes: [["1 a"], ["1 a"], []] });
		strictEqual(await rm.runRotate(RESTART, gone.deps), rm.EXIT_OK);
		deepStrictEqual(gone.sleeps, [1_000, 1_000]);
	} },
	{ name: "restart-parked-main-after-stop-stays-stopped", run: async ({ rm }) => {
		const f = fake({ parked: [[], ["/s/zgw-main-old.jsonl"]] });
		strictEqual(await rm.runRotate(RESTART, f.deps), rm.EXIT_BLOCKED);
		deepStrictEqual(only(f.calls, "stop", "start", "rotate"), ["stop"]);
		ok(f.out.join("").includes("/s/zgw-main-old.jsonl"), f.out.join(""));
	} },
	{ name: "restart-failed-start-retries-once-and-never-rotates", run: async ({ rm }) => {
		const again = fake({ start: [1, 0] });
		strictEqual(await rm.runRotate(RESTART, again.deps), rm.EXIT_FAILED);
		deepStrictEqual(only(again.calls, "start", "rotate"), ["start", "start"]);
		ok(again.out.join("").includes("성공"), again.out.join(""));
		const down = fake({ start: [1] });
		strictEqual(await rm.runRotate(RESTART, down.deps), rm.EXIT_FAILED);
		deepStrictEqual(only(down.calls, "start", "rotate"), ["start", "start", "start"]);
		ok(down.out.join("").includes("zigmini start"), down.out.join(""));
	} },
	{ name: "restart-waits-for-main-after-start", run: async ({ rm }) => {
		const f = fake({ health: [health([]), health([]), health([TURN]), health([])] });
		strictEqual(await rm.runRotate({ ...RESTART, waitMs: 5_000 }, f.deps), rm.EXIT_OK);
		deepStrictEqual(f.sleeps, [rm.POLL_MS]);
		deepStrictEqual(only(f.calls, "start", "rotate"), ["start", "rotate"]);
	} },
	{ name: "force-logs-each-state-change-then-checks-the-rotation", run: async ({ rm }) => {
		const waiting: ForceState = { state: "waiting", waitUntil: "2026-12-17T00:05:00.000Z", waiting: ["approval", "background"] };
		const f = fake({ force: { states: [{ state: "scheduled" }, waiting, waiting, { state: "done" }] } });
		strictEqual(await rm.runRotate(FORCE, f.deps), rm.EXIT_OK);
		strictEqual(f.logs[0], "start: mode=force wait=60s");
		deepStrictEqual(f.logs.filter((line) => line.startsWith("force:")),
			["force: scheduled", "force: waiting waitUntil=2026-12-17T00:05:00.000Z waiting=approval,background", "force: done"]);
		deepStrictEqual(f.calls, ["health", "force"]);
		deepStrictEqual(f.forceTimeouts, [60_000]);
		ok(f.out.join("").startsWith("ROTATED") && f.out.join("").includes(TO), f.out.join(""));
		const wrong = fake({ exists: () => false });
		strictEqual(await rm.runRotate(FORCE, wrong.deps), rm.EXIT_FAILED);
		ok(wrong.out.join("").startsWith("FAILED 교체 이벤트 확인 실패"), wrong.out.join(""));
	} },
	{ name: "force-does-not-stop-on-blockers", run: async ({ rm }) => {
		for (const blocker of [TURN, { kind: "dialog", id: "d1" }, { kind: "question", id: "q1" }]) {
			const f = fake({ health: [health([blocker])] });
			strictEqual(await rm.runRotate(FORCE, f.deps), rm.EXIT_OK);
			deepStrictEqual(f.calls, ["health", "force"]);
			deepStrictEqual(f.sleeps, []);
			ok(f.logs.some((line) => line.startsWith("wait:") && line.includes(blocker.kind)), f.logs.join("\n"));
		}
		const free = fake();
		await rm.runRotate(FORCE, free.deps);
		deepStrictEqual(free.logs.filter((line) => line.startsWith("wait:")), []);
	} },
	{ name: "force-waits-for-ready-and-no-maintenance", run: async ({ rm }) => {
		const f = fake({ health: [null, health([], { omo: "connecting" }), health([TURN], { maintenanceHeld: true }), health([TURN])] });
		strictEqual(await rm.runRotate(FORCE, f.deps), rm.EXIT_OK);
		deepStrictEqual(f.sleeps, [rm.POLL_MS, rm.POLL_MS, rm.POLL_MS]);
		deepStrictEqual(f.forceTimeouts, [60_000 - 3 * rm.POLL_MS]);
		const down = fake({ health: [null] });
		strictEqual(await rm.runRotate({ ...FORCE, waitMs: 6_000 }, down.deps), rm.EXIT_TIMEOUT);
		deepStrictEqual(only(down.calls, "force", "rotate"), []);
		ok(down.out.join("").startsWith("TIMEOUT 6초 안에 게이트웨이가 준비되지 않아"), down.out.join(""));
		const late = fake({ health: [null, null, health([])] });
		await rm.runRotate({ ...FORCE, waitMs: 6_000 }, late.deps);
		deepStrictEqual(late.forceTimeouts, [0]);
	} },
	{ name: "force-failure-refusal-and-closed-socket-fail", run: async ({ rm }) => {
		const run = async (outcome: ForceOutcome) => {
			const f = fake({ force: { outcome } });
			strictEqual(await rm.runRotate(FORCE, f.deps), rm.EXIT_FAILED);
			deepStrictEqual(only(f.calls, "force", "rotate"), ["force"]);
			return f.out.join("");
		};
		strictEqual(await run({ kind: "failed", message: "handoff_failed" }), "FAILED 게이트웨이가 강제 교체를 끝내지 못했습니다: handoff_failed\n");
		strictEqual(await run({ kind: "error", message: "maintenance_held" }), "FAILED 게이트웨이가 강제 교체를 거절했습니다: maintenance_held\n");
		const closed = await run({ kind: "closed", message: "gone" });
		ok(closed.startsWith("FAILED") && closed.includes("gone") && closed.includes("다시 시작") && closed.includes("예약은 사라"), closed);
	} },
	{ name: "force-deadline-says-whether-a-reservation-remains", run: async ({ rm }) => {
		const run = async (states: readonly ForceState[]) => {
			const f = fake({ force: { states, outcome: { kind: "timeout" } } });
			strictEqual(await rm.runRotate(FORCE, f.deps), rm.EXIT_TIMEOUT);
			ok(f.out.join("").startsWith("TIMEOUT 60초"), f.out.join(""));
			return f.out.join("");
		};
		const kept = "게이트웨이에 강제 교체 예약이 남아 있습니다";
		ok((await run([{ state: "scheduled" }])).includes(kept));
		ok((await run([{ state: "waiting" }])).includes(kept));
		ok(!(await run([])).includes(kept));
	} },
];
