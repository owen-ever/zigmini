import { randomBytes } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KILL_WAIT_MS } from "../cli/launchd.ts";
import { requestShutdown, shutdownAnswer } from "../runtime/shutdown-request.ts";
import { authorized } from "../supervisor/control.ts";
import { processStartCommand, type SupervisorDeps } from "../supervisor/core.ts";
import { STOP_GRACE_MS } from "./keeper.ts";

/**
 * Improvement 700: how `zigmini stop` finds the command keepers on Windows. A Mac reads their command lines with ps; Windows shows
 * those only through WMI, which refuses an SSH session. So a keeper there leaves <pid>.keeper in the keepers' folder, with its start
 * time as the text: the number alone may belong to another program by now.
 *
 * Bug 834: Windows has no signal that a program can answer, and a keeper ended by force leaves the conhost.exe of its terminals. So the
 * keeper takes a request to end; <pid>.control beside the record says where. Older versions compare the whole record, so it stays as it is.
 */
const RECORD = /^(\d+)\.(keeper|control)$/;
const END_POLL_MS = 100;
/** A keeper that took the request ends its commands with SIGTERM, then SIGKILL. */
const ASKED_WAIT_MS = STOP_GRACE_MS + KILL_WAIT_MS;

const control = (dir: string, pid: number) => join(dir, `${pid}.control`);

function readText(path: string): string | null {
	try {
		return readFileSync(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

/**
 * Writes the record of this process and takes the request to end, which runs `end`. Returns what takes both back. It throws without a
 * start time: a keeper that no stop can find must not run.
 */
export async function writeRecord(dir: string, end: () => void, platform: string = process.platform,
	startCommand: string[] = processStartCommand(process.pid)): Promise<() => void> {
	const proc = Bun.spawn(startCommand, { stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true });
	const started = (await new Response(proc.stdout).text()).trim();
	if (started === "") throw new Error("keeper_start_time_unknown");
	const token = randomBytes(32).toString("hex");
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async (request) => {
		if (!authorized(request, token)) return new Response(null, { status: 401 });
		return shutdownAnswer(await request.json().catch(() => null), end, process.pid, platform) ?? new Response(null, { status: 400 });
	} });
	const path = join(dir, `${process.pid}.keeper`), address = control(dir, process.pid);
	// The address first: a stop that finds the record finds it whole.
	writeFileSync(address, JSON.stringify({ url: `http://127.0.0.1:${server.port}/`, token }), { mode: 0o600 });
	writeFileSync(path, started, { mode: 0o600 });
	return () => {
		void server.stop();
		for (const file of [path, address]) rmSync(file, { force: true });
	};
}

/**
 * Ends the keepers of the records, with their commands, and removes the records. One in `left` did not end and keeps its record. A
 * keeper that does not take the request, as one of an older version, is ended by force.
 */
export async function endKeepers(dir: string, system: Pick<SupervisorDeps, "alive" | "processStart" | "forceEnd">,
	sleep: (ms: number) => Promise<unknown> = Bun.sleep, ask: typeof requestShutdown = requestShutdown): Promise<{ readonly ended: number[]; readonly left: number[] }> {
	const ended: number[] = [], left: number[] = [];
	for (const name of existsSync(dir) ? readdirSync(dir) : []) {
		const [, number, kind] = RECORD.exec(name) ?? [];
		if (number === undefined) continue;
		const pid = Number(number);
		const path = join(dir, name);
		if (kind === "control") {
			// A keeper that ended without its cleanup left it; the address of a running one goes with its record.
			if (!system.alive(pid)) rmSync(path, { force: true });
			continue;
		}
		const started = readText(path);
		// The keeper ended by itself since the folder was read, and took its record along.
		if (started === null) continue;
		const runs = async () => system.alive(pid) && await system.processStart(pid) === started;
		const gone = async (limitMs: number) => { for (let waited = 0; system.alive(pid) && waited < limitMs; waited += END_POLL_MS) await sleep(END_POLL_MS); };
		if (await runs()) {
			const address = readText(control(dir, pid));
			if (address !== null) {
				const { url, token } = JSON.parse(address) as { readonly url: string; readonly token: string };
				if (await ask(url, token, pid)) await gone(ASKED_WAIT_MS);
			}
			if (await runs()) {
				system.forceEnd(pid);
				await gone(KILL_WAIT_MS);
			}
			if (await runs()) {
				left.push(pid);
				continue;
			}
			ended.push(pid);
		}
		for (const file of [path, control(dir, pid)]) rmSync(file, { force: true });
	}
	return { ended, left };
}
