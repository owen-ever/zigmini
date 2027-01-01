import { join } from "node:path";
import { say, type Text } from "../../server-text.ts";
import { asked, DAY_MS, type GcCandidate, gcCollector, type GcDeps, type GcRoots, TEMP_MIN_AGE_MS } from "./shared.ts";

/**
 * `zgw-*` or `zigmini-*` folder in $TMPDIR, older than TEMP_MIN_AGE_MS, named by no process, opened by none. One process
 * list and one lsof run answer for every folder, and only when a folder is old enough; one lsof run per folder took minutes
 * (bug 896). When either cannot be read, no folder is a candidate.
 * A folder that holds git work git does not have elsewhere is not a candidate (bug 1025, git-work.ts); asked last, as
 * it reads the folder.
 */

const REASON_TEMP: Text = { en: "Older than {days} days and no process uses it", ko: "{days}일 지났고 쓰는 프로세스 없음" };
const TEMP_NAME = /^(?:zgw-|zigmini-)/;

export async function tempCandidates(roots: GcRoots, deps: GcDeps, only?: string): Promise<GcCandidate[]> {
	const entries = deps.list(roots.tmp);
	if (entries === null) return [];
	const now = deps.now();
	const old = entries.filter((entry) => asked(join(roots.tmp, entry.name), only) && entry.type === "dir" && TEMP_NAME.test(entry.name) && now - entry.mtimeMs > TEMP_MIN_AGE_MS);
	if (old.length === 0) return [];
	const commands = await deps.commands();
	if (commands === null) return [];
	const open = await deps.openIn(roots.tmp);
	if (open === null) return [];
	const out: GcCandidate[] = [];
	for (const entry of old) {
		const target = join(roots.tmp, entry.name);
		if (commands.some((command) => command.includes(target))) continue;
		if (open.has(entry.name)) continue;
		const repos = await deps.gitWork.registered(target);
		if (repos === null) continue;
		out.push({ id: `temp-dir:${target}`, kind: "temp-dir", target, reason: say(REASON_TEMP, { days: TEMP_MIN_AGE_MS / DAY_MS }), ageMs: now - entry.mtimeMs, bytes: null, ...(repos.length > 0 ? { repos } : {}) });
	}
	return out;
}

export const tempDir = gcCollector({ kind: "temp-dir", npmOnly: true, root: (roots) => roots.tmp, candidates: tempCandidates });
