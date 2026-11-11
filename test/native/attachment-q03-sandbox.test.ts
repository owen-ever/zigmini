import { expect, test } from "bun:test";
import { mkdtempSync, realpathSync, renameSync } from "node:fs";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Subprocess } from "bun";

function ipv4(value: string): number {
	const parts = value.split(".").map(Number);
	if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
		throw new Error("invalid_ipv4");
	}
	return parts.reduce((result, part) => ((result << 8) | part) >>> 0, 0);
}

test("Q03 native sandbox allows loopback and denies external TCP", async () => {
	const actualHome = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-sandbox-")));
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("ok") });
	const profile = '(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote ip "localhost:*"))';
	const program = `
		import { connect } from "node:net";
		import { dlopen, ptr, toArrayBuffer } from "bun:ffi";
		const probe = (host, port) => new Promise(resolve => {
			const socket = connect({ host, port });
			const finish = result => { socket.destroy(); resolve(result); };
			socket.once("connect", () => finish("connected"));
			socket.once("error", error => finish(error.code));
			socket.setTimeout(5000, () => finish("timeout"));
		});
		const lib = dlopen("/usr/lib/libSystem.B.dylib", {
			socket: { args: ["int", "int", "int"], returns: "int" },
			setsockopt: { args: ["int", "int", "int", "ptr", "u32"], returns: "int" },
			fcntl: { args: ["int", "int", "int"], returns: "int" },
			connect: { args: ["int", "ptr", "u32"], returns: "int" },
			__error: { args: [], returns: "ptr" }, close: { args: ["int"], returns: "int" },
		});
		const fd = lib.symbols.socket(2, 1, 0);
		const noRoute = new Int32Array([1]);
		if (fd < 0 || lib.symbols.setsockopt(fd, 65535, 16, ptr(noRoute), 4) !== 0 ||
			lib.symbols.fcntl(fd, 4, 4) !== 0) throw new Error("socket_setup_failed");
		const address = new Uint8Array(16);
		address.set([16, 2, 1, 187, 198, 51, 100, 1]);
		const remoteResult = lib.symbols.connect(fd, ptr(address), 16);
		const remoteErrno = new Int32Array(toArrayBuffer(lib.symbols.__error(), 0, 4))[0];
		lib.symbols.close(fd);
		lib.close();
		const native = Bun.spawn(["/Library/Developer/CommandLineTools/usr/bin/python3", "-c",
			'import socket; s=socket.socket(); s.setsockopt(socket.SOL_SOCKET,socket.SO_DONTROUTE,1); s.settimeout(3); print(s.connect_ex(("198.51.100.1",443))); s.close()'],
			{ stdin: "ignore", stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(5000) });
		const [nativeExit, nativeOutput] = await Promise.all([native.exited, new Response(native.stdout).text()]);
		console.log(JSON.stringify({ local: await probe("127.0.0.1", Number(process.argv[1])),
			remoteResult, remoteErrno, nativeExit, nativeErrno: Number(nativeOutput.trim()) }));
	`;
	let child: Subprocess<"ignore", "pipe", "pipe"> | undefined;
	try {
		const target = ipv4("198.51.100.1");
		for (const entries of Object.values(networkInterfaces())) {
			for (const entry of entries ?? []) {
				if (entry.family !== "IPv4") continue;
				const mask = ipv4(entry.netmask);
				if ((ipv4(entry.address) & mask) === (target & mask)) throw new Error("test_destination_on_link");
			}
		}
		child = Bun.spawn([process.execPath, "-e", program, String(server.port)], {
			stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: { HOME: temp, TMPDIR: temp, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" },
			signal: AbortSignal.timeout(15_000),
		});
		const [controlExit, controlOutput, controlError] = await Promise.all([
			child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
		]);
		expect({ exit: controlExit, error: controlError }).toEqual({ exit: 0, error: "" });
		const control = JSON.parse(controlOutput);
		expect(Reflect.get(control, "local")).toBe("connected");
		expect(control.remoteResult).toBe(-1);
		expect([51, 65]).toContain(control.remoteErrno);
		expect(control.nativeExit).toBe(0);
		expect([51, 65]).toContain(control.nativeErrno);
		child = Bun.spawn(["/usr/bin/sandbox-exec", "-p", profile, process.execPath, "-e", program, String(server.port)], {
			stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: { HOME: temp, TMPDIR: temp, PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" },
			signal: AbortSignal.timeout(15_000),
		});
		const [exit, output, error] = await Promise.all([
			child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
		]);
		expect({ exit, error }).toEqual({ exit: 0, error: "" });
		const result = JSON.parse(output);
		expect(Reflect.get(result, "local")).toBe("connected");
		expect({ result: result.remoteResult, errno: result.remoteErrno }).toEqual({ result: -1, errno: 1 });
		expect({ exit: result.nativeExit, errno: result.nativeErrno }).toEqual({ exit: 0, errno: 1 });
	} finally {
		if (child && child.exitCode === null) {
			child.kill("SIGKILL");
			await child.exited;
		}
		server.stop(true);
		renameSync(temp, join(actualHome, ".Trash", `${basename(temp)}-${Date.now()}`));
	}
}, 20_000);
