/**
 * Agent isolation todo 20 (verifier V20-1, operator decision 2026-12-01): a real isolated gateway answers both listeners and the web socket only
 * under a name this Mac already answers to. A name that resolves here but is not one of them (DNS rebinding, a loopback alias an agent's
 * browser could use) gets 403 forbidden_host and no page. The names the in-repo clients use keep working with no new setup: 127.0.0.1 and
 * localhost (CLI, bridge, web), this Mac's interface address (the phone on home Wi-Fi or Tailscale), access.json's host (the owner's domain
 * behind a proxy), and enrollment of an app.
 */
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { startHarness, waitForLine, within } from "./harness.ts";

const ROOT = join(import.meta.dir, "../..");
const ALIAS = "gw-alias.example";
const DOMAIN = "gw.example.net";

function isolatedPort(exclude?: number): number {
	for (let port = 18661; port <= 18690; port++) {
		if (port === exclude) continue;
		try {
			const probe = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() });
			probe.stop(true);
			return port;
		} catch (error) {
			if (!(error instanceof Error) || !("code" in error) || error.code !== "EADDRINUSE") throw error;
		}
	}
	throw new Error("gateway_host_contract_ports_unavailable");
}

/** One request to 127.0.0.1:<port> that carries `host` as its Host header (what a browser sends for a name resolving here). */
function raw(port: number, path: string, host: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
	return new Promise((resolve, reject) => {
		const req = request({ host: "127.0.0.1", port, path, method: "GET", headers: { ...headers, host }, timeout: 10_000 }, (res) => {
			let body = "";
			res.setEncoding("utf8");
			res.on("data", (chunk: string) => { body += chunk; });
			res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
		});
		req.on("upgrade", (res, socket) => { socket.destroy(); resolve({ status: res.statusCode ?? 0, body: "" }); });
		req.on("timeout", () => req.destroy(new Error(`timeout ${host} ${path}`)));
		req.on("error", reject);
		req.end();
	});
}

const lanAddress = (): string | null => {
	for (const entry of Object.values(networkInterfaces()).flat()) {
		if (!entry) continue;
		const { family, internal: loopbackOnly, address } = entry;
		if (family === "IPv4" && !loopbackOnly) return address;
	}
	return null;
};

