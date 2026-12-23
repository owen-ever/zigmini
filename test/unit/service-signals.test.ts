import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isolatedBridgeEnvironment, waitForLine, within } from "../contract/harness.ts";
import { startGateway } from "./setup-page-route.guards.ts";

// launchd starts a service again only after an exit other than 0 (KeepAlive SuccessfulExit=false), so a gateway or bridge
// that some program ends with a signal must not report a clean exit. Real processes on isolated homes, never launchd.

const ROOT = join(import.meta.dir, "../..");

for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130]] as const) {
	test(`a gateway ended by ${signal} exits with ${code}`, async () => {
		const gateway = await startGateway(join(ROOT, "src/main.ts"));
		try {
			expect(await gateway.kill(signal)).toBe(code);
		} finally {
			await gateway.stop();
		}
	}, 120_000);

	test(`a bridge ended by ${signal} exits with ${code}`, async () => {
		const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-signal-bridge-")));
		const socket = join(home, "run", "omo-rpc.sock");
		const engine = join(home, "fake-omo");
		writeFileSync(engine, `#!/bin/sh\n: > "${socket}"\nexec sleep 120\n`);
		chmodSync(engine, 0o700);
		const proc = Bun.spawn([process.execPath, join(ROOT, "host/omo-bridge/bridge.ts")], {
			env: { ...isolatedBridgeEnvironment(process.env), HOME: home, ZGW_HOME: home, ZIGMINI_HOME: home, ZGW_OMO_BIN: engine,
				ZGW_OMO_SOCKET: socket, ZGW_OMO_AGENT_DIR: join(home, "agent"), ZGW_OMO_PORT: "0" },
			stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		const monitor = waitForLine(proc, /omo bridge: ws:/, "signal test bridge", 30_000, () => {});
		try {
			await monitor.ready;
			proc.kill(signal);
			expect(await within(proc.exited, "signal test bridge exit", 30_000)).toBe(code);
		} finally {
			proc.kill("SIGKILL");
			await proc.exited;
			await monitor.drained.catch(() => {});
			rmSync(home, { recursive: true, force: true });
		}
	}, 90_000);
}
