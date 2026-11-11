import { dlopen, ptr, toArrayBuffer } from "bun:ffi";
import { realpathSync } from "node:fs";
import { createConnection } from "node:net";
import { isAbsolute, resolve, sep } from "node:path";

interface ProbeInput {
	readonly allowedPort: number;
	readonly deniedPort: number;
	readonly allowedSocket: string;
	readonly deniedSocket: string;
}

interface ProbeApi {
	readonly rpc: { handle(name: string, callback: (input: unknown) => unknown): void };
}

async function brokerResult(path: string, request: Readonly<Record<string, unknown>>): Promise<{ code: number; stdout: string }> {
	const socket = createConnection(path);
	try {
		return await new Promise<{ code: number; stdout: string }>((resolve, reject) => {
			let data = "", settled = false;
			const fail = () => { if (!settled) { settled = true; reject(new Error("ps_probe_failed")); } };
			socket.setTimeout(5000, fail);
			socket.once("error", fail);
			socket.once("end", fail);
			socket.once("connect", () => socket.write(`${JSON.stringify(request)}\n`));
			socket.on("data", (chunk: Buffer) => {
				data += chunk.toString("utf8");
				if (data.length > 360_000) { fail(); return; }
				const end = data.indexOf("\n");
				if (end < 0) return;
				try {
					const result: unknown = JSON.parse(data.slice(0, end));
					const code: unknown = result !== null && typeof result === "object" ? Reflect.get(result, "code") : undefined;
					const encoded: unknown = result !== null && typeof result === "object" ? Reflect.get(result, "stdout") : undefined;
					if ((code !== 0 && code !== 2) || typeof encoded !== "string") { fail(); return; }
					const bytes = Buffer.from(encoded, "base64");
					if (bytes.toString("base64") !== encoded) { fail(); return; }
					settled = true;
					resolve({ code, stdout: bytes.toString("utf8") });
				} catch (error) {
					if (!(error instanceof SyntaxError)) throw error;
					fail();
				}
			});
		});
	} finally {
		socket.destroy();
	}
}

function parseInput(value: unknown): ProbeInput {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid_probe_input");
	const allowedPort: unknown = Reflect.get(value, "allowedPort");
	const deniedPort: unknown = Reflect.get(value, "deniedPort");
	const allowedSocket: unknown = Reflect.get(value, "allowedSocket");
	const deniedSocket: unknown = Reflect.get(value, "deniedSocket");
	const temp = process.env.TMPDIR;
	if (!temp || !isAbsolute(temp) || typeof allowedPort !== "number" || typeof deniedPort !== "number" ||
		![allowedPort, deniedPort].every((port) => Number.isSafeInteger(port) && port > 0 && port <= 65535) ||
		typeof allowedSocket !== "string" || typeof deniedSocket !== "string" ||
		![allowedSocket, deniedSocket].every((path) => isAbsolute(path) && resolve(path).startsWith(`${realpathSync(temp)}${sep}`))) {
		throw new Error("invalid_probe_input");
	}
	return { allowedPort, deniedPort, allowedSocket, deniedSocket };
}

export default function q03HostNetworkProbe(pi: ProbeApi): void {
	pi.rpc.handle("q03.ps-security", async (raw) => {
		const socket = process.env.ATTACHMENT_Q03_PS_SOCKET;
		const token = process.env.ATTACHMENT_Q03_PS_TOKEN;
		const foreign: unknown = raw !== null && typeof raw === "object" ? Reflect.get(raw, "foreignPid") : undefined;
		if (!socket || !token || typeof foreign !== "number" || !Number.isSafeInteger(foreign) || foreign < 1) {
			throw new Error("invalid_ps_probe_input");
		}
		const request = (pid: number, supplied: string, form: string) => ({
			op: "ps", token: supplied, args: ["-o", form, "-p", String(pid)], tz: process.env.TZ ?? null,
		});
		const badToken = `${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`;
		const own = await brokerResult(socket, request(process.pid, token, "stat=,lstart="));
		const fields = own.stdout.trim().split(/\s+/);
		fields.shift();
		const ownStart = Date.parse(fields.join(" "));
		return {
			own: own.code, ownStart: Number.isFinite(ownStart) ? ownStart : null, hostPid: process.pid,
			foreign: (await brokerResult(socket, request(foreign, token, "stat=,lstart="))).code,
			badToken: (await brokerResult(socket, request(process.pid, badToken, "stat=,lstart="))).code,
			badArgs: (await brokerResult(socket, request(process.pid, token, "unapproved"))).code,
		};
	});
	pi.rpc.handle("q03.host-network", (raw) => {
		const input = parseInput(raw);
		const lib = dlopen("/usr/lib/libSystem.B.dylib", {
			socket: { args: ["int", "int", "int"], returns: "int" },
			setsockopt: { args: ["int", "int", "int", "ptr", "u32"], returns: "int" },
			fcntl: { args: ["int", "int", "int"], returns: "int" },
			connect: { args: ["int", "ptr", "u32"], returns: "int" },
			__error: { args: [], returns: "ptr" },
			close: { args: ["int"], returns: "int" },
		});
		const connect = (family: number, address: Uint8Array, external = false): number => {
			const fd = lib.symbols.socket(family, 1, 0);
			if (fd < 0) throw new Error("probe_socket_failed");
			try {
				if (external) {
					const noRoute = new Int32Array([1]);
					if (lib.symbols.setsockopt(fd, 65535, 16, ptr(noRoute), 4) !== 0 ||
						lib.symbols.fcntl(fd, 4, 4) !== 0) throw new Error("probe_socket_setup_failed");
				}
				const result = lib.symbols.connect(fd, ptr(address), address.length);
				if (result === 0) return 0;
				if (result !== -1) throw new Error("probe_connect_result_invalid");
				const errorPointer = lib.symbols.__error();
				if (errorPointer === null) throw new Error("probe_errno_unavailable");
				return new Int32Array(toArrayBuffer(errorPointer, 0, 4))[0] ?? -1;
			} finally {
				lib.symbols.close(fd);
			}
		};
		const inet = (port: number, ip: readonly number[]): Uint8Array => {
			const address = new Uint8Array(16);
			address.set([16, 2, (port >> 8) & 255, port & 255, ...ip]);
			return address;
		};
		const unix = (name: string): Uint8Array => {
			const bytes = Buffer.from(name);
			if (bytes.length > 103) throw new Error("probe_unix_path_too_long");
			const address = new Uint8Array(bytes.length + 3);
			address.set([address.length, 1]);
			address.set(bytes, 2);
			return address;
		};
		try {
			return {
				allowedTcp: connect(2, inet(input.allowedPort, [127, 0, 0, 1])),
				deniedTcp: connect(2, inet(input.deniedPort, [127, 0, 0, 1])),
				allowedUnix: connect(1, unix(input.allowedSocket)),
				deniedUnix: connect(1, unix(input.deniedSocket)),
				externalTcp: connect(2, inet(443, [198, 51, 100, 1]), true),
			};
		} finally {
			lib.close();
		}
	});
}
