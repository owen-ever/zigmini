import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Harness } from "./harness.ts";
import { isolatedBridgeEnvironment, startHarness } from "./harness.ts";

const PROBE_PATH = new URL("../fixtures/rpc-probe.ts", import.meta.url).pathname;
const CONTROL = {
	SENPI_RPC_HOST_WATCH_PPID: "1",
	PI_RPC_HOST_SCRATCH_DIR: "/task-owned/scratch",
	OMO_RPC_HOST_PUBLIC_SOCKET: "/task-owned/public.sock",
	SENPI_RPC_SOCKET_SECRET_FILE: "/task-owned/secret",
	SENPI_RPC_SESSION_IDLE_EVICTION_MS: "1",
	ZGW_TASK_OWNED_MARKER: "control-visible",
} as const;

let h: Harness;
beforeAll(async () => {
	h = await startHarness({ extensions: [PROBE_PATH], inheritedEnv: { ...process.env, ...CONTROL } });
	await h.omo.command("set_client_info", { width: 100, capabilities: ["extension_events"] });
}, 120_000);
afterAll(async () => h?.stop(), 180_000);

describe("contract harness environment isolation", () => {
	test("scrubs inherited RPC host/socket/session controls without mutating or hiding unrelated values", async () => {
		const synthetic = isolatedBridgeEnvironment(CONTROL);
		expect(synthetic).toEqual({ ZGW_TASK_OWNED_MARKER: "control-visible" });
		expect(CONTROL.SENPI_RPC_HOST_WATCH_PPID).toBe("1");

		const opened = await h.omo.command<{ sessionId: string }>("open_session", { kind: "worker", cwd: h.workDir, auto_title: false });
		const observed = await h.omo.command<Record<string, string | null>>("extension_request", {
			sessionId: opened.sessionId,
			name: "zgw.contract.environment",
			data: { names: Object.keys(CONTROL) },
		});
		expect(observed).toEqual({
			SENPI_RPC_HOST_WATCH_PPID: null,
			PI_RPC_HOST_SCRATCH_DIR: null,
			OMO_RPC_HOST_PUBLIC_SOCKET: null,
			SENPI_RPC_SOCKET_SECRET_FILE: null,
			SENPI_RPC_SESSION_IDLE_EVICTION_MS: null,
			ZGW_TASK_OWNED_MARKER: "control-visible",
		});
		expect(process.env.ZGW_TASK_OWNED_MARKER).toBeUndefined();
	});
});
