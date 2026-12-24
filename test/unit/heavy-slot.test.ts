import { expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as hs from "../../host/heavy-slot.ts";
import * as check from "../../host/omo-check/check.ts";
import { importClosure } from "../fixtures/mutation.ts";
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
				// Improvement 741: this test is about the slot counts; the memory rule would keep the second first run back.
				env: { PATH: process.env.PATH, HOME: dir, ZGW_HOME: dir, FIFO: fifo, ZGW_HEAVY_MEMORY: "off" }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			runs.push(proc);
			return { proc, fifo, out: lines(proc.stdout), err: lines(proc.stderr) };
		};
		const a = start("a");
		await a.out.waitFor("started-a");
		const b = start("b");
		await b.out.waitFor("started-b");
		const c = start("c");
		// Improvement 514 todo 16: the wait line follows the caller's language (no LANG here: English) and shows the position.
		await c.err.waitFor("Heavy slot wait: test, position 1 (in use 2/2, default, no estimate)");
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
		const r = Bun.spawnSync(["bun", SCRIPT, ...args], { env: { PATH: process.env.PATH, ZGW_HOME: "/nonexistent-zgw-home", LANG: "ko_KR.UTF-8" } });
		expect(r.exitCode).toBe(2);
		expect(r.stderr.toString()).toContain("사용법");
	}
});