// Tailscale CLI variants: on PATH (stub), absent (none), at a standard install location under a launchd PATH (launchd, verifier V2-3), a
// wrapper script whose child hangs (hang-wrapper, V2-4), a malformed DNS name (bad-dns, V2-5). The real CLI is never on PATH or in the root.
for (const tailscale of ["stub", "none", "launchd", "hang-wrapper", "bad-dns"] as const) test(`V20-1 (tailscale ${tailscale}): both listeners and the web socket refuse a name that only resolves here; every in-repo client name and the Tailscale name keep working without setup`, async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-gateway-host-")));
	const webPort = isolatedPort();
	const appPort = isolatedPort(webPort);
	const lan = lanAddress();
	// A tailscale CLI stub that reports a running node with a runtime-built *.ts.net name (Tailscale Serve passes that name as Host).
	const tsName = ["gw", crypto.randomUUID().slice(0, 8), "tail0", "ts", "net"].join(".");
	const status = JSON.stringify({ BackendState: "Running", Self: { DNSName: tailscale === "bad-dns" ? "bad host%zz." : `${tsName}.`, TailscaleIPs: [] } });
	const script = tailscale === "hang-wrapper" ? `#!/bin/sh\nsleep 20\necho '${status}'\n` : `#!/bin/sh\necho '${status}'\n`;
	// The stand-in root: with ZGW_TAILSCALE_ROOT the product looks only inside it (a PATH folder in it, or a standard location under it).
	const tsRoot = join(root, "tsroot");
	const tsBin = join(tsRoot, "tsbin");
	mkdirSync(tsBin, { recursive: true });
	mkdirSync(join(tsRoot, "opt/homebrew/bin"), { recursive: true });
	if (tailscale === "launchd") writeFileSync(join(tsRoot, "opt/homebrew/bin/tailscale"), script, { mode: 0o755 });
	else if (tailscale !== "none") writeFileSync(join(tsBin, "tailscale"), script, { mode: 0o755 });
	const path = tailscale === "launchd" ? [dirname(process.execPath), "/usr/bin", "/bin", "/usr/sbin", "/sbin"] : [tsBin, dirname(process.execPath), "/usr/bin", "/bin"];
	let startupMs = 0;
	let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
	let drained: Promise<void> | undefined;
	let harness: Awaited<ReturnType<typeof startHarness>> | undefined;
	const evidence: Record<string, unknown> = {};
	try {
		harness = await startHarness();
		// Given: setup chose the owner's own domain for the app (access.json), as `zigmini setup` writes it.
		mkdirSync(harness.home, { recursive: true });
		writeFileSync(join(harness.home, "access.json"), `${JSON.stringify({ choice: "domain", url: `https://${DOMAIN}` })}\n`);
		const started = performance.now();
		gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
			cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: {
				...process.env, PATH: path.join(":"), ZGW_TAILSCALE_ROOT: tsRoot, HOME: root, ZIGMINI_HOME: harness.home, ZGW_HOME: harness.home,
				ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort),
				ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: harness.url,
				ZGW_OMO_TOKEN_FILE: join(harness.home, "secrets", "omo-ws-token"),
				ZGW_OMO_CWD: harness.workDir, ZGW_OMO_SESSION_DIR: harness.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
				ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
				ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "", ZGW_NOTION_TOKEN_FILE: join(root, "no-notion-token"),
				ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
			},
		});
		const monitor = waitForLine(gateway, /zigmini-gateway listening/, "gateway host contract", 30_000, () => {});
		drained = monitor.drained;
		await monitor.ready;
		startupMs = performance.now() - started;
		const ws = { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64") };
		// When: the same paths are asked under each name.
		const rows: { name: string; port: string; path: string; status: number; page: boolean }[] = [];
		const ask = async (name: string, port: number, path: string, headers: Record<string, string> = {}) => {
			const res = await raw(port, path, name.includes(":") ? name : `${name}:${port}`, headers);
			rows.push({ name: name === lan ? "<lan-address>" : name, port: port === webPort ? "web" : "app", path, status: res.status, page: /<html|<!doctype/i.test(res.body) });
			return res;
		};
		const alias = { webHealth: await ask(ALIAS, webPort, "/api/health"), webPage: await ask(ALIAS, webPort, "/"), webSocket: await ask(ALIAS, webPort, "/ws", ws),
			appPing: await ask(ALIAS, appPort, "/api/enroll/ping"), appSocket: await ask(ALIAS, appPort, "/ws", ws), trailingDotHealth: await ask(`${ALIAS}.`, webPort, "/api/health") };
		const allowed = [
			await ask("127.0.0.1", webPort, "/api/health"), await ask("localhost", webPort, "/api/health"), await ask("127.0.0.1", webPort, "/"),
			await ask("127.0.0.1", appPort, "/api/enroll/ping"), await ask(DOMAIN, appPort, "/api/enroll/ping"), await ask(`${DOMAIN}:443`, appPort, "/api/enroll/ping"),
			...(lan ? [await ask(lan, appPort, "/api/enroll/ping"), await ask(lan, webPort, "/api/health")] : []),
		];
		const socket = await ask("127.0.0.1", webPort, "/ws", ws);
		const viaTailscale = await raw(webPort, "/api/health", tsName);
		rows.push({ name: "<tailscale name>", port: "web", path: "/api/health", status: viaTailscale.status, page: false });
		// And: a phone enrolls through the app port (the pairing flow the app and `zigmini pair` use).
		const { credential } = await enrollDevice(`http://127.0.0.1:${webPort}`, `http://127.0.0.1:${appPort}`, harness.home, "zigmini-android/gateway-host-contract");
		Object.assign(evidence, { tailscale, startupMs: Math.round(startupMs), rows, lanChecked: lan !== null, enrolled: typeof credential === "string" && credential.length > 0, socketStatus: socket.status });
		// Then: every alias request is forbidden_host and carries no page; every client name answers.
		for (const res of Object.values(alias)) {
			expect(res.status).toBe(403);
			expect(res.body === "" || JSON.parse(res.body).error === "forbidden_host").toBe(true);
			expect(/<html|<!doctype/i.test(res.body)).toBe(false);
		}
		for (const res of allowed) expect(res.status).toBe(200);
		expect(socket.status).toBe(101);
		expect(viaTailscale.status).toBe(tailscale === "stub" || tailscale === "launchd" ? 200 : 403);
		// The CLI read before listening is bounded (3 s) even when a wrapper's child keeps its output open for 20 s.
		expect(startupMs).toBeLessThan(12_000);
		expect(typeof credential).toBe("string");
	} finally {
		const out = process.env.ZGW_AGENT_TOOL_EVIDENCE_DIR;
		if (out) {
			mkdirSync(out, { recursive: true });
			writeFileSync(join(out, `gateway-host-contract-${tailscale}.json`), `${JSON.stringify({ test: "test/contract/gateway-host.contract.test.ts", evidence }, null, 2)}\n`);
		}
		const errors: unknown[] = [];
		if (gateway) {
			try {
				if (gateway.exitCode === null) gateway.kill("SIGTERM");
				await within(gateway.exited, "gateway host contract exit", 30_000);
			} catch (error) {
				errors.push(error);
				gateway.kill("SIGKILL");
				await within(gateway.exited, "gateway host contract forced exit", 10_000);
			}
			try { if (drained) await within(drained, "gateway host contract pipes", 10_000); }
			catch (error) { errors.push(error); }
		}
		try { await harness?.stop(); } catch (error) { errors.push(error); }
		const cleanup = Bun.spawn(["python3", join(ROOT, "test/fixtures/owned-processes.py"), root, "--stop"], { cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		await new Response(cleanup.stdout).text();
		const cleanupError = await new Response(cleanup.stderr).text();
		if (await cleanup.exited !== 0) errors.push(new Error(`gateway_host_owned_cleanup_failed:${cleanupError}`));
		if (errors.length === 0) rmSync(root, { recursive: true, force: true });
		if (errors.length) throw new AggregateError(errors, "gateway host contract cleanup failed");
		expect(existsSync(root)).toBe(false);
	}
}, 180_000);
