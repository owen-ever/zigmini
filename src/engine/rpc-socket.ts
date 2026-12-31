import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createConnection, Socket } from "node:net";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { ENGINE_PACKAGE } from "./omo-ai.ts";

export interface EngineSocketOptions {
	readonly socketPath: string;
	readonly binary: string;
	readonly agentDir: string;
}

export interface EngineConnection {
	readonly socket: Socket;
	/** The launch of the engine that answered, proven with its key. Null from the native transport fixture, which proves nothing. */
	readonly launchId: string | null;
}

/** The node_modules folder of the engine that `binary` starts. */
function engineModules(binary: string): string {
	return dirname(dirname(dirname(realpathSync(binary))));
}

/** A package.json, or null when the file is not there. A file that is there but cannot be read is an error. */
function manifest(path: string): { readonly name?: unknown; readonly exports?: Record<string, unknown> } | null {
	try {
		return JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

/**
 * The authentication module the engine names (engine 5.1.188 port). Its senpi is one bundle and exports the dial at
 * `@code-yeongyu/senpi/rpc-protocol`; 5.1.79 (the previous pin, which runs beside it during an update and after a failed
 * one) states no such export and has `legacy`. An engine with neither is refused: the plain connection it got before hid
 * the missing module behind a later, unrelated failure. Null only when `binary` is not the omo-ai package's own launcher:
 * the bridge tests' native transport fixture, which speaks plain RPC. Pre-auth engines no longer run: the gateway starts
 * only its pinned engines, and the schema guard keeps an older engine's bridge down.
 */
export function engineAuthModule(binary: string, modules: string, legacy: string): string | null {
	if (manifest(join(dirname(dirname(realpathSync(binary))), "package.json"))?.name !== ENGINE_PACKAGE) return null;
	const senpi = join(modules, "@code-yeongyu/senpi");
	const entry = manifest(join(senpi, "package.json"))?.exports?.["./rpc-protocol"];
	const stated = typeof entry === "object" && entry !== null ? (entry as { readonly import?: unknown }).import : entry;
	const path = typeof stated === "string" ? join(senpi, stated) : legacy;
	if (!existsSync(path)) throw new Error("engine_rpc_auth_module_missing");
	return path;
}

/**
 * Use the selected engine's key-record validation and challenge-response implementation. On Windows (improvement 700) it also turns
 * the socket path into the host's named pipe, with the secret the host left in `<socket>.secret`.
 */
export async function connectEngine(options: EngineSocketOptions): Promise<EngineConnection> {
	const modules = engineModules(options.binary);
	const authPath = join(modules, "@code-yeongyu/senpi/dist/modes/rpc/rpc-auth-client.js");
	const selected = engineAuthModule(options.binary, modules, authPath);
	if (selected !== null) {
		const auth: { readonly connectAuthenticatedRpcSocket?: unknown } = await import(pathToFileURL(selected).href);
		if (typeof auth.connectAuthenticatedRpcSocket !== "function") {
			throw new Error("engine_rpc_auth_module_invalid");
		}
		const result: unknown = await auth.connectAuthenticatedRpcSocket(options.socketPath, undefined, { keyRoot: options.agentDir });
		if (typeof result !== "object" || result === null || !("socket" in result) || !(result.socket instanceof Socket)) {
			throw new Error("engine_rpc_auth_socket_invalid");
		}
		const { protocol } = result as { readonly protocol?: { readonly data?: { readonly auth?: { readonly launch_id?: unknown } } } };
		const launchId = protocol?.data?.auth?.launch_id;
		return { socket: result.socket, launchId: typeof launchId === "string" ? launchId : null };
	}
	// The native transport fixture is no engine package and speaks plain RPC.
	const socket = await new Promise<Socket>((resolve, reject) => {
		const socket = createConnection(options.socketPath);
		socket.once("error", reject);
		socket.once("connect", () => {
			socket.off("error", reject);
			resolve(socket);
		});
	});
	return { socket, launchId: null };
}

export async function connectEngineSocket(options: EngineSocketOptions): Promise<Socket> {
	return (await connectEngine(options)).socket;
}
