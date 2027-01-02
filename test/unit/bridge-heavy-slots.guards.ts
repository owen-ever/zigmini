import { strictEqual } from "node:assert/strict";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// The bridge hands its heavy slot folder to the engine, which reads it for the reminder about slow commands. The bridge reads the
// platform itself, so the Windows run preloads win32. The fake engine is a shell script: a real PC cannot run this file.

export interface Modules {
	readonly root: string;
}

export const load = async (_src: string, root: string): Promise<Modules> => ({ root });

const PRELOAD = join(import.meta.dir, "../fixtures/win-platform-preload.ts");
/** Bounds one bridge; the verdict is the line its engine prints, never a fixed wait. */
const CHILD_LIMIT_MS = 30_000;

/** Starts the bridge with a fake engine and returns a variable of that engine. The engine tells it on the bridge's own output. */
export async function engineVariable(m: Modules, dir: string, name: string, given: Readonly<Record<string, string>> = {}, windows = false): Promise<string> {
	const engine = join(dir, "fake-omo");
	writeFileSync(engine, "#!/bin/sh\nprintf 'ENGINE %s [%s]\\n' \"$$\" \"$" + name + "\"\nexec /bin/sleep 120\n");
	chmodSync(engine, 0o700);
	const home = join(dir, "zigmini");
	const bridge = Bun.spawn([process.execPath, ...windows ? ["--preload", PRELOAD] : [], join(m.root, "host/omo-bridge/bridge.ts")], { cwd: m.root, stdin: "ignore", stdout: "pipe", stderr: "ignore",
		env: { HOME: dir, PATH: dir, ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_OMO_BIN: engine, ZGW_OMO_SOCKET: join(dir, "omo.sock"), ZGW_OMO_AGENT_DIR: join(dir, "agent"), ZGW_OMO_PORT: "0", TMPDIR: dir, ...given } });
	const timer = setTimeout(() => bridge.kill("SIGKILL"), CHILD_LIMIT_MS);
	const decoder = new TextDecoder();
	let out = "";
	let told: RegExpExecArray | null = null;
	try {
		for await (const chunk of bridge.stdout) {
			out += decoder.decode(chunk, { stream: true });
			told = /^ENGINE (\d+) \[(.*)\]$/m.exec(out);
			if (told !== null) break;
		}
		if (told === null) throw new Error(`bridge_started_no_engine:${out}`);
		return told[2]!;
	} finally {
		clearTimeout(timer);
		// The bridge first, so that it does not start another engine.
		bridge.kill("SIGKILL");
		await bridge.exited;
		if (told !== null) process.kill(Number(told[1]), "SIGKILL");
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the-engine-gets-the-heavy-slot-folder-on-windows-as-on-a-mac",
		run: async (m) => {
			for (const windows of [true, false]) {
				const dir = mkdtempSync(join(tmpdir(), "zgw-bridge-slots-"));
				try {
					strictEqual(await engineVariable(m, dir, "ZGW_HEAVY_SLOTS_DIR", {}, windows), join(dir, "zigmini", "heavy-slots"), `windows=${windows}`);
				} finally {
					rmSync(dir, { recursive: true, force: true });
				}
			}
		},
	},
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/bridge.ts", anchor: "ZGW_HEAVY_SLOTS_DIR: ", lines: 1 },
];
