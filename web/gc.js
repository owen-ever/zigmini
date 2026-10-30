// Improvement 66 (plan Todo 24): the 설정 "정리" area. Only decisions live here, with no DOM, so test/unit/gc-web.test.ts
// can exercise them. The gateway lists candidates at GET /api/gc and cleans only the ids the user ticked.

export const GC_PATH = "/api/gc";
export const GC_CLEAN_PATH = "/api/gc/clean";
export const KIND_LABELS = Object.freeze({
	"db-backup": "DB 백업",
	"omo-version": "엔진 버전 폴더",
	"update-file": "업데이트 남은 파일",
	"temp-dir": "임시 폴더",
	"rpc-daemon": "이전 RPC 데몬",
	"persona-trash": "페르소나 보관 폴더",
});
export const GC_EMPTY_LINE = "정리할 항목이 없습니다";
export const GC_FAILED_LINE = "정리 후보를 읽지 못했습니다";

export function formatBytes(bytes) {
	if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "크기 ?";
	const units = [["GB", 1024 ** 3], ["MB", 1024 ** 2], ["KB", 1024]];
	for (const [unit, size] of units) if (bytes >= size) return `${(bytes / size).toFixed(bytes >= 10 * size ? 0 : 1)}${unit}`;
	return `${bytes}B`;
}

export function formatAge(ms) {
	const minutes = Math.floor(Math.max(0, ms) / 60_000);
	if (minutes >= 1440) return `${Math.floor(minutes / 1440)}일`;
	if (minutes >= 60) return `${Math.floor(minutes / 60)}시간`;
	return `${minutes}분`;
}

export function gcView(report) {
	if (report === null || typeof report !== "object" || !Array.isArray(report.candidates)) return { summary: GC_FAILED_LINE, rows: [], error: true };
	const rows = report.candidates.map((c) => ({
		id: c.id,
		label: `${KIND_LABELS[c.kind] ?? c.kind} · ${c.target.slice(c.target.lastIndexOf("/") + 1)}`,
		sub: `${c.reason} · ${formatAge(c.ageMs)} · ${formatBytes(c.bytes)}`,
		title: c.target,
	}));
	const summary = rows.length === 0 ? GC_EMPTY_LINE : `후보 ${rows.length}개 · ${formatBytes(report.bytes)}`;
	return { summary, rows, error: false };
}

// Improvement 142: the 전체 선택 box beside the summary. It is hidden with no rows, checked when every row is ticked and
// indeterminate when only some are.
export function selectAllState(ticked, total) {
	return { hidden: total === 0, checked: total > 0 && ticked === total, indeterminate: ticked > 0 && ticked < total };
}

// A click on 전체 선택 ticks every row unless every row was already ticked; then it clears them all.
export function selectAllTarget(ticked, total) {
	return ticked < total;
}

export function cleanRequest(ids) {
	return { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: [...ids] }) };
}

export function cleanResultLine(result) {
	const cleaned = result?.cleaned?.length ?? 0;
	const failed = result?.failed?.length ?? 0;
	const missing = result?.missing?.length ?? 0;
	return `정리함 ${cleaned}개${failed > 0 ? `, 실패 ${failed}개` : ""}${missing > 0 ? `, 이미 후보가 아님 ${missing}개` : ""}`;
}
