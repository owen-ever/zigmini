import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as hs from "../../host/heavy-slot.ts";
import { readHeavySlots } from "../../src/heavy-slots.ts";
import { ROOT, SCRIPT_FILE } from "./heavy-slot.guards.ts";

// Improvement 514 todo 8 and bug 571 through the real command line: real runners, real command trees, temp homes.

const SCRIPT = join(ROOT, SCRIPT_FILE);
// The shell prints its pid; perl prints its own only after it moved to a group of its own, then becomes the sleep.
const TREE = `echo "shell $$"; perl -e '$| = 1; setpgrp(0, 0); print "moved $$\\n"; exec "sleep", 60' & wait`;

function collect(stream: ReadableStream<Uint8Array>) {
	let text = "";
	const waiters = new Set<() => void>();
	const done = (async () => {
		const decoder = new TextDecoder();
		for await (const chunk of stream) {
			text += decoder.decode(chunk, { stream: true });
			for (const wake of waiters) wake();
		}
	})();
	const waitFor = (pattern: RegExp, ms = 15_000) => new Promise<RegExpExecArray>((resolve, reject) => {
		const check = () => { const match = pattern.exec(text); if (match) { stop(); resolve(match); } };
		const timer = setTimeout(() => { stop(); reject(new Error(`timeout waiting for ${pattern}: ${text}`)); }, ms);
		const stop = () => { clearTimeout(timer); waiters.delete(check); };
		waiters.add(check);
		void done.then(() => { if (waiters.has(check)) { stop(); reject(new Error(`ended before ${pattern}: ${text}`)); } });
		check();
	});
	return { text: () => text, waitFor, done };
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** `ps` rows of the given pids that still exist, for the before/after process list. */
function psRows(pids: readonly number[]): string[] {
	const out = Bun.spawnSync(["/bin/ps", "-o", "pid=,pgid=,command=", "-p", pids.join(",")]).stdout.toString();
	return out.split("\n").map((line) => line.trim()).filter(Boolean);
}

function session(dir: string, name: string, id: string): string {
	const path = join(dir, name);
	writeFileSync(path, `${JSON.stringify({ type: "session", id })}\n`);
	return path;
}

interface Run { readonly proc: Bun.Subprocess<"ignore", "pipe", "pipe">; readonly out: ReturnType<typeof collect>; readonly err: ReturnType<typeof collect> }

/** Improvement 741: the runs here share the slots by count, so the memory rule is off. */
function home(): { dir: string; env: Record<string, string>; slots: string; runs: Run[]; extra: number[] } {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-heavy-cancel-cli-")));
	return { dir, env: { PATH: process.env.PATH!, HOME: dir, ZIGMINI_HOME: dir, ZGW_HOME: dir, LANG: "en_US.UTF-8", ZGW_HEAVY_MEMORY: "off" }, slots: join(dir, "heavy-slots"), runs: [], extra: [] };
}

function start(h: ReturnType<typeof home>, args: string[], env: Record<string, string> = {}): Run {
	const proc = Bun.spawn(["bun", SCRIPT, ...args], { env: { ...h.env, ...env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const run = { proc, out: collect(proc.stdout), err: collect(proc.stderr) };
	h.runs.push(run);
	return run;
}

function cleanup(h: ReturnType<typeof home>): void {
	for (const { proc } of h.runs) proc.kill("SIGKILL");
	for (const pid of h.extra) if (alive(pid)) process.kill(pid, "SIGKILL");
	rmSync(h.dir, { recursive: true, force: true });
}

async function treeOf(run: Run, h: ReturnType<typeof home>): Promise<number[]> {
	const pids = [Number((await run.out.waitFor(/shell (\d+)/))[1]), Number((await run.out.waitFor(/moved (\d+)/))[1])];
	h.extra.push(...pids);
	return pids;
}

test("514 A: SIGTERM to the runner alone stops the command and a descendant in its own group, and leaves no slot", async () => {
	const h = home();
	try {
		const run = start(h, ["run", "test", "--", "sh", "-c", TREE]);
		const pids = await treeOf(run, h);
		run.proc.kill("SIGTERM");
		expect(await run.proc.exited).toBe(143);
		expect(pids.filter(alive)).toEqual([]);
		expect(readdirSync(h.slots).filter((name) => !name.startsWith(".end-"))).toEqual([]);
		expect(readHeavySlots(h.slots, () => false).ended.map(({ signal, exitCode }) => ({ signal, exitCode }))).toEqual([{ signal: "SIGTERM", exitCode: null }]);
	} finally {
		cleanup(h);
	}
}, 30_000);

test("514 A: a real cancel by the owner ends the whole tree; a cancel from another session is refused and changes nothing", async () => {
	const h = home();
	try {
		const owner = session(h.dir, "owner.jsonl", "owner");
		const run = start(h, ["run", "test", "--", "sh", "-c", TREE], { PI_SESSION_FILE: owner });
		const pids = await treeOf(run, h);
		const before = psRows(pids);
		expect(before.length).toBe(2);
		const refused = Bun.spawnSync(["bun", SCRIPT, "cancel", String(run.proc.pid)], { env: { ...h.env, PI_SESSION_FILE: session(h.dir, "other.jsonl", "other") } });
		expect(refused.exitCode).toBe(4);
		expect(readdirSync(h.slots).filter((name) => name.startsWith(".cancel-"))).toEqual([]);
		expect(psRows(pids)).toEqual(before);
		const cancel = Bun.spawnSync(["bun", SCRIPT, "run", "cancel"], { env: { ...h.env, PI_SESSION_FILE: owner }, timeout: 25_000 });
		expect({ code: cancel.exitCode, err: cancel.stderr.toString() }).toEqual({ code: 0, err: expect.stringContaining(String(run.proc.pid)) });
		expect(await run.proc.exited).toBe(143);
		await run.err.done;
		expect(run.err.text()).toContain("HEAVY_CANCELLED");
		expect(psRows(pids)).toEqual([]);
		expect(readdirSync(h.slots).filter((name) => !name.startsWith(".end-"))).toEqual([]);
		expect(readHeavySlots(h.slots, () => false).ended.map(({ signal, exitCode, timedOut }) => ({ signal, exitCode, timedOut })))
			.toEqual([{ signal: "SIGTERM", exitCode: null, timedOut: false }]);
	} finally {
		cleanup(h);
	}
}, 60_000);

test("bug 571: SIGTERM to a waiting runner leaves no wait marker or end record; after a cancel the queued command starts", async () => {
	const h = home();
	try {
		const first = start(h, ["run", "test", "--", "sh", "-c", 'echo "started $$"; exec sleep 60']);
		const second = start(h, ["run", "test", "--", "sh", "-c", 'echo "started $$"; exec sleep 60']);
		h.extra.push(Number((await first.out.waitFor(/started (\d+)/))[1]), Number((await second.out.waitFor(/started (\d+)/))[1]));
		const mutation = start(h, ["run", "mutation", "--", "true"]);
		await mutation.err.waitFor(/wait|대기/i);
		// Improvement 514 E: the mutation run waits for the full total of 2 and takes no exclusive-wait.
		expect([existsSync(join(h.slots, `.wait-${mutation.proc.pid}.json`)), existsSync(join(h.slots, "exclusive-wait"))]).toEqual([true, false]);
		mutation.proc.kill("SIGTERM");
		expect(await mutation.proc.exited).toBe(143);
		expect(readdirSync(h.slots).filter((name) => name.startsWith(".wait-") || name === "exclusive-wait" || name.startsWith(".end-"))).toEqual([]);
		const queued = start(h, ["run", "test", "--", "sh", "-c", 'echo "started $$"; exit 0']);
		await queued.err.waitFor(/wait|대기/i);
		const cancel = Bun.spawnSync(["bun", SCRIPT, "cancel", "--pid", String(first.proc.pid)], { env: h.env, timeout: 25_000 });
		expect(cancel.exitCode).toBe(0);
		expect(await first.proc.exited).toBe(143);
		await queued.out.waitFor(/started \d+/);
		expect(await queued.proc.exited).toBe(0);
	} finally {
		cleanup(h);
	}
}, 60_000);

test("514 A: while the input check runs, 20 git commits in the same repository all succeed", async () => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-heavy-input-")));
	try {
		const git = async (...args: string[]) => {
			const child = Bun.spawn(["git", "-C", dir, "-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "-c", "commit.gpgsign=false", ...args],
				{ stdout: "pipe", stderr: "pipe" });
			const [code, err] = await Promise.all([child.exited, new Response(child.stderr).text()]);
			return { code, err };
		};
		mkdirSync(join(dir, "src"));
		writeFileSync(join(dir, "src", "a.txt"), "0\n");
		for (const args of [["init", "-q"], ["add", "."], ["commit", "-q", "--no-verify", "-m", "base"]]) expect((await git(...args)).code).toBe(0);
		// The runner's check (inputState: rev-parse and status) runs again and again while the commits run beside it.
		let committing = true;
		let checks = 0;
		const poll = (async () => {
			while (committing) {
				expect(await hs.inputState(dir)).not.toBeNull();
				checks++;
			}
		})();
		const failed: { code: number; err: string }[] = [];
		for (let i = 1; i <= 20; i++) {
			writeFileSync(join(dir, "src", "a.txt"), `${i}\n`);
			const result = await git("commit", "-q", "--no-verify", "-am", `c${i}`);
			if (result.code !== 0) failed.push(result);
		}
		committing = false;
		await poll;
		expect(failed).toEqual([]);
		expect(checks).toBeGreaterThan(1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 60_000);
