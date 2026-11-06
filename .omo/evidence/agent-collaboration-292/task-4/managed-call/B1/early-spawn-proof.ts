import { strict as assert } from "node:assert";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Given: a fresh outer command root and the unchanged, real Bun.spawn implementation.
assert.deepEqual(readdirSync(tmpdir()).filter(name => name.startsWith("zgw-managed-call.")), []);
const child = Bun.spawn([
	process.execPath, "test", "--preload", join(import.meta.dir, "early-spawn-preload.ts"),
	"test/contract/agent-collaboration-managed-call.test.ts",
], { stdout: "pipe", stderr: "pipe", timeout: 30_000 });
try {
	// When: the contract creates its root, then tries to launch a missing executable.
	const [exit, stdout, stderr] = await Promise.all([
		child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
	]);
	console.log(stdout);
	console.error(stderr);
	const leakedRoots = readdirSync(tmpdir()).filter(name => name.startsWith("zgw-managed-call."));
	console.log("EARLY_SPAWN_PROOF", JSON.stringify({
		childPid: child.pid, childExit: exit, signal: child.signalCode,
		spawnEnoent: stderr.includes("ENOENT") && stderr.includes("b1-missing-bun"),
		nativeStarted: stdout.includes("MANAGED_NATIVE_JSON"), leakedRoots,
	}));
	// Then: the original spawn failure propagates, but its owned root does not leak.
	assert.equal(exit, 1);
	assert.equal(child.signalCode, null);
	assert.match(stderr, /ENOENT/);
	assert.match(stderr, /b1-missing-bun/);
	assert.equal(stdout.includes("MANAGED_NATIVE_JSON"), false);
	assert.deepEqual(leakedRoots, []);
} finally {
	child.kill();
	await child.exited;
}
