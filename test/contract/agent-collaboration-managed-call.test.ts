import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { engine } from "../../src/engine/index.ts";
import { runtimeHome } from "../../src/runtime/paths.ts";
import { nativeManagedCall } from "../fixtures/managed-call-native.ts";

test("actual installed native context signs only its trusted current instance", async () => {
	if (process.env.ZGW_MANAGED_NATIVE_CHILD === "1") {
		// Given: the parent resolves the supported engine candidate before isolating HOME.
		const dist = process.env.ZGW_MANAGED_NATIVE_DIST;
		const root = process.env.ZIGMINI_HOME;
		if (!dist || !root) throw new Error("managed_native_isolation_required");
		// When: a registered tool runs through the real native session.
		const report = await nativeManagedCall(dist, join(root, "native"));
		// Then: actual identity and retirement/foreign-instance checks hold without network inference.
		expect(report.networkAttempts).toBe(0);
		console.log(`MANAGED_NATIVE_JSON ${JSON.stringify(report)}`);
		return;
	}
	// Given: the same ZGW_OMO_BIN or installed pin used by the existing engine contracts.
	const dist = dirname(Bun.resolveSync("@code-yeongyu/senpi", realpathSync(engine.binPath(runtimeHome()))));
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-managed-call.")));
	try {
		const child = Bun.spawn([process.execPath, "test", import.meta.path], {
			env: {
				PATH: process.env.PATH, USER: process.env.USER, LOGNAME: process.env.LOGNAME, SHELL: process.env.SHELL,
				LANG: "en_US.UTF-8", HOME: root, TMPDIR: root, ZIGMINI_HOME: root, ZGW_HOME: root,
				XDG_CACHE_HOME: join(root, "cache"), NODE_COMPILE_CACHE: join(root, "node"),
				BUN_RUNTIME_TRANSPILER_CACHE_PATH: join(root, "bun"),
				OMO_CODING_AGENT_DIR: join(root, "agent"), SENPI_CODING_AGENT_DIR: join(root, "agent"),
				ZGW_MANAGED_NATIVE_CHILD: "1", ZGW_MANAGED_NATIVE_DIST: dist,
			},
			stdout: "pipe", stderr: "pipe", timeout: 90_000,
		});
		try {
			// When: the fixture runs in its own process, with no suite-wide HOME/fetch mutation.
			const [exit, stdout, stderr] = await Promise.all([
				child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
			]);
			console.log(stdout);
			// Then: every native assertion must pass; subprocess failures remain visible.
			expect(exit, stderr).toBe(0);
		} finally {
			child.kill();
			await child.exited;
		}
	} finally {
		console.log("MANAGED_NATIVE_OWNED_ROOT_CLEANUP", root);
		if (process.platform === "darwin") {
			const cleanup = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
			const [exit, stderr] = await Promise.all([cleanup.exited, new Response(cleanup.stderr).text()]);
			expect(exit, stderr).toBe(0);
		} else {
			// Linux contract CI has no macOS Trash; this root was created by this test.
			rmSync(root, { recursive: true });
		}
	}
}, 120_000);
