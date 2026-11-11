import { spawn } from "node:child_process";
import { Writable } from "node:stream";
import { Q03BoundaryError } from "./live-q03-policy.ts";
import { createQ03Spawner } from "./live-q03-spawn.ts";

/** Spawn a pipe proxy; the owned broker launches the SDK under its own sandbox. */
export function createQ03BrokerSpawner(
	binary: string, root: string, relay: string, protectedHome: string,
	socket: string, token: string, proxy: string,
) {
	if (!socket || !proxy || !/^[0-9a-f]{64}$/.test(token)) throw new Q03BoundaryError("invalid_request");
	return createQ03Spawner(binary, root, relay, protectedHome, (command, args, options) => {
		if (command !== "/usr/bin/sandbox-exec" || args[0] !== "-p" || args.length < 3) {
			throw new Q03BoundaryError("invalid_request");
		}
		const sdkEnv = Object.fromEntries(Object.entries(options.env).filter(([, value]) => typeof value === "string"));
		const metadata = JSON.stringify({
			command, profile: args[1], binary: args[2], args: args.slice(3), cwd: options.cwd, env: sdkEnv,
		});
		if (Buffer.byteLength(metadata) > 130_000) throw new Q03BoundaryError("invalid_request");
		const proxyEnv = {
			HOME: options.env.HOME, TMPDIR: root, PATH: "/usr/bin:/bin", LANG: "C",
			ATTACHMENT_Q03_SDK_SOCKET: socket, ATTACHMENT_Q03_SDK_TOKEN: token,
		};
		const child = spawn("/Library/Developer/CommandLineTools/usr/bin/python3", [proxy], {
			cwd: options.cwd, env: proxyEnv, stdio: ["pipe", "pipe", "pipe", "pipe"], signal: options.signal,
		});
		const control = child.stdio[3];
		if (!(control instanceof Writable)) {
			child.kill("SIGKILL");
			throw new Q03BoundaryError("invalid_request");
		}
		control.once("error", (error) => {
			child.kill("SIGKILL");
			child.emit("error", error);
		});
		control.end(metadata);
		return child;
	});
}
