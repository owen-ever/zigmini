import { join } from "node:path";
import { say, type Text } from "../../server-text.ts";
import { asked, BACKUP_KEEP_MS, DAY_MS, type GcCandidate, gcCollector, type GcDeps, type GcRoots, KEEP_BACKUPS } from "./shared.ts";

/** `*.sqlite` file in the backups folder, not among the newest KEEP_BACKUPS and older than BACKUP_KEEP_MS. */

const REASON_BACKUP: Text = { en: "Outside the newest {keep} and older than {days} days", ko: "최근 {keep}개 밖이고 {days}일 지남" };

export function backupCandidates(roots: GcRoots, deps: GcDeps, only?: string): GcCandidate[] {
	const entries = deps.list(roots.backups);
	if (entries === null) return [];
	const backups = entries.filter((entry) => entry.type === "file" && entry.name.endsWith(".sqlite")).sort((a, b) => b.mtimeMs - a.mtimeMs);
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const [index, entry] of backups.entries()) {
		const ageMs = now - entry.mtimeMs;
		if (index < KEEP_BACKUPS) continue;
		if (ageMs <= BACKUP_KEEP_MS) continue;
		const target = join(roots.backups, entry.name);
		if (!asked(target, only)) continue;
		out.push({ id: `db-backup:${target}`, kind: "db-backup", target, reason: say(REASON_BACKUP, { keep: KEEP_BACKUPS, days: BACKUP_KEEP_MS / DAY_MS }), ageMs, bytes: null });
	}
	return out;
}

export const dbBackup = gcCollector({ kind: "db-backup", npmOnly: false, root: (roots) => roots.backups, candidates: backupCandidates });
