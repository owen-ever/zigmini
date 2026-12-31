import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProcessReader } from "../runtime/tree-use.ts";

/**
 * Bug 984: which process the engine is. On a Mac the launcher that the bridge starts becomes the engine. On Windows it starts the
 * engine as its child and waits for it, so the launcher's memory was taken for the engine's. The engine names itself: a connection
 * proves which launch answers, and the key record of that launch has the pid of the process that wrote it (senpi
 * modes/rpc/rpc-public-key.ts). That record also holds the key, so nothing but the pid leaves this file.
 */
export class EngineProcess {
	private known: { readonly pid: number; readonly start: bigint | undefined } | null = null;

	constructor(private readonly agentDir: string, private readonly reader: () => Pick<ProcessReader, "use"> | null, private readonly log: (line: string) => void) {}

	/** The engine answered a connection as this launch (rpc-socket.ts EngineConnection). It never throws: the connection matters more. */
	answered(launchId: string | null): void {
		if (launchId === null) return;
		try {
			const { pid } = JSON.parse(readFileSync(join(this.agentDir, "rpc", "keys", launchId), "utf8")) as { readonly pid?: unknown };
			if (typeof pid !== "number") throw new Error("engine_key_record_without_pid");
			this.known = { pid, start: this.startOf(pid) };
		} catch (error) {
			this.log(`omo bridge: the engine's process is not known, so its memory is not shown: ${String(error)}`);
		}
	}

	/** Null until the engine has answered and once it has ended, also when another process has its number by then. */
	pid(): number | null {
		return this.known !== null && this.startOf(this.known.pid) === this.known.start ? this.known.pid : null;
	}

	private startOf(pid: number): bigint | undefined {
		return this.reader()?.use(pid)?.start;
	}
}
