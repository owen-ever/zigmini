import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as Rpc from "../../src/engine/rpc-socket.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Modules = typeof Rpc;

/**
 * Engine 5.1.188 port: the engine folder shapes. `legacy` is 5.1.79 (senpi states no rpc-protocol export and ships
 * dist/modes/rpc/rpc-auth-client.js), `bundle` is 5.1.188 (only the bundle, named by the public export), `none` is an engine
 * package with neither, `native` is the bridge tests' plain launcher outside any engine package.
 */
type Shape = "legacy" | "bundle" | "none" | "native";
const LEGACY_CLIENT_MODULE = "dist/modes/rpc/rpc-auth-client.js";
const BUNDLE_CLIENT_MODULE = "dist/bundle/rpc-protocol.js";

function writeFile(path: string, text: string): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, text);
}

async function fixture(body: string | null, run: (options: Rpc.EngineSocketOptions, accepted: () => number) => Promise<void>, shape: Shape = "legacy"): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-auth-"));
	const modules = join(root, "node_modules");
	const binary = join(modules, ".bin/omo");
	const senpi = join(modules, "@code-yeongyu/senpi");
	const agentDir = join(root, "separate-agent");
	if (shape === "native") writeFile(binary, "");
	else {
		writeFile(join(modules, "omo-ai/bin/omo.js"), "");
		writeFile(join(modules, "omo-ai/package.json"), JSON.stringify({ name: "omo-ai", bin: { omo: "bin/omo.js" } }));
		mkdirSync(dirname(binary), { recursive: true });
		symlinkSync("../omo-ai/bin/omo.js", binary);
		const exports = { ".": { import: "./dist/index.js" }, ...(shape === "bundle" ? { "./rpc-protocol": { types: "./dist/contracts/rpc-protocol.d.ts", import: `./${BUNDLE_CLIENT_MODULE}` } } : {}) };
		writeFile(join(senpi, "package.json"), JSON.stringify({ name: "@code-yeongyu/senpi", exports }));
	}
	if (body !== null) writeFile(join(senpi, shape === "bundle" ? BUNDLE_CLIENT_MODULE : LEGACY_CLIENT_MODULE), body.replaceAll("EXPECTED_AGENT", JSON.stringify(agentDir)));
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
		name: "native-transport-fixture-outside-an-engine-package-keeps-its-real-socket",
		run: (m) => fixture(null, async (options) => {
			const socket = await m.connectEngineSocket(options);
			try {
				const received = once(socket, "data", { signal: AbortSignal.timeout(2000) });
				socket.write("legacy");
				const [data] = await received;
				strictEqual(String(data), "legacy");
			} finally { socket.destroy(); }
		}, "native"),
	},
	{
		name: "engine-5188-bundle-dials-through-the-public-rpc-protocol-export",
		run: (m) => fixture(AUTHENTICATED, async (options) => {
			const socket = await m.connectEngineSocket(options);
			try {
				const [data] = await once(socket, "data", { signal: AbortSignal.timeout(2000) });
				strictEqual(String(data), "proof:");
			} finally { socket.destroy(); }
		}, "bundle"),
	},
	{
		name: "engine-5188-an-engine-with-neither-auth-module-is-refused-without-a-connection",
		run: (m) => fixture(null, async (options, accepted) => {
			await rejects(m.connectEngineSocket(options), { message: "engine_rpc_auth_module_missing" });
			strictEqual(accepted(), 0);
		}, "none"),
	},
	{
		name: "engine-5188-a-stated-export-whose-file-is-gone-is-refused-and-never-falls-back-to-the-old-path",
		run: (m) => fixture(AUTHENTICATED, async (options, accepted) => {
			const modules = dirname(dirname(options.binary));
			rmSync(join(modules, "@code-yeongyu/senpi", BUNDLE_CLIENT_MODULE));
			writeFile(join(modules, "@code-yeongyu/senpi", LEGACY_CLIENT_MODULE), AUTHENTICATED.replaceAll("EXPECTED_AGENT", JSON.stringify(options.agentDir)));
			await rejects(m.connectEngineSocket(options), { message: "engine_rpc_auth_module_missing" });
			strictEqual(accepted(), 0);
		}, "bundle"),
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
	{
		name: "bug-984-a-connection-names-the-launch-the-engine-proved-and-null-without-one",
		run: async (m) => {
			const launches: (string | null)[] = [];
			const dial = (body: string | null, shape: Shape) => fixture(body, async (options) => {
				const { socket, launchId } = await m.connectEngine(options);
				socket.destroy();
				launches.push(launchId);
			}, shape);
			for (const data of ['{ auth: { launch_id: "launch-1" } }', "{ auth: { launch_id: 7 } }", "{ auth: {} }", "{}", "undefined"]) {
				await dial(AUTHENTICATED.replace("{ success: true }", `{ success: true, data: ${data} }`), "bundle");
			}
			await dial(AUTHENTICATED.replace(", protocol: { success: true }", ""), "legacy");
			await dial(null, "native");
			deepStrictEqual(launches, ["launch-1", null, null, null, null, null, null]);
		},
	},
	{
		// Improvement 700: Windows has no .bin link, so the bridge names the script itself (engineExecutable).
		name: "windows-the-engine-script-leads-to-the-same-public-module",
		run: (m) => fixture(AUTHENTICATED, async (options) => {
			const socket = await m.connectEngineSocket({ ...options, binary: join(dirname(dirname(options.binary)), "omo-ai/bin/omo.js") });
			try {
				const [data] = await once(socket, "data", { signal: AbortSignal.timeout(2000) });
				strictEqual(String(data), "proof:");
			} finally { socket.destroy(); }
		}, "bundle"),
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/rpc-socket.ts", anchor: "export async function connectEngine(" },
	{ file: "src/engine/rpc-socket.ts", anchor: "export async function connectEngineSocket(" },
	{ file: "src/engine/rpc-socket.ts", anchor: "export function engineAuthModule(" },
	{ file: "src/engine/rpc-socket.ts", anchor: "function manifest(" },
];

export const load = async (src: string): Promise<Modules> => await import(join(src, "engine/rpc-socket.ts"));