test("514: CLI usage is English with an English locale, and the saved language of the runtime home wins over the locale", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-lang-"));
	try {
		const usage = (env: Record<string, string>) => Bun.spawnSync(["bun", SCRIPT, "run", "gpu", "--", "true"], { env: { PATH: process.env.PATH, ZGW_HOME: dir, ...env } });
		const en = usage({ LANG: "en_US.UTF-8" });
		expect(en.exitCode).toBe(2);
		expect(en.stderr.toString()).toStartWith("Unknown kind: gpu\nUsage: bun run heavy <android|test|mutation|omo-check|build>");
		writeFileSync(join(dir, "language"), "ko\n");
		expect(usage({ LANG: "en_US.UTF-8" }).stderr.toString()).toStartWith("알 수 없는 종류: gpu\n사용법: ");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

function buildSandbox() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-build-"));
	for (const sub of ["android", "bin", "home"]) mkdirSync(join(dir, sub), { recursive: true });
	copyFileSync(join(ROOT, "android/build.sh"), join(dir, "android/build.sh"));
	// Improvement 514: the entry imports the engine in src/; copy everything it imports instead of a hand-kept list.
	for (const file of [SCRIPT_FILE, ...importClosure(ROOT, [SCRIPT_FILE])]) {
		mkdirSync(join(dir, file, ".."), { recursive: true });
		copyFileSync(join(ROOT, file), join(dir, file));
	}
	writeFileSync(join(dir, "bin/docker"), `#!/bin/sh
echo "$1" >>"$FAKE_CALLS"
[ "$1" = image ] && { echo fake-image-id; exit 0; }
[ "$1" = ps ] && exit 0
{ echo "slot=$ZGW_HEAVY_SLOT"; ls "$FAKE_SLOTS" 2>/dev/null; } >"$FAKE_OUT"
exit 0
`);
	chmodSync(join(dir, "bin/docker"), 0o755);
	const build = join(dir, "android/build.sh");
	const spawn = (argv: string[], extra: Record<string, string> = {}, homes: Record<string, string> = { HOME: join(dir, "home"), ZGW_HOME: join(dir, "home") }) =>
		Bun.spawnSync(argv, {
			env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, ...homes, ZGW_ANDROID_LOCK: join(dir, "gradle.lock"),
				FAKE_SLOTS: hs.slotDir(homes), FAKE_OUT: join(dir, "out"), FAKE_CALLS: join(dir, "calls"), ...extra },
			timeout: 20_000,
		});
	const run = (extra: Record<string, string>, homes?: Record<string, string>) => spawn(["bash", build, "test"], extra, homes);
	return {
		dir, build, heavy: join(dir, "host/heavy-slot.ts"), spawn, run,
		seen: () => readFileSync(join(dir, "out"), "utf8").trim().split("\n"),
		calls: () => readFileSync(join(dir, "calls"), "utf8").trim().split("\n"),
	};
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

test("bug 608: build.sh mutation inside an android, test or omo-check slot exits 2 at once and names the command to run instead", () => {
	for (const outer of ["android", "test", "omo-check"]) {
		const s = buildSandbox();
		try {
			const r = s.spawn(["bun", s.heavy, "run", outer, "--", "bash", s.build, "mutation", "1"]);
			const err = r.stderr.toString();
			expect({ outer, code: r.exitCode, waited: err.includes("슬롯 대기") }).toEqual({ outer, code: 2, waited: false });
			expect(err).toContain(`bun run heavy mutation -- bash ${s.build} mutation 1`);
			expect(s.calls()).not.toContain("run");
			expect(hs.holders(join(s.dir, "home/heavy-slots"))).toEqual([]);
		} finally {
			rmSync(s.dir, { recursive: true, force: true });
		}
	}
}, 90_000);

test("bug 608: heavy mutation -- build.sh mutation and build.sh mutation alone run Gradle in the mutation slot; bug 461: build.sh test inside it takes no slot", () => {
	const s = buildSandbox();
	try {
		for (const argv of [["bun", s.heavy, "run", "mutation", "--", "bash", s.build, "mutation", "1"], ["bash", s.build, "mutation", "1"]]) {
			expect({ argv, code: s.spawn(argv).exitCode }).toEqual({ argv, code: 0 });
			// Improvement 514 E: a mutation run takes one total slot, as every other kind does.
			expect(s.seen()).toEqual(["slot=mutation", "mutation-1", "total-1"]);
		}
		expect(s.spawn(["bun", s.heavy, "run", "mutation", "--", "bash", s.build, "test"]).exitCode).toBe(0);
		expect(s.seen()).toEqual(["slot=android", "mutation-1", "total-1"]);
		expect(hs.holders(join(s.dir, "home/heavy-slots"))).toEqual([]);
	} finally {
		rmSync(s.dir, { recursive: true, force: true });
	}
}, 90_000);

test("check.ts and android/build.sh take their slots in the same folder for the same environment", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-same-"));
	const s = buildSandbox();
	try {
		const cases: Record<string, string>[] = [
			{ ZIGMINI_HOME: join(dir, "zigmini"), ZGW_HOME: join(dir, "zgw"), HOME: join(dir, "user") },
			{ ZGW_HOME: join(dir, "zgw"), HOME: join(dir, "user") },
			{ HOME: join(dir, "user") },
		];
		const expected = [join(dir, "zigmini/heavy-slots"), join(dir, "zgw/heavy-slots"), join(dir, "user/.zigmini/heavy-slots")];
		for (const [i, env] of cases.entries()) {
			expect(hs.slotDir(env)).toBe(expected[i]!);
			const slot = await check.checkSlot(env);
			expect(slot?.names).toEqual(["total-1", "omo-check-1"]);
			expect(hs.holders(expected[i]!)).toEqual([process.pid]);
			slot!.release();
			expect(s.run({}, env).exitCode).toBe(0);
			expect(s.seen()).toEqual(["slot=android", "android-1", "total-1"]);
			expect(hs.holders(expected[i]!)).toEqual([]);
		}
	} finally {
		rmSync(s.dir, { recursive: true, force: true });
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);

test("check.ts takes no omo-check slot inside one (bun run heavy omo-check -- ./check-omo.sh does not deadlock)", async () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-nested-"));
	try {
		expect(check.checkSlot({ ZGW_HOME: dir, ZGW_HEAVY_SLOT: "omo-check" })).toBeNull();
		expect(check.checkSlot({ ZGW_HOME: dir, CI: "true" })).toBeNull();
		const probe = `const m = await import(${JSON.stringify(join(ROOT, "host/omo-check/check.ts"))}); const s = await m.checkSlot(); console.log(s === null ? "no-second-slot" : s.names.join(","));`;
		const r = Bun.spawnSync(["bun", SCRIPT, "run", "omo-check", "--", "bun", "-e", probe], {
			env: { PATH: process.env.PATH, HOME: dir, ZGW_HOME: dir }, timeout: 20_000,
		});
		expect({ code: r.exitCode, out: r.stdout.toString().trim() }).toEqual({ code: 0, out: "no-second-slot" });
		expect(hs.holders(join(dir, "heavy-slots"))).toEqual([]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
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
