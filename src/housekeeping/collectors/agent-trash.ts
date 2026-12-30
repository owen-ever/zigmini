import { join } from "node:path";
import { agentTrashTimestamp } from "../../agent/files.ts";
import { say, type Text } from "../../server-text.ts";
import { AGENT_TRASH_MIN_AGE_MS, asked, DAY_MS, type GcCandidate, gcCollector, type GcDeps, type GcRoots } from "./shared.ts";

/** Agent folders in agents/.trash, older than AGENT_TRASH_MIN_AGE_MS by name timestamp or mtime. */

export const REASON_AGENT_TRASH: Text = { en: "Archived agent folder older than {days} days", ko: "{days}일 지난 에이전트 보관 폴더" };

export function agentTrashCandidates(roots: GcRoots, deps: GcDeps, only?: string): GcCandidate[] {
	const trash = join(roots.agents, ".trash");
	const entries = deps.list(trash);
	if (entries === null) return [];
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const entry of entries) {
		const target = join(trash, entry.name);
		if (entry.type !== "dir" || !asked(target, only)) continue;
		const namedAt = agentTrashTimestamp(entry.name);
		if (namedAt !== null && !Number.isFinite(namedAt)) continue;
		const ageMs = now - (namedAt ?? entry.mtimeMs);
		if (ageMs <= AGENT_TRASH_MIN_AGE_MS) continue;
		out.push({ id: `agent-trash:${target}`, kind: "agent-trash", target, reason: say(REASON_AGENT_TRASH, { days: AGENT_TRASH_MIN_AGE_MS / DAY_MS }), ageMs, bytes: null });
	}
	return out;
}

export const agentTrash = gcCollector({ kind: "agent-trash", npmOnly: true, root: (roots) => join(roots.agents, ".trash"), candidates: agentTrashCandidates });
