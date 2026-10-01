import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { within } from "./actual_events.ts";

test("a settled path timeout releases the real watcher and lets its process exit", async () => {
	const root = mkdtempSync(join(tmpdir(), "continuity-watcher-"));
	const source = `
		import { waitForPath } from ${JSON.stringify(join(import.meta.dir, "actual_events.ts"))};
		import { ActualFixtureError } from ${JSON.stringify(join(import.meta.dir, "actual_process.ts"))};
		import { rmSync } from "node:fs";
		const callbacks = [];
		const real = globalThis.setTimeout;
		globalThis.setTimeout = (callback, delay, ...args) => {
			callbacks.push(callback);
			return real(callback, delay, ...args);
		};
		const pending = waitForPath(${JSON.stringify(join(root, "missing.ready"))}, "timeout fixture");
		globalThis.setTimeout = real;
		if (callbacks.length !== 1) throw new ActualFixtureError("unexpected timer inventory");
		const rejected = pending.then(
			() => { throw new ActualFixtureError("unexpected readiness"); },
			error => { if (!(error instanceof ActualFixtureError)) throw error; },
		);
		callbacks[0]();
		await rejected;
		rmSync(${JSON.stringify(root)}, { recursive: true, force: true });
		console.log(JSON.stringify({ timeoutSettled: true }));
	`;
	const child = Bun.spawn([process.execPath, "--eval", source], {
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
	});
	const stdout = new Response(child.stdout).text();
	const stderr = new Response(child.stderr).text();
	try {
		const code = await within(child.exited, "watcher child natural exit", 2_000);
		expect(code).toBe(0);
		expect(JSON.parse(await stdout)).toEqual({ timeoutSettled: true });
		expect(await stderr).toBe("");
	} finally {
		if (child.exitCode === null) child.kill("SIGTERM");
		await child.exited;
		await Promise.all([stdout, stderr]);
		rmSync(root, { recursive: true, force: true });
	}
});

test("an exit observer that fails before readiness is joined and cancels its path watch", async () => {
	const root = mkdtempSync(join(tmpdir(), "continuity-watcher-"));
	const source = `
		import { startExitWatcher } from ${JSON.stringify(join(import.meta.dir, "actual_events.ts"))};
		import { ActualFixtureError, processIdentity, ownedProcesses } from ${JSON.stringify(join(import.meta.dir, "actual_process.ts"))};
		import { rmSync } from "node:fs";
		const root = ${JSON.stringify(root)};
		const identity = { ...processIdentity(process.pid, root), fingerprint: "wrong-incarnation" };
		await startExitWatcher(identity, root, root, "early-failure").then(
			() => { throw new ActualFixtureError("unexpected readiness"); },
			error => { if (!(error instanceof ActualFixtureError)) throw error; },
		);
		if (ownedProcesses(root).some(identity => identity.pid !== process.pid)) {
			throw new ActualFixtureError("observer process survived");
		}
		rmSync(root, { recursive: true, force: true });
		console.log(JSON.stringify({ earlyFailureClean: true }));
	`;
	const child = Bun.spawn([process.execPath, "--eval", source], {
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
	});
	const stdout = new Response(child.stdout).text();
	const stderr = new Response(child.stderr).text();
	try {
		expect(await within(child.exited, "failed observer child natural exit", 2_000)).toBe(0);
		expect(JSON.parse(await stdout)).toEqual({ earlyFailureClean: true });
		expect(await stderr).toBe("");
	} finally {
		if (child.exitCode === null) child.kill("SIGTERM");
		await child.exited;
		await Promise.all([stdout, stderr]);
		rmSync(root, { recursive: true, force: true });
	}
});
