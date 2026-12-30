import { join } from "node:path";
import { say, type Text } from "../../server-text.ts";
import { parseState, STATE_FILE, type UpdateState, updateRunning } from "../../update/state.ts";
import { asked, DAY_MS, type GcCandidate, gcCollector, type GcDeps, type GcRoots, UPDATE_MIN_AGE_MS } from "./shared.ts";

/**
 * Files the update flow leaves in <home>/update/:
 * - `*.log` or `request*.json`, older than UPDATE_MIN_AGE_MS.
 * - Improvement 680: `target-<version>.tgz`. The update request downloads it only to read the target's package.json and
 *   engine pin before anything changes (src/update/target.ts); the helper installs `zigmini@<version>` from the registry,
 *   so nothing reads the file after that check.
 * - Improvement 680: `prev-<version>.tgz` but the newest by mtime. The helper packs the running version into it before each
 *   update and only that update's rollback reads it (src/update/helper.ts). The helper rewrites the file at every update,
 *   so the newest one is the version the last update started from; it stays for a manual rollback.
 * The packages of an update that runs now (state.json, `updateRunning`) stay too. A state.json that cannot be read counts
 * as no running update, as it does for the update request itself (src/update/request.ts).
 */

const REASON_UPDATE: Text = { en: "Update log or request file older than {days} days", ko: "{days}일 지난 업데이트 로그·요청 파일" };
const REASON_TARGET: Text = { en: "Package an update downloaded to check its target version; nothing uses it after the check", ko: "업데이트가 대상 버전 확인용으로 받은 패키지, 확인 뒤에는 쓰지 않음" };
const REASON_PREV: Text = { en: "Saved package of an earlier version; only the newest one is kept for a manual rollback", ko: "이전 버전을 보관한 패키지, 손으로 되돌릴 때 쓸 가장 최근 1개만 남김" };
const UPDATE_NAME = /^(?:.+\.log|request.*\.json)$/;
const TARGET_NAME = /^target-.+\.tgz$/;
const PREV_NAME = /^prev-.+\.tgz$/;

function runningPackages(roots: GcRoots, deps: GcDeps): string[] {
	const text = deps.readText(join(roots.update, STATE_FILE));
	let state: UpdateState | null = null;
	try {
		state = text === null ? null : parseState(JSON.parse(text));
	} catch {
		state = null;
	}
	return state !== null && updateRunning(state, deps.now()) ? [`prev-${state.from}.tgz`, `target-${state.to}.tgz`] : [];
}

export function updateCandidates(roots: GcRoots, deps: GcDeps, only?: string): GcCandidate[] {
	const entries = deps.list(roots.update);
	if (entries === null) return [];
	const now = deps.now();
	const files = entries.filter((entry) => entry.type === "file");
	const newestPrev = files.filter((entry) => PREV_NAME.test(entry.name)).sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.name;
	const kept = new Set([...runningPackages(roots, deps), ...(newestPrev === undefined ? [] : [newestPrev])]);
	const out: GcCandidate[] = [];
	for (const entry of files) {
		const target = join(roots.update, entry.name);
		if (!asked(target, only)) continue;
		const ageMs = now - entry.mtimeMs;
		let reason: string;
		if (UPDATE_NAME.test(entry.name)) {
			if (ageMs <= UPDATE_MIN_AGE_MS) continue;
			reason = say(REASON_UPDATE, { days: UPDATE_MIN_AGE_MS / DAY_MS });
		} else if (kept.has(entry.name)) {
			continue;
		} else if (TARGET_NAME.test(entry.name)) {
			reason = say(REASON_TARGET);
		} else if (PREV_NAME.test(entry.name)) {
			reason = say(REASON_PREV);
		} else {
			continue;
		}
		out.push({ id: `update-file:${target}`, kind: "update-file", target, reason, ageMs, bytes: null });
	}
	return out;
}

export const updateFile = gcCollector({ kind: "update-file", npmOnly: true, root: (roots) => roots.update, candidates: updateCandidates });
