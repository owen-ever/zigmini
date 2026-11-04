import { join } from "node:path";
import { say, type Text } from "../../server-text.ts";
import { DAY_MS, type GcCandidate, gcCollector, type GcDeps, type GcRoots, UPDATE_MIN_AGE_MS } from "./shared.ts";

/** `*.log` or `request*.json` file in <home>/update/, older than UPDATE_MIN_AGE_MS. */

const REASON_UPDATE: Text = { en: "Update log or request file older than {days} days", ko: "{days}일 지난 업데이트 로그·요청 파일" };
const UPDATE_NAME = /^(?:.+\.log|request.*\.json)$/;

export function updateCandidates(roots: GcRoots, deps: GcDeps): GcCandidate[] {
	const entries = deps.list(roots.update);
	if (entries === null) return [];
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const entry of entries) {
		if (entry.type !== "file" || !UPDATE_NAME.test(entry.name)) continue;
		const ageMs = now - entry.mtimeMs;
		if (ageMs <= UPDATE_MIN_AGE_MS) continue;
		const target = join(roots.update, entry.name);
		out.push({ id: `update-file:${target}`, kind: "update-file", target, reason: say(REASON_UPDATE, { days: UPDATE_MIN_AGE_MS / DAY_MS }), ageMs, bytes: null });
	}
	return out;
}

export const updateFile = gcCollector({ kind: "update-file", npmOnly: true, root: (roots) => roots.update, candidates: updateCandidates });
