import { say, type Text } from "../../server-text.ts";
import { type GcCandidate, gcCollector, type GcDeps, type RpcUnit } from "./shared.ts";

/**
 * Old-version RPC host daemon that `rpc-host-gc.ts list --json` judges "stop" (rule of bug 62). The collector is auto:
 * engine.scan sends SIGTERM (never SIGKILL) as soon as the rule holds; the old src/gc.ts report() never signals. Right
 * before the signal the daemon list is read again: a daemon that took a client since, or ended, gets none, and one that
 * still qualifies gets it on the pids of that fresh answer.
 * The running gateway also stops a daemon that hangs (`stuck`, SilentDaemons).
 */

const REASON_DAEMON: Text = { en: "RPC host daemon of an earlier version, no parent, no connected client", ko: "이전 버전 RPC 호스트 데몬, 부모 없음, 연결된 클라이언트 없음" };
const REASON_STUCK: Text = { en: "RPC host daemon of an earlier version that hangs: no answer, no connected client, and its engine is frozen or runs in an endless loop",
	ko: "멈춘 이전 버전 RPC 호스트 데몬: 답도 연결된 클라이언트도 없고, 엔진이 얼었거나 끝없이 반복함" };

/** An engine that only waits for the model used 750 ms of CPU a minute (5.1.79), so far more than this between the looks; a frozen one uses none. */
const FROZEN_CPU_MS = 50;
/** An engine in an endless loop uses at least this share of the time. */
const SPINNING_SHARE = 0.9;

/**
 * Bugs 62 and 704: a daemon that gives no answer may still work, so the silence alone never stops it. But an engine that hangs in a turn does
 * not end by itself either: its host takes it for busy for as long as their connection is open. So the gateway looks at the old daemons again
 * and again, and calls one `stuck` when it gave no answer and had no client at every look for `limitMs`, and its engine was frozen or in an
 * endless loop all that time. An answer, or a CPU time between the two, starts the time again.
 */
export class SilentDaemons {
	private silent = new Map<number, { readonly at: number; readonly cpuMs: number; readonly ageMs: number }>();

	constructor(private readonly now: () => number, private readonly limitMs: number) {}

	look(units: readonly RpcUnit[] | null): readonly RpcUnit[] | null {
		if (units === null) return null;
		const before = this.silent;
		this.silent = new Map();
		return units.map((unit) => {
			const { engineCpuMs: cpuMs, ageMs, pids: [pid] } = unit;
			if (cpuMs === undefined || pid === undefined) return unit;
			const at = this.now(), first = before.get(pid);
			// An age or a CPU time below the last one belongs to another process with the same number.
			const since = first !== undefined && first.ageMs <= ageMs && first.cpuMs <= cpuMs ? { ...first, ageMs } : { at, cpuMs, ageMs };
			const waited = at - since.at, used = cpuMs - since.cpuMs;
			const over = waited >= this.limitMs, stuck = used <= FROZEN_CPU_MS || used >= waited * SPINNING_SHARE;
			this.silent.set(pid, over && !stuck ? { at, cpuMs, ageMs } : since);
			return over && stuck ? { ...unit, verdict: "stuck" } : unit;
		});
	}
}

export async function daemonCandidates(deps: GcDeps): Promise<GcCandidate[]> {
	const units = await deps.rpcUnits();
	if (units === null) return [];
	return units.filter(({ verdict, pids }) => (verdict === "stop" || verdict === "stuck") && pids.length > 0).map((unit) => ({
		id: `rpc-daemon:${unit.version}:${unit.pids[0]}`, kind: "rpc-daemon" as const, target: `${unit.version} pid ${unit.pids.join(",")}`,
		reason: say(unit.verdict === "stuck" ? REASON_STUCK : REASON_DAEMON), ageMs: unit.ageMs, bytes: unit.rssKb * 1024, pids: unit.pids,
	}));
}

/** `rpc-host-gc.ts list --json` output; any malformed entry makes the whole list unreadable (null). */
export function parseRpcUnits(text: string): RpcUnit[] | null {
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return null;
	}
	if (!Array.isArray(body)) return null;
	const units: RpcUnit[] = [];
	for (const item of body as Record<string, unknown>[]) {
		const { version, verdict, pids, ageMs, rssKb, engineCpuMs } = item ?? {};
		if (typeof version !== "string" || typeof verdict !== "string" || typeof ageMs !== "number" || typeof rssKb !== "number") return null;
		if (!Array.isArray(pids) || !pids.every((pid) => Number.isInteger(pid) && pid > 1)) return null;
		units.push({ version, verdict, pids, ageMs, rssKb, ...(typeof engineCpuMs === "number" ? { engineCpuMs } : {}) });
	}
	return units;
}

// Always the whole list: one process answers for every daemon, and the target names the pids, which change while the id stays.
export const rpcDaemon = gcCollector({ kind: "rpc-daemon", npmOnly: true, root: null, candidates: (_roots, deps) => daemonCandidates(deps) });
