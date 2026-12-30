import { join, sep } from "node:path";
import { say, type Text } from "../../server-text.ts";
import { engineLinkName } from "../../runtime/engine-link.ts";
import { asked, type GcCandidate, gcCollector, type GcDeps, type GcRoots, linkTarget } from "./shared.ts";

/** Folder in omo/ that is not the target of omo/current, not the pinned stock engine, not the previous engine, and no process runs from it. */

const REASON_OMO: Text = { en: "Not the current ({current}) or previous version, and no process is running from it", ko: "현재({current})·직전 버전이 아니고 실행 중인 프로세스 없음" };

export async function omoCandidates(roots: GcRoots, deps: GcDeps, platform: string = process.platform, only?: string): Promise<GcCandidate[]> {
	// On Windows omo/current is a junction whose raw value is an absolute path; it must name the folder or the running engine looks unused.
	const current = linkTarget(roots.omo, join(roots.omo, "current"), { readlink: (link) => { const raw = deps.readlink(link); return raw === null ? null : engineLinkName(raw, platform); } });
	if (current === null) return [];
	const entries = deps.list(roots.omo);
	if (entries === null) return [];
	const folders = entries.filter((entry) => entry.type === "dir" && !entry.name.startsWith(".") && entry.name !== "current");
	const recorded = deps.readText(join(roots.update, "prev-engine"))?.trim() ?? "";
	// The previous engine is what an update rollback relinks (Todo 23). Without a record, the newest other folder stands in.
	// The pinned stock folder is what the next engine build copies, so it is neither a candidate nor the stand-in (bug 722).
	const others = folders.filter((entry) => entry.name !== current && entry.name !== deps.pinnedOmo).sort((a, b) => b.mtimeMs - a.mtimeMs);
	const previous = recorded !== "" ? recorded : others[0]?.name ?? null;
	const commands = await deps.commands();
	if (commands === null) return [];
	const now = deps.now();
	const out: GcCandidate[] = [];
	for (const entry of others) {
		if (entry.name === previous) continue;
		const target = join(roots.omo, entry.name);
		if (!asked(target, only)) continue;
		if (commands.some((command) => command.includes(`${target}${sep}`))) continue;
		out.push({ id: `omo-version:${target}`, kind: "omo-version", target, reason: say(REASON_OMO, { current }), ageMs: now - entry.mtimeMs, bytes: null });
	}
	return out;
}

export const omoVersion = gcCollector({ kind: "omo-version", npmOnly: true, root: (roots) => roots.omo, candidates: (roots, deps, only) => omoCandidates(roots, deps, process.platform, only) });
