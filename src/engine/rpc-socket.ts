import { existsSync, realpathSync } from "node:fs";
import { createConnection, Socket } from "node:net";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { isWindows } from "../runtime/platform.ts";

export interface EngineSocketOptions {
	readonly socketPath: string;
	readonly binary: string;
	readonly agentDir: string;
}

/** The node_modules folder of the engine that `binary` starts. */
export function engineModules(binary: string): string {
	return dirname(dirname(dirname(realpathSync(binary))));
}

/** Use the selected engine's key-record validation and challenge-response implementation. */
export async function connectEngineSocket(options: EngineSocketOptions, platform: string = process.platform): Promise<Socket> {
	const modules = engineModules(options.binary);
	// Improvement 700: a Windows host listens on a named pipe derived from the socket path and its "<socket>.secret" file.
	// The engine's own client derives the same pipe and sends the secret first; no raw connection to the path can work there.
	if (isWindows(platform)) {
		const clientPath = join(modules, "@code-yeongyu/senpi/dist/modes/rpc/rpc-client-socket.js");
		if (!existsSync(clientPath)) throw new Error("engine_rpc_client_module_missing");
		const client: { readonly connectRpcClientSocket?: unknown } = await import(pathToFileURL(clientPath).href);
		if (typeof client.connectRpcClientSocket !== "function") throw new Error("engine_rpc_client_module_invalid");
		const socket: unknown = await client.connectRpcClientSocket(options.socketPath, { keyRoot: options.agentDir });
		if (!(socket instanceof Socket)) throw new Error("engine_rpc_client_socket_invalid");
		return socket;
	}
	const authPath = join(modules, "@code-yeongyu/senpi/dist/modes/rpc/rpc-auth-client.js");
	if (existsSync(authPath)) {
		const auth: { readonly connectAuthenticatedRpcSocket?: unknown } = await import(pathToFileURL(authPath).href);
		if (typeof auth.connectAuthenticatedRpcSocket !== "function") {
			throw new Error("engine_rpc_auth_module_invalid");
		}
		const result: unknown = await auth.connectAuthenticatedRpcSocket(options.socketPath, undefined, { keyRoot: options.agentDir });
		if (typeof result !== "object" || result === null || !("socket" in result) || !(result.socket instanceof Socket)) {
			throw new Error("engine_rpc_auth_socket_invalid");
		}
		return result.socket;
	}
	// Retained pre-auth engines and the native transport fixture have no authentication module.
	return await new Promise<Socket>((resolve, reject) => {
		const socket = createConnection(options.socketPath);
		socket.once("error", reject);
		socket.once("connect", () => {
			socket.off("error", reject);
			resolve(socket);
		});
	});
}
