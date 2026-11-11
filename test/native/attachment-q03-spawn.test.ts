import { expect, test } from "bun:test";
import { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createQ03Spawner } from "../fixtures/attachments/runtime/live-q03-spawn.ts";

function ipv4(value: string): number {
	const parts = value.split(".").map(Number);
	if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
		throw new Error("invalid_ipv4");
	}
	return parts.reduce((result, part) => ((result << 8) | part) >>> 0, 0);
}

test("Q03 spawner permits only the selected relay port", async () => {
	const home = homedir();
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-spawn-")));
	const outside = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-outside-")));
	writeFileSync(join(outside, "synthetic"), "synthetic");
	const binary = realpathSync("/Library/Developer/CommandLineTools/usr/bin/python3");
	const signal = AbortSignal.timeout(10_000);
	let child: ChildProcess | undefined;
	let first: { stop(closeActive?: boolean): void } | undefined;
	let second: { stop(closeActive?: boolean): void } | undefined;
	try {
		const target = ipv4("198.51.100.1");
		for (const entries of Object.values(networkInterfaces())) {
			for (const entry of entries ?? []) {
				if (entry.family !== "IPv4") continue;
				const mask = ipv4(entry.netmask);
				if ((ipv4(entry.address) & mask) === (target & mask)) throw new Error("test_destination_on_link");
			}
		}
		const allowed = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("ok") });
		first = allowed;
		const other = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("other") });
		second = other;
		if (!allowed.port || !other.port) throw new Error("test_port_missing");
		const relay = `http://127.0.0.1:${allowed.port}/00000000-0000-4000-8000-000000000001`;
		const spawn = createQ03Spawner(binary, temp, relay, home);
		const program = [
			"import json,socket,sys",
			"def probe(host,port):",
			" s=socket.socket(); s.setsockopt(socket.SOL_SOCKET,socket.SO_DONTROUTE,1); s.settimeout(3); result=s.connect_ex((host,port)); s.close(); return result",
			"def write(path):",
			" try:",
			"  with open(path,'w') as f: f.write('synthetic')",
			"  return 0",
			" except OSError as e: return e.errno",
			"def read(path):",
			" try:",
			"  with open(path,'rb') as f: f.read(1)",
			"  return 0",
			" except OSError as e: return e.errno",
			"print(json.dumps([probe('127.0.0.1',int(sys.argv[1])),probe('127.0.0.1',int(sys.argv[2])),probe('198.51.100.1',443),write(sys.argv[3]),write(sys.argv[4]),read(sys.argv[5]),read(sys.argv[6]),read(sys.argv[3])]))",
		].join("\n");
		const started = spawn({
			command: binary, cwd: temp, signal,
			args: ["-c", program, String(allowed.port), String(other.port), join(temp, "allowed"), join(outside, "denied"),
				fileURLToPath(import.meta.url), join(outside, "synthetic")],
			env: { HOME: temp, TMPDIR: temp, PATH: "/usr/bin:/bin", ANTHROPIC_BASE_URL: relay },
		});
		if (!(started instanceof ChildProcess) || !started.stdout) throw new Error("child_process_required");
		child = started;
		const exited = once(child, "exit");
		const chunks: Buffer[] = [];
		for await (const chunk of started.stdout) chunks.push(Buffer.from(chunk));
		const [code] = await exited;
		expect(code).toBe(0);
		const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
		expect(result.slice(0, 4)).toEqual([0, 1, 1, 0]);
		expect([1, 13]).toContain(result[4]);
		expect([1, 13]).toContain(result[5]);
		expect([1, 13]).toContain(result[6]);
		expect(result[7]).toBe(0);
	} finally {
		if (child && child.exitCode === null) {
			const exited = once(child, "exit");
			child.kill("SIGKILL");
			await exited;
		}
		first?.stop(true);
		second?.stop(true);
		renameSync(temp, join(home, ".Trash", `${basename(temp)}-${Date.now()}`));
		renameSync(outside, join(home, ".Trash", `${basename(outside)}-${Date.now()}`));
	}
}, 15_000);
