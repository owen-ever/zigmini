import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { candidateExecutable } from "../../src/engine/install.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";
import { createQ03Relay } from "../fixtures/attachments/runtime/live-q03-relay.ts";
import q03HostNetworkProbe from "../fixtures/attachments/runtime/q03-host-network-probe.ts";

function ipv4(value: string): number {
	const parts = value.split(".").map(Number);
	if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
		throw new Error("invalid_ipv4");
	}
	return parts.reduce((result, part) => ((result << 8) | part) >>> 0, 0);
}

async function listen(server: Server, address: string | { readonly host: string; readonly port: number }): Promise<void> {
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		const ready = () => { server.off("error", reject); resolve(); };
		if (typeof address === "string") server.listen(address, ready);
		else server.listen(address, ready);
	});
}

async function close(server: Server): Promise<void> {
	if (!server.listening) return;
	await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

test("Q03 host network sandbox permits only its owned endpoints", async () => {
	const candidate = process.env.ATTACHMENT_Q03_ENGINE_ROOT;
	if (!candidate) throw new Error("candidate_engine_required");
	const target = ipv4("198.51.100.1");
	for (const entries of Object.values(networkInterfaces())) {
		for (const entry of entries ?? []) {
			if (entry.family !== "IPv4") continue;
			const mask = ipv4(entry.netmask);
			if ((ipv4(entry.address) & mask) === (target & mask)) throw new Error("test_destination_on_link");
		}
	}
	const home = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "q03-host-net-")));
	const engine = join(temp, "engine");
	const authPath = join(temp, "synthetic-auth.json");
	const now = Date.now();
	writeFileSync(authPath, JSON.stringify({ "anthropic-subscription": {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
		expires: 4_102_444_800_000,
		accounts: [{ name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 3_600_000 }],
	} }));
	const relay = createQ03Relay(async () => { throw new Error("unexpected_model_call"); }, "synthetic-access");
	const sockets = Array.from({ length: 4 }, () => createServer((socket) => socket.destroy()));
	const [allowedTcp, deniedTcp, allowedUnix, deniedUnix] = sockets;
	if (!allowedTcp || !deniedTcp || !allowedUnix || !deniedUnix) throw new Error("probe_servers_missing");
	const trash = async (path: string) => renameSync(path, join(home, ".Trash", `${basename(path)}-${Date.now()}`));
	let server: Awaited<ReturnType<typeof startInboxServer>> | undefined;
	try {
		await listen(allowedTcp, { host: "127.0.0.1", port: 0 });
		await listen(deniedTcp, { host: "127.0.0.1", port: 0 });
		const allowedAddress = allowedTcp.address(), deniedAddress = deniedTcp.address();
		if (!allowedAddress || typeof allowedAddress === "string" || !deniedAddress || typeof deniedAddress === "string") {
			throw new Error("probe_ports_missing");
		}
		const outside = join(temp, "outside.sock");
		await listen(deniedUnix, outside);
		cpSync(candidate, engine, { recursive: true, verbatimSymlinks: true });
		server = await startInboxServer({
			omoBin: candidateExecutable(engine),
			cleanupRoot: trash,
			q03: {
				candidateRoot: engine, authPath, relayOrigin: relay.origin, protectedHome: home,
				hostNetworkSandbox: { allowedTcpPort: allowedAddress.port },
			},
			extensions: [new URL("../fixtures/attachments/runtime/q03-host-network-probe.ts", import.meta.url).pathname],
		});
		const inside = join(server.harness.workDir, "inside.sock");
		await listen(allowedUnix, inside);
		const input = {
			allowedPort: allowedAddress.port, deniedPort: deniedAddress.port,
			allowedSocket: inside, deniedSocket: outside,
		};
		let control: ((input: unknown) => unknown) | undefined;
		q03HostNetworkProbe({ rpc: { handle(_name, callback) { control = callback; } } });
		if (!control) throw new Error("probe_handler_missing");
		const baseline = control(input);
		if (baseline === null || typeof baseline !== "object") throw new Error("probe_baseline_invalid");
		expect(baseline).toMatchObject({ allowedTcp: 0, deniedTcp: 0, allowedUnix: 0, deniedUnix: 0 });
		expect([51, 65]).toContain(Reflect.get(baseline, "externalTcp"));
		const opened = await server.harness.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: server.mainPath, cwd: server.harness.workDir,
		});
		try {
			const result = await server.harness.omo.command<{
				allowedTcp: number; deniedTcp: number; allowedUnix: number; deniedUnix: number; externalTcp: number;
			}>("extension_request", { sessionId: opened.sessionId, name: "q03.host-network", data: input });
			expect(result).toEqual({ allowedTcp: 0, deniedTcp: 1, allowedUnix: 0, deniedUnix: 1, externalTcp: 1 });
			const security = await server.harness.omo.command<{
				own: number; ownStart: number | null; hostPid: number; foreign: number; badToken: number; badArgs: number;
			}>("extension_request", {
				sessionId: opened.sessionId, name: "q03.ps-security", data: { foreignPid: process.pid },
			});
			expect(security).toMatchObject({ own: 0, foreign: 2, badToken: 2, badArgs: 2 });
			expect(Number.isSafeInteger(security.hostPid)).toBe(true);
			const ps = Bun.spawn(["/bin/ps", "-o", "lstart=", "-p", String(security.hostPid)], {
				stdin: "ignore", stdout: "pipe", stderr: "pipe",
				env: { HOME: home, PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", TZ: "UTC" },
				signal: AbortSignal.timeout(5000),
			});
			const [psExit, psOutput, psError] = await Promise.all([
				ps.exited, new Response(ps.stdout).text(), new Response(ps.stderr).text(),
			]);
			expect({ exit: psExit, error: psError }).toEqual({ exit: 0, error: "" });
			expect(security.ownStart).toBe(Date.parse(`${psOutput.trim()} UTC`));
		} finally {
			await server.harness.omo.command("close_session", { sessionId: opened.sessionId });
		}
		expect(relay.used).toBe(0);
	} finally {
		const errors: unknown[] = [];
		for (const socket of sockets) {
			try { await close(socket); } catch (error) { errors.push(error); }
		}
		try { await server?.stop(); } catch (error) { errors.push(error); }
		try { relay.close(); } catch (error) { errors.push(error); }
		try { await trash(temp); } catch (error) { errors.push(error); }
		if (errors.length) throw new AggregateError(errors, "q03_host_network_cleanup_failed");
	}
}, 120_000);
