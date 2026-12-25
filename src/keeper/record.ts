import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KILL_WAIT_MS } from "../cli/launchd.ts";
import { processStartCommand, type SupervisorDeps } from "../supervisor/core.ts";

/**
 * Improvement 700: how `zigmini stop` finds the command keepers on Windows. A Mac reads their command lines with ps; Windows shows
 * those only through WMI, which refuses an SSH session. So a keeper there leaves <pid>.keeper in the keepers' folder, with its start
 * time as the text: the number alone may belong to another program by now.
 */
const RECORD = /^(\d+)\.keeper$/;
const END_POLL_MS = 100;

/** Writes the record of this process and returns its path. It throws without a start time: a keeper that no stop can find must not run. */
export async function writeRecord(dir: string): Promise<string> {
	const proc = Bun.spawn(processStartCommand(process.pid), { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true });
	const started = (await new Response(proc.stdout).text()).trim();
	if (started === "") throw new Error("keeper_start_time_unknown");
	const path = join(dir, `${process.pid}.keeper`);
	writeFileSync(path, started, { mode: 0o600 });
	return path;
}

/** Ends the keepers of the records, with their commands, and removes the records. One in `left` did not end and keeps its record. */
export async function endKeepers(dir: string, system: Pick<SupervisorDeps, "alive" | "processStart" | "forceEnd">,
	sleep: (ms: number) => Promise<unknown> = Bun.sleep): Promise<{ readonly ended: number[]; readonly left: number[] }> {
	const ended: number[] = [], left: number[] = [];
	for (const name of existsSync(dir) ? readdirSync(dir) : []) {
		const pid = Number(RECORD.exec(name)?.[1]);
		if (!pid) continue;
		const path = join(dir, name);
		let started: string;
		try {
			started = readFileSync(path, "utf8");
		} catch (error) {
			// The keeper ended by itself since the folder was read, and took its record along.
			if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
			throw error;
		}
		if (system.alive(pid) && await system.processStart(pid) === started) {
			system.forceEnd(pid);
			for (let waited = 0; system.alive(pid) && waited < KILL_WAIT_MS; waited += END_POLL_MS) await sleep(END_POLL_MS);
			if (system.alive(pid)) {
				left.push(pid);
				continue;
			}
			ended.push(pid);
		}
		rmSync(path, { force: true });
	}
	return { ended, left };
}
