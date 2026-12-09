import { say, type Text } from "../../server-text.ts";
import type { Candidate, Collector } from "../types.ts";

/**
 * Todo 24: one collaboration leftover (src/agent/artifacts.ts CleanupItem) with its absolute target. `keep` is why it must stay;
 * null means the operator may move it to the product trash.
 */
export interface AgentCollaborationCleanupRow {
	readonly kind: "artifact" | "seal" | "pending" | "workspace" | "receipt";
	readonly key: string;
	readonly target: string;
	readonly identity: string;
	readonly bytes: number | null;
	readonly keep: string | null;
}
export interface AgentCollaborationCleanupDeps {
	readonly list: () => readonly AgentCollaborationCleanupRow[];
	/** Classifies the leftover again and moves it to the product trash only if it is still the scanned entry and nothing keeps it. */
	readonly cleanup: (key: string, identity: string) => Promise<void>;
}

const REASON: Record<AgentCollaborationCleanupRow["kind"], Text> = {
	artifact: { en: "Agent collaboration file whose request or stage has ended", ko: "요청이나 전달 준비가 끝난 에이전트 협업 파일입니다" },
	seal: { en: "Sealed agent collaboration file that no request record names", ko: "어떤 요청 기록에도 없는 봉인된 에이전트 협업 파일입니다" },
	pending: { en: "Unfinished agent collaboration file write", ko: "끝나지 않은 에이전트 협업 파일 쓰기입니다" },
	workspace: { en: "Private work folder of an ended agent collaboration request", ko: "끝난 에이전트 협업 요청의 전용 작업 폴더입니다" },
	receipt: { en: "Snapshot receipt of an ended agent collaboration request", ko: "끝난 에이전트 협업 요청의 스냅숏 기록입니다" },
};
const KEPT: Text = { en: "{reason} (kept: {keep})", ko: "{reason} (보존: {keep})" };

/** A file-only leftover's ID names the entry the scan saw, so a selection never moves a later replacement at the same path. */
const candidateId = (row: AgentCollaborationCleanupRow): string =>
	row.kind === "artifact" ? `agent-collaboration:${row.key}` : `agent-collaboration:${row.kind}:${row.key}@${row.identity}`;
const candidate = (row: AgentCollaborationCleanupRow): Candidate => {
	const reason = say(REASON[row.kind]);
	return { id: candidateId(row), collector: "agent-collaboration", target: row.target, reason: row.keep === null ? reason : say(KEPT, { reason, keep: row.keep }),
		ageMs: null, bytes: row.bytes, details: { kind: row.kind, key: row.key, identity: row.identity, keep: row.keep } };
};

/** Only an operator-selected leftover moves to the product trash; time plays no part and a scan changes nothing. */
export const agentCollaborationCleanup: Collector<AgentCollaborationCleanupDeps> = {
	name: "agent-collaboration",
	role: "gc",
	triggers: ["web_open", "doctor"],
	confirmation: "operator",
	reversibility: "trash",
	find: async deps => deps.list().map(candidate),
	judge: async (c, deps) => {
		const row = deps.list().find(item => candidateId(item) === c.id);
		if (!row) return { kind: "keep", why: "no_longer_a_candidate" };
		if (row.keep !== null) return { kind: "keep", why: row.keep };
		return { kind: "act", why: "rule_holds", evidence: { kind: row.kind } };
	},
	act: async (c, deps) => {
		try { await deps.cleanup(String(c.details?.key), String(c.details?.identity)); }
		catch (error) { return { ok: false, method: "trash", error: error instanceof Error ? error.message : String(error) }; }
		return { ok: true, method: "trash" };
	},
};
