import { join } from "node:path";
import { say, type Text } from "../../server-text.ts";
import { DAY_MS, type GcCandidate, gcCollector, type GcDeps, type GcRoots, TEMP_MIN_AGE_MS } from "./shared.ts";

/** `zgw-*` or `zigmini-*` folder in $TMPDIR, older than TEMP_MIN_AGE_MS, named by no process, opened by none. */

const REASON_TEMP: Text = { en: "Older than {days} days and no process uses it", ko: "{days}일 지났고 쓰는 프로세스 없음" };
const TEMP_NAME = /^(?:zgw-|zigmini-)/;

export async function tempCandidates(roots: GcRoots, deps: GcDeps): Promise<GcCandidate[]> {
	const entries = deps.list(roots.tmp);
	if (entries === null) return [];
	const now = deps.now();
	const old = entries.filter((entry) => entry.type === "dir" && TEMP_NAME.test(entry.name) && now - entry.mtimeMs > TEMP_MIN_AGE_MS);
	if (old.length === 0) return [];
	const commands = await deps.commands();
	if (commands === null) return [];
	const out: GcCandidate[] = [];
	for (const entry of old) {
		const target = join(roots.tmp, entry.name);
		if (commands.some((command) => command.includes(target))) continue;
		if (await deps.openBy(target) !== false) continue;
		out.push({ id: `temp-dir:${target}`, kind: "temp-dir", target, reason: say(REASON_TEMP, { days: TEMP_MIN_AGE_MS / DAY_MS }), ageMs: now - entry.mtimeMs, bytes: null });
	}
	return out;
}

export const tempDir = gcCollector({ kind: "temp-dir", npmOnly: true, root: (roots) => roots.tmp, candidates: tempCandidates });
