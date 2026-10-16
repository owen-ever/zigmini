import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { freePort, isolatedBridgeEnvironment, waitForLine, within } from "../contract/harness.ts";
import { connectInboxSocket, type InboxSocket } from "./inbox-server.ts";
import { maintenanceLease } from "../../src/maintenance.ts";

export const MAINTENANCE_ROOT = new URL("../..", import.meta.url).pathname;
export async function maintenanceServer() {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-maintenance-http-")));
	const bridgePort = freePort();
	const controlPort = freePort();
	const webPort = freePort();
	const lanPort = freePort();
	const bridgeUrl = `http://127.0.0.1:${bridgePort}`;
	const url = `http://127.0.0.1:${webPort}`;
	const data = join(home, "data");
	const token = "maintenance-owned-test-secret";
	const procs: { proc: Subprocess<"ignore", "pipe", "pipe">; drained: Promise<void> }[] = [];
	const clients: InboxSocket[] = [];
	const output: string[] = [];
	let stopped = false;
	for (const dir of ["run", "secrets", "sessions", "data"]) mkdirSync(join(home, dir), { recursive: true });
	writeFileSync(join(home, "secrets/omo-ws-token"), token);
	const nativeSource = readFileSync(join(MAINTENANCE_ROOT, "test/fixtures/maintenance-native.ts"), "utf8")
		.replace("#!/usr/bin/env bun", `#!${process.execPath}`);
	for (const version of ["1.0.0", "2.0.0"]) {
		const bin = join(home, "omo", version, "node_modules/.bin");
		mkdirSync(bin, { recursive: true });
		writeFileSync(join(bin, "omo"), nativeSource);
		chmodSync(join(bin, "omo"), 0o700);
	}
	symlinkSync("1.0.0", join(home, "omo/current"));
	const env = { ...isolatedBridgeEnvironment(process.env), HOME: home, ZGW_HOME: home, ZIGMINI_HOME: home,
		ZGW_OMO_BIN: "", ZGW_OMO_AGENT_DIR: join(home, "agent"), ZGW_OMO_SOCKET: join(home, "rpc.sock"),
		ZGW_OMO_PORT: String(bridgePort), ZGW_TEST_CONTROL_PORT: String(controlPort),
		ZGW_PORT: String(webPort), ZGW_HOST: "127.0.0.1", ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort),
		ZGW_DATA_DIR: data, ZGW_TRANSCRIPT_DIR: join(home, "transcripts"), ZGW_MEDIA_DIR: join(home, "media"),
		ZGW_OMO_URL: bridgeUrl.replace("http", "ws"), ZGW_OMO_TOKEN_FILE: join(home, "secrets/omo-ws-token"),
		ZGW_OMO_CWD: home, ZGW_OMO_SESSION_DIR: join(home, "sessions"),
		ZGW_NOTION_TOKEN_FILE: join(home, "no-notion"), ZGW_SCHEDULE_FILE: join(home, "schedule.json"),
		ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "" };
	async function launch(file: string, pattern: RegExp) {
		const proc = Bun.spawn([process.execPath, join(MAINTENANCE_ROOT, file)], {
			cwd: MAINTENANCE_ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		const monitor = waitForLine(proc, pattern, file, 10_000, (line) => output.push(line));
		procs.push({ proc, drained: monitor.drained });
		await monitor.ready;
		return proc;
	}
	async function stop() {
		if (stopped) return;
		stopped = true;
		const errors: unknown[] = [];
		for (const client of clients) { try { await client.close(); } catch (error) { errors.push(error); } }
		for (const { proc, drained } of [...procs].reverse()) {
			if (proc.exitCode === null) proc.kill("SIGTERM");
			try { await within(proc.exited, "maintenance process exit", 10_000); }
			catch (error) { errors.push(error); proc.kill("SIGKILL"); await proc.exited; }
			try { await within(drained, "maintenance child pipe drain", 10_000); }
			catch (error) {
				errors.push(error);
				const pidPath = join(home, "native-fixture.pid");
				if (existsSync(pidPath)) {
					try { process.kill(Number(readFileSync(pidPath, "utf8")), "SIGKILL"); }
					catch (cause) { if (!(cause instanceof Error && "code" in cause && cause.code === "ESRCH")) errors.push(cause); }
				}
				await within(drained, "forced maintenance child drain", 10_000);
			}
		}
		rmSync(home, { recursive: true, force: true });
		console.log("MAINTENANCE_CLEANUP", JSON.stringify({ home, pids: procs.map(({ proc }) => proc.pid), removed: !existsSync(home), errors: errors.length }));
		if (errors.length) throw new AggregateError(errors, output.join("").slice(-4000));
	}
	const request = (path: string, body?: unknown, base = url, headers: Record<string, string> = {}) => fetch(`${base}${path}`, {
		method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${token}`, ...headers },
		...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20_000),
	});
	const control = (path: string, body?: unknown) => request(path, body, `http://127.0.0.1:${controlPort}`);
	const guard = async (body: Record<string, unknown>) => {
		const response = await request("/internal/maintenance", body);
		const value: unknown = await response.json();
		if (!response.ok) throw new Error(`guard:${response.status}:${JSON.stringify(value)}\n${output.join("").slice(-2000)}`);
		return maintenanceLease(value);
	};
	async function connect() {
		const socket = await connectInboxSocket(url.replace("http", "ws") + "/ws");
		clients.push(socket);
		const ready = socket.wait((event) => {
			const value = event.data;
			return typeof value === "object" && value !== null &&
				((event.type === "state.snapshot" && "omo" in value && value.omo === "ready") ||
				(event.type === "omo.status" && "status" in value && value.status === "ready"));
		});
		socket.socket.send(JSON.stringify({ type: "hello", data: { client: "maintenance-test", version: "1" } }));
		await ready;
		return socket;
	}
	try {
		await launch("host/omo-bridge/bridge.ts", /omo bridge: ws:\/\//);
		await launch("test/fixtures/maintenance-gateway.ts", /ZGW_MAINTENANCE_INITIAL_RECOVERY_SETTLED/);
		const socket = await connect();
		return { home, data, token, url, bridgeUrl, lanUrl: `http://127.0.0.1:${lanPort}`,
			socket, connect, request, control, guard, stop, output, env };
	} catch (error) { await stop(); throw error; }
}
