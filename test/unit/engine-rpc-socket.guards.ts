import { rejects, strictEqual } from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as Rpc from "../../src/engine/rpc-socket.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsConnect from "./windows-connect.guards.ts";

type Modules = typeof Rpc;

async function fixture(body: string | null, run: (options: Rpc.EngineSocketOptions, accepted: () => number) => Promise<void>): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-auth-"));
	const modules = join(root, "node_modules");
	const binary = join(modules, ".bin/omo");
	const entry = join(modules, "omo-ai/bin/omo.js");
	mkdirSync(dirname(entry), { recursive: true });
	mkdirSync(dirname(binary), { recursive: true });
	writeFileSync(entry, "");
	symlinkSync("../omo-ai/bin/omo.js", binary);
	const agentDir = join(root, "separate-agent");
	if (body !== null) {
		const auth = join(modules, "@code-yeongyu/senpi/dist/modes/rpc/rpc-auth-client.js");
		mkdirSync(dirname(auth), { recursive: true });
		writeFileSync(auth, body.replaceAll("EXPECTED_AGENT", JSON.stringify(agentDir)));
	}
	const socketPath = join(root, "rpc.sock");
	const peers = new Set<Socket>();
	let connections = 0;
	const server = createServer((peer) => {
		connections++;
		peers.add(peer);
		peer.on("data", (data) => peer.write(data));
		peer.on("close", () => peers.delete(peer));
	});
	const listening = once(server, "listening");
	server.listen(socketPath);
	await listening;
	try {
		await run({ socketPath, binary, agentDir }, () => connections);
	} finally {
		for (const peer of peers) peer.destroy();
		await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
		rmSync(root, { recursive: true, force: true });
	}
}

const AUTHENTICATED = `
import { createConnection } from "node:net";
import { once } from "node:events";
export async function connectAuthenticatedRpcSocket(path, first, options) {
	if (options.keyRoot !== EXPECTED_AGENT) throw new Error("wrong_key_root");
	const socket = createConnection(path);
	await once(socket, "connect");
	socket.write("proof:");
	return { socket, protocol: { success: true } };
}`;

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "legacy-engine-without-auth-module-keeps-its-real-socket",
		run: (m) => fixture(null, async (options) => {
			const socket = await m.connectEngineSocket(options);
			try {
				const received = once(socket, "data", { signal: AbortSignal.timeout(2000) });
				socket.write("legacy");
				const [data] = await received;
				strictEqual(String(data), "legacy");
			} finally { socket.destroy(); }
		}),
	},
	{
		name: "selected-engine-delegates-auth-with-the-explicit-agent-root",
		run: (m) => fixture(AUTHENTICATED, async (options) => {
			const socket = await m.connectEngineSocket(options);
			try {
				const received = once(socket, "data", { signal: AbortSignal.timeout(2000) });
				const [data] = await received;
				strictEqual(String(data), "proof:");
			} finally { socket.destroy(); }
		}),
	},
	{
		name: "authentication-refusal-never-opens-a-raw-fallback-connection",
		run: (m) => fixture('export async function connectAuthenticatedRpcSocket() { throw Object.assign(new Error("auth_failed"), {code:"auth_failed"}); }', async (options, accepted) => {
			await rejects(m.connectEngineSocket(options), { message: "auth_failed", code: "auth_failed" });
			strictEqual(accepted(), 0);
		}),
	},
	{
		name: "invalid-auth-module-is-not-treated-as-a-legacy-engine",
		run: (m) => fixture("export const connectAuthenticatedRpcSocket = 7;", async (options, accepted) => {
			await rejects(m.connectEngineSocket(options), { message: "engine_rpc_auth_module_invalid" });
			strictEqual(accepted(), 0);
		}),
	},
	{
		name: "invalid-auth-result-is-not-forwarded-as-a-socket",
		run: async (m) => {
			for (const result of ["null", "7", "{}", "{socket:{}}"]) {
				await fixture(`export async function connectAuthenticatedRpcSocket() { return ${result}; }`, async (options, accepted) => {
					await rejects(m.connectEngineSocket(options), { message: "engine_rpc_auth_socket_invalid" });
					strictEqual(accepted(), 0);
				});
			}
		},
	},
	...borrowed(windowsConnect, (rpc: Modules) => ({ rpc }),
		"windows-connects-through-the-engine-client-with-the-agent-key-root",
		"windows-refuses-a-missing-or-invalid-engine-client-without-a-raw-connection"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/rpc-socket.ts", anchor: "export async function connectEngineSocket(" },
];

export const load = async (src: string): Promise<Modules> => await import(join(src, "engine/rpc-socket.ts"));
