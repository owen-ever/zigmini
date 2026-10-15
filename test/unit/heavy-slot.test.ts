import { expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as hs from "../../host/heavy-slot.ts";
import { GUARDS, ROOT, SCRIPT_FILE } from "./heavy-slot.guards.ts";

const SCRIPT = join(ROOT, SCRIPT_FILE);

for (const guard of GUARDS) test(`heavy slot: ${guard.name}`, () => guard.run({ hs, script: SCRIPT }), 30_000);

function lines(stream: ReadableStream<Uint8Array>) {
	let text = "";
	const waiters = new Set<() => void>();
	const done = (async () => {
		const decoder = new TextDecoder();
		for await (const chunk of stream) {
			text += decoder.decode(chunk, { stream: true });
			for (const wake of waiters) wake();
		}
	})();
	const waitFor = (needle: string, ms = 10_000) => new Promise<void>((resolve, reject) => {
		const check = () => { if (text.includes(needle)) { stop(); resolve(); } };
		const timer = setTimeout(() => { stop(); reject(new Error(`timeout waiting for "${needle}": ${text}`)); }, ms);
		const stop = () => { clearTimeout(timer); waiters.delete(check); };
		waiters.add(check);
		done.then(() => { if (waiters.has(check)) { stop(); text.includes(needle) ? resolve() : reject(new Error(`ended before "${needle}": ${text}`)); } });
		check();
	});
	return { text: () => text, waitFor, done };
}

test("CLI: with two test slots held, a third run waits, names the holders, and starts after one ends", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-cli-"));
	const runs: Bun.Subprocess<"ignore", "pipe", "pipe">[] = [];
	const fifos: string[] = [];
	try {
		const start = (id: string) => {
			const fifo = join(dir, `release-${id}`);
			Bun.spawnSync(["mkfifo", fifo]);
			fifos.push(fifo);
			const proc = Bun.spawn(["bun", SCRIPT, "run", "test", "--", "sh", "-c", `echo started-${id}; read x < "$FIFO"; exit 5`], {
				env: { PATH: process.env.PATH, HOME: dir, ZGW_HOME: dir, FIFO: fifo }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			runs.push(proc);
			return { proc, fifo, out: lines(proc.stdout), err: lines(proc.stderr) };
		};
		const a = start("a");
		await a.out.waitFor("started-a");
		const b = start("b");
		await b.out.waitFor("started-b");
		const c = start("c");
		await c.err.waitFor(`슬롯 대기: test (사용 중: ${[a.proc.pid, b.proc.pid].sort((x, y) => x - y).join(", ")})`);
		expect(c.out.text()).toBe("");
		writeFileSync(a.fifo, "go\n");
		expect(await a.proc.exited).toBe(5);
		await c.out.waitFor("started-c");
		writeFileSync(b.fifo, "go\n");
		writeFileSync(c.fifo, "go\n");
		expect([await b.proc.exited, await c.proc.exited]).toEqual([5, 5]);
		expect(hs.holders(join(dir, "heavy-slots"))).toEqual([]);
	} finally {
		for (const proc of runs) proc.kill("SIGKILL");
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);

test("CLI: an unknown kind or a missing command exits 2 without running anything", () => {
	for (const args of [["run", "gpu", "--", "true"], ["run", "test", "--"]]) {
		const r = Bun.spawnSync(["bun", SCRIPT, ...args], { env: { PATH: process.env.PATH, ZGW_HOME: "/nonexistent-zgw-home" } });
		expect(r.exitCode).toBe(2);
		expect(r.stderr.toString()).toContain("사용법");
	}
});

function buildSandbox() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-build-"));
	for (const sub of ["android", "host", "bin", "home"]) mkdirSync(join(dir, sub));
	copyFileSync(join(ROOT, "android/build.sh"), join(dir, "android/build.sh"));
	copyFileSync(SCRIPT, join(dir, "host/heavy-slot.ts"));
	writeFileSync(join(dir, "bin/docker"), `#!/bin/sh
[ "$1" = image ] && exit 0
[ "$1" = ps ] && exit 0
{ echo "slot=$ZGW_HEAVY_SLOT"; ls "$FAKE_SLOTS" 2>/dev/null; } >"$FAKE_OUT"
exit 0
`);
	chmodSync(join(dir, "bin/docker"), 0o755);
	const run = (extra: Record<string, string>) => Bun.spawnSync(["bash", join(dir, "android/build.sh"), "test"], {
		env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, HOME: join(dir, "home"), ZGW_HOME: join(dir, "home"),
			ZGW_ANDROID_LOCK: join(dir, "gradle.lock"), FAKE_SLOTS: join(dir, "home/heavy-slots"), FAKE_OUT: join(dir, "out"), ...extra },
	});
	return { dir, run, seen: () => readFileSync(join(dir, "out"), "utf8").trim().split("\n") };
}

test("android/build.sh test runs Gradle inside the android slot and releases it", () => {
	const s = buildSandbox();
	try {
		const r = s.run({});
		expect(r.exitCode).toBe(0);
		expect(s.seen()).toEqual(["slot=android", "android-1", "total-1"]);
		expect(hs.holders(join(s.dir, "home/heavy-slots"))).toEqual([]);
	} finally {
		rmSync(s.dir, { recursive: true, force: true });
	}
}, 30_000);

test("android/build.sh with ZGW_HEAVY_SLOTS=off or CI=true takes no slot", () => {
	const bypasses: Record<string, string>[] = [{ ZGW_HEAVY_SLOTS: "off" }, { CI: "true" }];
	for (const extra of bypasses) {
		const s = buildSandbox();
		try {
			const r = s.run(extra);
			expect(r.exitCode).toBe(0);
			expect(s.seen()).toEqual(["slot="]);
			expect(existsSync(join(s.dir, "home/heavy-slots"))).toBe(false);
		} finally {
			rmSync(s.dir, { recursive: true, force: true });
		}
	}
}, 30_000);
