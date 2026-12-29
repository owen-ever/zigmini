import { dirname, join } from "node:path";
import { parseAgentFileTrashName } from "../../agent/files.ts";
import { say, type Text } from "../../server-text.ts";
import { AGENT_TRASH_MIN_AGE_MS, asked, DAY_MS, type GcCandidate, gcCollector, type GcDeps, type GcRoots } from "./shared.ts";

/**
 * Deleted agent knowledge files in agents/.file-trash/<id>/, older than AGENT_TRASH_MIN_AGE_MS by the time in the
 * entry name only (the store writes it; folder and file mtimes change when files move). Each file is one candidate; the
 * per-agent folders stay for the next deletion. The check before a move lists only the folder of that file's agent.
 */

export const REASON_AGENT_FILE_TRASH: Text = { en: "Deleted agent knowledge file older than {days} days", ko: "삭제한 지 {days}일 지난 에이전트 지식 파일" };

export function agentFileTrashCandidates(roots: GcRoots, deps: GcDeps, only?: string): GcCandidate[] {
	const trash = join(roots.agents, ".file-trash");
	const agents = deps.list(trash);
	if (agents === null) return [];
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const agent of agents) {
		const folder = join(trash, agent.name);
		if (agent.type !== "dir" || !asked(folder, only && dirname(only))) continue;
		for (const entry of deps.list(folder) ?? []) {
			const target = join(folder, entry.name);
			if (entry.type !== "file" || !asked(target, only)) continue;
			const parsed = parseAgentFileTrashName(entry.name);
			if (parsed === null) continue;
			const ageMs = now - parsed.deletedAt;
			if (ageMs <= AGENT_TRASH_MIN_AGE_MS) continue;
			out.push({ id: `agent-file-trash:${target}`, kind: "agent-file-trash", target, reason: say(REASON_AGENT_FILE_TRASH, { days: AGENT_TRASH_MIN_AGE_MS / DAY_MS }), ageMs, bytes: null });
		}
	}
	return out;
}

export const agentFileTrash = gcCollector({ kind: "agent-file-trash", npmOnly: true, root: (roots) => join(roots.agents, ".file-trash"), candidates: agentFileTrashCandidates });
