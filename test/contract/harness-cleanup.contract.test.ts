import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { startHarness } from "./harness.ts";

setDefaultTimeout(120_000);

function ownedProcesses(root: string): { readonly pid: number; readonly command: string }[] {
	const result = Bun.spawnSync(["ps", "ax", "-o", "pid=,command="]);
	if (result.exitCode !== 0) throw new Error(result.stderr.toString());
	return result.stdout
		.toString()
		.split("\n")
		.flatMap((line) => {
			if (!line.includes(root)) return [];
			const match = /^\s*(\d+)\s+(.*)$/.exec(line);
			return match === null ? [] : [{ pid: Number(match[1]), command: match[2] ?? "" }];
		});
}

describe("contract harness cleanup", () => {
	test("stop reports an injected pipe read failure, retains diagnostics, and cleans owned processes", async () => {
		const drainFailure = Promise.withResolvers<never>();
		const h = await startHarness({ injectedBridgeStdoutReadFailure: drainFailure.promise });
		const root = dirname(h.home);
		const before = ownedProcesses(root);
		expect(before.length).toBeGreaterThan(0);

		const injected = new Error("contract test injected bridge stdout read failure");
		drainFailure.reject(injected);
		let stopError: unknown;
		try {
			await h.stop();
		} catch (error) {
			stopError = error;
		}

		try {
			expect(stopError).toBeInstanceOf(AggregateError);
			expect((stopError as AggregateError).errors).toContain(injected);
			expect(existsSync(root)).toBe(true);
			expect(ownedProcesses(root)).toEqual([]);
			let repeatedStopError: unknown;
			try {
				await h.stop();
			} catch (error) {
				repeatedStopError = error;
			}
			expect(repeatedStopError).toBe(stopError);
			console.log(`HARNESS_DRAIN_FAILURE_TRACE ${JSON.stringify({ root, before, after: ownedProcesses(root), rootRetained: existsSync(root), message: injected.message })}`);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
		expect(existsSync(root)).toBe(false);
	});

	test("stop awaits retained worker host exit before removing its root", async () => {
		const h = await startHarness();
		const root = dirname(h.home);
		try {
			const cwd = join(h.workDir, "retained-worker");
			mkdirSync(cwd, { recursive: true });
			const opened = await h.omo.command<{ sessionId: string }>("open_session", {
				cwd,
				sessionPath: join(h.sessionDir, "retained-worker.jsonl"),
				kind: "worker",
				permissionPreset: "read-only",
				retain_on_disconnect: true,
				auto_title: false,
			});
			const mark = h.events.length;
			const pending = h.waitForEvent("retained worker permission", (event) => event.sessionId === opened.sessionId && h.events.indexOf(event) >= mark && event.type === "extension_ui_request" && event.method === "select");
			await h.omo.command("prompt", { sessionId: opened.sessionId, message: "please write a note" });
			await pending;
			const before = ownedProcesses(root);
			expect(before.length).toBeGreaterThan(0);

			await h.stop();

			const after = ownedProcesses(root);
			expect(after).toEqual([]);
			expect(existsSync(root)).toBe(false);
			console.log(`HARNESS_CLEANUP_TRACE ${JSON.stringify({ root, sessionId: opened.sessionId, before, after, rootExistsAfter: existsSync(root) })}`);
		} finally {
			await h.stop();
		}
	});
});
