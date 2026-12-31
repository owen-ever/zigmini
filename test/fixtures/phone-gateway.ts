import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { type AddressInfo, connect as connectTcp, createServer } from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { connect, createServer as createTlsServer } from "node:tls";
import type { Subprocess } from "bun";
import { type AppIdentity, appIdentity } from "../../src/app-tls.ts";
import { APP_DEVICE_NAME, hashSecret, newDeviceCredentials } from "../../src/devices.ts";
import { isPrivateIPv4 } from "../../src/enroll.ts";
import { Store } from "../../src/store.ts";
import { testTrashEnv } from "./owned-temp.ts";

const ROOT = join(import.meta.dir, "../..");
export const APP_UA = "zigmini-android/0.9.0 (Android 16; Phone gateway test)";
export const TAILSCALE_NAME = "mac.example.net";

/** This machine's own address in its network, or null when it has none (the loopback address then stands in for it). */
export const OWN_ADDRESS = Object.values(networkInterfaces()).flatMap((list) => list ?? [])
	.find(({ family, internal, address }) => family === "IPv4" && !internal && isPrivateIPv4(address))?.address ?? null;

function freePort(...exclude: number[]): number {
	for (;;) {
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
		const port = server.port as number;
		server.stop(true);
		if (!exclude.includes(port)) return port;
	}
}

export interface PhoneGateway {
	readonly home: string;
	readonly web: string;
	readonly plainPort: number;
	readonly tlsPort: number;
	/** The credential of a phone enrolled on the plain port before this version. */
	readonly oldPhone: string;
	/** Resolves once the gateway has written `text` to its log since the last start. */
	logged(text: string): Promise<void>;
	/** TCP ports this gateway listens on, as the system sees them. */
	listening(): number[];
	start(env?: Record<string, string | undefined>): Promise<void>;
	stop(): Promise<void>;
	remove(): Promise<void>;
}

/** An isolated home with free ports; `start` runs the real gateway on it, again after `stop`. No bridge runs behind it. */
export function phoneGateway(access: unknown): PhoneGateway {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-phone-gateway-")));
	const home = join(root, "home");
	const data = join(home, "data");
	const bin = join(root, "tailscale", "bin");
	for (const dir of [join(home, "secrets"), bin]) mkdirSync(dir, { recursive: true });
	writeFileSync(join(home, "secrets", "omo-ws-token"), "phone-gateway-test\n", { mode: 0o600 });
	writeFileSync(join(bin, "tailscale"), `#!/bin/sh\nprintf '%s' '${JSON.stringify({ BackendState: "Running", Self: { DNSName: `${TAILSCALE_NAME}.` } })}'\n`);
	chmodSync(join(bin, "tailscale"), 0o755);
	const cred = newDeviceCredentials();
	const store = new Store(data);
	store.addDevice({ id: cred.id, name: APP_DEVICE_NAME, model: null, secretHash: hashSecret(cred.secret), code: cred.code, encrypted: false, replaces: null, now: Date.now() });
	store.close();
	const webPort = freePort();
	const plainPort = freePort(webPort);
	const tlsPort = freePort(webPort, plainPort);
	if (access !== undefined) writeFileSync(join(home, "access.json"), JSON.stringify(typeof access === "function" ? access(plainPort) : access));
	let output = "";
	let written = () => {};
	let proc: Subprocess<"ignore", "pipe", "pipe"> | null = null;
	const stop = async () => {
		proc?.kill("SIGTERM");
		await proc?.exited;
		proc = null;
	};
	return {
		home, web: `http://127.0.0.1:${webPort}`, plainPort, tlsPort, oldPhone: `${cred.id}.${cred.secret}`,
		logged: async (text) => {
			const late = Promise.withResolvers<never>();
			const timer = setTimeout(() => late.reject(new Error(`not logged: ${text}\n${output}`)), 10_000);
			try {
				while (!output.includes(text)) await Promise.race([late.promise, new Promise<void>((resolve) => { written = resolve; })]);
			} finally {
				clearTimeout(timer);
			}
		},
		listening: () => {
			const out = Bun.spawnSync(["/usr/sbin/lsof", "-nP", "-a", "-p", String(proc!.pid), "-iTCP", "-sTCP:LISTEN", "-Fn"], { stdout: "pipe", stderr: "ignore" }).stdout.toString();
			return [...new Set([...out.matchAll(/^n.*:(\d+)$/gm)].map((m) => Number(m[1])))].sort((a, b) => a - b);
		},
		start: async (env = {}) => {
			output = "";
			const started = Bun.spawn([process.execPath, join(ROOT, "src/main.ts")], {
				cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe",
				env: {
					PATH: `${bin}:/usr/bin:/bin`, HOME: root, TMPDIR: process.env.TMPDIR ?? tmpdir(), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_DATA_DIR: data,
					ZGW_TAILSCALE_ROOT: join(root, "tailscale"), ZGW_PORT: String(webPort), ZGW_LAN_PORT: String(plainPort), ZGW_LAN_TLS_PORT: String(tlsPort),
					ZGW_OMO_URL: `ws://127.0.0.1:${freePort(webPort, plainPort, tlsPort)}`, ZGW_HEAVY_SLOTS: "off", ZGW_REMINDER_TICK_MS: "3600000",
					...testTrashEnv(join(root, "test-trash")), ...env,
				},
			});
			proc = started;
			const ready = Promise.withResolvers<void>();
			const read = async (stream: ReadableStream<Uint8Array>) => {
				const decoder = new TextDecoder();
				for await (const chunk of stream) {
					output += decoder.decode(chunk, { stream: true });
					written();
					if (output.includes("zigmini-gateway listening")) ready.resolve();
				}
			};
			void read(started.stdout);
			void read(started.stderr);
			void started.exited.then((code) => ready.reject(new Error(`gateway exited ${code}: ${output}`)));
			const timer = setTimeout(() => ready.reject(new Error(`gateway did not start: ${output}`)), 15_000);
			await ready.promise.finally(() => clearTimeout(timer));
		},
		stop,
		remove: async () => {
			await stop();
			rmSync(root, { recursive: true, force: true });
		},
	};
}

