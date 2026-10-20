import { expect, test } from "bun:test";
import { existsSync, rmSync, watch } from "node:fs";
import { dirname, join } from "node:path";
import { GUARDS, REPO_SCRIPT, leakCheck, processesOf } from "./android-build-lock.guards.ts";

for (const guard of GUARDS) test(`build lock: ${guard.name}`, () => guard.run(REPO_SCRIPT), 30_000);

// Mutation guard for the harness cleanup (test/mutation/android-build-lock-cleanup.test.ts).
test("bug 65: a guard that fails before releasing its FIFO leaves no process or sandbox behind", async () => {
	const report = await leakCheck(GUARDS[0]!, REPO_SCRIPT);
	expect(report.error).toContain("ENOENT");
	expect(report.sandbox).toContain("zgw-build-lock-");
	expect({ leftovers: report.leftovers, sandboxLeft: report.sandboxLeft }).toEqual({ leftovers: [], sandboxLeft: false });
}, 30_000);

test("bug 141: a test process killed with SIGKILL leaves no build.sh, fake docker or sandbox behind", async () => {
	const child = Bun.spawn([process.execPath, join(import.meta.dir, "../fixtures/build-lock-orphan-child.ts")], { stdout: "pipe", stderr: "inherit" });
	let dir = "";
	try {
		const decoder = new TextDecoder();
		let text = "";
		for await (const chunk of child.stdout) {
			text += decoder.decode(chunk, { stream: true });
			const match = /SANDBOX (\S+)/.exec(text);
			if (match) { dir = match[1]!; break; }
		}
		expect(dir).toContain("zgw-build-lock-");
		expect(processesOf(dir).length).toBeGreaterThan(1);
		const gone = new Promise<void>((resolve, reject) => {
			const watcher = watch(dirname(dir), () => { if (!existsSync(dir)) { done(); resolve(); } });
			const timer = setTimeout(() => { done(); reject(new Error(`bug 141: ${dir} still exists 15 s after the test process died`)); }, 15_000);
			const done = () => { clearTimeout(timer); watcher.close(); };
		});
		child.kill("SIGKILL");
		await child.exited;
		await gone;
		expect(processesOf(dir)).toEqual([]);
	} finally {
		child.kill("SIGKILL");
		if (dir) {
			for (const pid of processesOf(dir)) {
				try { process.kill(pid, "SIGKILL"); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error; }
			}
			rmSync(dir, { recursive: true, force: true });
		}
	}
}, 30_000);
