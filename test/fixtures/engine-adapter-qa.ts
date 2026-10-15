import { chmodSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { waitForLine, within } from "../contract/harness.ts";

export async function captureBridge(home: string, sourceDir = join(import.meta.dir, "../..")) {
	mkdirSync(home, { recursive: true });
	const executable = join(home, "engine");
	copyFileSync(join(import.meta.dir, "engine-adapter-host.ts"), executable);
	chmodSync(executable, 0o700);
	let engine: { pid: number; args: string[]; env: Record<string, string> } | undefined;
	const proc = Bun.spawn([process.execPath, join(sourceDir, "host/omo-bridge/bridge.ts")], {
		env: { PATH: `${process.execPath.slice(0, process.execPath.lastIndexOf("/"))}:/usr/bin:/bin`,
			HOME: home, ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HEAVY_SLOTS: "off",
			BUN_INSTALL: `${home}-bun`, ZGW_OMO_BIN: executable, ZGW_OMO_PORT: "18142",
			ZGW_OMO_AGENT_DIR: join(home, "agent"), ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-7" },
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
	});
	let output = "";
	const monitor = waitForLine(proc, /omo bridge: ws:\/\//, "isolated bridge", 10_000, (text) => {
		output += text;
		for (const line of output.split("\n")) {
			if (line.startsWith('{"type":"engine-ready"')) engine = JSON.parse(line);
		}
	});
	try {
		await monitor.ready;
		if (!engine) throw new Error("engine_ready_missing");
		const ps = Bun.spawn(["ps", "-ww", "-p", String(engine.pid), "-o", "command="], { stdout: "pipe" });
		const command = await new Response(ps.stdout).text();
		if (await ps.exited !== 0) throw new Error("ps_failed");
		return { command, args: engine.args, env: engine.env };
	} finally {
		proc.kill("SIGTERM");
		await within(proc.exited, "bridge exit", 10_000);
		await within(monitor.drained, "engine exit", 10_000);
		rmSync(join(home, "run"), { recursive: true, force: true });
	}
}
