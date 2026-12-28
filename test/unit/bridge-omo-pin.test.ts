import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolatedBridgeEnvironment, within } from "../contract/harness.ts";
import { withoutProductionInstall } from "../fixtures/production-env.ts";

const BRIDGE = new URL("../../host/omo-bridge/bridge.ts", import.meta.url).pathname;

test("bridge without a pinned omo stops with the cause and never runs the omo on PATH", async () => {
	const home = mkdtempSync(join(tmpdir(), "zgw-bridge-unpinned-"));
	try {
		const pathBin = join(home, "path-bin");
		const ran = join(home, "path-omo-ran");
		mkdirSync(pathBin);
		writeFileSync(join(pathBin, "omo"), `#!/bin/sh\ntouch "${ran}"\nexit 1\n`);
		chmodSync(join(pathBin, "omo"), 0o700);
		const proc = Bun.spawn([process.execPath, BRIDGE], {
			// Bug 309: the slot identity of the installed gateway that launched this session must not reach the test bridge.
			env: { ...isolatedBridgeEnvironment(withoutProductionInstall({ ...process.env, ZGW_TAILSCALE_ROOT: undefined, ZGW_RUNTIME_SLOT: "b", ZGW_RUNTIME_ENGINE: "production-engine" })),
				HOME: home, ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_OMO_BIN: "",
				ZGW_OMO_AGENT_DIR: join(home, "agent"), ZGW_OMO_PORT: "0", PATH: `${pathBin}:${process.env.PATH}` },
			stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		const code = await within(proc.exited, "unpinned bridge exit", 10_000);
		const stderr = await new Response(proc.stderr).text();
		expect(code).not.toBe(0);
		expect(stderr).toContain(join(home, "omo", "current", "node_modules", ".bin", "omo"));
		expect(existsSync(ran)).toBe(false);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
