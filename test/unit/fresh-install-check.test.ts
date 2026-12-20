import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as check from "../../scripts/fresh-install-check.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { GUARDS } from "./fresh-install-check.guards.ts";

for (const guard of GUARDS) test(`todo 32 guard: ${guard.name}`, () => guard.run({ check }));

// Bug 644: each test uses its own run id and run folder root, so two test:all runs on one Mac never look for the same run.
const scratch = mkdtempSync(join(tmpdir(), "zgw-fresh-install-644-"));
afterAll(() => removeOwnedTemp(scratch));

function ownRun(): { readonly l: check.Layout; readonly trash: string } {
	const base = mkdtempSync(join(scratch, "run-"));
	const id = String(10_000_000_000_000 + Math.floor(Math.random() * 89_999_999_999_999));
	const trash = join(base, "trash");
	mkdirSync(trash);
	return { l: check.layout(id, join(base, "qa")), trash };
}

function stat(pid: number): string {
	return Bun.spawnSync(["ps", "-o", "stat=", "-p", String(pid)]).stdout.toString().trim();
}

test("a usage error exits 2 before anything is created", async () => {
	expect(await check.main(["--cleanup", "../../Users"])).toBe(check.EXIT_USAGE);
	expect(await check.main(["--from-registry"])).toBe(check.EXIT_USAGE);
});

test.if(process.platform === "darwin")("cleanup of a run that left nothing is clean and does nothing", async () => {
	const { l, trash } = ownRun();
	expect(check.isRunId(l.id)).toBe(true);
	const lines: string[] = [];
	const result = await check.cleanupRun(l, (line) => lines.push(line), trash);
	expect(result).toEqual({ ok: true, actions: [], problems: [] });
	expect(lines).toEqual([]);
});

test.if(process.platform === "darwin")("bug 644: cleanup leaves alone another process whose command line has the run id", async () => {
	const { l, trash } = ownRun();
	// Another run's search for the same id: its arguments hold the run folder name, its working folder is elsewhere.
	const foreign = Bun.spawn(["/bin/sh", "-c", "sleep 60; :", `${check.DIR_PREFIX}${l.id}`], { cwd: "/", stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	try {
		expect(Bun.spawnSync(["pgrep", "-f", `${check.DIR_PREFIX}${l.id}`]).stdout.toString().trim()).toBe(String(foreign.pid));
		const result = await check.cleanupRun(l, () => {}, trash);
		expect(result).toEqual({ ok: true, actions: [], problems: [] });
		expect(foreign.exitCode).toBeNull();
		expect(stat(foreign.pid)).toMatch(/^[SRI]/);
	} finally {
		foreign.kill("SIGKILL");
		await foreign.exited;
	}
});

test.if(process.platform === "darwin")("bug 644: cleanup still stops the run's own processes, a child that left the run folder too", async () => {
	const { l, trash } = ownRun();
	mkdirSync(l.work, { recursive: true });
	// The parent works in the run folder; its child moves to / and prints its pid, then becomes `sleep`.
	const own = Bun.spawn(["/bin/sh", "-c", "(cd / && exec /bin/sh -c 'echo $$; exec /bin/sleep 60'); :"], { cwd: l.work, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	let child = 0;
	try {
		const reader = own.stdout.getReader();
		const first = await reader.read();
		reader.releaseLock();
		child = Number(new TextDecoder().decode(first.value).trim());
		expect(child).toBeGreaterThan(0);
		const result = await check.cleanupRun(l, () => {}, trash);
		expect(result.problems).toEqual([]);
		expect(result.ok).toBe(true);
		expect(result.actions.slice(0, 2)).toEqual([`kill -TERM ${Math.min(own.pid, child)}`, `kill -TERM ${Math.max(own.pid, child)}`]);
		expect(result.actions.length).toBe(3);
		expect(result.actions[2]!.startsWith(`trash ${l.root} -> ${trash}/`)).toBe(true);
		expect(await own.exited).not.toBe(0);
		expect(stat(child)).toMatch(/^(Z.*)?$/);
		expect(existsSync(l.root)).toBe(false);
		expect(readdirSync(trash).length).toBe(1);
	} finally {
		own.kill("SIGKILL");
		if (child > 0) try { process.kill(child, "SIGKILL"); } catch { /* already gone */ }
		await own.exited;
	}
});
