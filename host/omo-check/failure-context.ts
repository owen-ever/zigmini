/**
 * Failure context of a check run (bug 58): when a suite fails, the check JSON keeps the bun/omo processes that were
 * running at that moment and the heavy-slot state, so a failure caused by parallel load can be told from a code failure.
 * No imports, so the mutation run can load a mutated copy alone.
 */

export const PS_ARGS = ["ps", "-axo", "pid,ppid,rss,etime,command"] as const;
export const COMMAND_MAX_CHARS = 200;
export const MAX_PROCESSES = 50;

export interface ProcessRow {
	pid: number;
	ppid: number;
	rssKb: number;
	etime: string;
	command: string;
}

export interface HeldSlot {
	name: string;
	pid: number;
}

export interface SlotState {
	dir: string;
	bypassed: boolean;
	held: HeldSlot[];
}

export interface FailureContext {
	capturedAt: string;
	processes: ProcessRow[];
	slots: SlotState;
}

const BUN_OR_OMO = /(^|\/|\s)(bun|omo)(\.js)?(\s|$)/;
const SECRET_ARG = /(--?(?:token|secret|password|api-?key)[=\s]+|\b[A-Z_]*(?:TOKEN|SECRET|PASSWORD|KEY)=)\S+/gi;

export function redact(command: string): string {
	return command.replace(SECRET_ARG, "$1[redacted]");
}

/** Parses `ps -axo pid,ppid,rss,etime,command`; keeps only bun and omo processes, largest memory first. */
export function parseProcesses(psOutput: string): ProcessRow[] {
	const rows: ProcessRow[] = [];
	for (const line of psOutput.split("\n")) {
		const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/.exec(line);
		if (!m || !BUN_OR_OMO.test(m[5] as string)) continue;
		rows.push({
			pid: Number(m[1]),
			ppid: Number(m[2]),
			rssKb: Number(m[3]),
			etime: m[4] as string,
			command: redact(m[5] as string).slice(0, COMMAND_MAX_CHARS),
		});
	}
	return rows.sort((a, b) => b.rssKb - a.rssKb).slice(0, MAX_PROCESSES);
}

export function buildFailureContext(input: { psOutput: string; slotDir: string; bypassed: boolean; held: HeldSlot[]; capturedAt: string }): FailureContext {
	return {
		capturedAt: input.capturedAt,
		processes: parseProcesses(input.psOutput),
		slots: { dir: input.slotDir, bypassed: input.bypassed, held: [...input.held].sort((a, b) => a.name.localeCompare(b.name)) },
	};
}
