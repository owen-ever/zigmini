import { expect, test } from "bun:test";
import { bounded } from "../../../../src/maintenance.ts";
import { watchProcessExits } from "./process-exit.ts";

function child(exitCode = 0) {
	return Bun.spawn([process.execPath, "-e", `process.stdin.once('data', () => process.exit(${exitCode}));`], {
		stdin: "pipe", stdout: "ignore", stderr: "inherit",
	});
}
function identity(pid: number): string {
	const result = Bun.spawnSync(["/bin/ps", "-ww", "-p", String(pid), "-o", "pid=,ppid=,lstart=,command="]);
	expect(result.exitCode).toBe(0);
	return result.stdout.toString().trim();
}

test("reports native and bridge execution exit after subscribing to their exact identities", async () => {
	// Given: both children stay alive until their input latch is released.
	const native = child();
	const bridge = child();
	const observer = watchProcessExits({
		native: native.pid, nativeIdentity: identity(native.pid),
		bridge: bridge.pid, bridgeIdentity: identity(bridge.pid),
	});
	try {
		await observer.expect("ready");
		// When: each independently owned child exits, without a polling delay.
		const nativeExit = observer.expect("native-exited");
		native.stdin.write("exit");
		await native.stdin.flush();
		await nativeExit;
		expect(bridge.exitCode).toBeNull();
		const bridgeExit = observer.expect("bridge-exited");
		bridge.stdin.write("exit");
		await bridge.stdin.flush();
		await bridgeExit;
		// Then: the OS observer and child handles agree on both natural exits.
		expect(await native.exited).toBe(0);
		expect(await bridge.exited).toBe(0);
	} finally {
		if (native.exitCode === null) native.kill("SIGTERM");
		if (bridge.exitCode === null) bridge.kill("SIGTERM");
		await bounded(Promise.all([native.exited, bridge.exited]), AbortSignal.timeout(5_000));
		await observer.stop();
	}
});

test("rejects abnormal native exit rather than authorizing bridge retirement", async () => {
	// Given
	const native = child(7);
	const bridge = child();
	const observer = watchProcessExits({
		native: native.pid, nativeIdentity: identity(native.pid),
		bridge: bridge.pid, bridgeIdentity: identity(bridge.pid),
	});
	try {
		await observer.expect("ready");
		// When
		const exit = observer.expect("native-exited");
		native.stdin.write("exit");
		await native.stdin.flush();
		// Then
		await expect(exit).rejects.toThrow("process_abnormal_exit:native");
		expect(bridge.exitCode).toBeNull();
	} finally {
		if (native.exitCode === null) native.kill("SIGTERM");
		if (bridge.exitCode === null) bridge.kill("SIGTERM");
		await bounded(Promise.all([native.exited, bridge.exited]), AbortSignal.timeout(5_000));
		await observer.stop();
	}
});

test("rejects a changed process identity before announcing observation readiness", async () => {
	// Given
	const native = child();
	const bridge = child();
	const observer = watchProcessExits({
		native: native.pid, nativeIdentity: `${identity(native.pid)}-changed`,
		bridge: bridge.pid, bridgeIdentity: identity(bridge.pid),
	});
	try {
		// When / Then: a valid PID with a wrong incarnation cannot authorize signals.
		await expect(observer.expect("ready")).rejects.toThrow("process_identity_changed:native");
		expect(native.exitCode).toBeNull();
		expect(bridge.exitCode).toBeNull();
	} finally {
		native.kill("SIGTERM");
		bridge.kill("SIGTERM");
		await bounded(Promise.all([native.exited, bridge.exited]), AbortSignal.timeout(5_000));
		await observer.stop();
	}
});
