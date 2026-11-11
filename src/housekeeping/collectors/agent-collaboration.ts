import { say, type Text } from "../../server-text.ts";
import type { Candidate, Collector } from "../types.ts";

export interface AgentCollaborationCleanupRow { readonly artifactId: string; readonly target: string; readonly state: string; readonly bytes: number }
export interface AgentCollaborationCleanupDeps {
	readonly list: () => readonly AgentCollaborationCleanupRow[];
	/** Moves one artifact to the Trash after the Store repeats its reference checks; a kept reference throws. */
	readonly cleanup: (artifactId: string) => Promise<void>;
}

const REASON: Text = { en: "Agent collaboration file no longer kept by a request ({state})", ko: "더 이상 요청이 보관하지 않는 에이전트 협업 파일입니다({state})" };
const candidate = (row: AgentCollaborationCleanupRow): Candidate => ({ id: `agent-collaboration:${row.artifactId}`, collector: "agent-collaboration",
	target: row.target, reason: say(REASON, { state: row.state }), ageMs: null, bytes: row.bytes, details: { artifactId: row.artifactId } });

/** Only an operator-selected artifact moves to the Trash; time plays no part and a scan changes nothing. */
export const agentCollaborationCleanup: Collector<AgentCollaborationCleanupDeps> = {
	name: "agent-collaboration",
	role: "gc",
	triggers: ["web_open", "doctor"],
	confirmation: "operator",
	reversibility: "trash",
	find: async deps => deps.list().map(candidate),
	judge: async (c, deps) => {
		const row = deps.list().find(item => item.artifactId === c.details?.artifactId);
		if (!row) return { kind: "keep", why: "no_longer_a_candidate" };
		return { kind: "act", why: "rule_holds", evidence: { state: row.state } };
	},
	act: async (c, deps) => {
		try { await deps.cleanup(String(c.details?.artifactId)); }
		catch (error) { return { ok: false, method: "trash", error: error instanceof Error ? error.message : String(error) }; }
		return { ok: true, method: "trash" };
	},
};
