import { join } from "node:path";
import { utcIsoTime } from "../../agent/files.ts";
import { say, type Text } from "../../server-text.ts";
import { AGENT_TRASH_MIN_AGE_MS, asked, DAY_MS, type GcCandidate, gcCollector, type GcDeps, type GcRoots } from "./shared.ts";

/**
 * Agent drafts in agents/.drafts/ and archived drafts in agents/.drafts-trash/, unchanged for AGENT_TRASH_MIN_AGE_MS:
 * the age comes from the draft's own `updatedAt` (a strict UTC ISO time), or from the file mtime when the draft cannot be
 * read or the time is not one toISOString writes. A scan reads each draft once; the check before a move reads only that draft.
 */

export const REASON_AGENT_DRAFT: Text = { en: "Agent draft not changed for more than {days} days", ko: "{days}일 넘게 바뀌지 않은 에이전트 임시 저장" };

function updatedAt(text: string | null): number | null {
	if (text === null) return null;
	let value: { readonly updatedAt?: unknown } | null;
	try {
		// Any JSON value: property access on a number, string or array yields undefined, and null is caught by ?.
		value = JSON.parse(text);
	} catch {
		return null;
	}
	const at = value?.updatedAt;
	return typeof at === "string" ? utcIsoTime(at) : null;
}

export function agentDraftCandidates(roots: GcRoots, deps: GcDeps, only?: string): GcCandidate[] {
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const folder of [".drafts", ".drafts-trash"]) {
		const dir = join(roots.agents, folder);
		for (const entry of deps.list(dir) ?? []) {
			if (entry.type !== "file" || !entry.name.endsWith(".json")) continue;
			const target = join(dir, entry.name);
			if (!asked(target, only)) continue;
			const ageMs = now - (updatedAt(deps.readText(target)) ?? entry.mtimeMs);
			if (ageMs <= AGENT_TRASH_MIN_AGE_MS) continue;
			out.push({ id: `agent-drafts:${target}`, kind: "agent-drafts", target, reason: say(REASON_AGENT_DRAFT, { days: AGENT_TRASH_MIN_AGE_MS / DAY_MS }), ageMs, bytes: null });
		}
	}
	return out;
}

export const agentDrafts = gcCollector({ kind: "agent-drafts", npmOnly: true, root: (roots) => roots.agents, candidates: agentDraftCandidates });
