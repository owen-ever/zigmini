import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { engine } from "../../src/engine/index.ts";
import { runtimeHome } from "../../src/runtime/paths.ts";
import { nativeExtension } from "../fixtures/agent-collaboration-extension-native.ts";

test("actual main and agent native execute use trusted per-invocation identity", async () => {
	if (process.env.ZGW_EXTENSION_NATIVE_CHILD === "1") {
		const dist = process.env.ZGW_EXTENSION_NATIVE_DIST, root = process.env.ZIGMINI_HOME;
		if (!dist || !root) throw new Error("extension_native_isolation_required");
		// Given/When: production registration executes inside an actual scripted native session.
		const report = await nativeExtension(dist, join(root, "native"));
		// Then: native identities are observed with no model/network inference.
		expect(report.networkAttempts).toBe(0);
		console.log(`EXTENSION_NATIVE_JSON ${JSON.stringify(report)}`);
		return;
	}
	// Given: the supported installed candidate, before HOME isolation.
	const dist = dirname(Bun.resolveSync("@code-yeongyu/senpi", realpathSync(engine.binPath(runtimeHome()))));
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-extension-native.")));
	try {
		const child = Bun.spawn([process.execPath, "test", import.meta.path], { env: {
			PATH: process.env.PATH, USER: process.env.USER, LOGNAME: process.env.LOGNAME, SHELL: process.env.SHELL,
			HOME: root, TMPDIR: root, LANG: "en_US.UTF-8", ZIGMINI_HOME: root, ZGW_HOME: root,
			XDG_CACHE_HOME: join(root, "cache"), NODE_COMPILE_CACHE: join(root, "node"), BUN_RUNTIME_TRANSPILER_CACHE_PATH: join(root, "bun"),
			OMO_CODING_AGENT_DIR: join(root, "agent"), SENPI_CODING_AGENT_DIR: join(root, "agent"),
			ZGW_EXTENSION_NATIVE_CHILD: "1", ZGW_EXTENSION_NATIVE_DIST: dist,
		}, stdout: "pipe", stderr: "pipe", timeout: 90000 });
		try {
			// When: the fixture runs with no inherited production identity or credentials.
			const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
			console.log(stdout);
			// Then: a failure remains a failure, including stderr and real native frames.
			expect(exit, stderr).toBe(0);
		} finally { child.kill(); await child.exited; }
	} finally {
		console.log("EXTENSION_NATIVE_ROOT_TO_TRASH", root);
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 120000);
