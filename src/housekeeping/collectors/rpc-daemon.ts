import { say, type Text } from "../../server-text.ts";
import { type GcCandidate, gcCollector, type GcDeps, type RpcUnit } from "./shared.ts";

/**
 * Old-version RPC host daemon that `rpc-host-gc.ts list --json` judges "stop" (rule of bug 62). The collector is auto:
 * engine.scan sends SIGTERM (never SIGKILL) as soon as the rule holds; the old src/gc.ts report() never signals.
 */

const REASON_DAEMON: Text = { en: "RPC host daemon of an earlier version, no parent, no connected client", ko: "이전 버전 RPC 호스트 데몬, 부모 없음, 연결된 클라이언트 없음" };

export async function daemonCandidates(deps: GcDeps): Promise<GcCandidate[]> {
	const units = await deps.rpcUnits();
	if (units === null) return [];
	return units.filter((unit) => unit.verdict === "stop" && unit.pids.length > 0).map((unit) => ({
		id: `rpc-daemon:${unit.version}:${unit.pids[0]}`, kind: "rpc-daemon" as const, target: `${unit.version} pid ${unit.pids.join(",")}`,
		reason: say(REASON_DAEMON), ageMs: unit.ageMs, bytes: unit.rssKb * 1024, pids: unit.pids,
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
		const { version, verdict, pids, ageMs, rssKb } = item ?? {};
		if (typeof version !== "string" || typeof verdict !== "string" || typeof ageMs !== "number" || typeof rssKb !== "number") return null;
		if (!Array.isArray(pids) || !pids.every((pid) => Number.isInteger(pid) && pid > 1)) return null;
		units.push({ version, verdict, pids, ageMs, rssKb });
	}
	return units;
}

export const rpcDaemon = gcCollector({ kind: "rpc-daemon", npmOnly: true, root: null, candidates: (_roots, deps) => daemonCandidates(deps) });
