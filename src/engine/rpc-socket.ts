import { existsSync, realpathSync } from "node:fs";
import { createConnection, Socket } from "node:net";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export interface EngineSocketOptions {
	readonly socketPath: string;
	readonly binary: string;
	readonly agentDir: string;
}

/** Use the selected engine's key-record validation and challenge-response implementation. */
export async function connectEngineSocket(options: EngineSocketOptions): Promise<Socket> {
	const modules = dirname(dirname(dirname(realpathSync(options.binary))));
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