/** The TLS options of a client that trusts only the certificate this gateway saved. */
export function trust(gateway: Pick<PhoneGateway, "home">): { ca: string; checkServerIdentity: () => undefined } {
	const { cert } = JSON.parse(readFileSync(join(gateway.home, "secrets", "app-tls.json"), "utf8")) as { cert: string };
	return { ca: cert, checkServerIdentity: () => undefined };
}

/** The certificate of the proxy in front of the owner's domain. No authority knows it: a gateway that checks this domain runs with NODE_TLS_REJECT_UNAUTHORIZED=0. */
export function proxyIdentity(gateway: Pick<PhoneGateway, "home">): AppIdentity {
	return appIdentity(join(dirname(gateway.home), "proxy"));
}

/** The owner's reverse proxy as if on another device: https in front, and http to the app port at this machine's address in its network. */
export async function reverseProxy(gateway: Pick<PhoneGateway, "home" | "plainPort">): Promise<{ url: string; close(): void }> {
	const { key, cert } = proxyIdentity(gateway);
	const server = createTlsServer({ key, cert }, (outside) => {
		const inside = connectTcp(gateway.plainPort, OWN_ADDRESS ?? "127.0.0.1");
		for (const [from, to] of [[outside, inside], [inside, outside]] as const) {
			from.on("error", () => to.destroy());
			from.pipe(to);
		}
	});
	await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
	return { url: `https://localhost:${(server.address() as AddressInfo).port}`, close: () => { server.close(); } };
}

/**
 * A local port that leads to the encrypted port and checks its certificate on the way: Bun's WebSocket client takes no identity check of
 * its own, and this certificate names no host.
 */
export async function tunnel(gateway: Pick<PhoneGateway, "home" | "tlsPort">): Promise<{ port: number; close(): void }> {
	const server = createServer((local) => {
		const remote = connect({ host: OWN_ADDRESS ?? "127.0.0.1", port: gateway.tlsPort, ...trust(gateway) });
		for (const [from, to] of [[local, remote], [remote, local]] as const) {
			from.on("error", () => to.destroy());
			from.pipe(to);
		}
	});
	await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
	return { port: (server.address() as AddressInfo).port, close: () => { server.close(); } };
}
